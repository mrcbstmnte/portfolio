// Plain-code grounding check: flags claims in a model answer (numbers, known
// vocabulary terms, capitalised names) that the context never mentioned, and
// roles (founded, led, owner…) that no single context section gives Marc.

const STOPLIST = new Set([
  'yes',
  'no',
  'he',
  'his',
  'him',
  'marc',
  "marc's",
  'at',
  'in',
  'on',
  'the',
  'this',
  'that',
  'these',
  'those',
  'while',
  'also',
  'both',
  'as',
  'for',
  'with',
  'during',
  'before',
  'after',
  'it',
  'they',
  'there',
  'here',
  'i',
  'ai',
  'a',
  'an',
  'and',
  'but',
  'so',
  'if',
  'when',
  'where',
  'which',
  'who',
  'check',
]);

// Each role word in an answer, mapped to its family: any form of the same
// family in a context section can ground it.
const ROLE_FAMILIES: Record<string, string[]> = {
  found: ['found', 'founded', 'founder', 'co-founded'],
  own: ['own', 'owns', 'owned', 'owner'],
  ceo: ['ceo'],
  cto: ['cto'],
  cfo: ['cfo'],
  coo: ['coo'],
  head: ['head', 'headed', 'head of'],
  director: ['director'],
  manage: ['manage', 'managed', 'manager'],
  lead: ['lead', 'led', 'leading', 'leader'],
};

const ROLE_WORDS: [word: string, family: string][] = [
  ['co-founded', 'found'],
  ['founded', 'found'],
  ['founder', 'found'],
  ['owner', 'own'],
  ['owns', 'own'],
  ['owned', 'own'],
  ['ceo', 'ceo'],
  ['cto', 'cto'],
  ['cfo', 'cfo'],
  ['coo', 'coo'],
  ['head of', 'head'],
  ['headed', 'head'],
  ['director', 'director'],
  ['manager', 'manage'],
  ['managed', 'manage'],
  ['lead', 'lead'],
  ['led', 'lead'],
  ['leading', 'lead'],
];

// Words of 4+ letters that say nothing about what a sentence claims.
const CONTENT_STOPLIST = new Set([
  'marc',
  'also',
  'that',
  'this',
  'these',
  'those',
  'with',
  'from',
  'into',
  'have',
  'been',
  'were',
  'they',
  'them',
  'their',
  'there',
  'then',
  'than',
  'what',
  'when',
  'where',
  'which',
  'while',
  'about',
  'some',
  'more',
  'most',
  'very',
  'such',
  'each',
  'other',
  'both',
  'only',
  'just',
  'during',
  'before',
  'after',
]);

function normalise(text: string): string {
  return text.toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ').trim();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Unicode-aware word boundaries (\b and \w are ASCII-only).
function termRegExp(term: string, flags: string): RegExp {
  return new RegExp(
    `(?<![\\p{L}\\p{N}_])${escapeRegExp(term)}(?![\\p{L}\\p{N}_])`,
    flags,
  );
}

function numbersIn(text: string): string[] {
  return text.replace(/(\d),(?=\d)/g, '$1').match(/\d+(?:\.\d+)?/g) ?? [];
}

function containsTerm(haystack: string, term: string): boolean {
  return termRegExp(term, 'iu').test(haystack);
}

interface Claim {
  index: number;
  text: string;
}

function capitalisedRuns(answer: string): Claim[] {
  const runs: Claim[] = [];
  let words: string[] = [];
  let start = 0;

  const flush = () => {
    while (words.length && STOPLIST.has(words[0].toLowerCase())) {
      start += words[0].length + 1;
      words = words.slice(1);
    }
    while (
      words.length &&
      STOPLIST.has(words[words.length - 1].toLowerCase())
    ) {
      words = words.slice(0, -1);
    }
    if (words.length) runs.push({ index: start, text: words.join(' ') });
    words = [];
  };

  let prevEnd = 0;
  for (const token of answer.matchAll(/[^\s/]+/g)) {
    // A '/' between pieces (AWS/GCP) separates names.
    if (answer.slice(prevEnd, token.index).includes('/')) flush();
    prevEnd = token.index + token[0].length;
    const raw = token[0];
    const lead = raw.match(/^[^\p{L}\p{N}]*/u)![0].length;
    const body = raw.slice(lead);
    // Leading punctuation such as "(" starts a new name: "Direct Online
    // Banking (DOB)" is two names, not one.
    if (lead > 0) flush();
    // Capitalised words, plus mixed-case ones starting lowercase (iOS, gRPC).
    const word = body.match(/^(?:\p{Lu}|\p{Ll}+\p{Lu})[\p{L}\p{N}.&'-]*/u)?.[0];
    if (!word) {
      flush();
      continue;
    }
    // Possessives and trailing punctuation are not part of the name; the
    // punctuation ends the run.
    const clean = word.replace(/['’]s$/i, '').replace(/[.&'-]+$/, '');
    if (!words.length) start = token.index + lead;
    words.push(clean);
    if (clean !== body) flush();
  }
  flush();
  return runs;
}

function contentWords(sentence: string): string[] {
  return [
    ...new Set(
      (sentence.toLowerCase().match(/\p{L}+/gu) ?? []).filter(
        (word) => word.length >= 4 && !CONTENT_STOPLIST.has(word),
      ),
    ),
  ];
}

// A sentence that gives Marc a role is grounded only if one section states a
// role of the same family and at least half of the sentence's content words.
function ungroundedRoles(text: string, sections: string[]): Claim[] {
  const found: Claim[] = [];
  // A sentence ends at . ! or ? followed by a space or the end, so the dot in
  // "Next.js" doesn't split it.
  for (const sentence of text.matchAll(/(?:[^.!?]|[.!?](?!\s|$))+[.!?]*/g)) {
    const words = contentWords(sentence[0]);
    const supporting = sections.filter((section) => {
      const matched = words.filter((w) => containsTerm(section, w)).length;
      return matched * 2 >= words.length;
    });
    // Longer role words come first, so "co-founded" also covers "founded".
    const covered = new Set<number>();
    for (const [word, family] of ROLE_WORDS) {
      for (const m of sentence[0].matchAll(termRegExp(word, 'giu'))) {
        const end = m.index + m[0].length;
        if (covered.has(end)) continue;
        covered.add(end);
        const grounded = supporting.some((section) =>
          ROLE_FAMILIES[family].some((form) => containsTerm(section, form)),
        );
        if (!grounded)
          found.push({ index: sentence.index + m.index, text: m[0] });
      }
    }
  }
  return found;
}

export function findUngroundedClaims(
  answer: string,
  context: string[],
  vocabulary: string[],
): string[] {
  const text = answer.replace(/’/g, "'");
  const ctx = normalise(context.join('\n'));
  const ctxNumbers = new Set(numbersIn(ctx));
  const found: Claim[] = [];

  for (const m of text
    .replace(/(\d),(?=\d)/g, '$1')
    .matchAll(/\d+(?:\.\d+)?/g)) {
    if (!ctxNumbers.has(m[0])) found.push({ index: m.index, text: m[0] });
  }

  for (const term of vocabulary) {
    if (!term.trim()) continue;
    const re = termRegExp(term, 'giu');
    for (const m of text.matchAll(re)) {
      if (!containsTerm(ctx, term)) found.push({ index: m.index, text: m[0] });
    }
  }

  for (const run of capitalisedRuns(text)) {
    if (!containsTerm(ctx, normalise(run.text))) found.push(run);
  }

  found.push(...ungroundedRoles(text, context.map(normalise)));

  found.sort((a, b) => a.index - b.index);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const claim of found) {
    const key = claim.text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(claim.text);
  }
  return result;
}

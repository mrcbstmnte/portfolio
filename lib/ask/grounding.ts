// Plain-code grounding check: flags claims in a model answer (numbers, known
// vocabulary terms, capitalised names) that the context never mentioned, and
// roles (founded, led, owner…) that no single context sentence gives Marc.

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

// Role families: a role word in an answer is grounded by a form of its
// family in the context. Bare "found", "own", "head" and "run" are left out:
// "command not found" and "their own visitors" are nobody's role.
const ROLE_FAMILIES: Record<string, string[]> = {
  found: [
    'founded',
    'founder',
    'founders',
    'founding',
    'co-founded',
    'cofounded',
    'co-founder',
    'cofounder',
    'co-founders',
    'cofounders',
  ],
  own: ['owns', 'owned', 'owner', 'owners', 'owning'],
  ceo: ['ceo'],
  cto: ['cto'],
  cfo: ['cfo'],
  coo: ['coo'],
  president: ['president', 'presidents'],
  vp: ['vp'],
  chief: ['chief'],
  principal: ['principal'],
  head: ['heads', 'headed', 'heading', 'head of', 'headed up'],
  director: ['director', 'directors'],
  manage: ['manage', 'manages', 'managed', 'manager', 'managers', 'managing'],
  lead: ['lead', 'leads', 'led', 'leading', 'leader', 'leaders'],
  run: ['ran', 'runs', 'running'],
  spearhead: ['spearheaded', 'spearheading', 'spearheads', 'spearhead'],
  charge: ['in charge of'],
};

// Title nouns ground only from a chunk's title line or its "Role:" line:
// "a small team with the CTO" doesn't make anyone in it the CTO. Verb forms
// (led, managed, ran…) ground from any context sentence.
const TITLE_NOUNS = new Set([
  'ceo',
  'cto',
  'cfo',
  'coo',
  'director',
  'directors',
  'manager',
  'managers',
  'owner',
  'owners',
  'founder',
  'founders',
  'co-founder',
  'co-founders',
  'cofounder',
  'cofounders',
  'leader',
  'leaders',
  'head of',
  'president',
  'presidents',
  'vp',
  'chief',
  'principal',
]);

// The words that make an answer piece a role claim: every family form except
// "runs" and "running", which mostly mean something else in answers.
const ROLE_WORDS: [word: string, family: string][] = Object.entries(
  ROLE_FAMILIES,
)
  .flatMap(([family, forms]) =>
    forms
      .filter((form) => !['runs', 'running'].includes(form))
      .map((form): [string, string] => [form, family]),
  )
  // Longest first, so "co-founded" is reported instead of "founded".
  .sort((a, b) => b[0].length - a[0].length);

// Role forms never count as content words, so "leader" in an answer doesn't
// need the literal word "leader" in the context.
const ROLE_FORM_WORDS = new Set(
  Object.values(ROLE_FAMILIES)
    .flat()
    .flatMap((form) => form.split(/[^\p{L}]+/u)),
);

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
        (word) =>
          word.length >= 4 &&
          !CONTENT_STOPLIST.has(word) &&
          !ROLE_FORM_WORDS.has(word),
      ),
    ),
  ];
}

// A role word in an answer: word-bounded, any whitespace inside "head of".
function roleRegExp(word: string): RegExp {
  return new RegExp(
    `(?<![\\p{L}\\p{N}_])${escapeRegExp(word).replace(/ /g, '\\s+')}(?![\\p{L}\\p{N}_])`,
    'giu',
  );
}

// A role form in the context, but not inside a hyphenated compound: the
// "managed" in "admin-managed banner" is not anyone's role.
function hasRoleForm(sentence: string, form: string): boolean {
  return new RegExp(
    `(?<![\\p{L}\\p{N}_-])${escapeRegExp(form)}(?![\\p{L}\\p{N}_-])`,
    'iu',
  ).test(sentence);
}

// Answer pieces checked on their own: sentences (also "RESIST.Marc"),
// lines, bullets, dashes, ": ", ";" and clauses joined by ", and", ", then",
// ", as well as", "while", "and served"/"and was"/"and he"…
// No "i" flag: it would make \p{Lu} match "Next.js" and "tawk.to".
const ANSWER_BREAK =
  /[.!?]+(?=\s|$|\p{Lu})|\n+|•|;|[—–]|\s-\s|:(?=\s)|,\s*(?:and|but|while|whereas|then|as well as)\b|\s+(?:and|but)\s+(?=(?:was|is|has|had|also|then|later|[Hh]e|[Mm]arc)\b)|\s+and\s+(?=\p{L}+ed\b)|\s+while\b/gu;

// Context sentences end at . ! or ? followed by whitespace, or at a newline.
const CONTEXT_LINE = /\n+/u;
const CONTEXT_SENTENCE = /[.!?]+(?=\s|$)/u;

type ContextSentence = { text: string; titleLine: boolean };

// A chunk's first line is its title; chunks.ts writes roles as "Role: …".
function contextSentences(sections: string[]): ContextSentence[] {
  return sections.flatMap((section) =>
    section.split(CONTEXT_LINE).flatMap((line, i) => {
      const titleLine = i === 0 || /^\s*role:/iu.test(line);
      return line
        .split(CONTEXT_SENTENCE)
        .map(normalise)
        .filter((text) => text)
        .map((text) => ({ text, titleLine }));
    }),
  );
}

function answerPieces(text: string): Claim[] {
  const pieces: Claim[] = [];
  let start = 0;
  for (const m of text.matchAll(ANSWER_BREAK)) {
    pieces.push({ index: start, text: text.slice(start, m.index) });
    start = m.index + m[0].length;
  }
  pieces.push({ index: start, text: text.slice(start) });
  return pieces.filter((piece) => piece.text.trim());
}

// A piece of the answer that gives Marc a role is grounded only if a single
// context sentence (for a title noun, a title or "Role:" line) has a form of
// the same role family, at least half of the piece's content words, and the
// role's object: the first content word after the role word ("led RESIST"
// needs "resist"). A piece with no content words ("He led it.") uses the
// previous piece's; with none at all, the role is ungrounded.
function ungroundedRoles(answer: string, sections: string[]): Claim[] {
  // Keep "head of" whole across a line break (same length, so indexes hold).
  const text = answer.replace(/\bhead\s+of\b/giu, (m) => m.replace(/\s/g, ' '));
  const sentences = contextSentences(sections);
  const found: Claim[] = [];
  let previous: string[] = [];
  for (const piece of answerPieces(text)) {
    const own = contentWords(piece.text);
    if (own.length) previous = own;
    const words = own.length ? own : previous;
    const covered: [number, number][] = [];
    for (const [word, family] of ROLE_WORDS) {
      for (const m of piece.text.matchAll(roleRegExp(word))) {
        const start = m.index;
        const end = start + m[0].length;
        // Longer role words came first: "headed up" covers "headed".
        if (covered.some(([s, e]) => start < e && end > s)) continue;
        covered.push([start, end]);
        const object = contentWords(piece.text.slice(end))[0];
        const titleOnly = TITLE_NOUNS.has(word);
        const grounded =
          words.length > 0 &&
          sentences.some(
            (sentence) =>
              (!titleOnly || sentence.titleLine) &&
              ROLE_FAMILIES[family].some((form) =>
                hasRoleForm(sentence.text, form),
              ) &&
              (!object || containsTerm(sentence.text, object)) &&
              words.filter((w) => containsTerm(sentence.text, w)).length * 2 >=
                words.length,
          );
        if (!grounded) {
          found.push({
            index: piece.index + start,
            text: m[0].replace(/\s+/g, ' '),
          });
        }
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

  found.push(...ungroundedRoles(text, context));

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

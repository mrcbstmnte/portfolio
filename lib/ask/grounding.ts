// Plain-code grounding check: flags claims in a model answer (numbers, known
// vocabulary terms, capitalised names) that the context never mentioned.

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

export function findUngroundedClaims(
  answer: string,
  context: string,
  vocabulary: string[],
): string[] {
  const text = answer.replace(/’/g, "'");
  const ctx = normalise(context);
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

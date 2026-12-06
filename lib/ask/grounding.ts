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
  // Sentence adverbs and connectives ("Additionally, he…") are not names.
  'additionally',
  'however',
  'furthermore',
  'moreover',
  'overall',
  'notably',
  'then',
  'later',
  'previously',
  'currently',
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

// Qualifiers that make a number say more or less than the bare number. "~",
// "about", "around"… are approximate and support none of them.
const QUALIFIER_CLASSES = [
  [
    'over',
    'more than',
    'exceeding',
    'in excess of',
    'upwards of',
    'above',
    'beyond',
  ],
  ['at least'],
  ['nearly', 'almost'],
  ['under', 'less than'],
  ['up to', 'at most'],
];
const QUALIFIER = new RegExp(
  `(?<![\\p{L}])(${QUALIFIER_CLASSES.flat().join('|').replace(/ /g, '\\s+')})(?![\\p{L}])`,
  'giu',
);

// The qualifier within the 3 words before a number, if any: "over ₱10".
// "up to" or "under" right before a year ("from 2022 up to 2023") is a date
// range, not a qualifier.
function qualifierBefore(
  text: string,
  index: number,
  number: string,
): { index: number; qualifier: string } | undefined {
  const before = text.slice(0, index).replace(/\S*$/u, '');
  const window = before.match(/(?:\S+\s+){0,3}$/u)![0];
  const start = before.length - window.length;
  const year = /^(?:19|20)\d{2}$/u.test(number);
  const last = [...window.matchAll(QUALIFIER)]
    .filter(
      (m) =>
        !(
          year &&
          /^(?:up\s+to|under)$/iu.test(m[1]) &&
          /^\s*$/u.test(window.slice(m.index + m[0].length))
        ),
    )
    .at(-1);
  return last
    ? { index: start + last.index, qualifier: normalise(last[1]) }
    : undefined;
}

// "N+" (also "₱10M+"), "N or more", "N and over/upward" up to 3 words after
// a number ("₱10 million a month or more"): the same as "over N". Returns the
// end of the qualifier.
function qualifierAfter(text: string, end: number): number | undefined {
  const m = text
    .slice(end)
    .match(
      /^(?:\p{L}*\+|(?:\s+\p{L}+){0,3}\s+(?:or\s+(?:more|over|above)|and\s+(?:over|above|up|upwards?)(?!\s+(?:the|a|an|his|its|their|to)(?![\p{L}])))(?![\p{L}]))/iu,
    );
  return m ? end + m[0].length : undefined;
}

function qualifierClass(qualifier: string): number {
  return QUALIFIER_CLASSES.findIndex((c) => c.includes(qualifier));
}

// Whether the context has the number with a qualifier of the same class.
// "9+" and "10M+" count as "over" and "at least".
function contextQualifies(ctx: string, number: string, cls: number): boolean {
  const re = new RegExp(
    `(?<![\\d.])${escapeRegExp(number)}(?!\\d|\\.\\d)(?:\\p{L}*(\\+))?`,
    'gu',
  );
  for (const m of ctx.matchAll(re)) {
    if (m[1] && cls <= 1) return true;
    const q = qualifierBefore(ctx, m.index, number);
    if (q && qualifierClass(q.qualifier) === cls) return true;
  }
  return false;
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

// Answer pieces checked on their own: sentences, lines, bullets, dashes,
// ": ", ";" and clauses joined by ", and", ", then", ", as well as", "while",
// "and served"/"and was"/"and he"…
// A sentence ends at . ! or ? followed by whitespace or the end, so "Next.js",
// "ASP.NET" and "tawk.to" stay whole.
const ANSWER_BREAK =
  /[.!?]+(?=\s|$)|\n+|•|;|[—–]|\s-\s|:(?=\s)|,\s*(?:and|but|while|whereas|then|as well as)\b|\s+(?:and|but)\s+(?=(?:was|is|has|had|also|then|later|[Hh]e|[Mm]arc)\b)|\s+and\s+(?=\p{L}+ed\b)|\s+while\b/gu;

// Fewer breaks, for a second half-rule check: a dash or ", then" must not
// leave the role with only the words that happen to match ("led payment
// infrastructure at tawk.to — the Knowledgebase…").
const WIDE_BREAK =
  /[.!?]+(?=\s|$)|\n+|•|;|,\s*(?:and|but|while|whereas)\b|\s+(?:and|but)\s+(?=(?:was|is|has|had|also|then|later|[Hh]e|[Mm]arc)\b)|\s+while\b/gu;

// Whole answer sentences, for the entity rule.
const SENTENCE_BREAK = /[.!?]+(?=\s|$)|\n+/gu;

// Context sentences end at . ! or ? followed by whitespace, or at a newline.
const CONTEXT_LINE = /\n+/u;
const CONTEXT_SENTENCE = /[.!?]+(?=\s|$)/u;

// roleText drops infinitives: "a way to manage the contacts" says what
// customers needed, not that anyone managed anything.
type ContextSentence = {
  text: string;
  roleText: string;
  titleLine: boolean;
  chunk: number;
};

// A chunk's first line is its title; chunks.ts writes roles as "Role: …".
function contextSentences(sections: string[]): ContextSentence[] {
  return sections.flatMap((section, chunk) =>
    section.split(CONTEXT_LINE).flatMap((line, i) => {
      const titleLine = i === 0 || /^\s*role:/iu.test(line);
      return line
        .split(CONTEXT_SENTENCE)
        .map(normalise)
        .filter((text) => text)
        .map((text) => ({
          text,
          // Not the "to" in "tawk.to".
          roleText: text.replace(/(?<![\p{L}\p{N}_.])to\s+\p{L}+/gu, ''),
          titleLine,
          chunk,
        }));
    }),
  );
}

// Which chunks belong together, from the text chunks.ts writes: experience
// chunks by their "Company:" line, project chunks by the short project title
// their title line starts with ("RESIST — … — Context", "Valore (overview)").
function groupOf(section: string, chunk: number): string {
  const company = /^company:\s*(.+)$/imu.exec(section);
  if (company) return `company:${normalise(company[1])}`;
  const title = section.split('\n')[0];
  if (title.includes(' — ') || title.endsWith(' (overview)')) {
    const project = title.replace(/ \(overview\)$/u, '').split(' — ')[0];
    return `project:${normalise(project)}`;
  }
  return `chunk:${chunk}`;
}

// For each chunk, the text of every chunk in its group: a name counts as in
// the supporting chunk if any chunk of the same project or company has it.
function groupTexts(sections: string[]): string[] {
  const groups = sections.map(groupOf);
  const texts = new Map<string, string>();
  sections.forEach((section, i) => {
    const prior = texts.get(groups[i]);
    texts.set(
      groups[i],
      prior ? `${prior}\n${normalise(section)}` : normalise(section),
    );
  });
  return groups.map((group) => texts.get(group)!);
}

// A piece of the answer with its content words. A piece with none ("He led
// it.") takes the previous piece's.
type Piece = Claim & { words: string[] };

function splitPieces(text: string, breaks: RegExp): Piece[] {
  const raw: Claim[] = [];
  let start = 0;
  for (const m of text.matchAll(breaks)) {
    raw.push({ index: start, text: text.slice(start, m.index) });
    start = m.index + m[0].length;
  }
  raw.push({ index: start, text: text.slice(start) });
  let previous: string[] = [];
  return raw
    .filter((piece) => piece.text.trim())
    .map((piece) => {
      const own = contentWords(piece.text);
      if (own.length) previous = own;
      return { ...piece, words: own.length ? own : previous };
    });
}

function pieceAt(pieces: Piece[], index: number): Piece | undefined {
  return pieces.find(
    (piece) => index >= piece.index && index < piece.index + piece.text.length,
  );
}

// Words for the verbatim-neighbourhood check: punctuation is ignored, and
// hyphenated or apostrophised words stay whole.
const TOKEN = /[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*/gu;

function tokensOf(
  text: string,
): { index: number; end: number; word: string }[] {
  return [...text.matchAll(TOKEN)].map((m) => ({
    index: m.index,
    end: m.index + m[0].length,
    word: m[0].toLowerCase(),
  }));
}

// How many words on each side of a role word must match. One is not enough:
// "He was the CTO." matches "…a small team with the CTO."
const NEIGHBOURS = 2;

// The context sentences that have the role word at [start, end) of the answer
// sentence word for word, with the NEIGHBOURS words before and after it. Near
// a sentence edge, the context sentence must start or end there too. The
// answer must also have, right before that, every word of the context
// sentence from its start ("Partnered with engineers, product managers…"),
// so a changed frame ("was among the engineers, product managers…") fails.
function verbatimNeighbourhood(
  sentence: string,
  start: number,
  end: number,
  contextSentences: string[][],
): number[] {
  const tokens = tokensOf(sentence);
  const first = tokens.findIndex((t) => t.end > start);
  const last = tokens.findLastIndex((t) => t.index < end);
  if (first < 0 || last < first) return [];
  const atStart = first < NEIGHBOURS;
  const atEnd = last >= tokens.length - NEIGHBOURS;
  const from = Math.max(0, first - NEIGHBOURS);
  const words = tokens.map((t) => t.word);
  const want = words.slice(from, last + 1 + NEIGHBOURS);
  const found: number[] = [];
  contextSentences.forEach((ctxWords, s) => {
    for (let i = 0; i + want.length <= ctxWords.length; i++) {
      if (atStart && i !== 0) break;
      if (atEnd && i + want.length !== ctxWords.length) continue;
      if (
        i <= from &&
        want.every((w, j) => ctxWords[i + j] === w) &&
        ctxWords.slice(0, i).every((w, j) => words[from - i + j] === w)
      ) {
        found.push(s);
        return;
      }
    }
  });
  return found;
}

// The hyphenated word around a role word ("admin-managed"), if it is one.
function hyphenatedAround(
  text: string,
  start: number,
  end: number,
): string | undefined {
  const left = /[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*-$/u.exec(text.slice(0, start));
  const right = /^-[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/u.exec(text.slice(end));
  if (!left && !right) return undefined;
  return `${left?.[0] ?? ''}${text.slice(start, end)}${right?.[0] ?? ''}`;
}

function halfOf(words: string[], sentence: string): boolean {
  const matched = words.filter((w) => containsTerm(sentence, w)).length;
  return matched * 2 >= words.length;
}

// Whether an entity is a company or project name, or the start of one
// ("PayMongo" for "PayMongo Philippines Inc."). Entities are normalised.
function isName(entity: string, names: string[]): boolean {
  return names.some((name) => {
    const n = normalise(name);
    return (
      n === entity || n.startsWith(`${entity} `) || containsTerm(entity, n)
    );
  });
}

// The names in an answer sentence: capitalised runs, as rule 3 finds them,
// and lowercase vocabulary names such as "tawk.to".
function entitiesIn(sentence: string, vocabulary: string[]): string[] {
  const lowercaseNames = vocabulary.filter(
    (term) => /^\p{Ll}/u.test(term) && containsTerm(sentence, term),
  );
  return [
    ...capitalisedRuns(sentence).map((run) => normalise(run.text)),
    ...lowercaseNames.map(normalise),
  ];
}

// A piece of the answer that gives Marc a role is grounded only if a single
// context sentence (for a title noun, a title or "Role:" line):
// - has a form of the same role family;
// - has at least half of the piece's content words, and of the wider piece's
//   (cut with fewer breaks), so a role clause joined to others by "and" only
//   grounds when one sentence says them all;
// - has the role's object, the first content word after the role word and
//   before a comma and a verb ("led RESIST" needs "resist");
// - comes from a chunk that names every entity in the answer sentence
//   ("led payment infrastructure at Valore" needs Valore in that chunk).
// With no content words at all, the role is ungrounded.
function ungroundedRoles(
  answer: string,
  sections: string[],
  vocabulary: string[],
  names: string[],
): Claim[] {
  // Keep "head of" whole across a line break (same length, so indexes hold).
  const text = answer.replace(/\bhead\s+of\b/giu, (m) => m.replace(/\s/g, ' '));
  const sentences = contextSentences(sections);
  const chunkTexts = groupTexts(sections);
  const wide = splitPieces(text, WIDE_BREAK);
  const answerSentences = splitPieces(text, SENTENCE_BREAK);
  const sentenceWords = sentences.map((s) =>
    tokensOf(s.text).map((t) => t.word),
  );
  const ctx = normalise(sections.join('\n'));
  const found: Claim[] = [];
  for (const piece of splitPieces(text, ANSWER_BREAK)) {
    const covered: [number, number][] = [];
    for (const [word, family] of ROLE_WORDS) {
      for (const m of piece.text.matchAll(roleRegExp(word))) {
        const start = m.index;
        const end = start + m[0].length;
        // Longer role words came first: "headed up" covers "headed".
        if (covered.some(([s, e]) => start < e && end > s)) continue;
        covered.push([start, end]);
        const at = piece.index + start;
        const wideWords = pieceAt(wide, at)?.words ?? piece.words;
        const si = answerSentences.findIndex(
          (p) => at >= p.index && at < p.index + p.text.length,
        );
        // "admin-managed galleries": the role word is part of a compound the
        // context has whole, so it is not a role claim.
        const compound = hyphenatedAround(text, at, piece.index + end);
        if (
          compound &&
          new RegExp(
            `(?<![\\p{L}\\p{N}_-])${escapeRegExp(normalise(compound))}(?![\\p{L}\\p{N}_-])`,
            'u',
          ).test(ctx)
        ) {
          continue;
        }
        // "partnered with engineers, product managers, and stakeholders":
        // copied with both neighbouring words from one context sentence.
        const verbatim =
          si >= 0
            ? verbatimNeighbourhood(
                answerSentences[si].text,
                at - answerSentences[si].index,
                piece.index + end - answerSentences[si].index,
                sentenceWords,
              )
            : [];
        const entities = entitiesIn(
          si >= 0 ? answerSentences[si].text : piece.text,
          vocabulary,
        );
        // "Marc built Valore. He led…": a role sentence that names no company
        // or project is about the previous sentence's.
        if (si > 0 && !entities.some((e) => isName(e, names))) {
          entities.push(
            ...entitiesIn(answerSentences[si - 1].text, vocabulary).filter(
              (e) => isName(e, names),
            ),
          );
        }
        // A comma and a verb start a new clause ("Interim Technical Lead,
        // spearheaded…", "…, acting as…"): the object doesn't lie past it.
        const object = contentWords(
          piece.text.slice(end).split(/,\s*(?=\p{L}{2,}(?:ing|ed)\b)/u)[0],
        )[0];
        const titleOnly = TITLE_NOUNS.has(word);
        const named = (chunk: number) =>
          entities.every((entity) => containsTerm(chunkTexts[chunk], entity));
        const grounded =
          verbatim.some((s) => named(sentences[s].chunk)) ||
          (piece.words.length > 0 &&
            sentences.some(
              (sentence) =>
                (!titleOnly || sentence.titleLine) &&
                // A title noun in body text is someone else's title:
                // "partnered with … product managers" doesn't ground
                // "managed engineers".
                ROLE_FAMILIES[family].some(
                  (form) =>
                    (sentence.titleLine || !TITLE_NOUNS.has(form)) &&
                    hasRoleForm(sentence.roleText, form),
                ) &&
                (!object || containsTerm(sentence.text, object)) &&
                halfOf(piece.words, sentence.text) &&
                halfOf(wideWords, sentence.text) &&
                named(sentence.chunk),
            ));
        if (!grounded) {
          found.push({ index: at, text: m[0].replace(/\s+/g, ' ') });
        }
      }
    }
  }
  return found;
}

// context: one string per retrieved chunk (title + '\n' + text).
// names: company names and short project titles (AskIndex.names).
export function findUngroundedClaims(
  answer: string,
  context: string[],
  vocabulary: string[],
  names: string[] = [],
): string[] {
  const text = answer.replace(/’/g, "'");
  const ctx = normalise(context.join('\n'));
  const ctxNumbers = new Set(numbersIn(ctx));
  const found: Claim[] = [];

  const plain = text.replace(/(\d),(?=\d)/g, '$1');
  const ctxPlain = ctx.replace(/(\d),(?=\d)/g, '$1');
  for (const m of plain.matchAll(/\d+(?:\.\d+)?/g)) {
    if (!ctxNumbers.has(m[0])) {
      found.push({ index: m.index, text: m[0] });
      continue;
    }
    // "over ₱10 million" needs "over" (or "more than"…) in the context too.
    const end = m.index + m[0].length;
    const q = qualifierBefore(plain, m.index, m[0]);
    if (q && !contextQualifies(ctxPlain, m[0], qualifierClass(q.qualifier))) {
      found.push({
        index: q.index,
        text: plain.slice(q.index, end).replace(/\s+/g, ' '),
      });
      continue;
    }
    // "₱10+ million", "₱10 million or more": "over ₱10".
    const after = qualifierAfter(plain, end);
    if (after !== undefined && !contextQualifies(ctxPlain, m[0], 0)) {
      const start =
        m.index - plain.slice(0, m.index).match(/\p{Sc}*$/u)![0].length;
      found.push({
        index: start,
        text: plain.slice(start, after).replace(/\s+/g, ' '),
      });
    }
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

  found.push(...ungroundedRoles(text, context, vocabulary, names));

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

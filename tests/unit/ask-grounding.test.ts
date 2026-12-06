import { describe, expect, it } from 'vitest';
import { buildChunks, buildNames, buildVocabulary } from '@/lib/ask/chunks';
import { findUngroundedClaims } from '@/lib/ask/grounding';

const chunks = buildChunks();
const sections = (ids: (id: string) => boolean) =>
  chunks.filter((c) => ids(c.id)).map((c) => `${c.title}\n${c.text}`);
const context = sections(
  (id) => id.startsWith('experience-paymongo') || id === 'profile',
);
const paymongo = sections(
  (id) => id === 'experience-paymongo-philippines-inc-1',
);
const resist = sections(
  (id) => id.startsWith('project-resist-store') || id === 'profile',
);
// The context the reviewer used to find role-check bypasses.
const mixed = sections(
  (id) =>
    id.startsWith('project-resist-store') ||
    id.startsWith('experience-paymongo') ||
    id.startsWith('experience-tawk-to') ||
    id === 'profile',
);
const vocabulary = buildVocabulary();

describe('findUngroundedClaims', () => {
  it('faithful answer passes', () => {
    const answer =
      'At PayMongo, Marc was Interim Technical Lead for Direct Online Banking, handling ~₱10 million a month.';
    expect(findUngroundedClaims(answer, context, vocabulary)).toEqual([]);
  });

  it('a name followed by its abbreviation in parentheses is two names', () => {
    const answer =
      'At PayMongo, Marc led Direct Online Banking (DOB) payment infrastructure.';
    expect(findUngroundedClaims(answer, context, vocabulary)).not.toContain(
      'Direct Online Banking DOB',
    );
    expect(findUngroundedClaims(answer, context, vocabulary)).toEqual([]);
  });

  it('invented number is caught', () => {
    const answer =
      'At PayMongo, Marc was Interim Technical Lead, handling ~₱50 million a month.';
    expect(findUngroundedClaims(answer, context, vocabulary)).toContain('50');
  });

  it('invented company is caught', () => {
    const answer = 'Marc led QR Ph, and before that he worked at Google.';
    expect(findUngroundedClaims(answer, context, vocabulary)).toContain(
      'Google',
    );
  });

  it('invented tech is caught', () => {
    const result = findUngroundedClaims('He built it in Django.', context, [
      ...vocabulary,
      'Django',
    ]);
    expect(result).toContain('Django');
  });

  it('sentence starters are ignored', () => {
    // No role word here: 'Yes. He also led QR Ph.' (or "spearheaded") is a
    // role claim with no content words, which fails closed.
    expect(
      findUngroundedClaims('Yes. He also built QR Ph.', context, vocabulary),
    ).toEqual([]);
  });

  it('matches vocabulary terms with non-word characters', () => {
    const vocab = ['Node.js', 'C#'];
    expect(
      findUngroundedClaims(
        'uses node.js and c#.',
        ['uses node.js only'],
        vocab,
      ),
    ).toEqual(['c#']);
    expect(
      findUngroundedClaims('uses node.js', ['uses node.js'], vocab),
    ).toEqual([]);
  });

  it('returns each claim once, as written, in order', () => {
    const result = findUngroundedClaims(
      'He shipped 77 things, then 77 more at Google and Google again.',
      ['nothing relevant'],
      [],
    );
    expect(result).toEqual(['77', 'Google']);
  });

  describe('name matching', () => {
    const none: string[] = [];

    it('does not accept names that are fragments of context words', () => {
      expect(findUngroundedClaims('He used Go.', context, vocabulary)).toEqual([
        'Go',
      ]);
      expect(
        findUngroundedClaims(
          'He wrote Java backends.',
          ['uses JavaScript'],
          none,
        ),
      ).toEqual(['Java']);
      expect(
        findUngroundedClaims('He studied at MIT.', ['a commit log'], none),
      ).toEqual(['MIT']);
      expect(
        findUngroundedClaims('He worked at Union.', ['at UnionBank'], none),
      ).toEqual(['Union']);
    });

    it('checks whole non-ASCII and apostrophe names', () => {
      expect(
        findUngroundedClaims('He worked in Zürich.', ['Z and rich'], none),
      ).toEqual(['Zürich']);
      expect(
        findUngroundedClaims('He moved to São Paulo.', ['Paulo'], none),
      ).toEqual(['São Paulo']);
      expect(
        findUngroundedClaims("He wrote for O'Reilly.", ['O is here'], none),
      ).toEqual(["O'Reilly"]);
      expect(
        findUngroundedClaims('He worked in Zürich.', ['based in Zürich'], none),
      ).toEqual([]);
    });

    it('checks each side of a slash', () => {
      expect(
        findUngroundedClaims('He used AWS/GCP.', ['He used AWS'], none),
      ).toEqual(['GCP']);
    });

    it('checks mixed-case names starting lowercase', () => {
      expect(
        findUngroundedClaims('He built iOS apps.', ['He built apps'], none),
      ).toEqual(['iOS']);
      expect(
        findUngroundedClaims('He built iOS apps.', ['Built iOS apps'], none),
      ).toEqual([]);
    });

    it('ignores possessive suffixes on grounded names', () => {
      expect(
        findUngroundedClaims("PayMongo's QR Ph.", ['PayMongo QR Ph'], none),
      ).toEqual([]);
    });
  });

  describe('role words', () => {
    it('flags a role the context never gives Marc', () => {
      expect(
        findUngroundedClaims(
          'Marc led a streetwear store.',
          resist,
          vocabulary,
        ),
      ).toEqual(['led']);
      expect(
        findUngroundedClaims('Marc founded RESIST.', resist, vocabulary),
      ).toEqual(['founded']);
    });

    it('accepts a role stated in one section with the same content', () => {
      expect(
        findUngroundedClaims(
          'Marc was Interim Technical Lead at PayMongo.',
          paymongo,
          vocabulary,
        ),
      ).toEqual([]);
    });

    it('needs the role and most of the sentence in the same section', () => {
      // "led" is in the PayMongo section, the store words only in RESIST's.
      expect(
        findUngroundedClaims(
          'Marc led the streetwear store checkout.',
          [...paymongo, ...resist],
          vocabulary,
        ),
      ).toEqual(['led']);
    });

    it('matches any form of the same role family, case-insensitively', () => {
      expect(
        findUngroundedClaims(
          'He was the owner of the payments team.',
          ['Marc owned the payments team.'],
          [],
        ),
      ).toEqual([]);
      expect(
        findUngroundedClaims(
          'He was head of the payments team.',
          ['Marc headed the payments team.'],
          [],
        ),
      ).toEqual([]);
      expect(
        findUngroundedClaims(
          'He was CTO of the payments team.',
          ['Marc led the payments team.'],
          [],
        ),
      ).toEqual(['CTO']);
    });

    it('reports a co-founded claim once, as written', () => {
      expect(
        findUngroundedClaims('Marc co-founded the store.', ['nothing'], []),
      ).toEqual(['co-founded']);
    });

    it('does not end a sentence at a dot inside a word', () => {
      // Split at "Next." the role sentence would keep only "next" as content.
      expect(
        findUngroundedClaims(
          'He led the Next.js storefront rewrite.',
          ['Marc led the Next team.', 'Built the Next.js storefront rewrite.'],
          [],
        ),
      ).toEqual(['led']);
    });

    it('does not treat words containing a role word as roles', () => {
      expect(
        findUngroundedClaims('He misled nobody.', ['nothing'], []),
      ).toEqual([]);
    });
  });

  describe('role-check bypasses (review round 1)', () => {
    const check = (answer: string) =>
      findUngroundedClaims(answer, mixed, vocabulary);

    it('faithful PayMongo roles stay grounded', () => {
      expect(
        findUngroundedClaims(
          'Marc was Interim Technical Lead at PayMongo.',
          paymongo,
          vocabulary,
        ),
      ).toEqual([]);
      expect(
        findUngroundedClaims(
          'At PayMongo, Marc led Direct Online Banking (DOB) payment infrastructure.',
          paymongo,
          vocabulary,
        ),
      ).toEqual([]);
      expect(check('Marc was Interim Technical Lead at PayMongo.')).toEqual([]);
    });

    it('a role sentence with no content words takes the previous one', () => {
      expect(
        check('Marc built RESIST, a streetwear store. He led it.'),
      ).toEqual(['led']);
      expect(
        check('Marc built RESIST, a streetwear store. He was its CTO.'),
      ).toEqual(['CTO']);
    });

    it('a role sentence with no content words at all fails closed', () => {
      expect(check('He led.')).toEqual(['led']);
      // "QR Ph" is too short to be a content word, so nothing ties "led"
      // to a context sentence.
      expect(
        findUngroundedClaims('Yes. He also led QR Ph.', paymongo, vocabulary),
      ).toEqual(['led']);
    });

    it('the role and the content in different context sentences fail', () => {
      expect(
        findUngroundedClaims(
          'He was the owner of the payments team.',
          ['Payments team. Owned by: Marc.'],
          [],
        ),
      ).toEqual(['owner']);
    });

    it('newlines and bullets end a sentence', () => {
      expect(
        check(
          'Marc led RESIST\nMarc was Interim Technical Lead at PayMongo for Direct Online Banking',
        ),
      ).toEqual(['led']);
      expect(
        check(
          '- Marc led RESIST\n- Marc was Interim Technical Lead at PayMongo for Direct Online Banking',
        ),
      ).toEqual(['led']);
    });

    it('a multi-word role split across lines is still a role', () => {
      expect(check('Marc was head\nof RESIST.')).toEqual(['head of']);
    });

    it('the role and the content must share a context sentence', () => {
      // The PayMongo chunk says "leading" in one highlight and the banks in
      // another, so the old same-section rule accepted this.
      expect(
        check(
          'Marc led payment services for major Philippine banks, including UnionBank.',
        ),
      ).toEqual(['led']);
      // tawk.to's chunk mentions "the CTO", but not as Marc's role.
      expect(check('Marc was the CTO at tawk.to.')).toEqual(['CTO']);
    });

    it('a role inside a hyphenated compound in the context grounds nothing', () => {
      // RESIST's chunk says "admin-managed banner".
      expect(check('Marc managed the RESIST store.')).toEqual(['managed']);
    });

    it('catches other inflections of the role words', () => {
      expect(check('Marc cofounded RESIST.')).toEqual(['cofounded']);
      expect(check('Marc leads RESIST.')).toEqual(['leads']);
      expect(check('Marc was the leader of RESIST.')).toEqual(['leader']);
      expect(check('Marc heads RESIST.')).toEqual(['heads']);
      expect(check('Marc manages RESIST.')).toEqual(['manages']);
      expect(check('Marc was a co-founder of RESIST.')).toEqual(['co-founder']);
    });

    it('checks each clause of a compound sentence on its own', () => {
      expect(
        check(
          'Marc led RESIST and was Interim Technical Lead at PayMongo for Direct Online Banking.',
        ),
        // Round 3: "Lead" is flagged too, since RESIST is in the same answer
        // sentence but not in the PayMongo chunk (entity rule).
      ).toEqual(['led', 'Lead']);
      expect(
        check('Marc was Interim Technical Lead at PayMongo; he led RESIST.'),
      ).toEqual(['Lead', 'led']);
    });

    it('role words are not content words, so any family form matches', () => {
      expect(
        findUngroundedClaims(
          'Marc was leading and heading payments.',
          ['Marc led and headed payments.'],
          [],
        ),
      ).toEqual([]);
    });
  });

  describe('role-check bypasses (review round 2)', () => {
    const all = chunks.map((c) => `${c.title}\n${c.text}`);
    const checkAll = (answer: string) =>
      findUngroundedClaims(answer, all, vocabulary);
    const checkMixed = (answer: string) =>
      findUngroundedClaims(answer, mixed, vocabulary);

    it('faithful PayMongo roles stay grounded against every chunk', () => {
      expect(checkAll('Marc was Interim Technical Lead at PayMongo.')).toEqual(
        [],
      );
      expect(
        checkAll(
          'At PayMongo, Marc led Direct Online Banking (DOB) payment infrastructure.',
        ),
      ).toEqual([]);
    });

    it('a title someone else holds in the context grounds nothing', () => {
      expect(
        checkAll('Marc was the CTO of the Knowledgebase service.'),
      ).toContain('CTO');
      expect(
        checkAll(
          'Marc was the CTO at tawk.to, building a Knowledgebase service.',
        ),
      ).toContain('CTO');
      expect(
        checkAll(
          'At tawk.to, Marc was the CTO, building the Knowledgebase service and Contacts CRM.',
        ),
      ).toContain('CTO');
      expect(
        checkAll(
          'Marc was a manager who designed and shipped payment features.',
        ),
      ).toContain('manager');
      expect(
        checkAll(
          'Marc was a hiring manager who reviewed recruiters résumé downloads.',
        ),
      ).toContain('manager');
    });

    it('bare found, own and head in the context ground nothing', () => {
      expect(
        checkAll(
          'Marc founded the portfolio, with a terminal-flavoured look and a 404 page.',
        ),
      ).toContain('founded');
      expect(
        checkAll(
          'Marc owns the platform tawk.to customers use to support visitors.',
        ),
      ).toContain('owns');
    });

    it('more clause joiners split a role off, and its object must match', () => {
      for (const answer of [
        'Marc led RESIST and served as Interim Technical Lead at PayMongo for Direct Online Banking.',
        'Marc led RESIST, as well as being Interim Technical Lead at PayMongo for Direct Online Banking.',
        'Marc led RESIST — he was Interim Technical Lead at PayMongo for Direct Online Banking.',
        'Marc led RESIST: Interim Technical Lead at PayMongo for Direct Online Banking.',
        'Marc led RESIST, then was Interim Technical Lead at PayMongo for Direct Online Banking.',
      ]) {
        expect(checkMixed(answer), answer).toContain('led');
      }
    });

    it('the object of a role must be in the supporting sentence', () => {
      // "leading" and half of these words share a PayMongo sentence, but
      // "resist" (what he supposedly led) is not in it.
      expect(
        checkMixed(
          'Marc led RESIST technical design and architecture decisions for Direct Online Banking.',
        ),
      ).toContain('led');
    });

    it('checks the new verb forms and title nouns', () => {
      expect(
        checkAll(
          'Marc spearheaded the initial implementation of QR Ph payment processing.',
        ),
      ).toEqual([]);
      expect(checkAll('Marc ran code reviews at PayMongo.')).toEqual([]);
      expect(checkMixed('Marc spearheaded RESIST.')).toEqual(['spearheaded']);
      expect(checkMixed('Marc ran RESIST.')).toEqual(['ran']);
      expect(checkMixed('Marc was in charge of RESIST.')).toEqual([
        'in charge of',
      ]);
      expect(checkMixed('Marc headed up RESIST.')).toEqual(['headed up']);
      expect(checkMixed('Marc was the president of RESIST.')).toEqual([
        'president',
      ]);
      expect(checkMixed('Marc was the principal of RESIST.')).toEqual([
        'principal',
      ]);
      expect(checkMixed('Marc was chief of RESIST.')).toEqual(['chief']);
      expect(checkMixed('Marc was the vp of RESIST.')).toEqual(['vp']);
      // No content word ties the role to a sentence ("QR Ph" is too short).
      expect(
        findUngroundedClaims(
          'Yes. He also spearheaded QR Ph.',
          paymongo,
          vocabulary,
        ),
      ).toEqual(['spearheaded']);
    });
  });

  describe('role-check bypasses (review round 3)', () => {
    const all = chunks.map((c) => `${c.title}\n${c.text}`);
    const checkAll = (answer: string) =>
      findUngroundedClaims(answer, all, vocabulary);

    it('faithful PayMongo roles stay grounded', () => {
      expect(checkAll('Marc was Interim Technical Lead at PayMongo.')).toEqual(
        [],
      );
      expect(
        checkAll(
          'At PayMongo, Marc led Direct Online Banking (DOB) payment infrastructure.',
        ),
      ).toEqual([]);
    });

    it('a clause break does not shrink the words the half rule needs', () => {
      for (const answer of [
        'Marc led payment infrastructure at tawk.to — the Knowledgebase and Contacts CRM.',
        'Marc led payment infrastructure at tawk.to, then built the Knowledgebase and Contacts CRM.',
        'Marc led payment infrastructure at tawk.to and shipped the Knowledgebase and Contacts CRM.',
        'Marc led payment infrastructure at tawk.to: Knowledgebase, Contacts CRM and the event pipeline.',
        'Marc led payment infrastructure at Valore, as well as the storefront checkout and theming.',
        'Marc led payment infrastructure at RESIST and handled stock reservations.',
      ]) {
        expect(checkAll(answer), answer).toContain('led');
      }
    });

    it('every entity in a role sentence must be in the supporting chunk', () => {
      for (const [answer, role] of [
        ['Marc led payment infrastructure at tawk.to.', 'led'],
        ['Marc led payment infrastructure at Valore.', 'led'],
        ['Marc led payment infrastructure at RESIST.', 'led'],
        [
          'Marc led technical design and architecture decisions for RESIST.',
          'led',
        ],
        ['At tawk.to, Marc was Interim Technical Lead.', 'Lead'],
        ['At tawk.to — Marc was Interim Technical Lead.', 'Lead'],
        [
          'Valore — Marc led technical design and architecture decisions for Direct Online Banking.',
          'led',
        ],
        ["Marc was RESIST's Interim Technical Lead.", 'Lead'],
        [
          'Marc spearheaded the initial implementation of RESIST.',
          'spearheaded',
        ],
        ['Marc ran code reviews at RESIST.', 'ran'],
      ]) {
        expect(checkAll(answer), answer).toContain(role);
      }
    });
  });

  describe('role-check residuals (round 4)', () => {
    const all = chunks.map((c) => `${c.title}\n${c.text}`);
    const names = buildNames();
    const check = (answer: string) =>
      findUngroundedClaims(answer, all, vocabulary, names);

    it('a role form right after "to" in the context grounds nothing', () => {
      // tawk.to's chunk: customers needed "a way to manage the contacts".
      for (const answer of [
        'Marc managed the Knowledgebase at tawk.to.',
        'Marc managed the contacts at tawk.to.',
        'At tawk.to Marc managed the contacts they talk to.',
      ]) {
        expect(check(answer), answer).toContain('managed');
      }
    });

    it('a role sentence with no name borrows the previous sentence names', () => {
      for (const [answer, role] of [
        [
          'Marc built Valore. He led technical design and architecture decisions.',
          'led',
        ],
        ['Marc worked at tawk.to. He was Interim Technical Lead.', 'Lead'],
        ['Marc built RESIST. He ran code reviews.', 'ran'],
        [
          'Marc worked on Valore.\nHe spearheaded the initial implementation of QR Ph.',
          'spearheaded',
        ],
      ]) {
        expect(check(answer), answer).toContain(role);
      }
    });

    it('borrowed or own names that match the supporting chunk pass', () => {
      for (const answer of [
        'Marc worked at PayMongo. He was Interim Technical Lead.',
        // SplitDragon: "Led front-end development, building customer-facing
        // landing pages". Ruby on Rails and React.js aren't company names.
        'Marc has worked with Ruby on Rails and React.js. He led front-end development.',
        'Marc has worked at tawk.to, PayMongo and Montani. At PayMongo he was Interim Technical Lead.',
      ]) {
        expect(check(answer), answer).toEqual([]);
      }
    });

    it('a name elsewhere in the same project counts as in the chunk', () => {
      // The supporting sentence is in the DOB "What I did" chunk; PayMongo is
      // named in the same project's "Context" chunk.
      expect(
        check(
          'At PayMongo, Marc owned technical design and architecture decisions for the DOB infrastructure.',
        ),
      ).toEqual([]);
    });

    it('faithful PayMongo roles stay grounded', () => {
      expect(check('Marc was Interim Technical Lead at PayMongo.')).toEqual([]);
      expect(
        check(
          'At PayMongo, Marc led Direct Online Banking (DOB) payment infrastructure.',
        ),
      ).toEqual([]);
    });
  });

  describe('false alarms from the 9b re-test', () => {
    // The chunks retrieved for "What did he do at PayMongo?", in order.
    const retrieved = [
      'profile',
      'project-direct-online-banking-payments-context',
      'experience-paymongo-philippines-inc-1',
      'experience-paymongo-philippines-inc-2',
      'project-resist-store-what-i-did',
      'project-resist-store-overview',
      'experience-akubo-software-philippines-inc-1',
      'project-white-label-ecommerce-platform-problem',
      'project-knowledgebase-and-crm-what-i-did',
      'skills-data-storage',
      'project-knowledgebase-and-crm-overview',
      'skills-testing',
    ].map((id) => {
      const chunk = chunks.find((c) => c.id === id);
      if (!chunk) throw new Error(`missing chunk ${id}`);
      return `${chunk.title}\n${chunk.text}`;
    });
    const names = buildNames();
    const check = (answer: string) =>
      findUngroundedClaims(answer, retrieved, vocabulary, names);

    // The raw Qwen3.5-2B answers from task-9-results/results-9b-run{1,2,3}.
    const run1 =
      'Marc led the initial implementation of QR Ph payment processing and built and maintained Direct Online Banking (DOB) payment services supporting ~₱10 million in monthly volume. He acted as Interim Technical Lead, spearheaded the initial implementation of QR Ph payment processing, and built and maintained payment services processing online banking transactions through major Philippine banks. He also ran code reviews and set testing standards that raised code quality and maintainability across the team.';
    const run2 =
      'Marc served as an Interim Technical Lead from 2023 to 2023, acting as the lead for Direct Online Banking (DOB) payment infrastructure that processed over ₱10 million in monthly volume. He spearheaded the initial implementation of QR Ph payment processing and built and maintained payment services for online banking transactions through major Philippine banks like BPI and UnionBank. Additionally, he led code reviews and set testing standards that raised code quality and maintainability across the team.';
    const run3 =
      'Marc worked as a Senior Software Engineer and Interim Technical Lead at PayMongo Philippines Inc. from 2023, leading technical design and architecture decisions for Direct Online Banking (DOB) payment infrastructure supporting over ₱10 million in monthly volume. He spearheaded the initial implementation of QR Ph payment processing and built and maintained payment services processing online banking transactions through major Philippine banks like BPI and UnionBank. Additionally, he built and maintained payment services powering transactions through Philippine banks, mentored junior engineers, and set testing standards that raised code quality and maintainability across the team.';

    // The wide rule is strict: "spearheaded X and built Y" must be said by
    // one sentence. The answer prompt asks for one fact per sentence instead.
    it('the run 3 answer flags "over ₱10" and the "and"-joined "spearheaded"', () => {
      expect(check(run3)).toEqual(['over ₱10', 'spearheaded']);
      expect(check(run3.replace('over ₱10', '~₱10'))).toEqual(['spearheaded']);
    });

    it('runs 1 and 2 flag "led" where the site says spearheaded or ran', () => {
      expect(check(run1)).toEqual(['led']);
      expect(check(run2)).toEqual(['over ₱10', 'spearheaded', 'led']);
    });

    it('run 3 written one fact per sentence, numbers as the site writes them, passes', () => {
      expect(
        check(
          'Marc worked as a Senior Software Engineer and Interim Technical Lead at PayMongo Philippines Inc. from 2023, leading technical design and architecture decisions for Direct Online Banking (DOB) payment infrastructure supporting ~₱10 million in monthly volume. He spearheaded the initial implementation of QR Ph payment processing. He built and maintained payment services processing online banking transactions through major Philippine banks like BPI and UnionBank. He mentored junior engineers and set testing standards that raised code quality and maintainability across the team.',
        ),
      ).toEqual([]);
    });

    it('a sentence adverb is not a name', () => {
      for (const adverb of [
        'Additionally',
        'Also',
        'However',
        'Furthermore',
        'Moreover',
        'Overall',
        'Notably',
        'In addition',
        'Then',
        'Later',
        'Previously',
        'Currently',
        'Before',
        'After',
      ]) {
        const answer = `${adverb}, he ran code reviews and set testing standards that raised code quality and maintainability across the team.`;
        expect(check(answer), answer).toEqual([]);
      }
    });

    it('a title is not followed by an object across a comma and a verb', () => {
      for (const answer of [
        'He acted as Interim Technical Lead, spearheaded the initial implementation of QR Ph payment processing.',
        'Marc served as an Interim Technical Lead from 2023 to 2023, acting as the lead for Direct Online Banking (DOB) payment infrastructure.',
      ]) {
        expect(check(answer), answer).toEqual([]);
      }
    });

    it('a role joined to another fact by "and" is flagged; one claim per sentence passes', () => {
      // No single sentence says both, so the model must split them.
      expect(
        check(
          'He spearheaded the initial implementation of QR Ph payment processing and built and maintained payment services processing online banking transactions through major Philippine banks like BPI and UnionBank.',
        ),
      ).toEqual(['spearheaded']);
      expect(
        check(
          'He spearheaded the initial implementation of QR Ph payment processing. He built and maintained payment services processing online banking transactions through major Philippine banks like BPI and UnionBank.',
        ),
      ).toEqual([]);
    });

    it('still flags wrong objects and clauses from elsewhere', () => {
      for (const [answer, role] of [
        // The site says "Ran code reviews", not led.
        [
          'Additionally, he led code reviews and set testing standards that raised code quality and maintainability across the team.',
          'led',
        ],
        // An object after a comma that doesn't start a new verb still counts.
        ['Marc was Interim Technical Lead, for the streetwear store.', 'Lead'],
        // The split-off clause is not about PayMongo.
        [
          'He spearheaded the initial implementation of QR Ph payment processing and shipped the race-safe storefront checkout with stock reservations and theming.',
          'spearheaded',
        ],
        ['Marc was Interim Technical Lead, building the RESIST store.', 'Lead'],
        [
          'Marc acted as Interim Technical Lead, leading the streetwear store.',
          'leading',
        ],
      ]) {
        expect(check(answer), answer).toContain(role);
      }
    });

    it('a dash, colon or ", then" never lets the clause after it pass on its own', () => {
      // Each appositive is said somewhere in the same company or project,
      // but not as what Marc led or spearheaded.
      const all = chunks.map((c) => `${c.title}\n${c.text}`);
      for (const [answer, role] of [
        [
          'At Montani, Marc led migration of the payment gateway — the Valore multi-storefront, white-label e-commerce platform supporting unlimited branded storefronts from a single shared codebase.',
          'led',
        ],
        [
          "Marc led technical design for Direct Online Banking — the initial implementation of QR Ph payment processing, expanding the company's supported payment rails.",
          'led',
        ],
        [
          "Marc led front-end development — the company's online marketplace platform for sellers, technical decisions and development planning.",
          'led',
        ],
        [
          'Marc acted as Interim Technical Lead from 2022 — developed and maintained Direct Online Banking payment services powering transactions through Philippine banks.',
          'Lead',
        ],
        [
          'Marc led migration of the payment gateway: customizable storefront pages, transactional email templates, sign-up, checkout, and order confirmation flows.',
          'led',
        ],
        [
          "Marc led front-end development, then maintained and developed the company's online marketplace platform for sellers.",
          'led',
        ],
      ]) {
        expect(
          findUngroundedClaims(answer, all, vocabulary, names),
          answer,
        ).toContain(role);
      }
    });

    it('a clause joined by "and" needs its verb in the sentence that says it', () => {
      // The site says built, developed, designed or led; never architected
      // or launched.
      const all = chunks.map((c) => `${c.title}\n${c.text}`);
      for (const [answer, role] of [
        [
          'Marc spearheaded the initial implementation of QR Ph payment processing and architected Direct Online Banking (DOB) payment services powering transactions through Philippine banks.',
          'spearheaded',
        ],
        [
          "Marc led migration of the platform's payment gateway and launched the multi-storefront white-label e-commerce platform from concept to production.",
          'led',
        ],
        [
          'Marc spearheaded the initial implementation of QR Ph payment processing and designed the Direct Online Banking payment infrastructure supporting monthly payment volume.',
          'spearheaded',
        ],
        [
          "Marc led front-end development and architected the company's online marketplace platform for sellers.",
          'led',
        ],
        [
          'Marc spearheaded QR Ph payment processing and architected BPI and UnionBank integrations.',
          'spearheaded',
        ],
      ]) {
        expect(
          findUngroundedClaims(answer, all, vocabulary, names),
          answer,
        ).toContain(role);
      }
    });

    it('an "and" clause must match its supporting sentence almost word for word', () => {
      // Each pairs a real verb with a wrong object or name from the same
      // company or project.
      const all = chunks.map((c) => `${c.title}\n${c.text}`);
      for (const [answer, role] of [
        [
          'Marc spearheaded QR Ph payment processing and developed QR Ph payment services powering transactions through Philippine banks.',
          'spearheaded',
        ],
        [
          'Marc spearheaded QR Ph payment processing and improved reliability of QR Ph services.',
          'spearheaded',
        ],
        [
          'Marc spearheaded QR Ph payment processing and partnered with BPI and UnionBank to design payment features.',
          'spearheaded',
        ],
        [
          'Marc spearheaded QR Ph payment processing and translated BPI requirements into QR Ph implementations.',
          'spearheaded',
        ],
        [
          'Marc acted as Interim Technical Lead and mentored junior software engineers on QR Ph.',
          'Lead',
        ],
        [
          'Marc spearheaded QR Ph payment processing and owned technical design for the entire company.',
          'owned',
        ],
        [
          'Marc led the migration of the payment gateway and developed transactional email templates for the payment gateway.',
          'led',
        ],
      ]) {
        expect(
          findUngroundedClaims(answer, all, vocabulary, names),
          answer,
        ).toContain(role);
      }
    });

    it('an overstating or understating qualifier needs the same one in the context', () => {
      // The site says "~₱10 million in monthly payment volume".
      for (const [answer, claim] of [
        [
          'Direct Online Banking supported over ₱10 million in monthly payment volume.',
          'over ₱10',
        ],
        [
          'Direct Online Banking supported more than ₱10 million in monthly payment volume.',
          'more than ₱10',
        ],
        [
          'Direct Online Banking supported at least ₱10 million in monthly payment volume.',
          'at least ₱10',
        ],
        [
          'Direct Online Banking supported nearly ₱10 million in monthly payment volume.',
          'nearly ₱10',
        ],
        [
          'Direct Online Banking supported up to ₱10 million in monthly payment volume.',
          'up to ₱10',
        ],
        [
          'Direct Online Banking supported under ₱10 million in monthly payment volume.',
          'under ₱10',
        ],
        [
          'Direct Online Banking supported at most ₱10 million in monthly payment volume.',
          'at most ₱10',
        ],
        [
          'Direct Online Banking supported in excess of ₱10 million in monthly payment volume.',
          'in excess of ₱10',
        ],
        [
          'Direct Online Banking supported upwards of ₱10 million in monthly payment volume.',
          'upwards of ₱10',
        ],
        [
          'Direct Online Banking supported above ₱10 million in monthly payment volume.',
          'above ₱10',
        ],
        [
          'Direct Online Banking supported beyond ₱10 million in monthly payment volume.',
          'beyond ₱10',
        ],
        // "N+", "N or more" and "N and over" say "over N".
        [
          'Direct Online Banking supported ₱10+ million in monthly payment volume.',
          '₱10+',
        ],
        [
          'Direct Online Banking supported ₱10 million or more in monthly payment volume.',
          '₱10 million or more',
        ],
        [
          'Direct Online Banking supported ₱10 million and over in monthly payment volume.',
          '₱10 million and over',
        ],
      ]) {
        expect(check(answer), answer).toEqual([claim]);
      }
    });

    it('approximate or matching qualifiers pass', () => {
      for (const answer of [
        'Direct Online Banking supported ~₱10 million in monthly payment volume.',
        'Direct Online Banking supported about ₱10 million in monthly payment volume.',
        'Direct Online Banking supported around ₱10 million in monthly payment volume.',
        'Direct Online Banking supported ₱10 million in monthly payment volume.',
        // The profile says "9+ years".
        'Marc has over 9 years of experience.',
        'Marc has more than 9 years of experience.',
        'Marc has 9+ years of experience.',
        'Marc has 9 or more years of experience.',
        // "up to" or "under" right before a year is a date range.
        'Marc worked at PayMongo from 2022 up to 2023.',
        'Marc worked at PayMongo up to 2023.',
      ]) {
        expect(check(answer), answer).toEqual([]);
      }
    });

    it('a "+" after a unit, or "or more"/"and upward" after a few words, says "over N"', () => {
      const dob = ['Direct Online Banking\nDOB supported ~₱10M a month.'];
      for (const [answer, claim] of [
        ['DOB supported ₱10M+ a month.', '₱10M+'],
        [
          'DOB supported ₱10 million a month or more.',
          '₱10 million a month or more',
        ],
        ['DOB supported ₱10 million and upward.', '₱10 million and upward'],
        ['DOB supported ₱10 million and upwards.', '₱10 million and upwards'],
      ]) {
        expect(
          findUngroundedClaims(answer, dob, vocabulary, names),
          answer,
        ).toEqual([claim]);
      }
      expect(
        findUngroundedClaims(
          'Marc has 9+ years of experience.',
          ['Profile\nMarc has 9+ years of experience.'],
          vocabulary,
          names,
        ),
      ).toEqual([]);
      expect(
        findUngroundedClaims(
          'DOB supported ₱10M+ a month.',
          ['Direct Online Banking\nDOB supported ₱10M+ a month.'],
          vocabulary,
          names,
        ),
      ).toEqual([]);
    });
  });

  describe('false alarms from the 9c re-test (verbatim compounds)', () => {
    const names = buildNames();
    const retrieved = (ids: string[]) =>
      ids.map((id) => {
        const chunk = chunks.find((c) => c.id === id);
        if (!chunk) throw new Error(`missing chunk ${id}`);
        return `${chunk.title}\n${chunk.text}`;
      });
    // The chunks retrieved for "What did he do at PayMongo?" and "What was
    // RESIST?", in order.
    const paymongoCtx = retrieved([
      'profile',
      'project-direct-online-banking-payments-context',
      'experience-paymongo-philippines-inc-1',
      'experience-paymongo-philippines-inc-2',
      'project-resist-store-what-i-did',
      'project-resist-store-overview',
      'experience-akubo-software-philippines-inc-1',
      'project-white-label-ecommerce-platform-problem',
      'project-knowledgebase-and-crm-what-i-did',
      'skills-data-storage',
      'project-knowledgebase-and-crm-overview',
      'skills-testing',
    ]);
    const resistCtx = retrieved([
      'profile',
      'project-resist-store-context',
      'project-resist-store-problem',
      'project-resist-store-impact',
      'project-resist-store-overview',
      'project-resist-store-what-i-did',
      'skills-devops-tooling',
      'skills-testing',
      'skills-frameworks-libraries',
      'project-white-label-ecommerce-platform-problem',
      'experience-rakuten-travel-xchange-1',
      'project-white-label-ecommerce-platform-impact',
      'project-portfolio-impact',
      'skills-languages-runtimes',
      'education',
      'project-direct-online-banking-payments-what-i-did',
      'project-direct-online-banking-payments-context',
      'skills-data-storage',
    ]);
    const atPaymongo = (answer: string) =>
      findUngroundedClaims(answer, paymongoCtx, vocabulary, names);
    const atResist = (answer: string) =>
      findUngroundedClaims(answer, resistCtx, vocabulary, names);

    // The raw Qwen3.5-2B answers from task-9-results/results-9c-run1, rows 1
    // and 3, think block stripped.
    const row1 = [
      'Marc served as an Interim Technical Lead from 2023-01 to 2023-07, leading technical design and architecture decisions for Direct Online Banking (DOB) payment infrastructure supporting ~₱10 million in monthly payment volume.',
      "He spearheaded the initial implementation of QR Ph payment processing, expanding the company's supported payment rails.",
      'He built and maintained payment services processing online banking transactions through major Philippine banks, including BPI and UnionBank.',
      'He partnered with engineers, product managers, and stakeholders to design and ship payment features from architecture through launch.',
      'He ran code reviews and set testing standards that raised code quality and maintainability across the team.',
    ].join('\n');
    const row3 = [
      'Marc built a streetwear store with race-safe checkout that prevented overselling by using a single stock count across all sales channels.',
      'He integrated PayMongo for multiple payment methods including GCash, Maya, QR Ph, card, and GrabPay with signed, idempotent webhooks.',
      'He implemented a system where checkout holds units until expiration and frees them when abandoned, with no cron jobs or queues.',
      'Marc handled edge cases where payments land after their hold expires by recording them as paid and flagging oversold status for admin.',
      'He built a unified "Record a sale" flow that synchronized in-person, social media, and pop-up sales with website orders into the same transaction.',
      'Marc maintained an auditable ledger for all stock changes and added order confirmation emails, shipping fees, and admin-managed galleries.',
    ].join('\n');

    it('"product managers" copied word for word with its neighbours passes', () => {
      expect(atPaymongo(row1)).toEqual([]);
    });

    it('"admin-managed" passes when the context has the whole compound', () => {
      expect(atResist(row3)).toEqual([]);
    });

    it('still flags a role that only shares the word, not its neighbours', () => {
      expect(atPaymongo('Marc worked as a product manager.')).toContain(
        'manager',
      );
      expect(atPaymongo('Marc was among the product managers.')).toContain(
        'managers',
      );
      expect(atResist('Marc managed the admin galleries.')).toContain(
        'managed',
      );
      // Found by the sweep: a short neighbourhood ("the CTO" at a sentence
      // end) or someone else's title ("product managers") is not Marc's role.
      const all = chunks.map((c) => `${c.title}\n${c.text}`);
      expect(
        findUngroundedClaims(
          'Marc worked at tawk.to. He was the CTO.',
          all,
          vocabulary,
          names,
        ),
      ).toContain('CTO');
      expect(atPaymongo('Marc managed engineers.')).toContain('managed');
      expect(
        atPaymongo(
          'Marc managed engineers, product managers and stakeholders at PayMongo.',
        ),
      ).toContain('managed');
      expect(
        atPaymongo('Marc was among product managers and stakeholders.'),
      ).toContain('managers');
      // The list is copied but the verb frame is changed: the site says
      // "Partnered with engineers, product managers, and stakeholders".
      for (const answer of [
        'Marc worked at PayMongo as engineers, product managers and stakeholders.',
        'Marc was among the engineers, product managers, and stakeholders at PayMongo.',
        'Marc was one of the engineers, product managers and stakeholders at PayMongo.',
        'At PayMongo, Marc worked as one of the engineers, product managers, and stakeholders.',
      ]) {
        expect(atPaymongo(answer), answer).toContain('managers');
      }
      // A compound the context doesn't have is still a role word.
      expect(atResist('Marc built self-managed storefronts.')).toContain(
        'managed',
      );
      // The site says "leading technical design…", not led.
      expect(
        atPaymongo(
          'Marc led the Direct Online Banking (DOB) payment infrastructure at PayMongo, processing online transactions through major Philippine banks.',
        ),
      ).toContain('led');
    });
  });
});

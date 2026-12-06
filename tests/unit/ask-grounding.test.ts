import { describe, expect, it } from 'vitest';
import { buildChunks, buildVocabulary } from '@/lib/ask/chunks';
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
    expect(
      findUngroundedClaims('Yes. He also led QR Ph.', context, vocabulary),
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
          ['Payments team. Owned by: Marc.'],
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
});

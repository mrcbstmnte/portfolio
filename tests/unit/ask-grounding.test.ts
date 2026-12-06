import { describe, expect, it } from 'vitest';
import { buildChunks, buildVocabulary } from '@/lib/ask/chunks';
import { findUngroundedClaims } from '@/lib/ask/grounding';

const chunks = buildChunks();
const context = chunks
  .filter((c) => c.id.startsWith('experience-paymongo') || c.id === 'profile')
  .map((c) => c.text)
  .join('\n\n');
const vocabulary = buildVocabulary();

describe('findUngroundedClaims', () => {
  it('faithful answer passes', () => {
    const answer =
      'At PayMongo, Marc was Interim Technical Lead for Direct Online Banking, handling ~₱10 million a month.';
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
      findUngroundedClaims('uses node.js and c#.', 'uses node.js only', vocab),
    ).toEqual(['c#']);
    expect(findUngroundedClaims('uses node.js', 'uses node.js', vocab)).toEqual(
      [],
    );
  });

  it('returns each claim once, as written, in order', () => {
    const result = findUngroundedClaims(
      'He shipped 77 things, then 77 more at Google and Google again.',
      'nothing relevant',
      [],
    );
    expect(result).toEqual(['77', 'Google']);
  });
});

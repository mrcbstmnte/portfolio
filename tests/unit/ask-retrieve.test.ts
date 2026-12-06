import { describe, expect, it } from 'vitest';
import { estimateTokens, retrieve } from '@/lib/ask/retrieve';
import type { AskIndex, IndexedChunk } from '@/lib/ask/types';

const chunk = (
  id: string,
  embedding: number[],
  text = 'x'.repeat(40),
): IndexedChunk => ({ id, title: id, text, url: `/${id}`, embedding });

const index: AskIndex = {
  contentHash: 'h',
  embedModel: 'm',
  vocabulary: [],
  names: [],
  chunks: [
    chunk('profile', [0, 0, 1]),
    chunk('c', [0, 1, 0]),
    chunk('b', [0.6, 0.8, 0]),
    chunk('a', [1, 0, 0]),
  ],
};

describe('estimateTokens', () => {
  it('is ceil(length / 4)', () => {
    expect(estimateTokens('abcde')).toBe(2);
  });
});

describe('retrieve', () => {
  it('always includes profile first', () => {
    const { chunks } = retrieve(index, [1, 0, 0]);
    expect(chunks[0].id).toBe('profile');
  });

  it('orders the rest by similarity', () => {
    const ids = retrieve(index, [1, 0, 0]).chunks.map((c) => c.id);
    expect(ids).toEqual(['profile', 'a', 'b', 'c']);
  });

  it('respects the token budget', () => {
    const big: AskIndex = {
      ...index,
      chunks: [
        chunk('profile', [0, 0, 1]),
        chunk('a', [1, 0, 0], 'x'.repeat(4000)),
        chunk('b', [0.6, 0.8, 0]),
      ],
    };
    const ids = retrieve(big, [1, 0, 0], 100).chunks.map((c) => c.id);
    expect(ids).toEqual(['profile', 'b']);
  });

  it('reports bestScore excluding profile', () => {
    expect(retrieve(index, [0, 0, 1]).bestScore).toBe(0);
    expect(retrieve(index, [1, 0, 0]).bestScore).toBe(1);
  });
});

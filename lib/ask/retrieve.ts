import { CONTEXT_BUDGET_TOKENS } from './config';
import type { AskIndex, IndexedChunk } from './types';

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

const chunkTokens = (chunk: IndexedChunk): number =>
  estimateTokens(`${chunk.title}\n${chunk.text}`);

const dot = (a: number[], b: number[]): number => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
};

export function retrieve(
  index: AskIndex,
  query: number[],
  budget: number = CONTEXT_BUDGET_TOKENS,
): { chunks: IndexedChunk[]; bestScore: number } {
  const profile = index.chunks.find((c) => c.id === 'profile');
  const ranked = index.chunks
    .filter((c) => c.id !== 'profile')
    .map((chunk) => ({ chunk, score: dot(chunk.embedding, query) }))
    .sort((x, y) => y.score - x.score);

  const chunks: IndexedChunk[] = [];
  let used = 0;
  if (profile) {
    chunks.push(profile);
    used += chunkTokens(profile);
  }
  for (const { chunk } of ranked) {
    const cost = chunkTokens(chunk);
    if (used + cost > budget) continue;
    chunks.push(chunk);
    used += cost;
  }

  return { chunks, bestScore: ranked.length ? ranked[0].score : 0 };
}

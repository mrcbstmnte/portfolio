import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EMBED_MODEL_ID } from '@/lib/ask/config';
import { buildChunks, buildNames, contentHash } from '@/lib/ask/chunks';
import type { AskIndex } from '@/lib/ask/types';

const index = JSON.parse(
  readFileSync(join(process.cwd(), 'public/ask/index.json'), 'utf8'),
) as AskIndex;

describe('ask index', () => {
  it('index is fresh', () => {
    expect(
      index.contentHash,
      'public/ask/index.json is stale: run npm run ask:index and commit it',
    ).toBe(contentHash(buildChunks(), EMBED_MODEL_ID));
  });

  it('every chunk has a 384-dimension unit embedding', () => {
    for (const chunk of index.chunks) {
      expect(chunk.embedding).toHaveLength(384);
      const norm = Math.sqrt(
        chunk.embedding.reduce((sum, v) => sum + v * v, 0),
      );
      expect(Math.abs(norm - 1)).toBeLessThan(1e-3);
    }
  });

  it('names match buildNames()', () => {
    expect(index.names).toEqual(buildNames());
  });

  it('names are company names and short project titles', () => {
    const names = buildNames();
    for (const name of [
      'PayMongo Philippines Inc.',
      'tawk.to',
      'RESIST',
      'Valore',
    ]) {
      expect(names).toContain(name);
    }
    expect(names.some((n) => n.includes(' — '))).toBe(false);
  });

  it('ids match buildChunks()', () => {
    expect(index.chunks.map((c) => c.id)).toEqual(
      buildChunks().map((c) => c.id),
    );
  });
});

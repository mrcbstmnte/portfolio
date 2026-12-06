import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pipeline } from '@huggingface/transformers';
import {
  buildChunks,
  buildNames,
  buildVocabulary,
  contentHash,
} from '@/lib/ask/chunks';
import { EMBED_MODEL_ID } from '@/lib/ask/config';
import type { AskIndex } from '@/lib/ask/types';

const OUTPUT = join(process.cwd(), 'public/ask/index.json');

async function main() {
  const chunks = buildChunks();
  const extractor = await pipeline('feature-extraction', EMBED_MODEL_ID, {
    dtype: 'q8',
  });

  const indexed: AskIndex['chunks'] = [];
  for (const chunk of chunks) {
    const output = await extractor(`${chunk.title}\n${chunk.text}`, {
      pooling: 'mean',
      normalize: true,
    });
    const embedding = Array.from(output.data as Float32Array).map(
      (v) => Math.round(v * 1e5) / 1e5,
    );
    indexed.push({ ...chunk, embedding });
  }

  const index: AskIndex = {
    contentHash: contentHash(chunks, EMBED_MODEL_ID),
    embedModel: EMBED_MODEL_ID,
    vocabulary: buildVocabulary(),
    names: buildNames(),
    chunks: indexed,
  };

  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, `${JSON.stringify(index, null, 2)}\n`);
  console.log(`Wrote ${indexed.length} chunks to ${OUTPUT}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

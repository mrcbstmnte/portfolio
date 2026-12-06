import { pipeline } from '@huggingface/transformers';
import { EMBED_MODEL_ID } from './config';

// Must match scripts/build-ask-index.ts exactly (model, dtype, pooling,
// normalisation) so query vectors are comparable with the committed index.
const extractorPromise = pipeline('feature-extraction', EMBED_MODEL_ID, {
  dtype: 'q8',
});

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

extractorPromise.then(
  () => self.postMessage({ type: 'ready' }),
  (error: unknown) =>
    self.postMessage({ type: 'error', message: errorMessage(error) }),
);

self.onmessage = async (event: MessageEvent) => {
  const data = event.data as { type?: string; id?: number; text?: string };
  if (data.type !== 'embed' || typeof data.id !== 'number') return;
  const { id } = data;
  try {
    const extractor = await extractorPromise;
    const output = await extractor(data.text ?? '', {
      pooling: 'mean',
      normalize: true,
    });
    const vector = Array.from(output.data as Float32Array);
    self.postMessage({ type: 'embedding', id, vector });
  } catch (error) {
    self.postMessage({ type: 'error', id, message: errorMessage(error) });
  }
};

/// <reference types="@webgpu/types" />

// The chat model's weights are f16, so WebLLM refuses to load it without the
// shader-f16 feature. Such devices get the fallback, not a dead-end retry.
export async function detectWebGPU(): Promise<boolean> {
  try {
    if (!navigator.gpu) return false;
    const adapter = await navigator.gpu.requestAdapter();
    return !!adapter && adapter.features.has('shader-f16');
  } catch {
    return false;
  }
}

// WebLLM's errors for a browser or GPU that can't run the model. They cross
// the worker boundary as strings ("Name: message"), so match on the name.
const UNSUPPORTED_ERROR =
  /\b(?:ShaderF16SupportError|FeatureSupportError|WebGPUNotAvailableError|WebGPUNotFoundError)\b/;

export function isUnsupportedError(error: unknown): boolean {
  const text =
    error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return UNSUPPORTED_ERROR.test(text);
}

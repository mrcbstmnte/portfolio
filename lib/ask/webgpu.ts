/// <reference types="@webgpu/types" />

export async function detectWebGPU(): Promise<boolean> {
  try {
    return !!navigator.gpu && (await navigator.gpu.requestAdapter()) !== null;
  } catch {
    return false;
  }
}

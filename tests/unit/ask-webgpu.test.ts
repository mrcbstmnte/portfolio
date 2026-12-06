import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectWebGPU, isUnsupportedError } from '@/lib/ask/webgpu';

function stubGpu(gpu: unknown) {
  vi.stubGlobal('navigator', { gpu });
}

describe('detectWebGPU', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is true for an adapter with shader-f16', async () => {
    stubGpu({
      requestAdapter: async () => ({ features: new Set(['shader-f16']) }),
    });
    expect(await detectWebGPU()).toBe(true);
  });

  it('is false for an adapter without shader-f16', async () => {
    stubGpu({ requestAdapter: async () => ({ features: new Set() }) });
    expect(await detectWebGPU()).toBe(false);
  });

  it('is false without WebGPU, an adapter, or when the request throws', async () => {
    stubGpu(undefined);
    expect(await detectWebGPU()).toBe(false);
    stubGpu({ requestAdapter: async () => null });
    expect(await detectWebGPU()).toBe(false);
    stubGpu({
      requestAdapter: async () => {
        throw new Error('blocked');
      },
    });
    expect(await detectWebGPU()).toBe(false);
  });
});

describe('isUnsupportedError', () => {
  it('matches WebLLM feature and WebGPU errors, as Errors or strings', () => {
    expect(
      isUnsupportedError(
        new Error(
          'ShaderF16SupportError: This model requires WebGPU extension shader-f16',
        ),
      ),
    ).toBe(true);
    expect(
      isUnsupportedError('FeatureSupportError: This model requires feature x'),
    ).toBe(true);
    const named = new Error('WebGPU is not supported');
    named.name = 'WebGPUNotAvailableError';
    expect(isUnsupportedError(named)).toBe(true);
    expect(isUnsupportedError('WebGPUNotFoundError: Cannot find WebGPU')).toBe(
      true,
    );
  });

  it('does not match network, storage or device-lost errors', () => {
    expect(isUnsupportedError(new Error('Network error'))).toBe(false);
    expect(isUnsupportedError(new Error('QuotaExceededError'))).toBe(false);
    expect(
      isUnsupportedError('DeviceLostError: The WebGPU device was lost'),
    ).toBe(false);
  });
});

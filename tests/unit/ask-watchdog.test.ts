import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withWatchdog } from '@/lib/ask/watchdog';

const limits = { idleMs: 45_000, totalMs: 180_000 };

// A task that reports progress every gapMs, steps times, then resolves.
function ticking(gapMs: number, steps: number) {
  return async (onProgress: () => void) => {
    for (let i = 0; i < steps; i++) {
      await new Promise((resolve) => setTimeout(resolve, gapMs));
      onProgress();
    }
    return 'done';
  };
}

describe('withWatchdog', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('lets a slow task finish while it keeps making progress', async () => {
    // 90 s in total, never more than 30 s of silence.
    const result = withWatchdog(ticking(30_000, 3), limits);
    await vi.advanceTimersByTimeAsync(90_000);
    await expect(result).resolves.toBe('done');
  });

  it('fails a task that goes quiet for the idle limit', async () => {
    const result = withWatchdog(() => new Promise<never>(() => {}), limits);
    const caught = expect(result).rejects.toThrow('Stopped responding');
    await vi.advanceTimersByTimeAsync(45_000);
    await caught;
  });

  it('fails a task that stalls after some progress', async () => {
    const result = withWatchdog(async (onProgress) => {
      await new Promise((resolve) => setTimeout(resolve, 10_000));
      onProgress();
      return new Promise<never>(() => {});
    }, limits);
    const caught = expect(result).rejects.toThrow('Stopped responding');
    await vi.advanceTimersByTimeAsync(54_999);
    await vi.advanceTimersByTimeAsync(1);
    await caught;
  });

  it('fails a task that trickles progress past the total cap', async () => {
    const result = withWatchdog(ticking(10_000, 100), limits);
    const caught = expect(result).rejects.toThrow('Took too long');
    await vi.advanceTimersByTimeAsync(180_000);
    await caught;
  });

  it('passes on a task error and ignores a result after it fired', async () => {
    await expect(
      withWatchdog(async () => {
        throw new Error('Device lost');
      }, limits),
    ).rejects.toThrow('Device lost');

    let finish: (value: string) => void = () => {};
    const late = withWatchdog(
      () => new Promise<string>((resolve) => (finish = resolve)),
      limits,
    );
    const caught = expect(late).rejects.toThrow('Stopped responding');
    await vi.advanceTimersByTimeAsync(45_000);
    finish('too late');
    await caught;
    expect(vi.getTimerCount()).toBe(0);
  });
});

// Runs a task that reports progress, and fails it when it goes quiet for
// idleMs (a lost GPU or a dead worker) or runs past totalMs overall. A slow
// but working model keeps reporting progress, so it isn't cut off. Progress
// or a result after the watchdog fired is ignored.
export function withWatchdog<T>(
  run: (onProgress: () => void) => Promise<T>,
  { idleMs, totalMs }: { idleMs: number; totalMs: number },
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let done = false;
    let idle: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      done = true;
      clearTimeout(idle);
      clearTimeout(total);
    };
    const fail = (reason: string) => () => {
      if (done) return;
      finish();
      reject(new Error(reason));
    };
    const total = setTimeout(fail('Took too long'), totalMs);
    const onProgress = () => {
      if (done) return;
      clearTimeout(idle);
      idle = setTimeout(fail('Stopped responding'), idleMs);
    };
    onProgress();
    run(onProgress).then(
      (value) => {
        if (done) return;
        finish();
        resolve(value);
      },
      (error: unknown) => {
        if (done) return;
        finish();
        reject(error);
      },
    );
  });
}

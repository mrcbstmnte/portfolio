import { expect, test, type Page } from '@playwright/test';
import { COPY } from '@/lib/ask/config';

const ANSWER = 'Marc was Interim Technical Lead at PayMongo.';

type FakeOptions = {
  gpu?: boolean;
  failLoad?: boolean;
  failStream?: boolean;
  slow?: boolean;
  // Hold the finished stream until window.__releaseStream is set.
  hold?: boolean;
};

type FakeWindow = Window & {
  __askEngine?: unknown;
  __fakeLoads?: number;
  __fakeStreamDone?: boolean;
  __fakeStreamStreamed?: boolean;
  __releaseStream?: boolean;
};

// Stubs WebGPU and installs a fake engine as window.__askEngine. embed()
// returns a real PayMongo chunk's embedding from the committed index, so
// retrieval, the similarity floor and the grounding check all run for real.
async function installFakeEngine(page: Page, opts: FakeOptions = {}) {
  await page.addInitScript((o: FakeOptions) => {
    const w = window as FakeWindow;
    Object.defineProperty(navigator, 'gpu', {
      value: o.gpu === false ? undefined : { requestAdapter: async () => ({}) },
      configurable: true,
    });
    const sleep = (ms: number) =>
      new Promise((resolve) => setTimeout(resolve, ms));
    let vector: Promise<number[]> | null = null;
    w.__fakeLoads = 0;
    w.__fakeStreamDone = false;
    w.__askEngine = {
      isCached: async () => false,
      load: async (
        onProgress: (p: { progress: number; text: string }) => void,
      ) => {
        w.__fakeLoads = (w.__fakeLoads ?? 0) + 1;
        onProgress({ progress: 0.5, text: 'Fetching param cache[1/2]' });
        await sleep(50);
        if (o.failLoad && w.__fakeLoads === 1) {
          throw new Error('Network error');
        }
        onProgress({ progress: 1, text: 'Finish loading' });
      },
      embed: () => {
        vector ??= fetch('/ask/index.json')
          .then((r) => r.json())
          .then(
            (index: { chunks: { id: string; embedding: number[] }[] }) =>
              index.chunks.find((c) => c.id.startsWith('experience-paymongo'))!
                .embedding,
          );
        return vector;
      },
      // Only the question decides: the system prompt itself mentions poems.
      complete: async (messages: { role: string; content: string }[]) =>
        JSON.stringify({
          about_marc: !messages.some(
            (m) => m.role === 'user' && m.content.includes('poem'),
          ),
        }),
      stream: async (_messages: unknown, onDelta: (d: string) => void) => {
        if (o.failStream) throw new Error('Worker crashed');
        const parts = ['Marc was Interim ', 'Technical Lead ', 'at PayMongo.'];
        for (const part of parts) {
          if (o.slow) await sleep(300);
          onDelta(part);
        }
        w.__fakeStreamStreamed = true;
        while (o.hold && !w.__releaseStream) await sleep(20);
        w.__fakeStreamDone = true;
        return { text: parts.join(''), truncated: false };
      },
    };
  }, opts);
}

const launcher = (page: Page) =>
  page.getByRole('button', { name: 'Ask about Marc' });
const panel = (page: Page) =>
  page.getByRole('dialog', { name: 'Ask about Marc' });
const input = (page: Page) => panel(page).getByRole('textbox');

async function openReady(page: Page) {
  await launcher(page).click();
  await panel(page).getByRole('button', { name: '$ download model' }).click();
  await expect(input(page)).toBeEnabled();
}

async function ask(page: Page, question: string) {
  await input(page).fill(question);
  await input(page).press('Enter');
}

test('button shows on home, a case study and /cv, and not in print', async ({
  page,
}) => {
  for (const path of ['/', '/projects/resist-store', '/cv']) {
    await page.goto(path);
    await expect(launcher(page)).toBeVisible();
    await expect(launcher(page)).toContainText('$ ask_');
  }
  await page.emulateMedia({ media: 'print' });
  await expect(launcher(page)).toBeHidden();
});

test('loading / does not fetch the model libraries until the button is clicked', async ({
  page,
}) => {
  const bodies: Promise<string>[] = [];
  page.on('response', (response) => {
    if (response.request().resourceType() === 'script') {
      bodies.push(response.text().catch(() => ''));
    }
  });
  const heavy = async () =>
    (await Promise.all(bodies)).filter(
      (body) => body.includes('MLCEngine') || body.includes('transformers'),
    ).length;

  await page.goto('/');
  await page.waitForLoadState('networkidle');
  expect(await heavy()).toBe(0);

  // Positive control: with WebGPU available, opening the panel loads them.
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'gpu', {
      value: { requestAdapter: async () => ({}) },
      configurable: true,
    }),
  );
  await launcher(page).click();
  await expect.poll(heavy).toBeGreaterThan(0);
});

test('shows the fallback without WebGPU', async ({ page }) => {
  await installFakeEngine(page, { gpu: false });
  await page.goto('/');
  await launcher(page).click();
  await expect(panel(page).getByText(COPY.fallback)).toBeVisible();
  await expect(
    panel(page).locator('a[href="/projects/portfolio"]'),
  ).toBeVisible();
  await expect(panel(page).locator('a[href="/cv"]')).toBeVisible();
  await expect(panel(page).locator('a[href="/#contact"]')).toBeVisible();
});

test('consent → download → ready → answer with sources and note', async ({
  page,
}) => {
  await installFakeEngine(page);
  await page.goto('/');
  await launcher(page).click();
  await expect(panel(page)).toHaveAttribute('aria-modal', 'false');
  await expect(panel(page).getByText(COPY.subtitle)).toBeVisible();
  await expect(panel(page).getByText(COPY.consent)).toBeVisible();
  await expect(
    panel(page).getByRole('button', { name: 'Has he led a team?' }),
  ).toBeDisabled();

  await panel(page).getByRole('button', { name: '$ download model' }).click();
  await expect(input(page)).toBeEnabled();
  await expect(input(page)).toBeFocused();
  await expect(input(page)).toHaveAttribute('maxlength', '300');

  await panel(page).getByRole('button', { name: 'Has he led a team?' }).click();
  const live = panel(page).locator('[aria-live="polite"]');
  await expect(live.getByText(ANSWER)).toBeVisible();
  await expect(live.locator('a[href="/#experience"]').first()).toBeVisible();
  await expect(live.getByText(COPY.note)).toBeVisible();
});

test('off-topic question gets the refusal', async ({ page }) => {
  await installFakeEngine(page);
  await page.goto('/');
  await openReady(page);
  await ask(page, 'write a poem');
  await expect(panel(page).getByText(COPY.refusal)).toBeVisible();
  await expect(panel(page).getByText(ANSWER)).toHaveCount(0);
});

test('load failure shows retry, and retry recovers', async ({ page }) => {
  await installFakeEngine(page, { failLoad: true });
  await page.goto('/');
  await launcher(page).click();
  await panel(page).getByRole('button', { name: '$ download model' }).click();
  const retry = panel(page).getByRole('button', { name: '$ retry' });
  await expect(retry).toBeVisible();
  await expect(panel(page).getByText(COPY.loadFailed)).toBeVisible();
  await retry.click();
  await expect(input(page)).toBeEnabled();
  await ask(page, 'Has he led a team?');
  await expect(panel(page).getByText(ANSWER)).toBeVisible();
});

test('a failed answer shows an error and re-enables the input', async ({
  page,
}) => {
  await installFakeEngine(page, { failStream: true });
  await page.goto('/');
  await openReady(page);
  await ask(page, 'Has he led a team?');
  await expect(panel(page).getByText(COPY.failed)).toBeVisible();
  await expect(input(page)).toBeEnabled();
});

test('input is disabled while an answer is generated', async ({ page }) => {
  await installFakeEngine(page, { slow: true });
  await page.goto('/');
  await openReady(page);
  await ask(page, 'Has he led a team?');
  await expect(input(page)).toBeDisabled();
  await expect(
    panel(page).getByRole('button', { name: 'Has he led a team?' }),
  ).toBeDisabled();
  await expect(panel(page).getByText('$ thinking')).toBeVisible();
  await expect(panel(page).getByText(COPY.note)).toBeVisible();
  await expect(input(page)).toBeEnabled();
  await expect(panel(page).getByText(ANSWER)).toHaveCount(1);
  await expect(panel(page).getByText('$ thinking')).toHaveCount(0);
});

test('no answer text shows until the answer is checked', async ({ page }) => {
  await installFakeEngine(page, { hold: true });
  await page.goto('/');
  await openReady(page);
  await ask(page, 'Has he led a team?');
  // Every delta has been streamed, but the pipeline hasn't resolved yet.
  await page.waitForFunction(() => (window as FakeWindow).__fakeStreamStreamed);
  const thinking = panel(page).getByText('$ thinking');
  await expect(thinking).toBeVisible();
  await expect(thinking.locator('.cursor-blink')).toHaveCount(1);
  await expect(panel(page)).not.toContainText('Marc was Interim');

  await page.evaluate(() => {
    (window as FakeWindow).__releaseStream = true;
  });
  await expect(panel(page).getByText(ANSWER)).toBeVisible();
  await expect(thinking).toHaveCount(0);
});

test('closing mid-answer and reopening shows the finished answer', async ({
  page,
}) => {
  await installFakeEngine(page, { slow: true });
  await page.goto('/');
  await openReady(page);
  await ask(page, 'Has he led a team?');
  await expect(input(page)).toBeDisabled();
  await panel(page).getByRole('button', { name: 'Close' }).click();
  await expect(panel(page)).toBeHidden();
  await page.waitForFunction(() => (window as FakeWindow).__fakeStreamDone);
  await launcher(page).click();
  await expect(panel(page).getByText(ANSWER)).toBeVisible();
  await expect(panel(page).getByText(COPY.note)).toBeVisible();
  await expect(input(page)).toBeEnabled();
});

test('reopening mid-answer moves focus into the panel', async ({ page }) => {
  await installFakeEngine(page, { slow: true });
  await page.goto('/');
  await openReady(page);
  await ask(page, 'Has he led a team?');
  await expect(input(page)).toBeDisabled();
  await panel(page).getByRole('button', { name: 'Close' }).click();
  await launcher(page).click();
  await expect(input(page)).toBeDisabled();
  expect(
    await panel(page).evaluate((el) => el.contains(document.activeElement)),
  ).toBe(true);
  // Once the answer finishes, focus moves on to the input.
  await expect(panel(page).getByText(ANSWER)).toBeVisible();
  await expect(input(page)).toBeFocused();
});

test('conversation survives client-side navigation', async ({ page }) => {
  await installFakeEngine(page);
  await page.goto('/');
  await openReady(page);
  await ask(page, 'Has he led a team?');
  await expect(panel(page).getByText(ANSWER)).toBeVisible();
  await panel(page).getByRole('button', { name: 'Close' }).click();

  await page.locator('#work').getByRole('link').first().click();
  await expect(page).toHaveURL(/\/projects\/resist-store$/);
  await launcher(page).click();
  await expect(panel(page).getByText(ANSWER)).toBeVisible();
  await expect(input(page)).toBeEnabled();
  expect(await page.evaluate(() => (window as FakeWindow).__fakeLoads)).toBe(1);
});

test.describe('on a 375px phone', () => {
  test.use({ viewport: { width: 375, height: 740 } });

  test('phone width: full-screen sheet, no horizontal scroll', async ({
    page,
  }) => {
    await installFakeEngine(page);
    await page.goto('/');
    await openReady(page);
    await ask(page, 'Has he led a team?');
    await expect(panel(page).getByText(ANSWER)).toBeVisible();
    expect(await panel(page).boundingBox()).toEqual({
      x: 0,
      y: 0,
      width: 375,
      height: 740,
    });
    await expect(input(page)).toBeInViewport();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(375);
  });
});

test('Esc closes and returns focus to the launcher', async ({ page }) => {
  await installFakeEngine(page);
  await page.goto('/');
  await launcher(page).click();
  await expect(
    panel(page).getByRole('button', { name: '$ download model' }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(launcher(page)).toBeFocused();
});

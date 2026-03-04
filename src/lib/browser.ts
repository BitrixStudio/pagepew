import { Browser, BrowserContext, chromium, Page } from "playwright";

export type LaunchOptions = {
  headless: boolean;
};

export type ContextOptions = {
  width: number;
  height: number;
  deviceScaleFactor: number;
  userAgent?: string;
};

export async function withPage<T>(
  launchOpts: LaunchOptions,
  ctxOpts: ContextOptions,
  fn: (args: {
    browser: Browser;
    context: BrowserContext;
    page: Page;
  }) => Promise<T>,
): Promise<T> {
  const browser = await chromium.launch({ headless: launchOpts.headless });
  const context = await browser.newContext({
    viewport: { width: ctxOpts.width, height: ctxOpts.height },
    deviceScaleFactor: ctxOpts.deviceScaleFactor,
    userAgent: ctxOpts.userAgent,
  });

  const page = await context.newPage();

  try {
    return await fn({ browser, context, page });
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

export async function disableAnimations(page: Page) {
  await page.addInitScript(() => {
    const d = (globalThis as any).document;
    if (!d) return;

    const style = d.createElement("style");
    style.setAttribute("data-pagepew", "disable-animations");
    style.textContent = `
      *, *::before, *::after {
        animation: none !important;
        transition: none !important;
        scroll-behavior: auto !important;
        caret-color: transparent !important;
      }
    `;
    d.documentElement.appendChild(style);
  });

  page.on("load", async () => {
    await page.evaluate(() => {
      const d = (globalThis as any).document;
      if (!d) return;
      if (d.querySelector('style[data-pagepew="disable-animations"]')) return;

      const style = d.createElement("style");
      style.setAttribute("data-pagepew", "disable-animations");
      style.textContent = `
        *, *::before, *::after {
          animation: none !important;
          transition: none !important;
          scroll-behavior: auto !important;
          caret-color: transparent !important;
        }
      `;
      d.documentElement.appendChild(style);
    });
  });
}

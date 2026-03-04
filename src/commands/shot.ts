import { Command } from "commander";
import { withPage, disableAnimations } from "../lib/browser.js";

type WaitUntil = "load" | "domcontentloaded" | "networkidle";

export function shotCommand() {
  const cmd = new Command("shot")
    .argument("<url>", "URL to capture")
    .requiredOption("--out <file>", "Output file, e.g. shot.png")
    .option("--width <n>", "Viewport width", "1280")
    .option("--height <n>", "Viewport height", "800")
    .option("--scale <n>", "Device scale factor", "1")
    .option("--full-page", "Full page screenshot", false)
    .option("--wait <mode>", "load|domcontentloaded|networkidle", "networkidle")
    .option("--timeout <ms>", "Navigation timeout ms", "30000")
    .option("--disable-animations", "Disable CSS animations/transitions", true)
    .option("--headed", "Run headed (not headless)", false)
    .action(async (url, opts) => {
      const width = parseInt(opts.width, 10);
      const height = parseInt(opts.height, 10);
      const scale = parseFloat(opts.scale);
      const timeout = parseInt(opts.timeout, 10);
      const waitUntil = opts.wait as WaitUntil;

      await withPage(
        { headless: !opts.headed },
        { width, height, deviceScaleFactor: scale },
        async ({ page }) => {
          if (opts.disableAnimations) await disableAnimations(page);

          await page.goto(url, { waitUntil, timeout });
          await page.screenshot({ path: opts.out, fullPage: !!opts.fullPage });
          console.log(`Wrote ${opts.out}`);
        },
      );
    });

  return cmd;
}

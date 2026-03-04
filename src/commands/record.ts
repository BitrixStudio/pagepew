import { Command } from "commander";
import { mkdtemp, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { withPage, disableAnimations } from "../lib/browser.js";

type WaitUntil = "load" | "domcontentloaded" | "networkidle";

function runFFmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn("ffmpeg", args, { stdio: "inherit" });
    p.on("error", reject);
    p.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}`));
    });
  });
}

export function recordCommand() {
  const cmd = new Command("record")
    .argument("<url>", "URL to record")
    .requiredOption("--out <file>", "Output file (.mp4 or .gif)")
    .option("--width <n>", "Viewport width", "1280")
    .option("--height <n>", "Viewport height", "800")
    .option("--scale <n>", "Device scale factor", "1")
    .option("--wait <mode>", "load|domcontentloaded|networkidle", "networkidle")
    .option("--timeout <ms>", "Navigation timeout ms", "30000")
    .option("--fps <n>", "Frames per second", "15")
    .option("--duration <sec>", "Duration seconds", "6")
    .option("--scroll", "Enable scrolling while recording", false)
    .option("--speed <pxPerSec>", "Scroll speed px/sec", "900")
    .option("--disable-animations", "Disable CSS animations/transitions", true)
    .option("--headed", "Run headed (not headless)", false)
    .action(async (url, opts) => {
      const width = parseInt(opts.width, 10);
      const height = parseInt(opts.height, 10);
      const scale = parseFloat(opts.scale);
      const timeout = parseInt(opts.timeout, 10);
      const waitUntil = opts.wait as WaitUntil;

      const fps = parseInt(opts.fps, 10);
      const durationSec = parseFloat(opts.duration);
      const totalFrames = Math.max(1, Math.floor(fps * durationSec));
      const speed = parseFloat(opts.speed); // px/sec

      const outFile: string = opts.out;
      const ext = path.extname(outFile).toLowerCase();
      if (ext !== ".mp4" && ext !== ".gif") {
        throw new Error(`--out must end with .mp4 or .gif (got ${outFile})`);
      }

      const framesDir = await mkdtemp(path.join(tmpdir(), "pagepew-frames-"));
      await mkdir(framesDir, { recursive: true });

      try {
        await withPage(
          { headless: !opts.headed },
          { width, height, deviceScaleFactor: scale },
          async ({ page }) => {
            if (opts.disableAnimations) await disableAnimations(page);

            await page.goto(url, { waitUntil, timeout });

            const frameIntervalMs = 1000 / fps;
            const scrollPerFrame = (opts.scroll ? speed : 0) / fps;

            for (let i = 0; i < totalFrames; i++) {
              const frameName = `frame_${String(i).padStart(6, "0")}.png`;
              const framePath = path.join(framesDir, frameName);

              if (opts.scroll && scrollPerFrame > 0) {
                await page.evaluate(
                  (dy) => (globalThis as any).scrollBy(0, dy),
                  scrollPerFrame,
                );
              }

              await page.screenshot({ path: framePath });

              await page.waitForTimeout(frameIntervalMs);
            }
          },
        );

        const inputPattern = path.join(framesDir, "frame_%06d.png");

        if (ext === ".mp4") {
          // MP4 encode
          await runFFmpeg([
            "-y",
            "-framerate",
            String(fps),
            "-i",
            inputPattern,
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            outFile,
          ]);
        } else {
          // Simple GIF encode (Quality tuning comes later)
          await runFFmpeg([
            "-y",
            "-framerate",
            String(fps),
            "-i",
            inputPattern,
            outFile,
          ]);
        }

        console.log(`Wrote ${outFile}`);
      } finally {
        await rm(framesDir, { recursive: true, force: true }).catch(() => {});
      }
    });

  return cmd;
}

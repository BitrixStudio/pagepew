import { Command } from "commander";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { withPage, disableAnimations } from "../lib/browser.js";
import { mkdtemp, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";

type WaitUntil = "load" | "domcontentloaded" | "networkidle";

type Flow = {
  baseUrl?: string;
  viewport?: { width?: number; height?: number; deviceScaleFactor?: number };
  output?: { file: string; fps?: number };
  options?: {
    waitUntil?: WaitUntil;
    timeoutMs?: number;
    disableAnimations?: boolean;
    headed?: boolean;
  };
  steps: Step[];
};

type Step =
  | { goto: string; waitUntil?: WaitUntil; timeoutMs?: number }
  | { click: { selector: string } }
  | { waitForSelector: string; timeoutMs?: number }
  | { waitForURL: string; timeoutMs?: number }
  | { sleep: { ms: number } }
  | {
      scroll: { mode: "continuous"; speedPxPerSec: number; durationMs: number };
    }
  | { screenshot: { out: string; fullPage?: boolean } }
  | { recordStart: {} }
  | { recordStop: {} };

function runFFmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn("ffmpeg", args, { stdio: "inherit" });
    p.on("error", reject);
    p.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}`)),
    );
  });
}

function resolveUrl(baseUrl: string | undefined, target: string): string {
  if (/^https?:\/\//i.test(target)) return target;
  if (!baseUrl)
    throw new Error(`Relative goto "${target}" needs baseUrl in flow.json`);
  return new URL(target, baseUrl).toString();
}

export function runFlowCommand() {
  const cmd = new Command("run")
    .argument("<flow.json>", "Flow script file")
    .action(async (flowPath) => {
      const abs = path.resolve(process.cwd(), flowPath);
      const raw = await readFile(abs, "utf-8");
      const flow = JSON.parse(raw) as Flow;

      const width = flow.viewport?.width ?? 1280;
      const height = flow.viewport?.height ?? 800;
      const dsf = flow.viewport?.deviceScaleFactor ?? 1;

      const waitUntil = flow.options?.waitUntil ?? "networkidle";
      const timeoutMs = flow.options?.timeoutMs ?? 30000;
      const headed = flow.options?.headed ?? false;
      const animOff = flow.options?.disableAnimations ?? true;

      const outFile = flow.output?.file;
      const fps = flow.output?.fps ?? 15;

      let framesDir: string | null = null;
      let frameIndex = 0;

      async function recordFrame(page: any) {
        if (!framesDir) return;
        const frameName = `frame_${String(frameIndex).padStart(6, "0")}.png`;
        const framePath = path.join(framesDir, frameName);
        frameIndex++;
        await page.screenshot({ path: framePath });
      }

      await withPage(
        { headless: !headed },
        { width, height, deviceScaleFactor: dsf },
        async ({ page }) => {
          if (animOff) await disableAnimations(page);

          for (const step of flow.steps) {
            if ("goto" in step) {
              const url = resolveUrl(flow.baseUrl, step.goto);
              await page.goto(url, {
                waitUntil: step.waitUntil ?? waitUntil,
                timeout: step.timeoutMs ?? timeoutMs,
              });
              continue;
            }

            if ("click" in step) {
              await page.click(step.click.selector, { timeout: timeoutMs });
              continue;
            }

            if ("waitForSelector" in step) {
              await page.waitForSelector(step.waitForSelector, {
                timeout: step.timeoutMs ?? timeoutMs,
              });
              continue;
            }

            if ("waitForURL" in step) {
              await page.waitForURL(step.waitForURL, {
                timeout: step.timeoutMs ?? timeoutMs,
              });
              continue;
            }

            if ("sleep" in step) {
              await page.waitForTimeout(step.sleep.ms);
              continue;
            }

            if ("screenshot" in step) {
              await page.screenshot({
                path: step.screenshot.out,
                fullPage: !!step.screenshot.fullPage,
              });
              console.log(`Wrote ${step.screenshot.out}`);
              continue;
            }

            if ("recordStart" in step) {
              if (!outFile)
                throw new Error(
                  `flow.output.file is required when using recordStart/recordStop`,
                );
              framesDir = await mkdtemp(
                path.join(tmpdir(), "pagepew-flow-frames-"),
              );
              await mkdir(framesDir, { recursive: true });
              frameIndex = 0;
              await recordFrame(page);
              continue;
            }

            if ("recordStop" in step) {
              if (!framesDir)
                throw new Error("recordStop called without recordStart");
              const ext = path.extname(outFile!).toLowerCase();
              const inputPattern = path.join(framesDir, "frame_%06d.png");

              if (ext === ".mp4") {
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
                  outFile!,
                ]);
              } else if (ext === ".gif") {
                await runFFmpeg([
                  "-y",
                  "-framerate",
                  String(fps),
                  "-i",
                  inputPattern,
                  outFile!,
                ]);
              } else {
                throw new Error(
                  `Unsupported output extension for recording: ${ext}`,
                );
              }

              console.log(`Wrote ${outFile}`);
              await rm(framesDir, { recursive: true, force: true });
              framesDir = null;
              continue;
            }

            if ("scroll" in step) {
              const { speedPxPerSec, durationMs } = step.scroll;
              const frameIntervalMs = 1000 / fps;
              const totalFrames = Math.max(
                1,
                Math.floor(durationMs / frameIntervalMs),
              );
              const scrollPerFrame = speedPxPerSec / fps;

              for (let i = 0; i < totalFrames; i++) {
                await page.evaluate(
                  (dy: number) => (globalThis as any).scrollBy(0, dy),
                  scrollPerFrame,
                );
                await recordFrame(page);
                await page.waitForTimeout(frameIntervalMs);
              }
              continue;
            }

            throw new Error(`Unknown step: ${JSON.stringify(step)}`);
          }

          if (framesDir) {
            await rm(framesDir, { recursive: true, force: true }).catch(
              () => {},
            );
          }
        },
      );
    });

  return cmd;
}

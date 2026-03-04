import { spawnSync } from "node:child_process";

if (process.env.PAGEPEW_SKIP_BROWSER_DOWNLOAD === "1") {
  process.exit(0);
}

const res = spawnSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["playwright", "install", "chromium"],
  { stdio: "inherit" },
);

process.exit(res.status ?? 1);

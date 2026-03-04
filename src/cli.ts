#!/usr/bin/env node
import { Command } from "commander";
import { shotCommand } from "./commands/shot.js";
import { recordCommand } from "./commands/record.js";
import { runFlowCommand } from "./commands/run.js";

const program = new Command();

program
  .name("pagepew")
  .description(
    "Screenshot and record web pages (scrolling GIF/MP4, scripted flows)",
  )
  .version("0.0.1");

program.addCommand(shotCommand());
program.addCommand(recordCommand());
program.addCommand(runFlowCommand());

program.parseAsync(process.argv).catch((err) => {
  console.error(err?.stack || err);
  process.exit(1);
});

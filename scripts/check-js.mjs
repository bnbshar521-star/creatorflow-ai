import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const files = process.argv.slice(2);
let failed = false;
for (const file of files) {
  const source = readFileSync(file, "utf8");
  const scripts = file.endsWith(".html")
    ? [...source.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)]
        .map(match => match[1]).filter(code => code.trim())
    : [source];
  if (!scripts.length) {
    if (file.endsWith(".html")) {
      console.log("No inline JavaScript in " + file + "; external scripts are checked separately.");
      continue;
    }
    console.error("No JavaScript found in " + file);
    failed = true;
    continue;
  }
  for (let i = 0; i < scripts.length; i++) {
    const isCloudflareModule = file.startsWith("functions/api/") || file.startsWith("functions/lib/") || file.startsWith("agent-orchestrator/") || file.startsWith("workers/");
    const result = file.endsWith(".mjs")
      ? spawnSync("node", ["--check", file], { encoding: "utf8" })
      : isCloudflareModule
        ? spawnSync("node", ["--input-type=module", "--check"], { input: scripts[i], encoding: "utf8" })
        : spawnSync("node", ["--check"], { input: scripts[i], encoding: "utf8" });
    if (result.status !== 0) {
      console.error("Syntax error in " + file + " (script " + (i + 1) + "):\n" + result.stderr);
      failed = true;
    }
  }
}
if (failed) process.exit(1);
console.log("JavaScript syntax checks passed.");

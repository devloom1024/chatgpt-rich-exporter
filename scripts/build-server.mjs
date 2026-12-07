#!/usr/bin/env node
/**
 * Builds the headless Refolio self-hosted server binary with embedded Web UI
 * and version metadata injected via Go ldflags.
 *
 * Output: studio/bin/refolio-server (or refolio-server.exe on Windows)
 */

import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const studioDir = path.join(rootDir, "studio");
const binDir = path.join(studioDir, "bin");

const args = process.argv.slice(2);
const skipFrontend = args.includes("--skip-frontend");
const versionFlagIdx = args.indexOf("--version");
const explicitVersion = versionFlagIdx >= 0 ? args[versionFlagIdx + 1] : undefined;

function resolveVersion() {
  const candidate = explicitVersion || process.env.REFOLIO_VERSION;
  if (candidate && candidate.trim()) {
    return candidate.trim().replace(/^v/i, "");
  }
  try {
    const tag = execSync("git describe --tags --abbrev=0 --match 'v[0-9]*'", {
      cwd: rootDir,
      stdio: ["ignore", "pipe", "ignore"]
    })
      .toString()
      .trim();
    if (tag) return tag.replace(/^v/i, "");
  } catch {
    // Fallback to package.json
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
  return (pkg.version || "0.8.0").replace(/^v/i, "");
}

function run(cmd, cmdArgs, options = {}) {
  console.log(`> ${cmd} ${cmdArgs.join(" ")}`);
  execFileSync(cmd, cmdArgs, { stdio: "inherit", ...options });
}

function runNpm(npmArgs) {
  if (process.platform === "win32") {
    run(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", "npm", ...npmArgs], { cwd: rootDir });
  } else {
    run("npm", npmArgs, { cwd: rootDir });
  }
}

function main() {
  const version = resolveVersion();
  const ext = process.platform === "win32" ? ".exe" : "";
  const outputPath = path.join(binDir, `refolio-server${ext}`);

  if (!skipFrontend) {
    runNpm(["run", "build:runtime"]);
    runNpm(["run", "build:studio"]);
  }

  fs.mkdirSync(binDir, { recursive: true });
  const ldflags = `-s -w -X github.com/devloom1024/refolio/studio/internal/config.Version=${version}`;

  run("go", ["build", "-tags", "embed_webui", "-ldflags", ldflags, "-o", outputPath, "./cmd/server"], {
    cwd: studioDir,
    env: { ...process.env, CGO_ENABLED: "0" }
  });

  console.log(`\n✓ Built Refolio Server v${version}: ${path.relative(rootDir, outputPath)}`);
}

main();

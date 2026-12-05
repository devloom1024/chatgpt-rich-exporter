import { cp, mkdir, rm, stat } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(pluginRoot, "..");
const studioDist = path.resolve(repoRoot, "studio/dist");
const targetDir = path.resolve(pluginRoot, "public/studio-sandbox");

async function exists(targetPath) {
  try {
    await stat(targetPath);
    return true;
  } catch {
    return false;
  }
}

if (!(await exists(path.join(studioDist, "index.html")))) {
  console.log("studio/dist not found; building studio workspace first...");
  execFileSync("npm", ["--workspace", "studio", "run", "build"], {
    cwd: repoRoot,
    stdio: "inherit"
  });
}

await rm(targetDir, { recursive: true, force: true });
await mkdir(targetDir, { recursive: true });
await cp(studioDist, targetDir, { recursive: true });
console.log(`Synced studio/dist -> ${path.relative(repoRoot, targetDir)}`);

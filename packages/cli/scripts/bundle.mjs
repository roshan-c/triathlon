import { spawnSync } from "node:child_process";
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)));

const entryPath = join(packageRoot, "dist", "index.js");

const tempEntryPath = join(packageRoot, "dist", ".bundle-entry.js");

const outFile = join(packageRoot, "bundle", "tri.mjs");

const source = await readFile(entryPath, "utf8");

const withoutShebang = source.replace(/^#!.*\r?\n/, "");

await mkdir(join(packageRoot, "bundle"), { recursive: true });

await writeFile(tempEntryPath, withoutShebang);

const banner = [
  "#!/usr/bin/env node",
  "import { createRequire as __triCreateRequire } from 'node:module';",
  "const require = __triCreateRequire(import.meta.url);",
].join("\n");

try {
  const result = spawnSync(
    "pnpm",
    [
      "dlx",
      "esbuild",
      "dist/.bundle-entry.js",
      "--bundle",
      "--platform=node",
      "--format=esm",
      `--outfile=${outFile}`,
      `--banner:js=${banner}`,
    ],
    { cwd: packageRoot, stdio: "inherit", shell: process.platform === "win32" },
  );

  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
  } else {
    await chmod(outFile, 0o755);
  }
} finally {
  await rm(tempEntryPath, { force: true });
}

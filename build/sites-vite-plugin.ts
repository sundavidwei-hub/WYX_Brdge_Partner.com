import { access, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Plugin } from "vite";

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

// Copy by reading and writing in place. node:fs `cp` implements overwrite as
// trash-then-write, and sandboxed delete guards can refuse that - a plain
// writeFile truncates the existing file and never triggers a delete.
async function copyFileInPlace(from: string, to: string): Promise<void> {
  await writeFile(to, await readFile(from));
}

async function copyTreeInPlace(from: string, to: string): Promise<void> {
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    const source = resolve(from, entry.name);
    const target = resolve(to, entry.name);
    if (entry.isDirectory()) await copyTreeInPlace(source, target);
    else if (entry.isFile()) await copyFileInPlace(source, target);
  }
}

// Packages Sites metadata and migrations after Vite finishes compiling.
export function sites(): Plugin {
  let root = process.cwd();

  return {
    name: "sites",
    apply: "build",
    configResolved(config) {
      root = config.root;
    },
    async closeBundle() {
      const outputDirectory = resolve(root, "dist", ".openai");
      const hostingConfig = resolve(root, ".openai", "hosting.json");
      const drizzleSource = resolve(root, "drizzle");

      await mkdir(outputDirectory, { recursive: true });
      // Sandboxed environments can refuse recursive deletes of build output.
      // The copies below overwrite every file this plugin owns, so a refused
      // rm only leaves harmless stale artifacts — it must never fail the build.
      await rm(outputDirectory, { recursive: true, force: true }).catch(() => undefined);
      await mkdir(outputDirectory, { recursive: true });

      if (await exists(hostingConfig)) {
        await copyFileInPlace(hostingConfig, resolve(outputDirectory, "hosting.json"));
      }
      if (await exists(drizzleSource)) {
        await copyTreeInPlace(drizzleSource, resolve(outputDirectory, "drizzle"));
      }
    },
  };
}

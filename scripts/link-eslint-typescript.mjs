import { lstat, mkdir, rm, symlink } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const typescript6Root = path.dirname(
  require.resolve("@typescript/typescript6/package.json"),
);
const parents = [
  path.join(process.cwd(), "node_modules", "eslint-config-next", "node_modules"),
  path.join(process.cwd(), "node_modules", "ts-api-utils", "node_modules"),
];

for (const parent of parents) {
  const destination = path.join(parent, "typescript");
  await mkdir(parent, { recursive: true });

  try {
    await lstat(destination);
    await rm(destination, { recursive: true, force: true });
  } catch (error) {
    if (error && error.code !== "ENOENT") {
      throw error;
    }
  }

  await symlink(
    typescript6Root,
    destination,
    process.platform === "win32" ? "junction" : "dir",
  );
}

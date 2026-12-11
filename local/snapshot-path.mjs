// Upload maps SET_DIR/<relative name> to <prefix>/<relative name>; map a local request the same way.
import { readFileSync } from "node:fs";
import path from "node:path";

export const defaultSetPrefix = readFileSync(new URL("../site/snapshot-prefix.txt", import.meta.url), "utf8").trim();

export function snapshotFile(root, prefix, key) {
	if (!prefix || !key.startsWith(prefix + "/")) return null;
	const parts = key.slice(prefix.length + 1).split("/");
	if (parts.some((s) => !s || s === "." || s === ".." || /[\\:\0]/.test(s))) return null;
	return path.join(root, ...parts);
}

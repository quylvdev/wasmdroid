import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { defaultSetPrefix, snapshotFile } from "../local/snapshot-path.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
test("default matches BOTH UI manifests and the GPU probe in the pinned submodule", () => {
	const src = path.join(process.env.WASMDROID_UNKERNEL || path.join(root, "unkernel"), "web/src");
	assert.equal(defaultSetPrefix, "lineage/v6");
	assert.ok(existsSync(path.join(src, "wasmdroid-visit.ts")), "Initialize the pinned unkernel submodule, or set WASMDROID_UNKERNEL to that checkout.");
	const view = readFileSync(path.join(src, "wasmdroid-visit.ts"), "utf8");
	const assets = [...view.matchAll(/\bset:\s*["']([^"']+\/set\.json)["']/g)].map(m => m[1]).sort();
	assert.deepEqual(assets, [`/${defaultSetPrefix}/1080/set.json`, `/${defaultSetPrefix}/1440/set.json`]);
	const gpu = readFileSync(path.join(src, "wasmdroid-gpu-check.ts"), "utf8");
	assert.equal(gpu.match(/\bSAVED_GPU_URL\s*=\s*["']([^"']+)["']/)?.[1], `/${defaultSetPrefix}/gpu.json`);
});
test("local snapshot lookup round-trips the uploaded key to SET_DIR, not SET_DIR/v6", () => {
	const dir = path.join(os.tmpdir(), "sets");
	const name = "1080/light/home.kwsnap.gz";
	assert.equal(snapshotFile(dir, defaultSetPrefix, defaultSetPrefix + "/" + name), path.join(dir, name));
	assert.equal(snapshotFile(dir, "lineage/staging", "lineage/staging/" + name), path.join(dir, name));
	for (const key of ["lineage/v5/" + name, "lineage/v60/" + name, "lineage/v6/../outside", "lineage/v6//", "lineage/v6", "distros/other"])
		assert.equal(snapshotFile(dir, defaultSetPrefix, key), null);
});

// Run the REAL shell front-ends with a private PATH: no real curl, node or wrangler
// is available to them. Only the harmless text helpers are visible. No network, accounts or tokens.
for (const override of ["", "lineage/staging"]) test("upload + smoke use " + (override || "the pinned default") + " end-to-end", (t) => {
	const dir = mkdtempSync(path.join(os.tmpdir(), "wasmdroid-prefix-"));
	t.after(() => rmSync(dir, {recursive:true, force:true}));
	const bin = path.join(dir, "bin"), log = path.join(dir, "calls");
	mkdirSync(bin);
	for (const n of ["tr", "awk", "cat", "dirname"]) {
		const helper = ["/usr/bin/", "/bin/"].map(d => d + n).find(existsSync);
		assert.ok(helper, `missing POSIX helper: ${n}`);
		symlinkSync(helper, path.join(bin, n));
	}
	const shim = (n, body) => writeFileSync(path.join(bin,n), "#!/bin/sh\n" + body, {mode:0o700});
	shim("node", 'printf "%s\\n" "$3" >> "$CALL_LOG"\n');
	shim("curl", `for arg do url=$arg; done
printf '%s\\n' "$url" >> "$CALL_LOG"
case "$url" in
 */files/*) printf 'HTTP/1.1 403 Forbidden\\r\\nx-wasmdroid: 1\\r\\n';;
 */set.json) printf 200;;
 */wisp/) case "$*" in *[Uu]pgrade*) printf 403;; *) printf 426;; esac;;
 */) printf 'HTTP/1.1 200 OK\\r\\ncross-origin-embedder-policy: require-corp\\r\\n';;
 *) printf 403;;
esac\n`);
	writeFileSync(path.join(dir, "android.id"), "android-0123456789abcdef\n");
	const env = {PATH:bin, HOME:dir, CALL_LOG:log, WASMDROID_IMAGE_DIR:dir, SET_DIR:dir, ...(override ? {SET_PREFIX:override} : {})};
	const run = (script, ...args) => {
		const out = spawnSync("/bin/bash", [path.join(root, "deploy", script), ...args], {cwd:dir, env, encoding:"utf8"});
		assert.equal(out.status, 0, out.stderr + out.stdout);
	};
	run("upload.sh"); run("smoke.sh", "https://offline.invalid", "/files/distros/android-0123456789abcdef.erofs");
	const calls = readFileSync(log,"utf8").trim().split("\n"), p = override || defaultSetPrefix;
	for (const res of ["1080","1440"]) for (const look of ["dark","light","dark-8","light-8"])
		for (const f of ["home.kwsnap.gz","data.kwsparse.gz"])
			assert.ok(calls.includes([p,res,look,f].join("/")));
	assert.ok(calls.includes(`https://offline.invalid/${p}/1080/set.json`));
	assert.ok(calls.includes(`https://offline.invalid/${p}/1080/dark/home.kwsnap.gz`));
});

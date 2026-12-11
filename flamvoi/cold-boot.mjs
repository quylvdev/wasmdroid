import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const required = ["boots to sys.boot_completed", "the image file is unchanged"];

export function assertBootTap(tap, code) {
  const lines = tap.split(/\r?\n/);
  if (code !== 0 || lines.some(line => /^\s*not ok \d+\b/.test(line))) {
    throw new Error("Android cold-boot suite failed");
  }
  for (const title of required) {
    const checks = lines.filter(line => {
      const match = /^\s*ok \d+ - (.*)$/.exec(line);
      return match && match[1].startsWith(title);
    });
    if (checks.length !== 1 || /\s+#\s*(?:skip|todo)\b/i.test(checks[0])) {
      throw new Error("Missing, repeated or skipped Android check: " + title);
    }
  }
}

async function sha256(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

async function main() {
  const [kernelArg, imageArg, kernelSha, imageSha] = process.argv.slice(2);
  if (process.argv.length !== 6 || !kernelArg || !imageArg ||
      !/^[0-9a-f]{64}$/.test(kernelSha ?? "") || !/^[0-9a-f]{64}$/.test(imageSha ?? "")) {
    throw new Error("Usage: node flamvoi/cold-boot.mjs <kernel.wasm> <android.erofs> <expected kernel SHA-256> <expected image SHA-256>");
  }
  const kernel = resolve(kernelArg), image = resolve(imageArg);
  for (const [name, file, expected] of [["kernel", kernel, kernelSha], ["image", image, imageSha]]) {
    const info = await stat(file).catch(() => null);
    if (!info?.isFile() || !info.size) throw new Error(name + " artifact missing or empty: " + file);
    if (await sha256(file) !== expected) throw new Error(name + " SHA-256 does not match the build manifest");
  }
  const start = performance.now();
  const child = spawn(process.execPath, ["--test", "--test-reporter=tap",
    "--test-name-pattern=LineageOS", "test/distro.test.ts"], {
    cwd: resolve(root, "unkernel"),
    env: { ...process.env, UNKERNEL_TEST_ANDROID_KERNEL: kernel, UNKERNEL_TEST_ANDROID_DISTRO: image },
    stdio: ["ignore", "pipe", "inherit"],
  });
  let tap = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", chunk => { tap += chunk; process.stdout.write(chunk); });
  const code = await new Promise((yes, no) => { child.once("error", no); child.once("close", yes); });
  assertBootTap(tap, code);
  console.log(JSON.stringify({ status: "passed", scope: "Android Node cold boot (not browser)",
    kernelSha, imageSha, suiteSeconds: Number(((performance.now() - start) / 1000).toFixed(3)) }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}

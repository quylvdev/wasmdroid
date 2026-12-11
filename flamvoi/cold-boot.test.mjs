import assert from "node:assert/strict";
import { test } from "node:test";
import { assertBootTap } from "./cold-boot.mjs";

const good = '    ok 1 - boots to sys.boot_completed as the android page boots it\n    ok 2 - the image file is unchanged\nok 1 - distro android';
test("a real success needs both Android subtest receipts", () => assertBootTap(good, 0));
test("upstream's green exit for a skipped Android suite does not pass", () => {
  assert.throws(() => assertBootTap('ok 1 - distro android # SKIP missing image', 0));
});
test("explicit SKIP and TODO markers on a subtest fail", () => {
  for (const status of ['SKIP', 'TODO']) {
    assert.throws(() => assertBootTap(good.replace('the image file is unchanged', 'the image file is unchanged # ' + status), 0));
  }
});
test("missing, duplicate, failed or killed tests do not pass", () => {
  assert.throws(() => assertBootTap(good.split('\n')[0], 0));
  assert.throws(() => assertBootTap(good + '\n' + good, 0));
  assert.throws(() => assertBootTap(good + '\nnot ok 2 - another test', 0));
  assert.throws(() => assertBootTap(good, 1));
  assert.throws(() => assertBootTap(good, null));
});

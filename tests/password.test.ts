import assert from "node:assert/strict";
import test from "node:test";
import { argon2Sync } from "node:crypto";
import { hashPassword } from "../apps/api/src/identity/password.ts";

test("hashes use fresh salts and can be verified against the original password", async () => {
  const password = "a different passphrase";
  const first = await hashPassword(password);
  assert.notEqual(first, await hashPassword(password));
  const parts = first.split("$");
  assert.deepEqual(parts.slice(0, 4), ["", "argon2id", "v=19", "m=19456,t=2,p=1"]);
  const digest = argon2Sync("argon2id", {
    message: password, nonce: Buffer.from(parts[4], "base64"),
    memory: 19456, passes: 2, parallelism: 1, tagLength: 32,
  });
  assert.deepEqual(digest, Buffer.from(parts[5], "base64"));
});

test("only the original password verifies against a saved registration hash", async () => {
  const { verifyPassword } = await import("../apps/api/src/identity/password.ts");
  const hash = await hashPassword("the original passphrase");
  assert.equal(await verifyPassword("the original passphrase", hash), true);
  assert.equal(await verifyPassword("a different passphrase", hash), false);
});

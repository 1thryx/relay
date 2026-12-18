import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createHash, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { verifyUpdate } from "../scripts/verify-update.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const b64 = (b) => Buffer.from(b).toString("base64");
test("signed updates authenticate both artifact bytes and the advertised release version", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const bytes = Buffer.from("synthetic installer");
  const id = Buffer.from("12345678");
  const der = publicKey.export({ type: "spki", format: "der" });
  const pub = b64(
    "untrusted comment: test\n" +
      b64(Buffer.concat([Buffer.from("Ed"), id, der.subarray(-32)])),
  );
  const trusted = "timestamp:1\tfile:fixture\tversion:0.8.0";
  const signature = sign(
    null,
    createHash("blake2b512").update(bytes).digest(),
    privateKey,
  );
  const meta = sign(
    null,
    Buffer.concat([signature, Buffer.from(trusted)]),
    privateKey,
  );
  const make = (comment) =>
    b64(
      [
        "untrusted comment: test",
        b64(Buffer.concat([Buffer.from("ED"), id, signature])),
        "trusted comment: " + comment,
        b64(meta),
      ].join("\n"),
    );
  verifyUpdate(bytes, make(trusted), pub, "0.8.0");
  assert.throws(
    () => verifyUpdate(bytes, make(trusted), pub, "0.9.0"),
    /Signed version mismatch/,
  );
  assert.throws(
    () => verifyUpdate(Buffer.from("modified"), make(trusted), pub, "0.8.0"),
    /Invalid installer signature/,
  );
  assert.throws(
    () =>
      verifyUpdate(bytes, make(trusted.replace("0.8", "0.9")), pub, "0.9.0"),
    /Invalid release metadata signature/,
  );
});
test("the app pins a version-aware update key and has no default update server", () => {
  const config = JSON.parse(read("src-tauri/tauri.conf.json"));
  assert.equal(config.version, JSON.parse(read("package.json")).version);
  assert.equal(
    config.plugins.updater.pubkey,
    read("src-tauri/updater.pub").trim(),
  );
  assert.equal(config.plugins.updater.requireSignedVersion, true);
  assert.deepEqual(config.plugins.updater.endpoints, []);
});
test("every optional Python package is pinned with a hash", () => {
  const entries = read("scripts/tools-windows.lock")
    .replace(/\\\r?\n/g, " ")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith("#"));
  assert(entries.length > 0);
  for (const entry of entries)
    assert.match(
      entry,
      /^[a-zA-Z0-9._-]+==[0-9a-zA-Z.+_-]+(?:\s+--hash=sha256:[a-f0-9]{64})+$/,
    );
});

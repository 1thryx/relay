import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

function decode(value) {
  return Buffer.from(value.trim(), "base64")
    .toString("utf8")
    .trimEnd()
    .split(/\r?\n/);
}

export function verifyUpdate(file, signature, pubkey, version) {
  const lines = decode(signature);
  assert.equal(lines.length, 4, "Malformed update signature");
  const raw = Buffer.from(decode(pubkey)[1], "base64");
  const tagged = Buffer.from(lines[1], "base64");
  assert.equal(raw.length, 42);
  assert.equal(tagged.length, 74);
  assert(
    raw.subarray(2, 10).equals(tagged.subarray(2, 10)),
    "Incorrect signing key",
  );
  const pub = createPublicKey({
    format: "der",
    type: "spki",
    key: Buffer.concat([
      Buffer.from("302a300506032b6570032100", "hex"),
      raw.subarray(10),
    ]),
  });
  const kind = tagged.toString("ascii", 0, 2);
  assert(["ED", "Ed"].includes(kind));
  const payload =
    kind === "ED" ? createHash("blake2b512").update(file).digest() : file;
  const sig = tagged.subarray(10);
  assert(verify(null, payload, pub, sig), "Invalid installer signature");
  const prefix = "trusted comment: ";
  assert(lines[2].startsWith(prefix));
  const comment = lines[2].slice(prefix.length);
  assert(
    verify(
      null,
      Buffer.concat([sig, Buffer.from(comment)]),
      pub,
      Buffer.from(lines[3], "base64"),
    ),
    "Invalid release metadata signature",
  );
  assert.deepEqual(
    comment.split("\t").filter((s) => s.startsWith("version:")),
    ["version:" + version],
    "Signed version mismatch",
  );
}

function isMain() {
  try {
    return (
      Boolean(process.argv[1]) &&
      realpathSync(process.argv[1]) ===
        realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
}

if (isMain()) {
  const path = process.argv[2];
  assert(path, "Pass the path to the signed Windows installer");
  const config = JSON.parse(
    readFileSync(
      new URL("../src-tauri/tauri.conf.json", import.meta.url),
      "utf8",
    ),
  );
  const key = config.plugins.updater.pubkey;
  assert.equal(
    key,
    readFileSync(
      new URL("../src-tauri/updater.pub", import.meta.url),
      "utf8",
    ).trim(),
  );
  assert.equal(config.plugins.updater.requireSignedVersion, true);
  const file = readFileSync(path);
  const check = (v) =>
    verifyUpdate(file, readFileSync(path + ".sig", "utf8"), key, v);
  check(config.version);
  assert.throws(() => check(config.version + ".1"), /Signed version mismatch/);
  file[0] ^= 1;
  assert.throws(() => check(config.version), /Invalid installer signature/);
  console.log(
    "Verified update signature and version. Modified payload and incorrect version rejected.",
  );
}

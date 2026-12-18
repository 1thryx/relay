// Contract check against Google's published Drive v3 schema. No account or user files.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const url = "https://www.googleapis.com/discovery/v1/apis/drive/v3/rest";
const response = await fetch(url, { signal: AbortSignal.timeout(45000) });
if (!response.ok) throw Error("Drive discovery returned " + response.status);
const { resources, schemas, revision } = await response.json();
const scope = "https://www.googleapis.com/auth/drive.file";
for (const name of [
  "about.get",
  "changes.getStartPageToken",
  "changes.list",
  "files.list",
  "files.get",
  "files.create",
  "files.update",
  "files.copy",
  "files.delete",
  "files.export",
  "permissions.list",
  "permissions.create",
  "permissions.update",
  "permissions.delete",
]) {
  const [type, op] = name.split(".");
  const method = resources[type].methods[op];
  assert.ok(
    method.scopes.includes(scope),
    name + " needs another authorization scope",
  );
  if (name !== "about.get" && name !== "files.export")
    assert.ok(
      method.parameters.supportsAllDrives,
      name + " does not support supportsAllDrives",
    );
}
const src = readFileSync(
  new URL("../src-tauri/src/drive.rs", import.meta.url),
  "utf8",
);
const fields = src.match(/const FIELDS\s*:\s*&str\s*=\s*"([^"]+)"/)[1];
const check = (type, field) =>
  assert.ok(
    Object.hasOwn(schemas[type].properties, field),
    "Unknown field " + type + "." + field,
  );
for (const f of fields.replace(/\(.+\)/, "").split(",")) check("File", f);
for (const f of fields.match(/permissions\(([^)]+)\)/)[1].split(","))
  check("Permission", f);
for (const field of ["displayName", "permissionId", "emailAddress"])
  check("User", field);
for (const field of ["storageQuota", "user"]) check("About", field);
assert.match(
  resources.files.methods.create.mediaUpload.protocols.resumable.path,
  /\/upload\/drive\/v3\/files$/,
);
console.log(
  "Drive v3 revision " +
    revision +
    " — requested fields, scopes and 14 methods match.",
);

import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
const root = join(process.env.LOCALAPPDATA || "missing", "app.relay.drive");
const python = join(root, "tools", "Scripts", "python.exe");
test(
  "Documents, semantic text search and offline photo search",
  {
    skip: ![
      python,
      ...["minilm", "clip-text", "clip-vision"].map((n) =>
        join(root, "models", n + ".onnx"),
      ),
    ].every(existsSync),
    timeout: 150000,
  },
  () => {
    execFileSync(python, ["-I", "-B", "tests/discovery.py"], {
      timeout: 140000,
      windowsHide: true,
      stdio: "pipe",
    });
  },
);

test(
  "the isolated Python worker accepts UTF-8 JSON via the native desktop protocol",
  {
    skip: ![python, join(root, "models", "minilm.onnx")].every(existsSync),
    timeout: 120000,
  },
  () => {
    const source = readFileSync(
      new URL("../src-tauri/src/relay_tools.py", import.meta.url),
      "utf8",
    );
    const req = {
      models: join(root, "models"),
      op: "index",
      kind: "meaning",
      query: "A blue lake · café",
    };
    const response = execFileSync(
      python,
      [
        "-I",
        "-X",
        "utf8",
        "-c",
        "import sys,json; source=sys.stdin.readline(); exec(compile(json.loads(source),'relay_tools.py','exec'))",
      ],
      {
        input: JSON.stringify(source) + "\n" + JSON.stringify(req),
        windowsHide: true,
        timeout: 110000,
        encoding: "utf8",
      },
    );
    const result = JSON.parse(response);
    assert.equal(result.error, undefined);
    const data = Buffer.from(result.vector, "base64");
    assert.equal(data.byteLength, 384 * 4);
    const norm = Array.from(
      { length: 384 },
      (_, i) => data.readFloatLE(i * 4) ** 2,
    ).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(norm - 1) < 0.001);
  },
);

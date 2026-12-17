import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  existsSync,
  mkdirSync,
  rmSync,
  realpathSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, basename } from "node:path";
const exe = join(
  process.env.LOCALAPPDATA || "missing",
  "app.relay.drive",
  "tools",
  "rclone.exe",
);
test(
  "installed rclone crypt remote protects a local fixture and rejects tampering",
  { skip: !existsSync(exe) },
  () => {
    const dir = mkdtempSync(join(tmpdir(), "relay-crypt-"));
    try {
      const crypt = join(dir, "encrypted");
      mkdirSync(crypt);
      const env = Object.fromEntries(
        Object.entries(process.env).filter(
          ([k]) => !/^RCLONE_|^RELAY_/i.test(k),
        ),
      );
      const cli = (args, input) =>
        execFileSync(
          exe,
          [
            "--config",
            join(dir, "fixture.conf"),
            "--ask-password=false",
            "--retries",
            "1",
            "--low-level-retries",
            "1",
            ...args,
          ],
          {
            env,
            input,
            encoding: "utf8",
            windowsHide: true,
            stdio: "pipe",
            timeout: 60000,
          },
        );
      const pass = () =>
        cli(["obscure", "-"], randomBytes(32).toString("hex")).trim();
      Object.assign(env, {
        RCLONE_CONFIG_DEMO_TYPE: "crypt",
        RCLONE_CONFIG_DEMO_REMOTE: crypt,
        RCLONE_CONFIG_DEMO_PASSWORD: pass(),
        RCLONE_CONFIG_DEMO_PASSWORD2: pass(),
      });
      const file = join(dir, "report.txt"),
        content = randomBytes(128000);
      writeFileSync(file, content);
      cli(["copy", "--ignore-existing", file, "demo:"]);
      const [name] = readdirSync(crypt);
      assert.notEqual(name, "report.txt");
      const blob = join(crypt, name),
        data = readFileSync(blob);
      assert.ok(!data.includes(content.subarray(0, 80)));
      cli([
        "copyto",
        "--ignore-existing",
        "demo:report.txt",
        join(dir, "restored.txt"),
      ]);
      assert.deepEqual(readFileSync(join(dir, "restored.txt")), content);
      data[70] ^= 1;
      writeFileSync(blob, data);
      assert.throws(() =>
        cli(["copyto", "demo:report.txt", join(dir, "bad.txt")]),
      );
    } finally {
      const actual = realpathSync(dir);
      assert.equal(dirname(actual), realpathSync(tmpdir()));
      assert.match(basename(actual), /^relay-crypt-[a-z0-9]+$/i);
      rmSync(actual, { recursive: true, force: true });
    }
  },
);

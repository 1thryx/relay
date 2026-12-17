import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  realpathSync,
  lstatSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";

// Optional integration test. Both password-protected endpoints live on IPv4 loopback.
// Only the disposable fixtures below are served. Never read the user's rclone config.
const exe = join(
  process.env.LOCALAPPDATA || "missing",
  "app.relay.drive",
  "tools",
  "rclone.exe",
);
test(
  "Cloud Bridge commands authenticate, browse, copy a WebDAV tree and preserve existing files",
  { skip: !existsSync(exe), timeout: 100000 },
  async () => {
    const root = mkdtempSync(join(tmpdir(), "relay-dav-"));
    const home = realpathSync(root);
    const config = join(root, "fixture.conf");
    const base = [
      "--config",
      config,
      "--ask-password=false",
      "--retries",
      "1",
      "--low-level-retries",
      "1",
      "--timeout",
      "8s",
      "--contimeout",
      "5s",
    ];
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) => !/^(RCLONE_|RELAY_|.*PROXY$)/i.test(name),
      ),
    );
    env.NO_PROXY = "127.0.0.1";
    const children = [];
    const run = (args, input) =>
      execFileSync(exe, [...base, ...args], {
        env,
        encoding: "utf8",
        input,
        stdio: "pipe",
        timeout: 17000,
        windowsHide: true,
      });
    async function endpoint(name) {
      const dir = join(root, name);
      mkdirSync(dir);
      const password = randomBytes(32).toString("hex");
      const child = spawn(
        exe,
        [
          ...base,
          "serve",
          "webdav",
          dir,
          "--addr",
          "127.0.0.1:0",
          "--user",
          "fixture",
          "--pass",
          password,
          "--read-only=false",
          "--log-level",
          "INFO",
        ],
        { env, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
      );
      children.push(child);
      const url = await new Promise((resolve, reject) => {
        let logs = "";
        const timer = setTimeout(
          () => reject(Error("No WebDAV listener")),
          12000,
        );
        child.once("exit", () => {
          clearTimeout(timer);
          reject(Error("WebDAV process exited before start"));
        });
        child.once("error", (e) => {
          clearTimeout(timer);
          reject(e);
        });
        child.stderr.on("data", (c) => {
          logs += c;
          const match = logs.match(/http:\/\/127\.0\.0\.1:([1-9]\d{1,4})\//);
          if (match) {
            clearTimeout(timer);
            resolve(match[0]);
          }
        });
      });
      const res = await fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(res.status, 401);
      await res.body?.cancel();
      const pass = run(["obscure", "-"], password).trim();
      return (
        "[" +
        name +
        "]\ntype = webdav\nurl = " +
        url +
        "\nvendor = other\nuser = fixture\npass = " +
        pass +
        "\n"
      );
    }
    try {
      const first = await endpoint("inbox");
      const second = await endpoint("archive");
      writeFileSync(config, first + "\n" + second);
      const file = join(root, "input.dat"),
        original = randomBytes(98305);
      writeFileSync(file, original);
      assert.match(run(["listremotes", "--long"]), /inbox:\s+webdav/);
      run(["copyto", file, "inbox:batch/nested/input.dat"]);
      const list = JSON.parse(
        run(["lsjson", "--no-mimetype", "inbox:batch/nested"]),
      );
      assert.equal(list[0].Name, "input.dat");
      assert.equal(list[0].Size, original.length);
      const copy = [
        "copy",
        "--ignore-existing",
        "inbox:batch",
        "archive:delivered",
      ];
      run(copy);
      const hits = JSON.parse(
        run([
          "lsjson",
          "--no-mimetype",
          "--no-modtime",
          "--files-only",
          "--recursive",
          "--max-depth",
          "12",
          "inbox:",
        ]),
      );
      assert.ok(hits.some((f) => f.Path === "batch/nested/input.dat"));
      const stat = (p) =>
        JSON.parse(run(["lsjson", "--stat", "--no-mimetype", p]));
      assert.equal(stat("inbox:batch").IsDir, true);
      assert.equal(stat("inbox:batch/nested/input.dat").IsDir, false);
      const sum = (p) =>
        run(["hashsum", "SHA-256", "--download", p]).trim().split(/\s+/)[0];
      const a = "inbox:batch/nested/input.dat",
        b = "archive:delivered/nested/input.dat";
      assert.match(sum(a), /^[a-f0-9]{64}$/);
      assert.equal(sum(a), sum(b));
      run([
        "check",
        "--one-way",
        "--download",
        "inbox:batch",
        "archive:delivered",
      ]);
      run(["check", "--download", "inbox:batch", "archive:delivered"]);
      writeFileSync(file, Buffer.from("an unrelated replacement"));
      run(["copyto", file, "inbox:batch/nested/input.dat"]);
      run(copy);
      assert.notEqual(sum(a), sum(b));
      assert.throws(() =>
        run([
          "check",
          "--one-way",
          "--download",
          "inbox:batch",
          "archive:delivered",
        ]),
      );
      const output = join(root, "restored.dat");
      run(["copyto", "archive:delivered/nested/input.dat", output]);
      assert.deepEqual(readFileSync(output), original);
      assert.deepEqual(
        readFileSync(join(root, "inbox", "batch", "nested", "input.dat")),
        readFileSync(file),
      );
    } finally {
      await Promise.all(
        children.map(async (child) => {
          if (
            child.pid != null &&
            child.exitCode === null &&
            child.signalCode === null
          ) {
            const done = once(child, "close");
            child.kill();
            await done;
          }
        }),
      );
      assert.equal(home, realpathSync(root));
      assert.equal(dirname(home), realpathSync(tmpdir()));
      assert.match(basename(home), /^relay-dav-[a-z0-9]+$/i);
      assert.equal(lstatSync(root).isSymbolicLink(), false);
      rmSync(home, { recursive: true, force: true });
    }
  },
);

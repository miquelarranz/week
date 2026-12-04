import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Runs scripts/db-backup.sh with stub fly, pg_dump, age and aws binaries first on PATH.
const script = resolve(__dirname, "../../../scripts/db-backup.sh");
let dir: string;

function stub(name: string, body: string) {
  const file = join(dir, name);
  writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(file, 0o755);
}

const baseEnv = {
  FLY_API_TOKEN: "t",
  FLY_MPG_CLUSTER_ID: "c",
  BACKUP_DB_USER: "u",
  BACKUP_DB_PASSWORD: "super-secret-password",
  BACKUP_DB_NAME: "db",
  BACKUP_S3_ENDPOINT: "https://s3.example",
  BACKUP_S3_BUCKET: "bkt",
  AWS_ACCESS_KEY_ID: "k",
  AWS_SECRET_ACCESS_KEY: "s",
};

function run(env: Record<string, string> = {}) {
  return spawnSync("bash", [script], {
    encoding: "utf8",
    env: {
      PATH: `${dir}:${process.env.PATH}`,
      BACKUP_AGE_RECIPIENTS_FILE: join(dir, "recipients.txt"),
      CALLS: join(dir, "calls.log"),
      ...baseEnv,
      ...env,
    },
  });
}

const calls = () => {
  try {
    return readFileSync(join(dir, "calls.log"), "utf8");
  } catch {
    return "";
  }
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "backup-test-"));
  writeFileSync(
    join(dir, "recipients.txt"),
    "# key\nage1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq\n",
  );
  stub("flyctl", 'echo "Proxying localhost:15432 to cluster"; sleep 30');
  stub(
    "pg_dump",
    'echo "pg_dump $*" >> "$CALLS"; [ -z "$FAIL_DUMP" ] || exit 1; while [ $# -gt 0 ]; do [ "$1" = -f ] && echo data > "$2"; shift; done; exit 0',
  );
  stub(
    "age",
    'out=""; while [ $# -gt 0 ]; do [ "$1" = -o ] && out="$2"; shift; done; if [ -n "$PLAIN" ]; then echo plain > "$out"; else printf "age-encryption.org/v1\\nxx" > "$out"; fi',
  );
  stub(
    "aws",
    'echo "aws $1 $2" >> "$CALLS"; if [ "$1 $2" = "s3 cp" ] && [ -n "$FAIL_UPLOAD" ]; then exit 1; fi; if [ "$1" = s3api ]; then printf "%s" "$KEYS"; fi; exit 0',
  );
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("db-backup.sh", () => {
  it("skips cleanly and names the missing settings, never running anything", () => {
    const r = run({ BACKUP_S3_BUCKET: "", AWS_SECRET_ACCESS_KEY: "" });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("skipped");
    expect(r.stdout).toContain("BACKUP_S3_BUCKET");
    expect(calls()).toBe("");
  });

  it("skips while no age public key is committed", () => {
    writeFileSync(join(dir, "recipients.txt"), "# nothing yet\n");
    const r = run();
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("age public key");
    expect(calls()).toBe("");
  });

  it("dumps, uploads and never prints secrets", () => {
    const r = run({ KEYS: "" });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/Uploaded week-\d{8}T\d{6}Z\.dump\.age/);
    expect(calls()).toContain("-p 15432");
    expect(r.stdout + r.stderr + calls()).not.toContain("super-secret-password");
  });

  it("keeps the last N and deletes older ones", () => {
    const keys = [1, 2, 3, 4].map((n) => `week/week-2026010${n}T000000Z.dump.age`);
    const r = run({ BACKUP_KEEP: "2", KEYS: keys.join("\t") });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("Deleted old backup week/week-20260101");
    expect(r.stdout).toContain("Deleted old backup week/week-20260102");
    expect(r.stdout).not.toContain("Deleted old backup week/week-20260103");
  });

  it("does not delete anything when the upload fails", () => {
    const r = run({
      FAIL_UPLOAD: "1",
      BACKUP_KEEP: "1",
      KEYS: "week/week-1.dump.age\tweek/week-2.dump.age",
    });
    expect(r.status).not.toBe(0);
    expect(calls()).not.toContain("s3 rm");
  });

  it("fails when pg_dump fails and uploads nothing", () => {
    const r = run({ FAIL_DUMP: "1" });
    expect(r.status).not.toBe(0);
    expect(calls()).not.toContain("aws");
  });

  it("refuses to upload when the file is not age output", () => {
    const r = run({ PLAIN: "1" });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("not age output");
    expect(calls()).not.toContain("aws");
  });

  it("fails when Fly is unreachable (proxy exits without a port)", () => {
    stub("flyctl", 'echo "Error: unauthorized" >&2; exit 1');
    const r = run();
    expect(r.status).not.toBe(0);
    expect(calls()).not.toContain("pg_dump");
  });

  it("trims stray whitespace from the database credentials", () => {
    const r = run({ BACKUP_DB_USER: " u\n", BACKUP_DB_NAME: "db ", KEYS: "" });
    expect(r.status).toBe(0);
    expect(calls()).toContain("-U u -d db -f");
  });

  it("rejects an invalid BACKUP_KEEP", () => {
    expect(run({ BACKUP_KEEP: "0" }).status).not.toBe(0);
  });
});

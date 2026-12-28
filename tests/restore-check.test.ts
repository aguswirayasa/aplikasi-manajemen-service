import Database from "better-sqlite3";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { runRestoreCheck } from "../scripts/restore-check";
import { applyFullSchema } from "./domain-test-helper";

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("online backup and restore check", () => {
  it("includes committed WAL data and verifies the restored database", async () => {
    const directory = mkdtempSync(join(tmpdir(), "j-sparepart-restore-"));
    directories.push(directory);
    const sourcePath = join(directory, "source.db");
    const backupPath = join(directory, "backup.db");
    const targetPath = join(directory, "restored.db");
    applyFullSchema(sourcePath);
    const writer = new Database(sourcePath);
    try {
      writer.pragma("journal_mode = WAL");
      writer.prepare("INSERT INTO cabang (nama, aktif, nama_normalized) VALUES (?, 1, ?)").run("Cabang WAL", "cabang-wal");
      const result = await runRestoreCheck({ sourcePath, backupPath, targetPath });
      expect(result.status).toBe("ok");
      expect(result.tables.cabang).toBe(1);
      expect(result.sourceChecksum).toMatch(/^[a-f0-9]{64}$/);
      expect(result.dataDigest).toMatch(/^[a-f0-9]{64}$/);
      expect(result.targetChecksum).toBe(result.backupChecksum);
      const restored = new Database(targetPath, { readonly: true });
      try {
        expect(restored.prepare("SELECT nama FROM cabang").get()).toEqual({ nama: "Cabang WAL" });
      } finally {
        restored.close();
      }
    } finally {
      writer.close();
    }
  });

  it("refuses identical paths and existing destinations", async () => {
    const directory = mkdtempSync(join(tmpdir(), "j-sparepart-restore-"));
    directories.push(directory);
    const sourcePath = join(directory, "source.db");
    const existingPath = join(directory, "existing.db");
    applyFullSchema(sourcePath);
    await expect(runRestoreCheck({ sourcePath, backupPath: sourcePath, targetPath: join(directory, "target.db") })).rejects.toThrow(/different/i);
    writeFileSync(existingPath, "");
    await expect(runRestoreCheck({ sourcePath, backupPath: existingPath, targetPath: join(directory, "target.db") })).rejects.toThrow(/already exists/i);
  });
});

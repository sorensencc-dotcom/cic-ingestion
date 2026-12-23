import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import {
  ManifestRecord,
  RoutedIngestionDecision,
  VerificationResult,
  Cost,
  FileLockedError,
} from "./types";

export function getManifestDir(): string {
  return process.env.CIC_MANIFEST_DIR || __dirname;
}

export function getManifestPaths() {
  const dir = getManifestDir();
  return {
    manifestDir: dir,
    manifestPath: path.join(dir, "ingestionManifest.jsonl"),
    lockPath: path.join(dir, "ingestionManifest.lock"),
    tempPath: path.join(dir, "ingestionManifest.tmp"),
    backupPath: path.join(dir, "ingestionManifest.backup.jsonl"),
    archiveDir: path.join(dir, "manifests-archived"),
  };
}

const LOCK_TIMEOUT_MS = 5000;

export function recordIngestion(
  entry: any,
  decision: RoutedIngestionDecision,
  verification: VerificationResult,
  cost: Cost,
  routingVersion?: string,
  lockTimeoutMs: number = LOCK_TIMEOUT_MS
): void {
  // Acquire lock with timeout
  const lockAcquired = acquireLock(lockTimeoutMs);
  if (!lockAcquired) {
    throw new FileLockedError(
      `Failed to acquire manifest lock after ${LOCK_TIMEOUT_MS}ms`
    );
  }

  try {
    // Build manifest record
    const record: ManifestRecord = {
      id: entry.id || crypto.randomUUID(),
      source: entry.source || "unknown",
      mediaType: entry.mediaType || "unknown/unknown",
      profile: decision.profile,
      lane: decision.lane,
      extractorsRun: decision.extractors,
      verification: {
        passed: verification.passed,
        errors: verification.errors || [],
      },
      operatorFlags: entry.operatorFlags || {},
      timestamps: {
        ingested: new Date().toISOString(),
        verified: new Date().toISOString(),
      },
      routingVersion: routingVersion || "1.0.0",
      retryCount: entry.retryCount || 0,
      cost: {
        extractorCost: cost.extractorCost,
        verificationCost: cost.verificationCost,
        totalCost: cost.totalCost,
      },
    };

    const { manifestPath, tempPath } = getManifestPaths();

    // Write to temp file
    const line = JSON.stringify(record) + "\n";
    fs.writeFileSync(tempPath, line, { flag: "w" });

    // fsync temp
    const fd = fs.openSync(tempPath, "a");
    fs.fsyncSync(fd);
    fs.closeSync(fd);

    // Append temp to manifest
    fs.appendFileSync(manifestPath, line, { encoding: "utf-8" });

    // fsync manifest
    const manifestFd = fs.openSync(manifestPath, "a");
    fs.fsyncSync(manifestFd);
    fs.closeSync(manifestFd);

    // Clean up temp
    fs.unlinkSync(tempPath);
  } finally {
    // Release lock
    releaseLock();
  }
}

export function loadManifest(): ManifestRecord[] {
  const { manifestPath } = getManifestPaths();
  if (!fs.existsSync(manifestPath)) {
    return [];
  }

  const records: ManifestRecord[] = [];
  const content = fs.readFileSync(manifestPath, "utf-8");
  const lines = content.split("\n").filter((line) => line.trim());

  for (const line of lines) {
    try {
      const record = JSON.parse(line) as ManifestRecord;
      records.push(record);
    } catch (err) {
      // Skip malformed lines with warning
      console.warn(`Skipping malformed manifest line: ${line.substring(0, 100)}`);
    }
  }

  return records;
}

export function backfillFromProcessedLines(
  processedLines: any[]
): void {
  for (const line of processedLines) {
    const verification: VerificationResult = {
      passed: line.verified === true,
      errors: line.errors || [],
      cost: 0,
    };

    const backfillCost: Cost = {
      extractorCost: 0,
      verificationCost: 0,
      totalCost: 0,
    };

    // Use backfill without operator overrides, mark as legacy
    recordIngestion(
      line,
      { profile: "filesystem", lane: "fast", extractors: line.extractors || [] },
      verification,
      backfillCost,
      "legacy"
    );
  }
}

function acquireLock(timeoutMs: number = LOCK_TIMEOUT_MS): boolean {
  const { lockPath } = getManifestPaths();
  const startTime = Date.now();
  while (Date.now() - startTime < timeoutMs) {
    try {
      fs.writeFileSync(lockPath, "", { flag: "wx" });
      return true;
    } catch (err: any) {
      if (err.code === "EEXIST") {
        // Lock exists, retry
        const waitTime = Math.min(100, Math.max(10, Math.random() * 50));
        const now = Date.now();
        while (Date.now() - now < waitTime) {
          // Busy wait (OK for short intervals)
        }
        continue;
      }
      throw err;
    }
  }
  return false;
}

function releaseLock(): void {
  const { lockPath } = getManifestPaths();
  try {
    if (fs.existsSync(lockPath)) {
      fs.unlinkSync(lockPath);
    }
  } catch (err) {
    console.warn("Failed to release manifest lock:", err);
  }
}

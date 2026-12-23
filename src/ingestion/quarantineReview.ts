import * as fs from "fs";
import { ManifestRecord } from "./types";
import { loadManifest, getManifestPaths } from "./ingestionManifest";

const LOCK_TIMEOUT_MS = 5000;

function getLatestRecordsById(): ManifestRecord[] {
  const records = loadManifest();
  const latestById = new Map<string, ManifestRecord>();
  for (const record of records) {
    latestById.set(record.id, record);
  }
  return Array.from(latestById.values());
}

function isQuarantinedRecord(record: ManifestRecord): boolean {
  return record.lane === "quarantine" || record.operatorFlags?.quarantine === true;
}

// List all quarantined items (deduplicated by latest generation per id)
export function listQuarantined(): ManifestRecord[] {
  return getLatestRecordsById().filter(isQuarantinedRecord);
}

// Get single quarantined item by ID (latest generation)
export function getQuarantined(id: string): ManifestRecord | undefined {
  const latest = getLatestRecordsById().find((r) => r.id === id);
  return latest && isQuarantinedRecord(latest) ? latest : undefined;
}

// Approve a quarantined item (mark for reingest, clear quarantine)
export function approveQuarantine(id: string, targetLane: string = "fast"): void {
  const record = getQuarantined(id);
  if (!record) {
    throw new Error(`Quarantined record not found: ${id}`);
  }

  const updated: ManifestRecord = {
    ...record,
    lane: targetLane as any,
    operatorFlags: {
      ...record.operatorFlags,
      forceReingest: true,
      quarantine: false,
    },
  };

  // Append updated record
  appendRecord(updated);
}

// Reject a quarantined item (mark as skip)
export function rejectQuarantine(id: string, reason?: string): void {
  const record = getQuarantined(id);
  if (!record) {
    throw new Error(`Quarantined record not found: ${id}`);
  }

  const updated: ManifestRecord = {
    ...record,
    operatorFlags: {
      ...record.operatorFlags,
      skip: true,
      quarantine: false,
    },
  };

  // Append updated record
  appendRecord(updated);
}

// Internal: append a record to manifest (handles locking)
function appendRecord(record: ManifestRecord): void {
  const { manifestPath } = getManifestPaths();
  const lockAcquired = acquireLock();
  if (!lockAcquired) {
    throw new Error(`Failed to acquire manifest lock after ${LOCK_TIMEOUT_MS}ms`);
  }

  try {
    const line = JSON.stringify(record) + "\n";
    fs.appendFileSync(manifestPath, line, { encoding: "utf-8" });

    // fsync
    const fd = fs.openSync(manifestPath, "a");
    fs.fsyncSync(fd);
    fs.closeSync(fd);
  } finally {
    releaseLock();
  }
}

function acquireLock(): boolean {
  const { lockPath } = getManifestPaths();
  const startTime = Date.now();
  while (Date.now() - startTime < LOCK_TIMEOUT_MS) {
    try {
      fs.writeFileSync(lockPath, "", { flag: "wx" });
      return true;
    } catch (err: any) {
      if (err.code === "EEXIST") {
        const waitTime = Math.min(100, Math.max(10, Math.random() * 50));
        const now = Date.now();
        while (Date.now() - now < waitTime) {
          // Busy wait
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

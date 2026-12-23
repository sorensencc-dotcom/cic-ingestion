import crypto from "crypto";
import fs from "fs/promises";
import path from "path";

export const SNAPSHOT_METADATA_VERSION = 1;

export interface SnapshotHashMetadata {
  version: number;
  algorithm: "sha256";
  kernel: string;
  rootfs: string;
  recordedAt: string;
}

export interface SnapshotHashVerifierOptions {
  rootDir?: string;
}

export class SnapshotHashVerifier {
  private firecrackerRoot: string;
  private kernelPath: string;
  private rootfsPath: string;

  constructor(options?: string | SnapshotHashVerifierOptions) {
    const resolvedRoot =
      typeof options === "string"
        ? options
        : options?.rootDir ?? process.env.FIRECRACKER_ROOT ?? "/var/firecracker";
    this.firecrackerRoot = path.resolve(resolvedRoot);
    this.kernelPath = path.join(this.firecrackerRoot, "kernel");
    this.rootfsPath = path.join(this.firecrackerRoot, "rootfs");
  }

  getRootDir(): string {
    return this.firecrackerRoot;
  }

  async verifySnapshotHash(): Promise<boolean> {
    try {
      const kernel = await this.computeFileHash(this.kernelPath);
      const rootfs = await this.computeFileHash(this.rootfsPath);

      // Store versioned hashes for comparison across runs
      const storedSnapshot = await this.getStoredSnapshot();
      if (!storedSnapshot) {
        await this.storeSnapshot({
          version: SNAPSHOT_METADATA_VERSION,
          algorithm: "sha256",
          kernel,
          rootfs,
          recordedAt: new Date().toISOString(),
        });
        return true;
      }

      if (storedSnapshot.version !== SNAPSHOT_METADATA_VERSION) {
        return false;
      }

      return kernel === storedSnapshot.kernel && rootfs === storedSnapshot.rootfs;
    } catch (e) {
      console.error(`Snapshot hash verify failed: ${e}`);
      return false;
    }
  }

  async verifyFsHash(): Promise<boolean> {
    try {
      const fsHash = await this.computeDirectoryHash(this.rootfsPath);
      const storedFs = await this.getStoredFsHash();

      if (!storedFs) {
        await this.storeFsHash(fsHash);
        return true;
      }

      return fsHash === storedFs;
    } catch (e) {
      console.error(`Filesystem hash verify failed: ${e}`);
      return false;
    }
  }

  async verifyEnvHash(): Promise<boolean> {
    try {
      const envHash = this.computeEnvHash();
      const storedEnv = await this.getStoredEnvHash();

      if (!storedEnv) {
        await this.storeEnvHash(envHash);
        return true;
      }

      return envHash === storedEnv;
    } catch (e) {
      console.error(`Environment hash verify failed: ${e}`);
      return false;
    }
  }

  private async computeFileHash(filePath: string): Promise<string> {
    const data = await fs.readFile(filePath);
    return crypto.createHash("sha256").update(data).digest("hex");
  }

  private async computeDirectoryHash(dirPath: string): Promise<string> {
    const hasher = crypto.createHash("sha256");
    const files = (await fs.readdir(dirPath, { recursive: true }))
      .map((f) => String(f))
      .sort((a, b) => a.localeCompare(b));

    for (const file of files) {
      const filePath = path.join(dirPath, file);
      const stat = await fs.stat(filePath);
      if (stat.isFile()) {
        const data = await fs.readFile(filePath);
        hasher.update(file.replaceAll(path.sep, "/"));
        hasher.update(data);
      }
    }

    return hasher.digest("hex");
  }

  private computeEnvHash(): string {
    const envKeys = [
      "NODE_ENV",
      "DETERMINISTIC_SEED",
      "POSTGRES_URL",
      "MAAL_SLO_BUDGET_MS"
    ];

    const envValues = envKeys.map(key => process.env[key] || "").join("|");
    return crypto.createHash("sha256").update(envValues).digest("hex");
  }

  private async getStoredSnapshot(): Promise<SnapshotHashMetadata | null> {
    try {
      const data = await fs.readFile(path.join(this.firecrackerRoot, ".snapshot-hash.json"), "utf8");
      const parsed = JSON.parse(data) as Partial<SnapshotHashMetadata>;
      if (
        typeof parsed.version !== "number" ||
        typeof parsed.kernel !== "string" ||
        typeof parsed.rootfs !== "string"
      ) {
        return null;
      }
      return parsed as SnapshotHashMetadata;
    } catch {
      return null;
    }
  }

  private async storeSnapshot(snapshot: SnapshotHashMetadata): Promise<void> {
    await fs.writeFile(
      path.join(this.firecrackerRoot, ".snapshot-hash.json"),
      JSON.stringify(snapshot, null, 2)
    );
  }

  private async getStoredFsHash(): Promise<string | null> {
    try {
      const data = await fs.readFile(path.join(this.firecrackerRoot, ".fs-hash"), "utf8");
      return data.trim();
    } catch {
      return null;
    }
  }

  private async storeFsHash(hash: string): Promise<void> {
    await fs.writeFile(path.join(this.firecrackerRoot, ".fs-hash"), hash);
  }

  private async getStoredEnvHash(): Promise<string | null> {
    try {
      const data = await fs.readFile(path.join(this.firecrackerRoot, ".env-hash"), "utf8");
      return data.trim();
    } catch {
      return null;
    }
  }

  private async storeEnvHash(hash: string): Promise<void> {
    await fs.writeFile(path.join(this.firecrackerRoot, ".env-hash"), hash);
  }
}

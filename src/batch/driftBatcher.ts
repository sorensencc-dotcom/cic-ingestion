import { GrokProvider } from "../adapters/grok/grok-provider.ts";

export interface DriftCheckRequest {
  id: string;
  baselineHash: string;
  slugs: string[];
}

export interface DriftCheckResult {
  id: string;
  baselineHash: string;
  currentHash: string;
  driftScore: number;
  hasDrift: boolean;
  latencyMs: number;
}

/**
 * Batches drift checks for efficiency.
 * Collects requests, executes single ingest call, distributes results.
 */
export type FlushHandler = (batch: DriftCheckRequest[]) => Promise<void> | void;

export class DriftBatcher {
  private queue: DriftCheckRequest[] = [];
  private flushIntervalMs: number;
  private maxBatchSize: number;
  private flushTimer: NodeJS.Timeout | null = null;
  private onFlush?: FlushHandler;

  constructor(
    flushIntervalMs: number = 100,
    maxBatchSize: number = 50,
    onFlush?: FlushHandler
  ) {
    this.flushIntervalMs = flushIntervalMs;
    this.maxBatchSize = maxBatchSize;
    this.onFlush = onFlush;
  }

  add(request: DriftCheckRequest): void {
    this.queue.push(request);

    // Auto-flush if batch full
    if (this.queue.length >= this.maxBatchSize) {
      void this.flush();
    } else if (!this.flushTimer) {
      // Start timer if not already running
      this.flushTimer = setTimeout(() => void this.flush(), this.flushIntervalMs);
    }
  }

  async flush(): Promise<DriftCheckRequest[]> {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }

    // No-op if queue empty
    if (this.queue.length === 0) {
      return [];
    }

    const batch = this.queue.splice(0, this.maxBatchSize);
    if (this.onFlush) {
      await this.onFlush(batch);
    }
    return batch;
  }

  size(): number {
    return this.queue.length;
  }

  clear(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    this.queue = [];
  }
}

/**
 * Execute batched drift checks while correlating each request's own slugs with its baselineHash.
 * Requests with identical sorted slug sets share a single ingest call.
 */
export async function executeBatchedDriftChecks(
  grok: GrokProvider,
  requests: DriftCheckRequest[]
): Promise<DriftCheckResult[]> {
  if (requests.length === 0) {
    return [];
  }

  // Group requests by canonicalized slug set so each request is compared against its own corpus
  const groups = new Map<string, { slugs: string[]; items: DriftCheckRequest[] }>();
  for (const req of requests) {
    const uniqueSortedSlugs = Array.from(new Set(req.slugs)).sort();
    const key = JSON.stringify(uniqueSortedSlugs);
    const existing = groups.get(key);
    if (existing) {
      existing.items.push(req);
    } else {
      groups.set(key, { slugs: uniqueSortedSlugs, items: [req] });
    }
  }

  const resultsById = new Map<string, DriftCheckResult>();

  for (const { slugs, items } of groups.values()) {
    const startTime = Date.now();
    const ingestResult: any = await grok.execute({
      kind: "ingest",
      slugs,
    });
    const currentHash = ingestResult.lineage?.corpusHash ?? "";
    const latencyMs = Date.now() - startTime;

    for (const req of items) {
      resultsById.set(req.id, {
        id: req.id,
        baselineHash: req.baselineHash,
        currentHash,
        driftScore: req.baselineHash === currentHash ? 0 : 1,
        hasDrift: req.baselineHash !== currentHash,
        latencyMs,
      });
    }
  }

  return requests.map(req => resultsById.get(req.id)!);
}

/**
 * Drift detection job (runs daily/weekly).
 * Collects drift checks throughout period, executes batches without discarding them.
 */
export class DriftDetectionJob {
  private grok: GrokProvider;
  private batcher: DriftBatcher;
  private results: Map<string, DriftCheckResult> = new Map();
  private inFlight: Promise<void>[] = [];

  constructor(grok: GrokProvider) {
    this.grok = grok;
    this.batcher = new DriftBatcher(500, 100, (batch) => {
      const p = executeBatchedDriftChecks(this.grok, batch).then((batchResults) => {
        for (const res of batchResults) {
          this.results.set(res.id, res);
        }
      });
      this.inFlight.push(p);
      return p;
    });
  }

  checkDrift(
    id: string,
    baselineHash: string,
    slugs: string[]
  ): void {
    this.batcher.add({ id, baselineHash, slugs });
  }

  async execute(): Promise<DriftCheckResult[]> {
    // Flush all remaining items in batches
    while (this.batcher.size() > 0) {
      await this.batcher.flush();
    }
    if (this.inFlight.length > 0) {
      await Promise.all(this.inFlight);
      this.inFlight = [];
    }
    return Array.from(this.results.values());
  }

  getResult(id: string): DriftCheckResult | undefined {
    return this.results.get(id);
  }

  clear(): void {
    this.batcher.clear();
    this.results.clear();
  }
}

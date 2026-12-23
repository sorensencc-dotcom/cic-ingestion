import { AdapterInput, AdapterOutput } from "../adapters/BaseAdapter";

export interface WarmPoolEntry {
  key: string;
  data: any;
  timestamp: number;
  ttl: number;
  hits: number;
}

export interface HydrationState {
  embeddings: any[];
  ocr: any;
  models: string[];
  cached: boolean;
  hitRate: number;
}

// Phase 5: Execution orchestrator warm pool
export interface WarmExecutorContainer {
  id: string;
  toolId: string;
  startedAt: number;
  lastUsed: number;
  isHealthy: boolean;
  execCount: number;
}

export interface ExecutorPoolStats {
  totalContainers: number;
  activeContainers: number;
  avgStartupTime: number;
  containerHitRate: number;
}

export interface ToolCapabilityMetadata {
  toolId: string;
  trusted: boolean;
  fastPathEligible: boolean;
  capabilities: string[];
}

export const DEFAULT_TOOL_CAPABILITIES: ToolCapabilityMetadata[] = [
  { toolId: 'read', trusted: true, fastPathEligible: true, capabilities: ['fs:read'] },
  { toolId: 'write', trusted: true, fastPathEligible: true, capabilities: ['fs:write'] },
  { toolId: 'grep', trusted: true, fastPathEligible: true, capabilities: ['fs:search'] },
  { toolId: 'execute_bash', trusted: true, fastPathEligible: true, capabilities: ['shell:exec'] },
];

export interface ExecutorPoolOptions {
  maxPoolSize?: number;
  containerTtlMs?: number;
  toolCapabilities?: ToolCapabilityMetadata[];
}

/**
 * Manages warm container executors and explicit tool capability/trust metadata,
 * separate from AdapterInput hydration caching.
 */
export class ExecutorPoolManager {
  private executorPool = new Map<string, WarmExecutorContainer>();
  private executorStats = {
    totalStartupTime: 0,
    totalStartups: 0,
    containerReuseCount: 0,
  };
  private readonly warmPoolSize: number;
  private readonly containerTtlMs: number;
  private toolCapabilities = new Map<string, ToolCapabilityMetadata>();

  constructor(options: ExecutorPoolOptions = {}) {
    this.warmPoolSize = options.maxPoolSize ?? 5;
    this.containerTtlMs = options.containerTtlMs ?? 600000;
    const initialCapabilities = options.toolCapabilities ?? DEFAULT_TOOL_CAPABILITIES;
    for (const meta of initialCapabilities) {
      this.toolCapabilities.set(meta.toolId, meta);
    }
  }

  registerToolCapability(metadata: ToolCapabilityMetadata): void {
    this.toolCapabilities.set(metadata.toolId, metadata);
  }

  getToolCapability(toolId: string): ToolCapabilityMetadata | null {
    return this.toolCapabilities.get(toolId) ?? null;
  }

  getWarmExecutor(toolId: string): WarmExecutorContainer {
    const now = Date.now();

    for (const [, container] of this.executorPool) {
      if (container.toolId === toolId && container.isHealthy) {
        container.lastUsed = now;
        container.execCount++;
        this.executorStats.containerReuseCount++;
        return container;
      }
    }

    const newContainer: WarmExecutorContainer = {
      id: `executor-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      toolId,
      startedAt: now,
      lastUsed: now,
      isHealthy: true,
      execCount: 1,
    };

    if (this.executorPool.size < this.warmPoolSize) {
      this.executorPool.set(newContainer.id, newContainer);
    }

    return newContainer;
  }

  isTrustedTool(toolId: string, requiredCapability?: string): boolean {
    const meta = this.toolCapabilities.get(toolId);
    if (!meta || !meta.trusted || !meta.fastPathEligible) {
      return false;
    }
    if (requiredCapability) {
      return meta.capabilities.includes(requiredCapability);
    }
    return true;
  }

  recordExecutorStartup(_toolId: string, startupTime: number): void {
    this.executorStats.totalStartupTime += startupTime;
    this.executorStats.totalStartups++;
  }

  getExecutorPoolStats(): ExecutorPoolStats {
    const healthyContainers = Array.from(this.executorPool.values()).filter(c => c.isHealthy).length;
    const avgStartupTime = this.executorStats.totalStartups > 0
      ? this.executorStats.totalStartupTime / this.executorStats.totalStartups
      : 0;

    return {
      totalContainers: this.executorPool.size,
      activeContainers: healthyContainers,
      avgStartupTime,
      containerHitRate: this.executorStats.totalStartups > 0
        ? this.executorStats.containerReuseCount / (this.executorStats.containerReuseCount + this.executorStats.totalStartups)
        : 0,
    };
  }

  cleanupExpired(now: number = Date.now()): number {
    let evicted = 0;
    for (const [id, container] of this.executorPool) {
      if (now - container.lastUsed > this.containerTtlMs) {
        this.executorPool.delete(id);
        evicted++;
      }
    }
    return evicted;
  }

  clear(): void {
    this.executorPool.clear();
  }
}

export class WarmPoolManager {
  private pool = new Map<string, WarmPoolEntry>();
  private stats = {
    hits: 0,
    misses: 0,
    evictions: 0,
  };

  private executorPoolManager: ExecutorPoolManager;

  private defaultTTL: number;
  private maxPoolSize: number;
  private cleanupInterval: NodeJS.Timeout | null = null;

  constructor(ttl = 3600000, maxSize = 1000, executorOptions?: ExecutorPoolOptions) {
    this.defaultTTL = ttl;
    this.maxPoolSize = maxSize;
    this.executorPoolManager = new ExecutorPoolManager(executorOptions);
    this.startCleanupInterval();
  }

  getExecutorPoolManager(): ExecutorPoolManager {
    return this.executorPoolManager;
  }

  async hydrate(input: AdapterInput): Promise<AdapterInput & { warm: boolean; hydration: HydrationState }> {
    const key = this.computeKey(input);

    if (this.pool.has(key)) {
      const entry = this.pool.get(key)!;
      entry.hits++;
      this.stats.hits++;

      return {
        ...input,
        warm: true,
        hydration: {
          embeddings: entry.data.embeddings || [],
          ocr: entry.data.ocr || null,
          models: entry.data.models || [],
          cached: true,
          hitRate: this.getHitRate(),
        },
      };
    }

    this.stats.misses++;

    const hydrated = await this.buildWarmState(input);
    this.pool.set(key, {
      key,
      data: hydrated,
      timestamp: Date.now(),
      ttl: this.defaultTTL,
      hits: 0,
    });

    return {
      ...input,
      warm: false,
      hydration: {
        embeddings: hydrated.embeddings || [],
        ocr: hydrated.ocr || null,
        models: hydrated.models || [],
        cached: false,
        hitRate: this.getHitRate(),
      },
    };
  }

  async hydrateMany(inputs: AdapterInput[]): Promise<(AdapterInput & { warm: boolean; hydration: HydrationState })[]> {
    return Promise.all(inputs.map((i) => this.hydrate(i)));
  }

  /**
   * Phase 5: Get warm executor container for tool (delegated to ExecutorPoolManager).
   */
  getWarmExecutor(toolId: string): WarmExecutorContainer {
    return this.executorPoolManager.getWarmExecutor(toolId);
  }

  /**
   * Check if tool is eligible for fast-path via explicit capability/trust metadata.
   */
  isTrustedTool(toolId: string, requiredCapability?: string): boolean {
    return this.executorPoolManager.isTrustedTool(toolId, requiredCapability);
  }

  /**
   * Register or update capability/trust metadata for a tool.
   */
  registerToolCapability(metadata: ToolCapabilityMetadata): void {
    this.executorPoolManager.registerToolCapability(metadata);
  }

  /**
   * Record executor startup time for warm pool optimization.
   */
  recordExecutorStartup(toolId: string, startupTime: number): void {
    this.executorPoolManager.recordExecutorStartup(toolId, startupTime);
  }

  /**
   * Get executor pool statistics.
   */
  getExecutorPoolStats(): ExecutorPoolStats {
    return this.executorPoolManager.getExecutorPoolStats();
  }

  private async buildWarmState(input: AdapterInput): Promise<any> {
    return {
      embeddings: [],
      ocr: null,
      models: [],
    };
  }

  private computeKey(input: AdapterInput): string {
    return `${input.key}:${JSON.stringify(input.metadata || {})}`;
  }

  invalidate(key: string): boolean {
    return this.pool.delete(key);
  }

  invalidateByPrefix(prefix: string): number {
    let count = 0;
    for (const [k] of this.pool) {
      if (k.startsWith(prefix)) {
        this.pool.delete(k);
        count++;
      }
    }
    return count;
  }

  clear(): void {
    this.pool.clear();
    this.stats = { hits: 0, misses: 0, evictions: 0 };
  }

  getStats() {
    return {
      ...this.stats,
      poolSize: this.pool.size,
      hitRate: this.getHitRate(),
    };
  }

  private getHitRate(): number {
    const total = this.stats.hits + this.stats.misses;
    return total === 0 ? 0 : this.stats.hits / total;
  }

  private startCleanupInterval(): void {
    this.cleanupInterval = setInterval(() => {
      const now = Date.now();
      let evicted = 0;

      // Clean hydration pool
      for (const [k, v] of this.pool) {
        if (now - v.timestamp > v.ttl) {
          this.pool.delete(k);
          evicted++;
        }
      }

      if (this.pool.size > this.maxPoolSize) {
        const entriesToRemove = this.pool.size - this.maxPoolSize;
        const sorted = Array.from(this.pool.values()).sort(
          (a, b) => a.hits - b.hits || a.timestamp - b.timestamp
        );

        for (let i = 0; i < entriesToRemove; i++) {
          this.pool.delete(sorted[i].key);
          evicted++;
        }
      }

      // Clean executor pool (Phase 5)
      evicted += this.executorPoolManager.cleanupExpired(now);

      this.stats.evictions += evicted;
    }, 60000); // cleanup every minute
    this.cleanupInterval.unref?.();
  }

  destroy(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    this.clear();
  }
}

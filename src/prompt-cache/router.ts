/**
 * CIC Prompt Cache Router
 * Manages prompt cache state and metrics
 */

import { CacheConfig, DEFAULT_CACHE_CONFIG } from './config/CacheConfig';

export type { CacheConfig };

export interface CacheSummary {
  eligible_docs: number;
  overall_hit_rate_percent: number;
  total_cache_hits: number;
  total_cache_misses: number;
  total_cache_read_tokens_saved: number;
}

export class CICPromptCacheRouter {
  private config: CacheConfig;
  private summary: CacheSummary;

  constructor(config: Partial<CacheConfig> = {}) {
    this.config = {
      ...DEFAULT_CACHE_CONFIG,
      ...config,
      pricingTiers: {
        ...DEFAULT_CACHE_CONFIG.pricingTiers,
        ...(config.pricingTiers || {}),
      },
    };
    this.summary = {
      eligible_docs: 0,
      overall_hit_rate_percent: 0,
      total_cache_hits: 0,
      total_cache_misses: 0,
      total_cache_read_tokens_saved: 0,
    };
  }

  getConfig(): CacheConfig {
    return this.config;
  }

  getSummary(): CacheSummary {
    return this.summary;
  }

  clearRegistry(): void {
    this.summary = {
      eligible_docs: 0,
      overall_hit_rate_percent: 0,
      total_cache_hits: 0,
      total_cache_misses: 0,
      total_cache_read_tokens_saved: 0,
    };
  }
}

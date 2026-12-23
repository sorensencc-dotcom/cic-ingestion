/**
 * Usage & Cost Ledger
 * Append-only JSON ledger tracking all LLM calls with tokens, cost, and metadata
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export interface LedgerEntry {
  ts: string;         // ISO timestamp
  model: string;
  tokensIn: number;
  tokensOut: number;
  totalTokens: number;
  cost: number;       // Actual USD spent (0 for local models)
  counterfactualCost?: number; // Estimated cloud USD saved when local === true
  source: string;     // e.g. "cic-ingest", "cic-orchestrate"
  stage: string;      // e.g. "ORCHESTRATE→SYNTHESIZE"
  agent: string;      // e.g. "researcher"
  jobId?: string;
  local: boolean;     // true = local model
  env?: 'dev' | 'prod';
}

export interface DailySummary {
  dailyTokens: number;
  dailyCost: number;
  dailySavings: number;
  weeklyTokens: number;
  weeklyCost: number;
  weeklySavings: number;
  emaTokens: number;
  emaCost: number;
  byStage: Record<string, number>;
  byAgent: Record<string, { tokens: number; cost: number; savings: number }>;
  byEnv: {
    dev: { tokens: number; cost: number };
    prod: { tokens: number; cost: number };
  };
  history7d: Array<{ date: string; tokens: number; cost: number; savings: number }>;
}

function getActualCost(entry: LedgerEntry): number {
  if (entry.local) {
    // When counterfactualCost is provided separately, entry.cost may hold actual compute cost (typically 0).
    // Legacy local entries overloaded entry.cost with counterfactual savings.
    return entry.counterfactualCost !== undefined ? entry.cost : 0;
  }
  return entry.cost;
}

function getCounterfactualSavings(entry: LedgerEntry): number {
  if (!entry.local) return 0;
  return entry.counterfactualCost ?? entry.cost;
}

class UsageLedgerClass {
  private ledgerPath: string;

  constructor(ledgerPath?: string) {
    this.ledgerPath = ledgerPath || path.join(process.cwd(), 'cic-usage-ledger.json');
  }

  private atomicWrite(payload: unknown): void {
    const dir = path.dirname(this.ledgerPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${this.ledgerPath}.tmp.${process.pid}.${crypto.randomUUID()}`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf-8');
    if (fs.existsSync(this.ledgerPath)) {
      fs.unlinkSync(this.ledgerPath);
    }
    fs.renameSync(tmpPath, this.ledgerPath);
  }

  private ensureLedger(): void {
    if (!fs.existsSync(this.ledgerPath)) {
      this.atomicWrite({ entries: [] });
    }
  }

  log(entry: LedgerEntry): void {
    this.ensureLedger();
    const data = JSON.parse(fs.readFileSync(this.ledgerPath, 'utf-8'));
    data.entries.push(entry);
    this.atomicWrite(data);
  }

  private readEntries(): LedgerEntry[] {
    this.ensureLedger();
    const data = JSON.parse(fs.readFileSync(this.ledgerPath, 'utf-8'));
    return data.entries || [];
  }

  getDailySummary(): DailySummary {
    const entries = this.readEntries();
    const now = new Date();
    const day = 24 * 60 * 60 * 1000;
    const week = 7 * day;

    const cutoff24h = new Date(now.getTime() - day);
    const cutoff7d = new Date(now.getTime() - week);

    const daily = entries.filter(e => new Date(e.ts).getTime() >= cutoff24h.getTime());
    const weekly = entries.filter(e => new Date(e.ts).getTime() >= cutoff7d.getTime());

    const dailyTokens = daily.reduce((sum, e) => sum + e.totalTokens, 0);
    const dailyCost = daily.reduce((sum, e) => sum + getActualCost(e), 0);
    const dailySavings = daily.reduce((sum, e) => sum + getCounterfactualSavings(e), 0);

    const weeklyTokens = weekly.reduce((sum, e) => sum + e.totalTokens, 0);
    const weeklyCost = weekly.reduce((sum, e) => sum + getActualCost(e), 0);
    const weeklySavings = weekly.reduce((sum, e) => sum + getCounterfactualSavings(e), 0);

    const emaTokens = this.getEMA(daily, 'totalTokens');
    const emaCost = this.getEMA(daily, 'cost');

    const byStage: Record<string, number> = {};
    daily.forEach(e => {
      byStage[e.stage] = (byStage[e.stage] || 0) + e.totalTokens;
    });

    const byAgent: Record<string, { tokens: number; cost: number; savings: number }> = {};
    const byEnv: DailySummary['byEnv'] = {
      dev: { tokens: 0, cost: 0 },
      prod: { tokens: 0, cost: 0 },
    };

    daily.forEach(e => {
      const actual = getActualCost(e);
      const savings = getCounterfactualSavings(e);
      if (!byAgent[e.agent]) {
        byAgent[e.agent] = { tokens: 0, cost: 0, savings: 0 };
      }
      byAgent[e.agent].tokens += e.totalTokens;
      byAgent[e.agent].cost += actual;
      byAgent[e.agent].savings += savings;

      const envKey = e.env === 'prod' ? 'prod' : 'dev';
      byEnv[envKey].tokens += e.totalTokens;
      byEnv[envKey].cost += actual;
    });

    const buckets = new Map<string, { tokens: number; cost: number; savings: number }>();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getTime() - i * day);
      buckets.set(d.toISOString().split('T')[0], { tokens: 0, cost: 0, savings: 0 });
    }
    weekly.forEach(e => {
      const dateKey = new Date(e.ts).toISOString().split('T')[0];
      const bucket = buckets.get(dateKey);
      if (bucket) {
        bucket.tokens += e.totalTokens;
        bucket.cost += getActualCost(e);
        bucket.savings += getCounterfactualSavings(e);
      }
    });
    const history7d = Array.from(buckets.entries()).map(([date, vals]) => ({
      date,
      ...vals,
    }));

    return {
      dailyTokens,
      dailyCost,
      dailySavings,
      weeklyTokens,
      weeklyCost,
      weeklySavings,
      emaTokens,
      emaCost,
      byStage,
      byAgent,
      byEnv,
      history7d,
    };
  }

  private getEMA(entries: LedgerEntry[], field: 'totalTokens' | 'cost', alpha = 0.3): number {
    if (entries.length === 0) return 0;
    let ema = 0;
    entries.forEach(e => {
      const val = field === 'totalTokens' ? e.totalTokens : getActualCost(e);
      ema = alpha * val + (1 - alpha) * ema;
    });
    return ema;
  }

  getProjection(days = 30): { tokens: number; cost: number } {
    const summary = this.getDailySummary();
    return {
      tokens: summary.emaTokens * days,
      cost: summary.emaCost * days,
    };
  }
}

export const UsageLedger = new UsageLedgerClass();

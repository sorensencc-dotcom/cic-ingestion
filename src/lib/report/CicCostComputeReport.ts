/**
 * Unified CIC Cost & Compute Report
 * Single source of truth for all cost/usage analytics
 */

import { UsageLedger, type DailySummary } from '../usage/UsageLedger.ts';
import { getDailyGpuCost } from '../cost/GpuAmortization.ts';

export interface CicCostComputeReport {
  usage: {
    dailyTokens: number;
    weeklyTokens: number;
    dailyProjection: number;
  };
  cost: {
    dailyCost: number;
    weeklyCost: number;
    dailyProjection: number;
  };
  local: {
    dailySavings: number;
    weeklySavings: number;
    gpuCostPerDay: number;
    roi: number;
  };
  agents: {
    burn: Record<string, { tokens: number; cost: number }>;
    savings: Record<string, number>;
  };
  env?: {
    daily: {
      dev: { tokens: number; cost: number };
      prod: { tokens: number; cost: number };
    };
  };
  history7d?: Array<{ date: string; tokens: number; cost: number; savings: number }>;
  budget?: {
    ema: number;
    alert: boolean;
    limit: number;
  };
}

export function generateCicCostComputeReport(): CicCostComputeReport {
  const summary = UsageLedger.getDailySummary();
  const projection = UsageLedger.getProjection(30);
  const gpuCost = getDailyGpuCost();

  // Agent burn (actual spend, already separate from counterfactual local savings)
  const agentBurn: Record<string, { tokens: number; cost: number }> = {};
  Object.entries(summary.byAgent).forEach(([agent, stats]) => {
    agentBurn[agent] = {
      tokens: stats.tokens,
      cost: stats.cost,
    };
  });

  // Agent savings
  const agentSavings: Record<string, number> = {};
  Object.entries(summary.byAgent).forEach(([agent, stats]) => {
    agentSavings[agent] = stats.savings;
  });

  // ROI calculation
  const roi = summary.dailySavings > 0 ? summary.dailySavings / gpuCost : 0;

  // Budget alerts (EMA-based)
  const dailyBudget = parseFloat(process.env.CIC_DAILY_BUDGET ?? '5.0');
  const budgetAlert = summary.emaCost > dailyBudget;

  return {
    usage: {
      dailyTokens: summary.dailyTokens,
      weeklyTokens: summary.weeklyTokens,
      dailyProjection: projection.tokens,
    },
    cost: {
      dailyCost: summary.dailyCost,
      weeklyCost: summary.weeklyCost,
      dailyProjection: projection.cost,
    },
    local: {
      dailySavings: summary.dailySavings,
      weeklySavings: summary.weeklySavings,
      gpuCostPerDay: gpuCost,
      roi,
    },
    agents: {
      burn: agentBurn,
      savings: agentSavings,
    },
    env: {
      daily: summary.byEnv,
    },
    history7d: summary.history7d,
    budget: {
      ema: summary.emaCost,
      alert: budgetAlert,
      limit: dailyBudget,
    },
  };
}

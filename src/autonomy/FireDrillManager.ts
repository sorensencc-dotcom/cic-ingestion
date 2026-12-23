/**
 * Fire-Drill Manager: D-Phase Integration
 * Runs resilience tests against MAAL routing layer
 * Reports violations to SLO controller + governance layer
 */

import { ChatPayload, ChatResult, Provider, ResponseValidator } from "../core/modelRouter";
import { ModelSpec } from "../core/modelSpec";
import { logEvent } from "../observability/events";

export type FireDrillFailureMode =
  | "500"
  | "timeout"
  | "malformed"
  | "empty"
  | "drift"
  | "capability_mismatch"
  | "ok";

export interface FireDrillProvider extends Provider {
  simulate(config: { type: FireDrillFailureMode; delayMs?: number }): void;
  reset?(): void;
}

export interface FireDrillResult {
  name: string;
  mode: string;
  passed: boolean;
  error?: string;
  result?: ChatResult;
  fallbackUsed?: boolean;
}

export interface FireDrillConfig {
  enabled: boolean;
  runOnStartup?: boolean;
  runOnInterval?: number; // ms
  failureThreshold?: number; // % of drills that must pass (default 100)
  reportToSLO?: boolean;
  provider?: FireDrillProvider;
}

export interface FireDrillReport {
  timestamp: Date;
  totalDrills: number;
  passedDrills: number;
  failedDrills: number;
  passRate: string;
  violations: FireDrillResult[];
  healthy: boolean;
}

const DRILL_MODEL_SPEC: ModelSpec = {
  name: "test-model",
  provider: "fire-drill",
  type: "mock",
  env: "",
  apiBase: "",
  supports: {
    chat: true,
    toolCalls: true,
    vision: true,
    streaming: true,
    embeddings: true,
  },
};

export class FireDrillManager {
  private config: FireDrillConfig;
  private provider: FireDrillProvider | null;
  private lastReport: FireDrillReport | null = null;
  private intervalHandle: NodeJS.Timeout | null = null;

  constructor(
    config: FireDrillConfig = { enabled: true, reportToSLO: true },
    provider?: FireDrillProvider
  ) {
    this.config = config;
    this.provider = provider ?? config.provider ?? null;
  }

  setProvider(provider: FireDrillProvider): void {
    this.provider = provider;
  }

  async runDrills(): Promise<FireDrillReport> {
    if (!this.provider) {
      throw new Error("FireDrillProvider must be injected before running fire drills");
    }

    const startTime = Date.now();
    const results: FireDrillResult[] = [
      await this.runErrorDrill("D-1", "500_error", "500"),
      await this.runErrorDrill("D-2", "timeout", "timeout", 100),
      await this.runErrorDrill("D-3", "malformed_json", "malformed"),
      await this.runEmptyResponseDrill(),
      await this.runDriftedResponseDrill(),
      await this.runCapabilityMismatchDrill(),
    ];

    const passed = results.filter((r) => r.passed).length;
    const total = results.length;
    const passRate = ((passed / total) * 100).toFixed(1) + "%";

    const report: FireDrillReport = {
      timestamp: new Date(),
      totalDrills: total,
      passedDrills: passed,
      failedDrills: total - passed,
      passRate,
      violations: results.filter((r) => !r.passed),
      healthy: passed === total,
    };

    this.lastReport = report;

    logEvent({
      eventName: "MODEL_CALL_SUCCESS",
      model: "FireDrillManager",
      agent: "D-Phase",
      latencyMs: Date.now() - startTime,
      error: report.healthy ? undefined : `${report.failedDrills} drills failed`,
      tokensUsed: { input: 0, output: 0 }
    });

    return report;
  }

  startSchedule(intervalMs: number): void {
    if (this.intervalHandle) clearInterval(this.intervalHandle);

    this.intervalHandle = setInterval(async () => {
      await this.runDrills();
    }, intervalMs || this.config.runOnInterval || 3600000);
  }

  stopSchedule(): void {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
  }

  getLastReport(): FireDrillReport | null {
    return this.lastReport;
  }

  isHealthy(): boolean {
    return this.lastReport?.healthy ?? true;
  }

  private async runErrorDrill(
    name: string,
    mode: string,
    failureType: FireDrillFailureMode,
    delayMs?: number
  ): Promise<FireDrillResult> {
    const drill: FireDrillResult = { name, mode, passed: false };
    try {
      this.provider!.simulate({ type: failureType, delayMs });
      const payload: ChatPayload = { model: DRILL_MODEL_SPEC.name, messages: [] };
      await this.provider!.callChat(DRILL_MODEL_SPEC, payload);
    } catch (err: any) {
      drill.error = err.message;
      drill.passed = true;
    }
    return drill;
  }

  private async runEmptyResponseDrill(): Promise<FireDrillResult> {
    const drill: FireDrillResult = { name: "D-4", mode: "empty_response", passed: false };
    try {
      this.provider!.simulate({ type: "empty" });
      const result = await this.provider!.callChat(DRILL_MODEL_SPEC, {
        model: DRILL_MODEL_SPEC.name,
        messages: [],
      });
      const isValid = ResponseValidator.validateText(result.text);
      drill.passed = !isValid.valid;
    } catch (err: any) {
      drill.error = err.message;
    }
    return drill;
  }

  private async runDriftedResponseDrill(): Promise<FireDrillResult> {
    const drill: FireDrillResult = { name: "D-5", mode: "drifted_response", passed: false };
    try {
      this.provider!.simulate({ type: "drift" });
      const result = await this.provider!.callChat(DRILL_MODEL_SPEC, {
        model: DRILL_MODEL_SPEC.name,
        messages: [],
      });
      drill.passed = !!result && result.text !== "OK response";
    } catch (err: any) {
      drill.error = err.message;
    }
    return drill;
  }

  private async runCapabilityMismatchDrill(): Promise<FireDrillResult> {
    const drill: FireDrillResult = { name: "D-6", mode: "capability_mismatch", passed: false };
    try {
      this.provider!.simulate({ type: "capability_mismatch" });
      const payload: ChatPayload = {
        model: DRILL_MODEL_SPEC.name,
        messages: [],
        requires: { vision: true },
      };
      const spec: ModelSpec = {
        ...DRILL_MODEL_SPEC,
        supports: { ...DRILL_MODEL_SPEC.supports, vision: false },
      };
      const result = await this.provider!.callChat(spec, payload);
      const isValid = ResponseValidator.validateCapability(result.raw, payload.requires, spec);
      drill.passed = !isValid.valid;
    } catch (err: any) {
      drill.error = err.message;
    }
    return drill;
  }
}

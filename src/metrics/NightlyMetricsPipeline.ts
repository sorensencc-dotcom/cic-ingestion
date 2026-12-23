import { Pool } from 'pg';
import { MetricsEngine } from './MetricsEngine';

export class NightlyMetricsPipeline {
  constructor(
    private readonly pool: Pool,
    private readonly engine: MetricsEngine
  ) {}

  async run(): Promise<void> {
    const day = new Date().toISOString().slice(0, 10);

    const metrics = await this.engine.computeNightlyMetrics();

    const missing: string[] = [];
    if (!metrics.vr) missing.push('vr');
    if (!metrics.rsi) missing.push('rsi');
    if (!metrics.css) missing.push('css');
    if (!metrics.id) missing.push('id');
    if (!metrics.grs) missing.push('grs');

    if (missing.length === 5) {
      console.warn(`[Phase6] All nightly metrics unavailable for day ${day}, skipping ingestion`);
      return;
    }

    if (missing.length > 0) {
      console.warn(
        `[Phase6] Partial nightly metrics for day ${day} (missing: ${missing.join(', ')}), persisting available metrics`
      );
    }

    await this.pool.query(
      `
      SELECT nightly_metrics_upsert($1, $2, $3, $4, $5, $6, $7, $8)
      `,
      [
        day,
        metrics.vr?.violation_rate ?? null,
        metrics.rsi?.rollback_severity_index ?? null,
        metrics.css?.cohort_stability_score ?? null,
        metrics.id?.impact_drift ?? null,
        metrics.grs?.avg_risk_score ?? null,
        metrics.grs?.avg_threshold ?? null,
        metrics.grs?.avg_lambda ?? null
      ]
    );

    console.log(`[Phase6] Nightly metrics computed for ${day}`);
  }
}

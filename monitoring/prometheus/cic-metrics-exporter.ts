import express from "express";
import client from "prom-client";
import { metricsRegistry } from "./sandbox-3-metrics";

const app = express();
export const registry = metricsRegistry;

const latencyHistogram = new client.Histogram({
  name: "cic_api_latency_ms",
  help: "Latency histogram for CIC API",
  buckets: [10, 25, 50, 100, 250, 500, 1000],
  registers: [registry],
});

const driftGauge = new client.Gauge({
  name: "cic_drift_score",
  help: "Drift v3 score",
  registers: [registry],
});

app.get("/metrics", async (_req, res) => {
  res.set("Content-Type", registry.contentType);
  res.end(await registry.metrics());
});

app.listen(8081, () => {
  console.log("CIC metrics exporter running on :8081");
});

import client from "prom-client";
import { metricsRegistry } from "../prometheus/sandbox-3-metrics";

export const onnxLatency = new client.Histogram({
  name: "sandbox3_onnx_inference_ms",
  help: "ONNX inference latency",
  buckets: [1, 5, 10, 20, 50, 100],
  registers: [metricsRegistry],
});

export type OnnxInferenceMeasurer = () => Promise<number | null>;

export async function collectOnnxMetrics(
  measureFn?: OnnxInferenceMeasurer
): Promise<number | null> {
  if (!measureFn) {
    return null;
  }
  const latency = await measureFn();
  if (typeof latency === "number" && Number.isFinite(latency)) {
    onnxLatency.observe(latency);
    return latency;
  }
  return null;
}

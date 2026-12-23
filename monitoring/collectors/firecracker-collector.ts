import { firecrackerBootHistogram } from "../prometheus/sandbox-3-metrics";

export type BootTimeMeasurer = () => Promise<number | null>;

export async function collectFirecrackerMetrics(
  measureFn?: BootTimeMeasurer
): Promise<number | null> {
  if (!measureFn) {
    return null;
  }
  const bootTime = await measureFn();
  if (typeof bootTime === "number" && Number.isFinite(bootTime)) {
    firecrackerBootHistogram.observe(bootTime);
    return bootTime;
  }
  return null;
}

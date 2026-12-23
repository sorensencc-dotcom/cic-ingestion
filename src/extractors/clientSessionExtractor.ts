// cic-ingestion/src/extractors/clientSessionExtractor.ts
// semver: 0.1.0
// date: 2026-06-29

import crypto from "crypto";

export interface ClientSessionEntry {
  id?: string;
  source?: string;
  type: string;
  timestamp: number;
  backend: string;
  request: any;
  response: any;
}

export async function clientSessionExtractor(entry: ClientSessionEntry) {
  const { backend, response, timestamp } = entry;
  const latency_ms = response?.meta?.latency_ms ?? null;
  const tokens = response?.usage?.total_tokens ?? null;
  const driftSignals = {
    latency: response?.meta?.latency_ms,
    tokens: response?.usage?.total_tokens,
    backend,
  };

  return {
    id: entry.id || (backend && timestamp != null ? `${backend}-${timestamp}` : crypto.randomUUID()),
    source: entry.source || backend || "client_session",
    payload: {
      type: "client_session",
      backend,
      latency_ms,
      tokens,
      timestamp,
      request: entry.request,
      response: entry.response,
      driftSignals,
    },
    type: "client_session",
    backend,
    latency_ms,
    tokens,
    timestamp,
    driftSignals,
  };
}

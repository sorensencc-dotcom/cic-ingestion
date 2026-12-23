/**
 * Mappers: TorqueQuery shapes → Console v3 mock shapes
 * Ensures UI works without changes when switching backends
 */

export interface TorqueHealth {
  status: 'healthy' | 'degraded' | 'down';
  uptime: number;
  services: Array<{ name: string; status: string; latencyMs?: number }>;
  timestamp: string;
}

export interface ConsoleHealth {
  status: 'green' | 'yellow' | 'red';
  uptimePercent: number | null;
  activeServices: number;
  lastErrorAt: string | null;
}

export function mapTorqueHealthToConsole(torque: any): ConsoleHealth {
  const statusMap: Record<string, 'green' | 'yellow' | 'red'> = {
    healthy: 'green',
    degraded: 'yellow',
    down: 'red',
  };

  return {
    status: statusMap[torque.status] || 'yellow',
    uptimePercent: typeof torque.uptime === 'number' ? torque.uptime : null,
    activeServices: Array.isArray(torque.services)
      ? torque.services.length
      : (typeof torque.activeServices === 'number' ? torque.activeServices : 0),
    lastErrorAt: torque.status === 'healthy'
      ? null
      : (torque.lastErrorAt || torque.timestamp || new Date().toISOString()),
  };
}

export interface TorquePipeline {
  id: string;
  name: string;
  state: string;
  progress?: number;
  eta?: number;
}

export interface ConsolePipeline {
  id: string;
  name: string;
  progressPercent: number;
  etaSeconds: number | null;
  status: 'running' | 'complete' | 'failed';
}

export function mapTorquePipelinesToConsole(torque: any): ConsolePipeline[] {
  const pipelines = torque.pipelines || [];

  return pipelines.map((p: any) => ({
    id: p.id,
    name: p.name,
    progressPercent: typeof p.progress === 'number' ? Math.min(100, Math.max(0, p.progress)) : 0,
    etaSeconds: typeof p.eta === 'number' ? p.eta : null,
    status: p.state === 'running' ? 'running' : p.state === 'complete' ? 'complete' : 'failed',
  }));
}

export interface TorqueAlert {
  id: string;
  severity: string;
  message: string;
  createdAt: string;
  source: string;
}

export interface ConsoleAlert {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  timestamp: string;
  source: string;
}

export function mapTorqueAlertsToConsole(torque: any): ConsoleAlert[] {
  const alerts = torque.alerts || [];

  return alerts.slice(0, 4).map((a: any) => ({
    id: a.id,
    severity: (a.severity as 'info' | 'warning' | 'critical') || 'info',
    title: a.title || a.message?.split('\n')[0] || 'Alert',
    message: a.message,
    timestamp: a.createdAt || a.timestamp || new Date().toISOString(),
    source: a.source || 'Unknown',
  }));
}

export interface TorqueWorkspace {
  userId?: string;
  userName?: string;
  userEmail?: string;
  permissions?: Array<{ name: string; granted: boolean }>;
  activities?: Array<{ id: string; action: string; timestamp: string; actor: string }>;
}

export interface ConsoleWorkspace {
  user: { id: string | null; name: string | null; email: string | null; role: string | null };
  permissions: Array<{ name: string; granted: boolean }>;
  activityLog: Array<{ id: string; action: string; timestamp: string; actor: string | null }>;
}

export function mapTorqueWorkspaceToConsole(torque: any): ConsoleWorkspace {
  return {
    user: {
      id: torque.userId ?? null,
      name: torque.userName ?? null,
      email: torque.userEmail ?? null,
      role: torque.userRole ?? null,
    },
    permissions: Array.isArray(torque.permissions) ? torque.permissions : [],
    activityLog: (torque.activities || []).map((a: any) => ({
      id: a.id,
      action: a.action,
      timestamp: a.timestamp,
      actor: a.actor ?? null,
    })),
  };
}

export interface TorqueAgent {
  id: string;
  name: string;
  status: string;
  lastActivityAt?: string;
  costLast5m?: number;
  heartbeat?: { latencyMs: number; lastPulse: string };
}

export interface ConsoleAgent {
  id: string;
  name: string;
  status: 'online' | 'degraded' | 'offline';
  lastExecution: string | null;
  costLast5m: number | null;
  heartbeat: { latencyMs: number; lastPulse: string } | null;
}

export function mapTorqueAgentsToConsole(torque: any): ConsoleAgent[] {
  const agents = torque.agents || [];

  return agents.map((a: any) => ({
    id: a.id,
    name: a.name,
    status: (a.status as 'online' | 'degraded' | 'offline') || 'online',
    lastExecution: a.lastActivityAt ?? null,
    costLast5m: typeof a.costLast5m === 'number' ? a.costLast5m : null,
    heartbeat: a.heartbeat ?? null,
  }));
}

export interface TorqueAgentDetail {
  id: string;
  name: string;
  version?: string;
  region?: string;
  capabilities?: string[];
  heartbeat?: any;
  costTimeline?: any[];
  executionLog?: any[];
  approvalHistory?: any[];
  skillUsage?: any[];
}

export interface ConsoleAgentDetail {
  id: string;
  metadata: { name: string | null; version: string | null; region: string | null; capabilities: string[] };
  heartbeat: { latencyMs: number | null; queueDepth: number | null; health: string; lastPulse: string | null } | null;
  costTimeline: Array<{ timestamp: string; cost: number }>;
  executionLog: any[];
  approvalHistory: any[];
  skillUsage: any[];
}

export function mapTorqueAgentDetailToConsole(torque: any): ConsoleAgentDetail {
  return {
    id: torque.id,
    metadata: {
      name: torque.name ?? null,
      version: torque.version ?? null,
      region: torque.region ?? null,
      capabilities: torque.capabilities || [],
    },
    heartbeat: torque.heartbeat ?? null,
    costTimeline: Array.isArray(torque.costTimeline) ? torque.costTimeline : [],
    executionLog: torque.executionLog || [],
    approvalHistory: torque.approvalHistory || [],
    skillUsage: torque.skillUsage || [],
  };
}

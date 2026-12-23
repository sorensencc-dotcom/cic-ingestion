import React, { useState, useEffect } from 'react';

interface UsageSummary {
  dailyTokens: number;
  dailyCost: number;
  weeklyTokens: number;
  weeklyCost: number;
  emaTokens: number;
  emaCost: number;
  byStage: Record<string, number>;
  byAgent: Record<string, { tokens: number; cost: number; savings?: number }>;
}

interface AgentBurn {
  [agent: string]: { tokens: number; cost: number };
}

interface LocalROI {
  dailySavings: number;
  weeklySavings: number;
  gpuCostPerDay: number;
  roi: number;
}

export const CostComputePanel: React.FC<{ apiBaseUrl?: string }> = ({
  apiBaseUrl = 'http://localhost:3000',
}) => {
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [agents, setAgents] = useState<AgentBurn>({});
  const [roi, setRoi] = useState<LocalROI | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = async () => {
    try {
      setLoading(true);
      setError(null);

      const [usageRes, agentsRes, roiRes] = await Promise.all([
        fetch(`${apiBaseUrl}/api/usage-summary`),
        fetch(`${apiBaseUrl}/api/agent-burn`),
        fetch(`${apiBaseUrl}/api/local-roi`),
      ]);

      if (!usageRes.ok || !agentsRes.ok || !roiRes.ok) {
        throw new Error('Failed to fetch cost data');
      }

      const usageData = await usageRes.json();
      const agentsData = await agentsRes.json();
      const roiData = await roiRes.json();

      setUsage(usageData);
      setAgents(agentsData);
      setRoi(roiData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 10000); // Poll every 10s
    return () => clearInterval(interval);
  }, [apiBaseUrl]);

  const panelStyle: React.CSSProperties = {
    backgroundColor: 'var(--forge)',
    color: 'var(--bone)',
    padding: 'var(--space-6)',
    fontFamily: 'var(--font-body)',
  };

  const cardStyle: React.CSSProperties = {
    backgroundColor: 'var(--color-bg-card)',
    border: '1px solid var(--color-border-default)',
    padding: 'var(--space-4)',
    marginBottom: 'var(--space-4)',
  };

  const headerStyle: React.CSSProperties = {
    color: 'var(--brass)',
    fontFamily: 'var(--font-ui)',
    fontWeight: 'bold',
    marginBottom: 'var(--space-3)',
    textTransform: 'uppercase',
    letterSpacing: '0.25em',
  };

  const rowStyle: React.CSSProperties = {
    display: 'flex',
    justifyContent: 'space-between',
    padding: 'var(--space-2) 0',
    borderBottom: '1px solid var(--color-border-default)',
    fontFamily: 'var(--font-ui)',
    letterSpacing: '0.05em',
  };

  const labelStyle: React.CSSProperties = {
    color: 'var(--ash)',
    textTransform: 'uppercase',
  };

  const valueStyle: React.CSSProperties = {
    color: 'var(--white)',
    fontWeight: 'bold',
  };

  if (loading && !usage) {
    return (
      <div style={panelStyle}>
        <p style={{ color: 'var(--ember)', fontFamily: 'var(--font-ui)', letterSpacing: '0.2em' }}>
          LOADING COST DATA...
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div style={panelStyle}>
        <p style={{ color: 'var(--ember)', fontFamily: 'var(--font-ui)', letterSpacing: '0.2em' }}>
          ERROR: {error}
        </p>
      </div>
    );
  }

  return (
    <div style={panelStyle}>
      {/* Usage & Cost (24h) Card */}
      <div style={cardStyle}>
        <div style={headerStyle}>AUDIT // USAGE &amp; COST (24H)</div>
        <div style={rowStyle}>
          <span style={labelStyle}>Tokens</span>
          <span style={valueStyle}>{usage?.dailyTokens.toLocaleString() || 0}</span>
        </div>
        <div style={rowStyle}>
          <span style={labelStyle}>Cost (USD)</span>
          <span style={valueStyle}>${usage?.dailyCost.toFixed(4) || '0.0000'}</span>
        </div>
        <div style={rowStyle}>
          <span style={labelStyle}>EMA Cost (USD)</span>
          <span style={valueStyle}>${usage?.emaCost.toFixed(4) || '0.0000'}</span>
        </div>
        {usage?.byStage && Object.keys(usage.byStage).length > 0 && (
          <div style={{ marginTop: 'var(--space-3)', paddingTop: 'var(--space-3)', borderTop: '1px solid var(--color-border-default)' }}>
            <div style={{ ...headerStyle, marginBottom: 'var(--space-2)' }}>BY STAGE</div>
            {Object.entries(usage.byStage).map(([stage, tokens]) => (
              <div key={stage} style={rowStyle}>
                <span style={labelStyle}>{stage}</span>
                <span style={valueStyle}>{tokens.toLocaleString()}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Per-Agent Burn Card */}
      <div style={cardStyle}>
        <div style={headerStyle}>AGENT // COMPUTE ALLOCATION (24H)</div>
        {Object.entries(agents).length > 0 ? (
          <div>
            {Object.entries(agents).map(([agent, data]) => (
              <div key={agent} style={{ marginBottom: 'var(--space-3)', paddingBottom: 'var(--space-3)', borderBottom: '1px solid var(--color-border-default)' }}>
                <div style={{ ...headerStyle, color: 'var(--ember)' }}>{agent}</div>
                <div style={rowStyle}>
                  <span style={labelStyle}>Tokens</span>
                  <span style={valueStyle}>{data.tokens.toLocaleString()}</span>
                </div>
                <div style={rowStyle}>
                  <span style={labelStyle}>Cost (USD)</span>
                  <span style={valueStyle}>${data.cost.toFixed(4)}</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p style={{ color: 'var(--ash)', fontFamily: 'var(--font-ui)' }}>NO ACTIVE AGENT RECORD</p>
        )}
      </div>

      {/* Local Model ROI Card */}
      <div style={cardStyle}>
        <div style={headerStyle}>METRIC // LOCAL INFERENCE ROI</div>
        <div style={rowStyle}>
          <span style={labelStyle}>Daily Savings (USD)</span>
          <span style={{ ...valueStyle, color: 'var(--brass)' }}>
            ${roi?.dailySavings.toFixed(4) || '0.0000'}
          </span>
        </div>
        <div style={rowStyle}>
          <span style={labelStyle}>GPU Cost / Day (USD)</span>
          <span style={valueStyle}>${roi?.gpuCostPerDay.toFixed(4) || '0.0000'}</span>
        </div>
        <div style={rowStyle}>
          <span style={labelStyle}>ROI Multiplier</span>
          <span style={{ ...valueStyle, color: roi && roi.roi > 1 ? 'var(--brass)' : 'var(--ash)' }}>
            {roi?.roi.toFixed(2)}x
          </span>
        </div>
      </div>

      {/* Last updated */}
      <div style={{ textAlign: 'center', color: 'var(--ash)', fontFamily: 'var(--font-ui)', letterSpacing: '0.2em', marginTop: 'var(--space-4)' }}>
        LAST AUDIT: {new Date().toLocaleTimeString()}
      </div>
    </div>
  );
};

export default CostComputePanel;

import type { AxleReport, ContainerSpec, UnitSystem } from '../types';
import { kgToDisplay, weightUnitLabel } from '../engine/units';

interface AxleDiagramProps {
  report: AxleReport;
  container: ContainerSpec;
  unit: UnitSystem;
}

export function AxleDiagram({ report, container, unit }: AxleDiagramProps) {
  const w = 260;
  const h = 112;
  const padX = 24;
  const boxX = padX;
  const boxW = w - padX * 2;
  const boxY = 18;
  const boxH = 52;

  const frontPx = boxX + (container.axleConfig.frontAxleX / Math.max(1, container.length)) * boxW;
  const rearPx = boxX + (container.axleConfig.rearAxleX / Math.max(1, container.length)) * boxW;
  const cogPx = boxX + Math.min(1, Math.max(0, report.cogXNorm)) * boxW;
  const cogPy = boxY + boxH - Math.min(1, Math.max(0, report.cogY / Math.max(1, container.height))) * boxH;

  const cogColor =
    report.status === 'overload' ? '#dc2626' : report.status === 'warning' ? '#d97706' : '#059669';

  const frontRatio = Math.min(100, Math.max(0, (report.frontKg / Math.max(1, report.maxFrontKg)) * 100));
  const rearRatio = Math.min(100, Math.max(0, (report.rearKg / Math.max(1, report.maxRearKg)) * 100));

  const wUnit = weightUnitLabel(unit);

  return (
    <div>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        width="100%"
        aria-label="Axle weight distribution diagram"
        style={{ display: 'block', background: '#f8fafc', borderRadius: 6, border: '1px solid #e2e8f0' }}
      >
        {/* Cab indicator for Indian trucks */}
        {container.category === 'india-truck' && (
          <path
            d={`M ${boxX - 18} ${boxY + 20} L ${boxX - 4} ${boxY + 20} L ${boxX - 4} ${boxY + boxH} L ${boxX - 18} ${boxY + boxH} Z`}
            fill="#cbd5e1"
            stroke="#94a3b8"
            strokeWidth="1"
          />
        )}

        {/* Rail tracks for wagons */}
        {container.category === 'india-rail' && (
          <line x1="6" y1={boxY + boxH + 17} x2={w - 6} y2={boxY + boxH + 17} stroke="#64748b" strokeWidth="2.5" />
        )}

        {/* Cargo box silhouette */}
        <rect
          x={boxX}
          y={boxY}
          width={boxW}
          height={boxH}
          rx="2"
          fill="#eef2f7"
          stroke="#94a3b8"
          strokeWidth="1.2"
        />

        {/* Floor centerline guides */}
        <line
          x1={cogPx}
          y1={boxY}
          x2={cogPx}
          y2={boxY + boxH + 8}
          stroke={cogColor}
          strokeWidth="1.2"
          strokeDasharray="3 2"
        />

        {/* CoG marker */}
        <circle cx={cogPx} cy={cogPy} r="5" fill={cogColor} stroke="#ffffff" strokeWidth="1.5" />
        <text
          x={cogPx}
          y={boxY - 5}
          textAnchor="middle"
          fontSize="9"
          fontWeight="700"
          fill={cogColor}
          fontFamily="JetBrains Mono, monospace"
        >
          CoG
        </text>

        {/* Front axle wheel / support */}
        <circle cx={frontPx} cy={boxY + boxH + 9} r="7" fill="#334155" />
        <circle cx={frontPx} cy={boxY + boxH + 9} r="2.6" fill="#cbd5e1" />
        <text
          x={frontPx}
          y={h - 6}
          textAnchor="middle"
          fontSize="8.5"
          fontWeight="700"
          fill={report.frontOverload ? '#dc2626' : '#334155'}
          fontFamily="JetBrains Mono, monospace"
        >
          {Math.round(report.frontPct)}%
        </text>

        {/* Rear axle wheel / support */}
        <circle cx={rearPx} cy={boxY + boxH + 9} r="7" fill="#334155" />
        <circle cx={rearPx} cy={boxY + boxH + 9} r="2.6" fill="#cbd5e1" />
        <text
          x={rearPx}
          y={h - 6}
          textAnchor="middle"
          fontSize="8.5"
          fontWeight="700"
          fill={report.rearOverload ? '#dc2626' : '#334155'}
          fontFamily="JetBrains Mono, monospace"
        >
          {Math.round(report.rearPct)}%
        </text>
      </svg>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8, fontSize: 11 }}>
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: 'var(--font-mono)' }}>
            <span style={{ color: 'var(--ink-secondary)' }}>{container.axleConfig.frontLabel}</span>
            <span style={{ fontWeight: 600, color: report.frontOverload ? 'var(--danger)' : 'var(--ink-primary)' }}>
              {kgToDisplay(report.frontKg, unit, 0)} / {kgToDisplay(report.maxFrontKg, unit, 0)} {wUnit}
            </span>
          </div>
          <div className="progress-track">
            <div
              className={`progress-fill ${report.frontOverload ? 'bad' : frontRatio > 90 ? 'warn' : 'good'}`}
              style={{ width: `${frontRatio}%` }}
            />
          </div>
        </div>

        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: 'var(--font-mono)' }}>
            <span style={{ color: 'var(--ink-secondary)' }}>{container.axleConfig.rearLabel}</span>
            <span style={{ fontWeight: 600, color: report.rearOverload ? 'var(--danger)' : 'var(--ink-primary)' }}>
              {kgToDisplay(report.rearKg, unit, 0)} / {kgToDisplay(report.maxRearKg, unit, 0)} {wUnit}
            </span>
          </div>
          <div className="progress-track">
            <div
              className={`progress-fill ${report.rearOverload ? 'bad' : rearRatio > 90 ? 'warn' : 'good'}`}
              style={{ width: `${rearRatio}%` }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 2, color: 'var(--ink-secondary)' }}>
          <span>Lateral balance (L / R)</span>
          <span
            style={{
              fontFamily: 'var(--font-mono)',
              fontWeight: 600,
              color: report.lateralWarning ? 'var(--warning)' : 'var(--success)',
            }}
          >
            {Math.round(report.leftPct)}% / {Math.round(report.rightPct)}%
          </span>
        </div>
      </div>
    </div>
  );
}

import type { OptimizationMode, PackOptions } from '../types';

interface RulesPanelProps {
  options: PackOptions;
  onChange: (next: PackOptions) => void;
}

const MODES: { id: OptimizationMode; title: string; desc: string }[] = [
  {
    id: 'max-volume',
    title: 'Maximum Volume Fit',
    desc: 'Tightly packs cargo from front wall toward door to minimize wasted air and trips.',
  },
  {
    id: 'balanced',
    title: 'Balanced Weight & CoG',
    desc: 'Pulls heavier cargo lower and centered between axles for highway & rail stability.',
  },
  {
    id: 'lifo-priority',
    title: 'Multi-Stop LIFO Order',
    desc: 'Strictly packs Stop 1 deep inside and Stop 3 near the door for fast unloading.',
  },
];

export function RulesPanel({ options, onChange }: RulesPanelProps) {
  return (
    <div className="rail-body">
      <div className="section-label">Optimization Strategy</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            className={`preset-card ${options.mode === m.id ? 'selected' : ''}`}
            onClick={() => onChange({ ...options, mode: m.id })}
          >
            <div className="preset-card-title">{m.title}</div>
            <div style={{ fontSize: 11, color: 'var(--ink-secondary)', marginTop: 2 }}>{m.desc}</div>
          </button>
        ))}
      </div>

      <div className="section-label" style={{ marginTop: 10 }}>
        Loading Constraints
      </div>

      <div className="rule-card">
        <div className="switch-row">
          <div>
            <div className="switch-title">Auto-Spill Multi-Container</div>
            <div className="switch-desc">Automatically open Load 2, Load 3… if cargo exceeds one unit.</div>
          </div>
          <button
            type="button"
            aria-label="Toggle auto spill"
            className={`switch-btn ${options.autoSpill ? 'on' : ''}`}
            onClick={() => onChange({ ...options, autoSpill: !options.autoSpill })}
          />
        </div>

        <div className="switch-row">
          <div>
            <div className="switch-title">Virtual Priority Wall</div>
            <div className="switch-desc">Insert a clean divider along length between stop groups.</div>
          </div>
          <button
            type="button"
            aria-label="Toggle virtual priority wall"
            className={`switch-btn ${options.strictPriorityWall ? 'on' : ''}`}
            onClick={() => onChange({ ...options, strictPriorityWall: !options.strictPriorityWall })}
          />
        </div>

        <div className="switch-row">
          <div>
            <div className="switch-title">Block Cross-Group Stacking</div>
            <div className="switch-desc">Never place Group 2 boxes on top of Group 1 boxes.</div>
          </div>
          <button
            type="button"
            aria-label="Toggle cross-group stacking"
            className={`switch-btn ${options.noCrossGroupStacking ? 'on' : ''}`}
            onClick={() =>
              onChange({ ...options, noCrossGroupStacking: !options.noCrossGroupStacking })
            }
          />
        </div>
      </div>

      <div className="rule-card" style={{ gap: 10 }}>
        <div className="field">
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <label>Handling Clearance Gap</label>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 600 }}>
              {options.clearanceCm} cm
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={4}
            step={0.5}
            value={options.clearanceCm}
            onChange={(e) => onChange({ ...options, clearanceCm: Number(e.target.value) })}
          />
        </div>

        <div className="field">
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <label>Min Bottom Support Ratio</label>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 600 }}>
              {Math.round(options.minSupportRatio * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={50}
            max={100}
            step={5}
            value={Math.round(options.minSupportRatio * 100)}
            onChange={(e) =>
              onChange({ ...options, minSupportRatio: Number(e.target.value) / 100 })
            }
          />
        </div>
      </div>
    </div>
  );
}

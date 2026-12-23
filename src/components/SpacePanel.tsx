import type { ContainerCategory, ContainerSpec, CurrencyCode, UnitSystem } from '../types';
import { CONTAINER_PRESETS } from '../data/presets';
import {
  cmToUnitNum,
  dimUnitLabel,
  formatDims,
  kgToUnitNum,
  unitNumToCm,
  unitNumToKg,
  weightUnitLabel,
} from '../engine/units';

interface SpacePanelProps {
  container: ContainerSpec;
  unit: UnitSystem;
  currency: CurrencyCode;
  freightCost: number;
  onSelectPreset: (spec: ContainerSpec) => void;
  onChangeCustom: (spec: ContainerSpec) => void;
  onChangeFreightCost: (cost: number) => void;
}

const GROUP_LABELS: { cat: ContainerCategory; label: string }[] = [
  { cat: 'iso', label: 'ISO Ocean Containers' },
  { cat: 'india-truck', label: 'Indian Commercial Trucks' },
  { cat: 'india-rail', label: 'Indian Railways Freight Wagons' },
  { cat: 'pallet', label: 'Standard Pallets' },
];

export function SpacePanel({
  container,
  unit,
  currency,
  freightCost,
  onSelectPreset,
  onChangeCustom,
  onChangeFreightCost,
}: SpacePanelProps) {
  const dUnit = dimUnitLabel(unit);
  const wUnit = weightUnitLabel(unit);

  const patchSpec = (patch: Partial<ContainerSpec>) => {
    onChangeCustom({
      ...container,
      ...patch,
      id: 'custom',
      category: container.category === 'custom' ? 'custom' : container.category,
    });
  };

  return (
    <div className="rail-body">
      <div className="rule-card">
        <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
          Active Space — Edit Dimensions
        </div>
        <div className="field-grid-3">
          <div className="field">
            <label>Length ({dUnit})</label>
            <input
              type="number"
              min={30}
              value={cmToUnitNum(container.length, unit)}
              onChange={(e) => {
                const len = Math.max(30, unitNumToCm(Number(e.target.value) || 30, unit));
                patchSpec({
                  length: len,
                  axleConfig: {
                    ...container.axleConfig,
                    frontAxleX: Math.round(len * 0.15),
                    rearAxleX: Math.round(len * 0.82),
                  },
                });
              }}
            />
          </div>
          <div className="field">
            <label>Width ({dUnit})</label>
            <input
              type="number"
              min={30}
              value={cmToUnitNum(container.width, unit)}
              onChange={(e) =>
                patchSpec({ width: Math.max(30, unitNumToCm(Number(e.target.value) || 30, unit)) })
              }
            />
          </div>
          <div className="field">
            <label>Height ({dUnit})</label>
            <input
              type="number"
              min={30}
              value={cmToUnitNum(container.height, unit)}
              onChange={(e) =>
                patchSpec({ height: Math.max(30, unitNumToCm(Number(e.target.value) || 30, unit)) })
              }
            />
          </div>
        </div>
        <div className="field-grid" style={{ marginTop: 6 }}>
          <div className="field">
            <label>Max Payload ({wUnit})</label>
            <input
              type="number"
              min={10}
              value={kgToUnitNum(container.maxPayloadKg, unit)}
              onChange={(e) =>
                patchSpec({
                  maxPayloadKg: Math.max(10, unitNumToKg(Number(e.target.value) || 10, unit)),
                })
              }
            />
          </div>
          <div className="field">
            <label>Cost / Load ({currency === 'INR' ? '₹' : '$'})</label>
            <input
              type="number"
              min={0}
              value={Math.round(freightCost)}
              onChange={(e) => onChangeFreightCost(Math.max(0, Number(e.target.value) || 0))}
            />
          </div>
        </div>
        {container.notes && (
          <div style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginTop: 6, lineHeight: 1.35 }}>
            {container.notes}
          </div>
        )}
      </div>

      {GROUP_LABELS.map((group) => (
        <div key={group.cat}>
          <div className="section-label">{group.label}</div>
          <div className="preset-list">
            {CONTAINER_PRESETS.filter((p) => p.category === group.cat).map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`preset-card ${container.id === preset.id ? 'selected' : ''}`}
                onClick={() => onSelectPreset(preset)}
              >
                <div className="preset-card-title">
                  <span>{preset.name}</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5, color: 'var(--ink-muted)' }}>
                    {((preset.length * preset.width * preset.height) / 1_000_000).toFixed(1)} m³
                  </span>
                </div>
                <div className="preset-card-dims">
                  {formatDims(preset.length, preset.width, preset.height, unit)} · max{' '}
                  {kgToUnitNum(preset.maxPayloadKg, unit).toLocaleString()} {wUnit}
                </div>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

import { useState } from 'react';
import { Copy, Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import type { CargoItem, UnitSystem } from '../types';
import { PALETTE_COLORS } from '../data/presets';
import {
  cmToUnitNum,
  dimUnitLabel,
  formatDims,
  kgToUnitNum,
  unitNumToCm,
  unitNumToKg,
  volToDisplay,
  weightUnitLabel,
} from '../engine/units';

interface CargoPanelProps {
  items: CargoItem[];
  unit: UnitSystem;
  onChange: (items: CargoItem[]) => void;
  onAddNew: () => void;
}

export function CargoPanel({ items, unit, onChange, onAddNew }: CargoPanelProps) {
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(items[0]?.id ?? null);

  const dUnit = dimUnitLabel(unit);
  const wUnit = weightUnitLabel(unit);

  const filtered = items.filter(
    (it) =>
      it.name.toLowerCase().includes(search.toLowerCase()) ||
      it.sku.toLowerCase().includes(search.toLowerCase()),
  );

  const totalQty = items.reduce((s, i) => s + Math.max(0, Math.round(i.quantity)), 0);
  const totalVolM3 =
    items.reduce((s, i) => s + i.length * i.width * i.height * i.quantity, 0) / 1_000_000;
  const totalWtKg = items.reduce((s, i) => s + i.weightKg * i.quantity, 0);

  const updateItem = (id: string, patch: Partial<CargoItem>) => {
    onChange(items.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const duplicateItem = (item: CargoItem) => {
    const copy: CargoItem = {
      ...item,
      id: `sku-${Date.now()}-${Math.floor(Math.random() * 999)}`,
      sku: `${item.sku}-COPY`,
      name: `${item.name} (Copy)`,
      color: PALETTE_COLORS[items.length % PALETTE_COLORS.length],
    };
    onChange([...items, copy]);
    setExpandedId(copy.id);
  };

  const deleteItem = (id: string) => {
    onChange(items.filter((it) => it.id !== id));
    if (expandedId === id) setExpandedId(null);
  };

  return (
    <>
      <div className="rail-body">
        <div className="panel-toolbar">
          <input
            id="cargo-search"
            className="search-input"
            placeholder="Search SKU or name…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button id="add-cargo-btn" className="btn btn-primary btn-sm" onClick={() => { onAddNew(); }}>
            <Plus size={13} /> Add SKU
          </button>
        </div>

        {filtered.length === 0 && (
          <div style={{ textAlign: 'center', padding: '28px 12px', color: 'var(--ink-muted)', fontSize: 12.5 }}>
            No cargo items match. Click <strong>Add SKU</strong> or <strong>Import CSV</strong> above.
          </div>
        )}

        {filtered.map((item) => {
          const isOpen = expandedId === item.id;
          const isHidden = item.visible === false;
          return (
            <div key={item.id} className={`cargo-card ${isOpen ? 'expanded' : ''}`}>
              <div
                className="cargo-card-head"
                onClick={() => setExpandedId(isOpen ? null : item.id)}
              >
                <span className="color-dot" style={{ background: item.color, opacity: isHidden ? 0.35 : 1 }} />
                <div className="cargo-title-block">
                  <div className="cargo-name" style={{ opacity: isHidden ? 0.55 : 1 }}>
                    {item.name}
                  </div>
                  <div className="cargo-meta">
                    {item.sku} · {formatDims(item.length, item.width, item.height, unit)} ·{' '}
                    {kgToUnitNum(item.weightKg, unit)} {wUnit}
                  </div>
                </div>
                <span className="cargo-qty-pill">×{item.quantity}</span>
                <button
                  className="btn btn-icon"
                  style={{ width: 24, height: 24, border: 'none', background: 'transparent' }}
                  title={isHidden ? 'Show in 3D' : 'Hide in 3D'}
                  onClick={(e) => {
                    e.stopPropagation();
                    updateItem(item.id, { visible: isHidden });
                  }}
                >
                  {isHidden ? <EyeOff size={13} color="#94a3b8" /> : <Eye size={13} color="#64748b" />}
                </button>
              </div>

              <div className="cargo-flags-mini">
                <span className={`mini-tag prio-${Math.min(3, item.priority)}`}>
                  Group {item.priority}
                </span>
                {item.keepUpright && <span className="mini-tag">Upright</span>}
                {item.noRotation && <span className="mini-tag">Fixed</span>}
                {item.nonStackable && <span className="mini-tag warn">No-Stack</span>}
                {item.fragile && <span className="mini-tag warn">Fragile</span>}
                {item.maxStackWeightKg !== undefined && (
                  <span className="mini-tag">Max {kgToUnitNum(item.maxStackWeightKg, unit)}{wUnit}↑</span>
                )}
              </div>

              {isOpen && (
                <div className="cargo-editor">
                  <div className="field-grid">
                    <div className="field">
                      <label>Item Name</label>
                      <input
                        value={item.name}
                        onChange={(e) => updateItem(item.id, { name: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label>SKU / Code</label>
                      <input
                        value={item.sku}
                        onChange={(e) => updateItem(item.id, { sku: e.target.value.toUpperCase() })}
                      />
                    </div>
                  </div>

                  <div className="field-grid-3">
                    <div className="field">
                      <label>Length ({dUnit})</label>
                      <input
                        type="number"
                        min={1}
                        step={0.5}
                        value={cmToUnitNum(item.length, unit)}
                        onChange={(e) =>
                          updateItem(item.id, { length: Math.max(1, unitNumToCm(Number(e.target.value) || 1, unit)) })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>Width ({dUnit})</label>
                      <input
                        type="number"
                        min={1}
                        step={0.5}
                        value={cmToUnitNum(item.width, unit)}
                        onChange={(e) =>
                          updateItem(item.id, { width: Math.max(1, unitNumToCm(Number(e.target.value) || 1, unit)) })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>Height ({dUnit})</label>
                      <input
                        type="number"
                        min={1}
                        step={0.5}
                        value={cmToUnitNum(item.height, unit)}
                        onChange={(e) =>
                          updateItem(item.id, { height: Math.max(1, unitNumToCm(Number(e.target.value) || 1, unit)) })
                        }
                      />
                    </div>
                  </div>

                  <div className="field-grid-3">
                    <div className="field">
                      <label>Weight ({wUnit})</label>
                      <input
                        type="number"
                        min={0.1}
                        step={0.5}
                        value={kgToUnitNum(item.weightKg, unit)}
                        onChange={(e) =>
                          updateItem(item.id, { weightKg: Math.max(0.1, unitNumToKg(Number(e.target.value) || 0.1, unit)) })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>Quantity</label>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        value={item.quantity}
                        onChange={(e) =>
                          updateItem(item.id, { quantity: Math.max(1, Math.min(500, Math.round(Number(e.target.value) || 1))) })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>Priority Grp</label>
                      <select
                        value={item.priority}
                        onChange={(e) => updateItem(item.id, { priority: Number(e.target.value) })}
                      >
                        <option value={1}>1 — Back</option>
                        <option value={2}>2 — Mid</option>
                        <option value={3}>3 — Door</option>
                        <option value={4}>4 — Last</option>
                      </select>
                    </div>
                  </div>

                  <div className="field-grid">
                    <div className="field">
                      <label>Max Load Above ({wUnit})</label>
                      <input
                        type="number"
                        min={0}
                        placeholder="Unlimited"
                        value={item.maxStackWeightKg !== undefined ? kgToUnitNum(item.maxStackWeightKg, unit) : ''}
                        onChange={(e) => {
                          const v = e.target.value.trim();
                          updateItem(item.id, {
                            maxStackWeightKg: v === '' ? undefined : Math.max(0, unitNumToKg(Number(v), unit)),
                          });
                        }}
                      />
                    </div>
                    <div className="field">
                      <label>Color</label>
                      <div className="color-swatches">
                        {PALETTE_COLORS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            className={`swatch-btn ${item.color === hex ? 'selected' : ''}`}
                            style={{ background: hex }}
                            onClick={() => updateItem(item.id, { color: hex })}
                            aria-label={`Color ${hex}`}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="toggle-chips">
                    <button
                      type="button"
                      className={`chip-toggle ${item.keepUpright ? 'on' : ''}`}
                      onClick={() => updateItem(item.id, { keepUpright: !item.keepUpright })}
                    >
                      Keep Upright
                    </button>
                    <button
                      type="button"
                      className={`chip-toggle ${item.noRotation ? 'on' : ''}`}
                      onClick={() => updateItem(item.id, { noRotation: !item.noRotation })}
                    >
                      No Rotation
                    </button>
                    <button
                      type="button"
                      className={`chip-toggle ${item.nonStackable ? 'on' : ''}`}
                      onClick={() => updateItem(item.id, { nonStackable: !item.nonStackable })}
                    >
                      Non-Stackable
                    </button>
                    <button
                      type="button"
                      className={`chip-toggle ${item.fragile ? 'on' : ''}`}
                      onClick={() => updateItem(item.id, { fragile: !item.fragile })}
                    >
                      Fragile
                    </button>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 2 }}>
                    <button className="btn btn-sm" onClick={() => duplicateItem(item)}>
                      <Copy size={12} /> Duplicate
                    </button>
                    <button className="btn btn-sm btn-danger-ghost" onClick={() => deleteItem(item.id)}>
                      <Trash2 size={12} /> Remove
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="rail-footer">
        <span>
          <strong>{totalQty}</strong> pcs · {volToDisplay(totalVolM3, unit)}
        </span>
        <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
          {kgToUnitNum(totalWtKg, unit).toLocaleString()} {wUnit}
        </span>
      </div>
    </>
  );
}

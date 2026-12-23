import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Pause,
  Play,
  Printer,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import type {
  CargoItem,
  ContainerLoad,
  ContainerSpec,
  CurrencyCode,
  PackOptions,
  PackResult,
  PlacedBox,
  UnitSystem,
} from './types';
import { CONTAINER_PRESETS, DEMO_SCENARIOS, PALETTE_COLORS, getContainerById } from './data/presets';
import { buildContainerLoad, optimizeLoad } from './engine/packer';
import { exportCargoManifestCsv, exportLoadPlanCsv, triggerFileDownload } from './engine/csv';
import {
  cmToDisplay,
  dimUnitLabel,
  formatMoney,
  kgToDisplay,
  weightUnitLabel,
} from './engine/units';
import { CargoPanel } from './components/CargoPanel';
import { SpacePanel } from './components/SpacePanel';
import { RulesPanel } from './components/RulesPanel';
import { Viewport3D, type CameraPreset, type Viewport3DHandle } from './components/Viewport3D';
import { AxleDiagram } from './components/AxleDiagram';
import { CsvModal } from './components/CsvModal';
import { PricingModal } from './components/PricingModal';
import { ReportModal, type CapturedViews } from './components/ReportModal';

type LeftTab = 'cargo' | 'space' | 'rules';

const STORAGE_KEY = 'packopt3d-state-v1';

const DEFAULT_SCENARIO = DEMO_SCENARIOS[0];

const DEFAULT_OPTIONS: PackOptions = {
  mode: 'max-volume',
  autoSpill: true,
  strictPriorityWall: false,
  noCrossGroupStacking: false,
  clearanceCm: 0,
  freightCostPerLoad: DEFAULT_SCENARIO.freightCostInr,
  minSupportRatio: 0.65,
};

function loadSavedState(): {
  items: CargoItem[];
  container: ContainerSpec;
  options: PackOptions;
  unit: UnitSystem;
  currency: CurrencyCode;
} | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.items) || !parsed.container?.length) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function App() {
  const initialSaved = useMemo(() => loadSavedState(), []);

  const [leftTab, setLeftTab] = useState<LeftTab>('cargo');
  const [unit, setUnit] = useState<UnitSystem>(initialSaved?.unit ?? 'metric');
  const [currency, setCurrency] = useState<CurrencyCode>(initialSaved?.currency ?? 'INR');
  const [container, setContainer] = useState<ContainerSpec>(
    initialSaved?.container ?? getContainerById(DEFAULT_SCENARIO.containerId),
  );
  const [items, setItems] = useState<CargoItem[]>(
    initialSaved?.items ?? DEFAULT_SCENARIO.items,
  );
  const [options, setOptions] = useState<PackOptions>(
    initialSaved?.options ?? DEFAULT_OPTIONS,
  );

  // Optimization result
  const [result, setResult] = useState<PackResult>(() =>
    optimizeLoad(
      initialSaved?.items ?? DEFAULT_SCENARIO.items,
      initialSaved?.container ?? getContainerById(DEFAULT_SCENARIO.containerId),
      initialSaved?.options ?? DEFAULT_OPTIONS,
    ),
  );
  const [activeLoadIdx, setActiveLoadIdx] = useState(0);
  const [isDirty, setIsDirty] = useState(false);

  // 3D viewport state
  const viewportRef = useRef<Viewport3DHandle | null>(null);
  const [showWalls, setShowWalls] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [showCog, setShowCog] = useState(true);
  const [showAxles, setShowAxles] = useState(true);
  const [wireframe, setWireframe] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Loading playback
  const activeLoad: ContainerLoad = result.loads[Math.min(activeLoadIdx, Math.max(0, result.loads.length - 1))];
  const maxStep = activeLoad?.placed.length ?? 0;
  const [visibleStep, setVisibleStep] = useState<number>(maxStep);
  const [playing, setPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState<1 | 2 | 4>(2);

  // Modals
  const [csvOpen, setCsvOpen] = useState(false);
  const [pricingOpen, setPricingOpen] = useState(false);
  const [reportViews, setReportViews] = useState<CapturedViews | null>(null);
  const [reportOpen, setReportOpen] = useState(false);

  const flashToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  // Persist workspace to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ items, container, options, unit, currency }),
      );
    } catch {
      // ignore quota errors
    }
  }, [items, container, options, unit, currency]);

  const runOptimize = useCallback(
    (nextItems = items, nextContainer = container, nextOptions = options, silent = false) => {
      const res = optimizeLoad(nextItems, nextContainer, nextOptions);
      setResult(res);
      setActiveLoadIdx(0);
      setSelectedId(null);
      setPlaying(false);
      setVisibleStep(res.loads[0]?.placed.length ?? 0);
      setIsDirty(false);
      if (!silent) {
        flashToast(
          `Optimized ${res.totalPacked}/${res.totalItems} items in ${res.computeTimeMs.toFixed(0)} ms (${res.loads[0]?.volumeUtilPct.toFixed(1)}% vol)`,
        );
      }
    },
    [items, container, options, flashToast],
  );

  // Ctrl/Cmd + Enter optimizes immediately
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        runOptimize();
      } else if (e.key === 'Escape') {
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runOptimize]);

  // Keep visibleStep synced when switching container tab
  useEffect(() => {
    setPlaying(false);
    setSelectedId(null);
    setVisibleStep(activeLoad?.placed.length ?? 0);
  }, [activeLoadIdx, activeLoad?.placed.length]);

  // Playback timer
  useEffect(() => {
    if (!playing) return;
    if (visibleStep >= maxStep) {
      setPlaying(false);
      return;
    }
    const interval = Math.max(40, 320 / playSpeed);
    const id = setTimeout(() => {
      setVisibleStep((s) => Math.min(maxStep, s + 1));
    }, interval);
    return () => clearTimeout(id);
  }, [playing, visibleStep, maxStep, playSpeed]);

  const hiddenItemIds = useMemo(
    () => new Set(items.filter((i) => i.visible === false).map((i) => i.id)),
    [items],
  );

  const issueIds = useMemo(
    () => new Set(activeLoad.issues.map((i) => i.instanceId)),
    [activeLoad.issues],
  );

  const selectedBox = useMemo(
    () => activeLoad.placed.find((b) => b.instanceId === selectedId) ?? null,
    [activeLoad.placed, selectedId],
  );

  // Manual Load Editor actions
  const updatePlacedBox = (instanceId: string, updater: (b: PlacedBox) => PlacedBox) => {
    const nextLoads = result.loads.map((ld, idx) => {
      if (idx !== activeLoad.index) return ld;
      const nextPlaced = ld.placed.map((b) => (b.instanceId === instanceId ? updater(b) : b));
      return buildContainerLoad(ld.index, ld.container, nextPlaced, ld.partitionWalls, options.clearanceCm);
    });
    setResult({ ...result, loads: nextLoads });
  };

  const removePlacedBox = (instanceId: string) => {
    const nextLoads = result.loads.map((ld, idx) => {
      if (idx !== activeLoad.index) return ld;
      const nextPlaced = ld.placed.filter((b) => b.instanceId !== instanceId);
      return buildContainerLoad(ld.index, ld.container, nextPlaced, ld.partitionWalls, options.clearanceCm);
    });
    setResult({ ...result, loads: nextLoads });
    setSelectedId(null);
    flashToast('Removed item from current load (click Optimize to repack).');
  };

  const addNewCargoSku = () => {
    const idx = items.length + 1;
    const item: CargoItem = {
      id: `sku-${Date.now()}`,
      sku: `NEW-${String(idx).padStart(2, '0')}`,
      name: `New Cargo Box ${idx}`,
      length: 60,
      width: 45,
      height: 45,
      weightKg: 25,
      quantity: 4,
      color: PALETTE_COLORS[(idx - 1) % PALETTE_COLORS.length],
      priority: 1,
      keepUpright: true,
      noRotation: false,
      nonStackable: false,
      fragile: false,
      visible: true,
    };
    const next = [...items, item];
    setItems(next);
    setIsDirty(true);
    setLeftTab('cargo');
  };

  const handleLoadDemo = (scenarioId: string) => {
    const demo = DEMO_SCENARIOS.find((d) => d.id === scenarioId);
    if (!demo) return;
    const spec = getContainerById(demo.containerId);
    const rate =
      currency === 'INR' ? demo.freightCostInr : Math.round(demo.freightCostInr / 86);
    const nextOpts = { ...options, freightCostPerLoad: rate };
    setContainer(spec);
    setItems(demo.items);
    setOptions(nextOpts);
    runOptimize(demo.items, spec, nextOpts, true);
    flashToast(`Loaded demo: ${demo.name}`);
  };

  const handleCurrencyToggle = (nextCur: CurrencyCode) => {
    if (nextCur === currency) return;
    const factor = nextCur === 'USD' ? 1 / 86 : 86;
    const nextOpts = {
      ...options,
      freightCostPerLoad: Math.max(10, Math.round(options.freightCostPerLoad * factor)),
    };
    setCurrency(nextCur);
    setOptions(nextOpts);
    setResult(optimizeLoad(items, container, nextOpts));
  };

  const handleOpenReport = () => {
    const views = viewportRef.current?.captureFourViews() ?? null;
    setReportViews(views);
    setReportOpen(true);
  };

  const handleScreenshot = () => {
    const url = viewportRef.current?.captureScreenshot();
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `packopt-${container.shortName.toLowerCase().replace(/\s+/g, '-')}-load${activeLoad.index + 1}.png`;
    a.click();
    flashToast('Saved 3D snapshot PNG');
  };

  // Per-SKU stats in active container
  const skuBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of activeLoad.placed) {
      counts.set(b.itemId, (counts.get(b.itemId) ?? 0) + 1);
    }
    return items.map((it) => ({
      item: it,
      packedInActive: counts.get(it.id) ?? 0,
    }));
  }, [items, activeLoad.placed]);

  const dUnit = dimUnitLabel(unit);
  const wUnit = weightUnitLabel(unit);
  const selectedIssues = selectedBox
    ? activeLoad.issues.filter((i) => i.instanceId === selectedBox.instanceId)
    : [];

  return (
    <div className="app-shell">
      {/* TOP BAR */}
      <header className="top-bar no-print">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <Box size={18} strokeWidth={2.3} />
          </div>
          <div>
            <h1 className="brand-name" style={{ margin: 0 }}>
              PackOpt 3D
            </h1>
            <div className="brand-sub">Container · Truck · Indian Rail Load Planner</div>
          </div>
        </div>

        <div className="topbar-center">
          <div className="preset-pill" title="Load a sample scenario">
            <Sparkles size={13} color="#0f52ba" />
            <select
              id="demo-scenario-select"
              aria-label="Load demo scenario"
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) handleLoadDemo(e.target.value);
                e.target.value = '';
              }}
            >
              <option value="" disabled>
                Load Demo Scenario…
              </option>
              {DEMO_SCENARIOS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="preset-pill" title="Switch cargo space">
            <Truck size={13} color="#475569" />
            <select
              id="container-preset-select"
              aria-label="Select cargo space"
              value={container.id}
              onChange={(e) => {
                const spec = getContainerById(e.target.value);
                const rate =
                  currency === 'INR' ? spec.defaultFreightInr : Math.round(spec.defaultFreightInr / 86);
                const nextOpts = { ...options, freightCostPerLoad: rate };
                setContainer(spec);
                setOptions(nextOpts);
                runOptimize(items, spec, nextOpts, true);
              }}
            >
              {CONTAINER_PRESETS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.shortName} ({c.length}×{c.width}×{c.height} cm)
                </option>
              ))}
              {container.id === 'custom' && <option value="custom">Custom Space</option>}
            </select>
          </div>

          <div className="segmented" role="group" aria-label="Units">
            <button
              id="unit-metric-btn"
              className={unit === 'metric' ? 'active' : ''}
              onClick={() => setUnit('metric')}
            >
              cm/kg
            </button>
            <button
              id="unit-imperial-btn"
              className={unit === 'imperial' ? 'active' : ''}
              onClick={() => setUnit('imperial')}
            >
              in/lb
            </button>
          </div>

          <div className="segmented" role="group" aria-label="Currency">
            <button
              className={currency === 'INR' ? 'active' : ''}
              onClick={() => handleCurrencyToggle('INR')}
            >
              ₹
            </button>
            <button
              className={currency === 'USD' ? 'active' : ''}
              onClick={() => handleCurrencyToggle('USD')}
            >
              $
            </button>
          </div>
        </div>

        <div className="topbar-actions">
          <button id="open-csv-btn" className="btn btn-sm" onClick={() => setCsvOpen(true)}>
            <FileSpreadsheet size={13} /> Import CSV
          </button>
          <button
            id="export-csv-btn"
            className="btn btn-sm"
            onClick={() => {
              triggerFileDownload('packopt-load-plan.csv', exportLoadPlanCsv(result.loads));
              flashToast('Exported load-plan CSV');
            }}
          >
            <Download size={13} /> Export
          </button>
          <button id="open-report-btn" className="btn btn-sm" onClick={handleOpenReport}>
            <Printer size={13} /> PDF Report
          </button>
          <button id="open-pricing-btn" className="btn btn-sm" onClick={() => setPricingOpen(true)}>
            Pricing
          </button>
          <button
            id="optimize-btn"
            className="btn btn-primary"
            onClick={() => runOptimize()}
            title="Optimize load (Ctrl/Cmd + Enter)"
          >
            <Box size={14} /> {isDirty ? 'Re-Optimize*' : 'Optimize Load'}
          </button>
        </div>
      </header>

      {/* MAIN WORKBENCH */}
      <main className="workbench">
        {/* LEFT RAIL */}
        <aside className="rail-left no-print">
          <div className="rail-tabs">
            <button
              id="tab-cargo"
              className={`rail-tab ${leftTab === 'cargo' ? 'active' : ''}`}
              onClick={() => setLeftTab('cargo')}
            >
              <Box size={13} /> Cargo ({items.length})
            </button>
            <button
              id="tab-space"
              className={`rail-tab ${leftTab === 'space' ? 'active' : ''}`}
              onClick={() => setLeftTab('space')}
            >
              <Truck size={13} /> Space
            </button>
            <button
              id="tab-rules"
              className={`rail-tab ${leftTab === 'rules' ? 'active' : ''}`}
              onClick={() => setLeftTab('rules')}
            >
              <SlidersHorizontal size={13} /> Rules
            </button>
          </div>

          {leftTab === 'cargo' && (
            <CargoPanel
              items={items}
              unit={unit}
              onChange={(next) => {
                setItems(next);
                setIsDirty(true);
              }}
              onAddNew={addNewCargoSku}
            />
          )}
          {leftTab === 'space' && (
            <SpacePanel
              container={container}
              unit={unit}
              currency={currency}
              freightCost={options.freightCostPerLoad}
              onSelectPreset={(spec) => {
                const rate =
                  currency === 'INR' ? spec.defaultFreightInr : Math.round(spec.defaultFreightInr / 86);
                const nextOpts = { ...options, freightCostPerLoad: rate };
                setContainer(spec);
                setOptions(nextOpts);
                runOptimize(items, spec, nextOpts, true);
              }}
              onChangeCustom={(spec) => {
                setContainer(spec);
                setIsDirty(true);
              }}
              onChangeFreightCost={(cost) => {
                const nextOpts = { ...options, freightCostPerLoad: cost };
                setOptions(nextOpts);
                setIsDirty(true);
              }}
            />
          )}
          {leftTab === 'rules' && (
            <RulesPanel
              options={options}
              onChange={(next) => {
                setOptions(next);
                runOptimize(items, container, next, true);
              }}
            />
          )}
        </aside>

        {/* CENTER 3D STAGE */}
        <section className="stage-center no-print">
          <div style={{ position: 'relative', flex: 1, display: 'flex', minHeight: 0 }}>
            <Viewport3D
              ref={viewportRef}
              load={activeLoad}
              visibleStep={visibleStep}
              selectedId={selectedId}
              hiddenItemIds={hiddenItemIds}
              showWalls={showWalls}
              showLabels={showLabels}
              showCog={showCog}
              showAxles={showAxles}
              wireframe={wireframe}
              issueIds={issueIds}
              unit={unit}
              onSelectBox={setSelectedId}
            />

            {/* Floating Top Controls */}
            <div className="viewport-top-overlay">
              <div className="overlay-bar" role="group" aria-label="Camera views">
                {(['iso', 'front', 'side', 'top', 'door'] as CameraPreset[]).map((p) => (
                  <button
                    key={p}
                    className="overlay-btn"
                    onClick={() => viewportRef.current?.setCameraPreset(p)}
                  >
                    {p.toUpperCase()}
                  </button>
                ))}
              </div>

              <div className="overlay-bar" role="group" aria-label="Viewport overlays">
                <button
                  className={`overlay-btn ${showWalls ? 'active' : ''}`}
                  onClick={() => setShowWalls((v) => !v)}
                >
                  Walls
                </button>
                <button
                  className={`overlay-btn ${showLabels ? 'active' : ''}`}
                  onClick={() => setShowLabels((v) => !v)}
                >
                  Labels
                </button>
                <button
                  className={`overlay-btn ${showCog ? 'active' : ''}`}
                  onClick={() => setShowCog((v) => !v)}
                >
                  CoG
                </button>
                <button
                  className={`overlay-btn ${showAxles ? 'active' : ''}`}
                  onClick={() => setShowAxles((v) => !v)}
                >
                  Axles
                </button>
                <button
                  className={`overlay-btn ${wireframe ? 'active' : ''}`}
                  onClick={() => setWireframe((v) => !v)}
                >
                  Wire
                </button>
                <span className="overlay-divider" />
                <button className="overlay-btn" onClick={handleScreenshot} title="Save PNG screenshot">
                  <Camera size={13} />
                </button>
              </div>
            </div>

            {/* Multi-container Switcher */}
            {result.loads.length > 1 && (
              <div className="container-switcher">
                {result.loads.map((ld, idx) => (
                  <button
                    key={idx}
                    className={`container-chip ${activeLoadIdx === idx ? 'active' : ''}`}
                    onClick={() => setActiveLoadIdx(idx)}
                  >
                    Load #{idx + 1} ({ld.volumeUtilPct.toFixed(0)}%)
                  </button>
                ))}
              </div>
            )}

            {/* Toast Notification */}
            {toast && (
              <div
                style={{
                  position: 'absolute',
                  top: result.loads.length > 1 ? 96 : 56,
                  right: 12,
                  background: 'rgba(15, 23, 42, 0.92)',
                  color: '#fff',
                  padding: '7px 12px',
                  borderRadius: 6,
                  fontSize: 12,
                  fontWeight: 500,
                  boxShadow: 'var(--shadow-md)',
                  zIndex: 20,
                }}
              >
                {toast}
              </div>
            )}

            {/* Manual Load Editor Floating Card */}
            {selectedBox && (
              <div className="manual-editor">
                <div className="manual-head">
                  <div className="manual-title">
                    <span className="color-dot" style={{ background: selectedBox.color }} />
                    <span>
                      {selectedBox.sku} · #{selectedBox.loadOrder}
                    </span>
                  </div>
                  <button
                    className="btn btn-icon"
                    style={{ width: 22, height: 22, border: 'none' }}
                    onClick={() => setSelectedId(null)}
                    aria-label="Deselect box"
                  >
                    <X size={13} />
                  </button>
                </div>

                {(['x', 'y', 'z'] as const).map((axis) => {
                  const label =
                    axis === 'x' ? 'X (Length)' : axis === 'y' ? 'Y (Height)' : 'Z (Width)';
                  return (
                    <div key={axis} className="nudge-row">
                      <span style={{ color: 'var(--ink-secondary)', fontWeight: 500 }}>{label}</span>
                      <div className="nudge-btns">
                        <button
                          className="btn btn-sm"
                          onClick={() =>
                            updatePlacedBox(selectedBox.instanceId, (b) => ({
                              ...b,
                              [axis]: Math.max(0, b[axis] - 10),
                            }))
                          }
                        >
                          -10
                        </button>
                        <button
                          className="btn btn-sm"
                          onClick={() =>
                            updatePlacedBox(selectedBox.instanceId, (b) => ({
                              ...b,
                              [axis]: Math.max(0, b[axis] - 1),
                            }))
                          }
                        >
                          -1
                        </button>
                        <span className="nudge-val">
                          {cmToDisplay(selectedBox[axis], unit, 0)} {dUnit}
                        </span>
                        <button
                          className="btn btn-sm"
                          onClick={() =>
                            updatePlacedBox(selectedBox.instanceId, (b) => ({
                              ...b,
                              [axis]: b[axis] + 1,
                            }))
                          }
                        >
                          +1
                        </button>
                        <button
                          className="btn btn-sm"
                          onClick={() =>
                            updatePlacedBox(selectedBox.instanceId, (b) => ({
                              ...b,
                              [axis]: b[axis] + 10,
                            }))
                          }
                        >
                          +10
                        </button>
                      </div>
                    </div>
                  );
                })}

                <div style={{ display: 'flex', gap: 5, marginTop: 8 }}>
                  <button
                    className="btn btn-sm"
                    style={{ flex: 1 }}
                    disabled={selectedBox.noRotation}
                    onClick={() =>
                      updatePlacedBox(selectedBox.instanceId, (b) => ({
                        ...b,
                        dx: b.dz,
                        dz: b.dx,
                        rotationLabel: 'Rotated 90°',
                      }))
                    }
                  >
                    <RotateCw size={12} /> Rotate 90°
                  </button>
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      updatePlacedBox(selectedBox.instanceId, (b) => ({ ...b, y: 0 }))
                    }
                  >
                    Floor
                  </button>
                  <button
                    className="btn btn-sm btn-danger-ghost"
                    onClick={() => removePlacedBox(selectedBox.instanceId)}
                    title="Remove from load"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>

                <div className={`manual-status ${selectedIssues.length > 0 ? 'err' : 'ok'}`}>
                  {selectedIssues.length > 0
                    ? selectedIssues.map((i) => i.message).join(' ')
                    : '✓ Valid placement — no collision or support errors'}
                </div>
              </div>
            )}
          </div>

          {/* BOTTOM LOADING PLAYBACK SCRUBBER */}
          <div className="playback-bar">
            <button
              id="play-toggle-btn"
              className="btn btn-icon"
              onClick={() => {
                if (visibleStep >= maxStep) {
                  setVisibleStep(0);
                  setPlaying(true);
                } else {
                  setPlaying((p) => !p);
                }
              }}
              aria-label={playing ? 'Pause loading playback' : 'Play loading playback'}
            >
              {playing ? <Pause size={14} /> : <Play size={14} />}
            </button>
            <button
              className="btn btn-icon"
              onClick={() => {
                setPlaying(false);
                setVisibleStep(0);
              }}
              title="Reset to empty"
            >
              <RotateCcw size={13} />
            </button>
            <button
              className="btn btn-icon"
              disabled={visibleStep <= 0}
              onClick={() => {
                setPlaying(false);
                setVisibleStep((s) => Math.max(0, s - 1));
              }}
              title="Previous step"
            >
              <ChevronLeft size={14} />
            </button>
            <input
              id="playback-slider"
              className="playback-slider"
              type="range"
              min={0}
              max={maxStep}
              value={visibleStep}
              onChange={(e) => {
                setPlaying(false);
                setVisibleStep(Number(e.target.value));
              }}
            />
            <button
              className="btn btn-icon"
              disabled={visibleStep >= maxStep}
              onClick={() => {
                setPlaying(false);
                setVisibleStep((s) => Math.min(maxStep, s + 1));
              }}
              title="Next step"
            >
              <ChevronRight size={14} />
            </button>
            <button
              className="btn btn-sm"
              onClick={() => setPlaySpeed((s) => (s === 1 ? 2 : s === 2 ? 4 : 1))}
              title="Playback speed"
            >
              {playSpeed}×
            </button>
            <div className="playback-counter">
              {visibleStep} / {maxStep}
            </div>
          </div>
        </section>

        {/* RIGHT INSPECTOR */}
        <aside className="rail-right no-print">
          <div className="kpi-grid">
            <div className="kpi-tile">
              <div className="kpi-label">Volume Used</div>
              <div className="kpi-value">{activeLoad.volumeUtilPct.toFixed(1)}%</div>
              <div className="kpi-sub">
                {unit === 'metric'
                  ? `${activeLoad.volumeUsedM3.toFixed(1)}/${activeLoad.containerVolumeM3.toFixed(1)} m³`
                  : `${(activeLoad.volumeUsedM3 * 35.3147).toFixed(0)}/${(activeLoad.containerVolumeM3 * 35.3147).toFixed(0)} ft³`}
              </div>
              <div className="progress-track">
                <div
                  className={`progress-fill ${activeLoad.volumeUtilPct >= 75 ? 'good' : activeLoad.volumeUtilPct >= 50 ? '' : 'warn'}`}
                  style={{ width: `${Math.min(100, activeLoad.volumeUtilPct)}%` }}
                />
              </div>
            </div>

            <div className="kpi-tile">
              <div className="kpi-label">Payload</div>
              <div className="kpi-value">{activeLoad.weightUtilPct.toFixed(1)}%</div>
              <div className="kpi-sub">
                {kgToDisplay(activeLoad.weightUsedKg, unit, 0)}/{kgToDisplay(activeLoad.container.maxPayloadKg, unit, 0)} {wUnit}
              </div>
              <div className="progress-track">
                <div
                  className={`progress-fill ${activeLoad.weightUtilPct > 100 ? 'bad' : activeLoad.weightUtilPct > 90 ? 'warn' : 'good'}`}
                  style={{ width: `${Math.min(100, activeLoad.weightUtilPct)}%` }}
                />
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 11.5,
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border)',
              borderRadius: 6,
              padding: '7px 9px',
            }}
          >
            <div>
              <div style={{ color: 'var(--ink-muted)', fontSize: 10, fontWeight: 700 }}>PACKED</div>
              <div style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                {result.totalPacked} / {result.totalItems} pcs
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ color: 'var(--ink-muted)', fontSize: 10, fontWeight: 700 }}>
                VOL. WT (/5000)
              </div>
              <div style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                {kgToDisplay(activeLoad.volumetricWeightAirKg, unit, 0)} {wUnit}
              </div>
            </div>
          </div>

          {/* Validation Issues */}
          {activeLoad.issues.length > 0 && (
            <div className="alert-box">
              <strong>
                {activeLoad.issues.length} Placement Issue{activeLoad.issues.length > 1 ? 's' : ''}
              </strong>
              {activeLoad.issues.slice(0, 3).map((iss, i) => (
                <div key={i}>• {iss.message}</div>
              ))}
            </div>
          )}

          {/* Unpacked items warning */}
          {result.unpacked.length > 0 && (
            <div className="alert-box amber">
              <strong>Unpacked Items ({result.totalItems - result.totalPacked} pcs)</strong>
              {result.unpacked.map((u, i) => (
                <div key={i}>
                  • {u.quantity}× {u.sku} — {u.reason}
                </div>
              ))}
            </div>
          )}

          {/* Optimization Savings vs Naive */}
          <div className="savings-box">
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                color: 'var(--accent)',
              }}
            >
              PackOpt 3D vs Naive Loading
            </div>
            <div className="savings-big" style={{ marginTop: 2 }}>
              {result.comparison.volumeGainPct >= 0 ? '+' : ''}
              {result.comparison.volumeGainPct.toFixed(1)}% space gain
            </div>
            <div className="savings-row">
              <span>Naive utilization</span>
              <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
                {result.comparison.naiveVolumeUtilPct.toFixed(1)}%
              </span>
            </div>
            <div className="savings-row">
              <span>Containers needed</span>
              <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
                {result.loads.length} vs {result.comparison.naiveContainerCount} naive
              </span>
            </div>
            {result.comparison.containersSaved > 0 && (
              <div className="savings-row" style={{ color: 'var(--success)', fontWeight: 700 }}>
                <span>Est. freight saved</span>
                <span style={{ fontFamily: 'var(--font-mono)' }}>
                  {formatMoney(result.comparison.estimatedSavings, currency)}
                </span>
              </div>
            )}
            {(options.strictPriorityWall || options.noCrossGroupStacking) && (
              <div style={{ fontSize: 10, color: 'var(--ink-muted)', marginTop: 5 }}>
                Strict stop-order separation active (trades cube for unload access).
              </div>
            )}
          </div>

          {/* Axle & CoG */}
          <div className="inspector-section">
            <div className="inspector-title">
              <span>Axle &amp; Balance</span>
              <span
                className={`badge ${
                  activeLoad.axleReport.status === 'overload'
                    ? 'bad'
                    : activeLoad.axleReport.status === 'warning'
                      ? 'warn'
                      : 'ok'
                }`}
              >
                {activeLoad.axleReport.status === 'overload'
                  ? 'Overload'
                  : activeLoad.axleReport.status === 'warning'
                    ? 'Check Balance'
                    : 'Balanced'}
              </span>
            </div>
            <AxleDiagram
              report={activeLoad.axleReport}
              container={activeLoad.container}
              unit={unit}
            />
          </div>

          {/* SKU Visibility Breakdown */}
          <div className="inspector-section">
            <div className="inspector-title">
              <span>Loaded SKUs (Click to Hide)</span>
              <button
                className="btn btn-sm"
                style={{ height: 22, padding: '0 6px', fontSize: 10.5 }}
                onClick={() =>
                  triggerFileDownload('packopt-manifest.csv', exportCargoManifestCsv(items))
                }
              >
                CSV
              </button>
            </div>
            {skuBreakdown.map(({ item, packedInActive }) => {
              const hidden = item.visible === false;
              return (
                <div
                  key={item.id}
                  className={`sku-row ${hidden ? 'dim' : ''}`}
                  onClick={() =>
                    setItems(
                      items.map((it) =>
                        it.id === item.id ? { ...it, visible: hidden } : it,
                      ),
                    )
                  }
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <span className="color-dot" style={{ background: item.color, width: 10, height: 10 }} />
                    <span
                      style={{
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        fontWeight: 500,
                      }}
                    >
                      {item.sku} · {item.name}
                    </span>
                  </div>
                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600, flexShrink: 0 }}>
                    {packedInActive}/{item.quantity}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="disclaimer-note">
            Planning aid only. Verify final lashing, hazmat rules, rail gauge &amp; weighbridge axle
            limits before dispatch. Strategy: <em>{result.strategyUsed}</em>.
          </div>
        </aside>
      </main>

      {/* MODALS */}
      {csvOpen && (
        <CsvModal
          onClose={() => setCsvOpen(false)}
          onImport={(imported, mode) => {
            const next = mode === 'replace' ? imported : [...items, ...imported];
            setItems(next);
            runOptimize(next, container, options, true);
            flashToast(`Imported ${imported.length} SKUs & optimized`);
          }}
        />
      )}

      {pricingOpen && (
        <PricingModal currency={currency} onClose={() => setPricingOpen(false)} />
      )}

      {reportOpen && (
        <ReportModal
          result={result}
          activeLoad={activeLoad}
          views={reportViews}
          unit={unit}
          currency={currency}
          onClose={() => setReportOpen(false)}
        />
      )}
    </div>
  );
}

export default App;

import { useState } from 'react';
import { Download, Upload, X } from 'lucide-react';
import type { CargoItem } from '../types';
import { generateSampleCargoCsv, parseCargoCsv, triggerFileDownload } from '../engine/csv';

interface CsvModalProps {
  onClose: () => void;
  onImport: (items: CargoItem[], mode: 'replace' | 'append') => void;
}

export function CsvModal({ onClose, onImport }: CsvModalProps) {
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'replace' | 'append'>('replace');
  const [preview, setPreview] = useState<{ items: CargoItem[]; errors: string[] } | null>(null);

  const handleParse = (raw: string) => {
    setText(raw);
    if (!raw.trim()) {
      setPreview(null);
      return;
    }
    setPreview(parseCargoCsv(raw));
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        handleParse(reader.result);
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Import Cargo Manifest (CSV / Excel Export)</h2>
          <button className="btn btn-icon" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
              <Upload size={13} /> Choose CSV File
              <input type="file" accept=".csv,text/csv,text/plain" hidden onChange={handleFile} />
            </label>
            <button
              className="btn btn-sm"
              onClick={() => handleParse(generateSampleCargoCsv())}
            >
              Load Sample CSV
            </button>
            <button
              className="btn btn-sm"
              onClick={() => triggerFileDownload('packopt-sample-cargo.csv', generateSampleCargoCsv())}
            >
              <Download size={13} /> Download Template
            </button>

            <div className="segmented" style={{ marginLeft: 'auto' }}>
              <button className={mode === 'replace' ? 'active' : ''} onClick={() => setMode('replace')}>
                Replace List
              </button>
              <button className={mode === 'append' ? 'active' : ''} onClick={() => setMode('append')}>
                Append
              </button>
            </div>
          </div>

          <textarea
            className="csv-textarea"
            placeholder="Paste CSV rows here (units: cm & kg). Example: sku,name,length,width,height,weight_kg,quantity,priority,keep_upright,non_stackable,fragile"
            value={text}
            onChange={(e) => handleParse(e.target.value)}
          />

          {preview && preview.errors.length > 0 && (
            <div className="alert-box amber">
              {preview.errors.map((err, i) => (
                <div key={i}>• {err}</div>
              ))}
            </div>
          )}

          {preview && preview.items.length > 0 && (
            <div style={{ border: '1px solid var(--border)', borderRadius: 6, overflow: 'hidden' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th>Name</th>
                    <th>L × W × H (cm)</th>
                    <th>Wt (kg)</th>
                    <th>Qty</th>
                    <th>Grp</th>
                    <th>Flags</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.items.slice(0, 12).map((it) => (
                    <tr key={it.id}>
                      <td className="mono">{it.sku}</td>
                      <td>{it.name}</td>
                      <td className="mono">{`${it.length}×${it.width}×${it.height}`}</td>
                      <td className="mono">{it.weightKg}</td>
                      <td className="mono">{it.quantity}</td>
                      <td className="mono">G{it.priority}</td>
                      <td>
                        {[
                          it.keepUpright ? 'Up' : '',
                          it.nonStackable ? 'No-Stack' : '',
                          it.fragile ? 'Fragile' : '',
                        ]
                          .filter(Boolean)
                          .join(', ') || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {preview.items.length > 12 && (
                <div style={{ padding: '6px 10px', fontSize: 11, color: 'var(--ink-muted)' }}>
                  …and {preview.items.length - 12} more SKUs ready to import.
                </div>
              )}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            disabled={!preview || preview.items.length === 0}
            onClick={() => {
              if (!preview) return;
              onImport(preview.items, mode);
              onClose();
            }}
          >
            Import {preview?.items.length ?? 0} SKUs &amp; Optimize
          </button>
        </div>
      </div>
    </div>
  );
}

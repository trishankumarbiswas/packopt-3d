import type { CargoItem, ContainerLoad } from '../types';
import { PALETTE_COLORS } from '../data/presets';

function parseBool(val: string | undefined): boolean {
  if (!val) return false;
  const s = val.trim().toLowerCase();
  return s === 'true' || s === 'yes' || s === '1' || s === 'y';
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

export function parseCargoCsv(csvText: string): { items: CargoItem[]; errors: string[] } {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return { items: [], errors: ['CSV needs a header row and at least one cargo row.'] };
  }

  const headers = splitCsvLine(lines[0]).map((h) =>
    h.toLowerCase().replace(/[^a-z0-9]/g, ''),
  );

  const findIdx = (...candidates: string[]): number =>
    headers.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const idxName = findIdx('name', 'item', 'product', 'description');
  const idxSku = findIdx('sku', 'code', 'id');
  const idxL = findIdx('length', 'len', 'dcm');
  const idxW = findIdx('width', 'wid');
  const idxH = findIdx('height', 'hgt');
  const idxWt = findIdx('weight', 'wt', 'kg');
  const idxQty = findIdx('quantity', 'qty', 'count', 'pcs');
  const idxPrio = findIdx('priority', 'group', 'stop');
  const idxUp = findIdx('keepupright', 'upright', 'notilt');
  const idxNoRot = findIdx('norotation', 'fixed');
  const idxNoStack = findIdx('nonstackable', 'nostack', 'toponly');
  const idxFragile = findIdx('fragile');
  const idxMaxStack = findIdx('maxstack');
  const idxColor = findIdx('color', 'colour');

  if (idxL === -1 || idxW === -1 || idxH === -1 || idxWt === -1) {
    return {
      items: [],
      errors: [
        'Missing required columns. Include headers: name, sku, length, width, height, weight, quantity.',
      ],
    };
  }

  const items: CargoItem[] = [];
  const errors: string[] = [];

  for (let r = 1; r < lines.length; r++) {
    const cols = splitCsvLine(lines[r]);
    const length = Number(cols[idxL]);
    const width = Number(cols[idxW]);
    const height = Number(cols[idxH]);
    const weightKg = Number(cols[idxWt]);
    const quantity = idxQty >= 0 ? Math.max(1, Math.round(Number(cols[idxQty] || 1))) : 1;

    if (
      !Number.isFinite(length) || length <= 0 ||
      !Number.isFinite(width) || width <= 0 ||
      !Number.isFinite(height) || height <= 0 ||
      !Number.isFinite(weightKg) || weightKg < 0
    ) {
      errors.push(`Row ${r + 1}: invalid numeric dimensions or weight — skipped.`);
      continue;
    }

    const name = idxName >= 0 && cols[idxName] ? cols[idxName] : `Cargo Item ${r}`;
    const sku = idxSku >= 0 && cols[idxSku] ? cols[idxSku] : `SKU-${String(r).padStart(3, '0')}`;
    const priorityRaw = idxPrio >= 0 ? Number(cols[idxPrio]) : 1;
    const priority = Number.isFinite(priorityRaw) && priorityRaw >= 1 ? Math.round(priorityRaw) : 1;
    const color =
      idxColor >= 0 && /^#[0-9a-fA-F]{6}$/.test(cols[idxColor] || '')
        ? cols[idxColor]
        : PALETTE_COLORS[(r - 1) % PALETTE_COLORS.length];

    const maxStackRaw = idxMaxStack >= 0 && cols[idxMaxStack] ? Number(cols[idxMaxStack]) : NaN;

    items.push({
      id: `csv-${Date.now()}-${r}`,
      sku,
      name,
      length,
      width,
      height,
      weightKg,
      quantity,
      color,
      priority,
      keepUpright: idxUp >= 0 ? parseBool(cols[idxUp]) : true,
      noRotation: idxNoRot >= 0 ? parseBool(cols[idxNoRot]) : false,
      nonStackable: idxNoStack >= 0 ? parseBool(cols[idxNoStack]) : false,
      fragile: idxFragile >= 0 ? parseBool(cols[idxFragile]) : false,
      maxStackWeightKg: Number.isFinite(maxStackRaw) && maxStackRaw > 0 ? maxStackRaw : undefined,
      visible: true,
    });
  }

  return { items, errors };
}

export function generateSampleCargoCsv(): string {
  return [
    'sku,name,length,width,height,weight_kg,quantity,priority,keep_upright,non_stackable,fragile,max_stack_kg',
    'EXP-101,Motor Control Box,80,60,55,48,18,1,yes,no,no,300',
    'EXP-202,Textile Roll Carton,95,55,45,32,24,1,no,no,no,',
    'EXP-303,Ceramic Insulator Pack,70,50,48,39,16,2,yes,no,yes,80',
    'EXP-404,Switchgear Glass Panel,120,75,42,58,6,3,yes,yes,yes,',
    'EXP-505,Fastener Accessory Box,45,35,30,16,28,3,no,no,no,',
  ].join('\n');
}

function escapeCsvCell(v: string | number): string {
  const s = String(v);
  return s.includes(',') || s.includes('"') || s.includes('\n')
    ? `"${s.replace(/"/g, '""')}"`
    : s;
}

export function exportCargoManifestCsv(items: CargoItem[]): string {
  const header =
    'sku,name,length,width,height,weight_kg,quantity,priority,keep_upright,no_rotation,non_stackable,fragile,max_stack_kg,color';
  const rows = items.map((it) =>
    [
      it.sku,
      it.name,
      it.length,
      it.width,
      it.height,
      it.weightKg,
      it.quantity,
      it.priority,
      it.keepUpright ? 'yes' : 'no',
      it.noRotation ? 'yes' : 'no',
      it.nonStackable ? 'yes' : 'no',
      it.fragile ? 'yes' : 'no',
      it.maxStackWeightKg ?? '',
      it.color,
    ]
      .map(escapeCsvCell)
      .join(','),
  );
  return [header, ...rows].join('\n');
}

export function exportLoadPlanCsv(loads: ContainerLoad[]): string {
  const header =
    'container_no,container_name,step,sku,name,priority,x_cm,y_floor_cm,z_width_cm,len_x_cm,h_y_cm,w_z_cm,weight_kg,rotation';
  const rows: string[] = [];
  for (const load of loads) {
    const sorted = [...load.placed].sort((a, b) => a.loadOrder - b.loadOrder);
    for (const b of sorted) {
      rows.push(
        [
          load.index + 1,
          load.container.shortName,
          b.loadOrder,
          b.sku,
          b.name,
          b.priority,
          b.x.toFixed(1),
          b.y.toFixed(1),
          b.z.toFixed(1),
          b.dx.toFixed(1),
          b.dy.toFixed(1),
          b.dz.toFixed(1),
          b.weightKg.toFixed(1),
          b.rotationLabel,
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    }
  }
  return [header, ...rows].join('\n');
}

export function triggerFileDownload(filename: string, content: string, mime = 'text/csv;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

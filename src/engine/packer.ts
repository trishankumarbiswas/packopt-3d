import type {
  AxleReport,
  CargoItem,
  ContainerLoad,
  ContainerSpec,
  NaiveComparison,
  PackOptions,
  PackResult,
  PartitionWall,
  PlacedBox,
  UnpackedItemSummary,
  ValidationIssue,
} from '../types';

const EPS = 1e-4;
const SUPPORT_HEIGHT_TOL = 0.25; // cm tolerance when resting on boxes below

interface ExpandedItem {
  instanceId: string;
  item: CargoItem;
}

interface Orientation {
  dx: number;
  dy: number;
  dz: number;
  label: string;
}

interface Point3 {
  x: number;
  y: number;
  z: number;
}

interface WorkingState {
  placed: PlacedBox[];
  points: Point3[];
  currentWeight: number;
}

export function getAllowedOrientations(item: CargoItem): Orientation[] {
  const { length: L, width: W, height: H, noRotation, keepUpright } = item;
  const raw: Orientation[] = [];

  if (noRotation) {
    raw.push({ dx: L, dy: H, dz: W, label: 'L×H×W (Fixed)' });
  } else if (keepUpright) {
    raw.push({ dx: L, dy: H, dz: W, label: '0° Upright' });
    raw.push({ dx: W, dy: H, dz: L, label: '90° Upright' });
  } else {
    raw.push(
      { dx: L, dy: H, dz: W, label: 'L-H-W' },
      { dx: W, dy: H, dz: L, label: 'W-H-L' },
      { dx: L, dy: W, dz: H, label: 'L-W-H (Flat)' },
      { dx: H, dy: W, dz: L, label: 'H-W-L (Side)' },
      { dx: W, dy: L, dz: H, label: 'W-L-H (Tip)' },
      { dx: H, dy: L, dz: W, label: 'H-L-W (Tip)' },
    );
  }

  // Deduplicate identical dimensions (e.g. cubes or square faces)
  const seen = new Set<string>();
  const unique: Orientation[] = [];
  for (const o of raw) {
    const key = `${o.dx.toFixed(3)}|${o.dy.toFixed(3)}|${o.dz.toFixed(3)}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(o);
    }
  }
  return unique;
}

export function boxesOverlap(
  a: { x: number; y: number; z: number; dx: number; dy: number; dz: number },
  b: { x: number; y: number; z: number; dx: number; dy: number; dz: number },
  gap = 0,
): boolean {
  const g = Math.max(0, gap) - EPS;
  return (
    a.x < b.x + b.dx + g &&
    a.x + a.dx + g > b.x &&
    a.y < b.y + b.dy - EPS &&
    a.y + a.dy - EPS > b.y &&
    a.z < b.z + b.dz + g &&
    a.z + a.dz + g > b.z
  );
}

function rectOverlapArea(
  ax0: number,
  az0: number,
  ax1: number,
  az1: number,
  bx0: number,
  bz0: number,
  bx1: number,
  bz1: number,
): number {
  const ox = Math.max(0, Math.min(ax1, bx1) - Math.max(ax0, bx0));
  const oz = Math.max(0, Math.min(az1, bz1) - Math.max(az0, bz0));
  return ox * oz;
}

/**
 * Computes direct support underneath a candidate box, checking:
 * - Total supported footprint ratio (floor = 1.0)
 * - Whether any supporting box is nonStackable
 * - Whether placing this box violates fragile or maxStackWeightKg rules
 * - Whether cross-group stacking is violated
 */
function checkSupport(
  x: number,
  y: number,
  z: number,
  dx: number,
  dz: number,
  weightKg: number,
  priority: number,
  placed: PlacedBox[],
  minSupportRatio: number,
  noCrossGroupStacking: boolean,
): { ok: boolean; reason?: string; supportRatio: number } {
  if (y <= EPS) {
    return { ok: true, supportRatio: 1 };
  }

  const baseArea = dx * dz;
  if (baseArea <= EPS) return { ok: false, reason: 'Zero area', supportRatio: 0 };

  let supportedArea = 0;
  const supporters: { box: PlacedBox; shareArea: number }[] = [];

  for (const b of placed) {
    const topY = b.y + b.dy;
    if (Math.abs(topY - y) <= SUPPORT_HEIGHT_TOL) {
      const area = rectOverlapArea(x, z, x + dx, z + dz, b.x, b.z, b.x + b.dx, b.z + b.dz);
      if (area > EPS) {
        if (b.nonStackable) {
          return { ok: false, reason: 'Cannot stack on non-stackable item', supportRatio: 0 };
        }
        if (noCrossGroupStacking && b.priority !== priority) {
          return { ok: false, reason: 'Cross-group stacking blocked', supportRatio: 0 };
        }
        // Fragile items only accept lightweight boxes above (<= own weight or max 35 kg)
        if (b.fragile && weightKg > Math.max(35, b.weightKg * 1.1)) {
          return { ok: false, reason: 'Too heavy for fragile box underneath', supportRatio: 0 };
        }
        supportedArea += area;
        supporters.push({ box: b, shareArea: area });
      }
    }
  }

  const ratio = supportedArea / baseArea;
  if (ratio < minSupportRatio - EPS) {
    return { ok: false, reason: `Insufficient support (${Math.round(ratio * 100)}%)`, supportRatio: ratio };
  }

  // Approximate load transferred onto each supporting box (proportional to contact area)
  // and check its maxStackWeightKg against cumulative load already resting directly/above
  for (const { box: s, shareArea } of supporters) {
    if (s.maxStackWeightKg !== undefined && s.maxStackWeightKg >= 0) {
      const addedWeight = weightKg * (shareArea / supportedArea);
      const existingAbove = computeWeightAbove(s, placed);
      if (existingAbove + addedWeight > s.maxStackWeightKg + EPS) {
        return { ok: false, reason: 'Exceeds max stack weight', supportRatio: ratio };
      }
    }
  }

  return { ok: true, supportRatio: ratio };
}

function computeWeightAbove(target: PlacedBox, placed: PlacedBox[]): number {
  let total = 0;
  const targetTop = target.y + target.dy;
  for (const other of placed) {
    if (other.instanceId === target.instanceId) continue;
    if (other.y + EPS >= targetTop) {
      const overlap = rectOverlapArea(
        target.x,
        target.z,
        target.x + target.dx,
        target.z + target.dz,
        other.x,
        other.z,
        other.x + other.dx,
        other.z + other.dz,
      );
      if (overlap > EPS) {
        const ratio = overlap / Math.max(EPS, other.dx * other.dz);
        total += other.weightKg * Math.min(1, ratio);
      }
    }
  }
  return total;
}

function isInsideBounds(
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
  container: ContainerSpec,
  minX: number,
  clearance: number,
): boolean {
  const c = Math.max(0, clearance);
  return (
    x >= minX - EPS &&
    y >= -EPS &&
    z >= c - EPS &&
    x + dx <= container.length - c + EPS &&
    y + dy <= container.height - c + EPS &&
    z + dz <= container.width - c + EPS
  );
}

function findSupportY(x: number, z: number, maxY: number, placed: PlacedBox[]): number {
  let bestY = 0;
  for (const b of placed) {
    const topY = b.y + b.dy;
    if (topY <= maxY + EPS && topY > bestY) {
      if (x >= b.x - EPS && x < b.x + b.dx - EPS && z >= b.z - EPS && z < b.z + b.dz - EPS) {
        bestY = topY;
      }
    }
  }
  return bestY;
}

function isPointInsideAnyBox(p: Point3, placed: PlacedBox[]): boolean {
  for (const b of placed) {
    if (
      p.x >= b.x - EPS &&
      p.x < b.x + b.dx - EPS &&
      p.y >= b.y - EPS &&
      p.y < b.y + b.dy - EPS &&
      p.z >= b.z - EPS &&
      p.z < b.z + b.dz - EPS
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Generates candidate extreme points when a box is placed.
 * Includes direct corner points plus vertically snapped projections down
 * onto the floor or highest box surface beneath (classic Extreme-Point rule).
 */
function addExtremePoints(
  state: WorkingState,
  pointKeys: Set<string>,
  box: PlacedBox,
  clearance: number,
  minX: number,
  container: ContainerSpec,
): void {
  const g = Math.max(0, clearance);
  const raw: Point3[] = [
    { x: box.x + box.dx + g, y: box.y, z: box.z },
    { x: box.x, y: box.y + box.dy, z: box.z },
    { x: box.x, y: box.y, z: box.z + box.dz + g },
  ];

  // Drop corner points onto the highest surface underneath to prevent floating gaps
  if (box.y > EPS) {
    const dropX = box.x + box.dx + g;
    const dropZ = box.z + box.dz + g;
    raw.push({ x: dropX, y: findSupportY(dropX, box.z, box.y, state.placed), z: box.z });
    raw.push({ x: box.x, y: findSupportY(box.x, dropZ, box.y, state.placed), z: dropZ });
    raw.push({ x: dropX, y: 0, z: box.z });
    raw.push({ x: box.x, y: 0, z: dropZ });
  }

  for (const p of raw) {
    if (
      p.x < minX - EPS ||
      p.x >= container.length - EPS ||
      p.y < -EPS ||
      p.y >= container.height - EPS ||
      p.z < -EPS ||
      p.z >= container.width - EPS
    ) {
      continue;
    }

    // Also project sideways corner to top surface below if mid-air (e.g. shorter neighbor)
    const snappedY = p.y > EPS ? findSupportY(p.x, p.z, p.y, state.placed) : 0;
    const variants: Point3[] =
      Math.abs(snappedY - p.y) > 0.5 ? [p, { x: p.x, y: snappedY, z: p.z }] : [p];

    for (const v of variants) {
      if (isPointInsideAnyBox(v, state.placed)) continue;
      const key = `${Math.round(v.x * 2)}|${Math.round(v.y * 2)}|${Math.round(v.z * 2)}`;
      if (!pointKeys.has(key)) {
        pointKeys.add(key);
        state.points.push(v);
      }
    }
  }
}

type SortStrategy = 'volume' | 'baseArea' | 'weightFirst' | 'maxDim';
type PlacementStyle = 'wall' | 'layer';

function sortExpandedItems(list: ExpandedItem[], strategy: SortStrategy): ExpandedItem[] {
  const copy = [...list];
  copy.sort((a, b) => {
    const ia = a.item;
    const ib = b.item;
    const volA = ia.length * ia.width * ia.height;
    const volB = ib.length * ib.width * ib.height;
    const baseA = ia.length * ia.width;
    const baseB = ib.length * ib.width;

    // Always put non-stackable / fragile later within the same priority group so sturdy bases pack first
    if (ia.nonStackable !== ib.nonStackable) return ia.nonStackable ? 1 : -1;
    if (ia.fragile !== ib.fragile) return ia.fragile ? 1 : -1;

    switch (strategy) {
      case 'baseArea':
        if (Math.abs(baseB - baseA) > EPS) return baseB - baseA;
        if (Math.abs(ib.height - ia.height) > EPS) return ib.height - ia.height;
        return ib.weightKg - ia.weightKg;
      case 'weightFirst':
        if (Math.abs(ib.weightKg - ia.weightKg) > EPS) return ib.weightKg - ia.weightKg;
        return volB - volA;
      case 'maxDim': {
        const maxA = Math.max(ia.length, ia.width, ia.height);
        const maxB = Math.max(ib.length, ib.width, ib.height);
        if (Math.abs(maxB - maxA) > EPS) return maxB - maxA;
        return volB - volA;
      }
      case 'volume':
      default:
        if (Math.abs(volB - volA) > EPS) return volB - volA;
        return ib.weightKg - ia.weightKg;
    }
  });
  return copy;
}

function canFitInEmptyContainer(item: CargoItem, container: ContainerSpec, clearance: number): boolean {
  const orientations = getAllowedOrientations(item);
  return orientations.some((o) =>
    isInsideBounds(Math.max(0, clearance), 0, Math.max(0, clearance), o.dx, o.dy, o.dz, container, 0, clearance),
  );
}

/**
 * Packs a single container using Extreme-Point Best-Fit Decreasing.
 * Returns packed boxes, remaining unpacked items, and any virtual partition walls.
 */
function packSingleContainer(
  items: ExpandedItem[],
  container: ContainerSpec,
  options: PackOptions,
  strategy: SortStrategy,
  style: PlacementStyle,
  containerIndex: number,
  reserveTopCm = 0,
): { load: ContainerLoad; remaining: ExpandedItem[]; reasons: Map<string, string> } {
  const c = Math.max(0, options.clearanceCm);
  const startPt: Point3 = { x: c, y: 0, z: c };
  const state: WorkingState = {
    placed: [],
    points: [startPt],
    currentWeight: 0,
  };
  const pointKeys = new Set<string>([`${Math.round(c * 2)}|0|${Math.round(c * 2)}`]);
  const partitionWalls: PartitionWall[] = [];
  const reasons = new Map<string, string>();
  const remaining: ExpandedItem[] = [];
  // Track chosen vertical height per SKU so layers stay flat & uniform (O(1) lookup)
  const skuPreferredDy = new Map<string, number>();

  // Group items by priority (1 = back / first loaded, 2 = middle, 3 = near door / last loaded)
  const priorityLevels = Array.from(new Set(items.map((e) => e.item.priority))).sort((a, b) => a - b);

  let minX = c;
  let stepCounter = 1;
  const targetXCenter = (container.axleConfig.frontAxleX + container.axleConfig.rearAxleX) / 2;

  for (let pIdx = 0; pIdx < priorityLevels.length; pIdx++) {
    const prio = priorityLevels[pIdx];
    const groupItems = sortExpandedItems(
      items.filter((e) => e.item.priority === prio),
      strategy,
    );

    if (options.strictPriorityWall && pIdx > 0 && state.placed.length > 0) {
      const maxPrevX = state.placed.reduce((mx, b) => Math.max(mx, b.x + b.dx), c);
      const wallX = maxPrevX + c;
      partitionWalls.push({ afterPriority: priorityLevels[pIdx - 1], x: wallX });
      minX = wallX + Math.max(c, 0.5);
      state.points = state.points.filter((p) => p.x >= minX - EPS);
      pointKeys.clear();
      for (const p of state.points) {
        pointKeys.add(`${Math.round(p.x * 2)}|${Math.round(p.y * 2)}|${Math.round(p.z * 2)}`);
      }
      const zoneStartKey = `${Math.round(minX * 2)}|0|${Math.round(c * 2)}`;
      if (!pointKeys.has(zoneStartKey)) {
        pointKeys.add(zoneStartKey);
        state.points.push({ x: minX, y: 0, z: c });
      }
    }

    for (const entry of groupItems) {
      const { item, instanceId } = entry;

      if (!canFitInEmptyContainer(item, container, c)) {
        reasons.set(instanceId, `Oversized for ${container.shortName} (check rotation flags)`);
        remaining.push(entry);
        continue;
      }

      if (state.currentWeight + item.weightKg > container.maxPayloadKg + EPS) {
        reasons.set(instanceId, `Exceeds max payload (${container.maxPayloadKg.toLocaleString()} kg)`);
        remaining.push(entry);
        continue;
      }

      const orientations = getAllowedOrientations(item);
      let best: {
        x: number;
        y: number;
        z: number;
        ori: Orientation;
        score: number;
      } | null = null;
      let lastFailReason = 'No valid space left';

      const maxScan = style === 'layer' ? 360 : 280;
      const sortedPoints =
        state.points.length > maxScan
          ? [...state.points]
              .sort((a, b) =>
                style === 'layer'
                  ? item.nonStackable
                    ? b.y - a.y || a.x - b.x || a.z - b.z
                    : a.y - b.y || a.x - b.x || a.z - b.z
                  : a.x - b.x || a.y - b.y || a.z - b.z,
              )
              .slice(0, maxScan)
          : state.points;

      const prefDy = skuPreferredDy.get(item.id);
      // Reserve headroom for top-only non-stackable cargo when packing stackable layers underneath
      const softCeilingY =
        !item.nonStackable && reserveTopCm > 0
          ? container.height - c - reserveTopCm
          : container.height - c;

      for (const p of sortedPoints) {
        if (p.x < minX - EPS) continue;

        for (const ori of orientations) {
          if (!isInsideBounds(p.x, p.y, p.z, ori.dx, ori.dy, ori.dz, container, minX, c)) {
            continue;
          }

          let collided = false;
          for (const existing of state.placed) {
            if (
              boxesOverlap(
                { x: p.x, y: p.y, z: p.z, dx: ori.dx, dy: ori.dy, dz: ori.dz },
                existing,
                c,
              )
            ) {
              collided = true;
              break;
            }
          }
          if (collided) continue;

          const sup = checkSupport(
            p.x,
            p.y,
            p.z,
            ori.dx,
            ori.dz,
            item.weightKg,
            item.priority,
            state.placed,
            options.minSupportRatio,
            options.noCrossGroupStacking,
          );
          if (!sup.ok) {
            if (sup.reason) lastFailReason = sup.reason;
            continue;
          }

          const boxCenterX = p.x + ori.dx / 2;
          const boxCenterZ = p.z + ori.dz / 2;
          const lateralDist = Math.abs(boxCenterZ - container.width / 2);

          const frontWallTouch = Math.abs(p.x - minX) < 0.5 ? -8 : 0;
          const sideWallTouch =
            Math.abs(p.z - c) < 0.5 || Math.abs(p.z + ori.dz - (container.width - c)) < 0.5 ? -4 : 0;
          const skuUniformBonus = prefDy !== undefined && Math.abs(ori.dy - prefDy) <= 0.25 ? -22 : 0;
          const ceilingPenalty =
            reserveTopCm > 0 && !item.nonStackable && p.y + ori.dy > softCeilingY + EPS ? 600 : 0;

          let score: number;
          if (options.mode === 'balanced') {
            const longitudinalDist = Math.abs(boxCenterX - targetXCenter);
            const weightFactor = 1 + item.weightKg / 200;
            score =
              p.y * (style === 'layer' ? 2.1 : 1.4) * weightFactor +
              longitudinalDist * 0.45 * weightFactor +
              lateralDist * 0.65 * weightFactor +
              p.x * 0.25 +
              frontWallTouch +
              sideWallTouch +
              skuUniformBonus +
              ceilingPenalty;
          } else if (options.mode === 'lifo-priority') {
            score =
              p.x * 3.0 +
              p.y * 1.2 +
              lateralDist * 0.25 +
              frontWallTouch +
              sideWallTouch -
              sup.supportRatio * 5 +
              ceilingPenalty;
          } else if (style === 'layer') {
            // Deck-first when reserving top headroom; column/deck hybrid otherwise
            const isDeck = reserveTopCm > 0;
            const heightCost = item.nonStackable
              ? -p.y * 0.6
              : isDeck
                ? p.y * 3.2
                : p.y * 0.55;
            score =
              p.x * (isDeck ? 0.55 : 1.45) +
              heightCost +
              p.z * 0.1 +
              lateralDist * 0.06 +
              frontWallTouch * 0.6 +
              sideWallTouch +
              skuUniformBonus +
              ceilingPenalty +
              ori.dy * 0.08 -
              sup.supportRatio * 9;
          } else {
            score =
              p.x * 2.2 +
              p.y * 1.05 +
              p.z * 0.12 +
              lateralDist * 0.08 +
              frontWallTouch +
              sideWallTouch +
              skuUniformBonus -
              sup.supportRatio * 6;
          }

          if (!best || score < best.score) {
            best = { x: p.x, y: p.y, z: p.z, ori, score };
          }
        }
      }

      if (best) {
        if (!skuPreferredDy.has(item.id)) {
          skuPreferredDy.set(item.id, best.ori.dy);
        }
        const placedBox: PlacedBox = {
          instanceId,
          itemId: item.id,
          sku: item.sku,
          name: item.name,
          color: item.color,
          priority: item.priority,
          x: best.x,
          y: best.y,
          z: best.z,
          dx: best.ori.dx,
          dy: best.ori.dy,
          dz: best.ori.dz,
          weightKg: item.weightKg,
          keepUpright: item.keepUpright,
          noRotation: item.noRotation,
          nonStackable: item.nonStackable,
          fragile: item.fragile,
          maxStackWeightKg: item.maxStackWeightKg,
          loadOrder: stepCounter++,
          rotationLabel: best.ori.label,
        };
        state.placed.push(placedBox);
        state.currentWeight += item.weightKg;

        // Remove points swallowed strictly inside the new box footprint & height
        state.points = state.points.filter((pt) => {
          const swallowed =
            pt.x >= placedBox.x - EPS &&
            pt.x < placedBox.x + placedBox.dx - EPS &&
            pt.y >= placedBox.y - EPS &&
            pt.y < placedBox.y + placedBox.dy - EPS &&
            pt.z >= placedBox.z - EPS &&
            pt.z < placedBox.z + placedBox.dz - EPS;
          if (swallowed) {
            pointKeys.delete(`${Math.round(pt.x * 2)}|${Math.round(pt.y * 2)}|${Math.round(pt.z * 2)}`);
            return false;
          }
          return true;
        });
        addExtremePoints(state, pointKeys, placedBox, c, minX, container);
      } else {
        reasons.set(instanceId, lastFailReason);
        remaining.push(entry);
      }
    }
  }

  return {
    load: buildContainerLoad(containerIndex, container, state.placed, partitionWalls, c),
    remaining,
    reasons,
  };
}

export function calculateAxleWeights(placed: PlacedBox[], container: ContainerSpec): AxleReport {
  const { frontAxleX, rearAxleX, maxFrontKg, maxRearKg } = container.axleConfig;
  const totalWeightKg = placed.reduce((sum, b) => sum + b.weightKg, 0);

  if (totalWeightKg <= EPS) {
    return {
      totalWeightKg: 0,
      cogX: container.length / 2,
      cogY: 0,
      cogZ: container.width / 2,
      cogXNorm: 0.5,
      cogZNorm: 0.5,
      frontKg: 0,
      rearKg: 0,
      frontPct: 50,
      rearPct: 50,
      maxFrontKg,
      maxRearKg,
      leftPct: 50,
      rightPct: 50,
      frontOverload: false,
      rearOverload: false,
      lateralWarning: false,
      status: 'balanced',
    };
  }

  let mx = 0;
  let my = 0;
  let mz = 0;
  for (const b of placed) {
    mx += b.weightKg * (b.x + b.dx / 2);
    my += b.weightKg * (b.y + b.dy / 2);
    mz += b.weightKg * (b.z + b.dz / 2);
  }
  const cogX = mx / totalWeightKg;
  const cogY = my / totalWeightKg;
  const cogZ = mz / totalWeightKg;

  // Static equilibrium across front/rear support wheelbase
  const wheelbase = Math.max(1, rearAxleX - frontAxleX);
  const rearKg = (totalWeightKg * (cogX - frontAxleX)) / wheelbase;
  const frontKg = totalWeightKg - rearKg;

  const frontPct = (frontKg / totalWeightKg) * 100;
  const rearPct = (rearKg / totalWeightKg) * 100;

  // Lateral balance (left z=0 -> right z=W)
  const rightPct = (cogZ / Math.max(1, container.width)) * 100;
  const leftPct = 100 - rightPct;

  const frontOverload = frontKg > maxFrontKg + EPS || frontKg < -EPS;
  const rearOverload = rearKg > maxRearKg + EPS || rearKg < -EPS;
  const lateralWarning = Math.abs(rightPct - 50) > 10; // >60/40 split

  let status: AxleReport['status'] = 'balanced';
  if (frontOverload || rearOverload) {
    status = 'overload';
  } else if (lateralWarning || frontKg > maxFrontKg * 0.92 || rearKg > maxRearKg * 0.92) {
    status = 'warning';
  }

  return {
    totalWeightKg,
    cogX,
    cogY,
    cogZ,
    cogXNorm: cogX / Math.max(1, container.length),
    cogZNorm: cogZ / Math.max(1, container.width),
    frontKg,
    rearKg,
    frontPct,
    rearPct,
    maxFrontKg,
    maxRearKg,
    leftPct,
    rightPct,
    frontOverload,
    rearOverload,
    lateralWarning,
    status,
  };
}

export function validatePlacement(
  box: PlacedBox,
  others: PlacedBox[],
  container: ContainerSpec,
  clearanceCm = 0,
  minSupportRatio = 0.65,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (!isInsideBounds(box.x, box.y, box.z, box.dx, box.dy, box.dz, container, 0, 0)) {
    issues.push({
      instanceId: box.instanceId,
      type: 'bounds',
      message: `${box.sku} extends outside container walls.`,
    });
  }

  for (const other of others) {
    if (other.instanceId === box.instanceId) continue;
    if (boxesOverlap(box, other, Math.min(0, -clearanceCm))) {
      issues.push({
        instanceId: box.instanceId,
        type: 'overlap',
        message: `${box.sku} collides with ${other.sku}.`,
      });
      break;
    }
  }

  if (box.y > SUPPORT_HEIGHT_TOL) {
    const baseArea = box.dx * box.dz;
    let supArea = 0;
    for (const other of others) {
      if (other.instanceId === box.instanceId) continue;
      if (Math.abs(other.y + other.dy - box.y) <= SUPPORT_HEIGHT_TOL) {
        const area = rectOverlapArea(
          box.x,
          box.z,
          box.x + box.dx,
          box.z + box.dz,
          other.x,
          other.z,
          other.x + other.dx,
          other.z + other.dz,
        );
        if (area > EPS) {
          if (other.nonStackable) {
            issues.push({
              instanceId: box.instanceId,
              type: 'non-stackable',
              message: `${box.sku} rests on non-stackable ${other.sku}.`,
            });
          }
          supArea += area;
        }
      }
    }
    if (baseArea > EPS && supArea / baseArea < minSupportRatio - EPS) {
      issues.push({
        instanceId: box.instanceId,
        type: 'floating',
        message: `${box.sku} lacks floor/box support (${Math.round((supArea / baseArea) * 100)}%).`,
      });
    }
  }

  return issues;
}

export function validateLoad(
  placed: PlacedBox[],
  container: ContainerSpec,
  clearanceCm = 0,
  minSupportRatio = 0.65,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const totalWeight = placed.reduce((s, b) => s + b.weightKg, 0);
  if (totalWeight > container.maxPayloadKg + EPS) {
    issues.push({
      instanceId: 'payload',
      type: 'payload',
      message: `Payload ${Math.round(totalWeight)} kg exceeds max ${container.maxPayloadKg} kg.`,
    });
  }
  for (const box of placed) {
    issues.push(...validatePlacement(box, placed, container, clearanceCm, minSupportRatio));
  }
  return issues;
}

export function buildContainerLoad(
  index: number,
  container: ContainerSpec,
  placed: PlacedBox[],
  partitionWalls: PartitionWall[],
  clearanceCm = 0,
): ContainerLoad {
  const volumeUsedCm3 = placed.reduce((sum, b) => sum + b.dx * b.dy * b.dz, 0);
  const containerVolumeCm3 = container.length * container.width * container.height;
  const volumeUsedM3 = volumeUsedCm3 / 1_000_000;
  const containerVolumeM3 = containerVolumeCm3 / 1_000_000;
  const weightUsedKg = placed.reduce((sum, b) => sum + b.weightKg, 0);

  const volumetricWeightAirKg = volumeUsedCm3 / 5000;
  const volumetricWeightRoadKg = volumeUsedCm3 / 6000;
  const chargeableWeightKg = Math.max(weightUsedKg, volumetricWeightAirKg);

  return {
    index,
    container,
    placed,
    partitionWalls,
    volumeUsedM3,
    containerVolumeM3,
    volumeUtilPct: containerVolumeM3 > 0 ? (volumeUsedM3 / containerVolumeM3) * 100 : 0,
    weightUsedKg,
    weightUtilPct: container.maxPayloadKg > 0 ? (weightUsedKg / container.maxPayloadKg) * 100 : 0,
    volumetricWeightAirKg,
    volumetricWeightRoadKg,
    chargeableWeightKg,
    axleReport: calculateAxleWeights(placed, container),
    issues: validateLoad(placed, container, clearanceCm),
  };
}

/**
 * Simple shelf-by-shelf naive baseline (no rotation optimization, no volume sorting)
 * so the user sees an honest comparison vs. manual/naive loading.
 */
function naivePack(
  expanded: ExpandedItem[],
  container: ContainerSpec,
  clearanceCm: number,
): { packed: number; containerCount: number; firstVolumeUtilPct: number } {
  const c = Math.max(0, clearanceCm);
  let containers = 1;
  let packed = 0;
  let curX = c;
  let curY = 0;
  let curZ = c;
  let rowDepthX = 0;
  let layerHeightY = 0;
  let curWeight = 0;
  let firstVolCm3 = 0;

  for (const { item } of expanded) {
    const dx = item.length;
    const dy = item.height;
    const dz = item.width;
    if (dx + 2 * c > container.length + EPS || dy + c > container.height + EPS || dz + 2 * c > container.width + EPS) {
      continue;
    }
    if (item.weightKg > container.maxPayloadKg + EPS) continue;

    if (curWeight + item.weightKg > container.maxPayloadKg + EPS) {
      containers++;
      curX = c;
      curY = 0;
      curZ = c;
      rowDepthX = 0;
      layerHeightY = 0;
      curWeight = 0;
    }

    if (curZ + dz > container.width - c + EPS) {
      curZ = c;
      curX += rowDepthX + c;
      rowDepthX = 0;
    }
    if (curX + dx > container.length - c + EPS) {
      curX = c;
      curZ = c;
      curY += layerHeightY;
      rowDepthX = 0;
      layerHeightY = 0;
    }
    if (curY + dy > container.height - c + EPS) {
      containers++;
      curX = c;
      curY = 0;
      curZ = c;
      rowDepthX = 0;
      layerHeightY = 0;
      curWeight = 0;
    }

    curZ += dz + c;
    rowDepthX = Math.max(rowDepthX, dx);
    layerHeightY = Math.max(layerHeightY, dy);
    curWeight += item.weightKg;
    packed++;
    if (containers === 1) {
      firstVolCm3 += dx * dy * dz;
    }
  }

  const containerVolCm3 = container.length * container.width * container.height;
  return {
    packed,
    containerCount: containers,
    firstVolumeUtilPct: containerVolCm3 > 0 ? (firstVolCm3 / containerVolCm3) * 100 : 0,
  };
}

function summarizeUnpacked(
  remaining: ExpandedItem[],
  reasons: Map<string, string>,
): UnpackedItemSummary[] {
  const map = new Map<string, UnpackedItemSummary>();
  for (const e of remaining) {
    const reason = reasons.get(e.instanceId) ?? 'No valid space left';
    const key = `${e.item.id}|${reason}`;
    const existing = map.get(key);
    if (existing) {
      existing.quantity++;
    } else {
      map.set(key, {
        itemId: e.item.id,
        sku: e.item.sku,
        name: e.item.name,
        color: e.item.color,
        quantity: 1,
        reason,
      });
    }
  }
  return Array.from(map.values());
}

/**
 * Real-world warehouse SKU-Block / Slab packing strategy:
 * Groups each stackable SKU into a uniform-height rectangular X-slab with a
 * dead-flat top deck (respecting orientation, payload & maxStackWeightKg),
 * then places non-stackable / fragile / leftover cargo cleanly onto those
 * flat decks and remaining floor via exact Extreme-Point + support validation.
 */
function packSkuBlocks(
  items: ExpandedItem[],
  container: ContainerSpec,
  options: PackOptions,
  containerIndex: number,
  reserveTopCm: number,
  nonStackFirst = false,
): { load: ContainerLoad; remaining: ExpandedItem[]; reasons: Map<string, string> } {
  const c = Math.max(0, options.clearanceCm);
  const placed: PlacedBox[] = [];
  const partitionWalls: PartitionWall[] = [];
  const reasons = new Map<string, string>();
  const remaining: ExpandedItem[] = [];
  const deckPoints: Point3[] = [];
  const pointKeys = new Set<string>();

  const pushPt = (pt: Point3) => {
    if (
      pt.x < -EPS ||
      pt.x >= container.length - EPS ||
      pt.y < -EPS ||
      pt.y >= container.height - EPS ||
      pt.z < -EPS ||
      pt.z >= container.width - EPS
    ) {
      return;
    }
    const key = `${Math.round(pt.x * 2)}|${Math.round(pt.y * 2)}|${Math.round(pt.z * 2)}`;
    if (!pointKeys.has(key)) {
      pointKeys.add(key);
      deckPoints.push(pt);
    }
  };

  let curWeight = 0;
  let curX = c;
  let stepCounter = 1;

  // Group items by priority level (1 = back -> door)
  const priorityLevels = Array.from(new Set(items.map((e) => e.item.priority))).sort((a, b) => a - b);
  const deferred: ExpandedItem[] = [];

  for (let pIdx = 0; pIdx < priorityLevels.length; pIdx++) {
    const prio = priorityLevels[pIdx];
    const prioItems = items.filter((e) => e.item.priority === prio);

    if (options.strictPriorityWall && pIdx > 0 && placed.length > 0) {
      const maxPrevX = placed.reduce((mx, b) => Math.max(mx, b.x + b.dx), c);
      const wallX = maxPrevX + c;
      partitionWalls.push({ afterPriority: priorityLevels[pIdx - 1], x: wallX });
      curX = wallX + Math.max(c, 0.5);
    }

    // Group stackable non-fragile SKUs inside this priority
    const bySku = new Map<string, ExpandedItem[]>();
    for (const e of prioItems) {
      if (e.item.nonStackable || e.item.fragile) {
        deferred.push(e);
        continue;
      }
      if (!canFitInEmptyContainer(e.item, container, c)) {
        reasons.set(e.instanceId, `Oversized for ${container.shortName} (check rotation flags)`);
        remaining.push(e);
        continue;
      }
      const list = bySku.get(e.item.id);
      if (list) list.push(e);
      else bySku.set(e.item.id, [e]);
    }

    // Order SKU slabs largest total footprint/volume first for clean dense front decks
    const skuGroups = Array.from(bySku.values()).sort((a, b) => {
      const va = a.length * a[0].item.length * a[0].item.width * a[0].item.height;
      const vb = b.length * b[0].item.length * b[0].item.width * b[0].item.height;
      return vb - va;
    });

    const usableW = container.width - 2 * c;
    const maxSlabH = Math.max(
      1,
      reserveTopCm > 0 ? container.height - c - reserveTopCm : container.height - c,
    );

    for (const entries of skuGroups) {
      const sample = entries[0].item;
      const orientations = getAllowedOrientations(sample);
      const availX = container.length - c - curX;
      if (availX <= EPS) {
        deferred.push(...entries);
        continue;
      }

      // Pick orientation giving the shortest, flattest full-width slab
      let bestPlan: {
        ori: Orientation;
        across: number;
        layers: number;
        rows: number;
        slabLen: number;
        fitCount: number;
        score: number;
      } | null = null;

      for (const ori of orientations) {
        const across = Math.floor((usableW + c + EPS) / (ori.dz + c));
        if (across < 1) continue;
        let maxLayers = Math.floor((maxSlabH + EPS) / ori.dy);
        if (maxLayers < 1) continue;
        if (sample.maxStackWeightKg !== undefined) {
          const maxAbove = Math.floor((sample.maxStackWeightKg + EPS) / Math.max(0.01, sample.weightKg));
          maxLayers = Math.min(maxLayers, maxAbove + 1);
        }
        const perRow = across * maxLayers;
        if (perRow < 1) continue;

        const maxRows = Math.floor((availX + c + EPS) / (ori.dx + c));
        if (maxRows < 1) continue;

        // Try packing all entries neatly across rows with balanced layers
        const neededRows = Math.ceil(entries.length / perRow);
        const rows = Math.min(maxRows, neededRows);
        const fitCount = Math.min(entries.length, rows * perRow);
        const actualLayers = Math.min(maxLayers, Math.ceil(fitCount / (rows * across)));
        const slabLen = rows * (ori.dx + c) - c;
        const deckArea = rows * ori.dx * across * ori.dz;
        // Prefer fitting all boxes, then flat wide deck area (ideal for top cargo), then shorter X
        const score = fitCount * 100000 + deckArea * 0.002 - slabLen * 2 - actualLayers * 80;
        if (!bestPlan || score > bestPlan.score) {
          bestPlan = { ori, across, layers: actualLayers, rows, slabLen, fitCount, score };
        }
      }

      if (!bestPlan || bestPlan.fitCount < 1) {
        deferred.push(...entries);
        continue;
      }

      const { ori, across, layers, rows } = bestPlan;
      let idx = 0;
      let placedInSlab = 0;

      // Center slab gently across container width for lateral balance
      const usedW = across * ori.dz + (across - 1) * c;
      const zStart = c + Math.max(0, (usableW - usedW) / 2);

      // Fill layer-by-layer (bottom up) so any incomplete top layer forms a flat sheet
      for (let ly = 0; ly < layers && idx < entries.length; ly++) {
        for (let r = 0; r < rows && idx < entries.length; r++) {
          for (let col = 0; col < across && idx < entries.length; col++) {
            const entry = entries[idx];
            if (curWeight + entry.item.weightKg > container.maxPayloadKg + EPS) {
              reasons.set(
                entry.instanceId,
                `Exceeds max payload (${container.maxPayloadKg.toLocaleString()} kg)`,
              );
              remaining.push(entry);
              idx++;
              continue;
            }
            const x = curX + r * (ori.dx + c);
            const y = ly * ori.dy;
            const z = zStart + col * (ori.dz + c);
            placed.push({
              instanceId: entry.instanceId,
              itemId: entry.item.id,
              sku: entry.item.sku,
              name: entry.item.name,
              color: entry.item.color,
              priority: entry.item.priority,
              x,
              y,
              z,
              dx: ori.dx,
              dy: ori.dy,
              dz: ori.dz,
              weightKg: entry.item.weightKg,
              keepUpright: entry.item.keepUpright,
              noRotation: entry.item.noRotation,
              nonStackable: entry.item.nonStackable,
              fragile: entry.item.fragile,
              maxStackWeightKg: entry.item.maxStackWeightKg,
              loadOrder: stepCounter++,
              rotationLabel: ori.label,
            });
            curWeight += entry.item.weightKg;
            placedInSlab++;
            idx++;
          }
        }
      }

      // Seed top-deck extreme points for subsequent fragile / non-stackable / leftover boxes
      if (placedInSlab > 0) {
        for (const b of placed.slice(-placedInSlab)) {
          pushPt({ x: b.x, y: b.y + b.dy, z: b.z });
        }
        curX += rows * (ori.dx + c);
      }
      while (idx < entries.length) {
        deferred.push(entries[idx++]);
      }
    }
  }

  // Push remaining floor points right after slabs (and along container front-to-back)
  pushPt({ x: curX, y: 0, z: c });
  // Also include extreme points of existing boxes on floor edge
  for (const b of placed) {
    if (b.y <= EPS) {
      pushPt({ x: b.x + b.dx + c, y: 0, z: b.z });
      pushPt({ x: b.x, y: 0, z: b.z + b.dz + c });
    }
  }

  // Place deferred items (fragile, non-stackable, leftovers) cleanly via exact validator
  const workState: WorkingState = { placed, points: deckPoints, currentWeight: curWeight };
  deferred.sort((a, b) => {
    if (nonStackFirst && a.item.nonStackable !== b.item.nonStackable) {
      return a.item.nonStackable ? -1 : 1;
    }
    if (a.item.priority !== b.item.priority) return a.item.priority - b.item.priority;
    if (a.item.nonStackable !== b.item.nonStackable) return a.item.nonStackable ? 1 : -1;
    const aa = a.item.length * a.item.width;
    const ab = b.item.length * b.item.width;
    return ab - aa;
  });

  // Compute minX per priority when strictPriorityWall is enabled
  const minXByPrio = new Map<number, number>();
  for (const pw of partitionWalls) {
    const nextP = priorityLevels.find((p) => p > pw.afterPriority);
    if (nextP !== undefined) minXByPrio.set(nextP, pw.x + Math.max(c, 0.5));
  }

  for (const entry of deferred) {
    const { item, instanceId } = entry;
    if (!canFitInEmptyContainer(item, container, c)) {
      reasons.set(instanceId, `Oversized for ${container.shortName} (check rotation flags)`);
      remaining.push(entry);
      continue;
    }
    if (workState.currentWeight + item.weightKg > container.maxPayloadKg + EPS) {
      reasons.set(instanceId, `Exceeds max payload (${container.maxPayloadKg.toLocaleString()} kg)`);
      remaining.push(entry);
      continue;
    }

    const minX = options.strictPriorityWall ? (minXByPrio.get(item.priority) ?? c) : c;
    const orientations = getAllowedOrientations(item);
    let best: { x: number; y: number; z: number; ori: Orientation; score: number } | null = null;
    let lastFailReason = 'No valid space left';

    const scanPts =
      workState.points.length > 420
        ? [...workState.points]
            .sort((a, b) =>
              item.nonStackable
                ? b.y - a.y || a.x - b.x || a.z - b.z
                : a.y - b.y || a.x - b.x || a.z - b.z,
            )
            .slice(0, 420)
        : workState.points;

    for (const p of scanPts) {
      if (p.x < minX - EPS) continue;
      for (const ori of orientations) {
        if (!isInsideBounds(p.x, p.y, p.z, ori.dx, ori.dy, ori.dz, container, minX, c)) continue;
        let collided = false;
        for (const existing of workState.placed) {
          if (
            boxesOverlap(
              { x: p.x, y: p.y, z: p.z, dx: ori.dx, dy: ori.dy, dz: ori.dz },
              existing,
              c,
            )
          ) {
            collided = true;
            break;
          }
        }
        if (collided) continue;
        const sup = checkSupport(
          p.x,
          p.y,
          p.z,
          ori.dx,
          ori.dz,
          item.weightKg,
          item.priority,
          workState.placed,
          options.minSupportRatio,
          options.noCrossGroupStacking,
        );
        if (!sup.ok) {
          if (sup.reason) lastFailReason = sup.reason;
          continue;
        }
        // Prefer elevated flat decks for non-stackable items to preserve floor for others
        const score = item.nonStackable
          ? -p.y * 0.6 + p.x * 0.15 + p.z * 0.05 - sup.supportRatio * 10
          : p.y * 1.4 + p.x * 0.6 + p.z * 0.08 - sup.supportRatio * 10;
        if (!best || score < best.score) {
          best = { x: p.x, y: p.y, z: p.z, ori, score };
        }
      }
    }

    if (best) {
      const box: PlacedBox = {
        instanceId,
        itemId: item.id,
        sku: item.sku,
        name: item.name,
        color: item.color,
        priority: item.priority,
        x: best.x,
        y: best.y,
        z: best.z,
        dx: best.ori.dx,
        dy: best.ori.dy,
        dz: best.ori.dz,
        weightKg: item.weightKg,
        keepUpright: item.keepUpright,
        noRotation: item.noRotation,
        nonStackable: item.nonStackable,
        fragile: item.fragile,
        maxStackWeightKg: item.maxStackWeightKg,
        loadOrder: stepCounter++,
        rotationLabel: best.ori.label,
      };
      workState.placed.push(box);
      workState.currentWeight += item.weightKg;
      workState.points = workState.points.filter((pt) => {
        const swallowed =
          pt.x >= box.x - EPS &&
          pt.x < box.x + box.dx - EPS &&
          pt.y >= box.y - EPS &&
          pt.y < box.y + box.dy - EPS &&
          pt.z >= box.z - EPS &&
          pt.z < box.z + box.dz - EPS;
        if (swallowed) {
          pointKeys.delete(`${Math.round(pt.x * 2)}|${Math.round(pt.y * 2)}|${Math.round(pt.z * 2)}`);
          return false;
        }
        return true;
      });
      addExtremePoints(workState, pointKeys, box, c, minX, container);
    } else {
      reasons.set(instanceId, lastFailReason);
      remaining.push(entry);
    }
  }

  // Re-number loadOrder bottom-up back-to-front so playback reflects real crew loading sequence
  workState.placed.sort((a, b) => a.x - b.x || a.y - b.y || a.z - b.z);
  for (let i = 0; i < workState.placed.length; i++) {
    workState.placed[i].loadOrder = i + 1;
  }

  return {
    load: buildContainerLoad(containerIndex, container, workState.placed, partitionWalls, c),
    remaining,
    reasons,
  };
}

const STRATEGIES: {
  id: SortStrategy;
  style: PlacementStyle;
  reserveTop?: boolean;
  skuSlab?: boolean;
  nonStackFirst?: boolean;
  label: string;
}[] = [
  { id: 'volume', style: 'wall', label: 'Volume-First Wall Packing' },
  { id: 'baseArea', style: 'layer', label: 'Base-Area Uniform Decks' },
  { id: 'volume', style: 'layer', reserveTop: true, label: 'Top-Load Headroom Reservation' },
  { id: 'volume', style: 'layer', skuSlab: true, reserveTop: true, label: 'SKU-Block Flat Decks' },
  {
    id: 'volume',
    style: 'layer',
    skuSlab: true,
    reserveTop: true,
    nonStackFirst: true,
    label: 'SKU-Block Top-Load Optimized',
  },
  { id: 'volume', style: 'layer', skuSlab: true, label: 'SKU-Block Full Height' },
  { id: 'maxDim', style: 'wall', label: 'Longest-Edge First' },
  { id: 'weightFirst', style: 'layer', reserveTop: true, label: 'Heavy-Base Stability' },
];

export function optimizeLoad(
  cargoItems: CargoItem[],
  container: ContainerSpec,
  options: PackOptions,
): PackResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const expanded: ExpandedItem[] = [];
  for (const item of cargoItems) {
    const qty = Math.max(0, Math.round(item.quantity));
    for (let i = 0; i < qty; i++) {
      expanded.push({ instanceId: `${item.id}#${i + 1}`, item });
    }
  }

  const totalItems = expanded.length;
  const totalWeightKg = expanded.reduce((s, e) => s + e.item.weightKg, 0);
  const totalVolumeM3 =
    expanded.reduce((s, e) => s + e.item.length * e.item.width * e.item.height, 0) / 1_000_000;

  if (totalItems === 0) {
    const emptyLoad = buildContainerLoad(0, container, [], [], options.clearanceCm);
    return {
      loads: [emptyLoad],
      unpacked: [],
      totalItems: 0,
      totalPacked: 0,
      totalWeightKg: 0,
      totalVolumeM3: 0,
      overallVolumeUtilPct: 0,
      strategyUsed: 'Volume-First Wall Packing',
      computeTimeMs: 0,
      comparison: {
        naiveVolumeUtilPct: 0,
        naivePackedCount: 0,
        naiveContainerCount: 0,
        extraItemsFit: 0,
        volumeGainPct: 0,
        containersSaved: 0,
        estimatedSavings: 0,
      },
    };
  }

  const maxNonStackHeight = cargoItems.reduce((mx, it) => {
    if (!it.nonStackable || it.quantity <= 0) return mx;
    const minH = it.keepUpright || it.noRotation
      ? it.height
      : Math.min(it.length, it.width, it.height);
    return Math.max(mx, minH);
  }, 0);
  const hasTopReservation =
    maxNonStackHeight > 0 && !options.strictPriorityWall && !options.noCrossGroupStacking;
  const cappedReserve = Math.min(maxNonStackHeight + 0.5, container.height * 0.45);

  // Run multi-strategy portfolio (wall-first + layer-first + headroom reservation)
  const candidatePool = hasTopReservation
    ? STRATEGIES
    : STRATEGIES.filter((s) => !s.reserveTop);
  const activeStrategies =
    options.mode === 'balanced'
      ? candidatePool
      : options.mode === 'lifo-priority'
        ? candidatePool.filter((s) => s.style === 'wall' || s.skuSlab)
        : candidatePool.slice(0, hasTopReservation ? 6 : 4);

  let chosenStrategy = activeStrategies[0];
  let bestLoads: ContainerLoad[] = [];
  let bestRemaining: ExpandedItem[] = expanded;
  let bestReasons = new Map<string, string>();
  let bestRank = -Infinity;

  const maxContainers = options.autoSpill ? 12 : 1;

  for (const strat of activeStrategies) {
    const loads: ContainerLoad[] = [];
    let rem = expanded;
    let lastReasons = new Map<string, string>();

    for (let ci = 0; ci < maxContainers && rem.length > 0; ci++) {
      const remHasNonStack = rem.some((e) => e.item.nonStackable);
      const reserve = strat.reserveTop && remHasNonStack ? cappedReserve : 0;
      const attempt = strat.skuSlab
        ? packSkuBlocks(rem, container, options, ci, reserve, Boolean(strat.nonStackFirst))
        : packSingleContainer(rem, container, options, strat.id, strat.style, ci, reserve);
      if (attempt.load.placed.length === 0) {
        lastReasons = attempt.reasons;
        break;
      }
      loads.push(attempt.load);
      rem = attempt.remaining;
      lastReasons = attempt.reasons;
    }

    if (loads.length === 0) {
      lastReasons = strat.skuSlab
        ? packSkuBlocks(rem, container, options, 0, 0, Boolean(strat.nonStackFirst)).reasons
        : packSingleContainer(rem, container, options, strat.id, strat.style, 0, 0).reasons;
    }

    const packedCount = loads.reduce((s, l) => s + l.placed.length, 0);
    const firstUtil = loads[0]?.volumeUtilPct ?? 0;
    const cogPenalty =
      options.mode === 'balanced' && loads[0]
        ? Math.abs(loads[0].axleReport.cogXNorm - 0.5) * 40 +
          Math.abs(loads[0].axleReport.cogZNorm - 0.5) * 35
        : Math.abs((loads[0]?.axleReport.cogZNorm ?? 0.5) - 0.5) * 5;
    const containerPenalty = loads.length * 1000;
    const issuePenalty = loads.reduce((s, l) => s + l.issues.length, 0) * 500;

    const rank = packedCount * 2000 - containerPenalty + firstUtil * 10 - cogPenalty - issuePenalty;

    if (rank > bestRank) {
      bestRank = rank;
      chosenStrategy = strat;
      bestLoads = loads;
      bestRemaining = rem;
      bestReasons = lastReasons;
    }
  }

  if (bestLoads.length === 0) {
    bestLoads = [buildContainerLoad(0, container, [], [], options.clearanceCm)];
  }

  const totalPacked = bestLoads.reduce((s, l) => s + l.placed.length, 0);
  const sumUsedVol = bestLoads.reduce((s, l) => s + l.volumeUsedM3, 0);
  const sumContainerVol = bestLoads.reduce((s, l) => s + l.containerVolumeM3, 0);
  const overallVolumeUtilPct = sumContainerVol > 0 ? (sumUsedVol / sumContainerVol) * 100 : 0;

  // Honest baseline comparison (naive sequential packing without rotation search)
  const naive = naivePack(expanded, container, options.clearanceCm);
  const containersSaved = options.autoSpill
    ? Math.max(0, naive.containerCount - bestLoads.length)
    : 0;
  const volumeGainPct = (bestLoads[0]?.volumeUtilPct ?? 0) - naive.firstVolumeUtilPct;

  // Single-container extra-items comparison vs naive first container
  const firstPackedCount = bestLoads[0]?.placed.length ?? 0;
  const naiveFirstCapped = Math.min(naive.packed, totalItems);
  const extraItemsFit = options.autoSpill
    ? Math.max(0, totalPacked - naiveFirstCapped)
    : Math.max(0, firstPackedCount - (naive.containerCount === 1 ? naive.packed : Math.round((naive.firstVolumeUtilPct / Math.max(0.1, bestLoads[0]?.volumeUtilPct || 1)) * firstPackedCount)));

  const comparison: NaiveComparison = {
    naiveVolumeUtilPct: naive.firstVolumeUtilPct,
    naivePackedCount: naive.packed,
    naiveContainerCount: naive.containerCount,
    extraItemsFit,
    volumeGainPct,
    containersSaved,
    estimatedSavings: containersSaved * options.freightCostPerLoad,
  };

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    loads: bestLoads,
    unpacked: summarizeUnpacked(bestRemaining, bestReasons),
    totalItems,
    totalPacked,
    totalWeightKg,
    totalVolumeM3,
    overallVolumeUtilPct,
    strategyUsed: chosenStrategy.label,
    computeTimeMs: Math.max(0.1, t1 - t0),
    comparison,
  };
}

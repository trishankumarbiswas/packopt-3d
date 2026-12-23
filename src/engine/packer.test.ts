import { describe, expect, it } from 'vitest';
import {
  boxesOverlap,
  calculateAxleWeights,
  optimizeLoad,
  validateLoad,
  validatePlacement,
} from './packer';
import { parseCargoCsv, exportCargoManifestCsv, generateSampleCargoCsv } from './csv';
import { DEMO_SCENARIOS, getContainerById } from '../data/presets';
import type { CargoItem, PackOptions } from '../types';

const defaultOpts: PackOptions = {
  mode: 'max-volume',
  autoSpill: true,
  strictPriorityWall: false,
  noCrossGroupStacking: false,
  clearanceCm: 0,
  freightCostPerLoad: 145000,
  minSupportRatio: 0.65,
};

describe('PackOpt 3D packing solver', () => {
  for (const scenario of DEMO_SCENARIOS) {
    it(`packs demo scenario "${scenario.name}" with zero validation issues`, () => {
      const container = getContainerById(scenario.containerId);
      const res = optimizeLoad(scenario.items, container, {
        ...defaultOpts,
        freightCostPerLoad: scenario.freightCostInr,
      });

      expect(res.totalPacked).toBeGreaterThan(0);
      expect(res.totalPacked).toBe(res.totalItems);
      expect(res.unpacked).toHaveLength(0);
      expect(res.loads).toHaveLength(1);
      expect(res.comparison.volumeGainPct).toBeGreaterThanOrEqual(-0.05);

      for (const load of res.loads) {
        expect(load.issues).toEqual([]);
        expect(load.weightUsedKg).toBeLessThanOrEqual(container.maxPayloadKg + 1e-3);
        // Double-check every pair manually for overlap
        for (let i = 0; i < load.placed.length; i++) {
          for (let j = i + 1; j < load.placed.length; j++) {
            expect(boxesOverlap(load.placed[i], load.placed[j], 0)).toBe(false);
          }
        }
      }
    });
  }

  it('strictly enforces non-stackable constraint', () => {
    const container = getContainerById('iso-20ft');
    const items: CargoItem[] = [
      {
        id: 'ns',
        sku: 'NS-1',
        name: 'Fragile Top-Only',
        length: 120,
        width: 100,
        height: 60,
        weightKg: 30,
        quantity: 6,
        color: '#DC2626',
        priority: 1,
        keepUpright: true,
        noRotation: false,
        nonStackable: true,
        fragile: true,
      },
      {
        id: 'reg',
        sku: 'REG-1',
        name: 'Heavy Box',
        length: 60,
        width: 50,
        height: 50,
        weightKg: 80,
        quantity: 12,
        color: '#2563EB',
        priority: 1,
        keepUpright: false,
        noRotation: false,
        nonStackable: false,
        fragile: false,
      },
    ];
    const res = optimizeLoad(items, container, defaultOpts);
    const load = res.loads[0];
    expect(validateLoad(load.placed, container)).toEqual([]);

    const nonStackBoxes = load.placed.filter((b) => b.nonStackable);
    for (const ns of nonStackBoxes) {
      for (const other of load.placed) {
        if (other.instanceId === ns.instanceId) continue;
        const overlapXZ =
          other.x < ns.x + ns.dx - 1e-3 &&
          other.x + other.dx > ns.x + 1e-3 &&
          other.z < ns.z + ns.dz - 1e-3 &&
          other.z + other.dz > ns.z + 1e-3;
        if (overlapXZ) {
          expect(other.y + other.dy).toBeLessThanOrEqual(ns.y + 1e-3);
        }
      }
    }
  });

  it('respects keepUpright and noRotation flags', () => {
    const container = getContainerById('in-14ft');
    const items: CargoItem[] = [
      {
        id: 'up',
        sku: 'UP-1',
        name: 'Upright Drum',
        length: 90,
        width: 50,
        height: 70,
        weightKg: 40,
        quantity: 4,
        color: '#059669',
        priority: 1,
        keepUpright: true,
        noRotation: false,
        nonStackable: false,
        fragile: false,
      },
      {
        id: 'fix',
        sku: 'FIX-1',
        name: 'Fixed Beam',
        length: 120,
        width: 40,
        height: 30,
        weightKg: 25,
        quantity: 4,
        color: '#4F46E5',
        priority: 1,
        keepUpright: false,
        noRotation: true,
        nonStackable: false,
        fragile: false,
      },
    ];
    const res = optimizeLoad(items, container, defaultOpts);
    for (const b of res.loads[0].placed) {
      if (b.sku === 'UP-1') {
        expect(b.dy).toBe(70);
      }
      if (b.sku === 'FIX-1') {
        expect(b.dx).toBe(120);
        expect(b.dy).toBe(30);
        expect(b.dz).toBe(40);
      }
    }
  });

  it('enforces virtual partition wall between priority groups', () => {
    const container = getContainerById('iso-20ft');
    const items: CargoItem[] = [
      {
        id: 'g1',
        sku: 'G1',
        name: 'Stop 1',
        length: 80,
        width: 80,
        height: 80,
        weightKg: 50,
        quantity: 6,
        color: '#2563EB',
        priority: 1,
        keepUpright: true,
        noRotation: false,
        nonStackable: false,
        fragile: false,
      },
      {
        id: 'g2',
        sku: 'G2',
        name: 'Stop 2',
        length: 70,
        width: 70,
        height: 70,
        weightKg: 40,
        quantity: 6,
        color: '#D97706',
        priority: 2,
        keepUpright: true,
        noRotation: false,
        nonStackable: false,
        fragile: false,
      },
    ];
    const res = optimizeLoad(items, container, {
      ...defaultOpts,
      strictPriorityWall: true,
      noCrossGroupStacking: true,
      mode: 'lifo-priority',
    });
    const load = res.loads[0];
    expect(load.partitionWalls.length).toBeGreaterThanOrEqual(1);
    const wallX = load.partitionWalls[0].x;
    for (const b of load.placed) {
      if (b.priority === 1) expect(b.x + b.dx).toBeLessThanOrEqual(wallX + 0.1);
      if (b.priority === 2) expect(b.x).toBeGreaterThanOrEqual(wallX - 0.1);
    }
  });

  it('flags oversized items cleanly instead of crashing', () => {
    const container = getContainerById('in-tata-ace');
    const items: CargoItem[] = [
      {
        id: 'big',
        sku: 'BIG-1',
        name: 'Huge Steel Frame',
        length: 400,
        width: 200,
        height: 200,
        weightKg: 500,
        quantity: 1,
        color: '#DC2626',
        priority: 1,
        keepUpright: true,
        noRotation: false,
        nonStackable: false,
        fragile: false,
      },
    ];
    const res = optimizeLoad(items, container, defaultOpts);
    expect(res.totalPacked).toBe(0);
    expect(res.unpacked).toHaveLength(1);
    expect(res.unpacked[0].reason.toLowerCase()).toContain('oversized');
  });

  it('spills to multiple containers when payload exceeds single truck limit', () => {
    const container = getContainerById('in-tata-ace'); // 750 kg max
    const items: CargoItem[] = [
      {
        id: 'h',
        sku: 'HVY-1',
        name: 'Heavy Crate',
        length: 50,
        width: 50,
        height: 40,
        weightKg: 300,
        quantity: 4, // 1200 kg total -> requires at least 2 trucks
        color: '#2563EB',
        priority: 1,
        keepUpright: true,
        noRotation: false,
        nonStackable: false,
        fragile: false,
      },
    ];
    const res = optimizeLoad(items, container, { ...defaultOpts, autoSpill: true });
    expect(res.loads.length).toBe(2);
    expect(res.totalPacked).toBe(4);
    for (const l of res.loads) {
      expect(l.weightUsedKg).toBeLessThanOrEqual(750);
    }
  });

  it('computes exact static-equilibrium axle loads', () => {
    const container = getContainerById('in-32mxl');
    const { frontAxleX, rearAxleX } = container.axleConfig;
    const midX = (frontAxleX + rearAxleX) / 2;

    const balancedReport = calculateAxleWeights(
      [
        {
          instanceId: 'b1',
          itemId: 'i1',
          sku: 'TEST',
          name: 'Centered',
          color: '#000',
          priority: 1,
          x: midX - 50,
          y: 0,
          z: container.width / 2 - 50,
          dx: 100,
          dy: 50,
          dz: 100,
          weightKg: 1000,
          keepUpright: true,
          noRotation: false,
          nonStackable: false,
          fragile: false,
          loadOrder: 1,
          rotationLabel: '0°',
        },
      ],
      container,
    );
    expect(balancedReport.frontKg).toBeCloseTo(500, 1);
    expect(balancedReport.rearKg).toBeCloseTo(500, 1);
    expect(balancedReport.leftPct).toBeCloseTo(50, 1);
    expect(balancedReport.status).toBe('balanced');

    const frontOnly = calculateAxleWeights(
      [
        {
          instanceId: 'b2',
          itemId: 'i2',
          sku: 'F',
          name: 'Front',
          color: '#000',
          priority: 1,
          x: frontAxleX - 25,
          y: 0,
          z: container.width / 2 - 25,
          dx: 50,
          dy: 50,
          dz: 50,
          weightKg: 1000,
          keepUpright: true,
          noRotation: false,
          nonStackable: false,
          fragile: false,
          loadOrder: 1,
          rotationLabel: '0°',
        },
      ],
      container,
    );
    expect(frontOnly.frontKg).toBeCloseTo(1000, 1);
    expect(frontOnly.rearKg).toBeCloseTo(0, 1);
  });

  it('detects manual edit overlap, bounds, and floating issues', () => {
    const container = getContainerById('iso-20ft');
    const base = {
      itemId: 'i1',
      sku: 'A',
      name: 'Box',
      color: '#2563EB',
      priority: 1,
      dx: 100,
      dy: 50,
      dz: 100,
      weightKg: 50,
      keepUpright: true,
      noRotation: false,
      nonStackable: false,
      fragile: false,
      loadOrder: 1,
      rotationLabel: '0°',
    };
    const b1 = { ...base, instanceId: '1', x: 0, y: 0, z: 0 };
    const bOverlap = { ...base, instanceId: '2', sku: 'B', x: 50, y: 0, z: 0 };
    const bFloat = { ...base, instanceId: '3', sku: 'C', x: 250, y: 80, z: 0 };
    const bOut = { ...base, instanceId: '4', sku: 'D', x: 550, y: 0, z: 0 };

    expect(validatePlacement(bOverlap, [b1, bOverlap], container).some((i) => i.type === 'overlap')).toBe(true);
    expect(validatePlacement(bFloat, [b1, bFloat], container).some((i) => i.type === 'floating')).toBe(true);
    expect(validatePlacement(bOut, [b1, bOut], container).some((i) => i.type === 'bounds')).toBe(true);
  });

  it('round-trips CSV manifest import and export cleanly', () => {
    const sample = generateSampleCargoCsv();
    const parsed = parseCargoCsv(sample);
    expect(parsed.errors).toEqual([]);
    expect(parsed.items.length).toBe(5);
    expect(parsed.items[3].nonStackable).toBe(true);
    expect(parsed.items[2].fragile).toBe(true);

    const exported = exportCargoManifestCsv(parsed.items);
    const reparsed = parseCargoCsv(exported);
    expect(reparsed.errors).toEqual([]);
    expect(reparsed.items.length).toBe(5);
    expect(reparsed.items[0].sku).toBe('EXP-101');
  });
});

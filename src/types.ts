export type UnitSystem = 'metric' | 'imperial';
export type CurrencyCode = 'INR' | 'USD';

export type ContainerCategory = 'iso' | 'india-truck' | 'india-rail' | 'pallet' | 'custom';

export type OptimizationMode = 'max-volume' | 'balanced' | 'lifo-priority';

export interface AxleConfig {
  /** Distance from interior front wall (x = 0) to front axle centerline, in cm */
  frontAxleX: number;
  /** Distance from interior front wall (x = 0) to rear axle centerline, in cm */
  rearAxleX: number;
  /** Maximum permitted cargo weight share on front axle, in kg */
  maxFrontKg: number;
  /** Maximum permitted cargo weight share on rear axle, in kg */
  maxRearKg: number;
  /** Label for front/rear (e.g., "Front Axle" / "Rear Tandem") */
  frontLabel: string;
  rearLabel: string;
}

export interface ContainerSpec {
  id: string;
  name: string;
  shortName: string;
  category: ContainerCategory;
  /** Interior length along X (front wall 0 -> rear door L), cm */
  length: number;
  /** Interior width along Z (left wall 0 -> right wall W), cm */
  width: number;
  /** Interior height along Y (floor 0 -> ceiling H), cm */
  height: number;
  /** Maximum cargo payload in kg */
  maxPayloadKg: number;
  /** Empty tare weight in kg (informational) */
  tareWeightKg?: number;
  /** Typical freight cost per unit load in INR (used if user doesn't override) */
  defaultFreightInr: number;
  /** Axle configuration for static equilibrium weight distribution */
  axleConfig: AxleConfig;
  notes?: string;
}

export interface CargoItem {
  id: string;
  name: string;
  sku: string;
  length: number; // cm
  width: number;  // cm
  height: number; // cm
  weightKg: number;
  quantity: number;
  color: string;
  /** Priority / Stop group: 1 = loaded first (deep/back), higher = loaded last (near door / unloaded first) */
  priority: number;
  /** Allow only horizontal (yaw) rotation so height stays vertical */
  keepUpright: boolean;
  /** Disallow any rotation */
  noRotation: boolean;
  /** Nothing may be placed on top of this box */
  nonStackable: boolean;
  /** Mark fragile (reduces max load allowed on top and stamps fragile icon) */
  fragile: boolean;
  /** Maximum weight (kg) permitted directly above this box (undefined = unlimited unless fragile/nonStackable) */
  maxStackWeightKg?: number;
  visible?: boolean;
}

export interface PlacedBox {
  instanceId: string;
  itemId: string;
  sku: string;
  name: string;
  color: string;
  priority: number;
  /** Minimum corner coordinates inside container, cm */
  x: number;
  y: number;
  z: number;
  /** Placed (rotated) dimensions along X (length), Y (height), Z (width), cm */
  dx: number;
  dy: number;
  dz: number;
  weightKg: number;
  keepUpright: boolean;
  noRotation: boolean;
  nonStackable: boolean;
  fragile: boolean;
  maxStackWeightKg?: number;
  /** 1-based step in loading order */
  loadOrder: number;
  /** Original orientation tag */
  rotationLabel: string;
}

export interface UnpackedItemSummary {
  itemId: string;
  sku: string;
  name: string;
  color: string;
  quantity: number;
  reason: string;
}

export interface ValidationIssue {
  instanceId: string;
  type: 'overlap' | 'bounds' | 'floating' | 'non-stackable' | 'overweight-stack' | 'payload';
  message: string;
}

export interface AxleReport {
  totalWeightKg: number;
  cogX: number; // cm from front wall
  cogY: number; // cm from floor
  cogZ: number; // cm from left wall
  cogXNorm: number; // 0..1
  cogZNorm: number; // 0..1
  frontKg: number;
  rearKg: number;
  frontPct: number;
  rearPct: number;
  maxFrontKg: number;
  maxRearKg: number;
  leftPct: number;
  rightPct: number;
  frontOverload: boolean;
  rearOverload: boolean;
  lateralWarning: boolean;
  status: 'balanced' | 'warning' | 'overload';
}

export interface PartitionWall {
  afterPriority: number;
  x: number; // cm from front wall
}

export interface ContainerLoad {
  index: number;
  container: ContainerSpec;
  placed: PlacedBox[];
  partitionWalls: PartitionWall[];
  volumeUsedM3: number;
  containerVolumeM3: number;
  volumeUtilPct: number;
  weightUsedKg: number;
  weightUtilPct: number;
  volumetricWeightAirKg: number; // divisor 5000 (cm³ -> kg)
  volumetricWeightRoadKg: number; // divisor 6000
  chargeableWeightKg: number;
  axleReport: AxleReport;
  issues: ValidationIssue[];
}

export interface PackOptions {
  mode: OptimizationMode;
  autoSpill: boolean;
  strictPriorityWall: boolean;
  noCrossGroupStacking: boolean;
  clearanceCm: number;
  freightCostPerLoad: number;
  minSupportRatio: number; // 0.65 default
}

export interface NaiveComparison {
  naiveVolumeUtilPct: number;
  naivePackedCount: number;
  naiveContainerCount: number;
  extraItemsFit: number;
  volumeGainPct: number;
  containersSaved: number;
  estimatedSavings: number;
}

export interface PackResult {
  loads: ContainerLoad[];
  unpacked: UnpackedItemSummary[];
  totalItems: number;
  totalPacked: number;
  totalWeightKg: number;
  totalVolumeM3: number;
  overallVolumeUtilPct: number;
  strategyUsed: string;
  computeTimeMs: number;
  comparison: NaiveComparison;
}

export interface DemoScenario {
  id: string;
  name: string;
  subtitle: string;
  containerId: string;
  freightCostInr: number;
  items: CargoItem[];
}

import type { CurrencyCode, UnitSystem } from '../types';

export const CM_PER_INCH = 2.54;
export const LB_PER_KG = 2.20462262;
export const USD_TO_INR_APPROX = 86;

export function cmToDisplay(cm: number, unit: UnitSystem, decimals = 1): string {
  const val = unit === 'metric' ? cm : cm / CM_PER_INCH;
  return val.toFixed(decimals);
}

export function cmToUnitNum(cm: number, unit: UnitSystem): number {
  const raw = unit === 'metric' ? cm : cm / CM_PER_INCH;
  return Math.round(raw * 10) / 10;
}

export function unitNumToCm(val: number, unit: UnitSystem): number {
  return unit === 'metric' ? val : val * CM_PER_INCH;
}

export function kgToDisplay(kg: number, unit: UnitSystem, decimals = 1): string {
  const val = unit === 'metric' ? kg : kg * LB_PER_KG;
  return val.toFixed(decimals);
}

export function kgToUnitNum(kg: number, unit: UnitSystem): number {
  const raw = unit === 'metric' ? kg : kg * LB_PER_KG;
  return Math.round(raw * 10) / 10;
}

export function unitNumToKg(val: number, unit: UnitSystem): number {
  return unit === 'metric' ? val : val / LB_PER_KG;
}

export function dimUnitLabel(unit: UnitSystem): string {
  return unit === 'metric' ? 'cm' : 'in';
}

export function weightUnitLabel(unit: UnitSystem): string {
  return unit === 'metric' ? 'kg' : 'lb';
}

export function volToDisplay(m3: number, unit: UnitSystem): string {
  if (unit === 'metric') {
    return `${m3.toFixed(2)} m³`;
  }
  return `${(m3 * 35.3146667).toFixed(1)} ft³`;
}

export function formatMoney(amountInBase: number, currency: CurrencyCode): string {
  const symbol = currency === 'INR' ? '₹' : '$';
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  return `${symbol}${Math.round(amountInBase).toLocaleString(locale)}`;
}

export function formatDims(l: number, w: number, h: number, unit: UnitSystem): string {
  return `${cmToDisplay(l, unit, 0)} × ${cmToDisplay(w, unit, 0)} × ${cmToDisplay(h, unit, 0)} ${dimUnitLabel(unit)}`;
}

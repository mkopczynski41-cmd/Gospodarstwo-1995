import type { Direction } from './types';

export function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}

export function hash(x: number, y: number, s: number): number {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 982451653);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function fmtMoney(v: number): string {
  return v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' PLN';
}

export function fmtKg(v: number): string {
  return Math.round(v).toLocaleString('pl-PL') + ' kg';
}

export function fmtPrice(v: number): string {
  return v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function zag(n: number): string {
  return n === 1
    ? 'zagon'
    : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)
      ? 'zagony'
      : 'zagonów';
}

export function rotOffset(dir: Direction, ox: number, oy: number): [number, number] {
  if (dir === 'right') return [-oy, ox];
  if (dir === 'down') return [-ox, -oy];
  if (dir === 'left') return [oy, -ox];
  return [ox, oy];
}

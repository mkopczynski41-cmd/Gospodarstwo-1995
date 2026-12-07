import { CONFIG, LAYOUT, TS } from './config';
import { currentFieldTile, dust } from './engine';
import { workDefFor } from './state';
import type { Direction, ServiceJob } from './types';
import { clamp } from './utils';

export { currentFieldTile, dust };

export function workDefForSafe(vid: string) {
  return workDefFor(vid);
}

export function serviceVehiclePosHelper(job: ServiceJob): { x: number; y: number; dir: Direction } | null {
  const f = LAYOUT.fields[job.fid];
  if (job.t < 0 && job.i === 0) return null;
  const def = CONFIG.SERVICES[job.kind];
  const a = job.tiles[Math.min(job.i, job.tiles.length - 1)];
  const bIdx = job.tiles[Math.min(job.i + 1, job.tiles.length - 1)];
  const p = clamp(job.t / def.daysPerTile, 0, 1);
  const ax = f.x + (a % f.w) + 0.5;
  const ay = f.y + Math.floor(a / f.w) + 0.5;
  const bx = f.x + (bIdx % f.w) + 0.5;
  const by = f.y + Math.floor(bIdx / f.w) + 0.5;
  const dx = bx - ax;
  const dy = by - ay;
  const dir: Direction =
    Math.abs(dx) >= Math.abs(dy)
      ? dx > 0
        ? 'right'
        : dx < 0
          ? 'left'
          : 'down'
      : dy > 0
        ? 'down'
        : 'up';
  return { x: (ax + dx * p) * TS, y: (ay + dy * p) * TS, dir };
}

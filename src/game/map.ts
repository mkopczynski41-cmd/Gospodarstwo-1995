import { COLS, CONFIG, LAYOUT, ROWS, TILE, TS } from './config';
import { GAME_STATE } from './state';
import type { BuildingLayout, Rect } from './types';
import { hash } from './utils';

export interface StaticMap {
  tile: Uint8Array;
  field: Int16Array;
  fieldIdx: Int16Array;
  zone: Array<string | null>;
  building: Array<BuildingLayout | null>;
}

export function buildMap(): StaticMap {
  const n = COLS * ROWS;
  const m: StaticMap = {
    tile: new Uint8Array(n),
    field: new Int16Array(n).fill(-1),
    fieldIdx: new Int16Array(n).fill(-1),
    zone: new Array<string | null>(n).fill(null),
    building: new Array<BuildingLayout | null>(n).fill(null),
  };
  const inb = (x: number, y: number) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
  const set = (x: number, y: number, t: number) => {
    if (inb(x, y)) m.tile[y * COLS + x] = t;
  };
  const fillRect = (r: Rect, t: number) => {
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) set(x, y, t);
    }
  };

  fillRect(LAYOUT.yard, TILE.YARD);
  LAYOUT.plazas.forEach((p) => fillRect(p, TILE.YARD));
  LAYOUT.roads.forEach((r) => fillRect(r, TILE.ROAD));
  LAYOUT.water.forEach((r) => fillRect(r, TILE.WATER));
  LAYOUT.fields.forEach((f, fi) => {
    for (let y = f.y; y < f.y + f.h; y++) {
      for (let x = f.x; x < f.x + f.w; x++) {
        const i = y * COLS + x;
        m.tile[i] = TILE.FIELD;
        m.field[i] = fi;
        m.fieldIdx[i] = (y - f.y) * f.w + (x - f.x);
      }
    }
  });
  LAYOUT.buildings.forEach((b) => {
    for (let y = b.y; y < b.y + b.h; y++) {
      for (let x = b.x; x < b.x + b.w; x++) {
        set(x, y, TILE.BUILD);
        m.building[y * COLS + x] = b;
      }
    }
    if (b.zone) {
      for (let y = b.zone.y; y < b.zone.y + b.zone.h; y++) {
        for (let x = b.zone.x; x < b.zone.x + b.zone.w; x++) {
          m.zone[y * COLS + x] = b.id;
        }
      }
    }
  });
  for (let x = 0; x < COLS; x++) {
    set(x, 0, TILE.TREE);
    set(x, ROWS - 1, TILE.TREE);
  }
  for (let y = 0; y < ROWS; y++) {
    set(0, y, TILE.TREE);
    set(COLS - 1, y, TILE.TREE);
  }
  LAYOUT.forests.forEach((f) => {
    for (let y = f.y; y < f.y + f.h; y++) {
      for (let x = f.x; x < f.x + f.w; x++) {
        if (inb(x, y) && m.tile[y * COLS + x] === TILE.GRASS && hash(x, y, 77) < f.d) {
          set(x, y, TILE.TREE);
        }
      }
    }
  });
  LAYOUT.trees.forEach(([x, y]) => {
    if (inb(x, y) && m.tile[y * COLS + x] === TILE.GRASS) set(x, y, TILE.TREE);
  });
  for (let y = 1; y < ROWS - 1; y++) {
    if (y !== 28 && y !== 29 && y !== CONFIG.SECTOR_Y_BORDER && y !== 58 && y !== 59) set(CONFIG.PGR_BORDER_X, y, TILE.TREE);
  }
  for (let x = 1; x < COLS - 1; x++) {
    if (x !== 29 && x !== 30 && x !== 83 && x !== 84) set(x, CONFIG.SECTOR_Y_BORDER, TILE.TREE);
  }
  return m;
}

export const MAP = buildMap();

export function tileIndexAt(px: number, py: number): number {
  const tx = Math.floor(px / TS);
  const ty = Math.floor(py / TS);
  if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return -1;
  return ty * COLS + tx;
}

export function isSolidTile(tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return true;
  if (!GAME_STATE.przetworniaOdblokowana && tx < CONFIG.PGR_BORDER_X && ty >= CONFIG.SECTOR_Y_BORDER) return true;
  if (!GAME_STATE.pgrOdblokowany && tx >= CONFIG.PGR_BORDER_X) return true;
  if (!GAME_STATE.bazaHodowlanaOdblokowana && tx >= CONFIG.PGR_BORDER_X && ty >= CONFIG.SECTOR_Y_BORDER) return true;
  const t = MAP.tile[ty * COLS + tx];
  return t === TILE.BUILD || t === TILE.TREE || t === TILE.WATER;
}

export function collides(x: number, y: number, hb: number): boolean {
  const h = hb / 2;
  return (
    isSolidTile(Math.floor((x - h) / TS), Math.floor((y - h) / TS)) ||
    isSolidTile(Math.floor((x + h - 0.01) / TS), Math.floor((y - h) / TS)) ||
    isSolidTile(Math.floor((x - h) / TS), Math.floor((y + h - 0.01) / TS)) ||
    isSolidTile(Math.floor((x + h - 0.01) / TS), Math.floor((y + h - 0.01) / TS))
  );
}

import { DIRS, ST, TS } from './config';
import type { CargoId, Direction, FieldTile, SeasonId } from './types';
import { clamp, hash } from './utils';

/* =====================================================================
   3. SPRITES / RENDER_ASSETS — proceduralny pixel-art.
      Każda funkcja rysuje jeden obiekt; żeby przejść na PNG,
      podmień ciało funkcji na ctx.drawImage(atlas, ...).
   ===================================================================== */
export const PAL = {
  grass: ['#55662c', '#4d5d27', '#5f7133', '#4a5a25'],
  grassHi: '#70833f',
  grassDk: '#3c4a1b',
  flowerY: '#d8c24a',
  flowerW: '#e8e2c8',
  road: ['#9a8460', '#917b57', '#a08a64'],
  roadRut: '#7a6646',
  pebble: '#b9a684',
  yard: ['#857a63', '#7c725c', '#8a7f67'],
  gravel: '#a39a85',
  gravelDk: '#665d4b',
  water: '#3b5d78',
  waterDk: '#2e4a61',
  waterHi: '#6d93ad',
  reed: '#6b7a34',
  fallow: ['#8a8243', '#82793e', '#90884a'],
  stubble: '#b9a95a',
  weed: '#5e6a2c',
  soil: '#5a3d27',
  soilDk: '#432c1b',
  soilHi: '#74533a',
  seed: '#cdb98a',
  wheatG: '#86a03d',
  wheatGd: '#62792b',
  wheatR: '#d2ad48',
  wheatRd: '#9c7c2a',
  wheatRh: '#ecd27a',
  potG: '#467536',
  potGd: '#2c4e20',
  potR: '#8f8a3e',
  potRd: '#6b6530',
  potato: '#c9a76a',
  treeDk: '#26381a',
  tree: '#36502a',
  treeHi: '#557535',
  trunk: '#4a3423',
  apple: '#b8352a',
  barn: '#8b3a2a',
  barnDk: '#64281c',
  wood: '#b08a55',
  woodDk: '#7d6038',
  roof: '#9b9a8e',
  roofDk: '#7b7a70',
  roofHi: '#b6b5a8',
  moss: '#6d7a3a',
  concrete: '#a7a294',
  concreteDk: '#7e7a6e',
  concreteHi: '#c4bfb0',
  brick: '#9b4b33',
  mortar: '#b9a58c',
  metal: '#6f7b80',
  metalDk: '#4e575b',
  metalHi: '#93a0a5',
  tar: '#3d3a36',
  tarHi: '#56524b',
  red: '#b8352a',
  redDk: '#7d2219',
  redHi: '#d6553f',
  blue: '#3d5a80',
  blueDk: '#2a3f5c',
  blueHi: '#5b7ca4',
  green: '#4f6b3a',
  greenDk: '#36492a',
  greenHi: '#6b8a4c',
  ochre: '#c99a3a',
  cream: '#e3d8b4',
  black: '#1c1a16',
  glass: '#2f4255',
  glassHi: '#4f6a85',
  white: '#ece6d2',
  paper: '#e8e0c4',
  roofTile: '#9a4a2c',
  roofTileDk: '#7a3820',
  roofTileHi: '#b65c37',
  plaster: '#b8b0a0',
  plasterDk: '#958d7e',
  reel: '#d8b84a',
  reelDk: '#8a6f2a',
  shadow: 'rgba(0,0,0,0.28)',
} as const;

export function R(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, col: string): void {
  c.fillStyle = col;
  c.fillRect(x | 0, y | 0, w | 0, h | 0);
}

/* ---------- bitmapowa czcionka 3x5 ---------- */
const FONT: Record<string, string> = {
  A: '010101111101101',
  B: '110101110101110',
  C: '011100100100011',
  D: '110101101101110',
  E: '111100110100111',
  F: '111100110100100',
  G: '011100101101011',
  H: '101101111101101',
  I: '111010010010111',
  J: '001001001101010',
  K: '101101110101101',
  L: '100100100100111',
  M: '101111111101101',
  N: '110101101101101',
  O: '010101101101010',
  P: '110101110100100',
  Q: '010101101110011',
  R: '110101110101101',
  S: '011100010001110',
  T: '111010010010010',
  U: '101101101101111',
  V: '101101101101010',
  W: '101101111111101',
  X: '101101010101101',
  Y: '101101010010010',
  Z: '111001010100111',
  Ł: '100110100100111',
  '0': '111101101101111',
  '1': '010110010010111',
  '2': '110001010100111',
  '3': '110001010001110',
  '4': '101101111001001',
  '5': '111100110001110',
  '6': '011100111101111',
  '7': '111001010010010',
  '8': '111101111101111',
  '9': '111101111001110',
  '+': '000010111010000',
  '-': '000000111000000',
  '%': '101001010100101',
  ':': '000010000010000',
  '.': '000000000000010',
  ',': '000000000010100',
  '/': '001001010100100',
  '!': '010010010000010',
  '?': '110001010000010',
  '(': '010100100100010',
  ')': '010001001001010',
  ' ': '000000000000000',
  '|': '010010010010010',
  '×': '000101010101000',
};

const ACCENT: Record<string, [string, 'tail' | 'acute' | 'dot']> = {
  Ą: ['A', 'tail'],
  Ć: ['C', 'acute'],
  Ę: ['E', 'tail'],
  Ń: ['N', 'acute'],
  Ó: ['O', 'acute'],
  Ś: ['S', 'acute'],
  Ź: ['Z', 'acute'],
  Ż: ['Z', 'dot'],
};

export function textWidth(s: string): number {
  return String(s).length * 4 - 1;
}

export function drawText(
  c: CanvasRenderingContext2D,
  str: string,
  x: number,
  y: number,
  col: string,
  shadow: string | null,
): void {
  str = String(str).toUpperCase();
  if (shadow) drawText(c, str, x + 1, y + 1, shadow, null);
  c.fillStyle = col;
  let cx = x | 0;
  y = y | 0;
  for (const ch of str) {
    let g = FONT[ch];
    let acc: 'tail' | 'acute' | 'dot' | null = null;
    if (!g && ACCENT[ch]) {
      g = FONT[ACCENT[ch][0]];
      acc = ACCENT[ch][1];
    }
    if (!g) g = FONT['?'];
    for (let i = 0; i < 15; i++) {
      if (g.charCodeAt(i) === 49) c.fillRect(cx + (i % 3), y + ((i / 3) | 0), 1, 1);
    }
    if (acc === 'acute') c.fillRect(cx + 2, y - 1, 1, 1);
    else if (acc === 'dot') c.fillRect(cx + 1, y - 1, 1, 1);
    else if (acc === 'tail') c.fillRect(cx + 2, y + 5, 1, 1);
    cx += 4;
  }
}

export function drawPlate(
  c: CanvasRenderingContext2D,
  str: string,
  cx: number,
  y: number,
  ink?: string,
): void {
  const w = textWidth(str) + 4;
  const x = Math.round(cx - w / 2);
  R(c, x - 1, y - 2, w + 2, 10, PAL.black);
  R(c, x, y - 1, w, 8, '#2b2a22');
  drawText(c, str, x + 2, y + 1, ink || PAL.cream, null);
}

export type SpriteFrameSet = Record<Direction, HTMLCanvasElement[]>;

export const SPRITES = {
  /* ----- teren ----- */
  grass(c: CanvasRenderingContext2D, px: number, py: number, tx: number, ty: number, season: SeasonId = 'wiosna') {
    const winter = season === 'zima';
    const autumn = season === 'jesien';
    const basePal = winter
      ? ['#d9e4e9', '#cfdbe1', '#e4edf1', '#c7d4db']
      : autumn
        ? ['#66682c', '#5c5e25', '#736f32', '#555823']
        : PAL.grass;
    const hiCol = winter ? '#ffffff' : autumn ? '#96883e' : PAL.grassHi;
    const dkCol = winter ? '#aebec8' : autumn ? '#47491c' : PAL.grassDk;
    R(c, px, py, TS, TS, basePal[(hash(tx, ty, 1) * 4) | 0]);
    for (let i = 0; i < 7; i++) {
      const h = hash(tx, ty, 10 + i);
      R(
        c,
        px + ((h * 16) | 0),
        py + ((hash(tx, ty, 30 + i) * 15) | 0),
        1,
        h > 0.5 ? 2 : 1,
        h > 0.5 ? hiCol : dkCol,
      );
    }
    if (!winter && !autumn && hash(tx, ty, 5) > (season === 'wiosna' ? 0.78 : 0.86)) {
      R(
        c,
        px + ((hash(tx, ty, 6) * 14) | 0) + 1,
        py + ((hash(tx, ty, 7) * 14) | 0) + 1,
        1,
        1,
        hash(tx, ty, 8) > 0.5 ? PAL.flowerY : PAL.flowerW,
      );
    }
  },
  road(
    c: CanvasRenderingContext2D,
    px: number,
    py: number,
    tx: number,
    ty: number,
    horiz: boolean,
    vert: boolean,
    season: SeasonId = 'wiosna',
  ) {
    const winter = season === 'zima';
    const basePal = winter ? ['#b8c0c6', '#adb6bd', '#c2cacf'] : PAL.road;
    const rutCol = winter ? '#8c97a0' : PAL.roadRut;
    const midDk = winter ? '#dce5ea' : PAL.grassDk;
    const midHi = winter ? '#ffffff' : PAL.grassHi;
    R(c, px, py, TS, TS, basePal[(hash(tx, ty, 2) * 3) | 0]);
    if (horiz && !vert) {
      R(c, px, py + 4, TS, 2, rutCol);
      R(c, px, py + 10, TS, 2, rutCol);
      R(c, px, py + 7, TS, 2, midDk);
      R(c, px + 3, py + 7, 3, 1, midHi);
    } else if (vert && !horiz) {
      R(c, px + 4, py, 2, TS, rutCol);
      R(c, px + 10, py, 2, TS, rutCol);
      R(c, px + 7, py, 2, TS, midDk);
      R(c, px + 7, py + 9, 1, 3, midHi);
    }
    for (let i = 0; i < 4; i++) {
      R(
        c,
        px + ((hash(tx, ty, 40 + i) * 15) | 0),
        py + ((hash(tx, ty, 50 + i) * 15) | 0),
        1,
        1,
        winter ? '#eef4f7' : PAL.pebble,
      );
    }
  },
  yard(c: CanvasRenderingContext2D, px: number, py: number, tx: number, ty: number, season: SeasonId = 'wiosna') {
    const winter = season === 'zima';
    const basePal = winter ? ['#bcc5ca', '#b0babf', '#c8d0d5'] : PAL.yard;
    R(c, px, py, TS, TS, basePal[(hash(tx, ty, 3) * 3) | 0]);
    for (let i = 0; i < 8; i++) {
      const h = hash(tx, ty, 60 + i);
      R(
        c,
        px + ((h * 15) | 0),
        py + ((hash(tx, ty, 70 + i) * 15) | 0),
        h > 0.6 ? 2 : 1,
        1,
        winter ? (h > 0.45 ? '#e6eef2' : '#8d99a2') : h > 0.4 ? PAL.gravel : PAL.gravelDk,
      );
    }
  },
  water(
    c: CanvasRenderingContext2D,
    px: number,
    py: number,
    tx: number,
    ty: number,
    edges: { top: boolean; left: boolean; right: boolean; bottom: boolean },
    season: SeasonId = 'wiosna',
  ) {
    const winter = season === 'zima';
    const base = winter ? '#9dc0d4' : PAL.water;
    const dk = winter ? '#7fa4ba' : PAL.waterDk;
    const hi = winter ? '#e3f2fa' : PAL.waterHi;
    R(c, px, py, TS, TS, base);
    for (let i = 0; i < 3; i++) {
      const x = (hash(tx, ty, 140 + i) * 11) | 0;
      const y = (hash(tx, ty, 150 + i) * 15) | 0;
      R(c, px + x, py + y, 4, 1, i ? hi : dk);
    }
    if (edges.top) {
      R(c, px, py, TS, 2, dk);
      for (let x = 1; x < TS; x += 4) R(c, px + x, py - 2, 1, 3, winter ? '#b89a64' : PAL.reed);
    }
    if (edges.left) R(c, px, py, 2, TS, dk);
    if (edges.right) R(c, px + TS - 2, py, 2, TS, dk);
    if (edges.bottom) R(c, px, py + TS - 1, TS, 1, winter ? '#b7c6ce' : PAL.soilHi);
  },
  tree(c: CanvasRenderingContext2D, px: number, py: number, tx: number, ty: number, season: SeasonId = 'wiosna') {
    const v = hash(tx, ty, 9);
    const ox = ((hash(tx, ty, 11) * 3) | 0) - 1;
    px += ox;
    const winter = season === 'zima';
    const autumn = season === 'jesien';
    const leafMain = winter ? '#c9d9e0' : autumn ? (v > 0.4 ? '#b86e28' : '#8d7a2c') : PAL.tree;
    const leafDk = winter ? '#89a3b0' : autumn ? '#7d4418' : PAL.treeDk;
    const leafHi = winter ? '#f4f9fc' : autumn ? '#e2a33c' : PAL.treeHi;
    R(c, px + 2, py + 12, 15, 4, PAL.shadow);
    R(c, px + 7, py + 10, 3, 5, PAL.trunk);
    [
      [4, -2, 8, 1],
      [2, -1, 12, 2],
      [1, 1, 14, 6],
      [2, 7, 12, 3],
      [4, 10, 8, 1],
    ].forEach((p) => R(c, px + p[0], py + p[1], p[2], p[3], leafMain));
    R(c, px + 9, py + 4, 6, 5, leafDk);
    R(c, px + 5, py + 8, 9, 2, leafDk);
    R(c, px + 3, py, 4, 2, leafHi);
    R(c, px + 2, py + 2, 3, 3, leafHi);
    R(c, px + 6, py - 1, 3, 1, leafHi);
    if (!winter && v > 0.85) {
      R(c, px + 4, py + 3, 1, 1, PAL.apple);
      R(c, px + 10, py + 2, 1, 1, PAL.apple);
      R(c, px + 7, py + 7, 1, 1, PAL.apple);
      R(c, px + 12, py + 6, 1, 1, PAL.apple);
    }
  },
  snowDrift(c: CanvasRenderingContext2D, px: number, py: number, tx: number, ty: number) {
    R(c, px + 1, py + 2, 14, 12, '#cfdbe1');
    R(c, px + 2, py + 3, 12, 9, '#eef5f8');
    R(c, px + 3, py + 4, 8, 5, '#ffffff');
    if ((tx + ty) % 2 === 0) R(c, px + 10, py + 8, 4, 3, '#dce7ed');
  },

  /* ----- zagony ----- */
  plowedBase(c: CanvasRenderingContext2D, px: number, py: number, tx: number, ty: number) {
    R(c, px, py, TS, TS, PAL.soil);
    for (let y = 0; y < TS; y += 4) {
      R(c, px, py + y, TS, 1, PAL.soilDk);
      R(c, px, py + y + 2, TS, 1, PAL.soilHi);
    }
    for (let i = 0; i < 3; i++) {
      R(c, px + ((hash(tx, ty, 80 + i) * 15) | 0), py + ((hash(tx, ty, 90 + i) * 15) | 0), 2, 1, PAL.soilDk);
    }
  },
  fieldTile(
    c: CanvasRenderingContext2D,
    px: number,
    py: number,
    tx: number,
    ty: number,
    t: FieldTile,
    snowy = false,
  ) {
    switch (t.s) {
      case ST.FALLOW: {
        R(c, px, py, TS, TS, PAL.fallow[(hash(tx, ty, 4) * 3) | 0]);
        for (let i = 0; i < 9; i++) {
          R(c, px + ((hash(tx, ty, 100 + i) * 15) | 0), py + ((hash(tx, ty, 110 + i) * 14) | 0), 1, 2, PAL.stubble);
        }
        for (let i = 0; i < 3; i++) {
          R(c, px + ((hash(tx, ty, 120 + i) * 14) | 0), py + ((hash(tx, ty, 130 + i) * 14) | 0), 2, 2, PAL.weed);
        }
        break;
      }
      case ST.PLOWED:
        this.plowedBase(c, px, py, tx, ty);
        break;
      case ST.SOWN: {
        this.plowedBase(c, px, py, tx, ty);
        const col =
          t.c === 'potato'
            ? PAL.potato
            : t.c === 'rapeseed'
              ? '#33312b'
              : t.c === 'beet'
                ? '#c4a878'
                : t.c === 'corn'
                  ? '#e8b938'
                  : PAL.seed;
        for (let y = 1; y < TS; y += 4) {
          for (let x = y % 8 === 1 ? 1 : 3; x < TS; x += 4) R(c, px + x, py + y, 1, 1, col);
        }
        break;
      }
      case ST.GROWING: {
        this.plowedBase(c, px, py, tx, ty);
        if (t.c === 'wheat') {
          const h = 2 + Math.floor(t.g * 5);
          for (let row = 3; row < TS; row += 4) {
            for (let x = 0; x < TS; x += 2) {
              const top = Math.max(0, row - h + 1);
              R(c, px + x, py + top, 1, row - top + 1, x % 4 ? PAL.wheatG : PAL.wheatGd);
            }
          }
        } else if (t.c === 'rapeseed') {
          const h = 2 + Math.floor(t.g * 4);
          for (let row = 4; row < TS; row += 5) {
            for (let x = 1; x < TS; x += 3) {
              const top = Math.max(0, row - h + 1);
              R(c, px + x, py + top, 2, row - top + 1, '#58782b');
              if (t.g > 0.45) R(c, px + x, py + top, 2, 1, '#f0d83a');
            }
          }
        } else if (t.c === 'beet') {
          const s = 1 + Math.floor(t.g * 3);
          [
            [4, 4],
            [12, 4],
            [4, 12],
            [12, 12],
          ].forEach(([cx, cy]) => {
            R(c, px + cx - s, py + cy - s, s * 2 + 1, s * 2, '#3a7a34');
            R(c, px + cx - 1, py + cy - 1, 2, 2, t.g > 0.6 ? '#dfd2b8' : '#58a846');
          });
        } else if (t.c === 'corn') {
          const h = 3 + Math.floor(t.g * 5);
          for (let row = 6; row < TS; row += 7) {
            for (let x = 2; x < TS; x += 4) {
              const top = Math.max(0, row - h);
              R(c, px + x, py + top, 2, row - top + 1, '#5d9836');
              R(c, px + x - 1, py + top + 1, 4, 1, '#447626');
            }
          }
        } else {
          const s = 1 + Math.floor(t.g * 4);
          [
            [4, 4],
            [12, 4],
            [4, 12],
            [12, 12],
          ].forEach(([cx, cy]) => {
            R(c, px + cx - (s >> 1) - 1, py + cy - (s >> 1) - 1, s + 2, s + 2, PAL.potG);
            R(c, px + cx - 1, py + cy, 2, 1, PAL.potGd);
          });
        }
        break;
      }
      case ST.DUG: {
        this.plowedBase(c, px, py, tx, ty);
        for (let i = 0; i < 9; i++) {
          const x = (hash(tx, ty, 160 + i) * 13) | 0;
          const y = (hash(tx, ty, 170 + i) * 13) | 0;
          R(c, px + x + 1, py + y + 1, 2, 2, PAL.potato);
          R(c, px + x + 1, py + y + 2, 2, 1, '#a3814a');
        }
        for (let i = 0; i < 3; i++) {
          R(c, px + ((hash(tx, ty, 180 + i) * 13) | 0), py + ((hash(tx, ty, 190 + i) * 13) | 0), 3, 1, PAL.potRd);
        }
        break;
      }
      case ST.READY: {
        if (t.c === 'wheat') {
          R(c, px, py, TS, TS, PAL.wheatRd);
          for (let y = 0; y < TS; y += 3) {
            for (let x = y % 2; x < TS; x += 2) {
              R(c, px + x, py + y, 1, 2, PAL.wheatR);
              if (hash(tx * 16 + x, ty * 16 + y, 7) > 0.55) R(c, px + x, py + y, 1, 1, PAL.wheatRh);
            }
          }
        } else if (t.c === 'rapeseed') {
          R(c, px, py, TS, TS, '#7f8024');
          for (let y = 0; y < TS; y += 3) {
            for (let x = (y % 2) + 1; x < TS; x += 3) {
              R(c, px + x, py + y, 2, 2, '#e2c930');
              if (hash(tx * 16 + x, ty * 16 + y, 11) > 0.45) R(c, px + x, py + y, 1, 1, '#faea62');
            }
          }
        } else if (t.c === 'beet') {
          this.plowedBase(c, px, py, tx, ty);
          [
            [4, 4],
            [12, 4],
            [4, 12],
            [12, 12],
          ].forEach(([cx, cy]) => {
            R(c, px + cx - 3, py + cy - 3, 7, 5, '#4c8e3c');
            R(c, px + cx - 2, py + cy - 2, 5, 3, '#6eb04f');
            R(c, px + cx - 2, py + cy + 1, 4, 3, '#e8dcc2');
            R(c, px + cx - 1, py + cy + 1, 2, 1, '#c89e8c');
          });
        } else if (t.c === 'corn') {
          this.plowedBase(c, px, py, tx, ty);
          for (let row = 6; row < TS; row += 8) {
            for (let x = 2; x < TS; x += 4) {
              R(c, px + x, py + row - 6, 2, 7, '#a88a34');
              R(c, px + x - 1, py + row - 4, 4, 1, '#78842e');
              R(c, px + x + 1, py + row - 3, 2, 3, '#f2c83b');
            }
          }
        } else {
          this.plowedBase(c, px, py, tx, ty);
          [
            [4, 4],
            [12, 4],
            [4, 12],
            [12, 12],
          ].forEach(([cx, cy], i) => {
            R(c, px + cx - 3, py + cy - 3, 7, 6, PAL.potR);
            R(c, px + cx - 2, py + cy - 1, 4, 2, PAL.potRd);
            R(c, px + cx + (i % 2 ? -4 : 3), py + cy + 2, 2, 2, PAL.potato);
          });
        }
        break;
      }
      case ST.SWATH: {
        R(c, px, py, TS, TS, PAL.fallow[(hash(tx, ty, 4) * 3) | 0]);
        for (let i = 0; i < 6; i++) {
          R(c, px + ((hash(tx, ty, 100 + i) * 15) | 0), py + ((hash(tx, ty, 110 + i) * 14) | 0), 1, 2, PAL.stubble);
        }
        // Dwa złote pokosy słomy przez cały zagon
        [3, 10].forEach((ry) => {
          R(c, px, py + ry + 2, TS, 2, PAL.wheatRd);
          R(c, px, py + ry, TS, 3, PAL.wheatR);
          for (let x = 0; x < TS; x += 2) {
            if (hash(tx * 16 + x, ty, ry) > 0.35) R(c, px + x, py + ry, 2, 1, PAL.wheatRh);
          }
        });
        break;
      }
      case ST.BALED: {
        R(c, px, py, TS, TS, PAL.fallow[(hash(tx, ty, 4) * 3) | 0]);
        for (let i = 0; i < 6; i++) {
          R(c, px + ((hash(tx, ty, 100 + i) * 15) | 0), py + ((hash(tx, ty, 110 + i) * 14) | 0), 1, 2, PAL.stubble);
        }
        [
          [2, 2],
          [9, 4],
          [4, 10],
        ].forEach(([bx, by]) => {
          R(c, px + bx + 1, py + by + 1, 5, 4, PAL.shadow);
          R(c, px + bx, py + by, 5, 4, PAL.wheatRd);
          R(c, px + bx, py + by, 5, 3, PAL.wheatR);
          R(c, px + bx, py + by, 5, 1, PAL.wheatRh);
          R(c, px + bx + 1, py + by, 1, 3, PAL.reelDk);
          R(c, px + bx + 3, py + by, 1, 3, PAL.reelDk);
        });
        break;
      }
      case ST.GRASS_REGROW: {
        R(c, px, py, TS, TS, '#485c24');
        const nBlades = 4 + Math.floor((t.g || 0) * 8);
        for (let i = 0; i < nBlades; i++) {
          const gx = (hash(tx, ty, 220 + i) * 14) | 0;
          const gy = (hash(tx, ty, 230 + i) * 13) | 0;
          R(c, px + gx, py + gy, 1, t.g > 0.5 ? 2 : 1, i % 2 ? PAL.grassHi : '#647d32');
        }
        break;
      }
      case ST.GRASS_READY: {
        R(c, px, py, TS, TS, '#3f5a20');
        for (let i = 0; i < 14; i++) {
          const gx = (hash(tx, ty, 240 + i) * 15) | 0;
          const gy = (hash(tx, ty, 250 + i) * 13) | 0;
          R(c, px + gx, py + gy, 1, 3, i % 3 === 0 ? '#79993c' : '#58782b');
        }
        if (hash(tx, ty, 260) > 0.45) {
          R(c, px + ((hash(tx, ty, 261) * 12) | 0) + 2, py + ((hash(tx, ty, 262) * 12) | 0) + 2, 1, 1, PAL.flowerY);
        }
        if (hash(tx, ty, 263) > 0.6) {
          R(c, px + ((hash(tx, ty, 264) * 12) | 0) + 2, py + ((hash(tx, ty, 265) * 12) | 0) + 2, 1, 1, PAL.flowerW);
        }
        break;
      }
      case ST.GRASS_CUT: {
        R(c, px, py, TS, TS, '#4d6127');
        [3, 10].forEach((ry) => {
          R(c, px, py + ry + 2, TS, 2, '#3a4b1d');
          R(c, px, py + ry, TS, 3, '#688535');
          for (let x = 0; x < TS; x += 2) {
            if (hash(tx * 16 + x, ty, ry + 5) > 0.4) R(c, px + x, py + ry, 2, 1, '#82a146');
          }
        });
        break;
      }
      case ST.HAY_SWATH: {
        R(c, px, py, TS, TS, '#4d6127');
        [3, 10].forEach((ry) => {
          R(c, px, py + ry + 2, TS, 2, '#7d742c');
          R(c, px, py + ry, TS, 3, '#b5a846');
          for (let x = 0; x < TS; x += 2) {
            if (hash(tx * 16 + x, ty, ry + 9) > 0.35) R(c, px + x, py + ry, 2, 1, '#d8cc6a');
          }
        });
        break;
      }
      case ST.HAY_BALED: {
        R(c, px, py, TS, TS, '#4d6127');
        [
          [2, 2],
          [9, 4],
          [4, 10],
        ].forEach(([bx, by]) => {
          R(c, px + bx + 1, py + by + 1, 5, 4, PAL.shadow);
          R(c, px + bx, py + by, 5, 4, '#7d742c');
          R(c, px + bx, py + by, 5, 3, '#b8ac48');
          R(c, px + bx, py + by, 5, 1, '#d8cc6a');
          R(c, px + bx + 1, py + by, 1, 3, '#524b1c');
          R(c, px + bx + 3, py + by, 1, 3, '#524b1c');
        });
        break;
      }
    }
    if (t.manured && (t.s === ST.FALLOW || t.s === ST.PLOWED || t.s === ST.SWATH || t.s === ST.BALED || t.s === ST.SOWN)) {
      for (let i = 0; i < 4; i++) {
        const mx = 1 + ((hash(tx, ty, 200 + i) * 13) | 0);
        const my = 1 + ((hash(tx, ty, 210 + i) * 13) | 0);
        R(c, px + mx, py + my, 2, 1, i % 2 ? '#3a2414' : '#8b6838');
      }
    }
    if (snowy) {
      c.fillStyle = 'rgba(235, 244, 249, 0.55)';
      c.fillRect(px, py, TS, TS);
      for (let i = 0; i < 4; i++) {
        const sx = (hash(tx, ty, 300 + i) * 12) | 0;
        const sy = (hash(tx, ty, 310 + i) * 13) | 0;
        R(c, px + sx, py + sy, 3, 2, '#ffffff');
      }
    }
  },

  /* ----- budynki (rzut ukośny) ----- */
  eternitRoof(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    R(c, x, y, w, h, PAL.roof);
    for (let i = 0; i < w; i += 3) {
      R(c, x + i, y, 1, h, PAL.roofDk);
      R(c, x + i + 1, y, 1, h, PAL.roofHi);
    }
  },
  barn(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    R(c, x + 4, y + 4, w, h, PAL.shadow);
    const roofH = 36;
    this.eternitRoof(c, x, y, w, roofH);
    R(c, x, y + 17, w, 2, PAL.roofDk);
    R(c, x, y + 19, w, 17, 'rgba(0,0,0,0.12)');
    [
      [8, 4],
      [9, 5],
      [62, 24],
      [63, 25],
      [64, 24],
      [30, 9],
      [80, 12],
    ].forEach(([a, b]) => R(c, x + a, y + b, 2, 1, PAL.moss));
    R(c, x - 1, y + roofH, w + 2, 2, PAL.black);
    const wy = y + roofH + 2;
    const wh = h - roofH - 2;
    R(c, x, wy, w, wh, PAL.barn);
    for (let i = 2; i < w; i += 4) R(c, x + i, wy, 1, wh, PAL.barnDk);
    const dw = 32;
    const dx = x + w / 2 - dw / 2;
    const dy = wy + 2;
    const dh = wh - 2;
    R(c, dx - 1, dy - 1, dw + 2, dh + 1, PAL.black);
    R(c, dx, dy, dw, dh, PAL.woodDk);
    R(c, dx + 15, dy, 2, dh, PAL.black);
    for (let k = 0; k < dh; k++) {
      const t = Math.round((k * 14) / (dh - 1));
      R(c, dx + t, dy + k, 1, 1, PAL.wood);
      R(c, dx + 14 - t, dy + k, 1, 1, PAL.wood);
      R(c, dx + 17 + t, dy + k, 1, 1, PAL.wood);
      R(c, dx + 31 - t, dy + k, 1, 1, PAL.wood);
    }
    R(c, x + 6, wy + 6, 8, 6, PAL.black);
    R(c, x + 7, wy + 7, 6, 4, PAL.glass);
    R(c, x + w - 14, wy + 6, 8, 6, PAL.black);
    R(c, x + w - 13, wy + 7, 6, 4, PAL.glass);
  },
  silo(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    R(c, x + 6, y + 6, w - 4, h - 4, PAL.shadow);
    const shades = [PAL.concreteDk, PAL.concrete, PAL.concreteHi, PAL.concreteHi, PAL.concrete, PAL.concreteDk];
    for (let i = 0; i < w - 4; i++) {
      R(c, x + 2 + i, y + 8, 1, h - 10, shades[Math.min(5, Math.floor((i / (w - 4)) * 6))]);
    }
    for (let b = y + 14; b < y + h - 4; b += 8) R(c, x + 2, b, w - 4, 1, PAL.concreteDk);
    R(c, x + 5, y + 2, w - 10, 2, PAL.roofHi);
    R(c, x + 3, y + 4, w - 6, 4, PAL.roof);
    R(c, x + 3, y + 7, w - 6, 1, PAL.roofDk);
    R(c, x + 14, y, 4, 2, PAL.metal);
    R(c, x + 22, y + 9, 1, h - 13, PAL.metalDk);
    R(c, x + 25, y + 9, 1, h - 13, PAL.metalDk);
    for (let r = y + 11; r < y + h - 4; r += 3) R(c, x + 22, r, 4, 1, PAL.metalDk);
    R(c, x + 8, y + 18, 1, 9, '#8a6a4a');
    R(c, x + 9, y + 22, 1, 7, '#8a6a4a');
    R(c, x + 2, y + h - 3, w - 4, 1, PAL.black);
  },
  shed(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    R(c, x + 4, y + 4, w, h, PAL.shadow);
    const roofH = 24;
    this.eternitRoof(c, x, y, w, roofH);
    R(c, x, y + 8, w, 1, PAL.roofDk);
    R(c, x + 30, y + 14, 2, 1, PAL.moss);
    R(c, x + 60, y + 4, 2, 1, PAL.moss);
    R(c, x - 1, y + roofH, w + 2, 2, PAL.black);
    const wy = y + roofH + 2;
    const wh = h - roofH - 2;
    R(c, x, wy, w, wh, '#2b271f');
    R(c, x, wy, w, 2, '#1c1a16');
    for (let i = 4; i < w - 4; i += 7) R(c, x + i, y + h - 2, 3, 1, '#3a352b');
    [0, 25, 51, w - 3].forEach((px) => R(c, x + px, wy, 3, wh, PAL.woodDk));
  },
  garage(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    R(c, x + 4, y + 4, w, h, PAL.shadow);
    R(c, x, y, w, 20, PAL.tar);
    for (let i = 0; i < 26; i++) {
      R(c, x + ((hash(i, 3, 5) * (w - 1)) | 0), y + ((hash(i, 4, 5) * 19) | 0), 1, 1, PAL.tarHi);
    }
    R(c, x, y + 20, w, 2, PAL.concreteDk);
    const wy = y + 22;
    const wh = h - 22;
    R(c, x, wy, w, wh, PAL.brick);
    for (let r = 0; r * 3 < wh; r++) {
      R(c, x, wy + r * 3, w, 1, PAL.mortar);
      for (let cx = (r % 2) * 4; cx < w; cx += 8) R(c, x + cx, wy + r * 3, 1, 3, PAL.mortar);
    }
    R(c, x + 7, wy + 3, 38, wh - 3, PAL.black);
    R(c, x + 8, wy + 4, 36, wh - 4, PAL.metal);
    for (let k = wy + 5; k < y + h; k += 2) R(c, x + 8, k, 36, 1, PAL.metalDk);
    R(c, x + 8, wy + 4, 36, 1, PAL.metalHi);
    R(c, x + 49, wy + 5, 11, 9, PAL.black);
    R(c, x + 50, wy + 6, 9, 7, PAL.glass);
    R(c, x + 50, wy + 6, 3, 2, PAL.glassHi);
    R(c, x + 54, wy + 6, 1, 7, PAL.black);
  },
  fuel(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    R(c, x, y + 3, w, h - 3, PAL.concrete);
    R(c, x, y + h - 2, w, 2, PAL.concreteDk);
    R(c, x + 8, y + 23, 12, 5, 'rgba(20,20,20,0.35)');
    R(c, x + 3, y + 7, 10, 14, PAL.shadow);
    R(c, x + 2, y + 6, 10, 14, PAL.blue);
    R(c, x + 9, y + 6, 3, 14, PAL.blueDk);
    R(c, x + 3, y + 6, 2, 14, PAL.blueHi);
    R(c, x + 2, y + 10, 10, 1, PAL.blueDk);
    R(c, x + 2, y + 15, 10, 1, PAL.blueDk);
    R(c, x + 3, y + 5, 8, 2, PAL.blueHi);
    R(c, x + 8, y + 5, 2, 1, PAL.black);
    R(c, x + 18, y + 3, 11, 20, PAL.black);
    R(c, x + 19, y + 4, 9, 18, PAL.red);
    R(c, x + 26, y + 4, 2, 18, PAL.redDk);
    R(c, x + 19, y + 4, 9, 1, PAL.redHi);
    R(c, x + 20, y + 7, 6, 4, PAL.cream);
    R(c, x + 21, y + 8, 4, 1, PAL.black);
    R(c, x + 29, y + 9, 1, 10, PAL.black);
    R(c, x + 28, y + 18, 2, 3, PAL.metalDk);
  },
  shop(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    R(c, x + 4, y + 4, w, h, PAL.shadow);
    R(c, x, y, w, 16, PAL.green);
    for (let i = 0; i < w; i += 3) R(c, x + i, y, 1, 16, PAL.greenDk);
    R(c, x - 1, y + 16, w + 2, 2, PAL.black);
    const wy = y + 18;
    const wh = h - 18;
    R(c, x, wy, w, wh, PAL.wood);
    for (let i = 3; i < w; i += 5) R(c, x + i, wy, 1, wh, PAL.woodDk);
    R(c, x + 4, wy + 4, 24, 13, PAL.black);
    R(c, x + 5, wy + 5, 22, 11, PAL.glass);
    R(c, x + 5, wy + 5, 6, 3, PAL.glassHi);
    R(c, x + 3, wy + 17, 26, 3, PAL.woodDk);
    R(c, x + 33, wy + 2, 28, 22, PAL.black);
    R(c, x + 34, wy + 3, 26, 20, '#6b4f2e');
    R(c, x + 36, wy + 5, 7, 7, PAL.paper);
    R(c, x + 37, wy + 7, 5, 1, PAL.black);
    R(c, x + 37, wy + 9, 4, 1, PAL.black);
    R(c, x + 45, wy + 4, 6, 9, '#e8d27a');
    R(c, x + 46, wy + 6, 4, 1, PAL.red);
    R(c, x + 53, wy + 5, 6, 6, PAL.paper);
    R(c, x + 54, wy + 7, 4, 1, PAL.blue);
    R(c, x + 37, wy + 14, 9, 7, PAL.paper);
    R(c, x + 38, wy + 16, 7, 1, PAL.black);
    R(c, x + 38, wy + 18, 5, 1, PAL.black);
    R(c, x + 48, wy + 15, 9, 6, '#d9a28f');
  },
  house(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    R(c, x + 4, y + 4, w, h, PAL.shadow);
    const rh = 40;
    for (let py = 0; py < rh; py++) {
      for (let px = 0; px < w; px += 2) {
        let col: string;
        if (py < 20 && px >= py && px < w - py) col = PAL.roofTileHi;
        else if (py >= 20 && px >= rh - 1 - py && px < w - (rh - 1 - py)) col = PAL.roofTileDk;
        else col = PAL.roofTile;
        if (py % 4 === 0) col = PAL.roofTileDk;
        R(c, x + px, y + py, 2, 1, col);
      }
    }
    R(c, x + 20, y + 19, 24, 2, PAL.roofTileDk);
    R(c, x + 44, y + 6, 6, 9, PAL.brick);
    R(c, x + 44, y + 6, 6, 2, PAL.black);
    R(c, x - 1, y + rh, w + 2, 2, PAL.black);
    const wy = y + rh + 2;
    const wh = h - rh - 2;
    R(c, x, wy, w, wh, PAL.plaster);
    R(c, x, wy + wh - 4, w, 4, PAL.plasterDk);
    [6, 44].forEach((wx) => {
      R(c, x + wx, wy + 4, 13, 11, PAL.cream);
      R(c, x + wx + 1, wy + 5, 11, 9, PAL.glass);
      R(c, x + wx + 6, wy + 5, 1, 9, PAL.cream);
      R(c, x + wx + 1, wy + 5, 3, 2, PAL.glassHi);
    });
    R(c, x + 26, wy + 5, 11, wh - 5, '#5a3a22');
    R(c, x + 34, wy + 12, 1, 2, PAL.ochre);
  },
  car(c: CanvasRenderingContext2D, x: number, y: number) {
    R(c, x + 4, y + 2, 10, 15, PAL.shadow);
    R(c, x + 3, y + 1, 10, 14, PAL.ochre);
    R(c, x + 4, y + 4, 8, 2, PAL.glass);
    R(c, x + 4, y + 6, 8, 5, '#d8b25a');
    R(c, x + 4, y + 11, 8, 1, PAL.glass);
    R(c, x + 2, y + 3, 1, 3, PAL.black);
    R(c, x + 13, y + 3, 1, 3, PAL.black);
    R(c, x + 2, y + 10, 1, 3, PAL.black);
    R(c, x + 13, y + 10, 1, 3, PAL.black);
    R(c, x + 4, y + 1, 2, 1, PAL.cream);
    R(c, x + 10, y + 1, 2, 1, PAL.cream);
  },
  coop(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    R(c, x + 3, y + 3, w, h, PAL.shadow);
    const roofH = 15;
    for (let py = 0; py < roofH; py++) {
      R(c, x, y + py, w, 1, py % 3 === 0 ? PAL.tarHi : PAL.tar);
    }
    R(c, x, y + 1, w, 1, PAL.wood);
    R(c, x - 1, y + roofH, w + 2, 2, PAL.black);
    const wy = y + roofH + 2;
    const wh = h - roofH - 2;
    R(c, x, wy, w, wh, PAL.wood);
    for (let i = 2; i < w; i += 4) R(c, x + i, wy, 1, wh, PAL.woodDk);
    R(c, x + 4, wy + 4, 7, 5, PAL.black);
    R(c, x + 5, wy + 5, 5, 3, PAL.glass);
    R(c, x + 16, wy + 5, 9, wh - 5, PAL.black);
    R(c, x + 17, wy + 6, 7, wh - 6, '#2b2218');
    R(c, x + 18, wy + wh - 2, 5, 2, PAL.ochre);
  },
  cowshed(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    R(c, x + 4, y + 4, w, h, PAL.shadow);
    const roofH = 22;
    this.eternitRoof(c, x, y, w, roofH);
    R(c, x, y + 10, w, 2, PAL.roofDk);
    [
      [10, 5],
      [28, 13],
      [48, 7],
    ].forEach(([a, b]) => R(c, x + a, y + b, 2, 1, PAL.moss));
    R(c, x - 1, y + roofH, w + 2, 2, PAL.black);
    const wy = y + roofH + 2;
    const wh = h - roofH - 2;
    R(c, x, wy, w, wh, PAL.brick);
    for (let r = 0; r * 3 < wh; r++) {
      R(c, x, wy + r * 3, w, 1, PAL.mortar);
      for (let cx = (r % 2) * 4; cx < w; cx += 8) R(c, x + cx, wy + r * 3, 1, 3, PAL.mortar);
    }
    const dw = 20;
    const dx = x + Math.floor((w - dw) / 2);
    R(c, dx - 1, wy + 3, dw + 2, wh - 3, PAL.black);
    R(c, dx, wy + 4, dw, wh - 4, PAL.woodDk);
    R(c, dx + 9, wy + 4, 2, wh - 4, PAL.black);
    for (let k = 0; k < wh - 4; k += 3) {
      R(c, dx + 1, wy + 4 + k, 8, 1, PAL.wood);
      R(c, dx + 11, wy + 4 + k, 8, 1, PAL.wood);
    }
    [6, w - 16].forEach((wx) => {
      R(c, x + wx, wy + 6, 10, 6, PAL.black);
      R(c, x + wx + 1, wy + 7, 8, 4, PAL.glass);
      R(c, x + wx + 4, wy + 7, 1, 4, PAL.metal);
      R(c, x + wx + 7, wy + 7, 1, 4, PAL.metal);
    });
  },
  pigsty(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    R(c, x + 4, y + 4, w, h, PAL.shadow);
    const roofH = 20;
    for (let py = 0; py < roofH; py++) {
      R(c, x, y + py, w, 1, py % 3 === 0 ? PAL.tarHi : PAL.tar);
    }
    R(c, x + 10, y + 4, 8, 5, PAL.brick);
    R(c, x + 10, y + 4, 8, 1, PAL.black);
    R(c, x - 1, y + roofH, w + 2, 2, PAL.black);
    const wy = y + roofH + 2;
    const wh = h - roofH - 2;
    R(c, x, wy, w, wh, PAL.plasterDk);
    R(c, x, wy, w, 3, PAL.plaster);
    for (let r = 0; r * 3 < wh; r++) {
      R(c, x, wy + r * 3, w, 1, PAL.concreteDk);
    }
    const dw = 22;
    const dx = x + Math.floor((w - dw) / 2);
    R(c, dx - 1, wy + 4, dw + 2, wh - 4, PAL.black);
    R(c, dx, wy + 5, dw, wh - 5, PAL.woodDk);
    for (let k = 0; k < wh - 5; k += 3) {
      R(c, dx + 1, wy + 5 + k, dw - 2, 1, PAL.wood);
    }
    [6, w - 16].forEach((wx) => {
      R(c, x + wx, wy + 6, 10, 6, PAL.black);
      R(c, x + wx + 1, wy + 7, 8, 4, PAL.glass);
      R(c, x + wx + 4, wy + 7, 2, 4, PAL.wood);
    });
  },
  pig(c: CanvasRenderingContext2D, cx: number, cy: number, bob: boolean, ready: boolean) {
    const x = Math.round(cx) - 3;
    const y = Math.round(cy) - 2;
    R(c, x + 1, y + 4, 7, 2, PAL.shadow);
    R(c, x + 1, y + 3, 1, 2, '#b86870');
    R(c, x + 5, y + 3, 1, 2, '#b86870');
    R(c, x, y + 1, 6, 3, ready ? '#f2a4ae' : '#f7bdc5');
    R(c, x + 1, y, 4, 1, '#ffd4db');
    R(c, x + 5, bob ? y + 2 : y + 1, 2, 2, '#f2a4ae');
    R(c, x + 7, bob ? y + 2 : y + 1, 1, 1, '#d86e7b');
    R(c, x + 5, bob ? y + 1 : y, 1, 1, '#b86870');
  },
  hen(c: CanvasRenderingContext2D, cx: number, cy: number, peck: boolean, brown: boolean) {
    const x = Math.round(cx);
    const y = Math.round(cy);
    R(c, x - 1, y + 1, 4, 2, PAL.shadow);
    R(c, x - 1, y - 1, 3, 2, brown ? '#b9783a' : PAL.white);
    R(c, x + 2, peck ? y : y - 2, 1, 1, brown ? '#b9783a' : PAL.white);
    R(c, x + 2, peck ? y - 1 : y - 3, 1, 1, PAL.red);
    R(c, x + 3, peck ? y : y - 2, 1, 1, PAL.ochre);
  },
  cow(c: CanvasRenderingContext2D, cx: number, cy: number, bob: boolean) {
    const x = Math.round(cx) - 4;
    const y = Math.round(cy) - 3;
    R(c, x + 1, y + 5, 8, 2, PAL.shadow);
    R(c, x + 1, y + 4, 1, 2, PAL.black);
    R(c, x + 6, y + 4, 1, 2, PAL.black);
    R(c, x, y + 1, 7, 4, PAL.white);
    R(c, x + 1, y + 1, 2, 2, PAL.black);
    R(c, x + 4, y + 2, 2, 2, PAL.black);
    R(c, x + 6, bob ? y + 2 : y + 1, 3, 3, PAL.white);
    R(c, x + 7, bob ? y + 2 : y + 1, 1, 1, PAL.black);
    R(c, x + 8, bob ? y + 4 : y + 3, 1, 1, '#d9a28f');
  },
  milkCan(c: CanvasRenderingContext2D, x: number, y: number) {
    R(c, x + 1, y + 5, 4, 2, PAL.shadow);
    R(c, x, y + 1, 4, 5, PAL.metal);
    R(c, x + 1, y + 1, 1, 5, PAL.metalHi);
    R(c, x + 3, y + 1, 1, 5, PAL.metalDk);
    R(c, x + 1, y, 2, 1, PAL.metalHi);
  },
  manurePile(c: CanvasRenderingContext2D, cx: number, cy: number, kg: number) {
    if (kg <= 0) return;
    const w = kg >= 1500 ? 14 : kg >= 500 ? 12 : 10;
    const h = kg >= 1500 ? 8 : 6;
    const x = Math.round(cx - w / 2);
    const y = Math.round(cy - h / 2);
    R(c, x + 1, y + 2, w, h, PAL.shadow);
    R(c, x, y + 2, w, h - 2, PAL.soilDk);
    R(c, x + 1, y + 1, w - 2, h - 2, PAL.soil);
    R(c, x + 2, y, w - 4, 2, PAL.soilHi);
    R(c, x + 3, y + 1, 2, 1, PAL.wheatRd);
    R(c, x + w - 5, y + 2, 2, 1, PAL.wheatRd);
  },
  pgrGate(c: CanvasRenderingContext2D, x: number, y: number) {
    // Tablica przy granicy PGR
    R(c, x + 2, y + 12, 12, 3, PAL.shadow);
    R(c, x + 4, y + 8, 2, 7, PAL.woodDk);
    R(c, x + 10, y + 8, 2, 7, PAL.woodDk);
    R(c, x + 2, y + 1, 12, 8, PAL.black);
    R(c, x + 3, y + 2, 10, 6, PAL.ochre);
    R(c, x + 4, y + 4, 8, 1, PAL.black);
    R(c, x + 5, y + 6, 6, 1, PAL.black);
  },
  pgrBarrier(c: CanvasRenderingContext2D, px: number, py: number, open: boolean) {
    // Słupki i szlaban na drodze (x = 64, y = 29)
    R(c, px + 6, py + 11, 4, 4, PAL.metalDk);
    R(c, px + 7, py + 1, 2, 12, PAL.metal);
    if (!open) {
      R(c, px, py + 5, TS, 3, PAL.black);
      for (let i = 0; i < TS; i += 4) {
        R(c, px + i, py + 6, 2, 1, PAL.redHi);
        if (i + 2 < TS) R(c, px + i + 2, py + 6, 2, 1, PAL.white);
      }
    } else {
      // Podniesione ramię szlabanu
      R(c, px + 7, py - 10, 2, 12, PAL.black);
      for (let i = 0; i < 12; i += 4) {
        R(c, px + 7, py - 10 + i, 2, 2, PAL.redHi);
        R(c, px + 7, py - 8 + i, 2, 2, PAL.white);
      }
    }
  },
  pgrBarrierH(c: CanvasRenderingContext2D, px: number, py: number, open: boolean) {
    // Słupki i szlaban poziomy na drodze pionowej (y = 44)
    R(c, px + 1, py + 5, 3, 4, PAL.metalDk);
    R(c, px + 2, py + 3, 2, 5, PAL.metal);
    if (!open) {
      R(c, px, py + 6, TS, 3, PAL.black);
      for (let i = 0; i < TS; i += 4) {
        R(c, px + i, py + 7, 2, 1, PAL.redHi);
        if (i + 2 < TS) R(c, px + i + 2, py + 7, 2, 1, PAL.white);
      }
    } else {
      R(c, px + 2, py - 9, 2, 12, PAL.black);
      for (let i = 0; i < 12; i += 4) {
        R(c, px + 2, py - 9 + i, 2, 2, PAL.redHi);
        R(c, px + 2, py - 7 + i, 2, 2, PAL.white);
      }
    }
  },

  /* ----- zakłady przetwórcze (Etap IV) ----- */
  mill(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    R(c, x + 4, y + 4, w, h, PAL.shadow);
    // Dach z blachy i nadbudówka młyna
    const roofH = 24;
    R(c, x, y, w, roofH, PAL.roofTile);
    for (let i = 0; i < w; i += 4) R(c, x + i, y, 2, roofH, PAL.roofTileDk);
    R(c, x + 8, y + 3, 28, 18, PAL.brick);
    R(c, x + 10, y + 5, 24, 10, PAL.concreteDk);
    R(c, x + 14, y + 7, 16, 6, PAL.glass);
    // Zsyp zbożowy z boku
    R(c, x + w - 22, y + 4, 14, 18, PAL.metal);
    R(c, x + w - 20, y + 6, 10, 14, PAL.metalHi);
    R(c, x - 1, y + roofH, w + 2, 2, PAL.black);
    // Ściana główna ceglano-tynkowana
    const wy = y + roofH + 2;
    const wh = h - roofH - 2;
    R(c, x, wy, w, wh, PAL.brick);
    for (let r = 0; r * 3 < wh; r++) {
      R(c, x, wy + r * 3, w, 1, PAL.mortar);
      for (let cx = (r % 2) * 5; cx < w; cx += 10) R(c, x + cx, wy + r * 3, 1, 3, PAL.mortar);
    }
    // Rampa załadunkowa i wrota
    R(c, x + 8, wy + 8, 30, wh - 8, PAL.black);
    R(c, x + 9, wy + 9, 28, wh - 9, PAL.woodDk);
    for (let k = 0; k < wh - 9; k += 3) R(c, x + 10, wy + 9 + k, 26, 1, PAL.wood);
    // Witryna piekarni po prawej
    R(c, x + 48, wy + 6, 36, 14, PAL.black);
    R(c, x + 49, wy + 7, 34, 12, PAL.cream);
    R(c, x + 51, wy + 9, 12, 8, PAL.glass);
    R(c, x + 65, wy + 9, 16, 8, PAL.ochre);
    // Worki z mąką przed wejściem
    R(c, x + 42, wy + wh - 7, 5, 6, PAL.white);
    R(c, x + 48, wy + wh - 6, 5, 5, PAL.paper);
  },
  dairy(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    R(c, x + 4, y + 4, w, h, PAL.shadow);
    const roofH = 22;
    R(c, x, y, w, roofH, PAL.blue);
    for (let i = 0; i < w; i += 4) R(c, x + i, y, 2, roofH, PAL.blueDk);
    R(c, x, y + 2, w, 3, PAL.blueHi);
    R(c, x - 1, y + roofH, w + 2, 2, PAL.black);
    const wy = y + roofH + 2;
    const wh = h - roofH - 2;
    R(c, x, wy, w, wh, PAL.white);
    R(c, x, wy + wh - 5, w, 5, PAL.blueDk);
    for (let cx = 0; cx < w; cx += 8) R(c, x + cx, wy, 1, wh - 5, PAL.concrete);
    // Dwa stalowe zbiorniki mleka po prawej
    [w - 28, w - 15].forEach((tx) => {
      R(c, x + tx, wy + 2, 10, wh - 4, PAL.black);
      R(c, x + tx + 1, wy + 3, 8, wh - 6, PAL.metal);
      R(c, x + tx + 2, wy + 3, 3, wh - 6, PAL.metalHi);
      R(c, x + tx + 1, wy + 10, 8, 1, PAL.blue);
    });
    // Rampa przyjęć mleka
    R(c, x + 8, wy + 7, 30, wh - 7, PAL.black);
    R(c, x + 9, wy + 8, 28, wh - 8, PAL.metalDk);
    R(c, x + 12, wy + 10, 22, wh - 12, PAL.metal);
    R(c, x + 44, wy + 6, 26, 12, PAL.black);
    R(c, x + 45, wy + 7, 24, 10, PAL.glass);
    R(c, x + 46, wy + 8, 7, 3, PAL.glassHi);
  },
  distillery(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    R(c, x + 4, y + 4, w, h, PAL.shadow);
    const roofH = 22;
    R(c, x, y, w, roofH, PAL.tar);
    for (let i = 0; i < w; i += 4) R(c, x + i, y, 2, roofH, PAL.tarHi);
    // Komin ceglany i kadź miedziana na dachu
    R(c, x + 10, y - 6, 10, 26, PAL.black);
    R(c, x + 11, y - 5, 8, 24, PAL.brick);
    R(c, x + 11, y - 4, 8, 2, PAL.white);
    R(c, x + 11, y, 8, 2, PAL.red);
    R(c, x + 36, y + 4, 18, 16, PAL.ochre);
    R(c, x + 38, y + 6, 14, 12, '#d8883a');
    R(c, x - 1, y + roofH, w + 2, 2, PAL.black);
    const wy = y + roofH + 2;
    const wh = h - roofH - 2;
    R(c, x, wy, w, wh, PAL.brick);
    for (let r = 0; r * 3 < wh; r++) {
      R(c, x, wy + r * 3, w, 1, PAL.mortar);
      for (let cx = (r % 2) * 4; cx < w; cx += 8) R(c, x + cx, wy + r * 3, 1, 3, PAL.mortar);
    }
    R(c, x + 12, wy + 8, 32, wh - 8, PAL.black);
    R(c, x + 13, wy + 9, 30, wh - 9, PAL.metalDk);
    for (let k = 0; k < wh - 9; k += 2) R(c, x + 14, wy + 9 + k, 28, 1, PAL.metal);
    // Beczki przed gorzelnią
    [54, 62, 70].forEach((bx) => {
      R(c, x + bx, wy + wh - 10, 6, 9, PAL.blueDk);
      R(c, x + bx + 1, wy + wh - 9, 4, 7, PAL.blue);
      R(c, x + bx + 1, wy + wh - 6, 4, 1, PAL.cream);
    });
    R(c, x + 82, wy + 6, 20, 12, PAL.black);
    R(c, x + 83, wy + 7, 18, 10, PAL.glass);
  },
  exportHub(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    R(c, x + 4, y + 4, w, h, PAL.shadow);
    const roofH = 20;
    R(c, x, y, w, roofH, PAL.concreteDk);
    for (let i = 0; i < w; i += 6) R(c, x + i, y, 2, roofH, PAL.concrete);
    // Markiza eksportowa biało-czerwona
    for (let i = 0; i < w; i += 8) {
      R(c, x + i, y + roofH - 4, 4, 4, PAL.white);
      R(c, x + i + 4, y + roofH - 4, 4, 4, PAL.red);
    }
    R(c, x - 1, y + roofH, w + 2, 2, PAL.black);
    const wy = y + roofH + 2;
    const wh = h - roofH - 2;
    R(c, x, wy, w, wh, PAL.plaster);
    R(c, x, wy + wh - 4, w, 4, PAL.concreteDk);
    // Dwie bramy rampowe
    [10, 50].forEach((dx) => {
      R(c, x + dx, wy + 6, 30, wh - 6, PAL.black);
      R(c, x + dx + 1, wy + 7, 28, wh - 7, PAL.metal);
      for (let k = 0; k < wh - 7; k += 3) R(c, x + dx + 2, wy + 7 + k, 26, 1, PAL.metalDk);
    });
    // Biuro odpraw pośrodku/prawej
    R(c, x + 86, wy + 6, 18, 13, PAL.black);
    R(c, x + 87, wy + 7, 16, 11, PAL.glass);
    R(c, x + 88, wy + 8, 5, 3, PAL.glassHi);
  },
  oilmill(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    R(c, x + 4, y + 4, w, h, PAL.shadow);
    const roofH = 22;
    R(c, x, y, w, roofH, '#78622a');
    for (let i = 0; i < w; i += 4) R(c, x + i, y, 2, roofH, '#5c4b1e');
    // Zbiornik oleju i rurociąg na dachu
    R(c, x + w - 30, y + 3, 22, 16, PAL.black);
    R(c, x + w - 29, y + 4, 20, 14, PAL.ochre);
    R(c, x + w - 27, y + 6, 16, 3, '#f0d85a');
    R(c, x - 1, y + roofH, w + 2, 2, PAL.black);
    const wy = y + roofH + 2;
    const wh = h - roofH - 2;
    R(c, x, wy, w, wh, '#c4a668');
    R(c, x, wy + wh - 4, w, 4, PAL.concreteDk);
    // Brama załadunkowa
    R(c, x + 8, wy + 7, 28, wh - 7, PAL.black);
    R(c, x + 9, wy + 8, 26, wh - 8, PAL.metalDk);
    for (let k = 0; k < wh - 8; k += 3) R(c, x + 10, wy + 8 + k, 24, 1, PAL.metal);
    // Beczki z olejem rzepakowym przed olejarnią
    [42, 50, 58].forEach((bx) => {
      R(c, x + bx, wy + wh - 10, 6, 9, '#8a6f1a');
      R(c, x + bx + 1, wy + wh - 9, 4, 7, '#e2be38');
      R(c, x + bx + 1, wy + wh - 6, 4, 1, PAL.cream);
    });
    R(c, x + 74, wy + 6, 24, 12, PAL.black);
    R(c, x + 75, wy + 7, 22, 10, PAL.glass);
    R(c, x + 76, wy + 8, 6, 3, PAL.glassHi);
  },

  /* ----- maszyny ----- */
  TRACTOR_GRID: [
    '....YRRRRY....',
    '..KK.rhhR.KK..',
    '..KK.RhRR.KK..',
    '..KK.RRRRSKK..',
    '..KK.RRRRSKK..',
    '..KK.rRRr.KK..',
    '.....rRRr.....',
    'KKKKdWWWWdKKKK',
    'KKKKgWWWWgKKKK',
    'KKKKgWWWWgKKKK',
    'KKKKgGGGGgKKKK',
    'KKKKgGGGGgKKKK',
    'KKKKdRRRRdKKKK',
    'KKKK.dddd.KKKK',
    '.....dggd.....',
    '......dd......',
  ],
  URSUS_C360_GRID: [
    '.....YUUUUY.....',
    '...KK.uHHU.KK...',
    '...KK.UhUU.KK...',
    '...KK.UUUU.KKS..',
    '...KK.UUUU.KKS..',
    '...KK.UUUU.KK...',
    '......uUUu......',
    '..KKKdWWWWdKKK..',
    '.KKKKGWWWWGKKKK.',
    '.KKKKGGGGGGKKKK.',
    '.KKKKGggggGKKKK.',
    '.KKKKGGGGGGKKKK.',
    '.KKKKdWWWWdKKKK.',
    '.KKKKdUUUUdKKKK.',
    '.KKKK.dddd.KKKK.',
    '......dggd......',
    '.......dd.......',
    '.......dd.......',
  ],
  ursusPal(): Record<string, string> {
    return {
      U: '#d4842a',
      u: '#9c5c18',
      h: '#ebb04a',
      H: '#f5cc72',
      K: PAL.black,
      k: '#4a4740',
      W: PAL.white,
      G: PAL.glass,
      g: PAL.glassHi,
      d: PAL.metalDk,
      Y: '#f0dc8a',
      S: '#2a2824',
    };
  },
  tractorPal(main: string, dark: string, hi: string): Record<string, string> {
    return {
      R: main,
      r: dark,
      h: hi,
      K: PAL.black,
      k: '#4a4740',
      W: PAL.white,
      G: PAL.glass,
      g: PAL.metal,
      d: PAL.metalDk,
      Y: '#f0dc8a',
      S: '#2a2824',
    };
  },
  combineUp(c: CanvasRenderingContext2D, f: number, body: string, bodyDk: string, bodyHi: string) {
    R(c, 0, 0, 20, 5, PAL.black);
    R(c, 1, 1, 18, 3, PAL.reel);
    for (let i = 1 + f; i < 19; i += 3) R(c, i, 1, 1, 3, PAL.reelDk);
    R(c, 0, 0, 1, 5, PAL.metal);
    R(c, 19, 0, 1, 5, PAL.metal);
    R(c, 7, 5, 6, 3, bodyDk);
    R(c, 0, 8, 3, 7, PAL.black);
    R(c, 17, 8, 3, 7, PAL.black);
    for (let y = 8 + f; y < 15; y += 2) {
      R(c, 1, y, 1, 1, '#4a4740');
      R(c, 18, y, 1, 1, '#4a4740');
    }
    R(c, 1, 19, 2, 4, PAL.black);
    R(c, 17, 19, 2, 4, PAL.black);
    R(c, 3, 7, 14, 17, body);
    R(c, 3, 7, 2, 17, bodyDk);
    R(c, 15, 7, 2, 17, bodyDk);
    R(c, 5, 7, 10, 1, bodyHi);
    R(c, 6, 8, 8, 6, PAL.white);
    R(c, 7, 9, 6, 3, PAL.glass);
    R(c, 7, 9, 2, 1, PAL.glassHi);
    R(c, 5, 15, 10, 6, bodyDk);
    R(c, 6, 16, 8, 4, bodyHi);
    R(c, 8, 17, 4, 2, PAL.black);
    R(c, 17, 15, 3, 1, PAL.metalDk);
    R(c, 5, 21, 10, 3, PAL.metalDk);
    for (let i = 6; i < 14; i += 2) R(c, i, 22, 1, 1, PAL.metal);
    R(c, 6, 24, 8, 2, PAL.black);
    R(c, 13, 9, 1, 2, PAL.black);
  },
  star200Up(c: CanvasRenderingContext2D, f: number) {
    // Klasyczny polski Star 200 (18x28 px, przód skierowany do góry)
    // Koła przednie i tylne (bliźniaki)
    R(c, 1, 4, 2, 5, PAL.black);
    R(c, 15, 4, 2, 5, PAL.black);
    R(c, 0, 19, 3, 6, PAL.black);
    R(c, 15, 19, 3, 6, PAL.black);
    if (f) {
      R(c, 1, 5, 1, 2, '#4a4740');
      R(c, 16, 5, 1, 2, '#4a4740');
      R(c, 1, 21, 1, 2, '#4a4740');
      R(c, 16, 21, 1, 2, '#4a4740');
    }
    // Kabina bezmaskowa Star 200 (pomarańczowo-ochrowa PRL)
    R(c, 3, 1, 12, 10, '#c86820');
    R(c, 4, 1, 10, 1, '#f0dc8a'); // pas reflektorów
    R(c, 4, 1, 2, 1, PAL.cream);
    R(c, 12, 1, 2, 1, PAL.cream);
    R(c, 6, 1, 6, 2, PAL.metalDk); // atrapa chłodnicy
    R(c, 7, 1, 4, 1, PAL.metalHi);
    R(c, 4, 3, 10, 3, PAL.glass); // dzielona przednia szyba
    R(c, 8, 3, 2, 3, '#c86820');
    R(c, 5, 3, 2, 1, PAL.glassHi);
    R(c, 4, 6, 10, 4, '#e08230'); // dach kabiny
    R(c, 5, 7, 8, 2, '#ee9a44');
    // Skrzynia ładunkowa
    R(c, 2, 11, 14, 16, PAL.metalDk);
    R(c, 3, 12, 12, 14, PAL.woodDk);
    for (let y = 14; y < 25; y += 3) R(c, 3, y, 12, 1, PAL.wood);
    R(c, 3, 12, 12, 1, PAL.metalHi);
    R(c, 3, 26, 12, 1, PAL.red); // tylne światła
    R(c, 5, 26, 8, 1, PAL.metalDk);
  },
  star200Cargo(
    c: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    dir: Direction,
    load: { crop: CargoId | null; kg: number },
    cap: number,
  ) {
    if (load.kg <= 0 || !load.crop) return;
    const f = clamp(load.kg / Math.max(1, cap), 0, 1);
    // Współrzędne skrzyni względem środka Stara 200 (rozmiar 18x28)
    let bx = 0;
    let by = 0;
    let bw = 12;
    let bh = 14;
    if (dir === 'up') {
      bx = Math.round(cx - 6);
      by = Math.round(cy - 2);
      bw = 12;
      bh = 13;
    } else if (dir === 'down') {
      bx = Math.round(cx - 6);
      by = Math.round(cy - 11);
      bw = 12;
      bh = 13;
    } else if (dir === 'right') {
      bx = Math.round(cx - 11);
      by = Math.round(cy - 6);
      bw = 13;
      bh = 12;
    } else {
      bx = Math.round(cx - 2);
      by = Math.round(cy - 6);
      bw = 13;
      bh = 12;
    }
    if (load.crop === 'milk') {
      // Cysterna mleczarska na skrzyni
      R(c, bx + 1, by + 1, bw - 2, bh - 2, PAL.metal);
      R(c, bx + 2, by + 2, bw - 4, bh - 4, PAL.white);
      R(c, bx + 3, by + 3, bw - 6, Math.max(2, Math.round((bh - 6) * f)), PAL.blueHi);
      return;
    }
    const cols: Record<string, [string, string]> = {
      potato: [PAL.potato, '#a3814a'],
      rapeseed: ['#3c382c', '#d8c24a'],
      beet: ['#dfd2b8', '#b89c80'],
      corn: ['#e8b938', '#f5dc6e'],
      straw: [PAL.wheatRd, PAL.wheatR],
      hay: ['#b5a846', '#d8cc6a'],
      pigs: ['#f2a4ae', '#ffd4db'],
      flour: [PAL.cream, PAL.white],
      cheese: ['#e6b832', '#fae078'],
      starch: [PAL.blue, PAL.cream],
      oil: ['#e2be38', '#f6df72'],
      wheat: [PAL.wheatR, PAL.wheatRh],
    };
    const [a, b] = cols[load.crop] || [PAL.wheatR, PAL.wheatRh];
    for (let j = 1; j < bh - 1; j++) {
      for (let i = 1; i < bw - 1; i++) {
        const hv = hash(i, j, 41);
        if (hv < f * 1.08) R(c, bx + i, by + j, 1, 1, hv < f * 0.5 ? b : a);
      }
    }
  },
  frames: {} as Record<string, SpriteFrameSet>,

  trailer(
    c: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    dir: Direction,
    load: { crop: CargoId | null; kg: number },
    cap: number,
  ) {
    const vert = dir === 'up' || dir === 'down';
    const w = vert ? 12 : 14;
    const h = vert ? 14 : 12;
    const x = Math.round(cx - w / 2);
    const y = Math.round(cy - h / 2);
    R(c, x + 2, y + 2, w, h, PAL.shadow);
    if (vert) {
      R(c, x - 1, y + 4, 1, 6, PAL.black);
      R(c, x + w, y + 4, 1, 6, PAL.black);
    } else {
      R(c, x + 4, y - 1, 6, 1, PAL.black);
      R(c, x + 4, y + h, 6, 1, PAL.black);
    }
    R(c, x, y, w, h, PAL.blueDk);
    R(c, x + 1, y + 1, w - 2, h - 2, PAL.woodDk);
    const f = load.kg / cap;
    if (f > 0) {
      const a =
        load.crop === 'potato'
          ? PAL.potato
          : load.crop === 'rapeseed'
            ? '#3c382c'
            : load.crop === 'beet'
              ? '#dfd2b8'
              : load.crop === 'corn'
                ? '#e8b938'
                : load.crop === 'straw'
                  ? PAL.wheatRd
                  : load.crop === 'hay'
                    ? '#b5a846'
                    : load.crop === 'pigs'
                      ? '#f2a4ae'
                      : load.crop === 'milk'
                        ? PAL.metalHi
                        : load.crop === 'flour'
                          ? PAL.cream
                          : load.crop === 'cheese'
                            ? '#e6b832'
                            : load.crop === 'starch'
                              ? PAL.blue
                              : load.crop === 'oil'
                                ? '#e2be38'
                                : PAL.wheatR;
      const b =
        load.crop === 'potato'
          ? '#a3814a'
          : load.crop === 'rapeseed'
            ? '#d8c24a'
            : load.crop === 'beet'
              ? '#b89c80'
              : load.crop === 'corn'
                ? '#f5dc6e'
                : load.crop === 'hay'
                  ? '#d8cc6a'
                  : load.crop === 'pigs'
                    ? '#ffd4db'
                    : load.crop === 'milk'
                      ? PAL.white
                      : load.crop === 'flour'
                        ? PAL.white
                        : load.crop === 'cheese'
                          ? '#fae078'
                          : load.crop === 'starch'
                            ? PAL.cream
                            : load.crop === 'oil'
                              ? '#f6df72'
                              : PAL.wheatRh;
      for (let j = 1; j < h - 1; j++) {
        for (let i = 1; i < w - 1; i++) {
          const hv = hash(i, j, 21);
          if (hv < f * 1.05) R(c, x + i, y + j, 1, 1, hv < f * 0.5 ? b : a);
        }
      }
    }
    R(c, x, y, w, 1, PAL.blueHi);
  },
  spreader(
    c: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    dir: Direction,
    load: { crop: CargoId | null; kg: number },
    cap: number,
    lowered: boolean,
  ) {
    const vert = dir === 'up' || dir === 'down';
    const w = vert ? 12 : 14;
    const h = vert ? 14 : 12;
    const x = Math.round(cx - w / 2);
    const y = Math.round(cy - h / 2);
    R(c, x + 2, y + 2, w, h, PAL.shadow);
    if (vert) {
      R(c, x - 1, y + 4, 1, 6, PAL.black);
      R(c, x + w, y + 4, 1, 6, PAL.black);
    } else {
      R(c, x + 4, y - 1, 6, 1, PAL.black);
      R(c, x + 4, y + h, 6, 1, PAL.black);
    }
    R(c, x, y, w, h, PAL.greenDk);
    R(c, x + 1, y + 1, w - 2, h - 2, PAL.metalDk);
    const f = load.kg / cap;
    if (f > 0) {
      for (let j = 1; j < h - 1; j++) {
        for (let i = 1; i < w - 1; i++) {
          const hv = hash(i, j, 33);
          if (hv < f * 1.05) R(c, x + i, y + j, 1, 1, hv < f * 0.45 ? PAL.soilHi : PAL.soilDk);
        }
      }
    }
    // Wałek rozrzucający z tyłu
    const barCol = lowered ? PAL.cream : PAL.metalHi;
    if (dir === 'up') R(c, x + 1, y + h - 2, w - 2, 2, barCol);
    else if (dir === 'down') R(c, x + 1, y, w - 2, 2, barCol);
    else if (dir === 'left') R(c, x + w - 2, y + 1, 2, h - 2, barCol);
    else R(c, x, y + 1, 2, h - 2, barCol);
  },
  implement(c: CanvasRenderingContext2D, cx: number, cy: number, dir: Direction, id: string, lowered: boolean) {
    const vert = dir === 'up' || dir === 'down';
    const w = vert ? 14 : 5;
    const h = vert ? 5 : 14;
    const x = Math.round(cx - w / 2);
    const y = Math.round(cy - h / 2);
    const cols =
      (
        {
          plow: [PAL.metalDk, PAL.metalHi],
          seeder: [PAL.blue, PAL.blueHi],
          planter: [PAL.green, PAL.potato],
          digger: [PAL.redDk, PAL.black],
          baler: [PAL.red, PAL.cream],
          spreader: [PAL.greenDk, PAL.metalHi],
          mower: [PAL.redHi, PAL.metalHi],
          tedder: [PAL.ochre, PAL.red],
          beet_harvester: ['#c84b28', PAL.cream],
          forage_harvester: ['#3a6a34', PAL.ochre],
        } as Record<string, [string, string]>
      )[id] || [PAL.metal, PAL.metalHi];
    R(c, x, y, w, h, PAL.black);
    R(c, x + 1, y + 1, w - 2, h - 2, cols[0]);
    const n = vert ? w : h;
    for (let i = 2; i < n - 1; i += 3) {
      if (vert) R(c, x + i, y + 1, 1, h - 2, cols[1]);
      else R(c, x + 1, y + i, w - 2, 1, cols[1]);
    }
    if (!lowered) {
      if (vert) R(c, x, y, w, 1, PAL.cream);
      else R(c, x, y, 1, h, PAL.cream);
    }
  },
};

function rotCW(g: string[]): string[] {
  const H = g.length;
  const W = g[0].length;
  const out: string[] = [];
  for (let r = 0; r < W; r++) {
    let s = '';
    for (let c = 0; c < H; c++) s += g[H - 1 - c][r];
    out.push(s);
  }
  return out;
}

function gridToCanvas(grid: string[], pal: Record<string, string>): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = grid[0].length;
  cv.height = grid.length;
  const c = cv.getContext('2d')!;
  grid.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] !== '.') R(c, x, y, 1, 1, pal[row[x]] || '#f0f');
    }
  });
  return cv;
}

function rotateCanvas(src: HTMLCanvasElement, turns: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const odd = turns % 2 === 1;
  c.width = odd ? src.height : src.width;
  c.height = odd ? src.width : src.height;
  const x = c.getContext('2d')!;
  x.imageSmoothingEnabled = false;
  x.translate(c.width / 2, c.height / 2);
  x.rotate((turns * Math.PI) / 2);
  x.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

let spritesBuilt = false;
export function buildVehicleSprites(): void {
  if (spritesBuilt) return;
  spritesBuilt = true;
  const treadFrame = (base: string[], f: number, rearRow: number) => {
    const w = base[0].length;
    return base.map((row, r) =>
      row
        .split('')
        .map((ch, c) => {
          if (ch !== 'K') return ch;
          const tread = r >= rearRow ? c === 1 || c === w - 2 : c === 3 || c === w - 4;
          return tread && (r + f) % 2 === 1 ? 'k' : 'K';
        })
        .join(''),
    );
  };
  const makeTractor = (base: string[], rearRow: number, pal: Record<string, string>): SpriteFrameSet => {
    const out = {} as SpriteFrameSet;
    [0, 1].forEach((f) => {
      let g = treadFrame(base, f, rearRow);
      DIRS.forEach((d) => {
        (out[d] = out[d] || [])[f] = gridToCanvas(g, pal);
        g = rotCW(g);
      });
    });
    return out;
  };
  const makeCombine = (body: string, dk: string, hi: string): SpriteFrameSet => {
    const out = {} as SpriteFrameSet;
    [0, 1].forEach((f) => {
      const up = document.createElement('canvas');
      up.width = 20;
      up.height = 26;
      SPRITES.combineUp(up.getContext('2d')!, f, body, dk, hi);
      DIRS.forEach((d, i) => {
        (out[d] = out[d] || [])[f] = i === 0 ? up : rotateCanvas(up, i);
      });
    });
    return out;
  };
  const makeStar200 = (): SpriteFrameSet => {
    const out = {} as SpriteFrameSet;
    [0, 1].forEach((f) => {
      const up = document.createElement('canvas');
      up.width = 18;
      up.height = 28;
      SPRITES.star200Up(up.getContext('2d')!, f);
      DIRS.forEach((d, i) => {
        (out[d] = out[d] || [])[f] = i === 0 ? up : rotateCanvas(up, i);
      });
    });
    return out;
  };
  SPRITES.frames.tractor = makeTractor(SPRITES.TRACTOR_GRID, 7, SPRITES.tractorPal(PAL.red, PAL.redDk, PAL.redHi));
  SPRITES.frames.tractorSKR = makeTractor(
    SPRITES.TRACTOR_GRID,
    7,
    SPRITES.tractorPal(PAL.blue, PAL.blueDk, PAL.blueHi),
  );
  SPRITES.frames.ursus360 = makeTractor(SPRITES.URSUS_C360_GRID, 8, SPRITES.ursusPal());
  SPRITES.frames.combine = makeCombine(PAL.red, PAL.redDk, PAL.redHi);
  SPRITES.frames.combineSKR = makeCombine(PAL.green, PAL.greenDk, PAL.greenHi);
  SPRITES.frames.star200 = makeStar200();
}

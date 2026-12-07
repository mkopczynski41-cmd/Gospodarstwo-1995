import { BEHIND, COLS, CONFIG, LAYOUT, LIVESTOCK, MAP_H, MAP_W, PLANTS, ROWS, SHED_SLOTS, ST, TILE, TS, VEH } from './config';
import { currentFieldTile, dust, serviceVehiclePosHelper, workDefForSafe } from './renderHelpers';
import { MAP } from './map';
import { drawPlate, drawText, PAL, R, SPRITES, textWidth } from './sprites';
import {
  AV,
  equipmentFreeCount,
  GAME_STATE,
  getOwnedVehicleIds,
  getWorkerForVehicle,
  isVehicleDrivenByWorker,
  RT,
  vehicleKindOf,
} from './state';
import type { LivestockId, PlantId, SeasonId, ServiceJob, VehicleId, VehicleState } from './types';
import { clamp } from './utils';

const MINI = 2;

function clockString(): string {
  const totalH = (CONFIG.DAY_START_HOUR + GAME_STATE.dayTime * CONFIG.DAY_HOURS) % 24;
  const hh = Math.floor(totalH);
  const mm = Math.floor((totalH - hh) * 6) * 10;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function miniTileColor(t: { s: number; c: string | null }, owned: boolean): string {
  if (!owned) return '#6b6a3a';
  switch (t.s) {
    case ST.FALLOW:
      return '#8a8243';
    case ST.PLOWED:
      return '#5a3d27';
    case ST.SOWN:
      return '#6e5038';
    case ST.GROWING:
      return t.c === 'wheat'
        ? '#86a03d'
        : t.c === 'rapeseed'
          ? '#a0a836'
          : t.c === 'beet'
            ? '#4e8544'
            : t.c === 'corn'
              ? '#7ca83e'
              : '#467536';
    case ST.DUG:
      return '#b8935a';
    case ST.SWATH:
      return '#d6b34a';
    case ST.BALED:
      return '#e2c768';
    case ST.GRASS_REGROW:
      return '#485c24';
    case ST.GRASS_READY:
      return '#3f7328';
    case ST.GRASS_CUT:
      return '#688535';
    case ST.HAY_SWATH:
      return '#b5a846';
    case ST.HAY_BALED:
      return '#d8cc6a';
    default:
      return t.c === 'wheat'
        ? '#e2bd52'
        : t.c === 'rapeseed'
          ? '#edd234'
          : t.c === 'beet'
            ? '#6eb04f'
            : t.c === 'corn'
              ? '#f0c43a'
              : '#9b9640';
  }
}

export class GameRenderer {
  private cv: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private mini: HTMLCanvasElement;
  private mctx: CanvasRenderingContext2D;
  private bg: HTMLCanvasElement;
  private bctx: CanvasRenderingContext2D;
  private miniBase: HTMLCanvasElement;
  private lastBgSeason: SeasonId | null = null;

  constructor(cv: HTMLCanvasElement, mini: HTMLCanvasElement) {
    this.cv = cv;
    this.cv.width = CONFIG.VIEW_W;
    this.cv.height = CONFIG.VIEW_H;
    this.ctx = cv.getContext('2d')!;
    this.ctx.imageSmoothingEnabled = false;

    this.bg = document.createElement('canvas');
    this.bg.width = MAP_W;
    this.bg.height = MAP_H;
    this.bctx = this.bg.getContext('2d')!;
    this.bctx.imageSmoothingEnabled = false;

    this.mini = mini;
    this.mini.width = COLS * MINI;
    this.mini.height = ROWS * MINI;
    this.mctx = mini.getContext('2d')!;

    this.miniBase = document.createElement('canvas');
    this.miniBase.width = this.mini.width;
    this.miniBase.height = this.mini.height;

    const season = GAME_STATE?.poraRoku || 'wiosna';
    this.syncSeasonLayers(season);
  }

  private syncSeasonLayers(season: SeasonId): void {
    if (this.lastBgSeason === season) return;
    this.lastBgSeason = season;
    this.renderBackground(season);
    this.renderMiniBase(season);
  }

  private renderBackground(season: SeasonId): void {
    const c = this.bctx;
    const at = (x: number, y: number) => (x < 0 || y < 0 || x >= COLS || y >= ROWS ? -1 : MAP.tile[y * COLS + x]);
    for (let ty = 0; ty < ROWS; ty++) {
      for (let tx = 0; tx < COLS; tx++) {
        const t = at(tx, ty);
        const px = tx * TS;
        const py = ty * TS;
        if (t === TILE.ROAD) {
          SPRITES.road(
            c,
            px,
            py,
            tx,
            ty,
            at(tx - 1, ty) === TILE.ROAD || at(tx + 1, ty) === TILE.ROAD,
            at(tx, ty - 1) === TILE.ROAD || at(tx, ty + 1) === TILE.ROAD,
            season,
          );
        } else if (t === TILE.YARD || t === TILE.BUILD) {
          SPRITES.yard(c, px, py, tx, ty, season);
        } else if (t === TILE.WATER) {
          SPRITES.water(
            c,
            px,
            py,
            tx,
            ty,
            {
              top: at(tx, ty - 1) !== TILE.WATER,
              left: at(tx - 1, ty) !== TILE.WATER,
              right: at(tx + 1, ty) !== TILE.WATER,
              bottom: at(tx, ty + 1) !== TILE.WATER,
            },
            season,
          );
        } else {
          SPRITES.grass(c, px, py, tx, ty, season);
        }
      }
    }
    for (let ty = 0; ty < ROWS; ty++) {
      for (let tx = 0; tx < COLS; tx++) {
        if (at(tx, ty) === TILE.TREE) SPRITES.tree(c, tx * TS, ty * TS, tx, ty, season);
      }
    }
    LAYOUT.buildings.forEach((b) => {
      const fn = (SPRITES as Record<string, unknown>)[b.sprite];
      if (typeof fn === 'function') {
        (fn as (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => void).call(
          SPRITES,
          c,
          b.x * TS,
          b.y * TS,
          b.w * TS,
          b.h * TS,
        );
      }
    });
    LAYOUT.buildings.forEach((b) => {
      if (!b.label) return;
      drawPlate(c, b.label, b.x * TS + (b.w * TS) / 2, b.id === 'fuel' ? b.y * TS - 6 : b.y * TS + 6);
    });
    LAYOUT.fields.forEach((f) => drawText(c, f.name, f.x * TS + 1, f.y * TS - 7, PAL.cream, PAL.black));
  }

  private renderMiniBase(season: SeasonId): void {
    const c = this.miniBase.getContext('2d')!;
    const col: Record<number, string> =
      season === 'zima'
        ? {
            0: '#d8e3e8',
            1: '#b8c0c6',
            2: '#bcc5ca',
            3: '#cfdbe1',
            4: '#8b3a2a',
            5: '#8ca2ad',
            6: '#9dc0d4',
          }
        : season === 'jesien'
          ? {
              0: '#66682c',
              1: '#a08a64',
              2: '#857a63',
              3: '#66682c',
              4: '#8b3a2a',
              5: '#8c5a20',
              6: '#3b5d78',
            }
          : {
              0: '#55662c',
              1: '#a08a64',
              2: '#857a63',
              3: '#55662c',
              4: '#8b3a2a',
              5: '#2a3d1a',
              6: '#3b5d78',
            };
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) R(c, x * MINI, y * MINI, MINI, MINI, col[MAP.tile[y * COLS + x]]);
    }
  }

  private drawFields(camX: number, camY: number): void {
    const S = GAME_STATE;
    const ctx = this.ctx;
    const x0 = Math.floor(camX / TS);
    const y0 = Math.floor(camY / TS);
    const x1 = x0 + Math.ceil(CONFIG.VIEW_W / TS) + 1;
    const y1 = y0 + Math.ceil(CONFIG.VIEW_H / TS) + 1;
    const snowy = S.poraRoku === 'zima';
    LAYOUT.fields.forEach((f, fi) => {
      if (f.x > x1 || f.y > y1 || f.x + f.w < x0 || f.y + f.h < y0) return;
      const fs = S.fields[fi];
      for (let j = 0; j < f.h; j++) {
        for (let i = 0; i < f.w; i++) {
          const tx = f.x + i;
          const ty = f.y + j;
          if (tx < x0 || tx > x1 || ty < y0 || ty > y1) continue;
          SPRITES.fieldTile(ctx, tx * TS, ty * TS, tx, ty, fs.tiles[j * f.w + i], snowy);
        }
      }
      const px = f.x * TS;
      const py = f.y * TS;
      const pw = f.w * TS;
      const ph = f.h * TS;
      R(ctx, px - 1, py - 1, pw + 2, 1, PAL.grassDk);
      R(ctx, px - 1, py + ph, pw + 2, 1, PAL.grassDk);
      R(ctx, px - 1, py, 1, ph, PAL.grassDk);
      R(ctx, px + pw, py, 1, ph, PAL.grassDk);
      if (!fs.owned) {
        for (let x = px; x < px + pw; x += 6) {
          R(ctx, x, py - 2, 2, 3, PAL.woodDk);
          R(ctx, x, py + ph - 1, 2, 3, PAL.woodDk);
        }
        for (let y = py; y < py + ph; y += 6) {
          R(ctx, px - 2, y, 3, 2, PAL.woodDk);
          R(ctx, px + pw - 1, y, 3, 2, PAL.woodDk);
        }
        if (f.baza) {
          drawPlate(ctx, 'BAZA PGR (ETAP III)', px + pw / 2 + 1, py + 12, '#e8d27a');
        } else if (f.pgr) {
          drawPlate(ctx, 'SEKTOR PGR', px + pw / 2 + 1, py + 12, '#e8d27a');
        } else {
          R(ctx, px + pw / 2, py + 22, 2, 10, PAL.woodDk);
          drawPlate(ctx, 'NA SPRZEDAŻ', px + pw / 2 + 1, py + 10, '#e8d27a');
          drawPlate(ctx, `${f.price} PLN`, px + pw / 2 + 1, py + 20, PAL.cream);
        }
      }
      if (S.contract && S.contract.kind === 'fieldwork' && S.contract.fid === fi && S.contract.tiles) {
        const task = S.contract.task;
        const tileSet = new Set(S.contract.tiles);
        for (let j = 0; j < f.h; j++) {
          for (let i = 0; i < f.w; i++) {
            const idx = j * f.w + i;
            if (!tileSet.has(idx)) continue;
            const t = fs.tiles[idx];
            const todo = task === 'bale' ? t.s === ST.SWATH : t.s === ST.FALLOW;
            if (!todo) continue;
            const tx = f.x + i;
            const ty = f.y + j;
            if (tx < x0 || tx > x1 || ty < y0 || ty > y1) continue;
            const sx = tx * TS;
            const sy = ty * TS;
            R(ctx, sx, sy, 3, 1, '#62d2e8');
            R(ctx, sx, sy, 1, 3, '#62d2e8');
            R(ctx, sx + TS - 3, sy + TS - 1, 3, 1, '#62d2e8');
            R(ctx, sx + TS - 1, sy + TS - 3, 1, 3, '#62d2e8');
          }
        }
        drawPlate(ctx, 'FUCHA: SĄSIAD', px + pw / 2 + 1, py + ph - 10, '#62d2e8');
      }
    });
  }

  private drawSnowContract(camX: number, camY: number): void {
    const c = GAME_STATE.contract;
    if (!c || c.kind !== 'snow_plow' || !c.roadTiles || c.roadTiles.length === 0) return;
    const ctx = this.ctx;
    const x0 = Math.floor(camX / TS) - 1;
    const y0 = Math.floor(camY / TS) - 1;
    const x1 = x0 + Math.ceil(CONFIG.VIEW_W / TS) + 2;
    const y1 = y0 + Math.ceil(CONFIG.VIEW_H / TS) + 2;
    for (const tileIdx of c.roadTiles) {
      const tx = tileIdx % COLS;
      const ty = Math.floor(tileIdx / COLS);
      if (tx < x0 || tx > x1 || ty < y0 || ty > y1) continue;
      const px = tx * TS;
      const py = ty * TS;
      SPRITES.snowDrift(ctx, px, py, tx, ty);
      R(ctx, px, py, 3, 1, '#62d2e8');
      R(ctx, px, py, 1, 3, '#62d2e8');
      R(ctx, px + TS - 3, py + TS - 1, 3, 1, '#62d2e8');
      R(ctx, px + TS - 1, py + TS - 3, 1, 3, '#62d2e8');
    }
  }

  private drawZones(time: number): void {
    const ctx = this.ctx;
    const blink = (Math.sin(time * 5) + 1) / 2;
    LAYOUT.buildings.forEach((b) => {
      if (!b.zone) return;
      const z = b.zone;
      const x = z.x * TS;
      const y = z.y * TS;
      const w = z.w * TS;
      const h = z.h * TS;
      const inside = RT.zone === b.id;
      const col = inside ? '#f0dc8a' : blink > 0.5 ? '#c9a43a' : '#8f7a3a';
      for (let i = 0; i < w; i += 4) {
        R(ctx, x + i, y + 1, 2, 1, col);
        R(ctx, x + i, y + h - 2, 2, 1, col);
      }
      for (let i = 0; i < h; i += 4) {
        R(ctx, x + 1, y + i, 1, 2, col);
        R(ctx, x + w - 2, y + i, 1, 2, col);
      }
      if (inside) {
        ctx.globalAlpha = 0.18;
        R(ctx, x, y, w, h, '#f0dc8a');
        ctx.globalAlpha = 1;
      }
    });
  }

  private drawTargetMarker(time: number): void {
    if (!RT.target) return;
    const x = Math.round(RT.target.x);
    const y = Math.round(RT.target.y);
    const s = 2 + (((time * 6) | 0) % 2);
    [
      [-s - 1, -s - 1],
      [s, -s - 1],
      [-s - 1, s],
      [s, s],
    ].forEach(([a, b]) => R(this.ctx, x + a, y + b, 2, 2, '#f0dc8a'));
  }

  private drawTileHighlight(): void {
    const ft = currentFieldTile();
    if (!ft) return;
    const ctx = this.ctx;
    const x = ft.tx * TS;
    const y = ft.ty * TS;
    ctx.globalAlpha = 0.55;
    R(ctx, x, y, TS, 1, '#f0e6c4');
    R(ctx, x, y + TS - 1, TS, 1, '#f0e6c4');
    R(ctx, x, y, 1, TS, '#f0e6c4');
    R(ctx, x + TS - 1, y, 1, TS, '#f0e6c4');
    ctx.globalAlpha = 1;
  }

  private drawSprite(spr: HTMLCanvasElement, cx: number, cy: number, lift: number): number {
    const x = Math.round(cx - spr.width / 2);
    const y = Math.round(cy - spr.height / 2) - (lift || 0);
    R(this.ctx, x + 2, y + 3, spr.width, spr.height - 2, PAL.shadow);
    this.ctx.drawImage(spr, x, y);
    return y;
  }

  private labelAbove(text: string, cx: number, y: number, col: string): void {
    drawText(this.ctx, text, Math.round(cx - textWidth(text) / 2), y - 8, col, PAL.black);
  }

  private drawTractorVehicle(id: VehicleId, v: VehicleState, isActive: boolean, workerBusy: boolean): number {
    const kind = vehicleKindOf(id);
    const b = BEHIND[v.dir];
    const towDist = kind === 'ursus360' ? 18 : 17;
    const hitchStart = kind === 'ursus360' ? 9 : 8;
    const implDist = kind === 'ursus360' ? 12 : 11;
    if (v.implement === 'trailer' || v.implement === 'spreader') {
      const tcx = v.x + b[0] * towDist;
      const tcy = v.y + b[1] * towDist;
      const hx = Math.round(v.x + b[0] * hitchStart);
      const hy = Math.round(v.y + b[1] * hitchStart);
      const ex = Math.round(tcx - b[0] * 7);
      const ey = Math.round(tcy - b[1] * 7);
      R(this.ctx, Math.min(hx, ex), Math.min(hy, ey), Math.abs(ex - hx) + 1, Math.abs(ey - hy) + 1, PAL.black);
      if (v.implement === 'trailer') {
        SPRITES.trailer(this.ctx, tcx, tcy, v.dir, v.load, VEH[kind].capKg);
      } else {
        SPRITES.spreader(this.ctx, tcx, tcy, v.dir, v.load, CONFIG.SPREADER_CAP_KG, v.toolDown);
      }
    } else if (v.implement) {
      SPRITES.implement(this.ctx, v.x + b[0] * implDist, v.y + b[1] * implDist, v.dir, v.implement, v.toolDown);
    }
    const moving = (isActive && RT.moving) || workerBusy;
    const frame = moving ? ((RT.animT * 12) | 0) % 2 : 0;
    const jx = moving && v.toolDown ? ((RT.animT * 20) | 0) % 2 : 0;
    const set = SPRITES.frames[kind] || SPRITES.frames.tractor;
    return this.drawSprite(set[v.dir][frame], v.x, v.y, jx);
  }

  private drawCombineVehicle(v: VehicleState, isActive: boolean, workerBusy: boolean): number {
    const moving = (isActive && (RT.moving || v.toolDown)) || workerBusy;
    const frame = moving ? ((RT.animT * 10) | 0) % 2 : 0;
    return this.drawSprite(SPRITES.frames.combine[v.dir][frame], v.x, v.y, 0);
  }

  private drawTruckVehicle(v: VehicleState, isActive: boolean, workerBusy: boolean): number {
    const moving = (isActive && RT.moving) || workerBusy;
    const frame = moving ? ((RT.animT * 12) | 0) % 2 : 0;
    const top = this.drawSprite(SPRITES.frames.star200[v.dir][frame], v.x, v.y, 0);
    SPRITES.star200Cargo(this.ctx, v.x, v.y, v.dir, v.load, VEH.star200.capKg);
    return top;
  }

  private drawShedContents(): void {
    const shedIds = ['shed'];
    if (GAME_STATE.pgrOdblokowany) shedIds.push('shed_pgr');
    if (GAME_STATE.bazaHodowlanaOdblokowana) shedIds.push('shed_baza');
    for (const sid of shedIds) {
      const b = LAYOUT.buildings.find((o) => o.id === sid);
      if (!b) continue;
      const x0 = b.x * TS;
      const y0 = b.y * TS + 26;
      for (const id in SHED_SLOTS) {
        if (equipmentFreeCount(id) <= 0) continue;
        const [sx, sy] = SHED_SLOTS[id];
        if (id === 'trailer') SPRITES.trailer(this.ctx, x0 + sx, y0 + sy, 'up', { crop: null, kg: 0 }, 1);
        else if (id === 'spreader') SPRITES.spreader(this.ctx, x0 + sx, y0 + sy, 'up', { crop: null, kg: 0 }, 1, false);
        else SPRITES.implement(this.ctx, x0 + sx, y0 + sy, 'up', id, false);
      }
    }
  }

  private drawLivestock(time: number): void {
    const S = GAME_STATE;
    const ctx = this.ctx;
    const blink = ((time * 2) | 0) % 2 === 0;

    // Kurnik
    const coopB = LAYOUT.buildings.find((b) => b.id === 'coop');
    const coop = S.livestock.coop;
    if (coopB && coop.count > 0) {
      const henSpots: [number, number][] = [
        [10 * TS + 6, 29 * TS - 2],
        [9 * TS + 8, 28 * TS + 6],
        [12 * TS + 5, 28 * TS + 4],
        [9 * TS + 11, 27 * TS + 10],
        [12 * TS + 7, 27 * TS + 12],
      ];
      const nHens = Math.min(5, Math.max(1, Math.ceil(coop.count / 4)));
      for (let i = 0; i < nHens; i++) {
        const [bx, by] = henSpots[i];
        const dx = Math.sin(time * 0.9 + i * 2.1) * 2.2;
        const peck = ((time * 2.6 + i * 1.7) | 0) % 3 === 0;
        SPRITES.hen(ctx, bx + dx, by, peck, i % 2 === 1);
      }
      if (coop.feed <= 0 && blink) {
        this.labelAbove('BRAK PASZY', coopB.x * TS + (coopB.w * TS) / 2, coopB.y * TS + 2, '#ff7a64');
      } else if (coop.pending >= LIVESTOCK.coop.productCap && blink) {
        this.labelAbove('JAJA PEŁNO', coopB.x * TS + (coopB.w * TS) / 2, coopB.y * TS + 2, '#e8d27a');
      }
    }

    // Chlewnia
    const pigB = LAYOUT.buildings.find((b) => b.id === 'pigsty');
    const pig = S.livestock.pigsty;
    if (pigB && pig) {
      const pbx = pigB.x * TS;
      const pby = pigB.y * TS;
      const pbw = pigB.w * TS;
      if (!pig.unlocked) {
        const dx = pbx + Math.floor((pbw - 20) / 2);
        const dy = pby + 28;
        for (let k = 0; k < 16; k++) {
          R(ctx, dx + 2 + k, dy + k, 2, 1, PAL.wood);
          R(ctx, dx + 17 - k, dy + k, 2, 1, PAL.wood);
        }
        drawPlate(ctx, 'DO REMONTU', pbx + pbw / 2, pby + 38, '#e8d27a');
      } else if (pig.count > 0) {
        const pigSpots: [number, number][] = [
          [10 * TS + 10, 24 * TS - 2],
          [12 * TS + 4, 24 * TS + 1],
          [13 * TS + 12, 24 * TS - 1],
          [14 * TS + 6, 24 * TS + 2],
        ];
        const weights = pig.pigWeights || [];
        const nPigs = Math.min(4, Math.max(1, Math.ceil(pig.count / 3)));
        for (let i = 0; i < nPigs; i++) {
          const [px, py] = pigSpots[i];
          const dx = Math.sin(time * 0.7 + i * 1.9) * 2.1;
          const bob = ((time * 2.1 + i * 1.3) | 0) % 2 === 0;
          const ready = (weights[i] || 0) >= CONFIG.PIG_TARGET_KG;
          SPRITES.pig(ctx, px + dx, py, bob, ready);
        }
        const readyPigs = weights.filter((w) => w >= CONFIG.PIG_TARGET_KG).length;
        if ((pig.feed <= 0 || (pig.feed2 ?? 0) <= 0) && blink) {
          this.labelAbove('BRAK PASZY', pbx + pbw / 2, pby + 2, '#ff7a64');
        } else if (readyPigs > 0 && blink) {
          this.labelAbove(`TUCZNIKI: ${readyPigs}`, pbx + pbw / 2, pby + 2, '#e8d27a');
        }
      }
    }

    // Obora
    const cowB = LAYOUT.buildings.find((b) => b.id === 'cowshed');
    const cow = S.livestock.cowshed;
    if (cowB) {
      const bx = cowB.x * TS;
      const by = cowB.y * TS;
      const bw = cowB.w * TS;
      if (!cow.unlocked) {
        // Deski na drzwiach + tabliczka remontu
        const dx = bx + Math.floor((bw - 20) / 2);
        const dy = by + 28;
        for (let k = 0; k < 16; k++) {
          R(ctx, dx + 2 + k, dy + k, 2, 1, PAL.wood);
          R(ctx, dx + 17 - k, dy + k, 2, 1, PAL.wood);
        }
        drawPlate(ctx, 'DO REMONTU', bx + bw / 2, by + 38, '#e8d27a');
      } else if (cow.count > 0) {
        SPRITES.milkCan(ctx, bx + 14, by + 40);
        if (cow.pending >= 30) SPRITES.milkCan(ctx, bx + 46, by + 40);
        if (cow.pending >= 100) SPRITES.milkCan(ctx, bx + 51, by + 41);

        const cowSpots: [number, number][] = [
          [12 * TS + 8, 29 * TS + 5],
          [15 * TS + 11, 26 * TS + 8],
          [13 * TS + 10, 26 * TS + 9],
        ];
        const nCows = Math.min(3, Math.max(1, Math.ceil(cow.count / 2)));
        for (let i = 0; i < nCows; i++) {
          const [cx, cy] = cowSpots[i];
          const dx = Math.sin(time * 0.45 + i * 2.0) * 2.0;
          const bob = ((time * 1.6 + i * 1.9) | 0) % 2 === 0;
          SPRITES.cow(ctx, cx + dx, cy, bob);
        }

        const checks: [LivestockId, string][] = [['cowshed', 'MLEKO PEŁNO']];
        if ((cow.feed <= 0 || (cow.feed2 ?? 0) <= 0) && blink) {
          this.labelAbove(cow.feed <= 0 ? 'BRAK SIANA' : 'BRAK ZBOŻA', bx + bw / 2, by + 2, '#ff7a64');
        } else if (cow.pending >= LIVESTOCK.cowshed.productCap && blink) {
          this.labelAbove(checks[0][1], bx + bw / 2, by + 2, '#e8d27a');
        }
      }
    }

    // Wielka Chlewnia PGR (Etap III)
    if (S.bazaHodowlanaOdblokowana) {
      const pigPgrB = LAYOUT.buildings.find((b) => b.id === 'pigsty_pgr');
      const pigPgr = S.livestock.pigsty_pgr;
      if (pigPgrB && pigPgr && pigPgr.unlocked && pigPgr.count > 0) {
        const pbx = pigPgrB.x * TS;
        const pby = pigPgrB.y * TS;
        const pbw = pigPgrB.w * TS;
        const pigSpots: [number, number][] = [
          [pbx + 12, pby + 4 * TS - 2],
          [pbx + 30, pby + 4 * TS + 1],
          [pbx + 48, pby + 4 * TS - 1],
          [pbx + 66, pby + 4 * TS + 2],
          [pbx + 84, pby + 4 * TS - 2],
        ];
        const weights = pigPgr.pigWeights || [];
        const nPigs = Math.min(5, Math.max(1, Math.ceil(pigPgr.count / 10)));
        for (let i = 0; i < nPigs; i++) {
          const [px, py] = pigSpots[i];
          const dx = Math.sin(time * 0.7 + i * 1.9) * 2.1;
          const bob = ((time * 2.1 + i * 1.3) | 0) % 2 === 0;
          const ready = (weights[i] || 0) >= CONFIG.PIG_TARGET_KG;
          SPRITES.pig(ctx, px + dx, py, bob, ready);
        }
        const readyPigs = weights.filter((w) => w >= CONFIG.PIG_TARGET_KG).length;
        if ((pigPgr.feed <= 0 || (pigPgr.feed2 ?? 0) <= 0) && blink) {
          this.labelAbove('BRAK PASZY', pbx + pbw / 2, pby + 2, '#ff7a64');
        } else if (readyPigs > 0 && blink) {
          this.labelAbove(`TUCZNIKI: ${readyPigs}`, pbx + pbw / 2, pby + 2, '#e8d27a');
        }
      }

      // Wielka Obora Mleczna PGR (Etap III)
      const cowPgrB = LAYOUT.buildings.find((b) => b.id === 'cowshed_pgr');
      const cowPgr = S.livestock.cowshed_pgr;
      if (cowPgrB && cowPgr && cowPgr.unlocked && cowPgr.count > 0) {
        const bx = cowPgrB.x * TS;
        const by = cowPgrB.y * TS;
        const bw = cowPgrB.w * TS;
        SPRITES.milkCan(ctx, bx + 12, by + 56);
        if (cowPgr.pending >= 100) SPRITES.milkCan(ctx, bx + 18, by + 56);
        if (cowPgr.pending >= 300) SPRITES.milkCan(ctx, bx + 78, by + 56);
        if (cowPgr.pending >= 600) SPRITES.milkCan(ctx, bx + 84, by + 57);

        const cowSpots: [number, number][] = [
          [bx + 14, by + 4 * TS + 4],
          [bx + 36, by + 4 * TS + 2],
          [bx + 60, by + 4 * TS + 5],
          [bx + 82, by + 4 * TS + 3],
        ];
        const nCows = Math.min(4, Math.max(1, Math.ceil(cowPgr.count / 7)));
        for (let i = 0; i < nCows; i++) {
          const [cx, cy] = cowSpots[i];
          const dx = Math.sin(time * 0.45 + i * 2.0) * 2.0;
          const bob = ((time * 1.6 + i * 1.9) | 0) % 2 === 0;
          SPRITES.cow(ctx, cx + dx, cy, bob);
        }
        if ((cowPgr.feed <= 0 || (cowPgr.feed2 ?? 0) <= 0) && blink) {
          this.labelAbove(cowPgr.feed <= 0 ? 'BRAK SIANA' : 'BRAK ZBOŻA', bx + bw / 2, by + 2, '#ff7a64');
        } else if (cowPgr.pending >= LIVESTOCK.cowshed_pgr.productCap && blink) {
          this.labelAbove('ZBIORNIK PEŁNY', bx + bw / 2, by + 2, '#e8d27a');
        }
      }
    }
  }

  private drawVehicles(time: number): void {
    const S = GAME_STATE;
    const list = getOwnedVehicleIds().sort((a, b) => S.vehicles[a].y - S.vehicles[b].y);
    list.forEach((id) => {
      const v = S.vehicles[id];
      const kind = vehicleKindOf(id);
      const act = id === S.active;
      const wk = getWorkerForVehicle(id);
      const workerBusy = Boolean(wk);
      const top =
        kind === 'combine'
          ? this.drawCombineVehicle(v, act, workerBusy)
          : kind === 'star200'
            ? this.drawTruckVehicle(v, act, workerBusy)
            : this.drawTractorVehicle(id, v, act, workerBusy);
      const blink = ((time * 3) | 0) % 2 === 0;
      const w = workDefForSafe(id);
      if (wk) {
        const shortName = wk.name.replace(/^Pan\s+/i, '').toUpperCase();
        this.labelAbove(`${shortName}: ${wk.taskLabel}`, v.x, top, '#7cd4f0');
      } else if (act && v.toolDown && w) this.labelAbove(w.verb, v.x, top, '#f0e6c4');
      else if (v.broken && blink) this.labelAbove('AWARIA', v.x, top, '#ff7a64');
      else if (v.fuel <= 0 && blink) this.labelAbove('BRAK ROPY', v.x, top, '#ff7a64');
      else if (act && list.length > 1) {
        R(this.ctx, Math.round(v.x) - 2, top - 6, 5, 1, '#f0dc8a');
        R(this.ctx, Math.round(v.x) - 1, top - 5, 3, 1, '#f0dc8a');
        R(this.ctx, Math.round(v.x), top - 4, 1, 1, '#f0dc8a');
      }
    });
  }

  private drawPlantsStatus(time: number): void {
    const S = GAME_STATE;
    if (!S.przetworniaOdblokowana) return;
    const ctx = this.ctx;
    const blink = ((time * 2) | 0) % 2 === 0;
    (['mill', 'oilmill', 'dairy', 'distillery'] as PlantId[]).forEach((pid) => {
      const b = LAYOUT.buildings.find((o) => o.id === pid);
      if (!b) return;
      const st = S.plants[pid];
      const cfg = PLANTS[pid];
      const cx = b.x * TS + (b.w * TS) / 2;
      const by = b.y * TS;
      const ready = Math.floor(st.output);
      const inp = Math.floor(st.input);
      if (ready > 0) {
        drawPlate(ctx, `GOTOWE: ${ready} ${cfg.outputUnit.toUpperCase()}`, cx, by - 4, '#a8d080');
      } else if (inp > 0 && blink) {
        drawPlate(ctx, `PRACUJE (${inp} ${cfg.inputUnit.toUpperCase()})`, cx, by - 4, '#e8d27a');
      }
    });
  }

  private drawServices(time: number): void {
    GAME_STATE.services.forEach((job: ServiceJob) => {
      const pos = serviceVehiclePosHelper(job);
      if (!pos) return;
      const set =
        CONFIG.SERVICES[job.kind].vehicle === 'combine' ? SPRITES.frames.combineSKR : SPRITES.frames.tractorSKR;
      const top = this.drawSprite(set[pos.dir][((time * 10) | 0) % 2], pos.x, pos.y, 0);
      this.labelAbove('SKR', pos.x, top, '#a8d080');
      if (Math.random() < 0.3) dust(pos.x, pos.y, job.kind === 'harvest_wheat' ? '#c9b26a' : PAL.soilHi, 1);
    });
  }

  private drawParticles(): void {
    RT.particles.forEach((p) => {
      this.ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
      R(this.ctx, p.x, p.y, p.size, p.size, p.col);
    });
    this.ctx.globalAlpha = 1;
  }

  private drawPopups(): void {
    RT.popups.forEach((p) => {
      this.ctx.globalAlpha = clamp(p.t / 0.5, 0, 1);
      drawText(this.ctx, p.text, Math.round(p.x - textWidth(p.text) / 2), Math.round(p.y), p.col, PAL.black);
    });
    this.ctx.globalAlpha = 1;
  }

  private drawWeatherOverlay(time: number): void {
    const S = GAME_STATE;
    const ctx = this.ctx;
    if (S.weather === 'rain') {
      ctx.fillStyle = 'rgba(175, 212, 245, 0.42)';
      for (let i = 0; i < 65; i++) {
        const rx = ((i * 53 + time * 110) % (this.cv.width + 40)) - 20;
        const ry = ((i * 37 + time * 260) % (this.cv.height + 20)) - 10;
        ctx.fillRect(rx | 0, ry | 0, 1, 5);
        ctx.fillRect((rx - 1) | 0, (ry + 4) | 0, 1, 3);
      }
    } else if (S.weather === 'snow') {
      ctx.fillStyle = 'rgba(244, 250, 255, 0.85)';
      for (let i = 0; i < 55; i++) {
        const sx = (i * 67 + Math.sin(time * 1.4 + i) * 14 + time * 18) % this.cv.width;
        const sy = (i * 41 + time * 42) % this.cv.height;
        ctx.fillRect(sx | 0, sy | 0, i % 3 === 0 ? 2 : 1, i % 3 === 0 ? 2 : 1);
      }
    }
  }

  private drawNight(): void {
    const S = GAME_STATE;
    const h = (CONFIG.DAY_START_HOUR + S.dayTime * CONFIG.DAY_HOURS) % 24;
    const sInfo = CONFIG.SEASONS[S.poraRoku];
    const dStart = sInfo.dayStart;
    const dEnd = sInfo.dayEnd;
    let a = 0;
    if (h >= dEnd - 1.5 && h < dEnd + 0.5) a = ((h - (dEnd - 1.5)) / 2) * 0.48;
    else if (h >= dEnd + 0.5 || h < dStart - 0.5) a = 0.48;
    else if (h >= dStart - 0.5 && h < dStart + 1.0) a = ((dStart + 1.0 - h) / 1.5) * 0.48;
    if (a > 0) {
      this.ctx.fillStyle = `rgba(12,18,52,${a.toFixed(3)})`;
      this.ctx.fillRect(0, 0, this.cv.width, this.cv.height);
    }
  }

  private drawTopBar(time: number): void {
    const S = GAME_STATE;
    const v = AV();
    const C = VEH[vehicleKindOf(S.active)];
    const ctx = this.ctx;
    const h = (CONFIG.DAY_START_HOUR + S.dayTime * CONFIG.DAY_HOURS) % 24;
    const sInfo = CONFIG.SEASONS[S.poraRoku];
    const isNight = h >= sInfo.dayEnd || h < sInfo.dayStart;
    R(ctx, 0, 0, this.cv.width, 10, 'rgba(18,16,12,0.88)');
    const calText = `ROK ${S.rok} | ${sInfo.upper} (DZIEŃ ${S.dzienPory}/${CONFIG.DAYS_PER_SEASON})`;
    drawText(ctx, calText, 4, 3, S.poraRoku === 'zima' ? '#b8e0f5' : S.poraRoku === 'jesien' ? '#e8b664' : PAL.cream, null);
    drawText(ctx, clockString(), 118, 3, PAL.cream, null);
    R(ctx, 140, 3, 34, 5, PAL.black);
    R(ctx, 141, 4, Math.round(32 * S.dayTime), 3, isNight ? '#5b6fa8' : '#c99a3a');
    const sp = CONFIG.TIME_SPEED_LABELS[RT.timeIdx];
    drawText(ctx, sp, 178, 3, RT.timeIdx === 0 ? '#ff7a64' : RT.timeIdx > 1 ? '#e8d27a' : PAL.cream, null);
    const fuel = Math.round((v.fuel / C.tankL) * 100);
    const cond = Math.floor(v.cond);
    drawText(ctx, `ROPA ${fuel}%`, 204, 3, fuel < CONFIG.WARN_FUEL_PCT ? '#ff7a64' : PAL.cream, null);
    drawText(ctx, `STAN ${cond}%`, 246, 3, cond < CONFIG.WARN_COND_PCT ? '#ff7a64' : PAL.cream, null);
    drawText(ctx, v.load.kg > 0 ? `ŁAD. ${Math.round(v.load.kg)}` : 'ŁAD. 0', 288, 3, PAL.cream, null);
    if (S.weather === 'rain') {
      drawText(ctx, 'DESZCZ', 336, 3, '#7cd4f0', null);
    } else if (S.weather === 'snow') {
      drawText(ctx, 'ŚNIEG', 336, 3, '#e8f4fa', null);
    } else if (S.poraRoku === 'jesien') {
      drawText(ctx, 'BŁOTO', 336, 3, '#c99a5a', null);
    }
    if (S.services.length) drawText(ctx, `SKR ${S.services.length}`, 370, 3, '#a8d080', null);
    const cash = `${Math.round(S.cash)} PLN`;
    drawText(ctx, cash, this.cv.width - 4 - textWidth(cash), 3, S.cash < 0 ? '#ff7a64' : '#e8d27a', null);
    if (RT.timeIdx === 0 && ((time * 2) | 0) % 2 === 0) {
      const t = 'PAUZA  (P)';
      R(ctx, this.cv.width / 2 - 30, 150, 60, 14, 'rgba(18,16,12,0.85)');
      drawText(ctx, t, Math.round(this.cv.width / 2 - textWidth(t) / 2), 155, '#e8d27a', null);
    }
  }

  private drawFade(): void {
    if (RT.fade <= 0) return;
    const ctx = this.ctx;
    ctx.globalAlpha = clamp(RT.fade / 0.8, 0, 1);
    R(ctx, 0, 0, this.cv.width, this.cv.height, '#05060c');
    drawText(ctx, 'ZZZ...', Math.round(this.cv.width / 2 - textWidth('ZZZ...') / 2), 148, '#8f9ab8', null);
    drawText(ctx, RT.fadeText, Math.round(this.cv.width / 2 - textWidth(RT.fadeText) / 2), 160, '#e8d27a', null);
    ctx.globalAlpha = 1;
  }

  private updateCamera(dt: number): void {
    const v = AV();
    let fx = v.x;
    let fy = v.y;
    if (RT.camFocus) {
      if (performance.now() < RT.camFocus.until) {
        fx = RT.camFocus.x;
        fy = RT.camFocus.y;
      } else {
        RT.camFocus = null;
      }
    }
    const tx = clamp(fx - CONFIG.VIEW_W / 2, 0, MAP_W - CONFIG.VIEW_W);
    const ty = clamp(fy - CONFIG.VIEW_H / 2, 0, MAP_H - CONFIG.VIEW_H);
    if (!RT.camInit) {
      RT.cam.x = tx;
      RT.cam.y = ty;
      RT.camInit = true;
      return;
    }
    const k = Math.min(1, dt * 8);
    RT.cam.x += (tx - RT.cam.x) * k;
    RT.cam.y += (ty - RT.cam.y) * k;
  }

  public render(time: number, dt: number): void {
    this.syncSeasonLayers(GAME_STATE.poraRoku);
    this.updateCamera(dt);
    const cx = Math.round(RT.cam.x);
    const cy = Math.round(RT.cam.y);
    this.ctx.save();
    this.ctx.translate(-cx, -cy);
    this.ctx.drawImage(this.bg, 0, 0);
    this.drawFields(cx, cy);
    this.drawSnowContract(cx, cy);
    this.drawZones(time);
    this.drawTileHighlight();
    this.drawTargetMarker(time);
    this.drawShedContents();
    this.drawLivestock(time);
    SPRITES.manurePile(this.ctx, 10 * TS + 8, 15 * TS + 8, GAME_STATE.manure);
    if (GAME_STATE.pgrOdblokowany) {
      SPRITES.manurePile(this.ctx, 76 * TS + 8, 19 * TS + 8, GAME_STATE.manure);
    }
    if (GAME_STATE.bazaHodowlanaOdblokowana) {
      SPRITES.manurePile(this.ctx, 75 * TS + 10, 51 * TS + 6, GAME_STATE.manurePgr);
    }

    this.drawPlantsStatus(time);

    // Zaciemnienie zablokowanych kwadrantów w widoku kamery
    const borderPxX = CONFIG.PGR_BORDER_X * TS;
    const borderPxY = CONFIG.SECTOR_Y_BORDER * TS;
    const shadeArea = (rx: number, ry: number, rw: number, rh: number) => {
      const ix0 = Math.max(cx, rx);
      const iy0 = Math.max(cy, ry);
      const ix1 = Math.min(cx + CONFIG.VIEW_W, rx + rw);
      const iy1 = Math.min(cy + CONFIG.VIEW_H, ry + rh);
      if (ix1 > ix0 && iy1 > iy0) {
        this.ctx.fillStyle = 'rgba(8, 10, 14, 0.55)';
        this.ctx.fillRect(ix0, iy0, ix1 - ix0, iy1 - iy0);
      }
    };
    if (!GAME_STATE.przetworniaOdblokowana) {
      shadeArea(0, borderPxY, borderPxX, MAP_H - borderPxY);
    }
    if (!GAME_STATE.pgrOdblokowany) {
      shadeArea(borderPxX, 0, MAP_W - borderPxX, MAP_H);
    } else if (!GAME_STATE.bazaHodowlanaOdblokowana) {
      shadeArea(borderPxX, borderPxY, MAP_W - borderPxX, MAP_H - borderPxY);
    }

    const gx = borderPxX;
    const gy = 29 * TS;
    SPRITES.pgrBarrier(this.ctx, gx, gy, GAME_STATE.pgrOdblokowany);
    if (!GAME_STATE.pgrOdblokowany) {
      drawPlate(this.ctx, 'TERENY PO PGR', gx, gy - 22, '#e8d27a');
      drawPlate(this.ctx, 'WYKUP 25 000 PLN', gx, gy - 11, PAL.cream);
    }

    const bxGate = 84 * TS;
    SPRITES.pgrBarrierH(this.ctx, bxGate, borderPxY, GAME_STATE.bazaHodowlanaOdblokowana);
    if (!GAME_STATE.bazaHodowlanaOdblokowana) {
      drawPlate(this.ctx, 'BAZA HODOWLANA PGR', bxGate + 8, borderPxY - 20, '#e8d27a');
      drawPlate(this.ctx, 'WYKUP 45 000 PLN', bxGate + 8, borderPxY - 9, PAL.cream);
    }

    const e4Gate = 30 * TS;
    SPRITES.pgrBarrierH(this.ctx, e4Gate, borderPxY, GAME_STATE.przetworniaOdblokowana);
    if (!GAME_STATE.przetworniaOdblokowana) {
      drawPlate(this.ctx, 'STREFA PRZETWÓRCZA', e4Gate + 8, borderPxY - 20, '#e8d27a');
      drawPlate(
        this.ctx,
        GAME_STATE.bazaHodowlanaOdblokowana ? 'WYKUP 120 000 PLN' : 'WYMAGA ETAPU III',
        e4Gate + 8,
        borderPxY - 9,
        PAL.cream,
      );
    }

    const e4GateE = 59 * TS;
    SPRITES.pgrBarrier(this.ctx, borderPxX, e4GateE, GAME_STATE.przetworniaOdblokowana);
    if (!GAME_STATE.przetworniaOdblokowana) {
      drawPlate(this.ctx, 'STREFA PRZETWÓRCZA', borderPxX, e4GateE - 22, '#e8d27a');
      drawPlate(
        this.ctx,
        GAME_STATE.bazaHodowlanaOdblokowana ? 'WYKUP 120 000 PLN' : 'WYMAGA ETAPU III',
        borderPxX,
        e4GateE - 11,
        PAL.cream,
      );
    }

    this.drawServices(time);
    this.drawVehicles(time);
    this.drawParticles();
    this.drawPopups();
    this.ctx.restore();
    this.drawWeatherOverlay(time);
    this.drawNight();
    this.drawTopBar(time);
    this.drawFade();
  }

  public renderMinimap(): void {
    const S = GAME_STATE;
    this.syncSeasonLayers(S.poraRoku);
    const mctx = this.mctx;
    mctx.drawImage(this.miniBase, 0, 0);
    if (S.contract && S.contract.kind === 'snow_plow' && S.contract.roadTiles) {
      for (const tileIdx of S.contract.roadTiles) {
        const tx = tileIdx % COLS;
        const ty = Math.floor(tileIdx / COLS);
        R(mctx, tx * MINI, ty * MINI, MINI, MINI, '#62d2e8');
      }
    }
    LAYOUT.fields.forEach((f, fi) => {
      const fs = S.fields[fi];
      const fwSet =
        S.contract && S.contract.kind === 'fieldwork' && S.contract.fid === fi && S.contract.tiles
          ? new Set(S.contract.tiles)
          : null;
      for (let j = 0; j < f.h; j++) {
        for (let i = 0; i < f.w; i++) {
          const idx = j * f.w + i;
          const t = fs.tiles[idx];
          const isContractTodo =
            fwSet?.has(idx) && (S.contract?.task === 'bale' ? t.s === ST.SWATH : t.s === ST.FALLOW);
          R(
            mctx,
            (f.x + i) * MINI,
            (f.y + j) * MINI,
            MINI,
            MINI,
            isContractTodo ? '#62d2e8' : miniTileColor(t, fs.owned),
          );
        }
      }
    });
    LAYOUT.buildings.forEach((b) => {
      if (b.zone) R(mctx, b.zone.x * MINI, b.zone.y * MINI, b.zone.w * MINI, b.zone.h * MINI, '#e8d27a');
    });
    const bx = CONFIG.PGR_BORDER_X * MINI;
    const by = CONFIG.SECTOR_Y_BORDER * MINI;
    mctx.fillStyle = 'rgba(8, 10, 14, 0.74)';
    if (!S.przetworniaOdblokowana) {
      mctx.fillRect(0, by, bx, this.mini.height - by);
    }
    if (!S.pgrOdblokowany) {
      mctx.fillRect(bx, 0, this.mini.width - bx, this.mini.height);
    } else if (!S.bazaHodowlanaOdblokowana) {
      mctx.fillRect(bx, by, this.mini.width - bx, this.mini.height - by);
    }
    R(mctx, bx, 0, 1, by, S.pgrOdblokowany ? '#7ca468' : '#e8a050');
    R(mctx, bx, by, 1, this.mini.height - by, S.przetworniaOdblokowana ? '#7ca468' : '#e8a050');
    R(mctx, 0, by, bx, 1, S.przetworniaOdblokowana ? '#7ca468' : '#e8a050');
    R(mctx, bx, by, this.mini.width - bx, 1, S.bazaHodowlanaOdblokowana ? '#7ca468' : '#e8a050');
    S.services.forEach((job) => {
      const p = serviceVehiclePosHelper(job);
      if (p) R(mctx, (p.x / TS) * MINI - 1, (p.y / TS) * MINI - 1, 4, 4, '#a8d080');
    });
    getOwnedVehicleIds().forEach((id) => {
      const v = S.vehicles[id];
      const kind = vehicleKindOf(id);
      const x = (v.x / TS) * MINI;
      const y = (v.y / TS) * MINI;
      const act = id === S.active;
      const worker = isVehicleDrivenByWorker(id);
      R(mctx, x - 2, y - 2, 5, 5, act ? '#ffffff' : worker ? '#7cd4f0' : '#1c1a16');
      R(
        mctx,
        x - 1,
        y - 1,
        3,
        3,
        kind === 'tractor'
          ? '#d6553f'
          : kind === 'ursus360'
            ? '#e69438'
            : kind === 'star200'
              ? '#3ad29f'
              : '#e2b44a',
      );
    });
    const vx = (RT.cam.x / TS) * MINI;
    const vy = (RT.cam.y / TS) * MINI;
    const vw = (CONFIG.VIEW_W / TS) * MINI;
    const vh = (CONFIG.VIEW_H / TS) * MINI;
    mctx.strokeStyle = '#f0e6c4';
    mctx.lineWidth = 1;
    mctx.strokeRect(Math.round(vx) + 0.5, Math.round(vy) + 0.5, Math.round(vw) - 1, Math.round(vh) - 1);
  }
}

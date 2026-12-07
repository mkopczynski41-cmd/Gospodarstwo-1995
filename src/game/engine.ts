import { soundEngine } from './audio';
import {
  ANIMAL_PRODUCTS,
  BEHIND,
  COLS,
  CONFIG,
  CROPS,
  DIRV,
  EQUIP,
  LAYOUT,
  LIVESTOCK,
  MAP_H,
  MAP_W,
  PLANTS,
  ST,
  ST_NAMES,
  TS,
  VEH,
} from './config';
import { collides, MAP, tileIndexAt } from './map';
import { PAL } from './sprites';
import {
  absDayFromCalendar,
  AV,
  calendarFromAbsDay,
  canSwitchVehicle,
  capOf,
  createNewState,
  equipmentFreeCount,
  equipmentOwnedCount,
  GAME_STATE,
  getControllableVehicleIds,
  getOwnedVehicleIds,
  getWorkers,
  hasCargoBed,
  isEquipmentLoanedOut,
  isTractor,
  isTruck,
  isVehicleDrivenByWorker,
  makeDailyFinanceEntry,
  makeVehicle,
  midnightIndex,
  migrateState,
  nextVehicleId,
  otherVehicleId,
  pigAvgWeight,
  pigReadyCount,
  resetRuntime,
  RT,
  setGameState,
  totalGameDays,
  vehicleCountByKind,
  vehicleDisplayName,
  vehicleKindOf,
  workDefFor,
} from './state';
import type {
  ActiveContract,
  AnimalProductId,
  CargoId,
  ContextInfo,
  ContextOption,
  ContractOffer,
  CropId,
  DailyFinanceEntry,
  EquipmentId,
  FieldTile,
  FinanceCategory,
  GameState,
  LivestockId,
  LogType,
  PlantId,
  ProcessedProductId,
  RadioEvent,
  RadioEventKind,
  SeasonalContractGoods,
  SeasonalContractOffer,
  SeasonId,
  ServiceJob,
  ServiceKind,
  ShuttleRoute,
  ShuttleSourceFilter,
  VehicleId,
  VehicleKind,
  WeatherId,
  WorkDef,
  WorkerState,
} from './types';
import { clamp, fmtKg, fmtMoney, fmtPrice, rotOffset, round2, zag } from './utils';

/* ---------- log i efekty ---------- */
export function logMsg(text: string, type: LogType = 'info'): void {
  const S = GAME_STATE;
  S.log.unshift({ d: S.day, t: text, k: type });
  if (S.log.length > 80) S.log.length = 80;
  RT.logDirty = true;
}

export function throttledLog(key: string, text: string, type: LogType = 'info', sec = 3): void {
  const now = performance.now() / 1000;
  if ((RT.throttle[key] || 0) > now) return;
  RT.throttle[key] = now + sec;
  logMsg(text, type);
}

export function popup(x: number, y: number, text: string, col?: string): void {
  RT.popups.push({ x, y, text, col: col || '#f0e6c4', t: 1.3 });
}

export function dust(x: number, y: number, col: string, n: number): void {
  for (let i = 0; i < n; i++) {
    RT.particles.push({
      x: x + (Math.random() - 0.5) * 10,
      y: y + (Math.random() - 0.5) * 10,
      vx: (Math.random() - 0.5) * 14,
      vy: -Math.random() * 10,
      life: 0.6 + Math.random() * 0.4,
      max: 1,
      col,
      size: Math.random() > 0.6 ? 2 : 1,
    });
  }
}

export function ensureFinanceDay(s: GameState = GAME_STATE): DailyFinanceEntry {
  if (!Array.isArray(s.historiaFinansowa)) s.historiaFinansowa = [];
  let entry = s.historiaFinansowa.find((e) => e.day === s.day);
  if (!entry) {
    entry = makeDailyFinanceEntry(s.day, s.rok, s.poraRoku, s.dzienPory);
    s.historiaFinansowa.push(entry);
    s.historiaFinansowa.sort((a, b) => a.day - b.day);
    if (s.historiaFinansowa.length > 7) {
      s.historiaFinansowa = s.historiaFinansowa.slice(-7);
    }
  } else {
    entry.rok = s.rok;
    entry.poraRoku = s.poraRoku;
    entry.dzienPory = s.dzienPory;
  }
  return entry;
}

export function recordFinance(category: FinanceCategory, amount: number): void {
  if (!Number.isFinite(amount) || amount <= 0) return;
  const entry = ensureFinanceDay(GAME_STATE);
  const val = round2(amount);
  entry[category] = round2(entry[category] + val);
  if (category.startsWith('inc')) {
    entry.income = round2(entry.income + val);
  } else {
    entry.expense = round2(entry.expense + val);
  }
}

export function getSectorLabel(wx: number, wy: number): string {
  const tx = wx / TS;
  const ty = wy / TS;
  if (tx < CONFIG.PGR_BORDER_X && ty < CONFIG.SECTOR_Y_BORDER) return 'Gospodarstwo (Etap I)';
  if (tx >= CONFIG.PGR_BORDER_X && ty < CONFIG.SECTOR_Y_BORDER) return 'Sektor PGR (Etap II)';
  if (tx >= CONFIG.PGR_BORDER_X && ty >= CONFIG.SECTOR_Y_BORDER) return 'Baza Hodowlana PGR (Etap III)';
  return 'Strefa Przemysłowa (Etap IV)';
}

export function focusCameraOnField(fid: number): void {
  const f = LAYOUT.fields[fid];
  if (!f) return;
  const cx = (f.x + f.w / 2) * TS;
  const cy = (f.y + f.h / 2) * TS;
  RT.camFocus = { x: cx, y: cy, until: performance.now() + 4500 };
  RT.cam.x = clamp(cx - CONFIG.VIEW_W / 2, 0, MAP_W - CONFIG.VIEW_W);
  RT.cam.y = clamp(cy - CONFIG.VIEW_H / 2, 0, MAP_H - CONFIG.VIEW_H);
  RT.camInit = true;
}

/* ---------- pola i zagony ---------- */
export function currentFieldTile(v = AV()) {
  const i = tileIndexAt(v.x, v.y);
  if (i < 0 || MAP.field[i] < 0) return null;
  const fid = MAP.field[i];
  const idx = MAP.fieldIdx[i];
  return {
    fid,
    idx,
    tile: GAME_STATE.fields[fid].tiles[idx],
    def: LAYOUT.fields[fid],
    tx: i % COLS,
    ty: (i / COLS) | 0,
  };
}

export function isContractFieldTile(fid: number, idx: number): boolean {
  const c = GAME_STATE.contract;
  return Boolean(c && c.kind === 'fieldwork' && c.fid === fid && c.tiles?.includes(idx));
}

export function canWorkField(fid: number): boolean {
  const S = GAME_STATE;
  return S.fields[fid].owned || Boolean(S.contract && S.contract.kind === 'fieldwork' && S.contract.fid === fid);
}

export function activeSeederCrop(vid: VehicleId = GAME_STATE.active): CropId {
  const c = GAME_STATE.vehicles[vid]?.seedCrop;
  return c === 'rapeseed' || c === 'beet' || c === 'corn' ? c : 'wheat';
}

export function cropHarvestSeasons(crop: CropId, isForage = false): SeasonId[] {
  if (crop === 'corn' && isForage) return CROPS.corn.silageHarvestSeasons ?? ['lato', 'jesien'];
  return CROPS[crop].harvestSeasons;
}

export function tileMatchesCropAndState(t: FieldTile, w: WorkDef): boolean {
  if (w.task === 'plow') return t.s === ST.FALLOW || t.s === ST.SWATH;
  if (w.task === 'sow') return t.s === ST.PLOWED;
  if (w.task === 'mow') return t.s === ST.GRASS_READY;
  if (w.task === 'ted') return t.s === ST.GRASS_CUT;
  if (w.task === 'bale') return t.s === ST.SWATH || t.s === ST.HAY_SWATH;
  if (w.task === 'spread') return !t.manured && (t.s === ST.FALLOW || t.s === ST.PLOWED || t.s === ST.SWATH);
  if (w.task === 'harvest' || w.task === 'dig') {
    if (!t.c) return false;
    const cropOk = w.crops ? w.crops.includes(t.c) : t.c === w.crop;
    if (!cropOk) return false;
    if (w.forageSilage && t.c === 'corn') {
      return t.s === ST.READY || (t.s === ST.GROWING && t.g >= CONFIG.SILAGE_MIN_GROWTH);
    }
    return t.s === ST.READY;
  }
  if (w.task === 'collect') return t.s === ST.DUG || t.s === ST.BALED || t.s === ST.HAY_BALED;
  return false;
}

export function tileMatches(t: FieldTile, w: WorkDef): boolean {
  if (!tileMatchesCropAndState(t, w)) return false;
  if (w.task === 'harvest' || w.task === 'dig') {
    if (!t.c) return false;
    return cropHarvestSeasons(t.c, Boolean(w.forageSilage)).includes(GAME_STATE.poraRoku);
  }
  return true;
}

export function harvestSeasonBlockMessage(crop: CropId, isForage = false): string {
  const okSeasons = cropHarvestSeasons(crop, isForage)
    .map((s) => CONFIG.SEASONS[s].label)
    .join(', ');
  if (crop === 'corn' && !isForage) {
    return `Kukurydza (na ziarno): zbiór kombajnem tylko w ${okSeasons} (latem zbierzesz ją na sieczkę sieczkarnią Orkan Z-305).`;
  }
  if (crop === 'corn' && isForage) {
    return `Kukurydza na sieczkę (Orkan Z-305): zbiór możliwy w ${okSeasons}.`;
  }
  return `${CROPS[crop].name}: zbiór możliwy tylko w ${okSeasons}.`;
}

export function harvestSeasonBlockReason(fid: number, w: WorkDef): string | null {
  if (w.task !== 'harvest' && w.task !== 'dig') return null;
  if (countMatch(fid, w) > 0) return null;
  const S = GAME_STATE;
  const fs = S.fields[fid];
  if (!fs.owned) return null;
  const blockedTile = fs.tiles.find((t) => tileMatchesCropAndState(t, w) && !tileMatches(t, w));
  if (!blockedTile || !blockedTile.c) return null;
  return harvestSeasonBlockMessage(blockedTile.c, Boolean(w.forageSilage));
}

export function countMatch(fid: number, w: WorkDef): number {
  const S = GAME_STATE;
  const fs = S.fields[fid];
  if (!fs.owned) {
    const c = S.contract;
    if (!c || c.kind !== 'fieldwork' || c.fid !== fid || w.task !== c.task || !c.tiles) return 0;
    return c.tiles.reduce((n, idx) => n + (tileMatches(fs.tiles[idx], w) ? 1 : 0), 0);
  }
  return fs.tiles.reduce((n, t) => n + (tileMatches(t, w) ? 1 : 0), 0);
}

export function fieldCounts(fid: number) {
  const c = {
    fallow: 0,
    plowed: 0,
    grow: 0,
    gsum: 0,
    readyW: 0,
    readyP: 0,
    readyR: 0,
    readyB: 0,
    readyC: 0,
    dug: 0,
    swath: 0,
    baled: 0,
    manured: 0,
    grassRegrow: 0,
    grassGsum: 0,
    grassReady: 0,
    grassCut: 0,
    haySwath: 0,
    hayBaled: 0,
    total: 0,
  };
  GAME_STATE.fields[fid].tiles.forEach((t) => {
    c.total++;
    if (t.manured) c.manured++;
    if (t.s === ST.FALLOW) c.fallow++;
    else if (t.s === ST.PLOWED) c.plowed++;
    else if (t.s === ST.SOWN || t.s === ST.GROWING) {
      c.grow++;
      c.gsum += t.g;
    } else if (t.s === ST.READY) {
      if (t.c === 'wheat') c.readyW++;
      else if (t.c === 'rapeseed') c.readyR++;
      else if (t.c === 'beet') c.readyB++;
      else if (t.c === 'corn') c.readyC++;
      else c.readyP++;
    } else if (t.s === ST.DUG) c.dug++;
    else if (t.s === ST.SWATH) c.swath++;
    else if (t.s === ST.BALED) c.baled++;
    else if (t.s === ST.GRASS_REGROW) {
      c.grassRegrow++;
      c.grassGsum += t.g;
    } else if (t.s === ST.GRASS_READY) c.grassReady++;
    else if (t.s === ST.GRASS_CUT) c.grassCut++;
    else if (t.s === ST.HAY_SWATH) c.haySwath++;
    else if (t.s === ST.HAY_BALED) c.hayBaled++;
  });
  return c;
}

export function fieldBusy(fid: number): boolean {
  return GAME_STATE.services.some((j) => j.fid === fid);
}

export function fieldHint(fid: number): string {
  const S = GAME_STATE;
  const c = fieldCounts(fid);
  if (LAYOUT.fields[fid]?.kind === 'meadow') {
    if (c.hayBaled) return 'Bele siana leżą na łące — podczep przyczepę D-47 i zwieź siano do stodoły.';
    if (c.haySwath) return 'Pokos siana — sprasuj go prasą Sipma Z-224 (lub zamów prasę z SKR).';
    if (c.grassCut) return 'Skoszona trawa — przetrząśnij ją przetrząsarką lub odczekaj 1 dzień, aż wyschnie.';
    if (c.grassReady) return 'Trawa dojrzała do koszenia — podczep kosiarkę rotacyjną Z-042 w wiacie.';
    if (c.grassRegrow) return `Trawa odrasta (${Math.round((c.grassGsum / c.grassRegrow) * 100)}%).`;
    return '';
  }
  if (S.poraRoku === 'zima') {
    if (c.baled || c.hayBaled || c.dug) {
      return 'Zima: zwieź gotowe bele lub wykopane ziemniaki przyczepą D-47 (inne prace polowe wstrzymane).';
    }
    return 'Zima: ziemia zamarznięta — prace polowe wstrzymane do wiosny.';
  }
  if (c.readyW) {
    return S.poraRoku === 'lato'
      ? 'Pszenica dojrzała — zbiera ją kombajn Bizon Z056 (albo usługa SKR).'
      : 'Pszenica dojrzała — zbiór zbóż kombajnem możliwy jest tylko latem.';
  }
  if (c.readyR) {
    return S.poraRoku === 'lato'
      ? 'Rzepak dojrzały — zbiera go kombajn Bizon Z056 (albo usługa SKR).'
      : 'Rzepak dojrzały — zbiór kombajnem możliwy jest tylko latem.';
  }
  if (c.readyC) {
    if (S.poraRoku === 'lato') {
      return 'Kukurydza — latem zbierzesz ją na sieczkę sieczkarnią Orkan Z-305 (na ziarno Bizonem dopiero jesienią).';
    }
    if (S.poraRoku === 'jesien') {
      return 'Kukurydza dojrzała — zbiera ją sieczkarnia Orkan Z-305 lub kombajn Bizon Z056 (albo SKR).';
    }
    return 'Kukurydza dojrzała — zbiór na sieczkę latem (Orkan Z-305), na ziarno jesienią (Bizon Z056).';
  }
  if (c.readyB) {
    return S.poraRoku === 'jesien'
      ? 'Buraki cukrowe dojrzałe — zbiera je kombajn buraczany Neptun Z-413.'
      : 'Buraki cukrowe dojrzałe — zbiór kombajnem Neptun Z-413 dopiero jesienią.';
  }
  if (c.baled) return 'Bele słomy leżą na polu — podczep w wiacie przyczepę i zwieź je do stodoły.';
  if (c.swath) return 'Pokos słomy po żniwach — sprasuj go prasą (albo SKR) lub zaorz pługiem (+10% plonu).';
  if (c.dug) return 'Wykopane ziemniaki leżą na polu — podczep w wiacie przyczepę i zbierz je.';
  if (c.readyP) {
    return S.poraRoku === 'jesien'
      ? 'Ziemniaki do wykopania — potrzebna kopaczka (Agroma) albo usługa SKR.'
      : 'Ziemniaki dojrzałe — wykopki dopiero jesienią.';
  }
  if (c.plowed) {
    if (S.poraRoku !== 'wiosna') {
      return 'Zaorane — siew i sadzenie wszystkich upraw odbywa się wiosną.';
    }
    return 'Zaorane — podczep w wiacie siewnik (pszenica/rzepak/buraki/kukurydza) albo sadzarkę (ziemniaki).';
  }
  if (c.fallow) return 'Ugór — podczep w wiacie pług (możesz też wcześniej rozrzucić obornik).';
  if (c.grow) {
    const cornSilageTiles = S.fields[fid].tiles.filter(
      (t) => t.c === 'corn' && t.s === ST.GROWING && t.g >= CONFIG.SILAGE_MIN_GROWTH,
    ).length;
    if (S.poraRoku === 'lato' && cornSilageTiles > 0) {
      return `Kukurydza rośnie (${Math.round((c.gsum / c.grow) * 100)}%) — nadaje się już na sieczkę (sieczkarnia Orkan Z-305)!`;
    }
    return `Uprawa rośnie (${Math.round((c.gsum / c.grow) * 100)}%). Przyspiesz czas albo prześpij noc.`;
  }
  return '';
}

/* ---------- czas, wzrost, ceny ---------- */
export function rollSeasonWeather(season: SeasonId): WeatherId {
  if (season === 'zima') return 'snow';
  const r = CONFIG.SEASONS[season].rainChance;
  return Math.random() < r ? 'rain' : 'sunny';
}

export function growCrops(days: number): void {
  const S = GAME_STATE;
  const sc = CONFIG.SEASONS[S.poraRoku];
  if (S.poraRoku === 'zima' || sc.growMul <= 0) return;
  const rainMul = S.weather === 'rain' ? 1 + sc.rainGrowBonus : 1;
  const cropMul = sc.growMul * rainMul;
  const hayDryMul = S.weather === 'rain' ? 0 : sc.hayDryMul;

  S.fields.forEach((f, fi) => {
    let becameReady = false;
    let grassReady = false;
    let hayDry = false;
    f.tiles.forEach((t) => {
      if ((t.s === ST.SOWN || t.s === ST.GROWING) && t.c) {
        t.g += (days * cropMul) / CROPS[t.c].growDays;
        if (t.g >= 1) {
          t.g = 1;
          t.s = ST.READY;
          becameReady = true;
        } else if (t.g >= CONFIG.SPROUT_AT) t.s = ST.GROWING;
      } else if (t.s === ST.GRASS_CUT && hayDryMul > 0) {
        t.g += (days * hayDryMul) / CONFIG.GRASS_DRY_DAYS;
        if (t.g >= 1) {
          t.g = 0;
          t.s = ST.HAY_SWATH;
          hayDry = true;
        }
      } else if (t.s === ST.GRASS_REGROW) {
        t.g += (days * cropMul) / CONFIG.GRASS_REGROW_DAYS;
        if (t.g >= 1) {
          t.g = 1;
          t.s = ST.GRASS_READY;
          grassReady = true;
        }
      }
    });
    if (becameReady && !f.tiles.some((t) => t.s === ST.SOWN || t.s === ST.GROWING)) {
      const readyCrop = f.tiles.find((t) => t.s === ST.READY && t.c)?.c;
      if (readyCrop) {
        const canNow =
          CROPS[readyCrop].harvestSeasons.includes(S.poraRoku) ||
          (readyCrop === 'corn' && (CROPS.corn.silageHarvestSeasons?.includes(S.poraRoku) ?? false));
        if (canNow) {
          if (readyCrop === 'corn' && S.poraRoku === 'lato') {
            logMsg(
              `${LAYOUT.fields[fi].name}: kukurydza wyrosła — latem zbierzesz ją na sieczkę (Orkan Z-305), na ziarno jesienią.`,
              'good',
            );
          } else {
            logMsg(`${LAYOUT.fields[fi].name}: ${CROPS[readyCrop].name.toLowerCase()} gotowa do zbioru!`, 'good');
          }
        } else {
          const harvLbl = CROPS[readyCrop].harvestSeasons.map((s) => CONFIG.SEASONS[s].label).join(', ');
          logMsg(`${LAYOUT.fields[fi].name}: ${CROPS[readyCrop].name.toLowerCase()} dojrzała (zbiór: ${harvLbl}).`, 'info');
        }
      } else {
        logMsg(`${LAYOUT.fields[fi].name}: plon gotowy do zbioru!`, 'good');
      }
    }
    if (hayDry && !f.tiles.some((t) => t.s === ST.GRASS_CUT)) {
      logMsg(`${LAYOUT.fields[fi].name}: skoszona trawa wyschła na siano — czas prasować!`, 'good');
    }
    if (grassReady && !f.tiles.some((t) => t.s === ST.GRASS_REGROW)) {
      logMsg(`${LAYOUT.fields[fi].name}: trawa odrosła i jest gotowa do koszenia.`, 'good');
    }
  });
}

function updatePigstyBuilding(id: 'pigsty' | 'pigsty_pgr', days: number, manureKey: 'manure' | 'manurePgr'): void {
  const S = GAME_STATE;
  const cfg = LIVESTOCK[id];
  const st = S.livestock[id];
  if (!st || !st.unlocked || st.count <= 0) return;
  if (!Array.isArray(st.pigWeights)) {
    st.pigWeights = Array.from({ length: st.count }, () => CONFIG.PIG_START_KG);
  }
  const manureCap = manureKey === 'manurePgr' ? CONFIG.MANURE_PGR_CAP_KG : CONFIG.MANURE_CAP_KG;
  const f2 = st.feed2 ?? 0;
  if (st.feed <= 0 || f2 <= 0) {
    if (!S.flags.warn[`${id}_nofeed`]) {
      S.flags.warn[`${id}_nofeed`] = true;
      soundEngine.play('warn');
      logMsg(
        st.feed <= 0
          ? `${cfg.name}: brak ziemniaków — świnie nie przybierają na wadze!`
          : `${cfg.name}: brak pszenicy (śruty) — świnie nie przybierają na wadze!`,
        'warn',
      );
    }
    return;
  }
  const need1 = st.count * cfg.feedPerDay * days;
  const need2 = st.count * (cfg.feed2PerDay || 4) * days;
  const r1 = need1 > 0 ? Math.min(1, st.feed / need1) : 1;
  const r2 = need2 > 0 ? Math.min(1, f2 / need2) : 1;
  st.feed = Math.max(0, st.feed - need1 * r1);
  st.feed2 = Math.max(0, f2 - need2 * r2);
  let effRatio = Math.min(r1, r2);

  const bedNow = st.bedding ?? 0;
  if (bedNow <= 0) {
    if (!S.flags.warn[`${id}_nostraw`]) {
      S.flags.warn[`${id}_nostraw`] = true;
      soundEngine.play('warn');
      logMsg(`${cfg.name}: brak słomy na ściółkę — brak obornika i świnie rosną wolniej.`, 'warn');
    }
    effRatio *= 0.5;
  } else {
    const bedNeed = st.count * (cfg.beddingPerDay || 8) * days;
    const bedRatio = bedNeed > 0 ? Math.min(1, bedNow / bedNeed) : 1;
    st.bedding = Math.max(0, bedNow - bedNeed * bedRatio);
    effRatio = Math.min(effRatio, bedRatio);
    const manureGain = st.count * (cfg.manurePerDay || 45) * days * effRatio;
    S[manureKey] = Math.min(manureCap, S[manureKey] + manureGain);
    if (st.bedding <= 0.001) {
      st.bedding = 0;
      if (!S.flags.warn[`${id}_nostraw`]) {
        S.flags.warn[`${id}_nostraw`] = true;
        soundEngine.play('warn');
        logMsg(`${cfg.name}: skończyła się słoma na ściółkę! Dościel ze stodoły.`, 'warn');
      }
    }
  }

  let cornBonus = 1;
  const cornNow = st.cornFeed ?? 0;
  if (cornNow > 0) {
    const cornNeed = st.count * 4 * days;
    const cornUsed = Math.min(cornNow, cornNeed);
    st.cornFeed = Math.max(0, cornNow - cornUsed);
    if (cornNeed > 0) cornBonus = 1 + CONFIG.CORN_FEED_BONUS * (cornUsed / cornNeed);
  }

  const beforeReady = st.pigWeights.filter((w) => w >= CONFIG.PIG_TARGET_KG).length;
  const gain = (cfg.productPerDay || CONFIG.PIG_GROW_KG_PER_DAY) * days * effRatio * cornBonus;
  st.pigWeights = st.pigWeights.map((w) => Math.min(CONFIG.PIG_TARGET_KG, w + gain));
  const afterReady = st.pigWeights.filter((w) => w >= CONFIG.PIG_TARGET_KG).length;
  if (afterReady > beforeReady) {
    soundEngine.play('oink');
    logMsg(
      id === 'pigsty_pgr'
        ? `${cfg.name}: tucznik osiągnął ${CONFIG.PIG_TARGET_KG} kg (gotowe: ${afterReady} szt.) — sprzedaj hurtem z rampy lub wywieź D-47!`
        : `${cfg.name}: tucznik osiągnął ${CONFIG.PIG_TARGET_KG} kg (gotowe: ${afterReady} szt.) — wywieź przyczepą D-47 na Skup!`,
      'good',
    );
  }
  if (st.feed <= 0.001 || (st.feed2 ?? 0) <= 0.001) {
    if (st.feed <= 0.001) st.feed = 0;
    if ((st.feed2 ?? 0) <= 0.001) st.feed2 = 0;
    if (!S.flags.warn[`${id}_nofeed`]) {
      S.flags.warn[`${id}_nofeed`] = true;
      soundEngine.play('warn');
      logMsg(`${cfg.name}: skończyła się pasza! Uzupełnij ziemniaki i pszenicę.`, 'warn');
    }
  }
}

function updateCowshedBuilding(id: 'cowshed' | 'cowshed_pgr', days: number, manureKey: 'manure' | 'manurePgr'): void {
  const S = GAME_STATE;
  const cfg = LIVESTOCK[id];
  const st = S.livestock[id];
  if (!st || !st.unlocked || st.count <= 0) return;
  const manureCap = manureKey === 'manurePgr' ? CONFIG.MANURE_PGR_CAP_KG : CONFIG.MANURE_CAP_KG;
  const f2 = st.feed2 ?? 0;
  if (st.feed <= 0 || f2 <= 0) {
    if (!S.flags.warn[`${id}_nofeed`]) {
      S.flags.warn[`${id}_nofeed`] = true;
      soundEngine.play('warn');
      logMsg(
        st.feed <= 0
          ? `${cfg.name}: brak siana — krowy nie dają mleka! Skoszona łąka da siano.`
          : `${cfg.name}: brak pszenicy (paszy treściwej) — krowy nie dają mleka!`,
        'warn',
      );
    }
    return;
  }
  const need1 = st.count * cfg.feedPerDay * days;
  const need2 = st.count * (cfg.feed2PerDay || 4) * days;
  const r1 = need1 > 0 ? Math.min(1, st.feed / need1) : 1;
  const r2 = need2 > 0 ? Math.min(1, f2 / need2) : 1;
  st.feed = Math.max(0, st.feed - need1 * r1);
  st.feed2 = Math.max(0, f2 - need2 * r2);
  let effRatio = Math.min(r1, r2);

  const bedNow = st.bedding ?? 0;
  if (bedNow <= 0) {
    if (!S.flags.warn[`${id}_nostraw`]) {
      S.flags.warn[`${id}_nostraw`] = true;
      soundEngine.play('warn');
      logMsg(`${cfg.name}: brak słomy na ściółkę — krowy nie dają obornika i mniej doją.`, 'warn');
    }
    effRatio *= 0.5;
  } else {
    const bedNeed = st.count * (cfg.beddingPerDay || 10) * days;
    const bedRatio = bedNeed > 0 ? Math.min(1, bedNow / bedNeed) : 1;
    st.bedding = Math.max(0, bedNow - bedNeed * bedRatio);
    effRatio = Math.min(effRatio, bedRatio);
    const manureGain = st.count * (cfg.manurePerDay || 60) * days * effRatio;
    S[manureKey] = Math.min(manureCap, S[manureKey] + manureGain);
    if (st.bedding <= 0.001) {
      st.bedding = 0;
      if (!S.flags.warn[`${id}_nostraw`]) {
        S.flags.warn[`${id}_nostraw`] = true;
        soundEngine.play('warn');
        logMsg(`${cfg.name}: skończyła się słoma na ściółkę! Dościel ze stodoły.`, 'warn');
      }
    }
  }

  let silageBonus = 1;
  const cornNow = st.cornFeed ?? 0;
  if (cornNow > 0) {
    const cornNeed = st.count * 5 * days;
    const used = Math.min(cornNow, cornNeed);
    st.cornFeed = Math.max(0, cornNow - used);
    if (cornNeed > 0) silageBonus += CONFIG.CORN_FEED_BONUS * (used / cornNeed);
  }
  const beetNow = st.beetFeed ?? 0;
  if (beetNow > 0) {
    const beetNeed = st.count * 8 * days;
    const used = Math.min(beetNow, beetNeed);
    st.beetFeed = Math.max(0, beetNow - used);
    if (beetNeed > 0) silageBonus += CONFIG.BEET_FEED_BONUS * (used / beetNeed);
  }

  const milkGain = st.count * cfg.productPerDay * days * effRatio * silageBonus;
  st.pending = Math.min(cfg.productCap, st.pending + milkGain);
  if (st.feed <= 0.001 || (st.feed2 ?? 0) <= 0.001) {
    if (st.feed <= 0.001) st.feed = 0;
    if ((st.feed2 ?? 0) <= 0.001) st.feed2 = 0;
    if (!S.flags.warn[`${id}_nofeed`]) {
      S.flags.warn[`${id}_nofeed`] = true;
      soundEngine.play('warn');
      logMsg(`${cfg.name}: skończyło się siano lub pszenica! Uzupełnij paszę.`, 'warn');
    }
  }
  if (st.pending >= cfg.productCap && !S.flags.warn[`${id}_full`]) {
    S.flags.warn[`${id}_full`] = true;
    logMsg(`${cfg.name}: zbiornik mleka pełny — zbierz mleko lub poczekaj na mleczarnię!`, 'warn');
  }
}

export function updateLivestock(days: number): void {
  const S = GAME_STATE;

  // 1. Kurnik (pszenica -> jaja)
  {
    const cfg = LIVESTOCK.coop;
    const st = S.livestock.coop;
    if (st.unlocked && st.count > 0) {
      if (st.feed <= 0) {
        if (!S.flags.warn.coop_nofeed) {
          S.flags.warn.coop_nofeed = true;
          soundEngine.play('warn');
          logMsg('Kurnik: brak paszy (pszenicy) — kury nie znoszą jaj.', 'warn');
        }
      } else {
        const feedNeed = st.count * cfg.feedPerDay * days;
        if (feedNeed > 0) {
          const feedRatio = Math.min(1, st.feed / feedNeed);
          st.feed = Math.max(0, st.feed - feedNeed * feedRatio);
          st.pending = Math.min(cfg.productCap, st.pending + st.count * cfg.productPerDay * days * feedRatio);
          if (st.feed <= 0.001) {
            st.feed = 0;
            if (!S.flags.warn.coop_nofeed) {
              S.flags.warn.coop_nofeed = true;
              soundEngine.play('warn');
              logMsg('Kurnik: skończyła się pszenica! Dosyp ze stodoły.', 'warn');
            }
          }
          if (st.pending >= cfg.productCap && !S.flags.warn.coop_full) {
            S.flags.warn.coop_full = true;
            logMsg('Kurnik: jaja czekają na odbiór (pełno)!', 'warn');
          }
        }
      }
    }
  }

  // 2. Chlewnie (gospodarstwo + Wielka Chlewnia PGR)
  updatePigstyBuilding('pigsty', days, 'manure');
  if (S.bazaHodowlanaOdblokowana) {
    updatePigstyBuilding('pigsty_pgr', days, 'manurePgr');
  }

  // 3. Obory (gospodarstwo + Wielka Obora Mleczna PGR)
  updateCowshedBuilding('cowshed', days, 'manure');
  if (S.bazaHodowlanaOdblokowana) {
    updateCowshedBuilding('cowshed_pgr', days, 'manurePgr');
  }
}

export function updatePrices(): void {
  const S = GAME_STATE;
  const news: string[] = [];
  for (const k in CROPS) {
    const cid = k as CropId;
    const base = CROPS[cid].basePrice;
    S.prevPrices[cid] = S.prices[cid];
    let p = S.prices[cid] * (1 + (Math.random() * 2 - 1) * CONFIG.PRICE_VOLATILITY);
    p += (base - p) * CONFIG.PRICE_REVERSION;
    S.prices[cid] = round2(clamp(p, base * CONFIG.PRICE_MIN, base * CONFIG.PRICE_MAX));
    const ch = (S.prices[cid] - S.prevPrices[cid]) / S.prevPrices[cid];
    const pl = cid === 'potato';
    if (Math.abs(ch) >= 0.05) {
      news.push(
        `${CROPS[cid].name} ${ch > 0 ? (pl ? 'drożeją' : 'drożeje') : pl ? 'tanieją' : 'tanieje'} (${fmtPrice(S.prices[cid])} PLN/kg)`,
      );
    }
  }
  for (const k in ANIMAL_PRODUCTS) {
    const pid = k as AnimalProductId;
    const base = ANIMAL_PRODUCTS[pid].basePrice;
    S.prevAnimalPrices[pid] = S.animalPrices[pid];
    let p = S.animalPrices[pid] * (1 + (Math.random() * 2 - 1) * CONFIG.PRICE_VOLATILITY);
    p += (base - p) * CONFIG.PRICE_REVERSION;
    S.animalPrices[pid] = round2(clamp(p, base * CONFIG.PRICE_MIN, base * CONFIG.PRICE_MAX));
    const ch = (S.animalPrices[pid] - S.prevAnimalPrices[pid]) / S.prevAnimalPrices[pid];
    if (Math.abs(ch) >= 0.05) {
      const unitLbl = pid === 'eggs' ? 'PLN/szt.' : 'PLN/L';
      const verb = pid === 'eggs' ? (ch > 0 ? 'drożeją' : 'tanieją') : ch > 0 ? 'drożeje' : 'tanieje';
      news.push(`${ANIMAL_PRODUCTS[pid].name} ${verb} (${fmtPrice(S.animalPrices[pid])} ${unitLbl})`);
    }
  }
  if (news.length) logMsg('Skup: ' + news.join(', ') + '.');
}

export function formatRemainingTime(daysLeft: number): string {
  if (daysLeft <= 0) return '0h 00m';
  const totalMin = Math.max(0, Math.round(daysLeft * CONFIG.DAY_HOURS * 60));
  const d = Math.floor(totalMin / (24 * 60));
  const h = Math.floor((totalMin % (24 * 60)) / 60);
  const m = totalMin % 60;
  return d > 0 ? `${d}d ${h}h` : `${h}h ${String(m).padStart(2, '0')}m`;
}

export function getActiveRadioEvents(): RadioEvent[] {
  const now = totalGameDays();
  return GAME_STATE.radioEvents.filter((e) => now >= e.startAt && now < e.endAt);
}

export function getUpcomingRadioEvents(): RadioEvent[] {
  const now = totalGameDays();
  return GAME_STATE.radioEvents.filter((e) => now < e.startAt);
}

export function effectiveCropPrice(cid: CropId): number {
  const S = GAME_STATE;
  let p = S.prices[cid] * (CONFIG.SEASONS[S.poraRoku].cropPriceMul[cid] ?? 1);
  for (const e of getActiveRadioEvents()) {
    if (cid === 'wheat' && e.kind === 'wheat_boom') p *= CONFIG.RADIO_BOOM_MUL;
    else if (cid === 'wheat' && e.kind === 'wheat_bust') p *= CONFIG.RADIO_BUST_MUL;
    else if (cid === 'potato' && e.kind === 'potato_boom') p *= CONFIG.RADIO_BOOM_MUL;
    else if (cid === 'potato' && e.kind === 'potato_bust') p *= CONFIG.RADIO_BUST_MUL;
    else if (cid === 'rapeseed' && e.kind === 'rapeseed_boom') p *= CONFIG.RADIO_BOOM_MUL;
    else if (cid === 'corn' && e.kind === 'corn_boom') p *= CONFIG.RADIO_BOOM_MUL;
  }
  return round2(p);
}

export function effectiveForagePrice(kind: 'straw' | 'hay'): number {
  const base = kind === 'straw' ? CONFIG.STRAW_PRICE : CONFIG.HAY_PRICE;
  return round2(base * CONFIG.SEASONS[GAME_STATE.poraRoku].foragePriceMul);
}

export function effectiveAnimalPrice(pid: AnimalProductId): number {
  let p = GAME_STATE.animalPrices[pid];
  for (const e of getActiveRadioEvents()) {
    if (pid === 'eggs' && e.kind === 'eggs_boom') p *= CONFIG.RADIO_BOOM_MUL;
    else if (pid === 'milk' && e.kind === 'milk_boom') p *= CONFIG.RADIO_BOOM_MUL;
  }
  return round2(p);
}

export function effectiveProcessedPrice(pid: ProcessedProductId): number {
  const meta = CONFIG.PROCESSED_PRODUCTS[pid];
  const cfg = PLANTS[meta.plant];
  const rawPrice =
    cfg.inputCrop === 'milk' ? effectiveAnimalPrice('milk') : effectiveCropPrice(cfg.inputCrop);
  return round2(rawPrice * cfg.marginMul);
}

export function updatePlants(days: number): void {
  const S = GAME_STATE;
  if (!S.przetworniaOdblokowana || days <= 0) return;
  (['mill', 'dairy', 'distillery', 'oilmill'] as PlantId[]).forEach((pid) => {
    const st = S.plants[pid];
    const cfg = PLANTS[pid];
    if (st.input <= 0 || st.output >= cfg.outputCap) return;
    const room = cfg.outputCap - st.output;
    const amount = Math.min(st.input, room, cfg.ratePerDay * days);
    if (amount > 0) {
      st.input = Math.max(0, st.input - amount);
      st.output = Math.min(cfg.outputCap, st.output + amount);
      st.costAcc += amount * cfg.energyCostPerUnit;
    }
  });
}

export function effectiveFuelPrice(): number {
  const hasDiscount = getActiveRadioEvents().some((e) => e.kind === 'fuel_discount');
  return hasDiscount ? round2(CONFIG.FUEL_PRICE * CONFIG.RADIO_FUEL_DISCOUNT_MUL) : CONFIG.FUEL_PRICE;
}

export function effectiveServiceMultiplier(): number {
  const hasExp = getActiveRadioEvents().some((e) => e.kind === 'skr_expensive');
  return hasExp ? CONFIG.RADIO_SKR_EXPENSIVE_MUL : 1;
}

export function isSkrBlocked(kind: ServiceKind): boolean {
  if (
    kind !== 'harvest_wheat' &&
    kind !== 'harvest_rapeseed' &&
    kind !== 'harvest_corn' &&
    kind !== 'bale_straw' &&
    kind !== 'bale_hay'
  ) {
    return false;
  }
  return getActiveRadioEvents().some((e) => e.kind === 'skr_outage');
}

export function currentHour(): number {
  return (CONFIG.DAY_START_HOUR + GAME_STATE.dayTime * CONFIG.DAY_HOURS) % 24;
}

export function isNightWorkHour(): boolean {
  const h = currentHour();
  return h >= CONFIG.NIGHT_START_HOUR || h < CONFIG.NIGHT_END_HOUR;
}

function makeRadioEvent(kind: RadioEventKind, now: number): RadioEvent {
  const delayDays = kind === 'fuel_discount' || kind === 'skr_outage' || kind === 'skr_expensive' ? 1 : Math.random() < 0.5 ? 1 : 2;
  const durDays = kind === 'fuel_discount' ? 1 : 2;
  const delayStr = delayDays === 1 ? 'jutro' : 'za 2 dni';
  const startAt = now + delayDays;
  const endAt = startAt + durDays;
  const id = `${kind}_${Math.round(now * 100)}_${Math.floor(Math.random() * 1000)}`;
  switch (kind) {
    case 'wheat_boom':
      return {
        id,
        kind,
        title: 'Skup interwencyjny pszenicy (+30%)',
        broadcastText: `[RADIO] Młyn w powiecie ogłasza skup interwencyjny — ${delayStr} cena pszenicy wzrośnie o +30% przez 48h!`,
        startAt,
        endAt,
      };
    case 'potato_boom':
      return {
        id,
        kind,
        title: 'Skup ziemniaków do gorzelni (+30%)',
        broadcastText: `[RADIO] Gorzelnia szuka surowca — ${delayStr} cena ziemniaków wzrośnie o +30% przez 48h!`,
        startAt,
        endAt,
      };
    case 'wheat_bust':
      return {
        id,
        kind,
        title: 'Nadprodukcja pszenicy (-25%)',
        broadcastText: `[RADIO] Nadpodaż ziarna w regionie — ${delayStr} skup pszenicy spadnie o 25% na 48h.`,
        startAt,
        endAt,
      };
    case 'potato_bust':
      return {
        id,
        kind,
        title: 'Nadprodukcja ziemniaków (-25%)',
        broadcastText: `[RADIO] Nadprodukcja ziemniaków w powiecie — ${delayStr} ceny ziemniaków spadną o 25% na 48h.`,
        startAt,
        endAt,
      };
    case 'eggs_boom':
      return {
        id,
        kind,
        title: 'Wzrost cen jaj (+30%)',
        broadcastText: `[RADIO] Popyt na targu w mieście — ${delayStr} cena jaj w skupie wzrośnie o +30% przez 48h!`,
        startAt,
        endAt,
      };
    case 'milk_boom':
      return {
        id,
        kind,
        title: 'Premia mleczarni (+30%)',
        broadcastText: `[RADIO] Okręgowa Spółdzielnia Mleczarska dopłaca — ${delayStr} mleko droższe o +30% przez 48h!`,
        startAt,
        endAt,
      };
    case 'rapeseed_boom':
      return {
        id,
        kind,
        title: 'Skup rzepaku do olejarni (+30%)',
        broadcastText: `[RADIO] Zakłady Tłuszczowe szukają rzepaku — ${delayStr} cena wzrośnie o +30% przez 48h!`,
        startAt,
        endAt,
      };
    case 'corn_boom':
      return {
        id,
        kind,
        title: 'Popyt na kukurydzę paszową (+30%)',
        broadcastText: `[RADIO] Mieszalnie pasz płacą więcej — ${delayStr} cena kukurydzy wzrośnie o +30% przez 48h!`,
        startAt,
        endAt,
      };
    case 'fuel_discount':
      return {
        id,
        kind,
        title: 'Promocja na paliwo w CPN (-20%)',
        broadcastText: `[RADIO] Promocja w lokalnym CPN — ${delayStr} cena ropy spadnie o 20% przez 24h!`,
        startAt,
        endAt,
      };
    case 'skr_outage':
      return {
        id,
        kind,
        title: 'Awaria kombajnu i prasy w SKR',
        broadcastText: `[RADIO] Awaria maszyn w lokalnym SKR — ${delayStr} wynajem kombajnu i prasy będzie niedostępny przez 48h.`,
        startAt,
        endAt,
      };
    case 'skr_expensive':
      return {
        id,
        kind,
        title: 'Wyższe stawki w SKR (+50%)',
        broadcastText: `[RADIO] Podwyżka stawek w SKR — ${delayStr} usługi najmu będą droższe o 50% przez 48h.`,
        startAt,
        endAt,
      };
  }
}

export function updateRadio(): void {
  const S = GAME_STATE;
  const now = totalGameDays();

  for (const e of S.radioEvents) {
    if (now >= e.startAt && now < e.endAt && !e.announcedStart) {
      e.announcedStart = true;
      logMsg(`[RADIO] Właśnie weszło w życie: ${e.title}!`, 'radio');
    }
  }
  const expired = S.radioEvents.filter((e) => now >= e.endAt);
  if (expired.length) {
    expired.forEach((e) => logMsg(`[RADIO] Zakończono: ${e.title}.`, 'radio'));
    S.radioEvents = S.radioEvents.filter((e) => now < e.endAt);
  }

  if (S.lastRadioDay < S.day && currentHour() >= CONFIG.RADIO_HOUR) {
    S.lastRadioDay = S.day;
    if (S.radioEvents.length < 2) {
      const existingKinds = new Set(S.radioEvents.map((e) => e.kind));
      const allKinds: RadioEventKind[] = [
        'wheat_boom',
        'potato_boom',
        'rapeseed_boom',
        'corn_boom',
        'wheat_bust',
        'potato_bust',
        'eggs_boom',
        'milk_boom',
        'fuel_discount',
        'skr_outage',
        'skr_expensive',
      ];
      const candidates = allKinds.filter((k) => {
        if (existingKinds.has(k)) return false;
        if (k === 'wheat_boom' && existingKinds.has('wheat_bust')) return false;
        if (k === 'wheat_bust' && existingKinds.has('wheat_boom')) return false;
        if (k === 'potato_boom' && existingKinds.has('potato_bust')) return false;
        if (k === 'potato_bust' && existingKinds.has('potato_boom')) return false;
        return true;
      });
      if (candidates.length) {
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        const ev = makeRadioEvent(pick, now);
        S.radioEvents.push(ev);
        logMsg(ev.broadcastText, 'radio');
      }
    }
  }
}

export function processMidnightLoan(): void {
  const S = GAME_STATE;
  const targetIdx = midnightIndex();
  while (S.lastMidnightIdx < targetIdx) {
    S.lastMidnightIdx++;
    const loan = S.loan;
    if (loan) {
      const due = round2(Math.min(loan.dailyInstallment, loan.totalRemaining));
      if (due <= 0) {
        S.loan = null;
      } else if (S.cash >= due) {
        S.cash = round2(S.cash - due);
        recordFinance('expLoan', due);
        loan.totalRemaining = round2(Math.max(0, loan.totalRemaining - due));
        loan.principalRemaining = round2(Math.max(0, loan.principalRemaining - loan.dailyPrincipal));
        loan.daysLeft = Math.max(0, loan.daysLeft - 1);
        logMsg(
          `Bank Spółdzielczy: pobrano ratę -${fmtMoney(due)} (pozostało ${loan.daysLeft} rat / ${fmtMoney(loan.totalRemaining)}).`,
          'warn',
        );
        if (loan.totalRemaining <= 0.01 || loan.daysLeft <= 0) {
          S.loan = null;
          soundEngine.play('goal');
          logMsg('Bank Spółdzielczy: kredyt inwestycyjny spłacony w całości!', 'good');
        }
      } else {
        loan.totalRemaining = round2(loan.totalRemaining + CONFIG.LOAN_PENALTY);
        loan.penaltyTotal = round2(loan.penaltyTotal + CONFIG.LOAN_PENALTY);
        soundEngine.play('error');
        logMsg(
          `BANK SPÓŁDZIELCZY — ZALEGŁOŚĆ! Brak ${fmtMoney(due)} na ratę o 00:00. Naliczono karną odsetkę +${fmtMoney(CONFIG.LOAN_PENALTY)}!`,
          'bad',
        );
      }
    }
    for (const wk of getWorkers()) {
      if (wk.hired) {
        const wage = wk.dailyWage || CONFIG.WORKER_DAILY_WAGE;
        S.cash = round2(S.cash - wage);
        recordFinance('expWages', wage);
        logMsg(
          `[PRACOWNIK] Dniówka (${wk.name}): -${fmtMoney(wage)}.`,
          S.cash < 0 ? 'warn' : 'info',
        );
      }
    }
  }
}

function buildFieldPatchTiles(fid: number, count = 12): number[] {
  const f = LAYOUT.fields[fid];
  const pw = Math.min(4, f.w);
  const ph = Math.min(Math.ceil(count / pw), f.h);
  const out: number[] = [];
  for (let r = 0; r < ph; r++) {
    for (let c = 0; c < pw; c++) {
      out.push(r * f.w + c);
      if (out.length >= count) return out;
    }
  }
  return out;
}

function resetUnownedContractTiles(c: ActiveContract): void {
  if (c.kind !== 'fieldwork' || c.fid === undefined || !c.tiles) return;
  const fs = GAME_STATE.fields[c.fid];
  if (!fs || fs.owned) return;
  c.tiles.forEach((idx) => {
    const t = fs.tiles[idx];
    if (t) {
      t.s = ST.FALLOW;
      t.c = null;
      t.g = 0;
    }
  });
}

function clearContractCargoFromVehicles(): void {
  for (const vid of getOwnedVehicleIds()) {
    const v = GAME_STATE.vehicles[vid];
    if (v?.load.forContract) {
      v.load = { crop: null, kg: 0 };
    }
  }
}

export const WINTER_ROAD_TILES: number[] = (() => {
  const out: number[] = [];
  // Główna droga gospodarstwo -> skup -> szosa na północ (kafelki drogowe)
  for (let x = 18; x <= 46; x++) out.push(20 * COLS + x);
  for (let y = 13; y <= 29; y++) out.push(y * COLS + 30);
  return Array.from(new Set(out)).filter((idx) => MAP.tile[idx] === 1);
})();

export function clearSnowRoadAt(wx: number, wy: number): void {
  const S = GAME_STATE;
  const c = S.contract;
  if (!c || c.kind !== 'snow_plow' || !c.roadTiles) return;
  const ti = tileIndexAt(wx, wy);
  if (ti < 0) return;
  const pos = c.roadTiles.indexOf(ti);
  if (pos === -1) return;
  c.roadTiles.splice(pos, 1);
  c.progress++;
  const tx = ti % COLS;
  const ty = (ti / COLS) | 0;
  popup((tx + 0.5) * TS, (ty + 0.5) * TS - 8, `ODŚNIEŻONO ${c.progress}/${c.targetQty}`, '#9ae6ff');
  dust((tx + 0.5) * TS, (ty + 0.5) * TS, '#e8f4fa', 5);
  soundEngine.play('workTile');
  if (c.progress >= (c.targetQty || 1)) {
    completeContract();
  }
}

function buildSeasonalOffers(s: GameState = GAME_STATE): SeasonalContractOffer[] {
  const curAbs = absDayFromCalendar(s.rok, s.poraRoku, s.dzienPory);
  const nextSeasonIdx = (CONFIG.SEASONS_ORDER.indexOf(s.poraRoku) + 1) % CONFIG.SEASONS_ORDER.length;
  const nextSeason = CONFIG.SEASONS_ORDER[nextSeasonIdx];
  const nextYear = nextSeasonIdx === 0 ? s.rok + 1 : s.rok;
  const deadlineAbsDay = absDayFromCalendar(nextYear, nextSeason, CONFIG.DAYS_PER_SEASON);
  const seasonLbl = CONFIG.SEASONS[nextSeason].label;
  const stamp = `${s.rok}_${s.poraRoku}`;

  let pool: { item: SeasonalContractGoods; qty: number; label: string; unit: string; mul: number }[] = [
    { item: 'wheat', qty: 3000, label: '3 000 kg pszenicy dla Elewatora', unit: 'kg', mul: 1.25 },
    { item: 'potato', qty: 5000, label: '5 000 kg ziemniaków dla Gorzelni', unit: 'kg', mul: 1.25 },
    { item: 'rapeseed', qty: 2000, label: '2 000 kg rzepaku dla Olejarni', unit: 'kg', mul: 1.28 },
    { item: 'beet', qty: 6000, label: '6 000 kg buraków dla Cukrowni', unit: 'kg', mul: 1.28 },
    { item: 'corn', qty: 2500, label: '2 500 kg kukurydzy dla Mieszalni', unit: 'kg', mul: 1.25 },
  ];
  if (nextSeason === 'lato') {
    pool = pool.filter((p) => p.item === 'wheat' || p.item === 'rapeseed' || p.item === 'corn');
  }
  if (s.przetworniaOdblokowana) {
    pool.push(
      { item: 'flour', qty: 2500, label: '2 500 kg mąki (Eksport)', unit: 'kg', mul: 1.2 },
      { item: 'oil', qty: 2000, label: '2 000 L oleju rzepakowego (Eksport)', unit: 'L', mul: 1.2 },
    );
  }
  const picked = [...pool].sort(() => Math.random() - 0.5).slice(0, 3);
  return picked.map((p, idx) => {
    const isProc = p.item === 'flour' || p.item === 'cheese' || p.item === 'starch' || p.item === 'oil';
    const base = isProc
      ? effectiveProcessedPrice(p.item as ProcessedProductId)
      : CROPS[p.item as CropId].basePrice;
    const unitPrice = round2(base * p.mul);
    const totalValue = round2(unitPrice * p.qty);
    const penalty = round2(Math.max(400, totalValue * 0.2));
    return {
      id: `sc_${stamp}_${idx}_${curAbs}`,
      title: `Kontrakt: ${p.label}`,
      desc: `Dostarcz ${p.qty} ${p.unit} do końca: ${seasonLbl} R${nextYear}. Cena gwarantowana ${fmtPrice(unitPrice)} PLN/${p.unit}.`,
      item: p.item,
      targetQty: p.qty,
      unitPrice,
      totalValue,
      penalty,
      deadlineSeason: nextSeason,
      deadlineYear: nextYear,
      deadlineAbsDay,
    };
  });
}

export function refreshSeasonalOffers(force = false): void {
  const S = GAME_STATE;
  const stamp = `${S.rok}_${S.poraRoku}`;
  if (force || S.seasonalOfferStamp !== stamp || S.seasonalOffers.length === 0) {
    S.seasonalOfferStamp = stamp;
    S.seasonalOffers = buildSeasonalOffers(S);
  }
}

export function checkSeasonalContractDeadline(): void {
  const S = GAME_STATE;
  const sc = S.seasonalContract;
  if (!sc) return;
  const curAbs = absDayFromCalendar(S.rok, S.poraRoku, S.dzienPory);
  if (curAbs > sc.deadlineAbsDay) {
    S.cash = round2(S.cash - sc.penalty);
    recordFinance('expLoan', sc.penalty);
    S.seasonalContract = null;
    soundEngine.play('error');
    logMsg(
      `[KONTRAKT SEZONOWY] Niedotrzymany termin dostawy („${sc.title}”)! Kara umowna: -${fmtMoney(sc.penalty)}.`,
      'bad',
    );
  }
}

function createRandomOffer(now: number): ContractOffer {
  const S = GAME_STATE;
  const id = `ctr_${Math.round(now * 100)}_${Math.floor(Math.random() * 1000)}`;
  if (S.poraRoku === 'zima') {
    const roadTiles = WINTER_ROAD_TILES.slice(0, 28);
    if (roadTiles.length > 0 && Math.random() < 0.55) {
      return {
        id,
        kind: 'snow_plow',
        title: `Odśnieżanie dróg gminnych (${roadTiles.length} odc.)`,
        desc: `Zima zasypała drogi do Skupu! Przejedź ciągnikiem lub Star-em 200 po ${roadTiles.length} zaśnieżonych odcinkach drogi.`,
        reward: 650,
        durationDays: 2,
        expiresAt: now + 1.5,
        roadTiles,
        targetQty: roadTiles.length,
      };
    }
  }
  const pool: (() => ContractOffer | null)[] = [
    () => ({
      id,
      kind: 'transport',
      title: 'Transport 1000 kg pszenicy dla Kowalskiego',
      desc: 'Sąsiad Kowalski prosi o przewiezienie 1000 kg pszenicy spod stodoły na Skup przyczepą D-47.',
      reward: 480,
      durationDays: 2,
      expiresAt: now + 1.5,
      crop: 'wheat',
      targetQty: 1000,
    }),
    () => ({
      id,
      kind: 'transport',
      title: 'Transport 1000 kg ziemniaków dla Nowaka',
      desc: 'Sąsiad Nowak potrzebuje dowieźć 1000 kg ziemniaków spod stodoły na Skup przyczepą D-47.',
      reward: 430,
      durationDays: 2,
      expiresAt: now + 1.5,
      crop: 'potato',
      targetQty: 1000,
    }),
    () => ({
      id,
      kind: 'transport',
      title: 'Zwózka 5 bel słomy (300 kg) na Skup',
      desc: 'Gospodarz z sąsiedztwa płaci za przewiezienie 5 bel słomy (300 kg) na Skup przyczepą D-47.',
      reward: 360,
      durationDays: 2,
      expiresAt: now + 1.5,
      crop: 'straw',
      targetQty: 300,
    }),
    () => ({
      id,
      kind: 'transport',
      title: 'Zwózka 5 bel siana (275 kg) na Skup',
      desc: 'Sąsiad płaci za przewiezienie 5 bel siana (275 kg) spod stodoły na Skup przyczepą D-47.',
      reward: 410,
      durationDays: 2,
      expiresAt: now + 1.5,
      crop: 'hay',
      targetQty: 275,
    }),
    () => {
      if (S.poraRoku === 'zima') return null;
      const unowned = LAYOUT.fields.map((_, fi) => fi).filter((fi) => !S.fields[fi].owned && !LAYOUT.fields[fi].pgr && !fieldBusy(fi));
      if (!unowned.length) return null;
      const fid = unowned[Math.floor(Math.random() * unowned.length)];
      const task: 'plow' | 'bale' = equipmentOwnedCount('baler') > 0 && Math.random() < 0.45 ? 'bale' : 'plow';
      const tiles = buildFieldPatchTiles(fid, 12);
      const fname = LAYOUT.fields[fid].name;
      return {
        id,
        kind: 'fieldwork',
        title: task === 'bale' ? `Prasowanie słomy (${fname})` : `Orka u sąsiada (${fname})`,
        desc:
          task === 'bale'
            ? `Awaria prasy na polu „${fname}”. Sprasuj wyznaczone ${tiles.length} zagonów prasą Sipma Z-224.`
            : `Sąsiad potrzebuje zaorać ${tiles.length} wyznaczonych zagonów pługiem na polu „${fname}”.`,
        reward: task === 'bale' ? 720 : 620,
        durationDays: 2,
        expiresAt: now + 1.5,
        fid,
        task,
        tiles,
        targetQty: tiles.length,
      };
    },
    () => {
      const loanable = (['plow', 'seeder', 'planter', 'digger', 'baler', 'spreader'] as EquipmentId[]).filter((eid) => {
        if (equipmentOwnedCount(eid) <= 0) return false;
        if (equipmentFreeCount(eid) > 0) return true;
        const canDetachFromIdle = getOwnedVehicleIds().some(
          (vid) =>
            isTractor(vid) &&
            !isVehicleDrivenByWorker(vid) &&
            S.vehicles[vid].implement === eid &&
            S.vehicles[vid].load.kg <= 0,
        );
        return canDetachFromIdle;
      });
      if (!loanable.length) return null;
      const eid = loanable[Math.floor(Math.random() * loanable.length)];
      const rent = round2(Math.max(220, Math.round(((EQUIP[eid].price || 900) * 0.16) / 10) * 10));
      return {
        id,
        kind: 'loan_equip',
        title: `Pożyczka sprzętu: ${EQUIP[eid].name}`,
        desc: `Sąsiad chce pożyczyć ${EQUIP[eid].name.toLowerCase()} na 24h. Czynsz płatny od razu do ręki.`,
        reward: rent,
        durationDays: 1,
        expiresAt: now + 1.5,
        equipId: eid,
      };
    },
    () => {
      const choices: { crop: 'wheat' | 'potato' | 'eggs' | 'milk'; qty: number; label: string; unitPrice: number }[] = [
        { crop: 'wheat', qty: 600, label: '600 kg pszenicy dla młyna', unitPrice: effectiveCropPrice('wheat') },
        { crop: 'potato', qty: 900, label: '900 kg ziemniaków dla stołówki', unitPrice: effectiveCropPrice('potato') },
      ];
      if (S.livestock.coop.unlocked && S.livestock.coop.count > 0) {
        choices.push({ crop: 'eggs', qty: 120, label: '120 szt. jaj dla gospody', unitPrice: effectiveAnimalPrice('eggs') });
      }
      if (S.livestock.cowshed.unlocked && S.livestock.cowshed.count > 0) {
        choices.push({ crop: 'milk', qty: 150, label: '150 L mleka dla mleczarni', unitPrice: effectiveAnimalPrice('milk') });
      }
      const ch = choices[Math.floor(Math.random() * choices.length)];
      const reward = round2(ch.qty * ch.unitPrice * 1.4);
      return {
        id,
        kind: 'urgent',
        title: `Pilny skup (+40%): ${ch.label}`,
        desc: `Pilne zapotrzebowanie — dostarcz ${ch.label} ze stodoły na Skup w 24h, a otrzymasz premię +40%!`,
        reward,
        durationDays: 1,
        expiresAt: now + 1,
        crop: ch.crop,
        targetQty: ch.qty,
      };
    },
  ];

  for (let attempt = 0; attempt < 12; attempt++) {
    const fn = pool[Math.floor(Math.random() * pool.length)];
    const offer = fn();
    if (offer) return offer;
  }
  return pool[0]()!;
}

function scheduleNextContract(now: number): number {
  const span = CONFIG.CONTRACT_REFRESH_MAX_DAYS - CONFIG.CONTRACT_REFRESH_MIN_DAYS;
  return now + CONFIG.CONTRACT_REFRESH_MIN_DAYS + Math.random() * span;
}

export function completeContract(): void {
  const S = GAME_STATE;
  const c = S.contract;
  if (!c) return;
  const now = totalGameDays();
  if (c.kind === 'fieldwork') resetUnownedContractTiles(c);
  if (c.kind === 'transport') clearContractCargoFromVehicles();
  if (c.kind !== 'loan_equip') {
    S.cash = round2(S.cash + c.reward);
    S.stats.earned += c.reward;
    recordFinance('incContracts', c.reward);
  }
  S.contract = null;
  S.nextContractAt = scheduleNextContract(now);
  soundEngine.play('cash');
  logMsg(`Fucha ukończona: ${c.title}! Wypłata: +${fmtMoney(c.reward)}.`, 'good');
  checkGoals();
}

export function updateContracts(): void {
  const S = GAME_STATE;
  const now = totalGameDays();

  if (S.contract) {
    if (now >= S.contract.deadlineAt) {
      const c = S.contract;
      if (c.kind === 'loan_equip') {
        const eqName = c.equipId ? EQUIP[c.equipId]?.name : 'sprzęt';
        logMsg(`Sąsiad oddał pożyczoną maszynę (${eqName}) do wiaty.`, 'good');
        soundEngine.play('attach');
      } else {
        if (c.kind === 'fieldwork') resetUnownedContractTiles(c);
        if (c.kind === 'transport') clearContractCargoFromVehicles();
        soundEngine.play('warn');
        logMsg(`Zlecenie „${c.title}” wygasło (minął termin).`, 'bad');
      }
      S.contract = null;
      S.nextContractAt = scheduleNextContract(now);
    }
    return;
  }

  if (S.contractOffer && now >= S.contractOffer.expiresAt) {
    S.contractOffer = null;
    S.nextContractAt = now + 0.5 + Math.random();
  }

  if (!S.contractOffer && now >= S.nextContractAt) {
    S.contractOffer = createRandomOffer(now);
    logMsg(
      `Tablica ogłoszeń (Skup): nowa fucha „${S.contractOffer.title}” za ${fmtMoney(S.contractOffer.reward)}!`,
    );
  }
}

export function getContractStatusText(): { text: string; urgent: boolean } {
  const S = GAME_STATE;
  const now = totalGameDays();
  const extraParts: string[] = [];
  const activeRadio = getActiveRadioEvents();
  if (activeRadio.length) extraParts.push(`Radio: ${activeRadio[0].title}`);
  if (S.seasonalContract) {
    const sc = S.seasonalContract;
    const scLeft = Math.max(0, sc.deadlineAbsDay - absDayFromCalendar(S.rok, S.poraRoku, S.dzienPory) + 1);
    extraParts.push(`Kontrakt: ${sc.deliveredQty}/${sc.targetQty} (${scLeft}d)`);
  }
  if (S.loan) extraParts.push(`Kredyt: ${fmtMoney(S.loan.totalRemaining)} (${S.loan.daysLeft}d)`);
  const suffix = extraParts.length ? `  |  ${extraParts.join(' · ')}` : '';

  if (S.contract) {
    const c = S.contract;
    const left = Math.max(0, c.deadlineAt - now);
    const tStr = formatRemainingTime(left);
    if (c.kind === 'transport') {
      return {
        text: `FUCHA: ${c.title} (${fmtKg(c.progress)}/${fmtKg(c.targetQty || 0)}, w stodole: ${fmtKg(c.pickupLeft)}) · ${tStr} · +${fmtMoney(c.reward)}${suffix}`,
        urgent: left < 0.25,
      };
    }
    if (c.kind === 'fieldwork') {
      return {
        text: `FUCHA: ${c.title} (${c.progress}/${c.targetQty} zag.) · ${tStr} · +${fmtMoney(c.reward)}${suffix}`,
        urgent: left < 0.25,
      };
    }
    if (c.kind === 'snow_plow') {
      return {
        text: `FUCHA: ${c.title} (${c.progress}/${c.targetQty} odc.) · ${tStr} · +${fmtMoney(c.reward)}${suffix}`,
        urgent: left < 0.25,
      };
    }
    if (c.kind === 'loan_equip') {
      const eqName = c.equipId ? EQUIP[c.equipId]?.name : 'sprzęt';
      return {
        text: `FUCHA: Pożyczono sąsiadowi (${eqName}) — zwrot za ${tStr}${suffix}`,
        urgent: false,
      };
    }
    return {
      text: `FUCHA: ${c.title} · dostarcz na Skup w ${tStr} · +${fmtMoney(c.reward)}${suffix}`,
      urgent: left < 0.25,
    };
  }

  if (S.contractOffer) {
    const left = Math.max(0, S.contractOffer.expiresAt - now);
    return {
      text: `TABLICA (Skup): ${S.contractOffer.title} (+${fmtMoney(S.contractOffer.reward)}, jeszcze ${formatRemainingTime(left)})${suffix}`,
      urgent: false,
    };
  }

  return {
    text: `TABLICA (Skup): Brak nowych zleceń — zajrzyj później${suffix}`,
    urgent: false,
  };
}

export function newDay(nextDayTime = 0, restoreEnergy?: number, skipSound = false): void {
  const S = GAME_STATE;
  const prevSeason = S.poraRoku;
  S.day++;
  S.dayTime = nextDayTime;
  const cal = calendarFromAbsDay(S.day);
  S.rok = cal.rok;
  S.poraRoku = cal.poraRoku;
  S.dzienPory = cal.dzienPory;
  ensureFinanceDay(S);
  S.weather = rollSeasonWeather(S.poraRoku);
  S.kawaDzis = false;
  S.flags.warn.nightEnergy = false;
  if (restoreEnergy !== undefined) {
    S.energia = clamp(restoreEnergy, 0, 100);
    S.flags.warn.fatigueLow = S.energia < CONFIG.FATIGUE_LOW_PCT;
  }
  S.cash = round2(S.cash - CONFIG.UPKEEP_PER_DAY);
  recordFinance('expPurchases', CONFIG.UPKEEP_PER_DAY);
  const wLbl = S.weather === 'rain' ? 'Deszcz' : S.weather === 'snow' ? 'Śnieg' : 'Słonecznie';
  logMsg(
    `Dzień ${S.day} (${CONFIG.SEASONS[S.poraRoku].label} ${S.dzienPory}/${CONFIG.DAYS_PER_SEASON}, R${S.rok} · ${wLbl}). Utrzymanie: -${fmtMoney(CONFIG.UPKEEP_PER_DAY)}.`,
  );
  if (prevSeason !== S.poraRoku) {
    refreshSeasonalOffers(true);
    const sc = CONFIG.SEASONS[S.poraRoku];
    if (S.poraRoku === 'zima') {
      logMsg(
        `Nadeszła ZIMA! Uprawy na polach nie rosną, ale ceny w skupie wzrosły (+30%). Na tablicy pojawiło się odśnieżanie dróg!`,
        'warn',
      );
    } else {
      logMsg(
        `Nowa pora roku: ${sc.upper} (Rok ${S.rok}). Sprawdź nowe kontrakty terminowe w Skupie GS!`,
        'good',
      );
    }
  }
  checkSeasonalContractDeadline();

  if (S.przetworniaOdblokowana) {
    let plantCost = 0;
    (['mill', 'dairy', 'distillery', 'oilmill'] as PlantId[]).forEach((pid) => {
      plantCost += S.plants[pid].costAcc;
      S.plants[pid].costAcc = 0;
    });
    plantCost = round2(plantCost);
    if (plantCost > 0.01) {
      S.cash = round2(S.cash - plantCost);
      recordFinance('expPurchases', plantCost);
      logMsg(`[PRZETWÓRNIA] Prąd i utrzymanie zakładów: -${fmtMoney(plantCost)}.`);
    }
  }
  updatePrices();
  if (S.livestock.cowshed.unlocked && S.livestock.cowshed.count > 0) {
    const milkL = Math.floor(S.livestock.cowshed.pending);
    if (milkL > 0) {
      S.livestock.cowshed.pending = Math.max(0, S.livestock.cowshed.pending - milkL);
      S.flags.warn.cowshed_full = false;
      if (S.przetworniaOdblokowana && S.dairyKeepMilk) {
        S.products.milk += milkL;
        logMsg(`[MLEKO] Przelano ${milkL} L porannego udoju do zbiornika (dla Mleczarni).`, 'good');
      } else {
        const milkIncome = round2(milkL * effectiveAnimalPrice('milk'));
        S.cash = round2(S.cash + milkIncome);
        S.stats.earned += milkIncome;
        recordFinance('incMilk', milkIncome);
        logMsg(`[MLECZARNIA] Poranny odbiór mleka: ${milkL} L (+${fmtMoney(milkIncome)}).`, 'good');
        checkGoals();
      }
    }
  }
  if (S.bazaHodowlanaOdblokowana && S.livestock.cowshed_pgr.unlocked && S.livestock.cowshed_pgr.count > 0) {
    const milkL = Math.floor(S.livestock.cowshed_pgr.pending);
    if (milkL > 0) {
      S.livestock.cowshed_pgr.pending = Math.max(0, S.livestock.cowshed_pgr.pending - milkL);
      S.flags.warn.cowshed_pgr_full = false;
      if (S.przetworniaOdblokowana && S.dairyKeepMilk) {
        S.products.milk += milkL;
        logMsg(`[MLEKO PGR] Przelano ${milkL} L do zbiornika (dla Mleczarni).`, 'good');
      } else {
        const bonusMul = milkL >= 500 ? 1.25 : milkL >= 200 ? 1.15 : 1;
        const bonusLbl = milkL >= 500 ? ' (+25% premia za ilość!)' : milkL >= 200 ? ' (+15% premia za ilość!)' : '';
        const milkIncome = round2(milkL * effectiveAnimalPrice('milk') * bonusMul);
        S.cash = round2(S.cash + milkIncome);
        S.stats.earned += milkIncome;
        recordFinance('incMilk', milkIncome);
        logMsg(`[MLECZARNIA PGR] Odbiór ze zbiornika chłodzonego: ${milkL} L (+${fmtMoney(milkIncome)})${bonusLbl}.`, 'good');
        checkGoals();
      }
    }
  }
  if (!skipSound) soundEngine.play('day');
  if (S.cash < 0) logMsg('Konto na minusie! Sprzedaj plony, zanim GS przestanie dawać na zeszyt.', 'bad');
  saveGame(true);
}

function restUntilMorning(targetHour: number, restoreEnergy: number, collapsed: boolean): void {
  const S = GAME_STATE;
  raiseTool();
  RT.target = null;
  RT.moving = false;
  const targetDayTime = (targetHour - CONFIG.DAY_START_HOUR) / CONFIG.DAY_HOURS;
  const elapsed = Math.max(0, 1 - S.dayTime) + targetDayTime;
  growCrops(elapsed);
  updateLivestock(elapsed);
  updatePlants(elapsed);
  updateServices(elapsed);
  advanceWorkerOffline(elapsed);
  newDay(targetDayTime, restoreEnergy, collapsed);
  processMidnightLoan();
  updateRadio();
  updateContracts();
  const hh = String(targetHour).padStart(2, '0');
  if (collapsed) {
    soundEngine.play('error');
    logMsg(
      `Padłeś ze zmęczenia! Obudziłeś się dopiero o ${hh}:00 następnego dnia (energia: ${restoreEnergy}%).`,
      'bad',
    );
    RT.fade = 2.0;
    RT.fadeText = `DZIEŃ ${S.day} · ${hh}:00`;
  } else {
    logMsg(`Przespano noc do ${hh}:00. Energia gospodarza: ${restoreEnergy}%.`, 'good');
    RT.fade = 1.6;
    RT.fadeText = `DZIEŃ ${S.day} · ${hh}:00`;
  }
  RT.ctxSig = '';
}

export function consumeEnergy(baseAmount: number): void {
  const S = GAME_STATE;
  if (baseAmount <= 0 || RT.fade > 0.8) return;
  const night = isNightWorkHour();
  const mult = night ? CONFIG.NIGHT_ENERGY_MULT : 1;
  if (night && !S.flags.warn.nightEnergy) {
    S.flags.warn.nightEnergy = true;
    soundEngine.play('warn');
    logMsg('Praca w nocy (21:00–05:00) szybciej wyczerpuje gospodarza (+50% zużycia energii).', 'warn');
  }
  S.energia = Math.max(0, S.energia - baseAmount * mult);
  if (S.energia <= 0) {
    S.energia = 0;
    restUntilMorning(CONFIG.COLLAPSE_HOUR, CONFIG.COLLAPSE_ENERGY, true);
    return;
  }
  if (S.energia < CONFIG.FATIGUE_LOW_PCT && !S.flags.warn.fatigueLow) {
    S.flags.warn.fatigueLow = true;
    soundEngine.play('warn');
    logMsg('Gospodarz jest przemęczony (<20% energii) — prędkość spadła o 25%! Odpocznij w domu.', 'warn');
  } else if (S.energia >= CONFIG.FATIGUE_LOW_PCT + 5) {
    S.flags.warn.fatigueLow = false;
  }
}

export function advanceTime(days: number): void {
  const S = GAME_STATE;
  S.dayTime += days;
  growCrops(days);
  updateLivestock(days);
  updatePlants(days);
  updateServices(days);
  while (S.dayTime >= 1) {
    newDay(S.dayTime - 1);
  }
  processMidnightLoan();
  updateRadio();
  updateContracts();
}

export function sleepNight(): void {
  if (RT.fade > 0.3) return;
  restUntilMorning(CONFIG.SLEEP_HOUR, 100, false);
}

export function setTimeSpeed(idx: number): void {
  RT.timeIdx = clamp(idx, 0, CONFIG.TIME_SPEEDS.length - 1);
  RT.ctxSig = '';
}

/* ---------- stan pojazdu ---------- */
export function raiseTool(msg?: string, type?: LogType): void {
  const S = GAME_STATE;
  const v = AV();
  const vid = S.active;
  if (!v.toolDown) return;
  const w = workDefFor(vid);
  v.toolDown = false;
  soundEngine.play('toolUp');
  if (w && (w.task === 'harvest' || w.task === 'collect') && RT.sessionKg > 0) {
    const cargoGen =
      v.load.crop === 'straw'
        ? 'słomy'
        : v.load.crop === 'hay'
          ? 'siana'
          : v.load.crop === 'pigs'
            ? 'tuczników'
            : w.crop
              ? CROPS[w.crop].gen
              : 'plonu';
    logMsg(`Zebrano ${fmtKg(RT.sessionKg)} ${cargoGen}.`, 'good');
  } else if (w && w.task === 'spread' && RT.sessionTiles > 0) {
    logMsg(`Rozrzucono obornik na ${RT.sessionTiles} ${zag(RT.sessionTiles)} (+35% do kolejnego plonu).`, 'good');
  } else if (w && RT.sessionTiles > 0) {
    logMsg(`${w.verb}: ${RT.sessionTiles} ${zag(RT.sessionTiles)}.`);
  }
  RT.sessionKg = 0;
  RT.sessionTiles = 0;
  if (msg) logMsg(msg, type);
}

export function checkVehicle(vid: VehicleId): void {
  const S = GAME_STATE;
  const v = S.vehicles[vid];
  const C = VEH[vehicleKindOf(vid)];
  const name = vehicleDisplayName(vid);
  const W = S.flags.warn;
  if (v.cond <= 0 && !v.broken) {
    v.cond = 0;
    v.broken = true;
    if (vid === S.active) {
      RT.target = null;
      raiseTool();
    }
    soundEngine.play('error');
    logMsg(
      `AWARIA! ${name} stanął. Wezwij mechanika — warsztat wychodzi dużo taniej, jeśli zdążysz przed awarią.`,
      'bad',
    );
  }
  if (v.fuel <= 0) {
    v.fuel = 0;
    if (!W[vid + 'empty']) {
      W[vid + 'empty'] = true;
      if (vid === S.active) {
        RT.target = null;
        raiseTool();
      }
      soundEngine.play('error');
      logMsg(`Skończyło się paliwo! ${name} stoi.`, 'bad');
    }
  } else W[vid + 'empty'] = false;

  const fuelPct = (v.fuel / C.tankL) * 100;
  if (fuelPct < CONFIG.WARN_FUEL_PCT && !W[vid + 'fuel'] && v.fuel > 0) {
    W[vid + 'fuel'] = true;
    soundEngine.play('warn');
    logMsg(`Uwaga: niski poziom paliwa (${name}).`, 'warn');
  }
  if (fuelPct > CONFIG.WARN_FUEL_PCT + 10) W[vid + 'fuel'] = false;
  if (v.cond < CONFIG.WARN_COND_PCT && !W[vid + 'cond'] && !v.broken) {
    W[vid + 'cond'] = true;
    soundEngine.play('warn');
    logMsg(`Uwaga: ${name} stuka — zajrzyj do warsztatu.`, 'warn');
  }
  if (v.cond > CONFIG.WARN_COND_PCT + 10) W[vid + 'cond'] = false;
}

export function barnTotalKg(s: GameState = GAME_STATE): number {
  return s.barn.wheat + s.barn.potato + s.barn.rapeseed + s.barn.beet + s.barn.corn;
}

export function fieldRotationPenalty(fid: number): number {
  const rep = GAME_STATE.fields[fid]?.repeatCount || 0;
  if (rep >= 3) return CONFIG.ROTATION_PENALTY_3;
  if (rep === 2) return CONFIG.ROTATION_PENALTY_2;
  return 0;
}

function recordFieldSownCrop(fid: number, crop: CropId, excludeTileIdx: number): void {
  const fs = GAME_STATE.fields[fid];
  if (!fs || LAYOUT.fields[fid]?.kind === 'meadow') return;
  const hasExistingCrop = fs.tiles.some(
    (t, i) => i !== excludeTileIdx && (t.s === ST.SOWN || t.s === ST.GROWING || t.s === ST.READY),
  );
  if (hasExistingCrop) return;
  if (fs.lastCrop === crop) {
    fs.repeatCount = (fs.repeatCount || 1) + 1;
    if (fs.repeatCount === 2) {
      logMsg(
        `[PŁODOZMIAN] ${LAYOUT.fields[fid].name}: druga z rzędu uprawa ${CROPS[crop].gen} (-20% plonu). Siej na przemian!`,
        'warn',
      );
    } else if (fs.repeatCount >= 3) {
      logMsg(
        `[PŁODOZMIAN] ${LAYOUT.fields[fid].name}: monokultura ${CROPS[crop].gen} (-35% plonu)!`,
        'bad',
      );
    }
  } else {
    fs.lastCrop = crop;
    fs.repeatCount = 1;
  }
}

export function consumeWork(vid: VehicleId, w: WorkDef): void {
  const S = GAME_STATE;
  const v = S.vehicles[vid];
  const mudMul = CONFIG.SEASONS[S.poraRoku].mudFuelMul * (S.weather === 'rain' ? 1.15 : 1);
  v.fuel = Math.max(0, v.fuel - w.fuel * mudMul);
  v.cond = Math.max(0, v.cond - w.wear);
  checkVehicle(vid);
}

/* ---------- pracownik AI ---------- */
function buildWorkTileList(fid: number, w: WorkDef): number[] {
  const f = LAYOUT.fields[fid];
  const tiles = GAME_STATE.fields[fid].tiles;
  const out: number[] = [];
  for (let r = 0; r < f.h; r++) {
    for (let k = 0; k < f.w; k++) {
      const c = r % 2 ? f.w - 1 - k : k;
      const idx = r * f.w + c;
      if (tileMatches(tiles[idx], w)) out.push(idx);
    }
  }
  return out;
}

function stopWorkerWithMsg(wk: WorkerState, msg: string, type: LogType = 'info'): void {
  if (wk.vehicleId && GAME_STATE.vehicles[wk.vehicleId]) {
    GAME_STATE.vehicles[wk.vehicleId].toolDown = false;
  }
  wk.active = false;
  wk.vehicleId = null;
  wk.fid = null;
  wk.tiles = [];
  wk.tileIdx = 0;
  wk.taskLabel = '';
  wk.mode = undefined;
  wk.shuttleRoute = undefined;
  wk.shuttlePhase = undefined;
  wk.shuttleSource = undefined;
  wk.shuttleDest = undefined;
  wk.shuttleWait = 0;
  logMsg(msg, type);
  RT.ctxSig = '';
}

function buildingZoneCenter(bid: string): { x: number; y: number } {
  const b = LAYOUT.buildings.find((o) => o.id === bid);
  if (b && b.zone) {
    return { x: (b.zone.x + b.zone.w / 2) * TS, y: (b.zone.y + 0.5) * TS };
  }
  return { x: (LAYOUT.indPark.x + 0.5) * TS, y: (LAYOUT.indPark.y + 0.5) * TS };
}

function shuttleLoadMatchesRoute(crop: CargoId | null, route: ShuttleRoute): boolean {
  if (!crop) return false;
  if (route === 'auto') return true;
  if (route === 'wheat_mill') return crop === 'wheat';
  if (route === 'potato_distillery') return crop === 'potato';
  if (route === 'rapeseed_oilmill') return crop === 'rapeseed';
  if (route === 'milk_dairy') return crop === 'milk';
  return crop === 'flour' || crop === 'cheese' || crop === 'starch' || crop === 'oil';
}

function shuttleDestForCargo(crop: CargoId): string | null {
  if (crop === 'wheat') return 'mill';
  if (crop === 'potato') return 'distillery';
  if (crop === 'rapeseed') return 'oilmill';
  if (crop === 'milk') return 'dairy';
  if (crop === 'flour' || crop === 'cheese' || crop === 'starch' || crop === 'oil') return 'export_hub';
  return null;
}

interface ShuttlePick {
  source: string;
  dest: string;
  crop: CargoId;
  avail: number;
  destRoom: number;
}

function pickShuttleSource(route: ShuttleRoute, sourceFilter: ShuttleSourceFilter = 'auto'): ShuttlePick | null {
  const S = GAME_STATE;
  const tryWheatMill = (): ShuttlePick | null => {
    const avail = Math.floor(S.barn.wheat);
    const destRoom = Math.floor(PLANTS.mill.inputCap - S.plants.mill.input);
    return avail >= 1 && destRoom >= 1 ? { source: 'barn', dest: 'mill', crop: 'wheat', avail, destRoom } : null;
  };
  const tryPotatoDist = (): ShuttlePick | null => {
    const avail = Math.floor(S.barn.potato);
    const destRoom = Math.floor(PLANTS.distillery.inputCap - S.plants.distillery.input);
    return avail >= 1 && destRoom >= 1
      ? { source: 'barn', dest: 'distillery', crop: 'potato', avail, destRoom }
      : null;
  };
  const tryRapeseedOil = (): ShuttlePick | null => {
    const avail = Math.floor(S.barn.rapeseed);
    const destRoom = Math.floor(PLANTS.oilmill.inputCap - S.plants.oilmill.input);
    return avail >= 1 && destRoom >= 1
      ? { source: 'barn', dest: 'oilmill', crop: 'rapeseed', avail, destRoom }
      : null;
  };
  const tryMilkDairy = (): ShuttlePick | null => {
    const destRoom = Math.floor(PLANTS.dairy.inputCap - S.plants.dairy.input);
    if (destRoom < 1) return null;
    let sources: { id: string; amt: number }[] = [
      { id: 'barn', amt: Math.floor(S.products.milk) },
      ...(S.bazaHodowlanaOdblokowana ? [{ id: 'cowshed_pgr', amt: Math.floor(S.livestock.cowshed_pgr.pending) }] : []),
      ...(S.livestock.cowshed.unlocked ? [{ id: 'cowshed', amt: Math.floor(S.livestock.cowshed.pending) }] : []),
    ];
    if (sourceFilter !== 'auto') {
      sources = sources.filter((s) => s.id === sourceFilter);
    }
    sources.sort((a, b) => b.amt - a.amt);
    if (sources[0] && sources[0].amt >= 1) {
      return { source: sources[0].id, dest: 'dairy', crop: 'milk', avail: sources[0].amt, destRoom };
    }
    return null;
  };
  const tryExport = (): ShuttlePick | null => {
    const candidates: { pid: PlantId; outId: ProcessedProductId; amt: number }[] = (
      ['mill', 'oilmill', 'dairy', 'distillery'] as PlantId[]
    )
      .map((pid) => ({ pid, outId: PLANTS[pid].outputId, amt: Math.floor(S.plants[pid].output) }))
      .sort((a, b) => b.amt - a.amt);
    if (candidates[0] && candidates[0].amt >= 1) {
      return {
        source: candidates[0].pid,
        dest: 'export_hub',
        crop: candidates[0].outId,
        avail: candidates[0].amt,
        destRoom: VEH.star200.capKg,
      };
    }
    return null;
  };

  if (route === 'wheat_mill') return tryWheatMill();
  if (route === 'potato_distillery') return tryPotatoDist();
  if (route === 'rapeseed_oilmill') return tryRapeseedOil();
  if (route === 'milk_dairy') return tryMilkDairy();
  if (route === 'export_products') return tryExport();
  return tryExport() || tryMilkDairy() || tryRapeseedOil() || tryWheatMill() || tryPotatoDist();
}

function executeShuttlePickup(wk: WorkerState, vid: VehicleId, pick: ShuttlePick): number {
  const S = GAME_STATE;
  const v = S.vehicles[vid];
  const cap = capOf(vid);
  const room = Math.max(0, cap - v.load.kg);
  const take = Math.min(room, pick.avail, pick.destRoom);
  if (take <= 0) return 0;

  if (pick.source === 'barn') {
    if (pick.crop === 'wheat') S.barn.wheat = Math.max(0, S.barn.wheat - take);
    else if (pick.crop === 'potato') S.barn.potato = Math.max(0, S.barn.potato - take);
    else if (pick.crop === 'rapeseed') S.barn.rapeseed = Math.max(0, S.barn.rapeseed - take);
    else if (pick.crop === 'milk') S.products.milk = Math.max(0, S.products.milk - take);
  } else if (pick.source === 'cowshed') {
    S.livestock.cowshed.pending = Math.max(0, S.livestock.cowshed.pending - take);
    S.flags.warn.cowshed_full = false;
  } else if (pick.source === 'cowshed_pgr') {
    S.livestock.cowshed_pgr.pending = Math.max(0, S.livestock.cowshed_pgr.pending - take);
    S.flags.warn.cowshed_pgr_full = false;
  } else if (
    pick.source === 'mill' ||
    pick.source === 'dairy' ||
    pick.source === 'distillery' ||
    pick.source === 'oilmill'
  ) {
    S.plants[pick.source].output = Math.max(0, S.plants[pick.source].output - take);
  }

  v.load.crop = pick.crop;
  v.load.kg += take;
  const unit = pick.crop === 'milk' || pick.crop === 'oil' ? 'L' : 'kg';
  popup(v.x, v.y - 10, `+${Math.round(take)} ${unit}`, '#e8d27a');
  wk.shuttleWait = 0.45;
  return take;
}

function executeShuttleDropoff(wk: WorkerState, vid: VehicleId, dest: string, silent = false): boolean {
  const S = GAME_STATE;
  const v = S.vehicles[vid];
  const L = v.load;
  if (!L.crop || L.kg <= 0) return true;

  if (dest === 'export_hub') {
    if (L.crop !== 'flour' && L.crop !== 'cheese' && L.crop !== 'starch' && L.crop !== 'oil') return false;
    const price = effectiveProcessedPrice(L.crop);
    const total = round2(L.kg * price);
    const kg = Math.round(L.kg);
    const meta = CONFIG.PROCESSED_PRODUCTS[L.crop];
    const qtyStr = L.crop === 'oil' ? `${kg} L` : fmtKg(kg);
    L.kg = 0;
    L.crop = null;
    S.cash = round2(S.cash + total);
    S.stats.earned += total;
    recordFinance('incProcessed', total);
    popup(v.x, v.y - 12, `+${Math.round(total)} PLN`, '#a8d080');
    if (!silent) {
      soundEngine.play('cash');
      logMsg(`[STAR 200] ${wk.name} sprzedał ${qtyStr} ${meta.gen} na Eksporcie (+${fmtMoney(total)}).`, 'good');
    }
    checkGoals();
    wk.shuttleWait = 0.45;
    return true;
  }

  if (dest === 'mill' || dest === 'dairy' || dest === 'distillery' || dest === 'oilmill') {
    const cfg = PLANTS[dest];
    const st = S.plants[dest];
    if (L.crop !== cfg.inputCrop) return false;
    const room = Math.floor(cfg.inputCap - st.input);
    if (room <= 0) return false;
    const put = Math.min(room, L.kg);
    st.input += put;
    L.kg -= put;
    if (L.kg <= 0.01) {
      L.kg = 0;
      L.crop = null;
    }
    popup(v.x, v.y - 12, `+${Math.round(put)} ${cfg.inputUnit}`, '#a8d080');
    if (!silent) {
      soundEngine.play('harvest');
      logMsg(
        `[STAR 200] ${wk.name} dostarczył ${Math.round(put)} ${cfg.inputUnit} do: ${cfg.name}.`,
        'good',
      );
    }
    wk.shuttleWait = 0.45;
    return true;
  }
  return false;
}

function shuttleWaypoint(vx: number, vy: number, gx: number, gy: number): { x: number; y: number } {
  const bx = CONFIG.PGR_BORDER_X * TS;
  const by = CONFIG.SECTOR_Y_BORDER * TS;
  // Przejazd przez otwarty szlaban północ-południe (x=30.5, y=44.5) gdy jedziemy między górą a Strefą Przemysłową
  if (vx < bx && gx < bx && (vy < by) !== (gy < by)) {
    const gateX = 30.5 * TS;
    const gateY = 44.5 * TS;
    if (Math.hypot(vx - gateX, vy - gateY) > TS * 1.5 && Math.abs(vy - gateY) > TS * 1.5) {
      return { x: gateX, y: gateY };
    }
  }
  // Przejazd przez otwarty szlaban wschód-zachód (x=64.5, y=59.5) między Bazą PGR a Strefą Przemysłową
  if ((vx < bx) !== (gx < bx) && vy >= by && gy >= by) {
    const gateX = 64.5 * TS;
    const gateY = 59.5 * TS;
    if (Math.hypot(vx - gateX, vy - gateY) > TS * 1.5 && Math.abs(vx - gateX) > TS * 1.5) {
      return { x: gateX, y: gateY };
    }
  }
  return { x: gx, y: gy };
}

function advanceWorkerOffline(days: number): void {
  const S = GAME_STATE;
  for (const wk of getWorkers()) {
    if (!wk.active || !wk.vehicleId) continue;
    const vid = wk.vehicleId;
    const v = S.vehicles[vid];
    if (!v || !v.owned) {
      stopWorkerWithMsg(wk, `[PRACOWNIK] ${wk.name} zakończył pracę.`, 'info');
      continue;
    }

    if (wk.mode === 'shuttle') {
      const route = wk.shuttleRoute || 'auto';
      const trips = Math.max(1, Math.floor(days * 8));
      const C = VEH[vehicleKindOf(vid)];
      for (let t = 0; t < trips && wk.active; t++) {
        if (v.broken || v.fuel <= 0) {
          stopWorkerWithMsg(wk, `[PRACOWNIK] ${wk.name} zatrzymał Stara 200 (awaria lub brak ropy).`, 'bad');
          break;
        }
        if (v.load.kg > 0 && v.load.crop) {
          const dest = shuttleDestForCargo(v.load.crop);
          if (!dest || !executeShuttleDropoff(wk, vid, dest, true)) {
            stopWorkerWithMsg(wk, `[PRACOWNIK] ${wk.name} zatrzymał kurs — magazyn docelowy pełny.`, 'warn');
            break;
          }
          const dp = buildingZoneCenter(dest);
          v.x = dp.x;
          v.y = dp.y;
        } else {
          const pick = pickShuttleSource(route, wk.shuttleSourceFilter || 'auto');
          if (!pick) {
            stopWorkerWithMsg(wk, `[PRACOWNIK] ${wk.name} ukończył nocne kursy transportowe!`, 'good');
            break;
          }
          executeShuttlePickup(wk, vid, pick);
          executeShuttleDropoff(wk, vid, pick.dest, true);
          const dp = buildingZoneCenter(pick.dest);
          v.x = dp.x;
          v.y = dp.y;
        }
        v.fuel = Math.max(0, v.fuel - C.fuelDrivePerSec * 12);
        v.cond = Math.max(0, v.cond - C.wearDrivePerSec * 12);
        checkVehicle(vid);
      }
      continue;
    }

    if (wk.fid === null) continue;
    const w = workDefFor(vid);
    if (!w) {
      stopWorkerWithMsg(wk, `[PRACOWNIK] ${wk.name} zakończył pracę.`, 'info');
      continue;
    }
    const f = LAYOUT.fields[wk.fid];
    const fs = S.fields[wk.fid];
    let budget = Math.floor(days / 0.0045);
    while (budget > 0 && wk.active) {
      while (wk.tileIdx < wk.tiles.length && !tileMatches(fs.tiles[wk.tiles[wk.tileIdx]], w)) {
        wk.tileIdx++;
      }
      if (wk.tileIdx >= wk.tiles.length) {
        stopWorkerWithMsg(wk, `[PRACOWNIK] ${wk.name} ukończył zadanie w nocy: ${wk.taskLabel}!`, 'good');
        break;
      }
      const idx = wk.tiles[wk.tileIdx];
      v.x = (f.x + (idx % f.w) + 0.5) * TS;
      v.y = (f.y + Math.floor(idx / f.w) + 0.5) * TS;
      const res = applyTileWork(vid, wk.fid, idx, true);
      wk.tileIdx++;
      budget--;
      if (res.stoppedReason) {
        stopWorkerWithMsg(wk, `[PRACOWNIK] ${wk.name}: ${res.stoppedReason}`, res.stopType || 'warn');
        break;
      }
    }
    if (wk.active) {
      while (wk.tileIdx < wk.tiles.length && !tileMatches(fs.tiles[wk.tiles[wk.tileIdx]], w)) {
        wk.tileIdx++;
      }
      if (wk.tileIdx >= wk.tiles.length) {
        stopWorkerWithMsg(wk, `[PRACOWNIK] ${wk.name} ukończył zadanie w nocy: ${wk.taskLabel}!`, 'good');
      }
    }
  }
}

/* ---------- prace polowe ---------- */
export function toolLabel(fid: number): string {
  const S = GAME_STATE;
  const v = AV();
  const w = workDefFor(S.active);
  if (v.toolDown && w) return `Podnieś ${w.short}`;
  if (!w) return 'Brak narzędzia — podjedź pod wiatę';
  if (S.poraRoku === 'zima' && w.task !== 'collect') {
    return 'Zima: prace polowe wstrzymane (dozwolona tylko zwózka bel/wykopków)';
  }
  const harvBlock = harvestSeasonBlockReason(fid, w);
  if (harvBlock) return harvBlock;
  if (countMatch(fid, w) > 0) {
    if (w.task === 'sow') {
      const sc = w.crops ? activeSeederCrop(S.active) : w.crop;
      if (sc && !CROPS[sc].sowSeasons.includes(S.poraRoku)) {
        const okSeasons = CROPS[sc].sowSeasons.map((s) => CONFIG.SEASONS[s].label).join(', ');
        return `${CROPS[sc].name}: poza oknem siewnym (siew: ${okSeasons})`;
      }
      if (sc) return `Opuść ${w.short} — ${w.verb.toLowerCase()} (${CROPS[sc].name}: ${S.seeds[sc]} por.)`;
    }
    return `Opuść ${w.short} — ${w.verb.toLowerCase()}`;
  }
  return `${w.short[0].toUpperCase() + w.short.slice(1)} nie pasuje do tego pola`;
}

export function toggleTool(): void {
  const S = GAME_STATE;
  const v = AV();
  const vid = S.active;
  if (v.toolDown) {
    const w = workDefFor(vid);
    if (w) raiseTool(`${w.short[0].toUpperCase() + w.short.slice(1)} ${w.fem ? 'podniesiona' : 'podniesiony'}.`);
    return;
  }
  const ft = currentFieldTile(v);
  if (!ft) {
    logMsg('Wjedź na pole albo stań na żółtym prostokącie przed budynkiem.');
    return;
  }
  if (!canWorkField(ft.fid)) {
    logMsg(`${ft.def.name} nie jest twoja — możesz ją kupić (opcja w panelu).`, 'warn');
    return;
  }
  if (fieldBusy(ft.fid)) {
    logMsg(`Na polu ${ft.def.name} pracuje teraz ekipa SKR.`);
    return;
  }
  const w = workDefFor(vid);
  if (!w) {
    logMsg('Ciągnik nie ma podczepionego narzędzia — podjedź pod wiatę.', 'warn');
    return;
  }
  if (S.poraRoku === 'zima' && w.task !== 'collect') {
    logMsg('Zima: ziemia i łąki są zamarznięte — prace polowe wstrzymane do wiosny!', 'warn');
    return;
  }
  if (!S.fields[ft.fid].owned && S.contract?.kind === 'fieldwork' && S.contract.fid === ft.fid && w.task !== S.contract.task) {
    logMsg(
      `Sąsiad zlecił tu tylko ${S.contract.task === 'bale' ? 'prasowanie słomy' : 'orkę pługiem'} na wyznaczonych zagonach.`,
      'warn',
    );
    return;
  }
  if (v.fuel <= 0) {
    logMsg('Bez paliwa nie ruszysz.', 'warn');
    return;
  }
  if (ft.def.kind === 'meadow' && (w.task === 'plow' || w.task === 'sow')) {
    logMsg(`${ft.def.name}: łąki nie trzeba orać ani siać — po skoszeniu sama odrasta.`, 'warn');
    return;
  }
  const harvBlock = harvestSeasonBlockReason(ft.fid, w);
  if (harvBlock) {
    logMsg(`${ft.def.name}: ${harvBlock}`, 'warn');
    return;
  }
  if (countMatch(ft.fid, w) === 0) {
    logMsg(`${ft.def.name}: ${w.short} nic tu nie zrobi. ${fieldHint(ft.fid)}`, 'warn');
    return;
  }
  const sowCrop = w.task === 'sow' ? (w.crops ? activeSeederCrop(vid) : w.crop) : null;
  if (w.task === 'sow' && sowCrop) {
    if (!CROPS[sowCrop].sowSeasons.includes(S.poraRoku)) {
      const okSeasons = CROPS[sowCrop].sowSeasons.map((s) => CONFIG.SEASONS[s].label).join(', ');
      logMsg(`${CROPS[sowCrop].name}: poza oknem siewnym! Można siać w: ${okSeasons}.`, 'warn');
      return;
    }
    if (S.seeds[sowCrop] <= 0) {
      logMsg(`Brak materiału (${CROPS[sowCrop].seedName}). Kup w skupie.`, 'warn');
      return;
    }
  }
  if (w.task === 'spread' && (v.load.crop !== 'manure' || v.load.kg <= 0)) {
    logMsg('Rozrzutnik jest pusty — załaduj obornik przy stodole.', 'warn');
    return;
  }
  if (w.task === 'harvest' || w.task === 'collect') {
    if (v.load.kg >= capOf(vid) - 1) {
      logMsg(`${VEH[vehicleKindOf(vid)].capName} pełna — rozładuj w stodole.`, 'warn');
      return;
    }
    if (w.task === 'harvest' && v.load.kg > 0) {
      const loadOk = w.crops ? w.crops.includes(v.load.crop as CropId) : v.load.crop === w.crop;
      if (!loadOk) {
        logMsg('W zbiorniku jest inny plon — najpierw rozładuj.', 'warn');
        return;
      }
    }
    if (w.task === 'collect' && v.load.kg > 0 && v.load.crop) {
      const c = fieldCounts(ft.fid);
      const canPotato = v.load.crop === 'potato' && c.dug > 0;
      const canStraw = v.load.crop === 'straw' && c.baled > 0;
      const canHay = v.load.crop === 'hay' && c.hayBaled > 0;
      if (!canPotato && !canStraw && !canHay) {
        logMsg('Na przyczepie jest inny ładunek — najpierw rozładuj w stodole.', 'warn');
        return;
      }
    }
  }
  v.toolDown = true;
  RT.lastWorkKey = -1;
  RT.sessionKg = 0;
  RT.sessionTiles = 0;
  soundEngine.play('toolDown');
  logMsg(`${w.verb}: ${w.short} ${w.fem ? 'opuszczona' : 'opuszczony'}. Jedź po zagonach.`);
  processCurrentTile();
}

function applyTileWork(
  vid: VehicleId,
  fid: number,
  idx: number,
  byWorker: boolean,
): { worked: boolean; stoppedReason?: string; stopType?: LogType; contractCompleted?: boolean } {
  const S = GAME_STATE;
  const v = S.vehicles[vid];
  const w = workDefFor(vid);
  const f = LAYOUT.fields[fid];
  const fs = S.fields[fid];
  const t = fs.tiles[idx];
  if (!w || !t) return { worked: false };
  if (S.poraRoku === 'zima' && w.task !== 'collect') {
    return { worked: false, stoppedReason: 'Zima: ziemia zamarznięta.', stopType: 'warn' };
  }
  if ((w.task === 'harvest' || w.task === 'dig') && tileMatchesCropAndState(t, w) && !tileMatches(t, w) && t.c) {
    return {
      worked: false,
      stoppedReason: harvestSeasonBlockMessage(t.c, Boolean(w.forageSilage)),
      stopType: 'warn',
    };
  }
  if (!tileMatches(t, w)) return { worked: false };

  const isNeighborPatch = !fs.owned;
  if (isNeighborPatch) {
    if (byWorker) return { worked: false };
    if (!S.contract || S.contract.kind !== 'fieldwork' || S.contract.fid !== fid || w.task !== S.contract.task) {
      return { worked: false };
    }
    if (!isContractFieldTile(fid, idx)) return { worked: false };
  }

  const tx = f.x + (idx % f.w);
  const ty = f.y + Math.floor(idx / f.w);
  const cx = (tx + 0.5) * TS;
  const cy = (ty + 0.5) * TS;
  const capName = VEH[vehicleKindOf(vid)].capName;
  const sowCrop = w.task === 'sow' ? (w.crops ? activeSeederCrop(vid) : w.crop) : null;

  if (w.task === 'plow') {
    if (t.s === ST.SWATH) {
      t.fert = round2((t.fert || 0) + CONFIG.STRAW_PLOW_BONUS);
      popup(cx, cy - 8, '+10% PLON', '#a8d080');
    }
    t.s = ST.PLOWED;
    t.c = null;
    t.g = 0;
    if (!byWorker) RT.sessionTiles++;
    dust(cx, cy, PAL.soilHi, byWorker ? 3 : 6);
    if (!byWorker) soundEngine.play('workTile');
  } else if (w.task === 'sow' && sowCrop) {
    if (!CROPS[sowCrop].sowSeasons.includes(S.poraRoku)) {
      return {
        worked: false,
        stoppedReason: `${CROPS[sowCrop].name}: poza sezonem siewu.`,
        stopType: 'warn',
      };
    }
    if (S.seeds[sowCrop] <= 0) {
      return {
        worked: false,
        stoppedReason: `Skończył się materiał siewny (${CROPS[sowCrop].seedName}).`,
        stopType: 'warn',
      };
    }
    recordFieldSownCrop(fid, sowCrop, idx);
    S.seeds[sowCrop]--;
    t.s = ST.SOWN;
    t.c = sowCrop;
    t.g = 0;
    if (!byWorker) RT.sessionTiles++;
    dust(cx, cy, PAL.seed, byWorker ? 2 : 3);
    if (!byWorker) soundEngine.play('workTile');
  } else if (w.task === 'mow') {
    t.s = ST.GRASS_CUT;
    t.g = 0;
    if (!byWorker) RT.sessionTiles++;
    dust(cx, cy, PAL.grassHi, byWorker ? 3 : 5);
    if (!byWorker) soundEngine.play('workTile');
  } else if (w.task === 'ted') {
    t.s = ST.HAY_SWATH;
    t.g = 0;
    if (!byWorker) RT.sessionTiles++;
    dust(cx, cy, '#96a84c', byWorker ? 3 : 5);
    if (!byWorker) soundEngine.play('workTile');
  } else if (w.task === 'bale') {
    const isHay = t.s === ST.HAY_SWATH;
    t.s = isHay ? ST.HAY_BALED : ST.BALED;
    if (!byWorker) RT.sessionTiles++;
    dust(cx, cy, isHay ? '#b6a84e' : PAL.wheatRh, byWorker ? 3 : 5);
    if (!byWorker) soundEngine.play('workTile');
  } else if (w.task === 'spread') {
    if (v.load.crop !== 'manure' || v.load.kg <= 0) {
      return {
        worked: false,
        stoppedReason: 'Rozrzutnik pusty — uzupełnij obornik przy stodole.',
        stopType: 'warn',
      };
    }
    const used = Math.min(v.load.kg, CONFIG.MANURE_PER_TILE);
    v.load.kg = Math.max(0, v.load.kg - used);
    if (v.load.kg <= 0.01) {
      v.load.kg = 0;
      v.load.crop = null;
    }
    t.manured = true;
    t.fert = round2((t.fert || 0) + CONFIG.MANURE_BONUS);
    if (!byWorker) RT.sessionTiles++;
    popup(cx, cy - 8, '+35% PLON', '#a8d080');
    dust(cx, cy, PAL.soilDk, byWorker ? 3 : 6);
    if (!byWorker) soundEngine.play('workTile');
  } else if (w.task === 'dig') {
    t.s = ST.DUG;
    if (!byWorker) RT.sessionTiles++;
    dust(cx, cy, PAL.potato, byWorker ? 3 : 5);
    if (!byWorker) soundEngine.play('workTile');
  } else if (w.task === 'harvest' && t.c) {
    const tileCrop = t.c;
    const L = v.load;
    const cap = capOf(vid);
    if (L.kg >= cap - 1) {
      return {
        worked: false,
        stoppedReason: `${capName} pełna — jedź do stodoły i rozładuj.`,
        stopType: 'warn',
      };
    }
    if (L.kg > 0 && L.crop !== tileCrop) {
      return {
        worked: false,
        stoppedReason: 'W zbiorniku jest inny plon — najpierw rozładuj.',
        stopType: 'warn',
      };
    }
    const cr = CROPS[tileCrop];
    const fertMul = 1 + (t.fert || 0);
    const rotMul = 1 - fieldRotationPenalty(fid);
    const silageMul = w.forageSilage && t.s === ST.GROWING ? Math.min(1, 0.8 + t.g * 0.2) : 1;
    const kg = Math.max(
      1,
      Math.round(cr.yieldKg * fertMul * rotMul * silageMul * (1 + (Math.random() * 2 - 1) * CONFIG.YIELD_VARIANCE)),
    );
    const take = Math.min(kg, cap - L.kg);
    L.crop = tileCrop;
    L.kg += take;
    S.stats.harvestedKg += take;
    if (!byWorker) RT.sessionKg += take;
    const isSilageCut = Boolean(w.forageSilage && tileCrop === 'corn');
    t.s = tileCrop === 'wheat' ? ST.SWATH : ST.FALLOW;
    t.c = null;
    t.g = 0;
    t.fert = 0;
    t.manured = false;
    popup(cx, cy - 8, isSilageCut ? '+' + take + ' KG SIECZKA' : '+' + take + ' KG', isSilageCut ? '#b6df6b' : '#ecd27a');
    dust(
      cx,
      cy,
      isSilageCut
        ? '#7aa83e'
        : tileCrop === 'rapeseed'
          ? '#d8c248'
          : tileCrop === 'beet'
            ? '#a6967a'
            : PAL.wheatRh,
      byWorker ? 3 : 5,
    );
    if (!byWorker) soundEngine.play('harvest');
  } else if (w.task === 'collect') {
    const cargo: 'potato' | 'straw' | 'hay' | null =
      t.s === ST.DUG ? 'potato' : t.s === ST.BALED ? 'straw' : t.s === ST.HAY_BALED ? 'hay' : null;
    if (!cargo) return { worked: false };
    const L = v.load;
    if (L.kg > 0 && L.crop && L.crop !== cargo) {
      return {
        worked: false,
        stoppedReason: 'Na przyczepie jest inny ładunek — rozładuj ją w stodole.',
        stopType: 'warn',
      };
    }
    const cap = capOf(vid);
    if (L.kg >= cap - 1) {
      return {
        worked: false,
        stoppedReason: `${capName} pełna — jedź do stodoły i rozładuj.`,
        stopType: 'warn',
      };
    }
    let kg = 0;
    if (cargo === 'potato') {
      const fertMul = 1 + (t.fert || 0);
      const rotMul = 1 - fieldRotationPenalty(fid);
      kg = Math.max(
        1,
        Math.round(CROPS.potato.yieldKg * fertMul * rotMul * (1 + (Math.random() * 2 - 1) * CONFIG.YIELD_VARIANCE)),
      );
      t.fert = 0;
      t.manured = false;
    } else if (cargo === 'straw') {
      kg = Math.round(CONFIG.STRAW_YIELD_KG * (1 + (Math.random() * 2 - 1) * 0.1));
    } else {
      kg = Math.round(CONFIG.HAY_YIELD_KG * (1 + (Math.random() * 2 - 1) * 0.1));
    }
    const take = Math.min(kg, cap - L.kg);
    L.crop = cargo;
    L.kg += take;
    if (cargo === 'potato') S.stats.harvestedKg += take;
    if (!byWorker) RT.sessionKg += take;
    t.s = cargo === 'hay' ? ST.GRASS_REGROW : ST.FALLOW;
    t.c = null;
    t.g = 0;
    const popCol = cargo === 'straw' ? PAL.wheatRh : cargo === 'hay' ? '#b6a84e' : '#ecd27a';
    popup(cx, cy - 8, '+' + take + ' KG', popCol);
    dust(cx, cy, cargo === 'potato' ? PAL.potato : popCol, byWorker ? 3 : 5);
    if (!byWorker) soundEngine.play('harvest');
  }

  consumeWork(vid, w);
  if (!byWorker) {
    const energyMul = VEH[vehicleKindOf(vid)].energyWorkMul ?? 1;
    consumeEnergy(CONFIG.ENERGY_WORK_PER_TILE[w.task] * energyMul);
    if (isNeighborPatch && S.contract?.kind === 'fieldwork') {
      S.contract.progress++;
      popup(cx, cy - 16, `FUCHA ${S.contract.progress}/${S.contract.targetQty}`, '#62d2e8');
      if (S.contract.progress >= (S.contract.targetQty || 12)) {
        raiseTool();
        completeContract();
        return { worked: true, contractCompleted: true };
      }
    }
  }

  if (v.broken) return { worked: true, stoppedReason: 'Awaria maszyny — wymaga naprawy.', stopType: 'bad' };
  if (v.fuel <= 0) return { worked: true, stoppedReason: 'Skończyło się paliwo w baku.', stopType: 'bad' };
  if (w.task === 'spread' && v.load.kg <= 0) {
    return { worked: true, stoppedReason: 'Rozrzutnik pusty — uzupełnij obornik przy stodole.', stopType: 'warn' };
  }
  if ((w.task === 'harvest' || w.task === 'collect') && v.load.kg >= capOf(vid)) {
    return { worked: true, stoppedReason: `${capName} pełna — jedź do stodoły i rozładuj.`, stopType: 'warn' };
  }
  if (w.task === 'sow' && sowCrop && S.seeds[sowCrop] <= 0) {
    return { worked: true, stoppedReason: `Skończył się materiał siewny (${CROPS[sowCrop].seedName}).`, stopType: 'warn' };
  }
  return { worked: true };
}

export function processCurrentTile(): void {
  const S = GAME_STATE;
  const vid = S.active;
  const v = AV();
  if (!v.toolDown) return;
  const ft = currentFieldTile(v);
  if (!ft || !canWorkField(ft.fid) || fieldBusy(ft.fid)) {
    raiseTool('Zjechano z pola — narzędzie podniesione.');
    return;
  }
  const key = ft.fid * 10000 + ft.idx;
  if (key === RT.lastWorkKey) return;
  RT.lastWorkKey = key;
  const w = workDefFor(vid);
  if (!w || !tileMatches(ft.tile, w)) return;
  const res = applyTileWork(vid, ft.fid, ft.idx, false);
  if (res.contractCompleted) return;
  if (RT.fade > 0.8 || !v.toolDown) return;
  if (res.stoppedReason) {
    raiseTool(res.stoppedReason, res.stopType);
    return;
  }
  if (countMatch(ft.fid, w) === 0) raiseTool(`${ft.def.name}: ${w.done}`, 'good');
}

/* ---------- usługi SKR ---------- */
export function serviceTileList(fid: number, kind: ServiceKind): number[] {
  const f = LAYOUT.fields[fid];
  const tiles = GAME_STATE.fields[fid].tiles;
  const out: number[] = [];
  for (let r = 0; r < f.h; r++) {
    for (let k = 0; k < f.w; k++) {
      const c = r % 2 ? f.w - 1 - k : k;
      const idx = r * f.w + c;
      const t = tiles[idx];
      if (kind === 'harvest_wheat' && t.s === ST.READY && t.c === 'wheat') out.push(idx);
      else if (kind === 'harvest_rapeseed' && t.s === ST.READY && t.c === 'rapeseed') out.push(idx);
      else if (kind === 'harvest_corn' && t.s === ST.READY && t.c === 'corn') out.push(idx);
      else if (kind === 'harvest_potato' && ((t.s === ST.READY && t.c === 'potato') || t.s === ST.DUG)) out.push(idx);
      else if (kind === 'plant_potato' && t.s === ST.PLOWED) out.push(idx);
      else if (kind === 'bale_straw' && t.s === ST.SWATH) out.push(idx);
      else if (kind === 'bale_hay' && t.s === ST.HAY_SWATH) out.push(idx);
    }
  }
  return out;
}

export function serviceCost(kind: ServiceKind, n: number): number {
  const s = CONFIG.SERVICES[kind];
  return round2((s.fee + n * s.perTile) * effectiveServiceMultiplier());
}

export function serviceCount(fid: number, kind: ServiceKind): number {
  const n = serviceTileList(fid, kind).length;
  return kind === 'plant_potato' ? Math.min(n, GAME_STATE.seeds.potato) : n;
}

export function serviceOptions(fid: number, withName: boolean): ContextOption[] {
  const S = GAME_STATE;
  if (!S.fields[fid].owned || fieldBusy(fid) || S.poraRoku === 'zima') return [];
  const pre = withName ? LAYOUT.fields[fid].name + ': ' : '';
  const out: ContextOption[] = [];
  const seasonRuleFor = (kind: ServiceKind): { seasons: SeasonId[]; verb: string } | null => {
    if (kind === 'plant_potato') return { seasons: CROPS.potato.sowSeasons, verb: 'siew' };
    if (kind === 'harvest_wheat') return { seasons: CROPS.wheat.harvestSeasons, verb: 'zbiór' };
    if (kind === 'harvest_rapeseed') return { seasons: CROPS.rapeseed.harvestSeasons, verb: 'zbiór' };
    if (kind === 'harvest_corn') return { seasons: CROPS.corn.harvestSeasons, verb: 'zbiór na ziarno' };
    if (kind === 'harvest_potato') return { seasons: CROPS.potato.harvestSeasons, verb: 'wykopki' };
    return null;
  };
  (
    [
      ['harvest_wheat', 'kombajn SKR (pszenica)'],
      ['harvest_rapeseed', 'kombajn SKR (rzepak)'],
      ['harvest_corn', 'kombajn SKR (kukurydza)'],
      ['harvest_potato', 'wykopki SKR'],
      ['plant_potato', 'sadzenie SKR'],
      ['bale_straw', 'prasa SKR'],
      ['bale_hay', 'prasa do siana SKR'],
    ] as [ServiceKind, string][]
  ).forEach(([kind, lbl]) => {
    const n = serviceCount(fid, kind);
    if (!n) return;
    const rule = seasonRuleFor(kind);
    if (rule && !rule.seasons.includes(S.poraRoku)) {
      if (!withName) {
        const okSeasons = rule.seasons.map((s) => CONFIG.SEASONS[s].label).join(', ');
        out.push({
          label: `${lbl} — ${rule.verb} tylko: ${okSeasons}`,
          fn: () => ACTIONS.orderService(fid, kind),
          disabled: true,
        });
      }
      return;
    }
    if (isSkrBlocked(kind)) {
      out.push({
        label: `${pre}${lbl} — niedostępne (awaria SKR)`,
        fn: () => ACTIONS.orderService(fid, kind),
        disabled: true,
      });
      return;
    }
    const cost = serviceCost(kind, n);
    out.push({
      label: `${pre}zamów ${lbl} — ${n} ${zag(n)} (${fmtMoney(cost)})`,
      fn: () => ACTIONS.orderService(fid, kind),
      disabled: S.cash < cost,
    });
  });
  return out;
}

export function updateServices(days: number): void {
  const S = GAME_STATE;
  S.services.forEach((job) => {
    const def = CONFIG.SERVICES[job.kind];
    job.t += days;
    const rotMul = 1 - fieldRotationPenalty(job.fid);
    while (job.t >= def.daysPerTile && job.i < job.tiles.length) {
      job.t -= def.daysPerTile;
      const t = S.fields[job.fid].tiles[job.tiles[job.i]];
      if (job.kind === 'plant_potato') {
        if (t.s === ST.PLOWED) {
          recordFieldSownCrop(job.fid, 'potato', job.tiles[job.i]);
          t.s = ST.SOWN;
          t.c = 'potato';
          t.g = 0;
        }
      } else if (job.kind === 'bale_straw') {
        if (t.s === ST.SWATH) {
          t.s = ST.BALED;
        }
      } else if (job.kind === 'bale_hay') {
        if (t.s === ST.HAY_SWATH) {
          t.s = ST.HAY_BALED;
        }
      } else if (((t.s === ST.READY && t.c === job.crop) || (job.crop === 'potato' && t.s === ST.DUG)) && t.c) {
        const cr = CROPS[t.c];
        const fertMul = 1 + (t.fert || 0);
        job.kg += Math.max(
          1,
          Math.round(cr.yieldKg * fertMul * rotMul * (1 + (Math.random() * 2 - 1) * CONFIG.YIELD_VARIANCE)),
        );
        t.s = job.kind === 'harvest_wheat' ? ST.SWATH : ST.FALLOW;
        t.c = null;
        t.g = 0;
        t.fert = 0;
        t.manured = false;
      }
      job.i++;
    }
    if (job.i >= job.tiles.length) job.done = true;
  });
  S.services.filter((j) => j.done).forEach(finishService);
  S.services = S.services.filter((j) => !j.done);
}

export function finishService(job: ServiceJob): void {
  const S = GAME_STATE;
  const name = LAYOUT.fields[job.fid].name;
  if (job.kind === 'plant_potato') {
    logMsg(`SKR: ${name} obsadzone ziemniakami.`, 'good');
    return;
  }
  if (job.kind === 'bale_straw') {
    logMsg(`SKR: ${name} — słoma sprasowana w bele (zbierz je przyczepą do stodoły).`, 'good');
    return;
  }
  if (job.kind === 'bale_hay') {
    logMsg(`SKR: ${name} — siano sprasowane w bele (zbierz je przyczepą do stodoły).`, 'good');
    return;
  }
  const room = Math.max(0, CONFIG.BARN_CAP_KG - barnTotalKg(S));
  const toBarn = Math.min(room, job.kg);
  const extra = job.kg - toBarn;
  S.barn[job.crop] += toBarn;
  S.stats.harvestedKg += job.kg;
  logMsg(`SKR: ${name} — zwieziono ${fmtKg(toBarn)} ${CROPS[job.crop].gen} do stodoły.`, 'good');
  if (extra > 0) {
    const v = round2(extra * effectiveCropPrice(job.crop) * CONFIG.SERVICE_OVERFLOW_PRICE);
    S.cash = round2(S.cash + v);
    recordFinance('incCrops', v);
    logMsg(`Stodoła pełna — SKR sprzedał nadwyżkę ${fmtKg(extra)} za ${fmtMoney(v)}.`, 'warn');
    checkGoals();
  }
}

/* ---------- akcje ---------- */
export function repairCost(vid: VehicleId): number {
  return round2((100 - GAME_STATE.vehicles[vid].cond) * CONFIG.REPAIR_PER_PCT * VEH[vehicleKindOf(vid)].repairMul);
}

export function emergencyCost(vid: VehicleId): number {
  const v = GAME_STATE.vehicles[vid];
  const E = CONFIG.EMERGENCY;
  return round2(
    E.baseFee + Math.max(0, E.repairTo - v.cond) * CONFIG.REPAIR_PER_PCT * E.priceMul * VEH[vehicleKindOf(vid)].repairMul,
  );
}

export function checkGoals(): void {
  const S = GAME_STATE;
  (
    [
      [5000, '5000 PLN w kasie! Czas pomyśleć o własnym sprzęcie.'],
      [10000, '10 000 PLN! Sąsiedzi zaczynają pytać, jak to robisz.'],
      [25000, '25 000 PLN w kasie! Możesz wykupić Tereny po PGR za wschodnim szlabanem (Etap II).'],
      [45000, '45 000 PLN w kasie! Po odblokowaniu PGR możesz wykupić Bazę Hodowlaną PGR (Etap III).'],
      [100000, '100 000 PLN w kasie! Cel Etapu II osiągnięty — czas na Etap III (200 000 PLN)!'],
      [120000, '120 000 PLN w kasie! Po odblokowaniu Bazy PGR możesz wykupić Strefę Przemysłową (Etap IV)!'],
      [200000, 'CEL ETAPU III OSIĄGNIĘTY: 200 000 PLN! Prawdziwy magnat rolny w powiecie!'],
      [500000, 'CEL OSTATECZNY OSIĄGNIĘTY: 500 000 PLN! Jesteś Królem Polskiego Rolnictwa!'],
    ] as [number, string][]
  ).forEach(([v, msg]) => {
    if (S.cash >= v && !S.flags.goals[v]) {
      S.flags.goals[v] = true;
      soundEngine.play('goal');
      logMsg(msg, 'good');
    }
  });
}

export const ACTIONS = {
  unload() {
    const S = GAME_STATE;
    const vid = S.active;
    const v = AV();
    const L = v.load;
    if (L.kg <= 0 || !L.crop) {
      logMsg(`${v.implement === 'spreader' ? 'Rozrzutnik' : VEH[vehicleKindOf(vid)].capName} jest pusta.`);
      return;
    }
    if (L.forContract) {
      if (S.contract && S.contract.kind === 'transport' && S.contract.crop === L.crop) {
        S.contract.pickupLeft += L.kg;
      }
      logMsg(`Odłożono ${fmtKg(L.kg)} towaru sąsiada z powrotem pod stodołę.`, 'info');
      L.kg = 0;
      L.crop = null;
      L.forContract = false;
      soundEngine.play('harvest');
      return;
    }
    if (L.crop === 'straw') {
      const room = CONFIG.STRAW_CAP_KG - S.straw;
      if (room <= 0) {
        logMsg('Zapas słomy w stodole jest pełny!', 'warn');
        return;
      }
      const kg = Math.min(room, L.kg);
      S.straw += kg;
      L.kg -= kg;
      soundEngine.play('harvest');
      logMsg(`Rozładowano ${fmtKg(kg)} słomy do stodoły.`, 'good');
    } else if (L.crop === 'hay') {
      const room = CONFIG.HAY_CAP_KG - S.hay;
      if (room <= 0) {
        logMsg('Zapas siana w stodole jest pełny!', 'warn');
        return;
      }
      const kg = Math.min(room, L.kg);
      S.hay += kg;
      L.kg -= kg;
      soundEngine.play('harvest');
      logMsg(`Rozładowano ${fmtKg(kg)} siana do stodoły.`, 'good');
    } else if (L.crop === 'pigs') {
      const targetId = RT.zone === 'pigsty_pgr' ? 'pigsty_pgr' : 'pigsty';
      const pigCfg = LIVESTOCK[targetId];
      const pigSt = S.livestock[targetId];
      const pigCount = Math.floor(L.kg / CONFIG.PIG_TARGET_KG);
      const room = pigCfg.maxAnimals - pigSt.count;
      if (room <= 0 || pigCount <= 0) {
        logMsg(`${pigCfg.name} jest pełna — zawieź tuczniki na Skup / Rzeźnię!`, 'warn');
        return;
      }
      const put = Math.min(room, pigCount);
      if (!Array.isArray(pigSt.pigWeights)) pigSt.pigWeights = [];
      for (let i = 0; i < put; i++) pigSt.pigWeights.push(CONFIG.PIG_TARGET_KG);
      pigSt.count = pigSt.pigWeights.length;
      L.kg -= put * CONFIG.PIG_TARGET_KG;
      soundEngine.play('oink');
      logMsg(`Zwrócono ${put} szt. tuczników z powrotem do: ${pigCfg.name}.`, 'info');
    } else if (L.crop === 'manure') {
      const inBaza = S.bazaHodowlanaOdblokowana && v.y >= CONFIG.SECTOR_Y_BORDER * TS && v.x >= CONFIG.PGR_BORDER_X * TS;
      const room = inBaza ? CONFIG.MANURE_PGR_CAP_KG - S.manurePgr : CONFIG.MANURE_CAP_KG - S.manure;
      if (room <= 0) {
        logMsg(inBaza ? 'Wielka płyta obornikowa PGR jest pełna!' : 'Pryzma obornika przy stodole jest pełna!', 'warn');
        return;
      }
      const kg = Math.min(room, L.kg);
      if (inBaza) S.manurePgr += kg;
      else S.manure += kg;
      L.kg -= kg;
      soundEngine.play('workTile');
      logMsg(
        inBaza
          ? `Zwrócono ${fmtKg(kg)} obornika na płytę obornikową PGR.`
          : `Zwrócono ${fmtKg(kg)} obornika na pryzmę przy stodole.`,
        'good',
      );
    } else if (L.crop === 'milk') {
      const litry = Math.round(L.kg);
      S.products.milk += litry;
      L.kg = 0;
      soundEngine.play('moo');
      logMsg(`Zlano ${litry} L mleka do zbiornika przy gospodarstwie.`, 'good');
    } else if (L.crop === 'flour' || L.crop === 'cheese' || L.crop === 'starch' || L.crop === 'oil') {
      logMsg('Gotowe wyroby z przetwórni sprzedaj w Eksport Hurtowy (Strefa Przemysłowa)!', 'warn');
      return;
    } else {
      const room = CONFIG.BARN_CAP_KG - barnTotalKg(S);
      if (room <= 0) {
        logMsg('Stodoła pełna! Sprzedaj coś w skupie.', 'warn');
        return;
      }
      const kg = Math.min(room, L.kg);
      S.barn[L.crop] += kg;
      L.kg -= kg;
      soundEngine.play('harvest');
      logMsg(`Rozładowano ${fmtKg(kg)} ${CROPS[L.crop].gen} do stodoły.`, 'good');
    }
    if (L.kg <= 0.01) {
      L.kg = 0;
      L.crop = null;
      L.forContract = false;
    }
  },
  repair(maxPct?: number) {
    const S = GAME_STATE;
    const vid = S.active;
    const v = AV();
    const per = CONFIG.REPAIR_PER_PCT * VEH[vehicleKindOf(vid)].repairMul;
    let pct = Math.min(100 - v.cond, maxPct || 100);
    if (pct <= 0.01) {
      logMsg('Mechanik: „Jak nowy, panie”.');
      return;
    }
    let cost = pct * per;
    if (cost > S.cash) {
      pct = Math.floor(S.cash / per);
      cost = pct * per;
    }
    if (pct <= 0) {
      logMsg('Nie stać cię na naprawę.', 'warn');
      return;
    }
    v.cond = Math.min(100, v.cond + pct);
    S.cash = round2(S.cash - cost);
    recordFinance('expFuelRepair', cost);
    soundEngine.play('repair');
    logMsg(`Warsztat: ${vehicleDisplayName(vid)} +${Math.round(pct)}% za ${fmtMoney(cost)}.`, 'good');
    checkVehicle(vid);
  },
  refuel(maxL?: number) {
    const S = GAME_STATE;
    const vid = S.active;
    const v = AV();
    const fp = effectiveFuelPrice();
    let L = Math.min(VEH[vehicleKindOf(vid)].tankL - v.fuel, maxL || 999);
    if (L < 0.5) {
      logMsg('Bak jest pełny.');
      return;
    }
    let cost = L * fp;
    if (cost > S.cash) {
      L = Math.floor(S.cash / fp);
      cost = L * fp;
    }
    if (L <= 0) {
      logMsg('Nie stać cię na paliwo.', 'warn');
      return;
    }
    v.fuel += L;
    S.cash = round2(S.cash - cost);
    recordFinance('expFuelRepair', cost);
    soundEngine.play('refuel');
    logMsg(`Zatankowano ${Math.round(L)} L ropy za ${fmtMoney(cost)}.`, 'good');
    checkVehicle(vid);
  },
  loadFromBarn(cid: CropId | 'manure' | 'hay') {
    const S = GAME_STATE;
    const vid = S.active;
    const v = AV();
    if (cid === 'manure') {
      if (!isTractor(vid) || v.implement !== 'spreader') {
        logMsg('Podczep rozrzutnik obornika N-267 w wiacie, żeby nabrać obornika.', 'warn');
        return;
      }
      const L = v.load;
      const room = capOf(vid) - L.kg;
      if (room <= 0) {
        logMsg('Rozrzutnik jest pełny — wywieź obornik na pole.', 'warn');
        return;
      }
      const avail = Math.round(S.manure);
      if (avail <= 0) {
        logMsg('Pryzma obornika jest pusta.');
        return;
      }
      const take = Math.min(room, avail);
      S.manure = Math.max(0, S.manure - take);
      L.crop = 'manure';
      L.kg += take;
      soundEngine.play('workTile');
      logMsg(`Załadowano ${fmtKg(take)} obornika na rozrzutnik. Rozrzuć na polu (+35% plonu).`, 'good');
      return;
    }
    if (!hasCargoBed(vid)) {
      logMsg('Podczep przyczepę D-47 w wiacie albo użyj ciężarówki Star 200.', 'warn');
      return;
    }
    const L = v.load;
    if (L.kg > 0 && (L.crop !== cid || L.forContract)) {
      logMsg('Na skrzyni / przyczepie jest inny ładunek — najpierw rozładuj albo sprzedaj go.', 'warn');
      return;
    }
    const room = capOf(vid) - L.kg;
    if (room <= 0) {
      logMsg('Ładownia jest pełna — zawieź ładunek do celu.', 'warn');
      return;
    }
    const avail = cid === 'hay' ? Math.round(S.hay) : Math.round(S.barn[cid]);
    const nameGen = cid === 'hay' ? 'siana' : CROPS[cid].gen;
    if (avail <= 0) {
      logMsg(`Brak ${nameGen} w stodole.`);
      return;
    }
    const take = Math.min(room, avail);
    if (cid === 'hay') S.hay = Math.max(0, S.hay - take);
    else S.barn[cid] = Math.max(0, S.barn[cid] - take);
    L.crop = cid;
    L.kg += take;
    soundEngine.play('harvest');
    logMsg(`Załadowano ${fmtKg(take)} ${nameGen} (${VEH[vehicleKindOf(vid)].capName.toLowerCase()}).`, 'good');
  },
  loadMilkToVehicle(source: 'barn' | 'cowshed' | 'cowshed_pgr') {
    const S = GAME_STATE;
    const vid = S.active;
    const v = AV();
    if (!hasCargoBed(vid)) {
      logMsg('Podczep przyczepę D-47 lub podjedź ciężarówką Star 200, żeby przewieźć mleko.', 'warn');
      return;
    }
    const L = v.load;
    if (L.kg > 0 && (L.crop !== 'milk' || L.forContract)) {
      logMsg('Na pojeździe jest inny ładunek — najpierw go rozładuj.', 'warn');
      return;
    }
    const room = Math.floor(capOf(vid) - L.kg);
    if (room <= 0) {
      logMsg('Cysterna / skrzynia jest pełna — zawieź mleko do Mleczarni!', 'warn');
      return;
    }
    let avail = 0;
    if (source === 'barn') avail = Math.floor(S.products.milk);
    else if (S.livestock[source].unlocked) avail = Math.floor(S.livestock[source].pending);
    if (avail <= 0) {
      logMsg('Brak mleka do załadunku.', 'warn');
      return;
    }
    const take = Math.min(room, avail);
    if (source === 'barn') {
      S.products.milk = Math.max(0, S.products.milk - take);
    } else {
      S.livestock[source].pending = Math.max(0, S.livestock[source].pending - take);
      S.flags.warn[`${source}_full`] = false;
    }
    L.crop = 'milk';
    L.kg += take;
    soundEngine.play('moo');
    logMsg(`Załadowano ${take} L mleka! Zawieź do Mleczarni i Serowarni w Strefie Przemysłowej.`, 'good');
  },
  toggleDairyKeepMilk() {
    const S = GAME_STATE;
    S.dairyKeepMilk = !S.dairyKeepMilk;
    soundEngine.play('attach');
    logMsg(
      S.dairyKeepMilk
        ? '[MLEKO] Odbiór o 06:00 przełączył się na ZBIORNIK: mleko zostaje w gospodarstwie do wywozu do Mleczarni!'
        : '[MLEKO] Odbiór o 06:00 przełączył się na AUTO-SPRZEDAŻ za gotówkę.',
      'info',
    );
  },
  unloadToPlant(pid: PlantId) {
    const S = GAME_STATE;
    if (!S.przetworniaOdblokowana) return;
    const cfg = PLANTS[pid];
    const st = S.plants[pid];
    const L = AV().load;
    if (L.kg <= 0 || L.forContract || L.crop !== cfg.inputCrop) {
      logMsg(`${cfg.name} przyjmuje tylko surowiec: ${cfg.inputName.toLowerCase()}.`, 'warn');
      return;
    }
    const room = Math.floor(cfg.inputCap - st.input);
    if (room <= 0) {
      logMsg(`${cfg.name}: magazyn wsadowy jest pełny!`, 'warn');
      return;
    }
    const put = Math.min(room, L.kg);
    st.input += put;
    L.kg -= put;
    if (L.kg <= 0.01) {
      L.kg = 0;
      L.crop = null;
      L.forContract = false;
    }
    soundEngine.play('harvest');
    logMsg(
      `${cfg.name}: przyjęto ${Math.round(put)} ${cfg.inputUnit} wsadu. Przerób na ${cfg.outputName.toLowerCase()} trwa!`,
      'good',
    );
  },
  loadFromPlant(pid: PlantId) {
    const S = GAME_STATE;
    if (!S.przetworniaOdblokowana) return;
    const vid = S.active;
    const v = AV();
    if (!hasCargoBed(vid)) {
      logMsg('Podjedź ciężarówką Star 200 lub ciągnikiem z przyczepą D-47, żeby odebrać gotowy towar.', 'warn');
      return;
    }
    const cfg = PLANTS[pid];
    const st = S.plants[pid];
    const outId = cfg.outputId;
    const L = v.load;
    if (L.kg > 0 && (L.crop !== outId || L.forContract)) {
      logMsg('Na skrzyni jest inny ładunek — najpierw go rozładuj.', 'warn');
      return;
    }
    const room = Math.floor(capOf(vid) - L.kg);
    const avail = Math.floor(st.output);
    if (room <= 0) {
      logMsg('Ładownia pełna — jedź do Eksportu Hurtowego!', 'warn');
      return;
    }
    if (avail <= 0) {
      logMsg(`${cfg.name}: brak gotowego produktu na magazynie.`, 'warn');
      return;
    }
    const take = Math.min(room, avail);
    st.output = Math.max(0, st.output - take);
    L.crop = outId;
    L.kg += take;
    soundEngine.play('harvest');
    logMsg(`Załadowano ${fmtKg(take)} (${cfg.outputName}). Zawieź do Eksportu Hurtowego!`, 'good');
  },
  loadPigs(id: 'pigsty' | 'pigsty_pgr' = 'pigsty') {
    const S = GAME_STATE;
    const vid = S.active;
    const v = AV();
    if (!hasCargoBed(vid)) {
      logMsg('Podczep przyczepę D-47 albo użyj Stara 200, żeby załadować tuczniki na sprzedaż.', 'warn');
      return;
    }
    const L = v.load;
    if (L.kg > 0 && (L.crop !== 'pigs' || L.forContract)) {
      logMsg('Na pojeździe jest inny ładunek — najpierw go rozładuj.', 'warn');
      return;
    }
    const st = S.livestock[id];
    const ready = pigReadyCount(S, id);
    if (ready <= 0) {
      logMsg(`Brak gotowych tuczników (wymagane ${CONFIG.PIG_TARGET_KG} kg).`, 'warn');
      return;
    }
    const roomKg = capOf(vid) - L.kg;
    const maxFit = Math.floor(roomKg / CONFIG.PIG_TARGET_KG);
    if (maxFit <= 0) {
      logMsg('Ładownia jest pełna — zawieź tuczniki na Skup / Rzeźnię!', 'warn');
      return;
    }
    const takeCount = Math.min(ready, maxFit);
    let taken = 0;
    const nextWeights: number[] = [];
    for (const w of st.pigWeights || []) {
      if (taken < takeCount && w >= CONFIG.PIG_TARGET_KG) {
        taken++;
      } else {
        nextWeights.push(w);
      }
    }
    st.pigWeights = nextWeights;
    st.count = nextWeights.length;
    L.crop = 'pigs';
    L.kg += taken * CONFIG.PIG_TARGET_KG;
    soundEngine.play('oink');
    logMsg(
      `Załadowano ${taken}× tucznika (${fmtKg(taken * CONFIG.PIG_TARGET_KG)}). Zawieź na Skup / Rzeźnię!`,
      'good',
    );
  },
  sellPigsWholesale(id: 'pigsty_pgr' = 'pigsty_pgr') {
    const S = GAME_STATE;
    const st = S.livestock[id];
    const ready = pigReadyCount(S, id);
    if (ready <= 0) {
      logMsg(`Brak gotowych tuczników (≥${CONFIG.PIG_TARGET_KG} kg) na rampie.`, 'warn');
      return;
    }
    st.pigWeights = (st.pigWeights || []).filter((w) => w < CONFIG.PIG_TARGET_KG);
    st.count = st.pigWeights.length;
    const kg = ready * CONFIG.PIG_TARGET_KG;
    const total = round2(kg * CONFIG.PIG_PRICE_PER_KG);
    S.cash = round2(S.cash + total);
    S.stats.earned += total;
    recordFinance('incCrops', total);
    soundEngine.play('cash');
    soundEngine.play('oink');
    logMsg(
      `[RAMPA PGR] Sprzedano hurtem ${ready} szt. tuczników (${fmtKg(kg)}) prosto z rampy za ${fmtMoney(total)}!`,
      'good',
    );
    checkGoals();
  },
  loadManurePgr() {
    const S = GAME_STATE;
    const vid = S.active;
    const v = AV();
    if (!isTractor(vid) || v.implement !== 'spreader') {
      logMsg('Podczep rozrzutnik obornika N-267 w wiacie, żeby nabrać obornika.', 'warn');
      return;
    }
    const L = v.load;
    const room = capOf(vid) - L.kg;
    if (room <= 0) {
      logMsg('Rozrzutnik jest pełny — wywieź obornik na pole.', 'warn');
      return;
    }
    const avail = Math.round(S.manurePgr);
    if (avail <= 0) {
      logMsg('Płyta obornikowa PGR jest pusta.');
      return;
    }
    const take = Math.min(room, avail);
    S.manurePgr = Math.max(0, S.manurePgr - take);
    L.crop = 'manure';
    L.kg += take;
    soundEngine.play('workTile');
    logMsg(`Załadowano ${fmtKg(take)} obornika z płyty PGR na rozrzutnik (+35% plonu).`, 'good');
  },
  unloadToLivestock(id: 'pigsty' | 'cowshed' | 'pigsty_pgr' | 'cowshed_pgr') {
    const S = GAME_STATE;
    const cfg = LIVESTOCK[id];
    const st = S.livestock[id];
    const v = AV();
    const L = v.load;
    if (!st.unlocked || L.kg <= 0 || !L.crop || L.forContract) return;
    if (L.crop === cfg.feedCrop) {
      const room = cfg.feedCap - st.feed;
      if (room < 0.5) {
        logMsg(`${cfg.name}: magazyn paszy jest pełny.`, 'warn');
        return;
      }
      const take = Math.min(room, L.kg);
      st.feed = Math.min(cfg.feedCap, st.feed + take);
      L.kg -= take;
      S.flags.warn[`${id}_nofeed`] = false;
      soundEngine.play('harvest');
      logMsg(`${cfg.name}: rozładowano z przyczepy ${fmtKg(Math.round(take))} paszy.`, 'good');
    } else if (cfg.feed2Crop && L.crop === cfg.feed2Crop && cfg.feed2Cap) {
      const cur = st.feed2 ?? 0;
      const room = cfg.feed2Cap - cur;
      if (room < 0.5) {
        logMsg(`${cfg.name}: zasobnik pszenicy jest pełny.`, 'warn');
        return;
      }
      const take = Math.min(room, L.kg);
      st.feed2 = Math.min(cfg.feed2Cap, cur + take);
      L.kg -= take;
      S.flags.warn[`${id}_nofeed`] = false;
      soundEngine.play('harvest');
      logMsg(`${cfg.name}: rozładowano z przyczepy ${fmtKg(Math.round(take))} pszenicy.`, 'good');
    } else if (L.crop === 'corn') {
      const cap = cfg.feed2Cap || 500;
      const cur = st.cornFeed ?? 0;
      const room = cap - cur;
      if (room < 0.5) {
        logMsg(`${cfg.name}: zasobnik kiszonki z kukurydzy jest pełny.`, 'warn');
        return;
      }
      const take = Math.min(room, L.kg);
      st.cornFeed = Math.min(cap, cur + take);
      L.kg -= take;
      soundEngine.play('harvest');
      logMsg(`${cfg.name}: rozładowano ${fmtKg(Math.round(take))} kukurydzy (+25% bonus!).`, 'good');
    } else if (L.crop === 'beet' && (id === 'cowshed' || id === 'cowshed_pgr')) {
      const cap = cfg.feedCap || 1000;
      const cur = st.beetFeed ?? 0;
      const room = cap - cur;
      if (room < 0.5) {
        logMsg(`${cfg.name}: zasobnik wysłodków buraczanych jest pełny.`, 'warn');
        return;
      }
      const take = Math.min(room, L.kg);
      st.beetFeed = Math.min(cap, cur + take);
      L.kg -= take;
      soundEngine.play('harvest');
      logMsg(`${cfg.name}: rozładowano ${fmtKg(Math.round(take))} buraków (+20% mleka!).`, 'good');
    } else if (L.crop === 'straw' && cfg.beddingCap) {
      const cur = st.bedding ?? 0;
      const room = cfg.beddingCap - cur;
      if (room < 0.5) {
        logMsg(`${cfg.name}: magazyn ściółki jest pełny.`, 'warn');
        return;
      }
      const take = Math.min(room, L.kg);
      st.bedding = Math.min(cfg.beddingCap, cur + take);
      L.kg -= take;
      S.flags.warn[`${id}_nostraw`] = false;
      soundEngine.play('harvest');
      logMsg(`${cfg.name}: rozładowano z przyczepy ${fmtKg(Math.round(take))} słomy na ściółkę.`, 'good');
    } else {
      logMsg(`Ten budynek nie przyjmuje takiego ładunku z przyczepy.`, 'warn');
      return;
    }
    if (L.kg <= 0.01) {
      L.kg = 0;
      L.crop = null;
      L.forContract = false;
    }
  },
  sellLoad(atExportHub = false) {
    const S = GAME_STATE;
    const vid = S.active;
    const L = AV().load;
    if (L.kg <= 0 || !L.crop) {
      logMsg(`${VEH[vehicleKindOf(vid)].capName} jest pusta.`);
      return;
    }
    if (L.forContract) {
      logMsg('To towar sąsiada ze zlecenia! Oddaj go w zakładce „Zlecenia / Fuchy”.', 'warn');
      return;
    }
    if (L.crop === 'manure') {
      logMsg('Skup nie przyjmuje obornika — rozrzuć go na polu!', 'warn');
      return;
    }
    const cid: CargoId = L.crop;
    const kg = L.kg;
    let unitPrice = 0;
    let nameGen = '';
    let isProcessed = false;
    if (cid === 'straw') {
      unitPrice = effectiveForagePrice('straw');
      nameGen = 'słomy';
    } else if (cid === 'hay') {
      unitPrice = effectiveForagePrice('hay');
      nameGen = 'siana';
    } else if (cid === 'pigs') {
      unitPrice = CONFIG.PIG_PRICE_PER_KG;
      nameGen = 'tuczników (Rzeźnia / Skup)';
    } else if (cid === 'milk') {
      unitPrice = effectiveAnimalPrice('milk');
      nameGen = 'mleka';
    } else if (cid === 'flour' || cid === 'cheese' || cid === 'starch' || cid === 'oil') {
      isProcessed = true;
      unitPrice = round2(effectiveProcessedPrice(cid) * (atExportHub ? 1 : 0.9));
      nameGen = CONFIG.PROCESSED_PRODUCTS[cid].gen;
    } else {
      unitPrice = effectiveCropPrice(cid);
      nameGen = CROPS[cid].gen;
    }
    const total = round2(kg * unitPrice);
    L.kg = 0;
    L.crop = null;
    S.cash = round2(S.cash + total);
    S.stats.earned += total;
    recordFinance(cid === 'milk' ? 'incMilk' : isProcessed ? 'incProcessed' : 'incCrops', total);
    soundEngine.play('cash');
    const kind = vehicleKindOf(vid);
    const fromLabel =
      kind === 'combine' ? 'ze zbiornika kombajnu' : kind === 'star200' ? 'ze Stara 200' : 'z przyczepy';
    const qtyText = cid === 'milk' || cid === 'oil' ? `${Math.round(kg)} L` : fmtKg(kg);
    const placeLabel = atExportHub && isProcessed ? 'na Eksport (100% marży)' : isProcessed ? 'w Skupie GS (90% ceny)' : 'bez opłaty za transport';
    logMsg(`Sprzedano ${fromLabel} ${qtyText} ${nameGen} za ${fmtMoney(total)} (${placeLabel}).`, 'good');
    checkGoals();
  },
  sellProducts() {
    const S = GAME_STATE;
    let total = 0;
    let eggsTotal = 0;
    let milkTotal = 0;
    const parts: string[] = [];
    for (const k in ANIMAL_PRODUCTS) {
      const pid = k as AnimalProductId;
      const qty = S.products[pid];
      if (qty <= 0) continue;
      const sub = round2(qty * effectiveAnimalPrice(pid));
      total += sub;
      if (pid === 'milk') milkTotal += sub;
      else eggsTotal += sub;
      S.products[pid] = 0;
      parts.push(`${qty} ${ANIMAL_PRODUCTS[pid].unit} ${ANIMAL_PRODUCTS[pid].gen}`);
    }
    if (!parts.length) {
      logMsg('Nie ma jaj ani mleka do sprzedania.');
      return;
    }
    S.cash = round2(S.cash + total);
    S.stats.earned += total;
    if (eggsTotal > 0) recordFinance('incCrops', eggsTotal);
    if (milkTotal > 0) recordFinance('incMilk', milkTotal);
    soundEngine.play('cash');
    logMsg(`Sprzedano ${parts.join(', ')} za ${fmtMoney(total)}.`, 'good');
    checkGoals();
  },
  sellBarnWithTransport() {
    const S = GAME_STATE;
    let gross = 0;
    const parts: string[] = [];
    for (const k in CROPS) {
      const cid = k as CropId;
      const kg = S.barn[cid];
      if (kg <= 0) continue;
      gross += round2(kg * effectiveCropPrice(cid));
      S.barn[cid] = 0;
      parts.push(`${fmtKg(kg)} ${CROPS[cid].gen}`);
    }
    if (!parts.length) {
      logMsg('W stodole nie ma plonów do sprzedania.');
      return;
    }
    const fee = round2(gross * CONFIG.TRANSPORT_FEE_RATE);
    const net = round2(gross - fee);
    S.cash = round2(S.cash + net);
    S.stats.earned += net;
    recordFinance('incCrops', net);
    soundEngine.play('cash');
    logMsg(
      `Sprzedano prosto ze stodoły (${parts.join(', ')}) za ${fmtMoney(net)} (opłata za transport: -${fmtMoney(fee)}).`,
      'good',
    );
    checkGoals();
  },
  sellAll() {
    const S = GAME_STATE;
    let total = 0;
    let cropsEggsTotal = 0;
    let milkTotal = 0;
    const parts: string[] = [];
    for (const k in CROPS) {
      const cid = k as CropId;
      const kg = S.barn[cid];
      if (kg <= 0) continue;
      const sub = round2(kg * effectiveCropPrice(cid));
      total += sub;
      cropsEggsTotal += sub;
      S.barn[cid] = 0;
      parts.push(`${fmtKg(kg)} ${CROPS[cid].gen}`);
    }
    for (const k in ANIMAL_PRODUCTS) {
      const pid = k as AnimalProductId;
      const qty = S.products[pid];
      if (qty <= 0) continue;
      const sub = round2(qty * effectiveAnimalPrice(pid));
      total += sub;
      if (pid === 'milk') milkTotal += sub;
      else cropsEggsTotal += sub;
      S.products[pid] = 0;
      parts.push(`${qty} ${ANIMAL_PRODUCTS[pid].unit} ${ANIMAL_PRODUCTS[pid].gen}`);
    }
    if (!parts.length) {
      logMsg('W stodole nie ma nic do sprzedania.');
      return;
    }
    S.cash = round2(S.cash + total);
    S.stats.earned += total;
    if (cropsEggsTotal > 0) recordFinance('incCrops', cropsEggsTotal);
    if (milkTotal > 0) recordFinance('incMilk', milkTotal);
    soundEngine.play('cash');
    logMsg(`Sprzedano ${parts.join(', ')} za ${fmtMoney(total)}.`, 'good');
    checkGoals();
  },
  unlockLivestock(id: LivestockId) {
    const S = GAME_STATE;
    const cfg = LIVESTOCK[id];
    const st = S.livestock[id];
    if (st.unlocked) return;
    if (S.cash < cfg.unlockCost) {
      logMsg(`Brakuje pieniędzy na remont (${fmtMoney(cfg.unlockCost)}).`, 'warn');
      return;
    }
    S.cash = round2(S.cash - cfg.unlockCost);
    recordFinance('expPurchases', cfg.unlockCost);
    st.unlocked = true;
    soundEngine.play('repair');
    logMsg(`${cfg.name} wyremontowana! Możesz kupić ${cfg.animalPlural} i wsypać paszę.`, 'good');
  },
  buyAnimals(id: LivestockId, qty: number) {
    const S = GAME_STATE;
    const cfg = LIVESTOCK[id];
    const st = S.livestock[id];
    if (!st.unlocked) return;
    const n = Math.min(qty, cfg.maxAnimals - st.count);
    if (n <= 0) {
      logMsg(`${cfg.name}: jest już komplet zwierząt.`, 'warn');
      return;
    }
    const cost = n * cfg.animalPrice;
    if (S.cash < cost) {
      logMsg(`Brakuje pieniędzy (${fmtMoney(cost)}).`, 'warn');
      return;
    }
    S.cash = round2(S.cash - cost);
    recordFinance('expPurchases', cost);
    if (id === 'pigsty' || id === 'pigsty_pgr') {
      if (!Array.isArray(st.pigWeights)) st.pigWeights = [];
      for (let i = 0; i < n; i++) st.pigWeights.push(CONFIG.PIG_START_KG);
      st.count = st.pigWeights.length;
    } else {
      st.count += n;
    }
    soundEngine.play(id === 'coop' ? 'cluck' : id === 'pigsty' || id === 'pigsty_pgr' ? 'oink' : 'moo');
    logMsg(
      `Kupiono ${n}× ${n === 1 ? cfg.animalName : cfg.animalPlural} do: ${cfg.name} (${fmtMoney(cost)}).`,
      'good',
    );
  },
  feedLivestock(id: LivestockId, slot: 1 | 2 | 'corn' | 'beet' = 1, maxKg?: number) {
    const S = GAME_STATE;
    const cfg = LIVESTOCK[id];
    const st = S.livestock[id];
    if (!st.unlocked) return;
    const snd = id === 'coop' ? 'cluck' : id === 'pigsty' || id === 'pigsty_pgr' ? 'oink' : 'moo';
    if (slot === 'corn') {
      if (id === 'coop') return;
      const cap = cfg.feed2Cap || 500;
      const cur = st.cornFeed ?? 0;
      const room = cap - cur;
      if (room < 0.5) {
        logMsg(`${cfg.name}: zasobnik kukurydzy jest już pełny.`);
        return;
      }
      const avail = S.barn.corn;
      if (avail <= 0) {
        logMsg('Brak kukurydzy w stodole na kiszonkę/paszę.', 'warn');
        return;
      }
      const take = Math.min(room, avail, maxKg || room);
      S.barn.corn = round2(S.barn.corn - take);
      st.cornFeed = Math.min(cap, cur + take);
      soundEngine.play(snd);
      logMsg(`${cfg.name}: dodano ${fmtKg(Math.round(take))} kukurydzy (+25% wydajności!).`, 'good');
      consumeEnergy(CONFIG.ENERGY_FEED_COST);
      return;
    }
    if (slot === 'beet') {
      if (id !== 'cowshed' && id !== 'cowshed_pgr') return;
      const cap = cfg.feedCap || 1000;
      const cur = st.beetFeed ?? 0;
      const room = cap - cur;
      if (room < 0.5) {
        logMsg(`${cfg.name}: zasobnik buraków jest już pełny.`);
        return;
      }
      const avail = S.barn.beet;
      if (avail <= 0) {
        logMsg('Brak buraków cukrowych w stodole.', 'warn');
        return;
      }
      const take = Math.min(room, avail, maxKg || room);
      S.barn.beet = round2(S.barn.beet - take);
      st.beetFeed = Math.min(cap, cur + take);
      soundEngine.play(snd);
      logMsg(`${cfg.name}: dodano ${fmtKg(Math.round(take))} buraków (+20% mleka!).`, 'good');
      consumeEnergy(CONFIG.ENERGY_FEED_COST);
      return;
    }
    if (slot === 2) {
      if (!cfg.feed2Crop || !cfg.feed2Cap) return;
      const cur2 = st.feed2 ?? 0;
      const room = cfg.feed2Cap - cur2;
      if (room < 0.5) {
        logMsg(`${cfg.name}: koryto z pszenicą jest już pełne.`);
        return;
      }
      const avail = S.barn[cfg.feed2Crop];
      if (avail <= 0) {
        logMsg(`Brak ${CROPS[cfg.feed2Crop].gen} w stodole na paszę.`, 'warn');
        return;
      }
      const take = Math.min(room, avail, maxKg || room);
      S.barn[cfg.feed2Crop] = round2(S.barn[cfg.feed2Crop] - take);
      st.feed2 = Math.min(cfg.feed2Cap, cur2 + take);
      S.flags.warn[id + '_nofeed'] = false;
      soundEngine.play(snd);
      logMsg(`${cfg.name}: wsypano ${fmtKg(Math.round(take))} ${CROPS[cfg.feed2Crop].gen} ze stodoły.`, 'good');
      consumeEnergy(CONFIG.ENERGY_FEED_COST);
      return;
    }
    const room = cfg.feedCap - st.feed;
    if (room < 0.5) {
      logMsg(`${cfg.name}: koryto jest już pełne.`);
      return;
    }
    const fc = cfg.feedCrop;
    const isHay = fc === 'hay';
    const avail = fc === 'hay' ? S.hay : S.barn[fc];
    const nameGen = fc === 'hay' ? 'siana' : CROPS[fc].gen;
    if (avail <= 0) {
      logMsg(
        isHay ? 'Brak siana w stodole! Skoś łąkę, wysusz trawę, sprasuj i zwieź bele.' : `Brak ${nameGen} w stodole na paszę.`,
        'warn',
      );
      return;
    }
    const take = Math.min(room, avail, maxKg || room);
    if (fc === 'hay') S.hay = round2(S.hay - take);
    else S.barn[fc] = round2(S.barn[fc] - take);
    st.feed = Math.min(cfg.feedCap, st.feed + take);
    S.flags.warn[id + '_nofeed'] = false;
    soundEngine.play(snd);
    logMsg(`${cfg.name}: ${isHay ? 'zadano' : 'wsypano'} ${fmtKg(Math.round(take))} ${nameGen} ze stodoły.`, 'good');
    consumeEnergy(CONFIG.ENERGY_FEED_COST);
  },
  beddingLivestock(id: 'pigsty' | 'cowshed' | 'pigsty_pgr' | 'cowshed_pgr', maxKg?: number) {
    const S = GAME_STATE;
    const cfg = LIVESTOCK[id];
    const st = S.livestock[id];
    if (!st.unlocked || !cfg.beddingCap) return;
    const now = st.bedding ?? 0;
    const room = cfg.beddingCap - now;
    if (room < 0.5) {
      logMsg(`${cfg.name}: ściółka jest już pełna.`);
      return;
    }
    const avail = S.straw;
    if (avail <= 0) {
      logMsg('Brak słomy w stodole! Sprasuj pokos po żniwach i zwieź bele.', 'warn');
      return;
    }
    const take = Math.min(room, avail, maxKg || room);
    S.straw = round2(S.straw - take);
    st.bedding = Math.min(cfg.beddingCap, now + take);
    S.flags.warn[id + '_nostraw'] = false;
    soundEngine.play(id === 'pigsty' || id === 'pigsty_pgr' ? 'oink' : 'moo');
    logMsg(`${cfg.name}: wyścielono ${fmtKg(Math.round(take))} słomy ze stodoły.`, 'good');
    consumeEnergy(CONFIG.ENERGY_FEED_COST);
  },
  beddingCows(maxKg?: number) {
    ACTIONS.beddingLivestock('cowshed', maxKg);
  },
  collectLivestock(id: LivestockId) {
    const S = GAME_STATE;
    const cfg = LIVESTOCK[id];
    if (cfg.product === 'pigs') return;
    const st = S.livestock[id];
    const amt = Math.floor(st.pending);
    if (amt <= 0) {
      logMsg(`${cfg.name}: na razie nie ma nic do zebrania.`);
      return;
    }
    st.pending -= amt;
    S.products[cfg.product] += amt;
    S.flags.warn[id + '_full'] = false;
    const prod = ANIMAL_PRODUCTS[cfg.product];
    soundEngine.play(id === 'coop' ? 'cluck' : 'moo');
    logMsg(`${cfg.name}: zebrano ${amt} ${prod.unit} ${prod.gen}.`, 'good');
    consumeEnergy(CONFIG.ENERGY_COLLECT_COST);
  },
  eatMeal() {
    const S = GAME_STATE;
    if (S.kawaDzis) {
      logMsg('Obiad i kawę zjadłeś już dzisiaj — następny posiłek jutro.');
      return;
    }
    if (S.cash < CONFIG.MEAL_COST) {
      logMsg(`Brakuje pieniędzy (${fmtMoney(CONFIG.MEAL_COST)}).`, 'warn');
      return;
    }
    S.cash = round2(S.cash - CONFIG.MEAL_COST);
    recordFinance('expFuelRepair', CONFIG.MEAL_COST);
    S.kawaDzis = true;
    S.energia = Math.min(100, S.energia + CONFIG.MEAL_ENERGY);
    if (S.energia >= CONFIG.FATIGUE_LOW_PCT + 5) S.flags.warn.fatigueLow = false;
    advanceTime(1 / CONFIG.DAY_HOURS);
    soundEngine.play('buy');
    logMsg(
      `Obiad i kawa w domu: +${CONFIG.MEAL_ENERGY}% energii, -${fmtMoney(CONFIG.MEAL_COST)}, czas +1h.`,
      'good',
    );
  },
  buySeeds(k: CropId, n: number) {
    const S = GAME_STATE;
    const cr = CROPS[k];
    const cost = cr.seedPrice * n;
    if (S.cash < cost) {
      logMsg(`Brakuje pieniędzy (${fmtMoney(cost)}).`, 'warn');
      return;
    }
    S.cash = round2(S.cash - cost);
    recordFinance('expPurchases', cost);
    S.seeds[k] += n;
    soundEngine.play('buy');
    logMsg(`Kupiono ${n} porcji: ${cr.seedName} za ${fmtMoney(cost)}.`, 'good');
  },
  buyEquipment(id: EquipmentId) {
    const S = GAME_STATE;
    const e = EQUIP[id];
    const price = e?.price || 0;
    if (!e || S.cash < price) return;
    S.cash = round2(S.cash - price);
    recordFinance('expPurchases', price);
    S.equipment[id] = (S.equipment[id] || 0) + 1;
    soundEngine.play('buy');
    logMsg(
      `Kupiono w Agromie: ${e.name} (${fmtMoney(price)}). Posiadasz: ${S.equipment[id]} szt. (czeka w wiacie).`,
      'good',
    );
  },
  buyVehicle(kind: VehicleKind) {
    const S = GAME_STATE;
    const price = VEH[kind]?.price ?? 0;
    if (!VEH[kind] || S.cash < price) return;
    S.cash = round2(S.cash - price);
    recordFinance('expPurchases', price);
    const id = nextVehicleId(kind);
    const inInd = S.przetworniaOdblokowana && AV().x < CONFIG.PGR_BORDER_X * TS && AV().y >= CONFIG.SECTOR_Y_BORDER * TS;
    const inBaza = S.bazaHodowlanaOdblokowana && AV().x >= CONFIG.PGR_BORDER_X * TS && AV().y >= CONFIG.SECTOR_Y_BORDER * TS;
    const inPgr = S.pgrOdblokowany && AV().x >= CONFIG.PGR_BORDER_X * TS;
    const baseSpot = inInd
      ? LAYOUT.indPark
      : inBaza
        ? LAYOUT.bazaPark
        : inPgr
          ? LAYOUT.pgrPark
          : kind === 'ursus360'
            ? LAYOUT.ursusPark
            : kind === 'combine' || kind === 'star200'
              ? LAYOUT.combinePark
              : LAYOUT.tractorStart;
    const nearby = getOwnedVehicleIds().filter((oid) => {
      const ov = S.vehicles[oid];
      return Math.hypot(ov.x - (baseSpot.x + 0.5) * TS, ov.y - (baseSpot.y + 0.5) * TS) < 42;
    }).length;
    const offsetsX = [0, 1.4, -1.4, 2.4, -2.4];
    const ox = offsetsX[nearby % offsetsX.length];
    const oy = Math.floor(nearby / offsetsX.length) * 1.3;
    S.vehicles[id] = makeVehicle(kind, true, { x: baseSpot.x + ox, y: baseSpot.y + oy }, null);
    soundEngine.play('buy');
    logMsg(
      `Kupiono w Agromie: ${vehicleDisplayName(id)} (${fmtMoney(price)})! Klawisz T przełącza pojazdy.`,
      'good',
    );
  },
  setSeedCrop(crop: CropId) {
    if (crop === 'potato') return;
    const v = AV();
    if (!isTractor(GAME_STATE.active)) return;
    v.seedCrop = crop;
    soundEngine.play('attach');
    logMsg(`[SIEWNIK] Wybrano zasiew: ${CROPS[crop].name} (${GAME_STATE.seeds[crop]} por.).`, 'info');
  },
  setShopTab(tab: 'skup' | 'agroma' | 'fuchy' | 'kontrakty' | 'bank') {
    RT.shopTab = tab;
    if (tab === 'kontrakty') refreshSeasonalOffers(false);
    RT.ctxSig = '';
  },
  acceptSeasonalContract(offerId: string) {
    const S = GAME_STATE;
    if (S.seasonalContract) {
      logMsg('Masz już aktywny kontrakt terminowy!', 'warn');
      return;
    }
    const offer = S.seasonalOffers.find((o) => o.id === offerId);
    if (!offer) return;
    S.seasonalContract = {
      ...offer,
      acceptedAt: totalGameDays(),
      deliveredQty: 0,
    };
    soundEngine.play('buy');
    logMsg(
      `[KONTRAKT SEZONOWY] Podpisano: ${offer.title} (termin: ${CONFIG.SEASONS[offer.deadlineSeason].label} R${offer.deadlineYear}).`,
      'good',
    );
  },
  deliverSeasonalContract() {
    const S = GAME_STATE;
    const sc = S.seasonalContract;
    if (!sc) return;
    const need = Math.max(0, sc.targetQty - sc.deliveredQty);
    if (need <= 0) return;

    const v = AV();
    const L = v.load;
    let give = 0;
    let sourceLabel = '';

    if (L.kg > 0 && !L.forContract && L.crop === sc.item) {
      give = Math.min(need, L.kg);
      L.kg -= give;
      if (L.kg <= 0.01) {
        L.kg = 0;
        L.crop = null;
      }
      sourceLabel = 'z pojazdu';
    } else if (sc.item === 'wheat' || sc.item === 'potato' || sc.item === 'rapeseed' || sc.item === 'beet' || sc.item === 'corn') {
      const avail = S.barn[sc.item];
      if (avail <= 0) {
        logMsg(`Brak ${CROPS[sc.item].gen} w stodole lub na przyczepie.`, 'warn');
        return;
      }
      give = Math.min(need, avail);
      S.barn[sc.item] = round2(S.barn[sc.item] - give);
      sourceLabel = 'ze stodoły';
    } else {
      logMsg('Przywieź gotowy wyrób ciężarówką lub przyczepą!', 'warn');
      return;
    }

    if (give <= 0) return;
    const payout = round2(give * sc.unitPrice);
    sc.deliveredQty = round2(sc.deliveredQty + give);
    S.cash = round2(S.cash + payout);
    S.stats.earned += payout;
    recordFinance('incContracts', payout);
    soundEngine.play('cash');
    const unit = sc.item === 'oil' ? 'L' : 'kg';
    if (sc.deliveredQty >= sc.targetQty - 0.01) {
      logMsg(
        `[KONTRAKT SEZONOWY] Dostarczono całość (${sourceLabel})! Wypłata +${fmtMoney(payout)}. Kontrakt rozliczony!`,
        'good',
      );
      S.seasonalContract = null;
    } else {
      logMsg(
        `[KONTRAKT SEZONOWY] Dostarczono ${Math.round(give)} ${unit} (${sourceLabel}) → +${fmtMoney(payout)}. Pozostało: ${Math.round(sc.targetQty - sc.deliveredQty)} ${unit}.`,
        'good',
      );
    }
    checkGoals();
  },
  acceptContract() {
    const S = GAME_STATE;
    if (S.contract || !S.contractOffer) return;
    const offer = S.contractOffer;
    const now = totalGameDays();
    if (offer.kind === 'loan_equip' && offer.equipId) {
      const eid = offer.equipId;
      if (equipmentOwnedCount(eid) <= 0) {
        logMsg('Nie masz już tej maszyny.', 'warn');
        S.contractOffer = null;
        return;
      }
      if (equipmentFreeCount(eid) <= 0) {
        const donor = getOwnedVehicleIds().find(
          (vid) => isTractor(vid) && !isVehicleDrivenByWorker(vid) && S.vehicles[vid].implement === eid,
        );
        if (!donor) {
          logMsg(`${EQUIP[eid].name} jest teraz używana przez pracownika.`, 'warn');
          return;
        }
        const ov = S.vehicles[donor];
        if (ov.load.kg > 0) {
          logMsg(`Najpierw rozładuj ${EQUIP[eid].name.toLowerCase()}, zanim ją pożyczysz.`, 'warn');
          return;
        }
        ov.toolDown = false;
        ov.implement = null;
      }
      S.cash = round2(S.cash + offer.reward);
      S.stats.earned += offer.reward;
      recordFinance('incContracts', offer.reward);
      checkGoals();
    }
    if (offer.kind === 'fieldwork' && offer.fid !== undefined && offer.tiles) {
      const fs = S.fields[offer.fid];
      if (fs && !fs.owned) {
        offer.tiles.forEach((idx) => {
          const t = fs.tiles[idx];
          if (t) {
            t.s = offer.task === 'bale' ? ST.SWATH : ST.FALLOW;
            t.c = null;
            t.g = 0;
            t.fert = 0;
            t.manured = false;
          }
        });
      }
    }
    S.contract = {
      ...offer,
      acceptedAt: now,
      deadlineAt: now + offer.durationDays,
      progress: 0,
      pickupLeft: offer.kind === 'transport' ? offer.targetQty || 0 : 0,
    };
    S.contractOffer = null;
    soundEngine.play(offer.kind === 'loan_equip' ? 'cash' : 'buy');
    if (offer.kind === 'transport') {
      logMsg(`Przyjęto zlecenie: ${offer.title}. Odbierz towar przy stodole i zawieź na Skup.`, 'good');
    } else if (offer.kind === 'loan_equip') {
      logMsg(`Pożyczono ${EQUIP[offer.equipId!]?.name} sąsiadowi na 24h. Czynsz +${fmtMoney(offer.reward)} od razu do ręki!`, 'good');
    } else {
      logMsg(`Przyjęto zlecenie: ${offer.title} (termin: ${formatRemainingTime(offer.durationDays)}).`, 'good');
    }
  },
  loadNeighborCargo() {
    const S = GAME_STATE;
    const vid = S.active;
    const v = AV();
    const c = S.contract;
    if (!c || c.kind !== 'transport' || c.pickupLeft <= 0 || !c.crop) return;
    if (!hasCargoBed(vid)) {
      logMsg('Podczep przyczepę D-47 w wiacie lub użyj ciężarówki Star 200, żeby zabrać towar sąsiada.', 'warn');
      return;
    }
    const cargo = c.crop as CargoId;
    const L = v.load;
    if (L.kg > 0 && (L.crop !== cargo || !L.forContract)) {
      logMsg('Na przyczepie jest inny ładunek — najpierw ją rozładuj.', 'warn');
      return;
    }
    const room = capOf(vid) - L.kg;
    if (room <= 0) {
      logMsg('Przyczepa jest pełna — zawieź ładunek na Skup.', 'warn');
      return;
    }
    const take = Math.min(room, c.pickupLeft);
    c.pickupLeft -= take;
    L.crop = cargo;
    L.kg += take;
    L.forContract = true;
    soundEngine.play('harvest');
    logMsg(`Załadowano ${fmtKg(take)} towaru sąsiada na przyczepę. Zawieź na Skup (Zlecenia / Fuchy).`, 'good');
  },
  deliverContractCargo() {
    const S = GAME_STATE;
    const v = AV();
    const c = S.contract;
    if (!c || c.kind !== 'transport' || !c.crop) return;
    const L = v.load;
    if (!L.forContract || L.crop !== c.crop || L.kg <= 0) {
      logMsg('Przywieź towar sąsiada załadowany przy stodole!', 'warn');
      return;
    }
    const need = Math.max(0, (c.targetQty || 0) - c.progress);
    const give = Math.min(L.kg, need);
    L.kg -= give;
    if (L.kg <= 0.01) {
      L.kg = 0;
      L.crop = null;
      L.forContract = false;
    }
    c.progress += give;
    soundEngine.play('harvest');
    if (c.progress >= (c.targetQty || 0)) {
      completeContract();
    } else {
      logMsg(`Dostarczono część zlecenia (${fmtKg(c.progress)}/${fmtKg(c.targetQty || 0)}). Zawieź resztę spod stodoły!`, 'good');
    }
  },
  deliverUrgentContract() {
    const S = GAME_STATE;
    const c = S.contract;
    if (!c || c.kind !== 'urgent' || !c.crop || !c.targetQty) return;
    const qty = c.targetQty;
    if (c.crop === 'eggs' || c.crop === 'milk') {
      if (S.products[c.crop] < qty) {
        logMsg(`Za mało towaru (${S.products[c.crop]}/${qty}).`, 'warn');
        return;
      }
      S.products[c.crop] -= qty;
    } else if (c.crop === 'straw') {
      if (S.straw < qty) {
        logMsg(`Za mało słomy w stodole (${fmtKg(S.straw)}/${fmtKg(qty)}).`, 'warn');
        return;
      }
      S.straw = round2(S.straw - qty);
    } else if (c.crop === 'hay') {
      if (S.hay < qty) {
        logMsg(`Za mało siana w stodole (${fmtKg(S.hay)}/${fmtKg(qty)}).`, 'warn');
        return;
      }
      S.hay = round2(S.hay - qty);
    } else {
      if (S.barn[c.crop] < qty) {
        logMsg(`Za mało w stodole (${fmtKg(S.barn[c.crop])}/${fmtKg(qty)}).`, 'warn');
        return;
      }
      S.barn[c.crop] = round2(S.barn[c.crop] - qty);
    }
    completeContract();
  },
  takeLoan(planId: string) {
    const S = GAME_STATE;
    if (S.loan) {
      logMsg('Masz już aktywny kredyt w Banku Spółdzielczym.', 'warn');
      return;
    }
    const plan = CONFIG.LOAN_PLANS.find((p) => p.id === planId);
    if (!plan) return;
    S.loan = {
      planId: plan.id,
      name: plan.name,
      principalInitial: plan.principal,
      principalRemaining: plan.principal,
      totalRemaining: plan.totalWithInterest,
      dailyInstallment: plan.dailyInstallment,
      dailyPrincipal: round2(plan.principal / plan.days),
      daysLeft: plan.days,
      penaltyTotal: 0,
    };
    S.cash = round2(S.cash + plan.principal);
    soundEngine.play('cash');
    logMsg(
      `Bank Spółdzielczy: wypłacono ${plan.name} (+${fmtMoney(plan.principal)}). Rata: ${fmtMoney(plan.dailyInstallment)}/dzień o 00:00.`,
      'good',
    );
    checkGoals();
  },
  payLoanEarly() {
    const S = GAME_STATE;
    const loan = S.loan;
    if (!loan) return;
    const payoff = round2(loan.principalRemaining + loan.penaltyTotal);
    if (S.cash < payoff) {
      logMsg(`Brakuje gotówki na wcześniejszą spłatę (${fmtMoney(payoff)}).`, 'warn');
      return;
    }
    const saved = round2(Math.max(0, loan.totalRemaining - payoff));
    S.cash = round2(S.cash - payoff);
    recordFinance('expLoan', payoff);
    S.loan = null;
    soundEngine.play('repair');
    logMsg(
      `Bank Spółdzielczy: spłacono wcześniej cały kapitał (${fmtMoney(payoff)}, zaoszczędzono ${fmtMoney(saved)} odsetek).`,
      'good',
    );
  },
  attach(id: EquipmentId) {
    const S = GAME_STATE;
    const vid = S.active;
    const v = AV();
    if (!isTractor(vid) || equipmentOwnedCount(id) <= 0) return;
    if (v.implement === id) return;
    if (v.load.kg > 0) {
      logMsg('Na pojeździe jest ładunek — najpierw rozładuj przy stodole.', 'warn');
      return;
    }
    if (equipmentFreeCount(id) <= 0) {
      const donor = getOwnedVehicleIds().find(
        (oid) => oid !== vid && isTractor(oid) && !isVehicleDrivenByWorker(oid) && S.vehicles[oid].implement === id,
      );
      if (!donor) {
        logMsg(
          isEquipmentLoanedOut(id)
            ? `${EQUIP[id].name} jest teraz pożyczona sąsiadowi w ramach fuchy.`
            : `Wszystkie egzemplarze (${EQUIP[id].name}) są używane przez pracownika.`,
          'warn',
        );
        return;
      }
      const ov = S.vehicles[donor];
      if (ov.load.kg > 0) {
        logMsg(`${vehicleDisplayName(donor)} ma załadowany sprzęt (${EQUIP[id].name}) — najpierw go rozładuj.`, 'warn');
        return;
      }
      ov.toolDown = false;
      ov.implement = null;
    }
    v.toolDown = false;
    v.implement = id;
    soundEngine.play('attach');
    logMsg(`Podczepiono do ${vehicleDisplayName(vid)}: ${EQUIP[id].name}.`);
  },
  buyField(fid: number) {
    const S = GAME_STATE;
    const f = LAYOUT.fields[fid];
    if (S.fields[fid].owned || S.cash < f.price) return;
    S.cash = round2(S.cash - f.price);
    recordFinance('expPurchases', f.price);
    S.fields[fid].owned = true;
    soundEngine.play('buy');
    logMsg(`Akt notarialny podpisany: ${f.name} jest twoja (${f.w * f.h} zagonów, ${fmtMoney(f.price)}).`, 'good');
  },
  orderService(fid: number, kind: ServiceKind) {
    const S = GAME_STATE;
    const def = CONFIG.SERVICES[kind];
    if (S.poraRoku === 'zima') {
      logMsg('Zima: usługi polowe SKR wstrzymane do wiosny.', 'warn');
      return;
    }
    if (kind === 'plant_potato' && !CROPS.potato.sowSeasons.includes(S.poraRoku)) {
      const okSeasons = CROPS.potato.sowSeasons.map((s) => CONFIG.SEASONS[s].label).join(', ');
      logMsg(`Ziemniaki: sadzenie SKR dostępne tylko w oknie siewnym (${okSeasons}).`, 'warn');
      return;
    }
    const svcHarvestCrop: Record<string, CropId> = {
      harvest_wheat: 'wheat',
      harvest_rapeseed: 'rapeseed',
      harvest_corn: 'corn',
      harvest_potato: 'potato',
    };
    const hCrop = svcHarvestCrop[kind];
    if (hCrop && !CROPS[hCrop].harvestSeasons.includes(S.poraRoku)) {
      logMsg(`SKR (${def.name}): ${harvestSeasonBlockMessage(hCrop, false)}`, 'warn');
      return;
    }
    if (isSkrBlocked(kind)) {
      logMsg(`Usługa „${def.name}” jest niedostępna z powodu awarii sprzętu w SKR.`, 'warn');
      return;
    }
    if (fieldBusy(fid)) {
      logMsg('Na tym polu już pracuje SKR.');
      return;
    }
    let tiles = serviceTileList(fid, kind);
    if (kind === 'plant_potato') tiles = tiles.slice(0, S.seeds.potato);
    if (!tiles.length) {
      logMsg('SKR nie ma tu nic do roboty.');
      return;
    }
    const cost = serviceCost(kind, tiles.length);
    if (S.cash < cost) {
      logMsg(`Brakuje pieniędzy na usługę (${fmtMoney(cost)}).`, 'warn');
      return;
    }
    S.cash = round2(S.cash - cost);
    recordFinance('expWages', cost);
    if (kind === 'plant_potato') S.seeds.potato -= tiles.length;
    const ft = currentFieldTile();
    if (ft && ft.fid === fid) raiseTool();
    const svcCrop: CropId =
      kind === 'harvest_rapeseed' ? 'rapeseed' : kind === 'harvest_corn' ? 'corn' : kind === 'harvest_wheat' ? 'wheat' : 'potato';
    S.services.push({
      fid,
      kind,
      crop: svcCrop,
      tiles,
      i: 0,
      t: -CONFIG.SERVICE_TRAVEL_DAYS,
      kg: 0,
      done: false,
    });
    soundEngine.play('buy');
    logMsg(
      `Zamówiono: ${def.name}, ${LAYOUT.fields[fid].name} (${tiles.length} ${zag(tiles.length)}) za ${fmtMoney(cost)}. Ekipa zaraz dojedzie.`,
      'good',
    );
  },
  emergencyRepair() {
    const S = GAME_STATE;
    const vid = S.active;
    const v = AV();
    const cost = emergencyCost(vid);
    S.cash = round2(S.cash - cost);
    recordFinance('expFuelRepair', cost);
    v.cond = Math.max(v.cond, CONFIG.EMERGENCY.repairTo);
    v.broken = false;
    soundEngine.play('repair');
    logMsg(`Mechanik z SKR naprawił ${vehicleDisplayName(vid)} w polu: -${fmtMoney(cost)}.`, 'bad');
    if (S.cash < 0) logMsg('Naprawa na kredyt — kasa na minusie.', 'bad');
    checkVehicle(vid);
  },
  emergencyFuel() {
    const S = GAME_STATE;
    const vid = S.active;
    const E = CONFIG.EMERGENCY;
    S.cash = round2(S.cash - E.fuelFee);
    recordFinance('expFuelRepair', E.fuelFee);
    AV().fuel += E.fuelL;
    soundEngine.play('refuel');
    logMsg(`Sąsiad przywiózł kanister (${E.fuelL} L): -${fmtMoney(E.fuelFee)}.`, 'bad');
    checkVehicle(vid);
  },
  switchVehicle(targetId?: VehicleId) {
    const S = GAME_STATE;
    const controllable = getControllableVehicleIds();
    if (controllable.length <= 1) {
      const busyWorker = getWorkers().find((w) => w.active);
      if (busyWorker && getOwnedVehicleIds().length > 1) {
        logMsg(`Druga maszyna jest obsługiwana przez ${busyWorker.name} — odwołaj go, jeśli chcesz ją przejąć.`);
      } else {
        logMsg('Masz tylko jeden dostępny pojazd. Nowe maszyny kupisz w Agromie przy skupie.');
      }
      return;
    }
    const nextId =
      targetId && targetId !== S.active && controllable.includes(targetId) ? targetId : otherVehicleId();
    if (!nextId || nextId === S.active) return;
    raiseTool();
    S.active = nextId;
    RT.target = null;
    RT.camFocus = null;
    soundEngine.play('switch');
    logMsg(`Przesiadka: ${vehicleDisplayName(S.active)}.`);
  },
  unlockPgr() {
    const S = GAME_STATE;
    if (S.pgrOdblokowany) return;
    if (S.cash < CONFIG.PGR_UNLOCK_COST) {
      logMsg(`Brakuje gotówki na wykup Terenów po PGR (${fmtMoney(CONFIG.PGR_UNLOCK_COST)}).`, 'warn');
      return;
    }
    S.cash = round2(S.cash - CONFIG.PGR_UNLOCK_COST);
    recordFinance('expPurchases', CONFIG.PGR_UNLOCK_COST);
    S.pgrOdblokowany = true;
    LAYOUT.fields.forEach((f, fi) => {
      if (f.pgr && !f.baza) S.fields[fi].owned = true;
    });
    soundEngine.play('goal');
    logMsg(
      'ETAP II ODBLOKOWANY! Przejęto tereny po PGR (Pola V, VI, VII, Baza PGR, Elewator, CPN, Łąka Wschodnia). Nowy cel: 100 000 PLN!',
      'good',
    );
    checkGoals();
  },
  unlockBazaHodowlana() {
    const S = GAME_STATE;
    if (!S.pgrOdblokowany) {
      logMsg('Najpierw musisz wykupić Tereny po PGR (Etap II).', 'warn');
      return;
    }
    if (S.bazaHodowlanaOdblokowana) return;
    if (S.cash < CONFIG.BAZA_UNLOCK_COST) {
      logMsg(`Brakuje gotówki na wykup Bazy Hodowlanej PGR (${fmtMoney(CONFIG.BAZA_UNLOCK_COST)}).`, 'warn');
      return;
    }
    S.cash = round2(S.cash - CONFIG.BAZA_UNLOCK_COST);
    recordFinance('expPurchases', CONFIG.BAZA_UNLOCK_COST);
    S.bazaHodowlanaOdblokowana = true;
    S.livestock.pigsty_pgr.unlocked = true;
    S.livestock.cowshed_pgr.unlocked = true;
    LAYOUT.fields.forEach((f, fi) => {
      if (f.baza) S.fields[fi].owned = true;
    });
    soundEngine.play('goal');
    logMsg(
      'ETAP III ODBLOKOWANY! Przejęto Bazę Hodowlaną PGR (Wielka Chlewnia 50 szt., Obora Mleczna 30 szt., Wielkie Łąki II i III) oraz możliwość zatrudnienia Pana Mietka. Nowy cel: 200 000 PLN!',
      'good',
    );
    checkGoals();
  },
  unlockPrzetwornia() {
    const S = GAME_STATE;
    if (!S.bazaHodowlanaOdblokowana) {
      logMsg('Najpierw musisz wykupić Bazę Hodowlaną PGR (Etap III).', 'warn');
      return;
    }
    if (S.przetworniaOdblokowana) return;
    if (S.cash < CONFIG.PRZETWORNIA_UNLOCK_COST) {
      logMsg(`Brakuje gotówki na wykup Strefy Przemysłowej (${fmtMoney(CONFIG.PRZETWORNIA_UNLOCK_COST)}).`, 'warn');
      return;
    }
    S.cash = round2(S.cash - CONFIG.PRZETWORNIA_UNLOCK_COST);
    recordFinance('expPurchases', CONFIG.PRZETWORNIA_UNLOCK_COST);
    S.przetworniaOdblokowana = true;
    soundEngine.play('goal');
    logMsg(
      'ETAP IV ODBLOKOWANY! Przejęto Strefę Przemysłową Gminy (Młyn i Piekarnia +75%, Mleczarnia +80%, Gorzelnia +70%, Eksport Hurtowy). Nowy cel ostateczny: 500 000 PLN („Król Polskiego Rolnictwa”)!',
      'good',
    );
    checkGoals();
  },
  hireWorker(slot: 1 | 2 = 1) {
    const S = GAME_STATE;
    if (slot === 1 && !S.pgrOdblokowany) {
      logMsg('Zatrudnianie pracownika odblokowuje się po wykupieniu Terenów po PGR (Etap II).', 'warn');
      return;
    }
    if (slot === 2 && !S.bazaHodowlanaOdblokowana) {
      logMsg('Drugi pracownik (Pan Mietek) odblokowuje się po wykupieniu Bazy Hodowlanej PGR (Etap III).', 'warn');
      return;
    }
    const wk = slot === 2 ? S.worker2 : S.worker;
    if (wk.hired) {
      logMsg(`${wk.name} jest już zatrudniony.`);
      return;
    }
    wk.hired = true;
    soundEngine.play('buy');
    logMsg(
      `[PRACOWNIK] Zatrudniono: ${wk.name} (dniówka ${fmtMoney(wk.dailyWage)} pobierana o 00:00). Wjedź na pole (lub do Stara 200) i wciśnij H.`,
      'good',
    );
  },
  dismissWorker(slot: 1 | 2 = 1) {
    const S = GAME_STATE;
    const wk = slot === 2 ? S.worker2 : S.worker;
    if (!wk.hired) return;
    if (wk.active) {
      stopWorkerWithMsg(wk, `[PRACOWNIK] Odwołano ${wk.name} i rozwiązano umowę.`, 'info');
    } else {
      logMsg(`[PRACOWNIK] Zwolniono pracownika (${wk.name}).`, 'info');
    }
    wk.hired = false;
  },
  stopWorker(slot?: 1 | 2) {
    const S = GAME_STATE;
    const targets = slot ? [slot === 2 ? S.worker2 : S.worker] : getWorkers();
    targets.forEach((wk) => {
      if (wk.active) {
        stopWorkerWithMsg(wk, `[PRACOWNIK] ${wk.name} zakończył zmianę i czeka na kolejne polecenie.`, 'info');
      }
    });
  },
  assignShuttleWorker(route: ShuttleRoute = 'auto', slot?: 1 | 2) {
    const S = GAME_STATE;
    if (!S.pgrOdblokowany || !S.przetworniaOdblokowana) {
      logMsg('Automatyczne kursy Stara 200 wymagają odblokowanej Strefy Przemysłowej (Etap IV).', 'warn');
      return;
    }
    const vid = S.active;
    const v = AV();
    if (!isTruck(vid)) {
      logMsg('Kursy przemysłowe można zlecić tylko z kabiny ciężarówki Star 200.', 'warn');
      return;
    }
    let wk: WorkerState | undefined;
    if (slot === 1) wk = S.worker;
    else if (slot === 2) wk = S.worker2;
    else {
      const hired = getWorkers().filter((w) => w.hired);
      if (!hired.length) {
        logMsg('Najpierw zatrudnij pracownika w Domu gospodarza, Biurze PGR albo Kwaterze PGR.', 'warn');
        return;
      }
      wk = hired.find((w) => !w.active);
      if (!wk) {
        logMsg('Wszyscy zatrudnieni pracownicy już pracują.', 'warn');
        return;
      }
    }
    if (!wk.hired || wk.active) {
      logMsg(`${wk.name} nie jest teraz dostępny.`, 'warn');
      return;
    }
    const others = getControllableVehicleIds().filter((id) => id !== vid);
    if (!others.length) {
      logMsg('Potrzebujesz drugiego pojazdu (np. ciągnika), żeby przekazać Stara 200 kierowcy.', 'warn');
      return;
    }
    if (v.broken) {
      logMsg('Star 200 jest zepsuty — najpierw go napraw.', 'warn');
      return;
    }
    if (v.fuel <= 0) {
      logMsg('Brak paliwa w Starze 200 — zatankuj przed zleceniem kursu.', 'warn');
      return;
    }
    if (v.load.kg > 0) {
      if (v.load.forContract || !v.load.crop || !shuttleDestForCargo(v.load.crop)) {
        logMsg('Na Starze 200 jest inny ładunek — rozładuj go ręcznie przed zleceniem kursu.', 'warn');
        return;
      }
    } else if (!pickShuttleSource(route)) {
      logMsg('Brak towaru do przewiezienia (lub magazyny docelowe są pełne).', 'warn');
      return;
    }
    const routeNames: Record<ShuttleRoute, string> = {
      auto: 'Logistyka Przemysłowa',
      wheat_mill: 'Pszenica → Młyn',
      potato_distillery: 'Ziemniaki → Gorzelnia',
      rapeseed_oilmill: 'Rzepak → Olejarnia',
      milk_dairy: 'Mleko → Mleczarnia',
      export_products: 'Wyroby → Eksport',
    };
    wk.active = true;
    wk.vehicleId = vid;
    wk.fid = null;
    wk.tiles = [];
    wk.tileIdx = 0;
    wk.mode = 'shuttle';
    wk.shuttleRoute = route;
    wk.shuttleWait = 0;
    wk.taskLabel = routeNames[route];
    RT.target = null;
    RT.moving = false;
    S.active = others[0];
    soundEngine.play('switch');
    logMsg(
      `[STAR 200] ${wk.name} przejął ${vehicleDisplayName(vid)} (kurs: ${routeNames[route]}). Przesiadka do: ${vehicleDisplayName(S.active)}.`,
      'good',
    );
    RT.ctxSig = '';
  },
  assignWorker(slot?: 1 | 2) {
    const S = GAME_STATE;
    if (!S.pgrOdblokowany) {
      logMsg('System pracowników AI odblokowuje się po wykupieniu Terenów po PGR (25 000 PLN).', 'warn');
      return;
    }
    const vid = S.active;
    const v = AV();
    if (isTruck(vid)) {
      const z = RT.zone;
      const route: ShuttleRoute =
        z === 'mill'
          ? 'wheat_mill'
          : z === 'distillery'
            ? 'potato_distillery'
            : z === 'oilmill'
              ? 'rapeseed_oilmill'
              : z === 'dairy'
                ? 'milk_dairy'
                : z === 'export_hub'
                  ? 'export_products'
                  : 'auto';
      ACTIONS.assignShuttleWorker(route, slot);
      return;
    }
    if (S.poraRoku === 'zima') {
      logMsg('Zima: ziemia zamarznięta — prace polowe wstrzymane do wiosny.', 'warn');
      return;
    }
    const ft = currentFieldTile(v);

    let wk: WorkerState | undefined;
    if (slot === 1) {
      wk = S.worker;
    } else if (slot === 2) {
      if (!S.bazaHodowlanaOdblokowana) {
        logMsg('Drugi pracownik (Pan Mietek) odblokowuje się po wykupieniu Bazy Hodowlanej PGR (Etap III).', 'warn');
        return;
      }
      wk = S.worker2;
    } else {
      const hired = getWorkers().filter((w) => w.hired);
      if (!hired.length) {
        logMsg('Najpierw zatrudnij pracownika w Domu gospodarza, Biurze PGR albo Kwaterze PGR.', 'warn');
        return;
      }
      const idle = hired.filter((w) => !w.active);
      if (!idle.length) {
        logMsg('Wszyscy zatrudnieni pracownicy już pracują. Odwołaj któregoś, jeśli chcesz go przekierować.', 'warn');
        return;
      }
      if (idle.length === 1) {
        wk = idle[0];
      } else {
        const preferMietek = Boolean(ft && (ft.def.kind === 'meadow' || ft.def.y >= CONFIG.SECTOR_Y_BORDER));
        wk = preferMietek ? S.worker2 : S.worker;
      }
    }

    if (!wk.hired) {
      logMsg(`Najpierw zatrudnij pracownika (${wk.name}) w Domu, Biurze PGR albo Kwaterze PGR.`, 'warn');
      return;
    }
    if (wk.active) {
      logMsg(`${wk.name} już pracuje (${wk.taskLabel}). Odwołaj go lub użyj drugiego pracownika.`, 'warn');
      return;
    }
    const others = getControllableVehicleIds().filter((id) => id !== vid);
    if (!others.length) {
      logMsg('Kup kolejny ciągnik lub kombajn w Agromie, żeby móc przekazać tę maszynę pracownikowi.', 'warn');
      return;
    }
    if (!ft) {
      logMsg('Wjedź maszyną na wybrane swoje pole lub łąkę i wciśnij H.', 'warn');
      return;
    }
    if (!S.fields[ft.fid].owned) {
      logMsg('Pracownik może pracować tylko na polach należących do gospodarstwa.', 'warn');
      return;
    }
    if (fieldBusy(ft.fid)) {
      logMsg(`Na polu ${ft.def.name} pracuje już ekipa SKR.`, 'warn');
      return;
    }
    if (v.broken) {
      logMsg('Maszyna jest zepsuta — najpierw ją napraw.', 'warn');
      return;
    }
    if (v.fuel <= 0) {
      logMsg('Brak paliwa w baku — zatankuj przed przekazaniem maszyny.', 'warn');
      return;
    }
    const w = workDefFor(vid);
    if (!w) {
      logMsg('Podczep narzędzie w wiacie albo wsiądź do kombajnu przed wydaniem polecenia.', 'warn');
      return;
    }
    const sowCrop = w.task === 'sow' ? (w.crops ? activeSeederCrop(vid) : w.crop) : null;
    if (w.task === 'sow' && sowCrop) {
      if (!CROPS[sowCrop].sowSeasons.includes(S.poraRoku)) {
        logMsg(`${CROPS[sowCrop].name}: poza oknem siewnym w tej porze roku.`, 'warn');
        return;
      }
      if (S.seeds[sowCrop] <= 0) {
        logMsg(`Brak materiału (${CROPS[sowCrop].seedName}).`, 'warn');
        return;
      }
    }
    if (w.task === 'spread' && (v.load.crop !== 'manure' || v.load.kg <= 0)) {
      logMsg('Rozrzutnik jest pusty — załaduj obornik przy stodole lub na płycie PGR.', 'warn');
      return;
    }
    if ((w.task === 'harvest' || w.task === 'collect') && v.load.kg >= capOf(vid) - 1) {
      logMsg(`${VEH[vehicleKindOf(vid)].capName} pełna — rozładuj ładunek w stodole.`, 'warn');
      return;
    }
    const harvBlock = harvestSeasonBlockReason(ft.fid, w);
    if (harvBlock) {
      logMsg(harvBlock, 'warn');
      return;
    }
    const tiles = buildWorkTileList(ft.fid, w);
    if (!tiles.length) {
      logMsg(`${ft.def.name}: ${w.short} nie ma tu już nic do roboty.`, 'warn');
      return;
    }
    v.toolDown = true;
    wk.active = true;
    wk.vehicleId = vid;
    wk.fid = ft.fid;
    wk.tiles = tiles;
    wk.tileIdx = 0;
    wk.mode = 'field';
    wk.shuttleSourceFilter = undefined;
    wk.taskLabel = `${w.verb} (${ft.def.name})`;
    RT.target = null;
    RT.moving = false;
    RT.lastWorkKey = -1;
    RT.sessionKg = 0;
    RT.sessionTiles = 0;
    S.active = others[0];
    soundEngine.play('switch');
    logMsg(
      `[PRACOWNIK] ${wk.name} przejął ${vehicleDisplayName(vid)} i rozpoczął: ${w.verb.toLowerCase()} na ${ft.def.name} (${tiles.length} ${zag(tiles.length)}). Przesiadka do: ${vehicleDisplayName(S.active)}.`,
      'good',
    );
    RT.ctxSig = '';
  },
  setStarShuttleConfig(route: ShuttleRoute, source: ShuttleSourceFilter, workerSlot: 1 | 2) {
    GAME_STATE.starShuttle = { route, source, workerSlot };
  },
  remoteSwitchVehicle(vid: VehicleId) {
    const S = GAME_STATE;
    const v = S.vehicles[vid];
    if (!v || !v.owned) return;
    if (isVehicleDrivenByWorker(vid)) {
      logMsg(`${vehicleDisplayName(vid)} jest teraz prowadzony przez pracownika — najpierw go odwołaj.`, 'warn');
      return;
    }
    RT.camFocus = null;
    if (S.active === vid) {
      RT.target = null;
      return;
    }
    raiseTool();
    S.active = vid;
    RT.target = null;
    soundEngine.play('switch');
    logMsg(`[DYSPOZYTORNIA] Wsiadłeś do: ${vehicleDisplayName(vid)}.`, 'info');
    RT.ctxSig = '';
  },
  remoteAssignShuttle(
    slot: 1 | 2,
    vid: VehicleId,
    route: ShuttleRoute,
    source: ShuttleSourceFilter = 'auto',
  ): { ok: boolean; msg: string } {
    const S = GAME_STATE;
    if (!S.pgrOdblokowany || !S.przetworniaOdblokowana) {
      const msg = 'Wahadło Star 200 wymaga odblokowanej Strefy Przemysłowej (Etap IV).';
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    const v = S.vehicles[vid];
    if (!v || !v.owned || !isTruck(vid)) {
      const msg = 'Wybierz posiadaną ciężarówkę Star 200.';
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    if (slot === 2 && !S.bazaHodowlanaOdblokowana) {
      const msg = 'Drugi pracownik (Pan Mietek) wymaga Bazy Hodowlanej PGR (Etap III).';
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    const wk = slot === 2 ? S.worker2 : S.worker;
    if (!wk.hired) {
      const msg = `Najpierw zatrudnij pracownika (${wk.name}).`;
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    if (wk.active) {
      const msg = `${wk.name} już wykonuje inne zadanie.`;
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    if (isVehicleDrivenByWorker(vid)) {
      const msg = `${vehicleDisplayName(vid)} jest już zajęty przez pracownika.`;
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    const others = getControllableVehicleIds().filter((id) => id !== vid);
    if (!others.length) {
      const msg = 'Potrzebujesz co najmniej jednego wolnego pojazdu dla gospodarza.';
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    if (v.broken) {
      const msg = `${vehicleDisplayName(vid)} jest zepsuty — najpierw go napraw.`;
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    if (v.fuel <= 0) {
      const msg = `Brak paliwa w ${vehicleDisplayName(vid)} — zatankuj przed zleceniem kursu.`;
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    if (v.load.kg > 0) {
      if (v.load.forContract || !v.load.crop || !shuttleDestForCargo(v.load.crop)) {
        const msg = 'Na Starze 200 jest inny ładunek — rozładuj go ręcznie przed zleceniem kursu.';
        logMsg(msg, 'warn');
        return { ok: false, msg };
      }
    } else if (!pickShuttleSource(route, source)) {
      const msg = 'Brak towaru do przewiezienia dla wybranej trasy lub magazyn docelowy jest pełny.';
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    const routeNames: Record<ShuttleRoute, string> = {
      auto: 'Logistyka Przemysłowa (Auto)',
      wheat_mill: 'Pszenica → Młyn',
      potato_distillery: 'Ziemniaki → Gorzelnia',
      rapeseed_oilmill: 'Rzepak → Olejarnia',
      milk_dairy: source === 'cowshed_pgr' ? 'Mleko (Obora PGR) → Mleczarnia' : source === 'cowshed' ? 'Mleko (Obora) → Mleczarnia' : 'Mleko → Mleczarnia',
      export_products: 'Wyroby → Eksport',
    };
    S.starShuttle = { route, source, workerSlot: slot };
    wk.active = true;
    wk.vehicleId = vid;
    wk.fid = null;
    wk.tiles = [];
    wk.tileIdx = 0;
    wk.mode = 'shuttle';
    wk.shuttleRoute = route;
    wk.shuttleSourceFilter = source;
    wk.shuttleWait = 0;
    wk.taskLabel = routeNames[route];
    if (S.active === vid) {
      S.active = others[0];
      RT.target = null;
      RT.moving = false;
    }
    soundEngine.play('switch');
    const msg = `[DYSPOZYTORNIA] ${wk.name} uruchomił wahadło ${vehicleDisplayName(vid)}: ${routeNames[route]}.`;
    logMsg(msg, 'good');
    RT.ctxSig = '';
    return { ok: true, msg };
  },
  remoteAssignWorker(
    slot: 1 | 2,
    vid: VehicleId,
    fid: number,
    equipId?: EquipmentId | null,
    seedCrop?: CropId,
  ): { ok: boolean; msg: string } {
    const S = GAME_STATE;
    if (!S.pgrOdblokowany) {
      const msg = 'Zatrudnianie pracowników AI wymaga odblokowania Terenów po PGR (Etap II).';
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    if (S.poraRoku === 'zima') {
      const msg = 'Zima: ziemia zamarznięta — prace polowe wstrzymane do wiosny.';
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    if (slot === 2 && !S.bazaHodowlanaOdblokowana) {
      const msg = 'Pan Mietek odblokowuje się po wykupieniu Bazy Hodowlanej PGR (Etap III).';
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    const wk = slot === 2 ? S.worker2 : S.worker;
    if (!wk.hired) {
      const msg = `Najpierw zatrudnij pracownika (${wk.name}).`;
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    if (wk.active) {
      const msg = `${wk.name} jest zajęty (${wk.taskLabel}).`;
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    const v = S.vehicles[vid];
    if (!v || !v.owned || isTruck(vid)) {
      const msg = 'Wybierz własny ciągnik lub kombajn.';
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    if (isVehicleDrivenByWorker(vid)) {
      const msg = `${vehicleDisplayName(vid)} jest już prowadzony przez pracownika.`;
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    const others = getControllableVehicleIds().filter((id) => id !== vid);
    if (!others.length) {
      const msg = 'Potrzebujesz co najmniej dwóch maszyn, aby oddać jedną pracownikowi.';
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    const f = LAYOUT.fields[fid];
    const fs = S.fields[fid];
    if (!f || !fs || !fs.owned) {
      const msg = 'Wybierz pole lub łąkę należącą do gospodarstwa.';
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    if (fieldBusy(fid)) {
      const msg = `Na polu ${f.name} pracuje już ekipa SKR.`;
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    if (v.broken) {
      const msg = `${vehicleDisplayName(vid)} jest zepsuty — najpierw go napraw.`;
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    if (v.fuel <= 0) {
      const msg = `${vehicleDisplayName(vid)}: brak paliwa w baku.`;
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    if (isTractor(vid) && equipId !== undefined) {
      if (equipId === null) {
        if (v.load.kg > 0) {
          const msg = `${vehicleDisplayName(vid)} ma ładunek — rozładuj go przed zmianą narzędzia.`;
          logMsg(msg, 'warn');
          return { ok: false, msg };
        }
        v.toolDown = false;
        v.implement = null;
      } else if (v.implement !== equipId) {
        if (v.load.kg > 0) {
          const msg = `${vehicleDisplayName(vid)} ma ładunek — rozładuj go przed zmianą narzędzia.`;
          logMsg(msg, 'warn');
          return { ok: false, msg };
        }
        if (equipmentOwnedCount(equipId) <= 0) {
          const msg = `Nie posiadasz narzędzia: ${EQUIP[equipId]?.name || equipId}.`;
          logMsg(msg, 'warn');
          return { ok: false, msg };
        }
        if (equipmentFreeCount(equipId) <= 0) {
          const donor = getOwnedVehicleIds().find(
            (oid) => oid !== vid && isTractor(oid) && !isVehicleDrivenByWorker(oid) && S.vehicles[oid].implement === equipId,
          );
          if (!donor) {
            const msg = `${EQUIP[equipId].name} jest aktualnie zajęta.`;
            logMsg(msg, 'warn');
            return { ok: false, msg };
          }
          const ov = S.vehicles[donor];
          if (ov.load.kg > 0) {
            const msg = `${vehicleDisplayName(donor)} ma ładunek na narzędziu (${EQUIP[equipId].name}).`;
            logMsg(msg, 'warn');
            return { ok: false, msg };
          }
          ov.toolDown = false;
          ov.implement = null;
        }
        v.toolDown = false;
        v.implement = equipId;
      }
    }
    if (seedCrop && seedCrop !== 'potato' && isTractor(vid)) {
      v.seedCrop = seedCrop;
    }
    const w = workDefFor(vid);
    if (!w) {
      const msg = 'Wybierz narzędzie robocze dla ciągnika.';
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    const sowCrop = w.task === 'sow' ? (w.crops ? activeSeederCrop(vid) : w.crop) : null;
    if (w.task === 'sow' && sowCrop) {
      if (!CROPS[sowCrop].sowSeasons.includes(S.poraRoku)) {
        const msg = `${CROPS[sowCrop].name}: poza oknem siewnym w tej porze roku.`;
        logMsg(msg, 'warn');
        return { ok: false, msg };
      }
      if (S.seeds[sowCrop] <= 0) {
        const msg = `Brak materiału (${CROPS[sowCrop].seedName}).`;
        logMsg(msg, 'warn');
        return { ok: false, msg };
      }
    }
    if (w.task === 'spread' && (v.load.crop !== 'manure' || v.load.kg <= 0)) {
      const msg = 'Rozrzutnik jest pusty — załaduj obornik przed wysłaniem pracownika.';
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    if ((w.task === 'harvest' || w.task === 'collect') && v.load.kg >= capOf(vid) - 1) {
      const msg = `${VEH[vehicleKindOf(vid)].capName} pełna — najpierw rozładuj.`;
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    const harvBlock = harvestSeasonBlockReason(fid, w);
    if (harvBlock) {
      logMsg(harvBlock, 'warn');
      return { ok: false, msg: harvBlock };
    }
    const tiles = buildWorkTileList(fid, w);
    if (!tiles.length) {
      const msg = `${f.name}: ${w.short} nie ma tu nic do wykonania w obecnym stanie pola.`;
      logMsg(msg, 'warn');
      return { ok: false, msg };
    }
    v.toolDown = true;
    wk.active = true;
    wk.vehicleId = vid;
    wk.fid = fid;
    wk.tiles = tiles;
    wk.tileIdx = 0;
    wk.mode = 'field';
    wk.shuttleSourceFilter = undefined;
    wk.taskLabel = `${w.verb} (${f.name})`;
    if (S.active === vid) {
      S.active = others[0];
      RT.target = null;
      RT.moving = false;
    }
    soundEngine.play('switch');
    const msg = `[DYSPOZYTORNIA] ${wk.name} ruszył (${vehicleDisplayName(vid)}): ${w.verb.toLowerCase()} na ${f.name} (${tiles.length} ${zag(tiles.length)}).`;
    logMsg(msg, 'good');
    RT.ctxSig = '';
    return { ok: true, msg };
  },
};

/* ---------- DEV TOOLS (tymczasowe do testów — do usunięcia) ---------- */
export type DevResourceKey =
  | 'seeds_wheat'
  | 'seeds_potato'
  | 'seeds_rapeseed'
  | 'seeds_beet'
  | 'seeds_corn'
  | 'barn_wheat'
  | 'barn_potato'
  | 'barn_rapeseed'
  | 'barn_beet'
  | 'barn_corn'
  | 'straw'
  | 'hay'
  | 'manure'
  | 'eggs'
  | 'milk';

export function devAddCash(delta: number): void {
  if (!Number.isFinite(delta)) return;
  const S = GAME_STATE;
  S.cash = round2(S.cash + delta);
  RT.ctxSig = '';
  RT.hudT = 0;
  soundEngine.play(delta >= 0 ? 'cash' : 'warn');
  logMsg(`[DEV] Zmiana kasy o ${delta >= 0 ? '+' : ''}${fmtMoney(delta)} → ${fmtMoney(S.cash)}.`, delta >= 0 ? 'good' : 'warn');
  checkGoals();
}

export function devSetCash(amount: number): void {
  if (!Number.isFinite(amount)) return;
  const S = GAME_STATE;
  S.cash = round2(amount);
  RT.ctxSig = '';
  RT.hudT = 0;
  soundEngine.play('cash');
  logMsg(`[DEV] Ustawiono kasę na ${fmtMoney(S.cash)}.`, 'good');
  checkGoals();
}

export function getDevResource(key: DevResourceKey): number {
  const S = GAME_STATE;
  switch (key) {
    case 'seeds_wheat':
      return Math.round(S.seeds.wheat);
    case 'seeds_potato':
      return Math.round(S.seeds.potato);
    case 'seeds_rapeseed':
      return Math.round(S.seeds.rapeseed);
    case 'seeds_beet':
      return Math.round(S.seeds.beet);
    case 'seeds_corn':
      return Math.round(S.seeds.corn);
    case 'barn_wheat':
      return Math.round(S.barn.wheat);
    case 'barn_potato':
      return Math.round(S.barn.potato);
    case 'barn_rapeseed':
      return Math.round(S.barn.rapeseed);
    case 'barn_beet':
      return Math.round(S.barn.beet);
    case 'barn_corn':
      return Math.round(S.barn.corn);
    case 'straw':
      return Math.round(S.straw);
    case 'hay':
      return Math.round(S.hay);
    case 'manure':
      return Math.round(S.manure);
    case 'eggs':
      return Math.round(S.products.eggs);
    case 'milk':
      return Math.round(S.products.milk);
  }
}

export function devSetResource(key: DevResourceKey, rawValue: number, silent = false): void {
  if (!Number.isFinite(rawValue)) return;
  const S = GAME_STATE;
  const val = Math.max(0, Math.round(rawValue));
  let label = '';
  let unit = '';
  let finalVal = val;

  const setBarnCrop = (cid: CropId, cropLabel: string) => {
    const other = barnTotalKg(S) - S.barn[cid];
    finalVal = Math.min(val, Math.max(0, CONFIG.BARN_CAP_KG - other));
    S.barn[cid] = finalVal;
    label = `${cropLabel} (stodoła)`;
    unit = 'kg';
  };

  switch (key) {
    case 'seeds_wheat':
      S.seeds.wheat = val;
      label = 'Ziarno pszenicy';
      unit = 'por.';
      break;
    case 'seeds_potato':
      S.seeds.potato = val;
      label = 'Sadzeniaki';
      unit = 'por.';
      break;
    case 'seeds_rapeseed':
      S.seeds.rapeseed = val;
      label = 'Nasiona rzepaku';
      unit = 'por.';
      break;
    case 'seeds_beet':
      S.seeds.beet = val;
      label = 'Nasiona buraków';
      unit = 'por.';
      break;
    case 'seeds_corn':
      S.seeds.corn = val;
      label = 'Ziarno kukurydzy';
      unit = 'por.';
      break;
    case 'barn_wheat':
      setBarnCrop('wheat', 'Pszenica');
      break;
    case 'barn_potato':
      setBarnCrop('potato', 'Ziemniaki');
      break;
    case 'barn_rapeseed':
      setBarnCrop('rapeseed', 'Rzepak');
      break;
    case 'barn_beet':
      setBarnCrop('beet', 'Buraki cukrowe');
      break;
    case 'barn_corn':
      setBarnCrop('corn', 'Kukurydza');
      break;
    case 'straw':
      finalVal = Math.min(val, CONFIG.STRAW_CAP_KG);
      S.straw = finalVal;
      label = 'Słoma';
      unit = 'kg';
      break;
    case 'hay':
      finalVal = Math.min(val, CONFIG.HAY_CAP_KG);
      S.hay = finalVal;
      label = 'Siano';
      unit = 'kg';
      break;
    case 'manure':
      finalVal = Math.min(val, CONFIG.MANURE_CAP_KG);
      S.manure = finalVal;
      label = 'Obornik';
      unit = 'kg';
      break;
    case 'eggs':
      S.products.eggs = val;
      label = 'Jaja';
      unit = 'szt.';
      break;
    case 'milk':
      S.products.milk = val;
      label = 'Mleko';
      unit = 'L';
      break;
  }

  RT.ctxSig = '';
  RT.hudT = 0;
  if (!silent) {
    soundEngine.play('buy');
    logMsg(`[DEV] ${label}: ${finalVal} ${unit}.`, 'good');
  }
}

export function devAdjustResource(key: DevResourceKey, delta: number): void {
  devSetResource(key, getDevResource(key) + delta);
}

export function devSetSeason(season: SeasonId): void {
  const S = GAME_STATE;
  S.poraRoku = season;
  S.dzienPory = 1;
  S.day = absDayFromCalendar(S.rok, season, 1);
  S.weather = rollSeasonWeather(season);
  refreshSeasonalOffers(true);
  RT.ctxSig = '';
  RT.hudT = 0;
  soundEngine.play('buy');
  logMsg(`[DEV] Zmieniono porę roku na: ${CONFIG.SEASONS[season].upper} (Dzień ${S.day}).`, 'good');
}

export function devSetWeather(weather: WeatherId): void {
  const S = GAME_STATE;
  S.weather = weather;
  RT.ctxSig = '';
  RT.hudT = 0;
  soundEngine.play('buy');
  const lbl = weather === 'rain' ? 'Deszcz' : weather === 'snow' ? 'Śnieg' : 'Słonecznie';
  logMsg(`[DEV] Ustawiono pogodę: ${lbl}.`, 'good');
}

/* ---------- panel kontekstowy ---------- */
export function buildContext(): ContextInfo {
  const S = GAME_STATE;
  const vid = S.active;
  const v = AV();
  const C = VEH[vehicleKindOf(vid)];
  const vName = vehicleDisplayName(vid);
  const rawZone = RT.zone;
  const zone =
    rawZone === 'shed_pgr' || rawZone === 'shed_baza'
      ? 'shed'
      : rawZone === 'garage_baza' || rawZone === 'garage_ind'
        ? 'garage'
        : rawZone === 'barn_pgr'
          ? 'barn'
          : rawZone === 'fuel_pgr' || rawZone === 'fuel_ind'
            ? 'fuel'
            : rawZone === 'shop_pgr'
              ? 'shop'
              : rawZone === 'etap4_gate_e'
                ? 'etap4_gate'
                : rawZone;
  const o: ContextInfo = { title: '', desc: '', opts: [] };
  const addSwitch = () => {
    if (canSwitchVehicle()) {
      o.opts.push({ label: `Przesiądź się: ${vehicleDisplayName(otherVehicleId())} [T]`, fn: ACTIONS.switchVehicle });
    }
  };
  if (v.broken) {
    o.title = 'Awaria';
    o.desc = `${vName}: stan techniczny 0%. Bez mechanika ani rusz.`;
    o.opts.push({
      label: `Wezwij mechanika z SKR (${fmtMoney(emergencyCost(vid))})`,
      fn: ACTIONS.emergencyRepair,
      cls: 'danger',
    });
    addSwitch();
    return o;
  }
  if (v.fuel <= 0 && zone !== 'fuel') {
    o.title = 'Brak paliwa';
    o.desc = S.pgrOdblokowany
      ? 'Bak pusty. Stacja CPN jest na północy lub na terenie Bazy PGR.'
      : 'Bak pusty. Stacja CPN leży na północ od gospodarstwa (sprawdź minimapę).';
    o.opts.push({
      label: `Kanister od sąsiada ${CONFIG.EMERGENCY.fuelL} L (${fmtMoney(CONFIG.EMERGENCY.fuelFee)})`,
      fn: ACTIONS.emergencyFuel,
      cls: 'danger',
    });
    addSwitch();
    return o;
  }
  if (zone !== 'shop' && RT.shopTab !== 'skup') RT.shopTab = 'skup';
  switch (zone) {
    case 'barn': {
      o.title = rawZone === 'barn_pgr' ? 'Magazyn i Silos PGR' : 'Stodoła i pryzma obornika';
      const barnWheat = Math.round(S.barn.wheat);
      const barnPotato = Math.round(S.barn.potato);
      const barnRapeseed = Math.round(S.barn.rapeseed);
      const barnBeet = Math.round(S.barn.beet);
      const barnCorn = Math.round(S.barn.corn);
      const barnStraw = Math.round(S.straw);
      const barnHay = Math.round(S.hay);
      const barnManure = Math.round(S.manure);
      const barnTotal = barnTotalKg(S);
      let barnGross = 0;
      for (const k in CROPS) {
        const cid = k as CropId;
        barnGross += S.barn[cid] * effectiveCropPrice(cid);
      }
      barnGross = round2(barnGross);
      const transportFee = round2(barnGross * CONFIG.TRANSPORT_FEE_RATE);
      const barnNet = round2(barnGross - transportFee);
      const feePct = Math.round(CONFIG.TRANSPORT_FEE_RATE * 100);
      o.desc =
        `Magazyn plonów: ${fmtKg(barnTotal)}/${fmtKg(CONFIG.BARN_CAP_KG)}. ` +
        `Słoma: ${fmtKg(barnStraw)} · Siano: ${fmtKg(barnHay)} · Obornik: ${fmtKg(barnManure)}. ` +
        `Plony wywieź na skup (100%) lub sprzedaj stąd (-${feePct}% transport).`;
      const noCap = capOf(vid) === 0;
      const capLabel = v.implement === 'spreader' ? 'rozrzutnik' : C.capName.toLowerCase();
      o.opts.push({
        label:
          v.load.kg > 0
            ? `Rozładuj: ${capLabel} (${fmtKg(v.load.kg)})`
            : noCap
              ? 'Rozładuj (przyczepa stoi w wiacie)'
              : `Rozładuj (${capLabel} pusty)`,
        fn: ACTIONS.unload,
        disabled: v.load.kg <= 0,
      });
      const trailerReady = hasCargoBed(vid);
      const spreaderReady = isTractor(vid) && v.implement === 'spreader';
      const room = trailerReady || spreaderReady ? Math.max(0, capOf(vid) - v.load.kg) : 0;
      if (S.contract && S.contract.kind === 'transport' && S.contract.pickupLeft > 0) {
        const cargoName =
          S.contract.crop === 'straw'
            ? 'słomy'
            : S.contract.crop === 'hay'
              ? 'siana'
              : S.contract.crop === 'potato'
                ? 'ziemniaków'
                : 'pszenicy';
        const sameCargo = !v.load.kg || (v.load.forContract && v.load.crop === S.contract.crop);
        o.opts.push({
          label: trailerReady
            ? `Załaduj towar zlecenia: ${fmtKg(Math.min(room, S.contract.pickupLeft))} ${cargoName} (czeka ${fmtKg(S.contract.pickupLeft)})`
            : `Załaduj towar zlecenia (${cargoName} — podczep przyczepę)`,
          fn: ACTIONS.loadNeighborCargo,
          disabled: !trailerReady || room <= 0 || !sameCargo,
        });
      }
      o.opts.push({
        label: trailerReady
          ? `Załaduj pszenicę (${fmtKg(Math.min(room, barnWheat))})`
          : 'Załaduj pszenicę (przyczepa lub Star 200)',
        fn: () => ACTIONS.loadFromBarn('wheat'),
        disabled: !trailerReady || room <= 0 || barnWheat <= 0 || (v.load.kg > 0 && (v.load.crop !== 'wheat' || !!v.load.forContract)),
      });
      o.opts.push({
        label: trailerReady
          ? `Załaduj ziemniaki (${fmtKg(Math.min(room, barnPotato))})`
          : 'Załaduj ziemniaki (przyczepa lub Star 200)',
        fn: () => ACTIONS.loadFromBarn('potato'),
        disabled: !trailerReady || room <= 0 || barnPotato <= 0 || (v.load.kg > 0 && (v.load.crop !== 'potato' || !!v.load.forContract)),
      });
      if (barnRapeseed > 0 || v.load.crop === 'rapeseed') {
        o.opts.push({
          label: trailerReady
            ? `Załaduj rzepak (${fmtKg(Math.min(room, barnRapeseed))})`
            : 'Załaduj rzepak (przyczepa lub Star 200)',
          fn: () => ACTIONS.loadFromBarn('rapeseed'),
          disabled: !trailerReady || room <= 0 || barnRapeseed <= 0 || (v.load.kg > 0 && (v.load.crop !== 'rapeseed' || !!v.load.forContract)),
        });
      }
      if (barnBeet > 0 || v.load.crop === 'beet') {
        o.opts.push({
          label: trailerReady
            ? `Załaduj buraki (${fmtKg(Math.min(room, barnBeet))})`
            : 'Załaduj buraki (przyczepa lub Star 200)',
          fn: () => ACTIONS.loadFromBarn('beet'),
          disabled: !trailerReady || room <= 0 || barnBeet <= 0 || (v.load.kg > 0 && (v.load.crop !== 'beet' || !!v.load.forContract)),
        });
      }
      if (barnCorn > 0 || v.load.crop === 'corn') {
        o.opts.push({
          label: trailerReady
            ? `Załaduj kukurydzę (${fmtKg(Math.min(room, barnCorn))})`
            : 'Załaduj kukurydzę (przyczepa lub Star 200)',
          fn: () => ACTIONS.loadFromBarn('corn'),
          disabled: !trailerReady || room <= 0 || barnCorn <= 0 || (v.load.kg > 0 && (v.load.crop !== 'corn' || !!v.load.forContract)),
        });
      }
      if (barnHay > 0 || v.load.crop === 'hay') {
        o.opts.push({
          label: trailerReady
            ? `Załaduj siano (${fmtKg(Math.min(room, barnHay))})`
            : 'Załaduj siano (przyczepa lub Star 200)',
          fn: () => ACTIONS.loadFromBarn('hay'),
          disabled: !trailerReady || room <= 0 || barnHay <= 0 || (v.load.kg > 0 && (v.load.crop !== 'hay' || !!v.load.forContract)),
        });
      }
      if (S.products.milk > 0 || v.load.crop === 'milk') {
        o.opts.push({
          label: trailerReady
            ? `Załaduj mleko ze zbiornika (${Math.min(room, Math.floor(S.products.milk))} L)`
            : 'Załaduj mleko (przyczepa lub Star 200)',
          fn: () => ACTIONS.loadMilkToVehicle('barn'),
          disabled: !trailerReady || room <= 0 || S.products.milk <= 0 || (v.load.kg > 0 && (v.load.crop !== 'milk' || !!v.load.forContract)),
        });
      }
      if (isTruck(vid) && S.przetworniaOdblokowana) {
        o.opts.push({
          label: 'Zleć kierowcy: kursy Stara 200 (Przetwórnia) [H]',
          fn: () => ACTIONS.assignShuttleWorker('auto'),
        });
      }
      if (equipmentOwnedCount('spreader') > 0 || spreaderReady) {
        o.opts.push({
          label: spreaderReady
            ? `Załaduj obornik na rozrzutnik (${fmtKg(Math.min(room, barnManure))})`
            : 'Załaduj obornik (podczep rozrzutnik w wiacie)',
          fn: () => ACTIONS.loadFromBarn('manure'),
          disabled: !spreaderReady || room <= 0 || barnManure <= 0,
        });
      }
      o.opts.push({
        label:
          barnGross > 0
            ? `Sprzedaj plony ze stodoły: ${fmtMoney(barnNet)} (transport -${fmtMoney(transportFee)})`
            : 'Sprzedaj plony ze stodoły (brak)',
        fn: ACTIONS.sellBarnWithTransport,
        disabled: barnGross <= 0,
      });
      addSwitch();
      return o;
    }
    case 'garage': {
      const per = CONFIG.REPAIR_PER_PCT * C.repairMul;
      o.title =
        rawZone === 'garage_ind'
          ? 'Baza Transportowa — Warsztat'
          : rawZone === 'garage_baza'
            ? 'Warsztat Bazy Hodowlanej PGR'
            : 'Warsztat';
      o.desc = `${vName}: stan ${Math.floor(v.cond)}%. Naprawa ${fmtPrice(per)} PLN za 1%.`;
      o.opts.push({
        label: `Napraw do 100% (${fmtMoney(repairCost(vid))})`,
        fn: () => ACTIONS.repair(100),
        disabled: v.cond >= 99.99,
      });
      o.opts.push({
        label: `Szybki przegląd +25% (${fmtMoney(Math.min(25, 100 - v.cond) * per)})`,
        fn: () => ACTIONS.repair(25),
        disabled: v.cond >= 99.99,
      });
      addSwitch();
      return o;
    }
    case 'fuel': {
      const need = C.tankL - v.fuel;
      const fp = effectiveFuelPrice();
      o.title =
        rawZone === 'fuel_ind'
          ? 'CPN Strefa Przemysłowa'
          : rawZone === 'fuel_pgr'
            ? 'Lokalny CPN PGR'
            : 'Dystrybutor CPN';
      o.desc =
        `Ropa ${fmtPrice(fp)} PLN/L` +
        (fp < CONFIG.FUEL_PRICE ? ' (promocja z radia -20%!)' : '') +
        `. Do pełna brakuje ${Math.round(need)} L.`;
      o.opts.push({
        label: `Do pełna (${fmtMoney(need * fp)})`,
        fn: () => ACTIONS.refuel(),
        disabled: need < 0.5,
      });
      o.opts.push({
        label: `Dolej 20 L (${fmtMoney(Math.min(20, need) * fp)})`,
        fn: () => ACTIONS.refuel(20),
        disabled: need < 0.5,
      });
      addSwitch();
      return o;
    }
    case 'shed': {
      o.title =
        rawZone === 'shed_baza'
          ? 'Wiata Bazy Hodowlanej PGR'
          : rawZone === 'shed_pgr'
            ? 'Wiata PGR na maszyny'
            : 'Wiata na maszyny';
      if (isTractor(vid)) {
        o.desc = `${vName} — podczepione: ${v.implement ? EQUIP[v.implement].name.toLowerCase() : 'nic'}. Maszyny kupujesz w Agromie.`;
        for (const id in EQUIP) {
          const ownedCnt = equipmentOwnedCount(id);
          if (ownedCnt <= 0) continue;
          const freeCnt = equipmentFreeCount(id);
          const loaned = isEquipmentLoanedOut(id);
          const hasFreeNonWorker = getOwnedVehicleIds().some(
            (oid) => oid !== vid && isTractor(oid) && !isVehicleDrivenByWorker(oid) && S.vehicles[oid].implement === id,
          );
          let suffix = '';
          let disabled = false;
          if (v.implement === id) {
            suffix = ' ✓';
            disabled = true;
          } else if (freeCnt > 0) {
            suffix = ownedCnt > 1 ? ` (wolne: ${freeCnt}/${ownedCnt})` : '';
          } else if (hasFreeNonWorker) {
            suffix = ' (na drugim ciągniku)';
          } else if (loaned) {
            suffix = ' (pożyczone sąsiadowi)';
            disabled = true;
          } else {
            suffix = ' (u pracownika)';
            disabled = true;
          }
          o.opts.push({
            label: `Podczep: ${EQUIP[id].name}${suffix}`,
            fn: () => ACTIONS.attach(id),
            disabled,
          });
        }
      } else {
        o.desc = 'Kombajn nie potrzebuje narzędzi. Narzędzia podczepiasz ciągnikiem. Nowy sprzęt kupisz w Agromie.';
      }
      addSwitch();
      return o;
    }
    case 'pgr_gate': {
      if (!S.pgrOdblokowany) {
        o.title = 'Brama — Tereny po PGR (Etap II)';
        o.desc =
          `Sektor Wschodni: drugie gospodarstwo (Magazyn, Wiata, CPN, Elewator, Biuro PGR), Łąka Wschodnia oraz 3 duże pola (V, VI, VII). ` +
          `Wykup: ${fmtMoney(CONFIG.PGR_UNLOCK_COST)}.`;
        o.opts.push({
          label: `Wykup Tereny po PGR (${fmtMoney(CONFIG.PGR_UNLOCK_COST)})`,
          fn: ACTIONS.unlockPgr,
          disabled: S.cash < CONFIG.PGR_UNLOCK_COST,
        });
      } else {
        o.title = 'Przejazd — Sektor Wschodni PGR';
        o.desc = 'Szlaban otwarty! Droga prowadzi do Bazy PGR, pól V–VII oraz na południe do Bazy Hodowlanej PGR.';
      }
      addSwitch();
      return o;
    }
    case 'baza_gate': {
      if (!S.bazaHodowlanaOdblokowana) {
        o.title = 'Brama — Baza Hodowlana PGR (Etap III)';
        o.desc =
          `Sektor Południowo-Wschodni: Wielka Chlewnia PGR (50 świń + rampa hurtowa), Wielka Obora Mleczna (30 krów + chłodnia), ` +
          `Wielkie Łąki II i III, Wiata, Warsztat i Kwatera drugiego pracownika (Pan Mietek). Wykup: ${fmtMoney(CONFIG.BAZA_UNLOCK_COST)}.`;
        o.opts.push({
          label: `Wykup Bazę Hodowlaną PGR (${fmtMoney(CONFIG.BAZA_UNLOCK_COST)})`,
          fn: ACTIONS.unlockBazaHodowlana,
          disabled: !S.pgrOdblokowany || S.cash < CONFIG.BAZA_UNLOCK_COST,
        });
      } else {
        o.title = 'Przejazd — Baza Hodowlana PGR';
        o.desc = 'Szlaban otwarty! Droga prowadzi do Wielkiej Chlewni PGR, Obory Mlecznej i Wielkich Łąk.';
      }
      addSwitch();
      return o;
    }
    case 'etap4_gate': {
      if (!S.przetworniaOdblokowana) {
        o.title = 'Brama — Strefa Przemysłowa (Etap IV)';
        o.desc =
          `Sektor Południowo-Zachodni: Młyn i Piekarnia (+75%), Mleczarnia i Serowarnia (+80%), Gorzelnia (+70%), Eksport Hurtowy, ` +
          `CPN i Baza Transportowa. Wykup: ${fmtMoney(CONFIG.PRZETWORNIA_UNLOCK_COST)}.`;
        o.opts.push({
          label: `Wykup Strefę Przemysłową (${fmtMoney(CONFIG.PRZETWORNIA_UNLOCK_COST)})`,
          fn: ACTIONS.unlockPrzetwornia,
          disabled: !S.bazaHodowlanaOdblokowana || S.cash < CONFIG.PRZETWORNIA_UNLOCK_COST,
        });
      } else {
        o.title = 'Przejazd — Strefa Przemysłowa (Etap IV)';
        o.desc = 'Szlaban otwarty! Droga prowadzi do Młyna, Mleczarni, Gorzelni oraz Eksportu Hurtowego.';
      }
      addSwitch();
      return o;
    }
    case 'pgr_office':
    case 'baza_office': {
      o.title = rawZone === 'baza_office' ? 'Kwatera PGR i biuro hodowli' : 'Biuro PGR i kwatera pracowników';
      const wk1 = S.worker;
      const wk2 = S.worker2;
      const s1 = wk1.hired
        ? `${wk1.name}: ${wk1.active ? wk1.taskLabel : 'gotowy'}`
        : `${wk1.name}: niezatrudniony`;
      const s2 = !S.bazaHodowlanaOdblokowana
        ? `${wk2.name}: wymaga Etapu III`
        : wk2.hired
          ? `${wk2.name}: ${wk2.active ? wk2.taskLabel : 'gotowy'}`
          : `${wk2.name}: niezatrudniony`;
      o.desc = `${s1} · ${s2}. Wjedź maszyną na pole (lub Starem 200 do zakładu) i wciśnij H.`;
      if (S.pgrOdblokowany && !S.bazaHodowlanaOdblokowana && S.cash >= CONFIG.BAZA_UNLOCK_COST) {
        o.opts.push({
          label: `Etap III: Wykup Bazę Hodowlaną PGR (${fmtMoney(CONFIG.BAZA_UNLOCK_COST)})`,
          fn: ACTIONS.unlockBazaHodowlana,
        });
      }
      if (S.bazaHodowlanaOdblokowana && !S.przetworniaOdblokowana && S.cash >= CONFIG.PRZETWORNIA_UNLOCK_COST) {
        o.opts.push({
          label: `Etap IV: Wykup Strefę Przemysłową (${fmtMoney(CONFIG.PRZETWORNIA_UNLOCK_COST)})`,
          fn: ACTIONS.unlockPrzetwornia,
        });
      }
      if (!wk1.hired) {
        o.opts.push({
          label: `Zatrudnij: ${wk1.name} (${fmtMoney(wk1.dailyWage)}/dzień)`,
          fn: () => ACTIONS.hireWorker(1),
        });
      } else {
        if (wk1.active) {
          o.opts.push({
            label: `Odwołaj ${wk1.name} z pola (${wk1.taskLabel})`,
            fn: () => ACTIONS.stopWorker(1),
          });
        }
        o.opts.push({
          label: `Zwolnij pracownika (${wk1.name})`,
          fn: () => ACTIONS.dismissWorker(1),
        });
      }
      if (S.bazaHodowlanaOdblokowana) {
        if (!wk2.hired) {
          o.opts.push({
            label: `Zatrudnij: ${wk2.name} (${fmtMoney(wk2.dailyWage)}/dzień)`,
            fn: () => ACTIONS.hireWorker(2),
          });
        } else {
          if (wk2.active) {
            o.opts.push({
              label: `Odwołaj ${wk2.name} z pola (${wk2.taskLabel})`,
              fn: () => ACTIONS.stopWorker(2),
            });
          }
          o.opts.push({
            label: `Zwolnij pracownika (${wk2.name})`,
            fn: () => ACTIONS.dismissWorker(2),
          });
        }
      }
      o.opts.push({
        label: 'Prześpij noc do rana (06:00)',
        fn: sleepNight,
      });
      addSwitch();
      return o;
    }
    case 'pigsty': {
      const cfg = LIVESTOCK.pigsty;
      const st = S.livestock.pigsty;
      o.title = cfg.name;
      if (!st.unlocked) {
        o.desc = `Stara chlewnia wymaga remontu koryta i przegród (${fmtMoney(cfg.unlockCost)}).`;
        o.opts.push({
          label: `Wyremontuj chlewnię (${fmtMoney(cfg.unlockCost)})`,
          fn: () => ACTIONS.unlockLivestock('pigsty'),
          disabled: S.cash < cfg.unlockCost,
        });
        addSwitch();
        return o;
      }
      const readyPigs = pigReadyCount(S);
      const avgW = pigAvgWeight(S);
      const feed1Now = Math.round(st.feed);
      const feed2Now = Math.round(st.feed2 ?? 0);
      const cornNow = Math.round(st.cornFeed ?? 0);
      const bedNow = Math.round(st.bedding ?? 0);
      const barnPotato = Math.floor(S.barn.potato);
      const barnWheat = Math.floor(S.barn.wheat);
      const barnCorn = Math.floor(S.barn.corn);
      const barnStraw = Math.floor(S.straw);
      o.desc =
        `Świnie: ${st.count}/${cfg.maxAnimals} szt. (gotowe ≥${CONFIG.PIG_TARGET_KG} kg: ${readyPigs} szt., śr. ${avgW} kg). ` +
        `Ziemniaki: ${feed1Now}/${cfg.feedCap} kg · Pszenica: ${feed2Now}/${cfg.feed2Cap} kg · ` +
        `Kukurydza (+25%): ${cornNow} kg · Słoma: ${bedNow}/${cfg.beddingCap} kg · Obornik: +${st.count * (cfg.manurePerDay || 0)} kg/d.`;
      const trailerReady = hasCargoBed(vid);
      const trailerRoomPigs = trailerReady ? Math.floor((capOf(vid) - v.load.kg) / CONFIG.PIG_TARGET_KG) : 0;
      o.opts.push({
        label: trailerReady
          ? readyPigs > 0
            ? `Załaduj tuczniki (${Math.min(readyPigs, trailerRoomPigs)}/${readyPigs} szt., ~${fmtMoney(Math.min(readyPigs, trailerRoomPigs) * CONFIG.PIG_TARGET_KG * CONFIG.PIG_PRICE_PER_KG)})`
            : `Załaduj tuczniki (brak ≥${CONFIG.PIG_TARGET_KG} kg)`
          : 'Załaduj tuczniki (przyczepa D-47 lub Star 200)',
        fn: () => ACTIONS.loadPigs('pigsty'),
        disabled:
          !trailerReady ||
          readyPigs <= 0 ||
          trailerRoomPigs <= 0 ||
          (v.load.kg > 0 && (v.load.crop !== 'pigs' || !!v.load.forContract)),
      });
      o.opts.push({
        label: `Zadaj ${cfg.feedStep} kg ziemniaków (stodoła: ${fmtKg(barnPotato)})`,
        fn: () => ACTIONS.feedLivestock('pigsty', 1, cfg.feedStep),
        disabled: barnPotato <= 0 || st.feed >= cfg.feedCap - 0.5,
      });
      o.opts.push({
        label: `Zadaj ziemniaki do pełna`,
        fn: () => ACTIONS.feedLivestock('pigsty', 1),
        disabled: barnPotato <= 0 || st.feed >= cfg.feedCap - 0.5,
      });
      o.opts.push({
        label: `Wsyp ${cfg.feed2Step} kg pszenicy (stodoła: ${fmtKg(barnWheat)})`,
        fn: () => ACTIONS.feedLivestock('pigsty', 2, cfg.feed2Step),
        disabled: barnWheat <= 0 || feed2Now >= (cfg.feed2Cap || 250) - 0.5,
      });
      if (barnCorn > 0 || cornNow > 0) {
        o.opts.push({
          label: `Dodaj ${cfg.feed2Step} kg kukurydzy (+25% przyrostu, stodoła: ${fmtKg(barnCorn)})`,
          fn: () => ACTIONS.feedLivestock('pigsty', 'corn', cfg.feed2Step),
          disabled: barnCorn <= 0 || cornNow >= (cfg.feed2Cap || 250) - 0.5,
        });
      }
      o.opts.push({
        label: `Zaściel ${cfg.beddingStep} kg słomy (stodoła: ${fmtKg(barnStraw)})`,
        fn: () => ACTIONS.beddingLivestock('pigsty', cfg.beddingStep),
        disabled: barnStraw <= 0 || bedNow >= (cfg.beddingCap || 400) - 0.5,
      });
      o.opts.push({
        label: `Kup 1× prosiaka (${fmtMoney(cfg.animalPrice)})`,
        fn: () => ACTIONS.buyAnimals('pigsty', 1),
        disabled: st.count >= cfg.maxAnimals || S.cash < cfg.animalPrice,
      });
      const batch = Math.min(3, cfg.maxAnimals - st.count);
      if (batch > 1) {
        o.opts.push({
          label: `Kup ${batch}× świnie (${fmtMoney(cfg.animalPrice * batch)})`,
          fn: () => ACTIONS.buyAnimals('pigsty', batch),
          disabled: S.cash < cfg.animalPrice * batch,
        });
      }
      addSwitch();
      return o;
    }
    case 'pigsty_pgr': {
      const cfg = LIVESTOCK.pigsty_pgr;
      const st = S.livestock.pigsty_pgr;
      o.title = `${cfg.name} (Rampa + Płyta obornikowa)`;
      const readyPigs = pigReadyCount(S, 'pigsty_pgr');
      const avgW = pigAvgWeight(S, 'pigsty_pgr');
      const feed1Now = Math.round(st.feed);
      const feed2Now = Math.round(st.feed2 ?? 0);
      const cornNow = Math.round(st.cornFeed ?? 0);
      const bedNow = Math.round(st.bedding ?? 0);
      const barnPotato = Math.floor(S.barn.potato);
      const barnWheat = Math.floor(S.barn.wheat);
      const barnCorn = Math.floor(S.barn.corn);
      const barnStraw = Math.floor(S.straw);
      const manurePgr = Math.round(S.manurePgr);
      o.desc =
        `Świnie: ${st.count}/${cfg.maxAnimals} szt. (gotowe ≥${CONFIG.PIG_TARGET_KG} kg: ${readyPigs} szt., śr. ${avgW} kg). ` +
        `Ziemniaki: ${feed1Now}/${cfg.feedCap} kg · Pszenica: ${feed2Now}/${cfg.feed2Cap} kg · Kukurydza (+25%): ${cornNow} kg · Słoma: ${bedNow}/${cfg.beddingCap} kg · ` +
        `Obornik PGR: ${fmtKg(manurePgr)}/${fmtKg(CONFIG.MANURE_PGR_CAP_KG)}.`;
      const wholesaleVal = round2(readyPigs * CONFIG.PIG_TARGET_KG * CONFIG.PIG_PRICE_PER_KG);
      o.opts.push({
        label:
          readyPigs > 0
            ? `Sprzedaj hurtem z rampy: ${readyPigs} szt. (${fmtMoney(wholesaleVal)})`
            : `Sprzedaj hurtem z rampy (brak ≥${CONFIG.PIG_TARGET_KG} kg)`,
        fn: () => ACTIONS.sellPigsWholesale('pigsty_pgr'),
        disabled: readyPigs <= 0,
      });
      const trailerReady = hasCargoBed(vid);
      const spreaderReady = isTractor(vid) && v.implement === 'spreader';
      const trailerRoomPigs = trailerReady ? Math.floor((capOf(vid) - v.load.kg) / CONFIG.PIG_TARGET_KG) : 0;
      if (trailerReady && !v.load.forContract && (v.load.crop === 'potato' || v.load.crop === 'wheat' || v.load.crop === 'corn' || v.load.crop === 'straw') && v.load.kg > 0) {
        o.opts.push({
          label: `Rozładuj bezpośrednio do Chlewni PGR (${fmtKg(v.load.kg)})`,
          fn: () => ACTIONS.unloadToLivestock('pigsty_pgr'),
        });
      }
      if (spreaderReady) {
        const room = Math.max(0, capOf(vid) - v.load.kg);
        o.opts.push({
          label: `Załaduj obornik z płyty PGR (${fmtKg(Math.min(room, manurePgr))})`,
          fn: ACTIONS.loadManurePgr,
          disabled: room <= 0 || manurePgr <= 0,
        });
      }
      o.opts.push({
        label: trailerReady
          ? `Załaduj tuczniki na D-47 (${Math.min(readyPigs, trailerRoomPigs)}/${readyPigs} szt.)`
          : 'Załaduj tuczniki na D-47 (podczep przyczepę)',
        fn: () => ACTIONS.loadPigs('pigsty_pgr'),
        disabled:
          !trailerReady ||
          readyPigs <= 0 ||
          trailerRoomPigs <= 0 ||
          (v.load.kg > 0 && (v.load.crop !== 'pigs' || !!v.load.forContract)),
      });
      o.opts.push({
        label: `Zadaj ${cfg.feedStep} kg ziemniaków (stodoła: ${fmtKg(barnPotato)})`,
        fn: () => ACTIONS.feedLivestock('pigsty_pgr', 1, cfg.feedStep),
        disabled: barnPotato <= 0 || st.feed >= cfg.feedCap - 0.5,
      });
      o.opts.push({
        label: `Zadaj ziemniaki do pełna`,
        fn: () => ACTIONS.feedLivestock('pigsty_pgr', 1),
        disabled: barnPotato <= 0 || st.feed >= cfg.feedCap - 0.5,
      });
      o.opts.push({
        label: `Wsyp ${cfg.feed2Step} kg pszenicy (stodoła: ${fmtKg(barnWheat)})`,
        fn: () => ACTIONS.feedLivestock('pigsty_pgr', 2, cfg.feed2Step),
        disabled: barnWheat <= 0 || feed2Now >= (cfg.feed2Cap || 1000) - 0.5,
      });
      if (barnCorn > 0 || cornNow > 0) {
        o.opts.push({
          label: `Dodaj ${cfg.feed2Step} kg kukurydzy (+25% przyrostu, stodoła: ${fmtKg(barnCorn)})`,
          fn: () => ACTIONS.feedLivestock('pigsty_pgr', 'corn', cfg.feed2Step),
          disabled: barnCorn <= 0 || cornNow >= (cfg.feed2Cap || 1000) - 0.5,
        });
      }
      o.opts.push({
        label: `Zaściel ${cfg.beddingStep} kg słomy (stodoła: ${fmtKg(barnStraw)})`,
        fn: () => ACTIONS.beddingLivestock('pigsty_pgr', cfg.beddingStep),
        disabled: barnStraw <= 0 || bedNow >= (cfg.beddingCap || 1500) - 0.5,
      });
      o.opts.push({
        label: `Kup 1× prosiaka (${fmtMoney(cfg.animalPrice)})`,
        fn: () => ACTIONS.buyAnimals('pigsty_pgr', 1),
        disabled: st.count >= cfg.maxAnimals || S.cash < cfg.animalPrice,
      });
      const batch = Math.min(5, cfg.maxAnimals - st.count);
      if (batch > 1) {
        o.opts.push({
          label: `Kup ${batch}× świnie (${fmtMoney(cfg.animalPrice * batch)})`,
          fn: () => ACTIONS.buyAnimals('pigsty_pgr', batch),
          disabled: S.cash < cfg.animalPrice * batch,
        });
      }
      addSwitch();
      return o;
    }
    case 'coop': {
      const cfg = LIVESTOCK.coop;
      const st = S.livestock.coop;
      const prod = ANIMAL_PRODUCTS.eggs;
      const ready = Math.floor(st.pending);
      const feedNow = Math.round(st.feed);
      const barnFeed = Math.floor(S.barn.wheat);
      const dailyFeed = st.count * cfg.feedPerDay;
      const dailyProd = st.count * cfg.productPerDay;
      o.title = cfg.name;
      o.desc =
        `Stan: ${st.count}/${cfg.maxAnimals} szt. ` +
        `Pasza (pszenica): ${feedNow}/${cfg.feedCap} kg (${dailyFeed} kg/d). ` +
        `Produkcja: ${dailyProd} ${prod.unit}/d. Do zebrania: ${ready} ${prod.unit}.`;
      o.opts.push({
        label: ready > 0 ? `Zbierz ${prod.name.toLowerCase()} (${ready} ${prod.unit})` : `Zbierz ${prod.name.toLowerCase()} (brak)`,
        fn: () => ACTIONS.collectLivestock('coop'),
        disabled: ready <= 0,
      });
      o.opts.push({
        label: `Wsyp ${cfg.feedStep} kg pszenicy (w stodole: ${fmtKg(barnFeed)})`,
        fn: () => ACTIONS.feedLivestock('coop', 1, cfg.feedStep),
        disabled: barnFeed <= 0 || st.feed >= cfg.feedCap - 0.5,
      });
      o.opts.push({
        label: `Wsyp pszenicy do pełna`,
        fn: () => ACTIONS.feedLivestock('coop', 1),
        disabled: barnFeed <= 0 || st.feed >= cfg.feedCap - 0.5,
      });
      o.opts.push({
        label: `Kup 1× ${cfg.animalName} (${fmtMoney(cfg.animalPrice)})`,
        fn: () => ACTIONS.buyAnimals('coop', 1),
        disabled: st.count >= cfg.maxAnimals || S.cash < cfg.animalPrice,
      });
      const batch = Math.min(5, cfg.maxAnimals - st.count);
      if (batch > 1) {
        o.opts.push({
          label: `Kup ${batch}× ${cfg.animalPlural} (${fmtMoney(cfg.animalPrice * batch)})`,
          fn: () => ACTIONS.buyAnimals('coop', batch),
          disabled: S.cash < cfg.animalPrice * batch,
        });
      }
      addSwitch();
      return o;
    }
    case 'cowshed': {
      const cfg = LIVESTOCK.cowshed;
      const st = S.livestock.cowshed;
      const prod = ANIMAL_PRODUCTS.milk;
      o.title = cfg.name;
      if (!st.unlocked) {
        o.desc = `Stara murowana obora wymaga remontu dachu i żłobów (${fmtMoney(cfg.unlockCost)}).`;
        o.opts.push({
          label: `Wyremontuj oborę (${fmtMoney(cfg.unlockCost)})`,
          fn: () => ACTIONS.unlockLivestock('cowshed'),
          disabled: S.cash < cfg.unlockCost,
        });
        addSwitch();
        return o;
      }
      const ready = Math.floor(st.pending);
      const feed1Now = Math.round(st.feed);
      const feed2Now = Math.round(st.feed2 ?? 0);
      const cornNow = Math.round(st.cornFeed ?? 0);
      const beetNow = Math.round(st.beetFeed ?? 0);
      const bedNow = Math.round(st.bedding ?? 0);
      const barnHay = Math.floor(S.hay);
      const barnWheat = Math.floor(S.barn.wheat);
      const barnCorn = Math.floor(S.barn.corn);
      const barnBeet = Math.floor(S.barn.beet);
      const barnStraw = Math.floor(S.straw);
      o.desc =
        `Krowy: ${st.count}/${cfg.maxAnimals} szt. ` +
        `Siano: ${feed1Now}/${cfg.feedCap} kg · Pszenica: ${feed2Now}/${cfg.feed2Cap} kg · ` +
        `Kukurydza (+25%): ${cornNow} kg · Buraki (+20%): ${beetNow} kg · ` +
        `Słoma: ${bedNow}/${cfg.beddingCap} kg · Obornik: +${st.count * (cfg.manurePerDay || 0)} kg/d · Mleko: ${ready} L.`;
      if (S.przetworniaOdblokowana) {
        const trailerReady = hasCargoBed(vid);
        const room = trailerReady ? Math.floor(capOf(vid) - v.load.kg) : 0;
        o.opts.push({
          label: trailerReady
            ? `Załaduj mleko na ${isTruck(vid) ? 'cysternę Star 200' : 'D-47'} (${Math.min(room, ready)} L)`
            : 'Załaduj mleko do Mleczarni (przyczepa lub Star 200)',
          fn: () => ACTIONS.loadMilkToVehicle('cowshed'),
          disabled: !trailerReady || room <= 0 || ready <= 0 || (v.load.kg > 0 && (v.load.crop !== 'milk' || !!v.load.forContract)),
        });
        o.opts.push({
          label: `Odbiór 06:00: ${S.dairyKeepMilk ? 'zostaje w zbiorniku (dla Mleczarni)' : 'auto-sprzedaż za gotówkę'}`,
          fn: ACTIONS.toggleDairyKeepMilk,
        });
      }
      o.opts.push({
        label: ready > 0 ? `Wydój i przelej do zbiornika (${ready} L)` : 'Zbierz mleko (brak)',
        fn: () => ACTIONS.collectLivestock('cowshed'),
        disabled: ready <= 0,
      });
      o.opts.push({
        label: `Zadaj ${cfg.feedStep} kg siana (stodoła: ${fmtKg(barnHay)})`,
        fn: () => ACTIONS.feedLivestock('cowshed', 1, cfg.feedStep),
        disabled: barnHay <= 0 || st.feed >= cfg.feedCap - 0.5,
      });
      o.opts.push({
        label: `Zadaj siano do pełna`,
        fn: () => ACTIONS.feedLivestock('cowshed', 1),
        disabled: barnHay <= 0 || st.feed >= cfg.feedCap - 0.5,
      });
      o.opts.push({
        label: `Wsyp ${cfg.feed2Step} kg pszenicy (stodoła: ${fmtKg(barnWheat)})`,
        fn: () => ACTIONS.feedLivestock('cowshed', 2, cfg.feed2Step),
        disabled: barnWheat <= 0 || feed2Now >= (cfg.feed2Cap || 250) - 0.5,
      });
      if (barnCorn > 0 || cornNow > 0) {
        o.opts.push({
          label: `Dodaj ${cfg.feed2Step} kg kukurydzy (+25% mleka, stodoła: ${fmtKg(barnCorn)})`,
          fn: () => ACTIONS.feedLivestock('cowshed', 'corn', cfg.feed2Step),
          disabled: barnCorn <= 0 || cornNow >= (cfg.feed2Cap || 250) - 0.5,
        });
      }
      if (barnBeet > 0 || beetNow > 0) {
        o.opts.push({
          label: `Dodaj ${cfg.feed2Step} kg buraków (+20% mleka, stodoła: ${fmtKg(barnBeet)})`,
          fn: () => ACTIONS.feedLivestock('cowshed', 'beet', cfg.feed2Step),
          disabled: barnBeet <= 0 || beetNow >= (cfg.feed2Cap || 250) - 0.5,
        });
      }
      o.opts.push({
        label: `Zaściel ${cfg.beddingStep} kg słomy (stodoła: ${fmtKg(barnStraw)})`,
        fn: () => ACTIONS.beddingLivestock('cowshed', cfg.beddingStep),
        disabled: barnStraw <= 0 || bedNow >= (cfg.beddingCap || 400) - 0.5,
      });
      o.opts.push({
        label: `Kup 1× ${cfg.animalName} (${fmtMoney(cfg.animalPrice)})`,
        fn: () => ACTIONS.buyAnimals('cowshed', 1),
        disabled: st.count >= cfg.maxAnimals || S.cash < cfg.animalPrice,
      });
      const batch = Math.min(2, cfg.maxAnimals - st.count);
      if (batch > 1) {
        o.opts.push({
          label: `Kup ${batch}× ${cfg.animalPlural} (${fmtMoney(cfg.animalPrice * batch)})`,
          fn: () => ACTIONS.buyAnimals('cowshed', batch),
          disabled: S.cash < cfg.animalPrice * batch,
        });
      }
      addSwitch();
      return o;
    }
    case 'cowshed_pgr': {
      const cfg = LIVESTOCK.cowshed_pgr;
      const st = S.livestock.cowshed_pgr;
      o.title = `${cfg.name} (Zbiornik chłodzony)`;
      const ready = Math.floor(st.pending);
      const feed1Now = Math.round(st.feed);
      const feed2Now = Math.round(st.feed2 ?? 0);
      const cornNow = Math.round(st.cornFeed ?? 0);
      const beetNow = Math.round(st.beetFeed ?? 0);
      const bedNow = Math.round(st.bedding ?? 0);
      const barnHay = Math.floor(S.hay);
      const barnWheat = Math.floor(S.barn.wheat);
      const barnCorn = Math.floor(S.barn.corn);
      const barnBeet = Math.floor(S.barn.beet);
      const barnStraw = Math.floor(S.straw);
      const manurePgr = Math.round(S.manurePgr);
      o.desc =
        `Krowy: ${st.count}/${cfg.maxAnimals} szt. ` +
        `Siano: ${feed1Now}/${cfg.feedCap} kg · Pszenica: ${feed2Now}/${cfg.feed2Cap} kg · ` +
        `Kukurydza (+25%): ${cornNow} kg · Buraki (+20%): ${beetNow} kg · Słoma: ${bedNow}/${cfg.beddingCap} kg · Obornik PGR: ${fmtKg(manurePgr)}. ` +
        `Zbiornik: ${ready}/${cfg.productCap} L (odbiór 06:00).`;
      const trailerReady = hasCargoBed(vid);
      const spreaderReady = isTractor(vid) && v.implement === 'spreader';
      if (S.przetworniaOdblokowana) {
        const room = trailerReady ? Math.floor(capOf(vid) - v.load.kg) : 0;
        o.opts.push({
          label: trailerReady
            ? `Załaduj mleko na ${isTruck(vid) ? 'cysternę Star 200' : 'D-47'} (${Math.min(room, ready)} L)`
            : 'Załaduj mleko do Mleczarni (przyczepa lub Star 200)',
          fn: () => ACTIONS.loadMilkToVehicle('cowshed_pgr'),
          disabled: !trailerReady || room <= 0 || ready <= 0 || (v.load.kg > 0 && (v.load.crop !== 'milk' || !!v.load.forContract)),
        });
        o.opts.push({
          label: `Odbiór 06:00: ${S.dairyKeepMilk ? 'zostaje w zbiorniku (dla Mleczarni)' : 'auto-sprzedaż za gotówkę'}`,
          fn: ACTIONS.toggleDairyKeepMilk,
        });
        if (isTruck(vid)) {
          o.opts.push({
            label: 'Zleć kierowcy: wywóz mleka do Mleczarni [H]',
            fn: () => ACTIONS.assignShuttleWorker('milk_dairy'),
          });
        }
      }
      if (
        trailerReady &&
        !v.load.forContract &&
        (v.load.crop === 'hay' || v.load.crop === 'wheat' || v.load.crop === 'corn' || v.load.crop === 'beet' || v.load.crop === 'straw') &&
        v.load.kg > 0
      ) {
        o.opts.push({
          label: `Rozładuj bezpośrednio do Obory PGR (${fmtKg(v.load.kg)})`,
          fn: () => ACTIONS.unloadToLivestock('cowshed_pgr'),
        });
      }
      if (spreaderReady) {
        const room = Math.max(0, capOf(vid) - v.load.kg);
        o.opts.push({
          label: `Załaduj obornik z płyty PGR (${fmtKg(Math.min(room, manurePgr))})`,
          fn: ACTIONS.loadManurePgr,
          disabled: room <= 0 || manurePgr <= 0,
        });
      }
      o.opts.push({
        label: ready > 0 ? `Odbierz mleko ze zbiornika (${ready} L)` : 'Odbierz mleko (brak)',
        fn: () => ACTIONS.collectLivestock('cowshed_pgr'),
        disabled: ready <= 0,
      });
      o.opts.push({
        label: `Zadaj ${cfg.feedStep} kg siana (stodoła: ${fmtKg(barnHay)})`,
        fn: () => ACTIONS.feedLivestock('cowshed_pgr', 1, cfg.feedStep),
        disabled: barnHay <= 0 || st.feed >= cfg.feedCap - 0.5,
      });
      o.opts.push({
        label: `Zadaj siano do pełna`,
        fn: () => ACTIONS.feedLivestock('cowshed_pgr', 1),
        disabled: barnHay <= 0 || st.feed >= cfg.feedCap - 0.5,
      });
      o.opts.push({
        label: `Wsyp ${cfg.feed2Step} kg pszenicy (stodoła: ${fmtKg(barnWheat)})`,
        fn: () => ACTIONS.feedLivestock('cowshed_pgr', 2, cfg.feed2Step),
        disabled: barnWheat <= 0 || feed2Now >= (cfg.feed2Cap || 1200) - 0.5,
      });
      if (barnCorn > 0 || cornNow > 0) {
        o.opts.push({
          label: `Dodaj ${cfg.feed2Step} kg kukurydzy (+25% mleka, stodoła: ${fmtKg(barnCorn)})`,
          fn: () => ACTIONS.feedLivestock('cowshed_pgr', 'corn', cfg.feed2Step),
          disabled: barnCorn <= 0 || cornNow >= (cfg.feed2Cap || 1200) - 0.5,
        });
      }
      if (barnBeet > 0 || beetNow > 0) {
        o.opts.push({
          label: `Dodaj ${cfg.feed2Step} kg buraków (+20% mleka, stodoła: ${fmtKg(barnBeet)})`,
          fn: () => ACTIONS.feedLivestock('cowshed_pgr', 'beet', cfg.feed2Step),
          disabled: barnBeet <= 0 || beetNow >= (cfg.feed2Cap || 1200) - 0.5,
        });
      }
      o.opts.push({
        label: `Zaściel ${cfg.beddingStep} kg słomy (stodoła: ${fmtKg(barnStraw)})`,
        fn: () => ACTIONS.beddingLivestock('cowshed_pgr', cfg.beddingStep),
        disabled: barnStraw <= 0 || bedNow >= (cfg.beddingCap || 1800) - 0.5,
      });
      o.opts.push({
        label: `Kup 1× ${cfg.animalName} (${fmtMoney(cfg.animalPrice)})`,
        fn: () => ACTIONS.buyAnimals('cowshed_pgr', 1),
        disabled: st.count >= cfg.maxAnimals || S.cash < cfg.animalPrice,
      });
      const batch = Math.min(3, cfg.maxAnimals - st.count);
      if (batch > 1) {
        o.opts.push({
          label: `Kup ${batch}× ${cfg.animalPlural} (${fmtMoney(cfg.animalPrice * batch)})`,
          fn: () => ACTIONS.buyAnimals('cowshed_pgr', batch),
          disabled: S.cash < cfg.animalPrice * batch,
        });
      }
      addSwitch();
      return o;
    }
    case 'shop': {
      if (RT.shopTab === 'agroma') {
        o.title = 'Agroma — Sklep z maszynami (Flota)';
        o.desc = 'Możesz kupować wiele egzemplarzy ciągników, kombajnów i narzędzi (dla siebie oraz pracownika).';
        o.opts.push({
          label: '← Wróć do: Skup GS',
          fn: () => ACTIONS.setShopTab('skup'),
        });
        for (const id in EQUIP) {
          const price = EQUIP[id].price || 0;
          const cnt = equipmentOwnedCount(id);
          o.opts.push({
            label: `Kup: ${EQUIP[id].name} (${fmtMoney(price)})${cnt > 0 ? ` [masz: ${cnt}]` : ''}`,
            fn: () => ACTIONS.buyEquipment(id),
            disabled: S.cash < price,
          });
        }
        (['tractor', 'ursus360', 'combine', 'star200'] as const).forEach((vehKind) => {
          const cnt = vehicleCountByKind(vehKind);
          o.opts.push({
            label: `Kup: ${VEH[vehKind].name} (${fmtMoney(VEH[vehKind].price)})${cnt > 0 ? ` [masz: ${cnt}]` : ''}`,
            fn: () => ACTIONS.buyVehicle(vehKind),
            disabled: S.cash < VEH[vehKind].price,
          });
        });
        addSwitch();
        return o;
      }

      if (RT.shopTab === 'fuchy') {
        const now = totalGameDays();
        o.title = 'Tablica ogłoszeń — Zlecenia / Fuchy';
        o.opts.push({
          label: '← Wróć do: Skup GS',
          fn: () => ACTIONS.setShopTab('skup'),
        });
        const actRadio = getActiveRadioEvents();
        const upRadio = getUpcomingRadioEvents();
        const radioHint = actRadio.length
          ? ` Radio teraz: ${actRadio.map((e) => e.title).join(', ')}.`
          : upRadio.length
            ? ` Zapowiedź radia: ${upRadio[0].title} (za ${formatRemainingTime(upRadio[0].startAt - now)}).`
            : '';

        if (S.contract) {
          const c = S.contract;
          const leftStr = formatRemainingTime(c.deadlineAt - now);
          if (c.kind === 'transport') {
            const readyOnTrailer = v.load.forContract && v.load.crop === c.crop && v.load.kg > 0;
            o.desc = `Aktywne zlecenie: ${c.title}. Dostarczono ${fmtKg(c.progress)}/${fmtKg(c.targetQty || 0)}, w stodole czeka ${fmtKg(c.pickupLeft)}. Pozostały czas: ${leftStr}.${radioHint}`;
            o.opts.push({
              label: readyOnTrailer
                ? `Oddaj ładunek zlecenia (${fmtKg(v.load.kg)}) → +${fmtMoney(c.reward)}`
                : 'Oddaj ładunek zlecenia (najpierw załaduj przy stodole)',
              fn: ACTIONS.deliverContractCargo,
              disabled: !readyOnTrailer,
            });
          } else if (c.kind === 'urgent' && c.crop && c.targetQty) {
            const avail =
              c.crop === 'eggs' || c.crop === 'milk'
                ? S.products[c.crop]
                : c.crop === 'straw'
                  ? Math.floor(S.straw)
                  : c.crop === 'hay'
                    ? Math.floor(S.hay)
                    : Math.floor(S.barn[c.crop as CropId] ?? 0);
            const unit = c.crop === 'eggs' ? 'szt.' : c.crop === 'milk' ? 'L' : 'kg';
            o.desc = `Aktywna pilna dostawa: ${c.title}. Czas: ${leftStr}. W stodole: ${avail} ${unit}.${radioHint}`;
            o.opts.push({
              label: `Dostarcz ze stodoły (${c.targetQty} ${unit}) → +${fmtMoney(c.reward)}`,
              fn: ACTIONS.deliverUrgentContract,
              disabled: avail < c.targetQty,
            });
          } else if (c.kind === 'snow_plow') {
            o.desc = `Aktywne odśnieżanie dróg: ${c.progress}/${c.targetQty} odcinków. Pozostały czas: ${leftStr}. Jedź ciągnikiem lub Star-em 200 po zaśnieżonych drogach.${radioHint}`;
          } else if (c.kind === 'loan_equip') {
            o.desc = `Aktywna fucha: ${c.title}. Czynsz już wypłacony — sprzęt wróci do wiaty za ${leftStr}.${radioHint}`;
          } else {
            o.desc = `Aktywne zlecenie polowe: ${c.title} (${c.progress}/${c.targetQty} zag.). Czas: ${leftStr}. Jedź na wskazane pole.${radioHint}`;
          }
        } else if (S.contractOffer) {
          const off = S.contractOffer;
          const expStr = formatRemainingTime(off.expiresAt - now);
          o.desc = `${off.title}: ${off.desc} Nagroda: ${fmtMoney(off.reward)} (oferta ważna ${expStr}).${radioHint}`;
          o.opts.push({
            label: `Przyjmij zlecenie (+${fmtMoney(off.reward)}, termin ${Math.round(off.durationDays * 24)}h)`,
            fn: ACTIONS.acceptContract,
          });
        } else {
          o.desc = `Na tablicy nie ma teraz nowych zleceń. Zajrzyj jutro.${radioHint}`;
        }
        addSwitch();
        return o;
      }

      if (RT.shopTab === 'kontrakty') {
        o.title = 'Kontrakty sezonowe — Skup GS';
        o.opts.push({
          label: '← Wróć do: Skup GS',
          fn: () => ACTIONS.setShopTab('skup'),
        });
        if (S.seasonalContract) {
          const sc = S.seasonalContract;
          const unit = sc.item === 'oil' ? 'L' : 'kg';
          const deadlineLbl = `${CONFIG.SEASONS[sc.deadlineSeason].label} R${sc.deadlineYear}`;
          const curAbs = absDayFromCalendar(S.rok, S.poraRoku, S.dzienPory);
          const daysLeft = Math.max(0, sc.deadlineAbsDay - curAbs + 1);
          o.desc =
            `Aktywny kontrakt: ${sc.title}. Dostarczono ${Math.round(sc.deliveredQty)}/${sc.targetQty} ${unit} ` +
            `(cena ${fmtPrice(sc.unitPrice)} PLN/${unit}). Termin: do końca ${deadlineLbl} (${daysLeft}d). ` +
            `Kara za brak dostawy: ${fmtMoney(sc.penalty)}.`;
          const canDeliverFromVeh = v.load.kg > 0 && !v.load.forContract && v.load.crop === sc.item;
          const isCropItem =
            sc.item === 'wheat' || sc.item === 'potato' || sc.item === 'rapeseed' || sc.item === 'beet' || sc.item === 'corn';
          const barnAvail = isCropItem ? Math.floor(S.barn[sc.item as CropId]) : 0;
          o.opts.push({
            label: canDeliverFromVeh
              ? `Dostarcz z pojazdu (${Math.round(v.load.kg)} ${unit} → kontrakt)`
              : isCropItem
                ? `Dostarcz ze stodoły (masz: ${barnAvail} ${unit})`
                : 'Dostarcz wyrób pojazdem (brak na pace)',
            fn: ACTIONS.deliverSeasonalContract,
            disabled: !canDeliverFromVeh && barnAvail <= 0,
          });
        } else {
          refreshSeasonalOffers(false);
          o.desc = `Gwarantowane ceny skupu z terminem na następną porę roku. Kara za niedotrzymanie terminu wynosi 20% wartości kontraktu.`;
          S.seasonalOffers.forEach((off) => {
            o.opts.push({
              label: `Podpisz: ${off.title} (${fmtMoney(off.totalValue)})`,
              fn: () => ACTIONS.acceptSeasonalContract(off.id),
            });
          });
        }
        addSwitch();
        return o;
      }

      if (RT.shopTab === 'bank') {
        o.title = 'Bank Spółdzielczy — Kredyty';
        o.opts.push({
          label: '← Wróć do: Skup GS',
          fn: () => ACTIONS.setShopTab('skup'),
        });
        if (!S.loan) {
          o.desc = 'Kredyt inwestycyjny na zakup maszyn. Raty pobierane automatycznie o 00:00 (brak gotówki = +50 PLN kary).';
          CONFIG.LOAN_PLANS.forEach((plan) => {
            o.opts.push({
              label: `Weź ${plan.name}: +${fmtMoney(plan.principal)} (rata ${fmtMoney(plan.dailyInstallment)}×${plan.days}d)`,
              fn: () => ACTIONS.takeLoan(plan.id),
            });
          });
        } else {
          const loan = S.loan;
          const payoff = round2(loan.principalRemaining + loan.penaltyTotal);
          o.desc =
            `Aktywny: ${loan.name}. Pozostało do spłaty: ${fmtMoney(loan.totalRemaining)} (${loan.daysLeft} rat po ${fmtMoney(loan.dailyInstallment)} o 00:00).` +
            (loan.penaltyTotal > 0 ? ` Zaległości/kary: ${fmtMoney(loan.penaltyTotal)}.` : '');
          o.opts.push({
            label: `Spłać wcześniej cały kapitał (${fmtMoney(payoff)})`,
            fn: ACTIONS.payLoanEarly,
            disabled: S.cash < payoff,
          });
        }
        addSwitch();
        return o;
      }

      o.title = rawZone === 'shop_pgr' ? 'Elewator i Skup PGR' : 'Skup GS i Miasto';
      const loadUnit =
        v.load.crop === 'straw'
          ? effectiveForagePrice('straw')
          : v.load.crop === 'hay'
            ? effectiveForagePrice('hay')
            : v.load.crop === 'pigs'
              ? CONFIG.PIG_PRICE_PER_KG
              : v.load.crop === 'milk'
                ? effectiveAnimalPrice('milk')
                : v.load.crop === 'flour' || v.load.crop === 'cheese' || v.load.crop === 'starch' || v.load.crop === 'oil'
                  ? round2(effectiveProcessedPrice(v.load.crop) * 0.9)
                  : v.load.crop && v.load.crop !== 'manure'
                    ? effectiveCropPrice(v.load.crop)
                    : 0;
      const loadVal =
        v.load.kg > 0 && v.load.crop && v.load.crop !== 'manure' && !v.load.forContract
          ? round2(v.load.kg * loadUnit)
          : 0;
      const prodVal = round2(
        S.products.eggs * effectiveAnimalPrice('eggs') + S.products.milk * effectiveAnimalPrice('milk'),
      );
      let barnGross = 0;
      for (const k in CROPS) {
        const cid = k as CropId;
        barnGross += S.barn[cid] * effectiveCropPrice(cid);
      }
      barnGross = round2(barnGross);
      const transportFee = round2(barnGross * CONFIG.TRANSPORT_FEE_RATE);
      const barnNet = round2(barnGross - transportFee);
      const feePct = Math.round(CONFIG.TRANSPORT_FEE_RATE * 100);
      o.desc =
        `Ładunek: ${v.load.forContract ? 'towar ze zlecenia sąsiada' : fmtMoney(loadVal) + ' (100% ceny)'}. ` +
        `Odbiór ze stodoły (-${feePct}%): ${fmtMoney(barnNet)}.` +
        (prodVal > 0 ? ` Jaja i mleko: ${fmtMoney(prodVal)}.` : '');
      o.opts.push({
        label: 'Agroma (Sklep z maszynami) →',
        fn: () => ACTIONS.setShopTab('agroma'),
      });
      o.opts.push({
        label: S.contract
          ? 'Zlecenia / Fuchy (aktywna) →'
          : S.contractOffer
            ? 'Zlecenia / Fuchy (nowa oferta!) →'
            : 'Zlecenia / Fuchy →',
        fn: () => ACTIONS.setShopTab('fuchy'),
      });
      o.opts.push({
        label: S.seasonalContract ? 'Kontrakty sezonowe (aktywny) →' : 'Kontrakty sezonowe (terminowe) →',
        fn: () => ACTIONS.setShopTab('kontrakty'),
      });
      o.opts.push({
        label: S.loan ? `Bank Spółdzielczy (kredyt: ${fmtMoney(S.loan.totalRemaining)}) →` : 'Bank Spółdzielczy (Kredyt) →',
        fn: () => ACTIONS.setShopTab('bank'),
      });
      if (S.contract?.kind === 'transport' && v.load.forContract && v.load.crop === S.contract.crop && v.load.kg > 0) {
        o.opts.push({
          label: `Oddaj ładunek zlecenia (${fmtKg(v.load.kg)}) → +${fmtMoney(S.contract.reward)}`,
          fn: ACTIONS.deliverContractCargo,
        });
      }
      o.opts.push({
        label:
          v.load.kg > 0 && v.load.crop && v.load.crop !== 'manure' && !v.load.forContract
            ? `Sprzedaj ${vehicleKindOf(vid) === 'combine' ? 'ze zbiornika' : 'z przyczepy'}: ${fmtKg(v.load.kg)} (${fmtMoney(loadVal)})`
            : v.load.forContract
              ? 'Na przyczepie towar sąsiada (oddaj wyżej)'
              : v.load.crop === 'manure'
                ? 'Na rozrzutniku jest obornik (wywieź na pole)'
                : 'Sprzedaj ładunek z przyczepy (pusta)',
        fn: ACTIONS.sellLoad,
        disabled: v.load.kg <= 0 || !v.load.crop || v.load.crop === 'manure' || !!v.load.forContract,
      });
      if (prodVal > 0) {
        o.opts.push({
          label: `Sprzedaj jaja i mleko (${fmtMoney(prodVal)})`,
          fn: ACTIONS.sellProducts,
        });
      }
      o.opts.push({
        label:
          barnGross > 0
            ? `Odbiór ze stodoły: ${fmtMoney(barnNet)} (transport -${fmtMoney(transportFee)})`
            : 'Odbiór ze stodoły (stodoła pusta)',
        fn: ACTIONS.sellBarnWithTransport,
        disabled: barnGross <= 0,
      });
      for (const k in CROPS) {
        const cid = k as CropId;
        const sowTag = CROPS[cid].sowSeasons.map((s) => CONFIG.SEASONS[s].label).join('/');
        CONFIG.SEED_PACKS.forEach((n) => {
          const cost = CROPS[cid].seedPrice * n;
          o.opts.push({
            label: `Kup ${n}× ${CROPS[cid].seedName} [${sowTag}] (${fmtMoney(cost)})`,
            fn: () => ACTIONS.buySeeds(cid, n),
            disabled: S.cash < cost,
          });
        });
      }
      LAYOUT.fields.forEach((_, fid) => serviceOptions(fid, true).forEach((op) => o.opts.push(op)));
      return o;
    }
    case 'mill':
    case 'dairy':
    case 'distillery':
    case 'oilmill': {
      const pid = zone as PlantId;
      const cfg = PLANTS[pid];
      const st = S.plants[pid];
      const marginPct = Math.round((cfg.marginMul - 1) * 100);
      const exportPrice = effectiveProcessedPrice(cfg.outputId);
      o.title = cfg.name;
      o.desc =
        `Wsad (${cfg.inputName}): ${Math.round(st.input)}/${cfg.inputCap} ${cfg.inputUnit} · ` +
        `Gotowy produkt (${cfg.outputName}): ${Math.floor(st.output)}/${cfg.outputCap} ${cfg.outputUnit} · ` +
        `Wydajność: ${cfg.ratePerDay} ${cfg.inputUnit}/d · Marża +${marginPct}% (${fmtPrice(exportPrice)} PLN/${cfg.outputUnit} na Eksporcie).`;
      const canUnload = v.load.kg > 0 && !v.load.forContract && v.load.crop === cfg.inputCrop;
      const inRoom = Math.floor(cfg.inputCap - st.input);
      o.opts.push({
        label: canUnload
          ? `Rozładuj wsad (${Math.min(Math.round(v.load.kg), inRoom)} ${cfg.inputUnit} ${cfg.inputName.toLowerCase()})`
          : `Rozładuj wsad (wymaga: ${cfg.inputName.toLowerCase()})`,
        fn: () => ACTIONS.unloadToPlant(pid),
        disabled: !canUnload || inRoom <= 0,
      });
      const bedReady = hasCargoBed(vid);
      const bedRoom = bedReady ? Math.floor(capOf(vid) - v.load.kg) : 0;
      const readyOut = Math.floor(st.output);
      const sameOut = v.load.kg === 0 || (v.load.crop === cfg.outputId && !v.load.forContract);
      o.opts.push({
        label: bedReady
          ? `Załaduj wyroby (${Math.min(bedRoom, readyOut)} ${cfg.outputUnit} → Eksport)`
          : 'Załaduj wyroby (Star 200 lub przyczepa D-47)',
        fn: () => ACTIONS.loadFromPlant(pid),
        disabled: !bedReady || bedRoom <= 0 || readyOut <= 0 || !sameOut,
      });
      if (isTruck(vid) && S.przetworniaOdblokowana) {
        const inRoute: ShuttleRoute =
          pid === 'mill'
            ? 'wheat_mill'
            : pid === 'dairy'
              ? 'milk_dairy'
              : pid === 'oilmill'
                ? 'rapeseed_oilmill'
                : 'potato_distillery';
        o.opts.push({
          label: `Zleć kierowcy: dowóz surowca do ${cfg.name} [H]`,
          fn: () => ACTIONS.assignShuttleWorker(inRoute),
        });
        o.opts.push({
          label: 'Zleć kierowcy: wywóz wyrobów na Eksport',
          fn: () => ACTIONS.assignShuttleWorker('export_products'),
        });
      }
      addSwitch();
      return o;
    }
    case 'export_hub': {
      o.title = 'Eksport Hurtowy — Rynek Przemysłowy';
      const fP = effectiveProcessedPrice('flour');
      const cP = effectiveProcessedPrice('cheese');
      const sP = effectiveProcessedPrice('starch');
      const oP = effectiveProcessedPrice('oil');
      let loadVal = 0;
      if (v.load.kg > 0 && v.load.crop && v.load.crop !== 'manure' && !v.load.forContract) {
        const u =
          v.load.crop === 'flour' || v.load.crop === 'cheese' || v.load.crop === 'starch' || v.load.crop === 'oil'
            ? effectiveProcessedPrice(v.load.crop)
            : v.load.crop === 'straw'
              ? effectiveForagePrice('straw')
              : v.load.crop === 'hay'
                ? effectiveForagePrice('hay')
                : v.load.crop === 'pigs'
                  ? CONFIG.PIG_PRICE_PER_KG
                  : v.load.crop === 'milk'
                    ? effectiveAnimalPrice('milk')
                    : effectiveCropPrice(v.load.crop);
        loadVal = round2(v.load.kg * u);
      }
      o.desc =
        `Skup eksportowy! Mąka: ${fmtPrice(fP)} PLN/kg · Sery: ${fmtPrice(cP)} PLN/kg · Krochmal: ${fmtPrice(sP)} PLN/kg · Olej: ${fmtPrice(oP)} PLN/L. ` +
        `Na pojeździe: ${fmtMoney(loadVal)}.`;
      o.opts.push({
        label:
          loadVal > 0
            ? `Sprzedaj ładunek na Eksport (${fmtMoney(loadVal)})`
            : 'Sprzedaj ładunek na Eksport (pusto)',
        fn: () => ACTIONS.sellLoad(true),
        disabled: loadVal <= 0,
      });
      const prodVal = round2(
        S.products.eggs * effectiveAnimalPrice('eggs') + S.products.milk * effectiveAnimalPrice('milk'),
      );
      if (prodVal > 0) {
        o.opts.push({
          label: `Sprzedaj zapas jaj i mleka (${fmtMoney(prodVal)})`,
          fn: ACTIONS.sellProducts,
        });
      }
      if (isTruck(vid) && S.przetworniaOdblokowana) {
        o.opts.push({
          label: 'Zleć kierowcy: wywóz wyrobów z zakładów [H]',
          fn: () => ACTIONS.assignShuttleWorker('export_products'),
        });
      }
      addSwitch();
      return o;
    }
    case 'house': {
      o.title = 'Dom gospodarza';
      o.desc = `Energia: ${Math.round(S.energia)}%. Obiad i kawa dziś: ${S.kawaDzis ? 'zjedzone' : 'dostępne'}.`;
      o.opts.push({
        label: S.kawaDzis
          ? 'Obiad i kawa (już zjedzone dziś)'
          : `Obiad i kawa (+${CONFIG.MEAL_ENERGY}% energii, ${fmtMoney(CONFIG.MEAL_COST)}, +1h)`,
        fn: ACTIONS.eatMeal,
        disabled: S.kawaDzis || S.cash < CONFIG.MEAL_COST,
      });
      o.opts.push({
        label: 'Prześpij noc do rana (06:00)',
        fn: sleepNight,
      });
      if (!S.pgrOdblokowany && S.cash >= CONFIG.PGR_UNLOCK_COST) {
        o.opts.push({
          label: `Etap II: Wykup Tereny po PGR (${fmtMoney(CONFIG.PGR_UNLOCK_COST)})`,
          fn: ACTIONS.unlockPgr,
        });
      } else if (S.pgrOdblokowany) {
        if (!S.bazaHodowlanaOdblokowana && S.cash >= CONFIG.BAZA_UNLOCK_COST) {
          o.opts.push({
            label: `Etap III: Wykup Bazę Hodowlaną PGR (${fmtMoney(CONFIG.BAZA_UNLOCK_COST)})`,
            fn: ACTIONS.unlockBazaHodowlana,
          });
        }
        if (S.bazaHodowlanaOdblokowana && !S.przetworniaOdblokowana && S.cash >= CONFIG.PRZETWORNIA_UNLOCK_COST) {
          o.opts.push({
            label: `Etap IV: Wykup Strefę Przemysłową (${fmtMoney(CONFIG.PRZETWORNIA_UNLOCK_COST)})`,
            fn: ACTIONS.unlockPrzetwornia,
          });
        }
        const wk1 = S.worker;
        if (!wk1.hired) {
          o.opts.push({
            label: `Zatrudnij pracownika: ${wk1.name} (${fmtMoney(wk1.dailyWage)}/d)`,
            fn: () => ACTIONS.hireWorker(1),
          });
        } else {
          if (wk1.active) {
            o.opts.push({
              label: `Odwołaj ${wk1.name} (${wk1.taskLabel})`,
              fn: () => ACTIONS.stopWorker(1),
            });
          }
          o.opts.push({
            label: `Zwolnij pracownika (${wk1.name})`,
            fn: () => ACTIONS.dismissWorker(1),
          });
        }
        if (S.bazaHodowlanaOdblokowana) {
          const wk2 = S.worker2;
          if (!wk2.hired) {
            o.opts.push({
              label: `Zatrudnij pracownika: ${wk2.name} (${fmtMoney(wk2.dailyWage)}/d)`,
              fn: () => ACTIONS.hireWorker(2),
            });
          } else {
            if (wk2.active) {
              o.opts.push({
                label: `Odwołaj ${wk2.name} (${wk2.taskLabel})`,
                fn: () => ACTIONS.stopWorker(2),
              });
            }
            o.opts.push({
              label: `Zwolnij pracownika (${wk2.name})`,
              fn: () => ACTIONS.dismissWorker(2),
            });
          }
        }
      }
      addSwitch();
      return o;
    }
  }
  const ft = currentFieldTile(v);
  if (ft) {
    const fs = S.fields[ft.fid];
    if (!fs.owned) {
      if (S.contract && S.contract.kind === 'fieldwork' && S.contract.fid === ft.fid) {
        const w = workDefFor(vid);
        const usable = v.toolDown || Boolean(w && countMatch(ft.fid, w) > 0);
        o.title = `${ft.def.name} — Fucha u sąsiada`;
        o.desc = `Zlecenie: ${S.contract.title} (${S.contract.progress}/${S.contract.targetQty} zag.). Właściciel sprzeda całą działkę za ${fmtMoney(ft.def.price)}.`;
        o.opts.push({ label: toolLabel(ft.fid), fn: toggleTool, disabled: !usable, primary: true });
        o.opts.push({
          label: `Kup działkę (${fmtMoney(ft.def.price)})`,
          fn: () => ACTIONS.buyField(ft.fid),
          disabled: S.cash < ft.def.price,
        });
        addSwitch();
        return o;
      }
      o.title = `${ft.def.name} — na sprzedaż`;
      o.desc = `Działka ${ft.def.w * ft.def.h} zagonów. Właściciel chce ${fmtMoney(ft.def.price)}.`;
      o.opts.push({
        label: `Kup działkę (${fmtMoney(ft.def.price)})`,
        fn: () => ACTIONS.buyField(ft.fid),
        disabled: S.cash < ft.def.price,
      });
      addSwitch();
      return o;
    }
    const c = fieldCounts(ft.fid);
    o.title = `${ft.def.name} — zagon: ${ST_NAMES[ft.tile.s]}`;
    const parts: string[] = [];
    if (ft.def.kind === 'meadow') {
      if (c.grassReady) parts.push(`trawa do koszenia ${c.grassReady}`);
      if (c.grassCut) parts.push(`skoszona trawa ${c.grassCut}`);
      if (c.haySwath) parts.push(`pokos siana ${c.haySwath}`);
      if (c.hayBaled) parts.push(`bele siana ${c.hayBaled}`);
      if (c.grassRegrow) parts.push(`odrasta ${c.grassRegrow} (${Math.round((c.grassGsum / c.grassRegrow) * 100)}%)`);
    } else {
      if (c.fallow) parts.push(`ugór ${c.fallow}`);
      if (c.plowed) parts.push(`zaorane ${c.plowed}`);
      if (c.grow) parts.push(`rośnie ${c.grow} (${Math.round((c.gsum / c.grow) * 100)}%)`);
      if (c.readyW) parts.push(`pszenica do zbioru ${c.readyW}`);
      if (c.readyR) parts.push(`rzepak do zbioru ${c.readyR}`);
      if (c.readyB) parts.push(`buraki do zbioru ${c.readyB}`);
      if (c.readyC) parts.push(`kukurydza do zbioru ${c.readyC}`);
      if (c.readyP) parts.push(`ziemniaki do zbioru ${c.readyP}`);
      if (c.dug) parts.push(`wykopki ${c.dug}`);
      if (c.swath) parts.push(`pokos słomy ${c.swath}`);
      if (c.baled) parts.push(`bele słomy ${c.baled}`);
      if (c.manured) parts.push(`obornik ${c.manured}/${c.total}`);
      if (fs.lastCrop) {
        const rep = fs.repeatCount || 1;
        const rotNote = rep >= 3 ? ' (monokultura -35%)' : rep === 2 ? ' (powtórka -20%)' : '';
        parts.push(`ostatnio: ${CROPS[fs.lastCrop].name}${rotNote}`);
      }
      if (S.poraRoku === 'zima') parts.push('ZIMA: prace polowe wstrzymane');
    }
    o.desc = parts.join(', ') + '.';
    if (fieldBusy(ft.fid)) {
      o.desc += ' Pracuje tu ekipa SKR.';
      addSwitch();
      return o;
    }
    for (const wk of getWorkers()) {
      if (wk.active && wk.fid === ft.fid) {
        o.desc += ` Pracuje tu ${wk.name} (${wk.taskLabel}).`;
      }
    }
    const w = workDefFor(vid);
    const sowCropCtx = w && w.task === 'sow' ? (w.crops ? activeSeederCrop(vid) : w.crop) : null;
    const sowSeasonOk = !sowCropCtx || CROPS[sowCropCtx].sowSeasons.includes(S.poraRoku);
    const winterBlocked = S.poraRoku === 'zima' && (!w || w.task !== 'collect');
    const canWorkNow = Boolean(w && countMatch(ft.fid, w) > 0 && sowSeasonOk && !winterBlocked);
    const usable = v.toolDown || canWorkNow;
    o.opts.push({ label: toolLabel(ft.fid), fn: toggleTool, disabled: !usable, primary: true });
    if (isTractor(vid) && v.implement === 'seeder' && ft.def.kind !== 'meadow') {
      const curSeed = activeSeederCrop(vid);
      (['wheat', 'rapeseed', 'beet', 'corn'] as CropId[]).forEach((cid) => {
        const inSeason = CROPS[cid].sowSeasons.includes(S.poraRoku);
        const sLbl = CROPS[cid].sowSeasons.map((s) => CONFIG.SEASONS[s].label).join('/');
        o.opts.push({
          label: `Siewnik: ${CROPS[cid].name}${curSeed === cid ? ' ✓' : ''} (${S.seeds[cid]} por.${inSeason ? '' : ` · siew: ${sLbl}`})`,
          fn: () => ACTIONS.setSeedCrop(cid),
          disabled: curSeed === cid,
        });
      });
    }
    if (S.pgrOdblokowany) {
      if (S.worker.active && S.worker.fid === ft.fid) {
        o.opts.push({
          label: `Odwołaj ${S.worker.name} z tego pola`,
          fn: () => ACTIONS.stopWorker(1),
        });
      }
      if (S.bazaHodowlanaOdblokowana && S.worker2.active && S.worker2.fid === ft.fid) {
        o.opts.push({
          label: `Odwołaj ${S.worker2.name} z tego pola`,
          fn: () => ACTIONS.stopWorker(2),
        });
      }
      const canAssign = canWorkNow;
      const hasSecondVeh = getControllableVehicleIds().length > 1;
      const hiredIdle = getWorkers().filter((wk) => wk.hired && !wk.active);
      if (!getWorkers().some((wk) => wk.hired)) {
        o.opts.push({
          label: 'Zleć pracę pracownikowi [H] (zatrudnij w Domu/Biurze/Kwaterze PGR)',
          fn: () => ACTIONS.assignWorker(),
          disabled: true,
        });
      } else if (!hiredIdle.length) {
        const busyNames = getWorkers()
          .filter((wk) => wk.hired)
          .map((wk) => wk.name)
          .join(', ');
        o.opts.push({
          label: `Wszyscy pracownicy zajęci (${busyNames})`,
          fn: () => ACTIONS.assignWorker(),
          disabled: true,
        });
      } else if (!hasSecondVeh) {
        o.opts.push({
          label: 'Zleć pracę pracownikowi [H] (kup kolejną maszynę w Agromie)',
          fn: () => ACTIONS.assignWorker(),
          disabled: true,
        });
      } else {
        if (S.worker.hired && !S.worker.active) {
          o.opts.push({
            label: canAssign
              ? `Zleć: ${S.worker.name} [H]`
              : `Zleć: ${S.worker.name} (brak pasującej pracy)`,
            fn: () => ACTIONS.assignWorker(1),
            disabled: !canAssign,
          });
        }
        if (S.bazaHodowlanaOdblokowana && S.worker2.hired && !S.worker2.active) {
          o.opts.push({
            label: canAssign
              ? `Zleć: ${S.worker2.name}${!S.worker.hired || S.worker.active ? ' [H]' : ''}`
              : `Zleć: ${S.worker2.name} (brak pasującej pracy)`,
            fn: () => ACTIONS.assignWorker(2),
            disabled: !canAssign,
          });
        }
      }
    }
    serviceOptions(ft.fid, false).forEach((op) => o.opts.push(op));
    addSwitch();
    return o;
  }
  o.title = 'W drodze';
  o.desc = 'Wjedź na pole albo stań na żółtym prostokącie przed budynkiem.';
  o.roam = true;
  addSwitch();
  return o;
}

export function doAction(): void {
  if (RT.fade > 0.8) return;
  const c = buildContext();
  const first = c.opts[0];
  if (!first) {
    logMsg('Tu nie ma nic do zrobienia — podjedź na pole albo pod budynek.');
    return;
  }
  if (!first.disabled) first.fn();
  else if (first.primary) toggleTool();
  else logMsg('Tej akcji nie da się teraz wykonać.');
  RT.ctxSig = '';
}

export function doOption(i: number): void {
  const o = buildContext().opts[i];
  if (o && !o.disabled) {
    o.fn();
    RT.ctxSig = '';
  }
}

/* ---------- ruch ---------- */
function readInput(): [number, number] {
  const k = RT.keys;
  let x = 0;
  let y = 0;
  if (k.has('ArrowLeft') || k.has('KeyA')) x -= 1;
  if (k.has('ArrowRight') || k.has('KeyD')) x += 1;
  if (k.has('ArrowUp') || k.has('KeyW')) y -= 1;
  if (k.has('ArrowDown') || k.has('KeyS')) y += 1;
  if (RT.touchDir) {
    x += DIRV[RT.touchDir][0];
    y += DIRV[RT.touchDir][1];
  }
  return [x, y];
}

function updateVehicle(dt: number): void {
  const S = GAME_STATE;
  const vid = S.active;
  const v = AV();
  const C = VEH[vehicleKindOf(vid)];
  let [ix, iy] = readInput();
  if (ix || iy) {
    RT.target = null;
    RT.camFocus = null;
  }
  else if (RT.target) {
    const dx = RT.target.x - v.x;
    const dy = RT.target.y - v.y;
    const d = Math.hypot(dx, dy);
    if (d < 2) RT.target = null;
    else {
      ix = dx / d;
      iy = dy / d;
    }
  }
  RT.moving = false;
  if (!ix && !iy) return;
  if (v.broken) {
    throttledLog('broken', 'Maszyna zepsuta — wezwij mechanika (spacja).', 'bad');
    RT.target = null;
    return;
  }
  if (v.fuel <= 0) {
    throttledLog('nofuel', 'Brak paliwa — nie ruszysz.', 'bad');
    RT.target = null;
    return;
  }

  const len = Math.hypot(ix, iy);
  ix /= len;
  iy /= len;
  const ti = tileIndexAt(v.x, v.y);
  const terrain = ti >= 0 ? CONFIG.TERRAIN_SPEED[MAP.tile[ti]] || 1 : 1;
  const fatigueMul = S.energia < CONFIG.FATIGUE_LOW_PCT ? 1 - CONFIG.FATIGUE_SPEED_PENALTY : 1;
  const sp =
    C.speed *
    terrain *
    fatigueMul *
    (v.toolDown ? C.workSpeedMul : 1) *
    (1 - (C.loadSlowdown * v.load.kg) / Math.max(1, C.capKg));
  const ox = v.x;
  const oy = v.y;
  const nx = v.x + ix * sp * dt;
  if (!collides(nx, v.y, C.hitbox)) v.x = nx;
  const ny = v.y + iy * sp * dt;
  if (!collides(v.x, ny, C.hitbox)) v.y = ny;
  const moved = Math.hypot(v.x - ox, v.y - oy);
  if (Math.abs(ix) > Math.abs(iy) + 0.01) v.dir = ix > 0 ? 'right' : 'left';
  else if (Math.abs(iy) > 0.01) v.dir = iy > 0 ? 'down' : 'up';
  if (RT.target) {
    if (moved < sp * dt * 0.15) {
      RT.stuckT += dt;
      if (RT.stuckT > 0.35) {
        RT.target = null;
        RT.stuckT = 0;
      }
    } else RT.stuckT = 0;
  }
  if (moved > 0.01) {
    RT.moving = true;
    const mudMul =
      ti >= 0 && MAP.tile[ti] !== 1
        ? CONFIG.SEASONS[S.poraRoku].mudFuelMul * (S.weather === 'rain' ? 1.15 : 1)
        : 1;
    v.fuel = Math.max(0, v.fuel - C.fuelDrivePerSec * mudMul * dt);
    v.cond = Math.max(0, v.cond - C.wearDrivePerSec * dt);
    checkVehicle(vid);
    consumeEnergy(CONFIG.ENERGY_DRIVE_PER_SEC * (C.energyWorkMul ?? 1) * dt);
    if (S.contract?.kind === 'snow_plow') {
      clearSnowRoadAt(v.x, v.y);
    }
  }
  if (RT.fade <= 0.8 && v.toolDown) processCurrentTile();
}

function updateWorker(dt: number): void {
  const S = GAME_STATE;
  for (const wk of getWorkers()) {
    if (!wk.active || !wk.vehicleId) continue;
    const vid = wk.vehicleId;
    const v = S.vehicles[vid];
    if (!v || !v.owned) {
      stopWorkerWithMsg(wk, '[PRACOWNIK] Pojazd niedostępny — praca przerwana.', 'warn');
      continue;
    }
    if (v.broken) {
      stopWorkerWithMsg(wk, `[PRACOWNIK] ${wk.name} zatrzymał pracę: awaria (${vehicleDisplayName(vid)}).`, 'bad');
      continue;
    }
    if (v.fuel <= 0) {
      stopWorkerWithMsg(wk, `[PRACOWNIK] ${wk.name} zatrzymał pracę: brak paliwa (${vehicleDisplayName(vid)}).`, 'bad');
      continue;
    }

    if (wk.mode === 'shuttle') {
      if ((wk.shuttleWait || 0) > 0) {
        wk.shuttleWait = Math.max(0, (wk.shuttleWait || 0) - dt);
        continue;
      }
      const route = wk.shuttleRoute || 'auto';
      let targetZone: string | null = null;
      let isDropoff = false;
      let pick: ShuttlePick | null = null;

      if (v.load.kg > 0 && v.load.crop) {
        if (!shuttleLoadMatchesRoute(v.load.crop, route) && route !== 'auto') {
          targetZone = shuttleDestForCargo(v.load.crop);
        } else {
          targetZone = shuttleDestForCargo(v.load.crop);
        }
        isDropoff = true;
        if (!targetZone) {
          stopWorkerWithMsg(wk, `[STAR 200] ${wk.name}: na skrzyni jest inny ładunek — rozładuj ręcznie.`, 'warn');
          continue;
        }
      } else {
        pick = pickShuttleSource(route, wk.shuttleSourceFilter || 'auto');
        if (!pick) {
          soundEngine.play('goal');
          stopWorkerWithMsg(wk, `[STAR 200] ${wk.name} zakończył kursy (${wk.taskLabel}) — brak towaru lub pełny magazyn.`, 'good');
          continue;
        }
        targetZone = pick.source;
        isDropoff = false;
      }

      const destPos = buildingZoneCenter(targetZone);
      const wp = shuttleWaypoint(v.x, v.y, destPos.x, destPos.y);
      const dx = wp.x - v.x;
      const dy = wp.y - v.y;
      const dist = Math.hypot(dx, dy);

      const C = VEH[vehicleKindOf(vid)];
      const speedMul = Math.min(4, Math.max(1, CONFIG.TIME_SPEEDS[RT.timeIdx]));
      const sp = C.speed * speedMul * (1 - (C.loadSlowdown * v.load.kg) / Math.max(1, C.capKg));
      const step = sp * dt;

      if (dist > 0.5) {
        if (Math.abs(dx) > Math.abs(dy) + 0.01) v.dir = dx > 0 ? 'right' : 'left';
        else v.dir = dy > 0 ? 'down' : 'up';
      }
      v.fuel = Math.max(0, v.fuel - C.fuelDrivePerSec * speedMul * dt);
      v.cond = Math.max(0, v.cond - C.wearDrivePerSec * speedMul * dt);
      checkVehicle(vid);
      if (v.broken) {
        stopWorkerWithMsg(wk, `[STAR 200] ${wk.name} zatrzymał kurs: awaria (${vehicleDisplayName(vid)}).`, 'bad');
        continue;
      }
      if (v.fuel <= 0) {
        stopWorkerWithMsg(wk, `[STAR 200] ${wk.name} zatrzymał kurs: brak paliwa (${vehicleDisplayName(vid)}).`, 'bad');
        continue;
      }

      const finalDist = Math.hypot(destPos.x - v.x, destPos.y - v.y);
      if (finalDist <= Math.max(4, step)) {
        v.x = destPos.x;
        v.y = destPos.y;
        if (isDropoff) {
          if (!executeShuttleDropoff(wk, vid, targetZone)) {
            stopWorkerWithMsg(wk, `[STAR 200] ${wk.name}: magazyn docelowy jest pełny!`, 'warn');
          }
        } else if (pick) {
          const taken = executeShuttlePickup(wk, vid, pick);
          if (taken <= 0) {
            stopWorkerWithMsg(wk, `[STAR 200] ${wk.name}: brak towaru do załadunku.`, 'info');
          }
        }
      } else {
        v.x += (dx / dist) * step;
        v.y += (dy / dist) * step;
      }
      continue;
    }

    if (wk.fid === null) continue;
    const w = workDefFor(vid);
    if (!w) {
      stopWorkerWithMsg(wk, `[PRACOWNIK] ${wk.name}: brak narzędzia — przerwano.`, 'warn');
      continue;
    }
    const f = LAYOUT.fields[wk.fid];
    const fs = S.fields[wk.fid];
    while (wk.tileIdx < wk.tiles.length && !tileMatches(fs.tiles[wk.tiles[wk.tileIdx]], w)) {
      wk.tileIdx++;
    }
    if (wk.tileIdx >= wk.tiles.length) {
      soundEngine.play('goal');
      stopWorkerWithMsg(wk, `[PRACOWNIK] ${wk.name} ukończył zadanie: ${wk.taskLabel}!`, 'good');
      continue;
    }

    const idx = wk.tiles[wk.tileIdx];
    const tx = f.x + (idx % f.w);
    const ty = f.y + Math.floor(idx / f.w);
    const gx = (tx + 0.5) * TS;
    const gy = (ty + 0.5) * TS;
    const dx = gx - v.x;
    const dy = gy - v.y;
    const dist = Math.hypot(dx, dy);

    const C = VEH[vehicleKindOf(vid)];
    const speedMul = Math.min(4, Math.max(1, CONFIG.TIME_SPEEDS[RT.timeIdx]));
    const sp = C.speed * C.workSpeedMul * speedMul * (1 - (C.loadSlowdown * v.load.kg) / Math.max(1, C.capKg));
    const step = sp * dt;

    if (dist > 0.5) {
      if (Math.abs(dx) > Math.abs(dy) + 0.01) v.dir = dx > 0 ? 'right' : 'left';
      else v.dir = dy > 0 ? 'down' : 'up';
    }
    v.fuel = Math.max(0, v.fuel - C.fuelDrivePerSec * speedMul * dt);
    v.cond = Math.max(0, v.cond - C.wearDrivePerSec * speedMul * dt);
    checkVehicle(vid);
    if (v.broken) {
      stopWorkerWithMsg(wk, `[PRACOWNIK] ${wk.name} zatrzymał pracę: awaria (${vehicleDisplayName(vid)}).`, 'bad');
      continue;
    }
    if (v.fuel <= 0) {
      stopWorkerWithMsg(wk, `[PRACOWNIK] ${wk.name} zatrzymał pracę: brak paliwa (${vehicleDisplayName(vid)}).`, 'bad');
      continue;
    }

    if (dist <= Math.max(2, step)) {
      v.x = gx;
      v.y = gy;
      const res = applyTileWork(vid, wk.fid, idx, true);
      wk.tileIdx++;
      if (res.stoppedReason) {
        stopWorkerWithMsg(wk, `[PRACOWNIK] ${wk.name}: ${res.stoppedReason}`, res.stopType || 'warn');
        continue;
      }
      while (wk.tileIdx < wk.tiles.length && !tileMatches(fs.tiles[wk.tiles[wk.tileIdx]], w)) {
        wk.tileIdx++;
      }
      if (wk.tileIdx >= wk.tiles.length) {
        soundEngine.play('goal');
        stopWorkerWithMsg(wk, `[PRACOWNIK] ${wk.name} ukończył zadanie: ${wk.taskLabel}!`, 'good');
      }
    } else {
      v.x += (dx / dist) * step;
      v.y += (dy / dist) * step;
    }
  }
}

function updateEffects(dt: number): void {
  const S = GAME_STATE;
  const v = AV();
  RT.animT += dt;
  RT.smokeT -= dt;
  if ((RT.moving || v.broken) && RT.smokeT <= 0) {
    RT.smokeT = v.broken ? 0.18 : v.toolDown ? 0.1 : 0.16;
    const [ox, oy] = vehicleKindOf(S.active) === 'combine' ? rotOffset(v.dir, 3.5, -3) : rotOffset(v.dir, 2.5, -4.5);
    RT.particles.push({
      x: v.x + ox,
      y: v.y + oy,
      vx: (Math.random() - 0.5) * 6,
      vy: -10 - Math.random() * 6,
      life: 0.9,
      max: 0.9,
      col: v.broken ? '#1c1a16' : '#8e8a80',
      size: 2,
    });
  }
  if (v.toolDown && RT.moving && Math.random() < 0.5) {
    const b = BEHIND[v.dir];
    const w = workDefFor(S.active);
    dust(
      v.x + b[0] * 11,
      v.y + b[1] * 11,
      w && w.task === 'harvest'
        ? '#c9b26a'
        : w && w.task === 'collect'
          ? PAL.potato
          : w && (w.task === 'mow' || w.task === 'ted')
            ? PAL.grassHi
            : PAL.soilHi,
      1,
    );
  }
  RT.particles.forEach((p) => {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
  });
  RT.particles = RT.particles.filter((p) => p.life > 0);
  RT.popups.forEach((p) => {
    p.y -= 12 * dt;
    p.t -= dt;
  });
  RT.popups = RT.popups.filter((p) => p.t > 0);
}

export function update(dt: number): void {
  const S = GAME_STATE;
  if (RT.fade > 0) RT.fade = Math.max(0, RT.fade - dt);
  const speed = CONFIG.TIME_SPEEDS[RT.timeIdx];
  if (speed === 0) {
    soundEngine.stopEngine();
    return;
  }
  advanceTime((dt * speed) / CONFIG.DAY_LENGTH);
  updateVehicle(dt);
  updateWorker(dt);
  const v = AV();
  const i = tileIndexAt(v.x, v.y);
  RT.zone = i >= 0 ? MAP.zone[i] : null;
  updateEffects(dt);
  soundEngine.updateEngine({
    active: RT.fade <= 0.2,
    vehicleId: S.active,
    moving: RT.moving,
    working: v.toolDown && RT.moving,
    broken: v.broken,
    hasFuel: v.fuel > 0,
  });
}

export function setTargetWorld(wx: number, wy: number): void {
  const tx = Math.floor(wx / TS);
  const ty = Math.floor(wy / TS);
  if (!GAME_STATE.przetworniaOdblokowana && tx < CONFIG.PGR_BORDER_X && ty >= CONFIG.SECTOR_Y_BORDER) {
    const fromEast = AV().x >= CONFIG.PGR_BORDER_X * TS;
    RT.target = fromEast ? { x: 65.5 * TS, y: 59.5 * TS } : { x: 30.5 * TS, y: 43 * TS };
    RT.stuckT = 0;
    throttledLog(
      'etap4_locked',
      'Brama do Strefy Przemysłowej (Etap IV) jest zamknięta — wykup za 120 000 PLN po odblokowaniu Etapu III.',
      'warn',
      2,
    );
    return;
  }
  if (!GAME_STATE.pgrOdblokowany && tx >= CONFIG.PGR_BORDER_X) {
    RT.target = { x: 63 * TS, y: 29.5 * TS };
    RT.stuckT = 0;
    throttledLog('pgr_locked', 'Brama do Sektora PGR jest zamknięta — jedź pod szlaban (wykup 25 000 PLN).', 'warn', 2);
    return;
  }
  if (!GAME_STATE.bazaHodowlanaOdblokowana && tx >= CONFIG.PGR_BORDER_X && ty >= CONFIG.SECTOR_Y_BORDER) {
    RT.target = { x: 84.5 * TS, y: 43 * TS };
    RT.stuckT = 0;
    throttledLog(
      'baza_locked',
      'Brama do Bazy Hodowlanej PGR jest zamknięta — jedź pod szlaban (wykup 45 000 PLN).',
      'warn',
      2,
    );
    return;
  }
  const i = tileIndexAt(wx, wy);
  if (i < 0) return;
  const b = MAP.building[i];
  if (b) {
    const zb = b.zone ? b : LAYOUT.buildings.find((o) => o.id === b.zoneRef);
    if (zb && zb.zone) RT.target = { x: (zb.zone.x + zb.zone.w / 2) * TS, y: (zb.zone.y + 0.5) * TS };
    return;
  }
  if (MAP.tile[i] === 5 || MAP.tile[i] === 6) return;
  RT.camFocus = null;
  RT.target = { x: wx, y: wy };
  RT.stuckT = 0;
}

/* ---------- zapis / odczyt ---------- */
export function saveGame(silent: boolean): void {
  try {
    localStorage.setItem(CONFIG.SAVE_KEY, JSON.stringify(GAME_STATE));
    if (!silent) logMsg('Gra zapisana.', 'good');
  } catch {
    if (!silent) logMsg('Zapis niedostępny — przeglądarka blokuje localStorage w tym oknie.', 'warn');
  }
}

export function hasSave(): boolean {
  try {
    return !!localStorage.getItem(CONFIG.SAVE_KEY);
  } catch {
    return false;
  }
}

function isValidSaveData(d: unknown): d is Partial<GameState> {
  if (!d || typeof d !== 'object') return false;
  const obj = d as Partial<GameState>;
  if (typeof obj.version !== 'number' || !Number.isFinite(obj.version) || obj.version < 3 || obj.version > 13) {
    return false;
  }
  if (typeof obj.day !== 'number' || !Number.isFinite(obj.day) || obj.day < 1) return false;
  if (typeof obj.cash !== 'number' || !Number.isFinite(obj.cash)) return false;
  if (!obj.vehicles || typeof obj.vehicles !== 'object') return false;
  if (
    !Array.isArray(obj.fields) ||
    (obj.fields.length !== 6 &&
      obj.fields.length !== 9 &&
      obj.fields.length !== 11 &&
      obj.fields.length !== LAYOUT.fields.length)
  ) {
    return false;
  }
  return true;
}

export function loadGame(): void {
  try {
    const raw = localStorage.getItem(CONFIG.SAVE_KEY);
    if (!raw) {
      logMsg('Nie ma jeszcze żadnego zapisu.', 'warn');
      return;
    }
    const d = JSON.parse(raw) as unknown;
    if (!isValidSaveData(d)) {
      throw new Error('bad');
    }
    const migrated = migrateState(d);
    setGameState(migrated);
    resetRuntime();
    logMsg(`Wczytano zapis z dnia ${migrated.day}.`, 'good');
  } catch {
    logMsg('Nie udało się wczytać zapisu.', 'warn');
  }
}

export function exportSaveToFile(): void {
  try {
    const json = JSON.stringify(GAME_STATE, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'gospodarstwo_1995_save.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    soundEngine.play('buy');
    logMsg('Wyeksportowano kopię zapisu do pliku gospodarstwo_1995_save.json.', 'good');
  } catch {
    soundEngine.play('error');
    logMsg('Nie udało się wyeksportować pliku zapisu.', 'bad');
  }
}

export function importSaveFromJson(rawText: string): boolean {
  try {
    const parsed = JSON.parse(rawText) as unknown;
    if (!isValidSaveData(parsed)) {
      throw new Error('Nieprawidłowa struktura pliku zapisu');
    }
    const migrated = migrateState(parsed);
    setGameState(migrated);
    resetRuntime();
    saveGame(true);
    RT.hudT = 0;
    RT.miniT = 0;
    RT.ctxSig = '';
    RT.logDirty = true;
    soundEngine.play('goal');
    logMsg(
      `Zaimportowano zapis z pliku (Dzień ${migrated.day}, Rok ${migrated.rok}, Kasa: ${fmtMoney(migrated.cash)}).`,
      'good',
    );
    return true;
  } catch {
    soundEngine.play('error');
    logMsg('Błąd importu: wybrany plik JSON jest uszkodzony lub nie jest zapisem Gospodarstwa 1995.', 'bad');
    return false;
  }
}

export function newGame(): void {
  const fresh = createNewState();
  setGameState(fresh);
  resetRuntime();
  fresh.contractOffer = createRandomOffer(totalGameDays(fresh));
  refreshSeasonalOffers(true);
  logMsg(
    'Wiosna 1995. Pole I (na prawo od podwórza) jest zaorane, siewnik podczepiony, w worku 50 porcji ziarna. Wjedź na pole i wciśnij spację.',
    'good',
  );
  logMsg(
    'Po żniwach zostaje pokos słomy (prasuj na ściółkę albo zaorz +10% plonu). Na południu czeka łąka na siano dla krów (kosiarka → przetrząsarka → prasa).',
  );
  logMsg(
    'Chlewnia hoduje tuczniki (ziemniaki + pszenica + słoma), a Obora krowy mleczne (siano + pszenica + słoma, odbiór mleka rano o 06:00).',
  );
  logMsg(
    'Przy Skupie działa tablica z fuchami od sąsiadów, Bank Spółdzielczy i sklep Agroma. Rano o 07:00 nadaje Radio Rolnicze.',
  );
  logMsg('Czas: P – pauza, + / − – tempo. Gdy uprawa rośnie, przyspiesz do 8× albo prześpij noc.');
}

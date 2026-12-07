import { ANIMAL_PRODUCTS, CONFIG, CROPS, EQUIP, LAYOUT, ST, TS, VEH } from './config';
import type {
  AnimalProductId,
  CropId,
  DailyFinanceEntry,
  EquipmentId,
  GameState,
  RuntimeState,
  SeasonId,
  ShuttleRoute,
  ShuttleSourceFilter,
  VehicleId,
  VehicleKind,
  VehicleState,
  WorkDef,
  WorkerState,
} from './types';
import { round2 } from './utils';

export let GAME_STATE: GameState;

export function inferVehicleKind(vid: VehicleId): VehicleKind {
  if (vid.startsWith('ursus360')) return 'ursus360';
  if (vid.startsWith('combine')) return 'combine';
  if (vid.startsWith('star200')) return 'star200';
  return 'tractor';
}

export function vehicleKindOf(vid: VehicleId, state: GameState = GAME_STATE): VehicleKind {
  return state.vehicles[vid]?.kind || inferVehicleKind(vid);
}

export function makeVehicle(
  kind: VehicleKind,
  owned: boolean,
  tile: { x: number; y: number },
  implement: EquipmentId | null,
): VehicleState {
  return {
    kind,
    owned,
    x: (tile.x + 0.5) * TS,
    y: (tile.y + 0.5) * TS,
    dir: 'down',
    fuel: VEH[kind].tankL,
    cond: 100,
    broken: false,
    toolDown: false,
    implement: implement || null,
    seedCrop: kind === 'tractor' || kind === 'ursus360' ? 'wheat' : undefined,
    load: { crop: null, kg: 0 },
  };
}

export function absDayFromCalendar(rok: number, pora: SeasonId, dzien: number): number {
  const idx = Math.max(0, CONFIG.SEASONS_ORDER.indexOf(pora));
  return ((Math.max(1, rok) - 1) * CONFIG.SEASONS_ORDER.length + idx) * CONFIG.DAYS_PER_SEASON + Math.max(1, dzien);
}

export function calendarFromAbsDay(absDay: number): { rok: number; poraRoku: SeasonId; dzienPory: number } {
  const zero = Math.max(0, Math.floor(absDay) - 1);
  const perYear = CONFIG.DAYS_PER_SEASON * CONFIG.SEASONS_ORDER.length;
  const rok = Math.floor(zero / perYear) + 1;
  const rem = zero % perYear;
  const sIdx = Math.floor(rem / CONFIG.DAYS_PER_SEASON);
  const poraRoku = CONFIG.SEASONS_ORDER[sIdx] || 'wiosna';
  const dzienPory = (rem % CONFIG.DAYS_PER_SEASON) + 1;
  return { rok, poraRoku, dzienPory };
}

export function makeDailyFinanceEntry(
  day: number,
  rok: number,
  poraRoku: SeasonId,
  dzienPory: number,
): DailyFinanceEntry {
  return {
    day,
    rok,
    poraRoku,
    dzienPory,
    income: 0,
    expense: 0,
    incCrops: 0,
    incMilk: 0,
    incProcessed: 0,
    incContracts: 0,
    expFuelRepair: 0,
    expPurchases: 0,
    expWages: 0,
    expLoan: 0,
  };
}

export function createNewState(): GameState {
  const prices = {} as Record<CropId, number>;
  const prevPrices = {} as Record<CropId, number>;
  for (const k in CROPS) {
    const cid = k as CropId;
    prices[cid] = round2(CROPS[cid].basePrice * (0.95 + Math.random() * 0.1));
    prevPrices[cid] = prices[cid];
  }
  const animalPrices = {} as Record<AnimalProductId, number>;
  const prevAnimalPrices = {} as Record<AnimalProductId, number>;
  for (const k in ANIMAL_PRODUCTS) {
    const pid = k as AnimalProductId;
    animalPrices[pid] = round2(ANIMAL_PRODUCTS[pid].basePrice * (0.95 + Math.random() * 0.1));
    prevAnimalPrices[pid] = animalPrices[pid];
  }
  return {
    version: 13,
    day: 1,
    dayTime: 1 / CONFIG.DAY_HOURS,
    rok: 1,
    poraRoku: 'wiosna',
    dzienPory: 1,
    weather: 'sunny',
    cash: CONFIG.START_CASH,
    energia: 100,
    kawaDzis: false,
    active: 'tractor',
    vehicles: {
      tractor: makeVehicle('tractor', true, LAYOUT.tractorStart, 'seeder'),
      ursus360: makeVehicle('ursus360', false, LAYOUT.ursusPark, null),
      combine: makeVehicle('combine', false, LAYOUT.combinePark, null),
      star200: makeVehicle('star200', false, LAYOUT.indPark, null),
    },
    equipment: {
      plow: 1,
      seeder: 1,
      trailer: 1,
      planter: 0,
      digger: 0,
      baler: 0,
      spreader: 0,
      mower: 0,
      tedder: 0,
      beet_harvester: 0,
      forage_harvester: 0,
    },
    pgrOdblokowany: false,
    bazaHodowlanaOdblokowana: false,
    przetworniaOdblokowana: false,
    dairyKeepMilk: false,
    worker: {
      hired: false,
      name: CONFIG.WORKER_NAME,
      dailyWage: CONFIG.WORKER_DAILY_WAGE,
      active: false,
      vehicleId: null,
      fid: null,
      tiles: [],
      tileIdx: 0,
      taskLabel: '',
    },
    worker2: {
      hired: false,
      name: CONFIG.WORKER2_NAME,
      dailyWage: CONFIG.WORKER2_DAILY_WAGE,
      active: false,
      vehicleId: null,
      fid: null,
      tiles: [],
      tileIdx: 0,
      taskLabel: '',
    },
    seeds: { wheat: 50, potato: 0, rapeseed: 0, beet: 0, corn: 0 },
    barn: { wheat: 0, potato: 0, rapeseed: 0, beet: 0, corn: 0 },
    straw: 0,
    hay: 0,
    manure: 0,
    manurePgr: 0,
    products: { eggs: 0, milk: 0 },
    plants: {
      mill: { input: 0, output: 0, costAcc: 0 },
      dairy: { input: 0, output: 0, costAcc: 0 },
      distillery: { input: 0, output: 0, costAcc: 0 },
      oilmill: { input: 0, output: 0, costAcc: 0 },
    },
    prices,
    prevPrices,
    animalPrices,
    prevAnimalPrices,
    livestock: {
      coop: { unlocked: true, count: 0, feed: 0, pending: 0 },
      pigsty: {
        unlocked: false,
        count: 0,
        feed: 0,
        feed2: 0,
        cornFeed: 0,
        bedding: 0,
        pending: 0,
        pigWeights: [],
      },
      cowshed: {
        unlocked: false,
        count: 0,
        feed: 0,
        feed2: 0,
        cornFeed: 0,
        beetFeed: 0,
        bedding: 0,
        pending: 0,
      },
      pigsty_pgr: {
        unlocked: false,
        count: 0,
        feed: 0,
        feed2: 0,
        cornFeed: 0,
        bedding: 0,
        pending: 0,
        pigWeights: [],
      },
      cowshed_pgr: {
        unlocked: false,
        count: 0,
        feed: 0,
        feed2: 0,
        cornFeed: 0,
        beetFeed: 0,
        bedding: 0,
        pending: 0,
      },
    },
    fields: LAYOUT.fields.map((f) => ({
      owned: !f.pgr && !f.baza && f.price === 0,
      lastCrop: null,
      repeatCount: 0,
      tiles: Array.from({ length: f.w * f.h }, () => ({
        s: f.kind === 'meadow' ? ST.GRASS_READY : f.start === 'plowed' ? ST.PLOWED : ST.FALLOW,
        c: null,
        g: f.kind === 'meadow' ? 1 : 0,
      })),
    })),
    services: [],
    contract: null,
    contractOffer: null,
    nextContractAt: 1 + 1 / CONFIG.DAY_HOURS,
    seasonalContract: null,
    seasonalOffers: [],
    seasonalOfferStamp: '',
    radioEvents: [],
    lastRadioDay: 0,
    loan: null,
    lastMidnightIdx: 0,
    historiaFinansowa: [makeDailyFinanceEntry(1, 1, 'wiosna', 1)],
    starShuttle: { route: 'auto', source: 'auto', workerSlot: 1 },
    stats: { earned: 0, harvestedKg: 0 },
    flags: { warn: {}, goals: {} },
    log: [],
  };
}

export function migrateState(raw: Partial<GameState>): GameState {
  const fresh = createNewState();
  const mergedVehicles: Record<string, VehicleState> = { ...fresh.vehicles };
  if (raw.vehicles) {
    const allKeys = new Set([...Object.keys(fresh.vehicles), ...Object.keys(raw.vehicles)]);
    for (const vid of allKeys) {
      const rv = raw.vehicles[vid];
      if (!rv) continue;
      const kind: VehicleKind = rv.kind || inferVehicleKind(vid);
      const fallback = fresh.vehicles[vid] || makeVehicle(kind, false, LAYOUT.tractorStart, null);
      mergedVehicles[vid] = {
        ...fallback,
        ...rv,
        kind,
        load: rv.load
          ? {
              crop: rv.load.crop ?? null,
              kg: rv.load.kg ?? 0,
              forContract: Boolean(rv.load.forContract),
            }
          : { crop: null, kg: 0 },
      };
    }
  }

  const mergedEquipment: Record<string, number> = { ...fresh.equipment };
  if (raw.equipment) {
    for (const key of Object.keys(mergedEquipment)) {
      const val = (raw.equipment as Record<string, unknown>)[key];
      if (typeof val === 'number') mergedEquipment[key] = Math.max(0, Math.floor(val));
      else if (typeof val === 'boolean') mergedEquipment[key] = val ? 1 : 0;
    }
  }

  const pgrUnlocked = Boolean(raw.pgrOdblokowany);
  const bazaUnlocked = Boolean(raw.bazaHodowlanaOdblokowana) && pgrUnlocked;
  const przetworniaUnlocked = Boolean(raw.przetworniaOdblokowana) && bazaUnlocked;
  const mergedFields = fresh.fields.map((df, fi) => {
    const fDef = LAYOUT.fields[fi];
    const isBaza = Boolean(fDef?.baza);
    const isPgr = Boolean(fDef?.pgr);
    const rf = raw.fields && raw.fields[fi];
    const owned = isBaza ? bazaUnlocked : isPgr ? pgrUnlocked : rf ? Boolean(rf.owned) : fDef.price === 0;
    if (!rf) {
      return { ...df, owned };
    }
    return {
      owned,
      lastCrop: rf.lastCrop ?? null,
      repeatCount: typeof rf.repeatCount === 'number' ? rf.repeatCount : 0,
      tiles: Array.isArray(rf.tiles) && rf.tiles.length === df.tiles.length ? rf.tiles : df.tiles,
    };
  });

  const day = typeof raw.day === 'number' ? raw.day : fresh.day;
  const dayTime = typeof raw.dayTime === 'number' ? raw.dayTime : fresh.dayTime;
  const calFallback = calendarFromAbsDay(day);
  const rok = typeof raw.rok === 'number' && raw.rok >= 1 ? raw.rok : calFallback.rok;
  const poraRoku =
    raw.poraRoku && CONFIG.SEASONS_ORDER.includes(raw.poraRoku) ? raw.poraRoku : calFallback.poraRoku;
  const dzienPory =
    typeof raw.dzienPory === 'number' && raw.dzienPory >= 1 && raw.dzienPory <= CONFIG.DAYS_PER_SEASON
      ? raw.dzienPory
      : calFallback.dzienPory;

  const rawPig = raw.livestock?.pigsty;
  const pigCount = rawPig?.count ?? 0;
  const pigWeights = Array.isArray(rawPig?.pigWeights)
    ? rawPig.pigWeights.slice(0, pigCount)
    : Array.from({ length: pigCount }, () => CONFIG.PIG_START_KG);

  const rawPigPgr = raw.livestock?.pigsty_pgr;
  const pigPgrCount = rawPigPgr?.count ?? 0;
  const pigPgrWeights = Array.isArray(rawPigPgr?.pigWeights)
    ? rawPigPgr.pigWeights.slice(0, pigPgrCount)
    : Array.from({ length: pigPgrCount }, () => CONFIG.PIG_START_KG);

  const validRoutes: ShuttleRoute[] = [
    'auto',
    'wheat_mill',
    'potato_distillery',
    'rapeseed_oilmill',
    'milk_dairy',
    'export_products',
  ];
  const validSources: ShuttleSourceFilter[] = ['auto', 'barn', 'cowshed', 'cowshed_pgr'];
  const rawHist: Partial<DailyFinanceEntry>[] = Array.isArray(raw.historiaFinansowa) ? raw.historiaFinansowa : [];
  const normHist: DailyFinanceEntry[] = rawHist
    .filter((e): e is DailyFinanceEntry => Boolean(e && typeof e.day === 'number'))
    .map((e) => {
      const eDay = Math.max(1, Math.round(e.day!));
      const cal = calendarFromAbsDay(eDay);
      return {
        day: eDay,
        rok: typeof e.rok === 'number' ? e.rok : cal.rok,
        poraRoku: e.poraRoku && CONFIG.SEASONS_ORDER.includes(e.poraRoku) ? e.poraRoku : cal.poraRoku,
        dzienPory: typeof e.dzienPory === 'number' ? e.dzienPory : cal.dzienPory,
        income: typeof e.income === 'number' ? round2(e.income) : 0,
        expense: typeof e.expense === 'number' ? round2(e.expense) : 0,
        incCrops: typeof e.incCrops === 'number' ? round2(e.incCrops) : 0,
        incMilk: typeof e.incMilk === 'number' ? round2(e.incMilk) : 0,
        incProcessed: typeof e.incProcessed === 'number' ? round2(e.incProcessed) : 0,
        incContracts: typeof e.incContracts === 'number' ? round2(e.incContracts) : 0,
        expFuelRepair: typeof e.expFuelRepair === 'number' ? round2(e.expFuelRepair) : 0,
        expPurchases: typeof e.expPurchases === 'number' ? round2(e.expPurchases) : 0,
        expWages: typeof e.expWages === 'number' ? round2(e.expWages) : 0,
        expLoan: typeof e.expLoan === 'number' ? round2(e.expLoan) : 0,
      };
    })
    .slice(-7);
  if (!normHist.length) {
    normHist.push(makeDailyFinanceEntry(day, rok, poraRoku, dzienPory));
  }

  const merged: GameState = {
    ...fresh,
    ...(raw as GameState),
    version: 13,
    rok,
    poraRoku,
    dzienPory,
    historiaFinansowa: normHist,
    starShuttle: {
      route: raw.starShuttle?.route && validRoutes.includes(raw.starShuttle.route) ? raw.starShuttle.route : 'auto',
      source: raw.starShuttle?.source && validSources.includes(raw.starShuttle.source) ? raw.starShuttle.source : 'auto',
      workerSlot: raw.starShuttle?.workerSlot === 2 ? 2 : 1,
    },
    weather: raw.weather === 'rain' || raw.weather === 'snow' || raw.weather === 'sunny' ? raw.weather : 'sunny',
    energia: typeof raw.energia === 'number' ? Math.max(0, Math.min(100, raw.energia)) : 100,
    kawaDzis: Boolean(raw.kawaDzis),
    seeds: { ...fresh.seeds, ...(raw.seeds || {}) },
    barn: { ...fresh.barn, ...(raw.barn || {}) },
    prices: { ...fresh.prices, ...(raw.prices || {}) },
    prevPrices: { ...fresh.prevPrices, ...(raw.prevPrices || raw.prices || {}) },
    straw: typeof raw.straw === 'number' ? raw.straw : 0,
    hay: typeof raw.hay === 'number' ? raw.hay : 0,
    manure: typeof raw.manure === 'number' ? raw.manure : 0,
    manurePgr: typeof raw.manurePgr === 'number' ? raw.manurePgr : 0,
    vehicles: mergedVehicles,
    equipment: mergedEquipment,
    pgrOdblokowany: pgrUnlocked,
    bazaHodowlanaOdblokowana: bazaUnlocked,
    przetworniaOdblokowana: przetworniaUnlocked,
    dairyKeepMilk: Boolean(raw.dairyKeepMilk),
    worker: {
      ...fresh.worker,
      ...(raw.worker || {}),
      tiles: Array.isArray(raw.worker?.tiles) ? raw.worker.tiles : [],
    },
    worker2: {
      ...fresh.worker2,
      ...(raw.worker2 || {}),
      tiles: Array.isArray(raw.worker2?.tiles) ? raw.worker2.tiles : [],
    },
    fields: mergedFields,
    products: {
      eggs: raw.products?.eggs ?? 0,
      milk: raw.products?.milk ?? 0,
    },
    plants: {
      mill: {
        input: raw.plants?.mill?.input ?? 0,
        output: raw.plants?.mill?.output ?? 0,
        costAcc: raw.plants?.mill?.costAcc ?? 0,
      },
      dairy: {
        input: raw.plants?.dairy?.input ?? 0,
        output: raw.plants?.dairy?.output ?? 0,
        costAcc: raw.plants?.dairy?.costAcc ?? 0,
      },
      distillery: {
        input: raw.plants?.distillery?.input ?? 0,
        output: raw.plants?.distillery?.output ?? 0,
        costAcc: raw.plants?.distillery?.costAcc ?? 0,
      },
      oilmill: {
        input: raw.plants?.oilmill?.input ?? 0,
        output: raw.plants?.oilmill?.output ?? 0,
        costAcc: raw.plants?.oilmill?.costAcc ?? 0,
      },
    },
    animalPrices: {
      eggs: raw.animalPrices?.eggs ?? fresh.animalPrices.eggs,
      milk: raw.animalPrices?.milk ?? fresh.animalPrices.milk,
    },
    prevAnimalPrices: {
      eggs: raw.prevAnimalPrices?.eggs ?? raw.animalPrices?.eggs ?? fresh.prevAnimalPrices.eggs,
      milk: raw.prevAnimalPrices?.milk ?? raw.animalPrices?.milk ?? fresh.prevAnimalPrices.milk,
    },
    livestock: {
      coop: {
        unlocked: raw.livestock?.coop?.unlocked ?? true,
        count: raw.livestock?.coop?.count ?? 0,
        feed: raw.livestock?.coop?.feed ?? 0,
        pending: raw.livestock?.coop?.pending ?? 0,
      },
      pigsty: {
        unlocked: pigWeights.length > 0 ? true : (rawPig?.unlocked ?? false),
        count: pigWeights.length,
        feed: rawPig?.feed ?? 0,
        feed2: rawPig?.feed2 ?? 0,
        cornFeed: rawPig?.cornFeed ?? 0,
        bedding: rawPig?.bedding ?? 0,
        pending: rawPig?.pending ?? 0,
        pigWeights,
      },
      cowshed: {
        unlocked: raw.livestock?.cowshed?.unlocked ?? false,
        count: raw.livestock?.cowshed?.count ?? 0,
        feed: raw.livestock?.cowshed?.feed ?? 0,
        feed2: raw.livestock?.cowshed?.feed2 ?? 0,
        cornFeed: raw.livestock?.cowshed?.cornFeed ?? 0,
        beetFeed: raw.livestock?.cowshed?.beetFeed ?? 0,
        bedding: raw.livestock?.cowshed?.bedding ?? 0,
        pending: raw.livestock?.cowshed?.pending ?? 0,
      },
      pigsty_pgr: {
        unlocked: bazaUnlocked ? (rawPigPgr?.unlocked ?? true) : false,
        count: pigPgrWeights.length,
        feed: rawPigPgr?.feed ?? 0,
        feed2: rawPigPgr?.feed2 ?? 0,
        cornFeed: rawPigPgr?.cornFeed ?? 0,
        bedding: rawPigPgr?.bedding ?? 0,
        pending: rawPigPgr?.pending ?? 0,
        pigWeights: pigPgrWeights,
      },
      cowshed_pgr: {
        unlocked: bazaUnlocked ? (raw.livestock?.cowshed_pgr?.unlocked ?? true) : false,
        count: raw.livestock?.cowshed_pgr?.count ?? 0,
        feed: raw.livestock?.cowshed_pgr?.feed ?? 0,
        feed2: raw.livestock?.cowshed_pgr?.feed2 ?? 0,
        cornFeed: raw.livestock?.cowshed_pgr?.cornFeed ?? 0,
        beetFeed: raw.livestock?.cowshed_pgr?.beetFeed ?? 0,
        bedding: raw.livestock?.cowshed_pgr?.bedding ?? 0,
        pending: raw.livestock?.cowshed_pgr?.pending ?? 0,
      },
    },
    contract: raw.contract ?? null,
    contractOffer: raw.contractOffer ?? null,
    nextContractAt: typeof raw.nextContractAt === 'number' ? raw.nextContractAt : day + dayTime,
    seasonalContract: raw.seasonalContract ?? null,
    seasonalOffers: Array.isArray(raw.seasonalOffers) ? raw.seasonalOffers : [],
    seasonalOfferStamp: typeof raw.seasonalOfferStamp === 'string' ? raw.seasonalOfferStamp : '',
    radioEvents: Array.isArray(raw.radioEvents) ? raw.radioEvents : [],
    lastRadioDay: typeof raw.lastRadioDay === 'number' ? raw.lastRadioDay : day,
    loan: raw.loan ?? null,
    lastMidnightIdx:
      typeof raw.lastMidnightIdx === 'number'
        ? raw.lastMidnightIdx
        : Math.floor(day - 1 + CONFIG.DAY_START_HOUR / CONFIG.DAY_HOURS + dayTime),
    flags: {
      warn: raw.flags?.warn ?? {},
      goals: raw.flags?.goals ?? {},
    },
  };
  const workerUsing = (vid: VehicleId) =>
    Boolean(
      (merged.worker.active && merged.worker.vehicleId === vid) ||
        (merged.worker2.active && merged.worker2.vehicleId === vid),
    );
  if (!merged.vehicles[merged.active]?.owned || workerUsing(merged.active)) {
    const first = Object.keys(merged.vehicles).find((id) => merged.vehicles[id]?.owned && !workerUsing(id));
    merged.active = first || 'tractor';
  }
  return merged;
}

export const RT: RuntimeState = {
  keys: new Set<string>(),
  touchDir: null,
  target: null,
  stuckT: 0,
  moving: false,
  animT: 0,
  smokeT: 0,
  zone: null,
  lastWorkKey: -1,
  sessionKg: 0,
  sessionTiles: 0,
  particles: [],
  popups: [],
  fade: 0,
  fadeText: '',
  hudT: 0,
  miniT: 0,
  ctxSig: '',
  logDirty: true,
  throttle: {},
  timeIdx: 1,
  shopTab: 'skup',
  cam: { x: 0, y: 0 },
  camInit: false,
  camFocus: null,
};

export function setGameState(next: GameState): void {
  GAME_STATE = next;
}

export function resetRuntime(): void {
  RT.target = null;
  RT.particles = [];
  RT.popups = [];
  RT.lastWorkKey = -1;
  RT.sessionKg = 0;
  RT.sessionTiles = 0;
  RT.ctxSig = '';
  RT.logDirty = true;
  RT.shopTab = 'skup';
  RT.camInit = false;
  RT.camFocus = null;
}

/* ---------- Uogólnione helpery pojazdów, floty i pracownika ---------- */
export function isTractor(vid: VehicleId): boolean {
  const k = vehicleKindOf(vid);
  return k === 'tractor' || k === 'ursus360';
}

export function isTruck(vid: VehicleId): boolean {
  return vehicleKindOf(vid) === 'star200';
}

export function hasCargoBed(vid: VehicleId): boolean {
  return isTruck(vid) || (isTractor(vid) && GAME_STATE.vehicles[vid]?.implement === 'trailer');
}

export function getVehicleIds(): VehicleId[] {
  return Object.keys(GAME_STATE.vehicles);
}

export function getOwnedVehicleIds(): VehicleId[] {
  return getVehicleIds().filter((id) => GAME_STATE.vehicles[id]?.owned);
}

export function getWorkers(): WorkerState[] {
  return [GAME_STATE.worker, GAME_STATE.worker2];
}

export function getWorkerForVehicle(vid: VehicleId): WorkerState | undefined {
  return getWorkers().find((w) => w.active && w.vehicleId === vid);
}

export function isVehicleDrivenByWorker(vid: VehicleId): boolean {
  return Boolean(getWorkerForVehicle(vid));
}

export function getControllableVehicleIds(): VehicleId[] {
  return getOwnedVehicleIds().filter((id) => !isVehicleDrivenByWorker(id));
}

export function vehicleCountByKind(kind: VehicleKind): number {
  return getOwnedVehicleIds().filter((id) => vehicleKindOf(id) === kind).length;
}

export function vehicleDisplayName(vid: VehicleId): string {
  const kind = vehicleKindOf(vid);
  const base = VEH[kind].name;
  const sameOwned = getOwnedVehicleIds().filter((id) => vehicleKindOf(id) === kind);
  if (sameOwned.length <= 1) return base;
  const idx = sameOwned.indexOf(vid);
  return `${base} #${idx + 1}`;
}

export function nextVehicleId(kind: VehicleKind): VehicleId {
  const baseOwned = GAME_STATE.vehicles[kind]?.owned;
  if (!baseOwned) return kind;
  let n = 2;
  while (GAME_STATE.vehicles[`${kind}_${n}`]?.owned) n++;
  return `${kind}_${n}`;
}

export function totalGameDays(s: GameState = GAME_STATE): number {
  return s.day + s.dayTime;
}

export function midnightIndex(s: GameState = GAME_STATE): number {
  return Math.floor(s.day - 1 + CONFIG.DAY_START_HOUR / CONFIG.DAY_HOURS + s.dayTime);
}

export function isEquipmentLoanedOut(id: EquipmentId): boolean {
  const c = GAME_STATE.contract;
  return Boolean(c && c.kind === 'loan_equip' && c.equipId === id);
}

export function equipmentOwnedCount(id: EquipmentId): number {
  return GAME_STATE.equipment[id] || 0;
}

export function equipmentAttachedCount(id: EquipmentId): number {
  return getOwnedVehicleIds().filter((vid) => isTractor(vid) && GAME_STATE.vehicles[vid]?.implement === id).length;
}

export function equipmentLoanedCount(id: EquipmentId): number {
  return isEquipmentLoanedOut(id) ? 1 : 0;
}

export function equipmentFreeCount(id: EquipmentId): number {
  return Math.max(0, equipmentOwnedCount(id) - equipmentAttachedCount(id) - equipmentLoanedCount(id));
}

export function isImplementAttached(id: EquipmentId): boolean {
  return equipmentAttachedCount(id) > 0;
}

export function AV(): VehicleState {
  return GAME_STATE.vehicles[GAME_STATE.active];
}

export function workDefFor(vid: VehicleId): WorkDef | null {
  if (vehicleKindOf(vid) === 'combine') return CONFIG.COMBINE_WORK;
  const v = GAME_STATE.vehicles[vid];
  return v?.implement ? EQUIP[v.implement] || null : null;
}

export function capOf(vid: VehicleId): number {
  const kind = vehicleKindOf(vid);
  if (kind === 'combine') return VEH.combine.capKg;
  if (kind === 'star200') return VEH.star200.capKg;
  const v = GAME_STATE.vehicles[vid];
  if (!v) return 0;
  if (v.implement === 'trailer') return VEH[kind].capKg;
  if (v.implement === 'spreader') return CONFIG.SPREADER_CAP_KG;
  if (v.implement === 'beet_harvester') return CONFIG.BEET_HARVESTER_CAP_KG;
  if (v.implement === 'forage_harvester') return CONFIG.FORAGE_HARVESTER_CAP_KG;
  return 0;
}

export function nearestSwitchableVehicleId(): VehicleId | null {
  const S = GAME_STATE;
  const v = AV();
  let best: VehicleId | null = null;
  let bestDist = Infinity;
  for (const id of getControllableVehicleIds()) {
    if (id === S.active) continue;
    const o = S.vehicles[id];
    const d = Math.hypot(o.x - v.x, o.y - v.y);
    if (d <= CONFIG.SWITCH_DIST && d < bestDist) {
      bestDist = d;
      best = id;
    }
  }
  return best;
}

export function otherVehicleId(): VehicleId {
  const S = GAME_STATE;
  const list = getControllableVehicleIds();
  if (list.length > 1) {
    const cur = Math.max(0, list.indexOf(S.active));
    return list[(cur + 1) % list.length];
  }
  return S.active;
}

export function canSwitchVehicle(): boolean {
  return getControllableVehicleIds().length > 1;
}

export function pigReadyCount(s: GameState = GAME_STATE, id: 'pigsty' | 'pigsty_pgr' = 'pigsty'): number {
  const st = s.livestock[id];
  if (!st || !Array.isArray(st.pigWeights)) return 0;
  return st.pigWeights.filter((w) => w >= CONFIG.PIG_TARGET_KG).length;
}

export function pigAvgWeight(s: GameState = GAME_STATE, id: 'pigsty' | 'pigsty_pgr' = 'pigsty'): number {
  const st = s.livestock[id];
  if (!st || !Array.isArray(st.pigWeights) || st.pigWeights.length === 0) return 0;
  return Math.round(st.pigWeights.reduce((a, b) => a + b, 0) / st.pigWeights.length);
}

GAME_STATE = createNewState();


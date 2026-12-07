export type Direction = 'up' | 'right' | 'down' | 'left';

export type SeasonId = 'wiosna' | 'lato' | 'jesien' | 'zima';
export type WeatherId = 'sunny' | 'rain' | 'snow';

export type VehicleKind = 'tractor' | 'ursus360' | 'combine' | 'star200';
export type VehicleId = string;
export type EquipmentId =
  | 'plow'
  | 'seeder'
  | 'trailer'
  | 'planter'
  | 'digger'
  | 'baler'
  | 'spreader'
  | 'mower'
  | 'tedder'
  | 'beet_harvester'
  | 'forage_harvester'
  | (string & {});
export type CropId = 'wheat' | 'potato' | 'rapeseed' | 'beet' | 'corn';
export type ProcessedProductId = 'flour' | 'cheese' | 'starch' | 'oil';
export type PlantId = 'mill' | 'dairy' | 'distillery' | 'oilmill';
export type CargoId = CropId | 'straw' | 'manure' | 'hay' | 'pigs' | 'milk' | ProcessedProductId;
export type AnimalProductId = 'eggs' | 'milk';
export type LivestockId = 'coop' | 'pigsty' | 'cowshed' | 'pigsty_pgr' | 'cowshed_pgr';
export type ServiceKind =
  | 'harvest_wheat'
  | 'harvest_rapeseed'
  | 'harvest_corn'
  | 'harvest_potato'
  | 'plant_potato'
  | 'bale_straw'
  | 'bale_hay';
export type LogType = 'info' | 'good' | 'warn' | 'bad' | 'radio';

export type ContractKind = 'transport' | 'fieldwork' | 'loan_equip' | 'urgent' | 'snow_plow';

export interface ContractOffer {
  id: string;
  kind: ContractKind;
  title: string;
  desc: string;
  reward: number;
  durationDays: number;
  expiresAt: number;
  crop?: CropId | 'straw' | 'hay' | 'eggs' | 'milk';
  targetQty?: number;
  equipId?: EquipmentId;
  fid?: number;
  task?: 'plow' | 'bale';
  tiles?: number[];
  roadTiles?: number[];
}

export interface ActiveContract extends ContractOffer {
  acceptedAt: number;
  deadlineAt: number;
  progress: number;
  pickupLeft: number;
  completed?: boolean;
}

export type SeasonalContractGoods = CropId | ProcessedProductId;

export interface SeasonalContractOffer {
  id: string;
  title: string;
  desc: string;
  item: SeasonalContractGoods;
  targetQty: number;
  unitPrice: number;
  totalValue: number;
  penalty: number;
  deadlineSeason: SeasonId;
  deadlineYear: number;
  deadlineAbsDay: number;
}

export interface SeasonalContract extends SeasonalContractOffer {
  acceptedAt: number;
  deliveredQty: number;
}

export type RadioEventKind =
  | 'wheat_boom'
  | 'wheat_bust'
  | 'potato_boom'
  | 'potato_bust'
  | 'rapeseed_boom'
  | 'corn_boom'
  | 'eggs_boom'
  | 'milk_boom'
  | 'skr_outage'
  | 'skr_expensive'
  | 'fuel_discount';

export interface RadioEvent {
  id: string;
  kind: RadioEventKind;
  title: string;
  broadcastText: string;
  startAt: number;
  endAt: number;
  announcedStart?: boolean;
}

export interface LoanPlan {
  id: string;
  name: string;
  principal: number;
  days: number;
  dailyInstallment: number;
  totalWithInterest: number;
}

export interface BankLoanState {
  planId: string;
  name: string;
  principalInitial: number;
  principalRemaining: number;
  totalRemaining: number;
  dailyInstallment: number;
  dailyPrincipal: number;
  daysLeft: number;
  penaltyTotal: number;
}

export interface VehicleConfig {
  name: string;
  price: number;
  speed: number;
  workSpeedMul: number;
  tankL: number;
  fuelDrivePerSec: number;
  wearDrivePerSec: number;
  capKg: number;
  capName: string;
  loadSlowdown: number;
  hitbox: number;
  repairMul: number;
  energyWorkMul?: number;
}

export interface WorkDef {
  name: string;
  short: string;
  price?: number;
  task: 'plow' | 'sow' | 'collect' | 'dig' | 'harvest' | 'bale' | 'spread' | 'mow' | 'ted';
  crop: CropId | null;
  crops?: CropId[];
  forageSilage?: boolean;
  fuel: number;
  wear: number;
  verb: string;
  done: string;
  fem: boolean;
}

export interface CropConfig {
  name: string;
  gen: string;
  seedName: string;
  seedPrice: number;
  growDays: number;
  yieldKg: number;
  basePrice: number;
  sowSeasons: SeasonId[];
  harvestSeasons: SeasonId[];
  silageHarvestSeasons?: SeasonId[];
  harvestHint: string;
}

export interface LivestockConfig {
  name: string;
  animalName: string;
  animalPlural: string;
  unlockCost: number;
  animalPrice: number;
  maxAnimals: number;
  feedCrop: CropId | 'hay';
  feedPerDay: number;
  feedCap: number;
  feedStep: number;
  feed2Crop?: CropId;
  feed2PerDay?: number;
  feed2Cap?: number;
  feed2Step?: number;
  beddingPerDay?: number;
  beddingCap?: number;
  beddingStep?: number;
  manurePerDay?: number;
  product: AnimalProductId | 'pigs';
  productPerDay: number;
  productCap: number;
}

export interface AnimalProductConfig {
  name: string;
  gen: string;
  unit: string;
  basePrice: number;
}

export interface ServiceConfig {
  name: string;
  verb: string;
  perTile: number;
  fee: number;
  daysPerTile: number;
  vehicle: VehicleId;
}

export interface FieldLayout {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  price: number;
  start?: 'plowed';
  pgr?: boolean;
  baza?: boolean;
  kind?: 'crop' | 'meadow';
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BuildingLayout {
  id: string;
  sprite: string;
  x: number;
  y: number;
  w: number;
  h: number;
  zone?: Rect;
  zoneRef?: string;
  label?: string;
}

export interface VehicleState {
  kind?: VehicleKind;
  owned: boolean;
  x: number;
  y: number;
  dir: Direction;
  fuel: number;
  cond: number;
  broken: boolean;
  toolDown: boolean;
  implement: EquipmentId | null;
  seedCrop?: CropId;
  load: {
    crop: CargoId | null;
    kg: number;
    forContract?: boolean;
  };
}

export type ShuttleRoute =
  | 'auto'
  | 'wheat_mill'
  | 'potato_distillery'
  | 'rapeseed_oilmill'
  | 'milk_dairy'
  | 'export_products';

export type ShuttleSourceFilter = 'auto' | 'barn' | 'cowshed' | 'cowshed_pgr';

export interface StarShuttleConfig {
  route: ShuttleRoute;
  source: ShuttleSourceFilter;
  workerSlot: 1 | 2;
}

export type FinanceCategory =
  | 'incCrops'
  | 'incMilk'
  | 'incProcessed'
  | 'incContracts'
  | 'expFuelRepair'
  | 'expPurchases'
  | 'expWages'
  | 'expLoan';

export interface DailyFinanceEntry {
  day: number;
  rok: number;
  poraRoku: SeasonId;
  dzienPory: number;
  income: number;
  expense: number;
  incCrops: number;
  incMilk: number;
  incProcessed: number;
  incContracts: number;
  expFuelRepair: number;
  expPurchases: number;
  expWages: number;
  expLoan: number;
}

export interface WorkerState {
  hired: boolean;
  name: string;
  dailyWage: number;
  active: boolean;
  vehicleId: VehicleId | null;
  fid: number | null;
  tiles: number[];
  tileIdx: number;
  taskLabel: string;
  mode?: 'field' | 'shuttle';
  shuttleRoute?: ShuttleRoute;
  shuttleSourceFilter?: ShuttleSourceFilter;
  shuttlePhase?: 'to_source' | 'to_dest';
  shuttleSource?: string;
  shuttleDest?: string;
  shuttleWait?: number;
}

export interface PlantConfig {
  name: string;
  inputCrop: CropId | 'milk';
  inputName: string;
  inputUnit: string;
  outputId: ProcessedProductId;
  outputName: string;
  outputUnit: string;
  inputCap: number;
  outputCap: number;
  ratePerDay: number;
  marginMul: number;
  energyCostPerUnit: number;
}

export interface PlantState {
  input: number;
  output: number;
  costAcc: number;
}

export interface LivestockBuildingState {
  unlocked: boolean;
  count: number;
  feed: number;
  feed2?: number;
  cornFeed?: number;
  beetFeed?: number;
  bedding?: number;
  pending: number;
  pigWeights?: number[];
}

export interface FieldTile {
  s: number;
  c: CropId | null;
  g: number;
  fert?: number;
  manured?: boolean;
}

export interface FieldState {
  owned: boolean;
  lastCrop?: CropId | null;
  repeatCount?: number;
  tiles: FieldTile[];
}

export interface ServiceJob {
  fid: number;
  kind: ServiceKind;
  crop: CropId;
  tiles: number[];
  i: number;
  t: number;
  kg: number;
  done: boolean;
}

export interface LogEntry {
  d: number;
  t: string;
  k: LogType;
}

export interface GameState {
  version: number;
  day: number;
  dayTime: number;
  rok: number;
  poraRoku: SeasonId;
  dzienPory: number;
  weather: WeatherId;
  cash: number;
  energia: number;
  kawaDzis: boolean;
  active: VehicleId;
  vehicles: Record<string, VehicleState>;
  equipment: Record<string, number>;
  pgrOdblokowany: boolean;
  bazaHodowlanaOdblokowana: boolean;
  przetworniaOdblokowana: boolean;
  dairyKeepMilk: boolean;
  worker: WorkerState;
  worker2: WorkerState;
  seeds: Record<CropId, number>;
  barn: Record<CropId, number>;
  straw: number;
  hay: number;
  manure: number;
  manurePgr: number;
  products: Record<AnimalProductId, number>;
  plants: Record<PlantId, PlantState>;
  prices: Record<CropId, number>;
  prevPrices: Record<CropId, number>;
  animalPrices: Record<AnimalProductId, number>;
  prevAnimalPrices: Record<AnimalProductId, number>;
  livestock: Record<LivestockId, LivestockBuildingState>;
  fields: FieldState[];
  services: ServiceJob[];
  contract: ActiveContract | null;
  contractOffer: ContractOffer | null;
  nextContractAt: number;
  seasonalContract: SeasonalContract | null;
  seasonalOffers: SeasonalContractOffer[];
  seasonalOfferStamp: string;
  radioEvents: RadioEvent[];
  lastRadioDay: number;
  loan: BankLoanState | null;
  lastMidnightIdx: number;
  historiaFinansowa: DailyFinanceEntry[];
  starShuttle: StarShuttleConfig;
  stats: {
    earned: number;
    harvestedKg: number;
  };
  flags: {
    warn: Record<string, boolean>;
    goals: Record<number, boolean>;
  };
  log: LogEntry[];
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  col: string;
  size: number;
}

export interface PopupText {
  x: number;
  y: number;
  text: string;
  col: string;
  t: number;
}

export interface RuntimeState {
  keys: Set<string>;
  touchDir: Direction | null;
  target: { x: number; y: number } | null;
  stuckT: number;
  moving: boolean;
  animT: number;
  smokeT: number;
  zone: string | null;
  lastWorkKey: number;
  sessionKg: number;
  sessionTiles: number;
  particles: Particle[];
  popups: PopupText[];
  fade: number;
  fadeText: string;
  hudT: number;
  miniT: number;
  ctxSig: string;
  logDirty: boolean;
  throttle: Record<string, number>;
  timeIdx: number;
  lastSpeed?: number;
  shopTab: 'skup' | 'agroma' | 'fuchy' | 'kontrakty' | 'bank';
  cam: { x: number; y: number };
  camInit: boolean;
  camFocus: { x: number; y: number; until: number } | null;
}

export interface ContextOption {
  label: string;
  fn: () => void;
  disabled?: boolean;
  primary?: boolean;
  cls?: string;
}

export interface ContextInfo {
  title: string;
  desc: string;
  opts: ContextOption[];
  roam?: boolean;
}

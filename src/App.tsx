import { useEffect, useRef, useState } from 'react';
import { BiuroModal } from './components/BiuroModal';
import { DevFinanceModal } from './components/DevFinanceModal';
import { TouchControls } from './components/TouchControls';
import { soundEngine } from './game/audio';
import { CONFIG, MAP_H, MAP_W, VEH } from './game/config';
import {
  ACTIONS,
  buildContext,
  doAction,
  doOption,
  effectiveAnimalPrice,
  effectiveCropPrice,
  effectiveFuelPrice,
  exportSaveToFile,
  getContractStatusText,
  hasSave,
  importSaveFromJson,
  loadGame,
  logMsg,
  newGame,
  saveGame,
  setTargetWorld,
  setTimeSpeed,
  sleepNight,
  update,
} from './game/engine';
import { GameRenderer } from './game/renderer';
import { buildVehicleSprites } from './game/sprites';
import {
  AV,
  capOf,
  GAME_STATE,
  getControllableVehicleIds,
  isTractor,
  isTruck,
  pigReadyCount,
  RT,
  vehicleDisplayName,
  vehicleKindOf,
  workDefFor,
} from './game/state';
import type { CropId } from './game/types';
import { clamp, fmtKg, fmtMoney, fmtPrice } from './game/utils';

const GAME_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'Space',
]);

const detectTouchDevice = (): boolean => {
  if (typeof window === 'undefined') return false;
  return (
    Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
    'ontouchstart' in window ||
    (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0)
  );
};

export default function App() {
  const screenRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const importFileRef = useRef<HTMLInputElement>(null);

  const cashRef = useRef<HTMLDivElement>(null);
  const goalLblRef = useRef<HTMLSpanElement>(null);
  const goalTxtRef = useRef<HTMLSpanElement>(null);
  const goalBarRef = useRef<HTMLElement>(null);
  const energyTxtRef = useRef<HTMLElement>(null);
  const energyBarRef = useRef<HTMLElement>(null);
  const mealTxtRef = useRef<HTMLElement>(null);
  const workerTxtRef = useRef<HTMLElement>(null);
  const worker2RowRef = useRef<HTMLDivElement>(null);
  const worker2TxtRef = useRef<HTMLElement>(null);
  const vehNameRef = useRef<HTMLHeadingElement>(null);
  const fuelTxtRef = useRef<HTMLElement>(null);
  const fuelBarRef = useRef<HTMLElement>(null);
  const condTxtRef = useRef<HTMLElement>(null);
  const condBarRef = useRef<HTMLElement>(null);
  const loadLblRef = useRef<HTMLSpanElement>(null);
  const loadTxtRef = useRef<HTMLElement>(null);
  const implTxtRef = useRef<HTMLElement>(null);
  const seasonTxtRef = useRef<HTMLSpanElement>(null);
  const barnWRef = useRef<HTMLElement>(null);
  const barnPRef = useRef<HTMLElement>(null);
  const barnRRef = useRef<HTMLElement>(null);
  const barnBRef = useRef<HTMLElement>(null);
  const barnCRef = useRef<HTMLElement>(null);
  const strawRef = useRef<HTMLElement>(null);
  const hayRef = useRef<HTMLElement>(null);
  const manureRef = useRef<HTMLElement>(null);
  const manurePgrRowRef = useRef<HTMLDivElement>(null);
  const manurePgrRef = useRef<HTMLElement>(null);
  const pigsInfoRef = useRef<HTMLElement>(null);
  const cowsInfoRef = useRef<HTMLElement>(null);
  const pigsPgrRowRef = useRef<HTMLDivElement>(null);
  const pigsPgrInfoRef = useRef<HTMLElement>(null);
  const cowsPgrRowRef = useRef<HTMLDivElement>(null);
  const cowsPgrInfoRef = useRef<HTMLElement>(null);
  const prodEggsRef = useRef<HTMLElement>(null);
  const prodMilkRef = useRef<HTMLElement>(null);
  const indBoxRef = useRef<HTMLDivElement>(null);
  const flourTxtRef = useRef<HTMLElement>(null);
  const cheeseTxtRef = useRef<HTMLElement>(null);
  const starchTxtRef = useRef<HTMLElement>(null);
  const oilTxtRef = useRef<HTMLElement>(null);
  const seedsWRef = useRef<HTMLElement>(null);
  const seedsPRef = useRef<HTMLElement>(null);
  const seedsRRef = useRef<HTMLElement>(null);
  const seedsBRef = useRef<HTMLElement>(null);
  const seedsCRef = useRef<HTMLElement>(null);
  const priceWRef = useRef<HTMLElement>(null);
  const pricePRef = useRef<HTMLElement>(null);
  const priceRRef = useRef<HTMLElement>(null);
  const priceBRef = useRef<HTMLElement>(null);
  const priceCRef = useRef<HTMLElement>(null);
  const priceEggsRef = useRef<HTMLElement>(null);
  const priceMilkRef = useRef<HTMLElement>(null);
  const priceFRef = useRef<HTMLElement>(null);
  const svcTxtRef = useRef<HTMLElement>(null);
  const ctxTitleRef = useRef<HTMLHeadingElement>(null);
  const ctxDescRef = useRef<HTMLDivElement>(null);
  const ctxOptsRef = useRef<HTMLDivElement>(null);
  const contractBarRef = useRef<HTMLDivElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const speedBtnsRef = useRef<(HTMLButtonElement | null)[]>([]);
  const newBtnRef = useRef<HTMLButtonElement>(null);

  const [muted, setMuted] = useState<boolean>(() => soundEngine.isMuted());
  const [devOpen, setDevOpen] = useState<boolean>(false);
  const [biuroOpen, setBiuroOpen] = useState<boolean>(false);
  const [touchEnabled, setTouchEnabled] = useState<boolean>(() => detectTouchDevice());
  const biuroOpenRef = useRef<boolean>(false);

  useEffect(() => {
    biuroOpenRef.current = biuroOpen;
    if (biuroOpen) {
      RT.keys.clear();
      RT.touchDir = null;
    }
  }, [biuroOpen]);

  useEffect(() => {
    const unsub = soundEngine.subscribe(() => setMuted(soundEngine.isMuted()));
    return unsub;
  }, []);

  useEffect(() => {
    const onOverlayKey = (e: KeyboardEvent) => {
      if (e.code === 'Tab') {
        e.preventDefault();
        if (!e.repeat) {
          setBiuroOpen((prev) => !prev);
        }
        return;
      }
      if (e.code === 'Escape' && biuroOpenRef.current) {
        e.preventDefault();
        setBiuroOpen(false);
        return;
      }
      if (e.code === 'F9') {
        e.preventDefault();
        setDevOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onOverlayKey, { capture: true });
    return () => window.removeEventListener('keydown', onOverlayKey, { capture: true });
  }, []);

  useEffect(() => {
    const cv = canvasRef.current;
    const mini = miniRef.current;
    const screenEl = screenRef.current;
    if (!cv || !mini || !screenEl) return;

    buildVehicleSprites();
    const renderer = new GameRenderer(cv, mini);
    newGame();
    if (hasSave()) {
      logMsg('Znaleziono zapisaną grę — kliknij „Wczytaj”, żeby ją kontynuować.');
    }

    const hudCache: Record<string, string> = {};
    const setText = (id: string, el: HTMLElement | null, v: string) => {
      if (!el || hudCache[id] === v) return;
      hudCache[id] = v;
      el.textContent = v;
    };
    const setBar = (id: string, el: HTMLElement | null, pct: number, midLimit = 45) => {
      if (!el) return;
      const key = id + ':w';
      const w = clamp(pct, 0, 100).toFixed(1) + '%';
      if (hudCache[key] !== w) {
        hudCache[key] = w;
        el.style.width = w;
      }
      const wrap = el.parentElement;
      if (wrap) {
        const cls = 'bar' + (pct < 20 ? ' low' : pct <= midLimit ? ' mid' : '');
        if (wrap.className !== cls) wrap.className = cls;
      }
    };
    const priceText = (k: CropId) => {
      const S = GAME_STATE;
      const p = effectiveCropPrice(k);
      const prev = S.prevPrices[k];
      return `${fmtPrice(p)} ${p > prev ? '▲' : p < prev ? '▼' : '•'}`;
    };
    const animalPriceText = (k: 'eggs' | 'milk') => {
      const S = GAME_STATE;
      const p = effectiveAnimalPrice(k);
      const prev = S.prevAnimalPrices[k];
      return `${fmtPrice(p)} ${p > prev ? '▲' : p < prev ? '▼' : '•'}`;
    };

    const renderContextPanel = () => {
      const c = buildContext();
      const sig =
        c.title + '|' + c.desc + '|' + c.opts.map((o) => o.label + (o.disabled ? '0' : '1')).join('|');
      if (sig === RT.ctxSig) return;
      RT.ctxSig = sig;
      if (ctxTitleRef.current) ctxTitleRef.current.textContent = c.title;
      if (ctxDescRef.current) ctxDescRef.current.textContent = c.desc;
      const box = ctxOptsRef.current;
      if (!box) return;
      box.innerHTML = '';
      c.opts.forEach((o, i) => {
        const b = document.createElement('button');
        b.className = 'btn' + (o.cls ? ' ' + o.cls : '');
        b.disabled = !!o.disabled;
        const k = document.createElement('span');
        k.className = 'k';
        k.textContent = i < 9 ? String(i + 1) : '•';
        b.appendChild(k);
        b.appendChild(document.createTextNode(o.label));
        b.addEventListener('click', () => {
          soundEngine.unlock();
          doOption(i);
          b.blur();
        });
        box.appendChild(b);
      });
    };

    const renderLog = () => {
      if (!RT.logDirty) return;
      RT.logDirty = false;
      const el = logRef.current;
      if (!el) return;
      el.innerHTML = '';
      GAME_STATE.log.slice(0, 50).forEach((e) => {
        const div = document.createElement('div');
        if (e.k !== 'info') div.className = e.k;
        const d = document.createElement('span');
        d.className = 'd';
        d.textContent = `[D${e.d}] `;
        div.appendChild(d);
        div.appendChild(document.createTextNode(e.t));
        el.appendChild(div);
      });
    };

    const updateHUD = () => {
      const S = GAME_STATE;
      const vid = S.active;
      const v = AV();
      const C = VEH[vehicleKindOf(vid)];
      const wIcon = S.weather === 'rain' ? 'Deszcz' : S.weather === 'snow' ? 'Śnieg' : 'Słonecznie';
      setText(
        'seasonTxt',
        seasonTxtRef.current,
        `ROK ${S.rok} | ${CONFIG.SEASONS[S.poraRoku].upper} (DZIEŃ ${S.dzienPory}/${CONFIG.DAYS_PER_SEASON}) · ${wIcon}`,
      );
      setText('cash', cashRef.current, fmtMoney(S.cash));
      cashRef.current?.classList.toggle('neg', S.cash < 0);
      const targetGoal = S.przetworniaOdblokowana
        ? CONFIG.GOAL_CASH_STAGE4
        : S.bazaHodowlanaOdblokowana
          ? CONFIG.GOAL_CASH_STAGE3
          : S.pgrOdblokowany
            ? CONFIG.GOAL_CASH_STAGE2
            : CONFIG.GOAL_CASH;
      const goalLabel = S.przetworniaOdblokowana
        ? 'Cel: 500 000 PLN'
        : S.bazaHodowlanaOdblokowana
          ? 'Cel: 200 000 PLN'
          : S.pgrOdblokowany
            ? 'Cel: 100 000 PLN'
            : 'Cel: 25 000 PLN';
      setText('goalLbl', goalLblRef.current, goalLabel);
      const g = clamp((S.cash / targetGoal) * 100, 0, 100);
      setText('goalTxt', goalTxtRef.current, Math.floor(g) + '%');
      setBar('goalBar', goalBarRef.current, g);

      const en = Math.round(S.energia);
      setText(
        'energyTxt',
        energyTxtRef.current,
        S.energia < CONFIG.FATIGUE_LOW_PCT ? `${en}% (-25% pr.)` : `${en}%`,
      );
      setBar('energyBar', energyBarRef.current, S.energia, 50);
      setText('mealTxt', mealTxtRef.current, S.kawaDzis ? 'wykorzystane' : 'dostępne');
      const workerStatus = !S.pgrOdblokowany
        ? 'wymaga PGR'
        : !S.worker.hired
          ? 'niezatrudniony'
          : S.worker.active
            ? S.worker.taskLabel
            : 'gotowy [H]';
      setText('workerTxt', workerTxtRef.current, workerStatus);
      const setVisible = (id: string, el: HTMLElement | null, vis: boolean) => {
        if (!el) return;
        const v = vis ? '' : 'none';
        if (hudCache[id] === v) return;
        hudCache[id] = v;
        el.style.display = v;
      };
      setVisible('worker2Vis', worker2RowRef.current, S.pgrOdblokowany);
      const worker2Status = !S.bazaHodowlanaOdblokowana
        ? 'wymaga Bazy PGR'
        : !S.worker2.hired
          ? 'niezatrudniony'
          : S.worker2.active
            ? S.worker2.taskLabel
            : 'gotowy [H]';
      setText('worker2Txt', worker2TxtRef.current, worker2Status);

      const multiVeh = getControllableVehicleIds().length > 1;
      setText('vehName', vehNameRef.current, vehicleDisplayName(vid) + (multiVeh ? '  [T – przesiadka]' : ''));
      const fuelPct = (v.fuel / C.tankL) * 100;
      setText('fuelTxt', fuelTxtRef.current, `${Math.round(fuelPct)}% (${Math.round(v.fuel)} L)`);
      setBar('fuelBar', fuelBarRef.current, fuelPct);
      setText('condTxt', condTxtRef.current, Math.floor(v.cond) + '%');
      setBar('condBar', condBarRef.current, v.cond);
      const loadLabel = v.implement === 'spreader' ? 'Rozrzutnik' : C.capName;
      setText('loadLbl', loadLblRef.current, loadLabel);

      const cap = capOf(vid);
      const isTrac = isTractor(vid);
      setText(
        'loadTxt',
        loadTxtRef.current,
        cap === 0
          ? isTrac
            ? 'w wiacie'
            : 'brak'
          : v.load.kg > 0
            ? v.load.crop === 'milk'
              ? `${Math.round(v.load.kg)} L / ${cap}`
              : `${fmtKg(v.load.kg)} / ${cap}`
            : `pusto / ${cap} kg`,
      );
      const w = workDefFor(vid);
      setText('implTxt', implTxtRef.current, w ? w.name : isTruck(vid) ? 'skrzynia 8t' : 'brak');

      setText('barnW', barnWRef.current, fmtKg(S.barn.wheat));
      setText('barnP', barnPRef.current, fmtKg(S.barn.potato));
      setText('barnR', barnRRef.current, fmtKg(S.barn.rapeseed));
      setText('barnB', barnBRef.current, fmtKg(S.barn.beet));
      setText('barnC', barnCRef.current, fmtKg(S.barn.corn));
      setText('straw', strawRef.current, fmtKg(S.straw));
      setText('hay', hayRef.current, fmtKg(S.hay));
      setText('manure', manureRef.current, fmtKg(S.manure));
      setVisible('manurePgrVis', manurePgrRowRef.current, S.bazaHodowlanaOdblokowana);
      setText('manurePgr', manurePgrRef.current, fmtKg(S.manurePgr));
      const pigSt = S.livestock.pigsty;
      const readyPigs = pigReadyCount(S, 'pigsty');
      setText(
        'pigsInfo',
        pigsInfoRef.current,
        !pigSt.unlocked
          ? 'remont'
          : readyPigs > 0
            ? `${pigSt.count} szt. (${readyPigs} got.)`
            : `${pigSt.count} szt.`,
      );
      const cowSt = S.livestock.cowshed;
      const cowPending = Math.floor(cowSt.pending);
      setText(
        'cowsInfo',
        cowsInfoRef.current,
        !cowSt.unlocked
          ? 'remont'
          : cowPending > 0
            ? `${cowSt.count} szt. (${cowPending} L)`
            : `${cowSt.count} szt.`,
      );
      setVisible('pigsPgrVis', pigsPgrRowRef.current, S.bazaHodowlanaOdblokowana);
      setVisible('cowsPgrVis', cowsPgrRowRef.current, S.bazaHodowlanaOdblokowana);
      const pigPgrSt = S.livestock.pigsty_pgr;
      const readyPigsPgr = pigReadyCount(S, 'pigsty_pgr');
      setText(
        'pigsPgrInfo',
        pigsPgrInfoRef.current,
        readyPigsPgr > 0 ? `${pigPgrSt.count} szt. (${readyPigsPgr} got.)` : `${pigPgrSt.count} szt.`,
      );
      const cowPgrSt = S.livestock.cowshed_pgr;
      const cowPgrPending = Math.floor(cowPgrSt.pending);
      setText(
        'cowsPgrInfo',
        cowsPgrInfoRef.current,
        cowPgrPending > 0 ? `${cowPgrSt.count} szt. (${cowPgrPending} L)` : `${cowPgrSt.count} szt.`,
      );
      setText('prodEggs', prodEggsRef.current, `${S.products.eggs} szt.`);
      setText('prodMilk', prodMilkRef.current, `${S.products.milk} L`);
      setVisible('indBoxVis', indBoxRef.current, S.przetworniaOdblokowana);
      setText('flourTxt', flourTxtRef.current, fmtKg(Math.floor(S.plants.mill.output)));
      setText('cheeseTxt', cheeseTxtRef.current, fmtKg(Math.floor(S.plants.dairy.output)));
      setText('starchTxt', starchTxtRef.current, fmtKg(Math.floor(S.plants.distillery.output)));
      setText('oilTxt', oilTxtRef.current, `${Math.floor(S.plants.oilmill.output)} L`);
      setText('seedsW', seedsWRef.current, S.seeds.wheat + ' por.');
      setText('seedsP', seedsPRef.current, S.seeds.potato + ' por.');
      setText('seedsR', seedsRRef.current, S.seeds.rapeseed + ' por.');
      setText('seedsB', seedsBRef.current, S.seeds.beet + ' por.');
      setText('seedsC', seedsCRef.current, S.seeds.corn + ' por.');
      const fp = effectiveFuelPrice();
      setText('priceW', priceWRef.current, priceText('wheat'));
      setText('priceP', pricePRef.current, priceText('potato'));
      setText('priceR', priceRRef.current, priceText('rapeseed'));
      setText('priceB', priceBRef.current, priceText('beet'));
      setText('priceC', priceCRef.current, priceText('corn'));
      setText('priceEggs', priceEggsRef.current, animalPriceText('eggs'));
      setText('priceMilk', priceMilkRef.current, animalPriceText('milk'));
      setText('priceF', priceFRef.current, fmtPrice(fp) + (fp < CONFIG.FUEL_PRICE ? ' ▼' : ''));
      setText('svcTxt', svcTxtRef.current, S.services.length ? `${S.services.length} w pracy` : 'brak');

      if (priceWRef.current)
        priceWRef.current.className = effectiveCropPrice('wheat') >= S.prevPrices.wheat ? 'up' : 'down';
      if (pricePRef.current)
        pricePRef.current.className = effectiveCropPrice('potato') >= S.prevPrices.potato ? 'up' : 'down';
      if (priceRRef.current)
        priceRRef.current.className = effectiveCropPrice('rapeseed') >= S.prevPrices.rapeseed ? 'up' : 'down';
      if (priceBRef.current)
        priceBRef.current.className = effectiveCropPrice('beet') >= S.prevPrices.beet ? 'up' : 'down';
      if (priceCRef.current)
        priceCRef.current.className = effectiveCropPrice('corn') >= S.prevPrices.corn ? 'up' : 'down';
      if (priceEggsRef.current)
        priceEggsRef.current.className = effectiveAnimalPrice('eggs') >= S.prevAnimalPrices.eggs ? 'up' : 'down';
      if (priceMilkRef.current)
        priceMilkRef.current.className = effectiveAnimalPrice('milk') >= S.prevAnimalPrices.milk ? 'up' : 'down';
      if (priceFRef.current) priceFRef.current.className = fp < CONFIG.FUEL_PRICE ? 'up' : '';

      const cst = getContractStatusText();
      setText('contractBar', contractBarRef.current, cst.text);
      contractBarRef.current?.classList.toggle('urgent', cst.urgent);

      speedBtnsRef.current.forEach((b, idx) => {
        if (b) b.classList.toggle('on', idx === RT.timeIdx);
      });
      renderContextPanel();
      renderLog();
    };

    const fitCanvas = () => {
      const availW = screenEl.clientWidth - 8;
      const availH = Math.max(240, window.innerHeight * 0.72);
      let s = Math.min(availW / cv.width, availH / cv.height);
      if (s >= 2) s = Math.floor(s);
      s = Math.max(0.5, s);
      cv.style.width = Math.floor(cv.width * s) + 'px';
      cv.style.height = Math.floor(cv.height * s) + 'px';
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Tab' || biuroOpenRef.current) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      soundEngine.unlock();
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      RT.keys.add(e.code);
      if (e.repeat) return;
      const paused = RT.timeIdx === 0;
      if (e.code === 'Space' || e.code === 'KeyE') {
        if (!paused) doAction();
      } else if (e.code === 'KeyT') {
        if (!paused) ACTIONS.switchVehicle();
      } else if (e.code === 'KeyH') {
        if (!paused) ACTIONS.assignWorker();
      } else if (e.code === 'KeyN') {
        sleepNight();
      } else if (e.code === 'KeyM') {
        soundEngine.toggleMute();
      } else if (e.code === 'KeyP') {
        setTimeSpeed(RT.timeIdx === 0 ? RT.lastSpeed || 1 : ((RT.lastSpeed = RT.timeIdx), 0));
      } else if (e.code === 'Equal' || e.code === 'NumpadAdd') {
        setTimeSpeed(Math.max(1, RT.timeIdx + 1));
      } else if (e.code === 'Minus' || e.code === 'NumpadSubtract') {
        setTimeSpeed(Math.max(1, RT.timeIdx - 1));
      } else if (/^(Digit|Numpad)[1-9]$/.test(e.code)) {
        doOption(+e.code.slice(-1) - 1);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      RT.keys.delete(e.code);
    };

    const onBlur = () => {
      RT.keys.clear();
      RT.touchDir = null;
      soundEngine.stopEngine();
    };

    const onVisibilityChange = () => {
      if (document.hidden) soundEngine.stopEngine();
    };

    const onCanvasPointerDown = (e: PointerEvent) => {
      e.preventDefault();
      soundEngine.unlock();
      const r = cv.getBoundingClientRect();
      const wx = ((e.clientX - r.left) * cv.width) / r.width + Math.round(RT.cam.x);
      const wy = ((e.clientY - r.top) * cv.height) / r.height + Math.round(RT.cam.y);
      const S = GAME_STATE;
      const v = AV();
      if (Math.hypot(wx - v.x, wy - v.y) < 11) {
        doAction();
        return;
      }
      for (const id of getControllableVehicleIds()) {
        if (id === S.active) continue;
        const o = S.vehicles[id];
        if (Math.hypot(wx - o.x, wy - o.y) < 13) {
          ACTIONS.switchVehicle(id);
          return;
        }
      }
      setTargetWorld(wx, wy);
    };

    const onMiniPointerDown = (e: PointerEvent) => {
      e.preventDefault();
      soundEngine.unlock();
      const r = mini.getBoundingClientRect();
      setTargetWorld(((e.clientX - r.left) / r.width) * MAP_W, ((e.clientY - r.top) / r.height) * MAP_H);
    };

    window.addEventListener('resize', fitCanvas);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
    cv.addEventListener('pointerdown', onCanvasPointerDown);
    mini.addEventListener('pointerdown', onMiniPointerDown);

    fitCanvas();
    updateHUD();
    renderer.renderMinimap();

    let lastT = performance.now();
    let rafId = 0;
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - lastT) / 1000);
      lastT = now;
      update(dt);
      renderer.render(now / 1000, dt);
      RT.hudT -= dt;
      RT.miniT -= dt;
      if (RT.hudT <= 0) {
        RT.hudT = 0.1;
        updateHUD();
      }
      if (RT.miniT <= 0) {
        RT.miniT = 0.2;
        renderer.renderMinimap();
      }
      rafId = requestAnimationFrame(frame);
    };
    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      soundEngine.stopEngine();
      window.removeEventListener('resize', fitCanvas);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      cv.removeEventListener('pointerdown', onCanvasPointerDown);
      mini.removeEventListener('pointerdown', onMiniPointerDown);
    };
  }, []);

  const newConfirmTRef = useRef(0);

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        importSaveFromJson(reader.result);
      } else {
        logMsg('Nie udało się odczytać wybranego pliku zapisu.', 'bad');
      }
    };
    reader.onerror = () => {
      logMsg('Błąd odczytu pliku JSON.', 'bad');
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleNewGame = (e: React.MouseEvent<HTMLButtonElement>) => {
    soundEngine.unlock();
    const btn = e.currentTarget;
    if (performance.now() < newConfirmTRef.current) {
      newConfirmTRef.current = 0;
      btn.textContent = 'Nowa gra';
      newGame();
    } else {
      newConfirmTRef.current = performance.now() + 3000;
      btn.textContent = 'Na pewno?';
      window.setTimeout(() => {
        if (performance.now() >= newConfirmTRef.current && newBtnRef.current) {
          newBtnRef.current.textContent = 'Nowa gra';
        }
      }, 3100);
    }
    btn.blur();
  };

  return (
    <div className={`window${touchEnabled ? ' touch-pad-bottom' : ''}`}>
      <div className="titlebar">
        <span>GOSPODARSTWO 1995</span>
        <span ref={seasonTxtRef} id="seasonTxt" style={{ fontSize: 12, letterSpacing: 1 }}>
          ROK 1 | WIOSNA (DZIEŃ 1/5) · Słonecznie
        </span>
        <span className="knobs">
          <span />
          <span />
        </span>
      </div>

      <div className="main">
        <div className="screen-col">
          <div className="screen" ref={screenRef} id="screen">
            <canvas ref={canvasRef} id="game" width={512} height={320} aria-label="Mapa gospodarstwa" />
          </div>

          <div className="toolbar">
            <span className="lbl">Czas</span>
            {(['❚❚ Pauza', '1×', '2×', '4×', '8×'] as const).map((label, idx) => (
              <button
                key={idx}
                ref={(el) => {
                  speedBtnsRef.current[idx] = el;
                }}
                type="button"
                className={`btn${idx === 1 ? ' on' : ''}`}
                data-speed={idx}
                title={idx === 0 ? 'Pauza [P]' : undefined}
                onClick={(e) => {
                  soundEngine.unlock();
                  setTimeSpeed(idx);
                  e.currentTarget.blur();
                }}
              >
                {label}
              </button>
            ))}
            <span className="sep" />
            <button
              type="button"
              className="btn"
              id="bSleep"
              onClick={(e) => {
                soundEngine.unlock();
                sleepNight();
                e.currentTarget.blur();
              }}
            >
              Prześpij noc [N]
            </button>
            <button
              type="button"
              className={`btn${!muted ? ' on' : ''}`}
              id="bMute"
              title="Włącz/wyłącz dźwięk [M]"
              onClick={(e) => {
                soundEngine.toggleMute();
                e.currentTarget.blur();
              }}
            >
              {muted ? 'Dźwięk: WYŁ [M]' : 'Dźwięk: WŁ [M]'}
            </button>
            <button
              type="button"
              className={`btn${biuroOpen ? ' on' : ''}`}
              id="bBiuro"
              title="Biuro Kombinatu / Dyspozytornia [Tab]"
              onClick={(e) => {
                soundEngine.unlock();
                setBiuroOpen((prev) => !prev);
                e.currentTarget.blur();
              }}
            >
              Biuro [Tab]
            </button>
            <button
              type="button"
              className={`btn${touchEnabled ? ' on' : ''}`}
              id="bTouchToggle"
              title="Włącz lub wyłącz ekranowe sterowanie dotykowe (D-Pad i przyciski akcji)"
              onClick={(e) => {
                soundEngine.unlock();
                setTouchEnabled((prev) => !prev);
                e.currentTarget.blur();
              }}
            >
              {touchEnabled ? 'Sterowanie dotykowe: WŁ' : 'Sterowanie dotykowe: WYŁ'}
            </button>
            <button
              type="button"
              className={`btn${devOpen ? ' on' : ''}`}
              id="bDev"
              title="Okno deweloperskie — finanse i zapasy [F9]"
              onClick={(e) => {
                setDevOpen((prev) => !prev);
                e.currentTarget.blur();
              }}
            >
              DEV: Testy [F9]
            </button>
          </div>

          <div className="under-screen">
            <div className="box">
              <h3>Mapa okolicy</h3>
              <canvas ref={miniRef} id="minimap" aria-label="Minimapa — kliknij, aby tam pojechać" />
            </div>

            <div className="box">
              <h3 ref={ctxTitleRef} id="ctxTitle">
                —
              </h3>
              <div ref={ctxDescRef} id="ctxDesc" />
              <div ref={ctxOptsRef} id="ctxOpts" />
            </div>
          </div>
        </div>

        <aside className="side">
          <div className="box">
            <h3>Kasa gospodarstwa</h3>
            <div className="lcd" ref={cashRef} id="cash">
              0 PLN
            </div>
            <div className="row row-spaced">
              <span ref={goalLblRef}>Cel: 25 000 PLN</span>
              <span ref={goalTxtRef} id="goalTxt">
                0%
              </span>
            </div>
            <div className="bar">
              <i ref={goalBarRef} id="goalBar" />
            </div>
          </div>

          <div className="box">
            <h3>Gospodarz</h3>
            <div className="row">
              <span>Energia gospodarza</span>
              <b ref={energyTxtRef} id="energyTxt">
                100%
              </b>
            </div>
            <div className="bar">
              <i ref={energyBarRef} id="energyBar" />
            </div>
            <div className="row">
              <span>Obiad i kawa</span>
              <b ref={mealTxtRef} id="mealTxt">
                dostępne
              </b>
            </div>
            <div className="row">
              <span>Pracownik 1</span>
              <b ref={workerTxtRef} id="workerTxt">
                wymaga PGR
              </b>
            </div>
            <div className="row" ref={worker2RowRef} style={{ display: 'none' }}>
              <span>Pracownik 2</span>
              <b ref={worker2TxtRef} id="worker2Txt">
                wymaga Bazy PGR
              </b>
            </div>
          </div>

          <div className="box">
            <h3 ref={vehNameRef} id="vehName">
              Ciągnik
            </h3>
            <div className="row">
              <span>Paliwo</span>
              <b ref={fuelTxtRef} id="fuelTxt">
                100%
              </b>
            </div>
            <div className="bar">
              <i ref={fuelBarRef} id="fuelBar" />
            </div>
            <div className="row">
              <span>Stan techniczny</span>
              <b ref={condTxtRef} id="condTxt">
                100%
              </b>
            </div>
            <div className="bar">
              <i ref={condBarRef} id="condBar" />
            </div>
            <div className="row">
              <span ref={loadLblRef} id="loadLbl">
                Przyczepa
              </span>
              <b ref={loadTxtRef} id="loadTxt">
                pusta
              </b>
            </div>
            <div className="row">
              <span>Narzędzie</span>
              <b ref={implTxtRef} id="implTxt">
                —
              </b>
            </div>
          </div>

          <div className="grid2">
            <div className="box">
              <h3>Stodoła</h3>
              <div className="row">
                <span>Pszen.</span>
                <b ref={barnWRef} id="barnW">
                  0
                </b>
              </div>
              <div className="row">
                <span>Ziemn.</span>
                <b ref={barnPRef} id="barnP">
                  0
                </b>
              </div>
              <div className="row">
                <span>Rzepak</span>
                <b ref={barnRRef} id="barnR">
                  0
                </b>
              </div>
              <div className="row">
                <span>Buraki</span>
                <b ref={barnBRef} id="barnB">
                  0
                </b>
              </div>
              <div className="row">
                <span>Kukur.</span>
                <b ref={barnCRef} id="barnC">
                  0
                </b>
              </div>
              <div className="row">
                <span>Słoma</span>
                <b ref={strawRef} id="straw">
                  0
                </b>
              </div>
              <div className="row">
                <span>Siano</span>
                <b ref={hayRef} id="hay">
                  0
                </b>
              </div>
              <div className="row">
                <span>Obornik</span>
                <b ref={manureRef} id="manure">
                  0
                </b>
              </div>
              <div className="row" ref={manurePgrRowRef} style={{ display: 'none' }}>
                <span>Oborn. PGR</span>
                <b ref={manurePgrRef} id="manurePgr">
                  0
                </b>
              </div>
              <div className="row row-sub">
                <span>Materiał siewny</span>
              </div>
              <div className="row">
                <span>Pszen.</span>
                <b ref={seedsWRef} id="seedsW">
                  0
                </b>
              </div>
              <div className="row">
                <span>Sadzen.</span>
                <b ref={seedsPRef} id="seedsP">
                  0
                </b>
              </div>
              <div className="row">
                <span>Rzepak</span>
                <b ref={seedsRRef} id="seedsR">
                  0
                </b>
              </div>
              <div className="row">
                <span>Buraki</span>
                <b ref={seedsBRef} id="seedsB">
                  0
                </b>
              </div>
              <div className="row">
                <span>Kukur.</span>
                <b ref={seedsCRef} id="seedsC">
                  0
                </b>
              </div>
              <div className="row row-sub">
                <span>Hodowla</span>
              </div>
              <div className="row">
                <span>Świnie</span>
                <b ref={pigsInfoRef} id="pigsInfo">
                  remont
                </b>
              </div>
              <div className="row" ref={pigsPgrRowRef} style={{ display: 'none' }}>
                <span>Świnie PGR</span>
                <b ref={pigsPgrInfoRef} id="pigsPgrInfo">
                  0 szt.
                </b>
              </div>
              <div className="row">
                <span>Krowy</span>
                <b ref={cowsInfoRef} id="cowsInfo">
                  remont
                </b>
              </div>
              <div className="row" ref={cowsPgrRowRef} style={{ display: 'none' }}>
                <span>Krowy PGR</span>
                <b ref={cowsPgrInfoRef} id="cowsPgrInfo">
                  0 szt.
                </b>
              </div>
              <div className="row">
                <span>Jaja</span>
                <b ref={prodEggsRef} id="prodEggs">
                  0 szt.
                </b>
              </div>
              <div className="row">
                <span>Mleko</span>
                <b ref={prodMilkRef} id="prodMilk">
                  0 L
                </b>
              </div>
            </div>
            <div className="box">
              <h3>Skup (PLN)</h3>
              <div className="row">
                <span>Pszen./kg</span>
                <b ref={priceWRef} id="priceW">
                  0
                </b>
              </div>
              <div className="row">
                <span>Ziemn./kg</span>
                <b ref={pricePRef} id="priceP">
                  0
                </b>
              </div>
              <div className="row">
                <span>Rzepak/kg</span>
                <b ref={priceRRef} id="priceR">
                  0
                </b>
              </div>
              <div className="row">
                <span>Burak/kg</span>
                <b ref={priceBRef} id="priceB">
                  0
                </b>
              </div>
              <div className="row">
                <span>Kuk./kg</span>
                <b ref={priceCRef} id="priceC">
                  0
                </b>
              </div>
              <div className="row">
                <span>Jaja/szt.</span>
                <b ref={priceEggsRef} id="priceEggs">
                  0
                </b>
              </div>
              <div className="row">
                <span>Mleko/L</span>
                <b ref={priceMilkRef} id="priceMilk">
                  0
                </b>
              </div>
              <div className="row row-sub">
                <span>Ropa</span>
                <b ref={priceFRef} id="priceF">
                  0
                </b>
              </div>
              <div className="row">
                <span>Usługi SKR</span>
                <b ref={svcTxtRef} id="svcTxt">
                  0
                </b>
              </div>
            </div>
          </div>

          <div className="box" ref={indBoxRef} style={{ display: 'none' }}>
            <h3>Przetwórnia (gotowe produkty)</h3>
            <div className="row">
              <span>Mąka / Pieczywo</span>
              <b ref={flourTxtRef} id="flourTxt">
                0 kg
              </b>
            </div>
            <div className="row">
              <span>Sery / Nabiał</span>
              <b ref={cheeseTxtRef} id="cheeseTxt">
                0 kg
              </b>
            </div>
            <div className="row">
              <span>Krochmal / Spirytus</span>
              <b ref={starchTxtRef} id="starchTxt">
                0 kg
              </b>
            </div>
            <div className="row">
              <span>Olej rzepakowy</span>
              <b ref={oilTxtRef} id="oilTxt">
                0 L
              </b>
            </div>
          </div>

          <div className="sysbtns">
            <button
              type="button"
              className="btn"
              id="bSave"
              onClick={(e) => {
                soundEngine.unlock();
                saveGame(false);
                e.currentTarget.blur();
              }}
            >
              Zapisz
            </button>
            <button
              type="button"
              className="btn"
              id="bLoad"
              onClick={(e) => {
                soundEngine.unlock();
                loadGame();
                e.currentTarget.blur();
              }}
            >
              Wczytaj
            </button>
            <button type="button" ref={newBtnRef} className="btn" id="bNew" onClick={handleNewGame}>
              Nowa gra
            </button>
          </div>
          <div className="save-io-btns">
            <button
              type="button"
              className="btn"
              id="bExportSave"
              title="Pobierz aktualny stan gry jako plik gospodarstwo_1995_save.json"
              onClick={(e) => {
                soundEngine.unlock();
                exportSaveToFile();
                e.currentTarget.blur();
              }}
            >
              Eksportuj zapis (.JSON)
            </button>
            <button
              type="button"
              className="btn"
              id="bImportSave"
              title="Wczytaj zapis gry z pliku .JSON"
              onClick={(e) => {
                soundEngine.unlock();
                importFileRef.current?.click();
                e.currentTarget.blur();
              }}
            >
              Importuj zapis (.JSON)
            </button>
            <input
              ref={importFileRef}
              type="file"
              accept=".json,application/json"
              style={{ display: 'none' }}
              onChange={handleImportFileChange}
            />
          </div>

          <div className="help">
            WASD/strzałki – jazda · klik na mapie lub minimapie – jedź tam
            <br />
            Spacja – akcja · 1–9 – opcje z panelu · T – przesiadka · H – pracownik
            <br />
            Tab – Biuro · P – pauza · + / − – tempo czasu · N – sen · M – dźwięk
          </div>
        </aside>
      </div>

      <div ref={contractBarRef} className="contract-bar" id="contractBar" />
      <div ref={logRef} className="log" id="log" aria-live="polite" />
      <BiuroModal open={biuroOpen} onClose={() => setBiuroOpen(false)} />
      <DevFinanceModal open={devOpen} onClose={() => setDevOpen(false)} />
      <TouchControls
        visible={touchEnabled && !biuroOpen && !devOpen}
        onToggleBiuro={() => setBiuroOpen((prev) => !prev)}
      />
    </div>
  );
}

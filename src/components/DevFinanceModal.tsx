import { useEffect, useState } from 'react';
import { CONFIG } from '../game/config';
import {
  devAddCash,
  devAdjustResource,
  devSetCash,
  devSetResource,
  devSetSeason,
  devSetWeather,
  getDevResource,
  logMsg,
  type DevResourceKey,
} from '../game/engine';
import { GAME_STATE } from '../game/state';
import type { SeasonId, WeatherId } from '../game/types';
import { fmtMoney } from '../game/utils';

interface DevFinanceModalProps {
  open: boolean;
  onClose: () => void;
}

interface ResourceDef {
  key: DevResourceKey;
  label: string;
  unit: string;
  step: number;
  bigStep: number;
  presetVal: number;
}

const RESOURCE_DEFS: ResourceDef[] = [
  { key: 'seeds_wheat', label: 'Ziarno pszenicy', unit: 'por.', step: 50, bigStep: 200, presetVal: 200 },
  { key: 'seeds_potato', label: 'Sadzeniaki', unit: 'por.', step: 50, bigStep: 200, presetVal: 200 },
  { key: 'seeds_rapeseed', label: 'Nasiona rzepaku', unit: 'por.', step: 50, bigStep: 200, presetVal: 150 },
  { key: 'seeds_beet', label: 'Nasiona buraków', unit: 'por.', step: 50, bigStep: 200, presetVal: 150 },
  { key: 'seeds_corn', label: 'Ziarno kukurydzy', unit: 'por.', step: 50, bigStep: 200, presetVal: 150 },
  { key: 'barn_wheat', label: 'Pszenica (stodoła)', unit: 'kg', step: 500, bigStep: 2000, presetVal: 2000 },
  { key: 'barn_potato', label: 'Ziemniaki (stodoła)', unit: 'kg', step: 500, bigStep: 2000, presetVal: 2000 },
  { key: 'barn_rapeseed', label: 'Rzepak (stodoła)', unit: 'kg', step: 500, bigStep: 2000, presetVal: 1500 },
  { key: 'barn_beet', label: 'Buraki cukrowe (stodoła)', unit: 'kg', step: 500, bigStep: 2000, presetVal: 2000 },
  { key: 'barn_corn', label: 'Kukurydza (stodoła)', unit: 'kg', step: 500, bigStep: 2000, presetVal: 1500 },
  { key: 'straw', label: 'Słoma', unit: 'kg', step: 500, bigStep: 2000, presetVal: 2000 },
  { key: 'hay', label: 'Siano', unit: 'kg', step: 500, bigStep: 2000, presetVal: 2000 },
  { key: 'manure', label: 'Obornik', unit: 'kg', step: 500, bigStep: 2000, presetVal: 3000 },
  { key: 'eggs', label: 'Jaja', unit: 'szt.', step: 50, bigStep: 200, presetVal: 100 },
  { key: 'milk', label: 'Mleko', unit: 'L', step: 50, bigStep: 200, presetVal: 150 },
];

type ResourceSnapshot = Record<DevResourceKey, number>;

function readResources(): ResourceSnapshot {
  return {
    seeds_wheat: getDevResource('seeds_wheat'),
    seeds_potato: getDevResource('seeds_potato'),
    seeds_rapeseed: getDevResource('seeds_rapeseed'),
    seeds_beet: getDevResource('seeds_beet'),
    seeds_corn: getDevResource('seeds_corn'),
    barn_wheat: getDevResource('barn_wheat'),
    barn_potato: getDevResource('barn_potato'),
    barn_rapeseed: getDevResource('barn_rapeseed'),
    barn_beet: getDevResource('barn_beet'),
    barn_corn: getDevResource('barn_corn'),
    straw: getDevResource('straw'),
    hay: getDevResource('hay'),
    manure: getDevResource('manure'),
    eggs: getDevResource('eggs'),
    milk: getDevResource('milk'),
  };
}

function readResourceStrings(): Record<DevResourceKey, string> {
  const s = readResources();
  return {
    seeds_wheat: String(s.seeds_wheat),
    seeds_potato: String(s.seeds_potato),
    seeds_rapeseed: String(s.seeds_rapeseed),
    seeds_beet: String(s.seeds_beet),
    seeds_corn: String(s.seeds_corn),
    barn_wheat: String(s.barn_wheat),
    barn_potato: String(s.barn_potato),
    barn_rapeseed: String(s.barn_rapeseed),
    barn_beet: String(s.barn_beet),
    barn_corn: String(s.barn_corn),
    straw: String(s.straw),
    hay: String(s.hay),
    manure: String(s.manure),
    eggs: String(s.eggs),
    milk: String(s.milk),
  };
}

export function DevFinanceModal({ open, onClose }: DevFinanceModalProps) {
  const [tab, setTab] = useState<'cash' | 'stock'>('cash');
  const [cash, setCash] = useState<number>(() => GAME_STATE.cash);
  const [season, setSeason] = useState<SeasonId>(() => GAME_STATE.poraRoku);
  const [weather, setWeather] = useState<WeatherId>(() => GAME_STATE.weather);
  const [amountInput, setAmountInput] = useState<string>('5000');
  const [stock, setStock] = useState<ResourceSnapshot>(() => readResources());
  const [stockInputs, setStockInputs] = useState<Record<DevResourceKey, string>>(() => readResourceStrings());

  const syncInputsFromState = () => {
    setStock(readResources());
    setStockInputs(readResourceStrings());
  };

  useEffect(() => {
    if (!open) return;
    setCash(GAME_STATE.cash);
    setSeason(GAME_STATE.poraRoku);
    setWeather(GAME_STATE.weather);
    syncInputsFromState();
    const id = window.setInterval(() => {
      setCash(GAME_STATE.cash);
      setSeason(GAME_STATE.poraRoku);
      setWeather(GAME_STATE.weather);
      setStock(readResources());
    }, 150);
    return () => window.clearInterval(id);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const parsedAmount = Number(amountInput.replace(',', '.').replace(/\s+/g, ''));
  const validAmount = Number.isFinite(parsedAmount);

  const applyAdd = (delta: number) => {
    devAddCash(delta);
    setCash(GAME_STATE.cash);
  };

  const applySet = (val: number) => {
    devSetCash(val);
    setCash(GAME_STATE.cash);
  };

  const applyResAdjust = (key: DevResourceKey, delta: number) => {
    devAdjustResource(key, delta);
    const nextVal = getDevResource(key);
    setStock(readResources());
    setStockInputs((prev) => ({ ...prev, [key]: String(nextVal) }));
  };

  const applyResSet = (key: DevResourceKey) => {
    const raw = Number((stockInputs[key] || '').replace(',', '.').replace(/\s+/g, ''));
    if (!Number.isFinite(raw)) return;
    devSetResource(key, raw);
    const nextVal = getDevResource(key);
    setStock(readResources());
    setStockInputs((prev) => ({ ...prev, [key]: String(nextVal) }));
  };

  const applyAllPreset = (zero: boolean) => {
    RESOURCE_DEFS.forEach((r) => {
      devSetResource(r.key, zero ? 0 : r.presetVal, true);
    });
    syncInputsFromState();
    logMsg(zero ? '[DEV] Wyzerowano wszystkie zapasy.' : '[DEV] Ustawiono testowy zestaw zapasów.', zero ? 'warn' : 'good');
  };

  return (
    <div
      className="dev-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Okno deweloperskie — testy"
      onClick={onClose}
    >
      <div className="window dev-modal" onClick={(e) => e.stopPropagation()}>
        <div className="titlebar">
          <span>DEV · NARZĘDZIA TESTOWE</span>
          <button type="button" className="btn dev-close" onClick={onClose} title="Zamknij [Esc]">
            ✕
          </button>
        </div>

        <div className="dev-body">
          <div className="dev-tabs">
            <button
              type="button"
              className={`btn${tab === 'cash' ? ' on' : ''}`}
              onClick={() => setTab('cash')}
            >
              Finanse i sezon
            </button>
            <button
              type="button"
              className={`btn${tab === 'stock' ? ' on' : ''}`}
              onClick={() => setTab('stock')}
            >
              Ziarno, zapasy i hodowla
            </button>
          </div>

          {tab === 'cash' ? (
            <>
              <div className="box">
                <h3>Aktualne saldo gospodarstwa</h3>
                <div className={`lcd${cash < 0 ? ' neg' : ''}`}>{fmtMoney(cash)}</div>
              </div>

              <div className="box">
                <h3>Pora roku i pogoda (testy)</h3>
                <div className="dev-grid">
                  {CONFIG.SEASONS_ORDER.map((sid) => (
                    <button
                      key={sid}
                      type="button"
                      className={`btn${season === sid ? ' on' : ''}`}
                      onClick={() => {
                        devSetSeason(sid);
                        setSeason(GAME_STATE.poraRoku);
                        setWeather(GAME_STATE.weather);
                      }}
                    >
                      {CONFIG.SEASONS[sid].upper}
                    </button>
                  ))}
                </div>
                <div className="dev-grid3" style={{ marginTop: 4 }}>
                  {(
                    [
                      ['sunny', 'Słonecznie'],
                      ['rain', 'Deszcz'],
                      ['snow', 'Śnieg'],
                    ] as const
                  ).map(([wid, lbl]) => (
                    <button
                      key={wid}
                      type="button"
                      className={`btn${weather === wid ? ' on' : ''}`}
                      onClick={() => {
                        devSetWeather(wid);
                        setWeather(GAME_STATE.weather);
                      }}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="box">
                <h3>Szybkie korekty</h3>
                <div className="dev-grid">
                  <button type="button" className="btn" onClick={() => applyAdd(500)}>
                    +500 PLN
                  </button>
                  <button type="button" className="btn" onClick={() => applyAdd(2000)}>
                    +2 000 PLN
                  </button>
                  <button type="button" className="btn" onClick={() => applyAdd(10000)}>
                    +10 000 PLN
                  </button>
                  <button type="button" className="btn" onClick={() => applyAdd(25000)}>
                    +25 000 PLN
                  </button>
                  <button type="button" className="btn danger" onClick={() => applyAdd(-500)}>
                    −500 PLN
                  </button>
                  <button type="button" className="btn danger" onClick={() => applyAdd(-2000)}>
                    −2 000 PLN
                  </button>
                </div>
              </div>

              <div className="box">
                <h3>Dowolna kwota (PLN)</h3>
                <div className="dev-input-row">
                  <input
                    type="number"
                    step="100"
                    className="dev-input"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && validAmount) {
                        applySet(parsedAmount);
                      }
                    }}
                  />
                </div>
                <div className="dev-grid3">
                  <button
                    type="button"
                    className="btn"
                    disabled={!validAmount}
                    onClick={() => validAmount && applyAdd(parsedAmount)}
                  >
                    Dodaj (+)
                  </button>
                  <button
                    type="button"
                    className="btn danger"
                    disabled={!validAmount}
                    onClick={() => validAmount && applyAdd(-parsedAmount)}
                  >
                    Odejmij (−)
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={!validAmount}
                    onClick={() => validAmount && applySet(parsedAmount)}
                  >
                    Ustaw (=)
                  </button>
                </div>
              </div>

              <div className="box">
                <h3>Presety testowe</h3>
                <div className="dev-grid">
                  <button type="button" className="btn" onClick={() => applySet(1500)}>
                    Start (1 500 PLN)
                  </button>
                  <button type="button" className="btn" onClick={() => applySet(50000)}>
                    Bogaty (50 000 PLN)
                  </button>
                  <button type="button" className="btn" onClick={() => applySet(0)}>
                    Wyzeruj (0 PLN)
                  </button>
                  <button type="button" className="btn danger" onClick={() => applySet(-500)}>
                    Debet (−500 PLN)
                  </button>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="box">
                <h3>Materiał siewny, stodoła i produkty</h3>
                <div className="dev-res-list">
                  {RESOURCE_DEFS.map((r) => (
                    <div key={r.key} className="dev-res-row">
                      <div className="dev-res-head">
                        <span>{r.label}</span>
                        <b>
                          {stock[r.key]} {r.unit}
                        </b>
                      </div>
                      <div className="dev-res-ctrls">
                        <button
                          type="button"
                          className="btn danger"
                          onClick={() => applyResAdjust(r.key, -r.step)}
                        >
                          −{r.step}
                        </button>
                        <button type="button" className="btn" onClick={() => applyResAdjust(r.key, r.step)}>
                          +{r.step}
                        </button>
                        <button type="button" className="btn" onClick={() => applyResAdjust(r.key, r.bigStep)}>
                          +{r.bigStep}
                        </button>
                        <input
                          type="number"
                          min={0}
                          className="dev-res-input"
                          value={stockInputs[r.key]}
                          onChange={(e) =>
                            setStockInputs((prev) => ({
                              ...prev,
                              [r.key]: e.target.value,
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') applyResSet(r.key);
                          }}
                        />
                        <button type="button" className="btn" onClick={() => applyResSet(r.key)}>
                          Ustaw
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="box">
                <h3>Szybkie zestawy</h3>
                <div className="dev-grid">
                  <button type="button" className="btn" onClick={() => applyAllPreset(false)}>
                    Pełny zestaw testowy
                  </button>
                  <button type="button" className="btn danger" onClick={() => applyAllPreset(true)}>
                    Wyzeruj zapasy
                  </button>
                </div>
              </div>
            </>
          )}

          <div className="dev-footer">
            <span className="help">Skrót: F9 otwórz/zamknij · Esc zamknij</span>
            <button type="button" className="btn dev-done" onClick={onClose}>
              Zamknij
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

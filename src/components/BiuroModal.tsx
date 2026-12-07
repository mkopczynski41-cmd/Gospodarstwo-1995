import { useEffect, useState } from 'react';
import {
  ANIMAL_PRODUCTS,
  CONFIG,
  CROPS,
  EQUIP,
  LAYOUT,
  LIVESTOCK,
  PLANTS,
  ST,
  ST_NAMES,
  VEH,
} from '../game/config';
import {
  ACTIONS,
  effectiveAnimalPrice,
  effectiveCropPrice,
  effectiveFuelPrice,
  effectiveProcessedPrice,
  ensureFinanceDay,
  fieldBusy,
  focusCameraOnField,
  getActiveRadioEvents,
  getSectorLabel,
} from '../game/engine';
import {
  equipmentFreeCount,
  equipmentOwnedCount,
  GAME_STATE,
  getOwnedVehicleIds,
  getWorkerForVehicle,
  isTractor,
  isTruck,
  pigAvgWeight,
  pigReadyCount,
  totalGameDays,
  vehicleDisplayName,
  vehicleKindOf,
} from '../game/state';
import type {
  CropId,
  EquipmentId,
  LivestockId,
  PlantId,
  ShuttleRoute,
  ShuttleSourceFilter,
  VehicleId,
} from '../game/types';
import { fmtKg, fmtMoney, fmtPrice } from '../game/utils';

type BiuroTab = 'pola' | 'flota' | 'magazyny' | 'finanse';

interface BiuroModalProps {
  open: boolean;
  onClose: () => void;
}

const CROP_IDS: CropId[] = ['wheat', 'potato', 'rapeseed', 'beet', 'corn'];
const PLANT_IDS: PlantId[] = ['mill', 'dairy', 'distillery', 'oilmill'];
const LIVESTOCK_IDS: LivestockId[] = ['coop', 'pigsty', 'cowshed', 'pigsty_pgr', 'cowshed_pgr'];

const EQUIP_LIST: EquipmentId[] = [
  'plow',
  'seeder',
  'planter',
  'digger',
  'trailer',
  'baler',
  'spreader',
  'mower',
  'tedder',
  'beet_harvester',
  'forage_harvester',
];

function formatDurationShort(daysLeft: number): string {
  const hrs = Math.max(0, Math.round(daysLeft * 24));
  const d = Math.floor(hrs / 24);
  const h = hrs % 24;
  return d > 0 ? `${d}d ${h}h` : `${h}h`;
}

function summarizeFieldState(fid: number): {
  stateText: string;
  stateKind: 'ok' | 'warn' | 'frozen' | 'neutral';
  activeCrop: CropId | null;
  manuredCount: number;
  fertCount: number;
  totalTiles: number;
} {
  const S = GAME_STATE;
  const f = LAYOUT.fields[fid];
  const fs = S.fields[fid];
  const tiles = fs.tiles;
  const totalTiles = tiles.length;
  const manuredCount = tiles.filter((t) => t.manured).length;
  const fertCount = tiles.filter((t) => (t.fert || 0) > 0).length;

  const counts = new Map<number, number>();
  let cropCount = 0;
  let growthSum = 0;
  const cropFreq = new Map<CropId, number>();

  for (const t of tiles) {
    counts.set(t.s, (counts.get(t.s) || 0) + 1);
    if (t.c) {
      cropFreq.set(t.c, (cropFreq.get(t.c) || 0) + 1);
      if (t.s === ST.SOWN || t.s === ST.GROWING || t.s === ST.READY) {
        cropCount++;
        growthSum += t.g;
      }
    }
  }

  let domState: number = tiles[0]?.s ?? ST.FALLOW;
  let domCount = -1;
  counts.forEach((cnt, st) => {
    if (cnt > domCount) {
      domCount = cnt;
      domState = st;
    }
  });

  const activeCrop: CropId | null =
    Array.from(cropFreq.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  let stateText = '';
  let stateKind: 'ok' | 'warn' | 'frozen' | 'neutral' = 'neutral';

  if (f.kind === 'meadow') {
    if (domState === ST.GRASS_READY) {
      stateText = 'Trawa do koszenia (100%)';
      stateKind = 'ok';
    } else if (domState === ST.GRASS_REGROW) {
      const avgG = tiles.reduce((a, t) => a + t.g, 0) / Math.max(1, totalTiles);
      stateText = `Trawa odrasta (${Math.round(avgG * 100)}%)`;
    } else if (domState === ST.GRASS_CUT) {
      stateText = 'Skoszona trawa (przetrząśnij)';
      stateKind = 'warn';
    } else if (domState === ST.HAY_SWATH) {
      stateText = 'Pokos siana (sprasuj)';
      stateKind = 'ok';
    } else if (domState === ST.HAY_BALED) {
      stateText = 'Bele siana (zbierz D-47)';
      stateKind = 'ok';
    } else {
      stateText = ST_NAMES[domState] || 'Łąka';
    }
  } else {
    if (domState === ST.READY && activeCrop) {
      const canHarv = CROPS[activeCrop].harvestSeasons.includes(S.poraRoku);
      const canSilage =
        activeCrop === 'corn' && (CROPS.corn.silageHarvestSeasons?.includes(S.poraRoku) ?? false);
      if (canHarv) {
        stateText = `${CROPS[activeCrop].name} 100% (Gotowe do zbioru!)`;
        stateKind = 'ok';
      } else if (canSilage) {
        stateText = `${CROPS[activeCrop].name} 100% (Sieczka: Orkan Z-305!)`;
        stateKind = 'ok';
      } else {
        const hLbl = CROPS[activeCrop].harvestSeasons.map((s) => CONFIG.SEASONS[s].label).join(', ');
        stateText = `${CROPS[activeCrop].name} 100% (zbiór: ${hLbl})`;
        stateKind = 'warn';
      }
    } else if ((domState === ST.GROWING || domState === ST.SOWN) && activeCrop) {
      const avgG = growthSum / Math.max(1, cropCount);
      const pct = Math.min(100, Math.round(avgG * 100));
      if (activeCrop === 'corn' && S.poraRoku === 'lato' && avgG >= CONFIG.SILAGE_MIN_GROWTH) {
        stateText = `${CROPS[activeCrop].name} ${pct}% (sieczka: Orkan Z-305!)`;
        stateKind = 'ok';
      } else {
        stateText = `${CROPS[activeCrop].name} ${pct}%`;
      }
    } else if (domState === ST.DUG) {
      stateText = 'Wykopane ziemniaki (zbierz)';
      stateKind = 'ok';
    } else if (domState === ST.SWATH) {
      stateText = 'Pokos słomy (prasuj/zaorz)';
      stateKind = 'warn';
    } else if (domState === ST.BALED) {
      stateText = 'Bele słomy (zbierz D-47)';
      stateKind = 'ok';
    } else if (domState === ST.PLOWED) {
      stateText = S.poraRoku === 'wiosna' ? 'Zaorane (gotowe pod siew)' : 'Zaorane (siew wiosną)';
    } else {
      stateText = 'Ugór (wymaga orki)';
    }
  }

  if (S.poraRoku === 'zima') {
    stateText = `Zamarznięte · ${stateText}`;
    stateKind = 'frozen';
  }

  return { stateText, stateKind, activeCrop, manuredCount, fertCount, totalTiles };
}

export function BiuroModal({ open, onClose }: BiuroModalProps) {
  const [tab, setTab] = useState<BiuroTab>('pola');
  const [, setTick] = useState(0);
  const [statusMsg, setStatusMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const [dispatchWorkerSlot, setDispatchWorkerSlot] = useState<1 | 2>(1);
  const [dispatchVehicleId, setDispatchVehicleId] = useState<VehicleId>('tractor');
  const [dispatchEquipId, setDispatchEquipId] = useState<EquipmentId>('plow');
  const [dispatchSeedCrop, setDispatchSeedCrop] = useState<CropId>('wheat');
  const [dispatchFieldId, setDispatchFieldId] = useState<number>(0);

  const [shuttleTruckId, setShuttleTruckId] = useState<VehicleId>('star200');
  const [shuttleSlot, setShuttleSlot] = useState<1 | 2>(GAME_STATE.starShuttle?.workerSlot || 1);
  const [shuttleRoute, setShuttleRoute] = useState<ShuttleRoute>(GAME_STATE.starShuttle?.route || 'auto');
  const [shuttleSource, setShuttleSource] = useState<ShuttleSourceFilter>(GAME_STATE.starShuttle?.source || 'auto');

  useEffect(() => {
    if (!open) return;
    ensureFinanceDay(GAME_STATE);
    const owned = getOwnedVehicleIds();
    const fieldVehicles = owned.filter((id) => !isTruck(id));
    if (fieldVehicles.length && !fieldVehicles.includes(dispatchVehicleId)) {
      setDispatchVehicleId(fieldVehicles[0]);
    }
    const trucks = owned.filter((id) => isTruck(id));
    if (trucks.length && !trucks.includes(shuttleTruckId)) {
      setShuttleTruckId(trucks[0]);
    }
    if (GAME_STATE.starShuttle) {
      setShuttleRoute(GAME_STATE.starShuttle.route);
      setShuttleSource(GAME_STATE.starShuttle.source);
      setShuttleSlot(GAME_STATE.starShuttle.workerSlot);
    }
    setStatusMsg(null);
    setTick((t) => t + 1);
    const timer = window.setInterval(() => {
      setTick((t) => t + 1);
    }, 150);
    return () => window.clearInterval(timer);
  }, [open]);

  if (!open) return null;

  const S = GAME_STATE;
  const refresh = () => setTick((t) => t + 1);
  const seasonCfg = CONFIG.SEASONS[S.poraRoku];
  const ownedFieldIds = LAYOUT.fields.map((_, i) => i).filter((i) => S.fields[i].owned);
  const unownedFieldIds = LAYOUT.fields.map((_, i) => i).filter((i) => !S.fields[i].owned);
  const ownedVehicles = getOwnedVehicleIds();
  const fieldVehicles = ownedVehicles.filter((id) => !isTruck(id));
  const trucks = ownedVehicles.filter((id) => isTruck(id));

  const validDispatchVeh = fieldVehicles.includes(dispatchVehicleId) ? dispatchVehicleId : fieldVehicles[0] || '';
  const validDispatchField = ownedFieldIds.includes(dispatchFieldId) ? dispatchFieldId : ownedFieldIds[0] ?? 0;
  const validTruck = trucks.includes(shuttleTruckId) ? shuttleTruckId : trucks[0] || '';

  const ownedEquips = EQUIP_LIST.filter((eid) => equipmentOwnedCount(eid) > 0);
  const validDispatchEquip = ownedEquips.includes(dispatchEquipId) ? dispatchEquipId : ownedEquips[0] || 'plow';

  const handleFieldClick = (fid: number) => {
    focusCameraOnField(fid);
    onClose();
  };

  const renderPolaTab = () => {
    const renderRows = (ids: number[], lockedSection: boolean) =>
      ids.map((fid) => {
        const f = LAYOUT.fields[fid];
        const fs = S.fields[fid];
        const sum = summarizeFieldState(fid);
        const sectorUnlocked = (!f.pgr || S.pgrOdblokowany) && (!f.baza || S.bazaHodowlanaOdblokowana);
        const sectorText = f.baza ? 'Baza PGR (III)' : f.pgr ? 'Sektor PGR (II)' : 'Gospodarstwo (I)';

        let rotText = 'Brak (nowe pole)';
        let rotWarn = false;
        if (f.kind === 'meadow') {
          rotText = 'Łąka trwała';
        } else if (fs.lastCrop) {
          const prevName = CROPS[fs.lastCrop]?.name || fs.lastCrop;
          const rep = fs.repeatCount || 0;
          const sameGrowing = Boolean(sum.activeCrop && sum.activeCrop === fs.lastCrop);
          if (rep >= 2 || (sameGrowing && rep >= 1)) {
            rotWarn = true;
            const pen = rep >= 3 ? '-35%' : '-20%';
            rotText = `${prevName} — UWAGA! Brak płodozmianu (${pen} plonu)`;
          } else {
            rotText = `${prevName} (zmień na inną)`;
          }
        }

        let fertText = '—';
        let fertOk = false;
        if (f.kind !== 'meadow') {
          if (sum.manuredCount >= sum.totalTiles) {
            fertText = sum.fertCount > 0 ? 'TAK (100% + słoma)' : 'TAK (100%)';
            fertOk = true;
          } else if (sum.manuredCount > 0) {
            fertText = `CZĘŚĆ (${sum.manuredCount}/${sum.totalTiles})`;
            fertOk = true;
          } else if (sum.fertCount > 0) {
            fertText = `NIE (słoma ${sum.fertCount}/${sum.totalTiles})`;
          } else {
            fertText = 'NIE';
          }
        }

        let workText = 'Wolne';
        let workKind: 'ok' | 'warn' | 'neutral' = 'neutral';
        const activeWorker = [S.worker, S.worker2].find((w) => w.active && w.fid === fid);
        const activeSkr = S.services.find((j) => !j.done && j.fid === fid);
        const activeFucha = S.contract?.kind === 'fieldwork' && S.contract.fid === fid;

        if (activeWorker) {
          workText = `Pracuje: ${activeWorker.name} (${activeWorker.taskLabel.split('(')[0].trim()})`;
          workKind = 'ok';
        } else if (activeSkr) {
          workText = 'Pracuje: Usługa SKR';
          workKind = 'ok';
        } else if (activeFucha) {
          workText = 'Zlecenie sąsiada (Fucha)';
          workKind = 'warn';
        } else if (!fs.owned) {
          workText = sectorUnlocked ? `Na sprzedaż (${fmtMoney(f.price)})` : 'Sektor zablokowany';
        }

        return (
          <tr
            key={fid}
            className="biuro-row-click"
            title="Kliknij, aby zamknąć Biuro i wycentrować kamerę na tym polu"
            onClick={() => handleFieldClick(fid)}
          >
            <td>
              <b>{f.name}</b>
              <div className="biuro-sub">
                {sectorText} · {f.w}×{f.h} ({sum.totalTiles} zag.)
              </div>
            </td>
            <td>
              <span
                className={
                  sum.stateKind === 'ok'
                    ? 'biuro-ok'
                    : sum.stateKind === 'warn'
                      ? 'biuro-amber'
                      : sum.stateKind === 'frozen'
                        ? 'biuro-ice'
                        : ''
                }
              >
                {sum.stateText}
              </span>
            </td>
            <td>
              <span className={rotWarn ? 'biuro-warn' : ''}>{rotText}</span>
            </td>
            <td>
              <span className={fertOk ? 'biuro-ok' : ''}>{fertText}</span>
            </td>
            <td>
              <span className={workKind === 'ok' ? 'biuro-ok' : workKind === 'warn' ? 'biuro-amber' : ''}>
                {lockedSection && !sectorUnlocked ? 'Sektor zablokowany' : workText}
              </span>
            </td>
          </tr>
        );
      });

    return (
      <div className="biuro-stack">
        <div className="biuro-hint">
          Kliknięcie wybranego wiersza pola lub łąki zamyka Biuro i natychmiast centruje kamerę mapy na tym terenie.
        </div>

        <div className="box">
          <h3>Pola i łąki posiadane ({ownedFieldIds.length})</h3>
          <div className="biuro-table-wrap">
            <table className="biuro-table">
              <thead>
                <tr>
                  <th>Nazwa i Sektor</th>
                  <th>Aktualna uprawa / stan</th>
                  <th>Poprzednia uprawa (płodozmian)</th>
                  <th>Żyzność / Obornik</th>
                  <th>Status pracy</th>
                </tr>
              </thead>
              <tbody>{renderRows(ownedFieldIds, false)}</tbody>
            </table>
          </div>
        </div>

        {unownedFieldIds.length > 0 && (
          <div className="box">
            <h3>Pola na sprzedaż i sektory zablokowane ({unownedFieldIds.length})</h3>
            <div className="biuro-table-wrap">
              <table className="biuro-table">
                <thead>
                  <tr>
                    <th>Nazwa i Sektor</th>
                    <th>Aktualna uprawa / stan</th>
                    <th>Poprzednia uprawa (płodozmian)</th>
                    <th>Żyzność / Obornik</th>
                    <th>Status / Wykup</th>
                  </tr>
                </thead>
                <tbody>{renderRows(unownedFieldIds, true)}</tbody>
              </table>
            </div>
          </div>
        )}

        <div className="box">
          <h3>Kalendarz agrotechniczny upraw (aktualna pora: {seasonCfg.upper})</h3>
          <div className="biuro-table-wrap">
            <table className="biuro-table">
              <thead>
                <tr>
                  <th>Uprawa</th>
                  <th>Siew / sadzenie</th>
                  <th>Okno zbioru</th>
                  <th>Czas wzrostu</th>
                  <th>Sprzęt do zbioru</th>
                  <th>Status teraz</th>
                </tr>
              </thead>
              <tbody>
                {CROP_IDS.map((cid) => {
                  const cr = CROPS[cid];
                  const canSowNow = cr.sowSeasons.includes(S.poraRoku);
                  const canHarvestNow = cr.harvestSeasons.includes(S.poraRoku);
                  const canSilageNow =
                    cid === 'corn' && (cr.silageHarvestSeasons?.includes(S.poraRoku) ?? false);
                  const sowLabels = cr.sowSeasons.map((s) => CONFIG.SEASONS[s].label).join(', ');
                  const harvLabels =
                    cid === 'corn'
                      ? 'Lato (sieczka Orkan) / Jesień (ziarno)'
                      : cr.harvestSeasons.map((s) => CONFIG.SEASONS[s].label).join(', ');
                  const sowEquip = cid === 'potato' ? 'Sadzarka / SKR' : 'Siewnik zbożowy';
                  return (
                    <tr key={cid}>
                      <td>
                        <b>{cr.name}</b>
                        <div className="biuro-sub">Siew: {sowEquip}</div>
                      </td>
                      <td>{sowLabels}</td>
                      <td>{harvLabels}</td>
                      <td>{cr.growDays} dni</td>
                      <td>{cr.harvestHint.replace(/^Zbiór:\s*/i, '')}</td>
                      <td>
                        {S.poraRoku === 'zima' ? (
                          <span className="biuro-ice">Zima (mróz — brak prac polowych)</span>
                        ) : canSowNow ? (
                          <span className="biuro-ok">Czas siewu (zbiór później)</span>
                        ) : canHarvestNow ? (
                          <span className="biuro-ok">Czas zbiorów!</span>
                        ) : canSilageNow ? (
                          <span className="biuro-ok">Zbiór na sieczkę (Orkan Z-305)</span>
                        ) : (
                          <span className="biuro-amber">Wzrost / oczekiwanie na zbiór</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  const renderFlotaTab = () => {
    const worker1 = S.worker;
    const worker2 = S.worker2;
    const activeWorkerSlot: 1 | 2 = dispatchWorkerSlot === 2 && S.bazaHodowlanaOdblokowana ? 2 : 1;

    const handleFieldDispatch = () => {
      if (!validDispatchVeh) return;
      const equipArg = isTractor(validDispatchVeh) ? validDispatchEquip : undefined;
      const res = ACTIONS.remoteAssignWorker(
        activeWorkerSlot,
        validDispatchVeh,
        validDispatchField,
        equipArg,
        dispatchSeedCrop,
      );
      setStatusMsg({ text: res.msg, ok: res.ok });
      refresh();
    };

    const handleShuttleSave = () => {
      ACTIONS.setStarShuttleConfig(shuttleRoute, shuttleSource, shuttleSlot);
      setStatusMsg({ text: 'Zapisano konfigurację trasy wahadła Star 200.', ok: true });
      refresh();
    };

    const handleShuttleStart = () => {
      if (!validTruck) return;
      const res = ACTIONS.remoteAssignShuttle(shuttleSlot, validTruck, shuttleRoute, shuttleSource);
      setStatusMsg({ text: res.msg, ok: res.ok });
      refresh();
    };

    return (
      <div className="biuro-stack">
        {statusMsg && (
          <div className={`biuro-banner ${statusMsg.ok ? 'ok' : 'err'}`}>{statusMsg.text}</div>
        )}

        <div className="box">
          <h3>Flota posiadanych maszyn ({ownedVehicles.length})</h3>
          <div className="biuro-table-wrap">
            <table className="biuro-table">
              <thead>
                <tr>
                  <th>Nazwa</th>
                  <th>Lokalizacja (sektor)</th>
                  <th>Paliwo (%)</th>
                  <th>Stan tech. (%)</th>
                  <th>Narzędzie / Ładunek</th>
                  <th>Operator</th>
                  <th>Akcja</th>
                </tr>
              </thead>
              <tbody>
                {ownedVehicles.map((vid) => {
                  const v = S.vehicles[vid];
                  const kind = vehicleKindOf(vid);
                  const C = VEH[kind];
                  const fuelPct = Math.round((v.fuel / C.tankL) * 100);
                  const condPct = Math.floor(v.cond);
                  const wk = getWorkerForVehicle(vid);
                  const isPlayerHere = S.active === vid;
                  const implName =
                    kind === 'combine'
                      ? 'Heder zbożowy'
                      : kind === 'star200'
                        ? 'Skrzynia / Cysterna'
                        : v.implement
                          ? EQUIP[v.implement]?.name || v.implement
                          : 'Brak narzędzia';
                  const loadStr =
                    v.load.kg > 0 && v.load.crop
                      ? `${Math.round(v.load.kg)} ${v.load.crop === 'milk' || v.load.crop === 'oil' ? 'L' : 'kg'} (${v.load.crop})`
                      : 'pusto';
                  const wkSlot: 1 | 2 | undefined = wk === S.worker ? 1 : wk === S.worker2 ? 2 : undefined;

                  return (
                    <tr key={vid}>
                      <td>
                        <b>{vehicleDisplayName(vid)}</b>
                      </td>
                      <td>{getSectorLabel(v.x, v.y)}</td>
                      <td>
                        <span className={fuelPct < 20 ? 'biuro-warn' : ''}>
                          {fuelPct}% ({Math.round(v.fuel)} L)
                        </span>
                      </td>
                      <td>
                        <span className={v.broken || condPct < 25 ? 'biuro-warn' : ''}>
                          {condPct}%{v.broken ? ' (AWARIA!)' : ''}
                        </span>
                      </td>
                      <td>
                        {implName}
                        <div className="biuro-sub">Ładunek: {loadStr}</div>
                      </td>
                      <td>
                        {wk ? (
                          <span className="biuro-ok">
                            {wk.name}: {wk.taskLabel}
                          </span>
                        ) : isPlayerHere ? (
                          <span className="biuro-amber">Gospodarz (Ty)</span>
                        ) : (
                          'Wolny'
                        )}
                      </td>
                      <td>
                        {wk && wkSlot ? (
                          <button
                            type="button"
                            className="btn danger"
                            onClick={() => {
                              ACTIONS.stopWorker(wkSlot);
                              setStatusMsg({ text: `Odwołano pracownika: ${wk.name}.`, ok: true });
                              refresh();
                            }}
                          >
                            Odwołaj
                          </button>
                        ) : isPlayerHere ? (
                          <span className="biuro-sub">W kabinie</span>
                        ) : (
                          <button
                            type="button"
                            className="btn"
                            onClick={() => {
                              ACTIONS.remoteSwitchVehicle(vid);
                              setStatusMsg({ text: `Przesiediono do: ${vehicleDisplayName(vid)}.`, ok: true });
                              refresh();
                            }}
                          >
                            Wsiądź
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="biuro-grid2">
          <div className="box">
            <h3>Pracownicy AI i Zdalna Dyspozytornia Polowa</h3>
            <div className="biuro-worker-cards">
              <div className="biuro-worker-card">
                <div>
                  <b>{worker1.name}</b> ({fmtMoney(worker1.dailyWage)}/dzień)
                  <div className="biuro-sub">
                    {!S.pgrOdblokowany
                      ? 'Wymaga odblokowania Etapu II (Tereny PGR)'
                      : !worker1.hired
                        ? 'Niezatrudniony'
                        : worker1.active
                          ? `Pracuje: ${worker1.taskLabel}`
                          : 'Zatrudniony — wolny'}
                  </div>
                </div>
                <div className="biuro-btn-group">
                  {S.pgrOdblokowany && !worker1.hired && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        ACTIONS.hireWorker(1);
                        refresh();
                      }}
                    >
                      Zatrudnij
                    </button>
                  )}
                  {worker1.hired && worker1.active && (
                    <button
                      type="button"
                      className="btn danger"
                      onClick={() => {
                        ACTIONS.stopWorker(1);
                        refresh();
                      }}
                    >
                      Odwołaj
                    </button>
                  )}
                  {worker1.hired && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        ACTIONS.dismissWorker(1);
                        refresh();
                      }}
                    >
                      Zwolnij
                    </button>
                  )}
                </div>
              </div>

              <div className="biuro-worker-card">
                <div>
                  <b>{worker2.name}</b> ({fmtMoney(worker2.dailyWage)}/dzień)
                  <div className="biuro-sub">
                    {!S.bazaHodowlanaOdblokowana
                      ? 'Wymaga odblokowania Etapu III (Baza Hodowlana PGR)'
                      : !worker2.hired
                        ? 'Niezatrudniony'
                        : worker2.active
                          ? `Pracuje: ${worker2.taskLabel}`
                          : 'Zatrudniony — wolny'}
                  </div>
                </div>
                <div className="biuro-btn-group">
                  {S.bazaHodowlanaOdblokowana && !worker2.hired && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        ACTIONS.hireWorker(2);
                        refresh();
                      }}
                    >
                      Zatrudnij
                    </button>
                  )}
                  {worker2.hired && worker2.active && (
                    <button
                      type="button"
                      className="btn danger"
                      onClick={() => {
                        ACTIONS.stopWorker(2);
                        refresh();
                      }}
                    >
                      Odwołaj
                    </button>
                  )}
                  {worker2.hired && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        ACTIONS.dismissWorker(2);
                        refresh();
                      }}
                    >
                      Zwolnij
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="biuro-form">
              <label>
                <span>Pracownik:</span>
                <select
                  className="biuro-select"
                  value={activeWorkerSlot}
                  onChange={(e) => setDispatchWorkerSlot(Number(e.target.value) as 1 | 2)}
                >
                  <option value={1}>
                    {worker1.name} {!worker1.hired ? '(niezatrudniony)' : worker1.active ? '(zajęty)' : '(wolny)'}
                  </option>
                  {S.bazaHodowlanaOdblokowana && (
                    <option value={2}>
                      {worker2.name} {!worker2.hired ? '(niezatrudniony)' : worker2.active ? '(zajęty)' : '(wolny)'}
                    </option>
                  )}
                </select>
              </label>

              <label>
                <span>Maszyna (ciągnik/kombajn):</span>
                <select
                  className="biuro-select"
                  value={validDispatchVeh}
                  onChange={(e) => setDispatchVehicleId(e.target.value)}
                >
                  {fieldVehicles.map((vid) => (
                    <option key={vid} value={vid}>
                      {vehicleDisplayName(vid)}
                    </option>
                  ))}
                </select>
              </label>

              {validDispatchVeh && isTractor(validDispatchVeh) && (
                <label>
                  <span>Narzędzie / Zadanie:</span>
                  <select
                    className="biuro-select"
                    value={validDispatchEquip}
                    onChange={(e) => setDispatchEquipId(e.target.value)}
                  >
                    {ownedEquips.map((eid) => (
                      <option key={eid} value={eid}>
                        {EQUIP[eid].name} ({EQUIP[eid].verb}, wolne: {equipmentFreeCount(eid)}/{equipmentOwnedCount(eid)})
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {validDispatchVeh && isTractor(validDispatchVeh) && validDispatchEquip === 'seeder' && (
                <label>
                  <span>Zasiew (materiał siewny):</span>
                  <select
                    className="biuro-select"
                    value={dispatchSeedCrop}
                    onChange={(e) => setDispatchSeedCrop(e.target.value as CropId)}
                  >
                    {(['wheat', 'rapeseed', 'beet', 'corn'] as CropId[]).map((cid) => {
                      const inSeason = CROPS[cid].sowSeasons.includes(S.poraRoku);
                      const sLbl = CROPS[cid].sowSeasons.map((s) => CONFIG.SEASONS[s].label).join('/');
                      return (
                        <option key={cid} value={cid}>
                          {CROPS[cid].name} (zapas: {S.seeds[cid]} por. · siew: {sLbl}
                          {inSeason ? '' : ' — POZA SEZONEM'})
                        </option>
                      );
                    })}
                  </select>
                </label>
              )}

              <label>
                <span>Pole / Łąka:</span>
                <select
                  className="biuro-select"
                  value={validDispatchField}
                  onChange={(e) => setDispatchFieldId(Number(e.target.value))}
                >
                  {ownedFieldIds.map((fid) => (
                    <option key={fid} value={fid}>
                      {LAYOUT.fields[fid].name}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                className="btn"
                disabled={!S.pgrOdblokowany || !validDispatchVeh}
                onClick={handleFieldDispatch}
              >
                Wyślij pracownika na pole
              </button>
            </div>
          </div>

          <div className="box">
            <h3>Wahadło Logistyczne — Ciężarówka Star 200</h3>
            {!S.przetworniaOdblokowana ? (
              <div className="biuro-sub">
                Automatyczne kursy logistyczne Stara 200 odblokowują się po wykupieniu Strefy Przemysłowej (Etap IV — 120 000 PLN).
              </div>
            ) : trucks.length === 0 ? (
              <div className="biuro-sub">
                Nie posiadasz jeszcze ciężarówki Star 200. Kup ją w sklepie Agroma przy Skupie lub w Strefie Przemysłowej.
              </div>
            ) : (
              <div className="biuro-form">
                <label>
                  <span>Ciężarówka:</span>
                  <select
                    className="biuro-select"
                    value={validTruck}
                    onChange={(e) => setShuttleTruckId(e.target.value)}
                  >
                    {trucks.map((vid) => (
                      <option key={vid} value={vid}>
                        {vehicleDisplayName(vid)}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  <span>Kierowca:</span>
                  <select
                    className="biuro-select"
                    value={shuttleSlot}
                    onChange={(e) => setShuttleSlot(Number(e.target.value) as 1 | 2)}
                  >
                    <option value={1}>
                      {worker1.name} {!worker1.hired ? '(niezatrudniony)' : worker1.active ? '(zajęty)' : '(wolny)'}
                    </option>
                    {S.bazaHodowlanaOdblokowana && (
                      <option value={2}>
                        {worker2.name} {!worker2.hired ? '(niezatrudniony)' : worker2.active ? '(zajęty)' : '(wolny)'}
                      </option>
                    )}
                  </select>
                </label>

                <label>
                  <span>Trasa wahadła:</span>
                  <select
                    className="biuro-select"
                    value={shuttleRoute}
                    onChange={(e) => setShuttleRoute(e.target.value as ShuttleRoute)}
                  >
                    <option value="auto">Logistyka Przemysłowa (Auto)</option>
                    <option value="milk_dairy">Mleko → Mleczarnia</option>
                    <option value="wheat_mill">Pszenica → Młyn i Piekarnia</option>
                    <option value="rapeseed_oilmill">Rzepak → Olejarnia</option>
                    <option value="potato_distillery">Ziemniaki → Gorzelnia</option>
                    <option value="export_products">Gotowe wyroby → Eksport Hurtowy</option>
                  </select>
                </label>

                {shuttleRoute === 'milk_dairy' && (
                  <label>
                    <span>Źródło mleka:</span>
                    <select
                      className="biuro-select"
                      value={shuttleSource}
                      onChange={(e) => setShuttleSource(e.target.value as ShuttleSourceFilter)}
                    >
                      <option value="auto">Automatycznie (największy zbiornik)</option>
                      {S.bazaHodowlanaOdblokowana && (
                        <option value="cowshed_pgr">Obora PGR (Baza Hodowlana)</option>
                      )}
                      {S.livestock.cowshed.unlocked && <option value="cowshed">Obora rodzinna</option>}
                      <option value="barn">Zbiornik przy gospodarstwie</option>
                    </select>
                  </label>
                )}

                <div className="biuro-btn-group">
                  <button type="button" className="btn" onClick={handleShuttleSave}>
                    Zapisz schemat
                  </button>
                  <button type="button" className="btn" onClick={handleShuttleStart}>
                    Uruchom wahadło
                  </button>
                  {(worker1.mode === 'shuttle' && worker1.active) || (worker2.mode === 'shuttle' && worker2.active) ? (
                    <button
                      type="button"
                      className="btn danger"
                      onClick={() => {
                        if (worker1.mode === 'shuttle' && worker1.active) ACTIONS.stopWorker(1);
                        if (worker2.mode === 'shuttle' && worker2.active) ACTIONS.stopWorker(2);
                        refresh();
                      }}
                    >
                      Zatrzymaj wahadło
                    </button>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderMagazynyTab = () => {
    const seasonIdx = CONFIG.SEASONS_ORDER.indexOf(S.poraRoku);
    const dayInYear = seasonIdx * CONFIG.DAYS_PER_SEASON + S.dzienPory;
    const daysPerYear = CONFIG.DAYS_PER_SEASON * CONFIG.SEASONS_ORDER.length;
    const daysToWinterEnd = Math.max(1, daysPerYear - dayInYear + 1);

    const wheatDaily =
      S.livestock.coop.count * LIVESTOCK.coop.feedPerDay +
      S.livestock.pigsty.count * (LIVESTOCK.pigsty.feed2PerDay || 0) +
      S.livestock.cowshed.count * (LIVESTOCK.cowshed.feed2PerDay || 0) +
      S.livestock.pigsty_pgr.count * (LIVESTOCK.pigsty_pgr.feed2PerDay || 0) +
      S.livestock.cowshed_pgr.count * (LIVESTOCK.cowshed_pgr.feed2PerDay || 0);

    const potatoDaily =
      S.livestock.pigsty.count * LIVESTOCK.pigsty.feedPerDay +
      S.livestock.pigsty_pgr.count * LIVESTOCK.pigsty_pgr.feedPerDay;

    const hayDaily =
      S.livestock.cowshed.count * LIVESTOCK.cowshed.feedPerDay +
      S.livestock.cowshed_pgr.count * LIVESTOCK.cowshed_pgr.feedPerDay;

    const strawDaily =
      S.livestock.pigsty.count * (LIVESTOCK.pigsty.beddingPerDay || 0) +
      S.livestock.cowshed.count * (LIVESTOCK.cowshed.beddingPerDay || 0) +
      S.livestock.pigsty_pgr.count * (LIVESTOCK.pigsty_pgr.beddingPerDay || 0) +
      S.livestock.cowshed_pgr.count * (LIVESTOCK.cowshed_pgr.beddingPerDay || 0);

    const wheatTotal =
      S.barn.wheat +
      S.livestock.coop.feed +
      (S.livestock.pigsty.feed2 || 0) +
      (S.livestock.cowshed.feed2 || 0) +
      (S.livestock.pigsty_pgr.feed2 || 0) +
      (S.livestock.cowshed_pgr.feed2 || 0);

    const potatoTotal = S.barn.potato + S.livestock.pigsty.feed + S.livestock.pigsty_pgr.feed;
    const hayTotal = S.hay + S.livestock.cowshed.feed + S.livestock.cowshed_pgr.feed;
    const strawTotal =
      S.straw +
      (S.livestock.pigsty.bedding || 0) +
      (S.livestock.cowshed.bedding || 0) +
      (S.livestock.pigsty_pgr.bedding || 0) +
      (S.livestock.cowshed_pgr.bedding || 0);

    const feedBalances = [
      { name: 'Pszenica (śruta / ziarno)', total: wheatTotal, barn: S.barn.wheat, daily: wheatDaily },
      { name: 'Ziemniaki (świnie)', total: potatoTotal, barn: S.barn.potato, daily: potatoDaily },
      { name: 'Siano (krowy mleczne)', total: hayTotal, barn: S.hay, daily: hayDaily },
      { name: 'Słoma (ściółka)', total: strawTotal, barn: S.straw, daily: strawDaily },
    ];

    return (
      <div className="biuro-stack">
        <div className="box">
          <h3>
            Bilans pasz i ściółki do końca Zimy (pozostało {daysToWinterEnd} dni do Wiosny R{S.rok + 1})
          </h3>
          <div className="biuro-table-wrap">
            <table className="biuro-table">
              <thead>
                <tr>
                  <th>Surowiec</th>
                  <th>W stodole</th>
                  <th>Łącznie (+ zasobniki)</th>
                  <th>Zużycie / dzień</th>
                  <th>Wystarczy na</th>
                  <th>Ocena na Zimę</th>
                </tr>
              </thead>
              <tbody>
                {feedBalances.map((b) => {
                  const daysCover = b.daily > 0 ? b.total / b.daily : Infinity;
                  const short = b.daily > 0 && daysCover < daysToWinterEnd;
                  const deficit = b.daily > 0 ? Math.max(0, Math.ceil(b.daily * daysToWinterEnd - b.total)) : 0;
                  return (
                    <tr key={b.name}>
                      <td>
                        <b>{b.name}</b>
                      </td>
                      <td>{fmtKg(b.barn)}</td>
                      <td>{fmtKg(b.total)}</td>
                      <td>{b.daily > 0 ? `${Math.round(b.daily)} kg/d` : '0 kg/d'}</td>
                      <td>
                        <span className={short ? 'biuro-warn' : b.daily > 0 ? 'biuro-ok' : ''}>
                          {b.daily <= 0 ? '∞ (brak zwierząt)' : `${daysCover.toFixed(1)} dni`}
                        </span>
                      </td>
                      <td>
                        {b.daily <= 0 ? (
                          'Brak zużycia'
                        ) : short ? (
                          <span className="biuro-warn">BRAK! Brakuje ok. {fmtKg(deficit)}</span>
                        ) : (
                          <span className="biuro-ok">Wystarczy do końca Zimy</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="biuro-grid2">
          <div className="box">
            <h3>Łączny stan magazynów (Stodoła + Silos + Materiał siewny)</h3>
            <div className="biuro-kv-grid">
              {CROP_IDS.map((cid) => (
                <div className="row" key={cid}>
                  <span>{CROPS[cid].name}</span>
                  <b>
                    {fmtKg(S.barn[cid])} (siew: {S.seeds[cid]} por.)
                  </b>
                </div>
              ))}
              <div className="row">
                <span>Słoma / Siano</span>
                <b>
                  {fmtKg(S.straw)} / {fmtKg(S.hay)}
                </b>
              </div>
              <div className="row">
                <span>Obornik (Gospodarstwo / PGR)</span>
                <b>
                  {fmtKg(S.manure)} / {S.bazaHodowlanaOdblokowana ? fmtKg(S.manurePgr) : '—'}
                </b>
              </div>
              <div className="row">
                <span>Jaja / Zbiornik mleka</span>
                <b>
                  {Math.floor(S.products.eggs)} szt. / {Math.floor(S.products.milk)} L
                </b>
              </div>
            </div>
          </div>

          <div className="box">
            <h3>Przetwórnia (Etap IV)</h3>
            {!S.przetworniaOdblokowana ? (
              <div className="biuro-sub">
                Zakłady przetwórcze są jeszcze zablokowane (wymagają wykupienia Strefy Przemysłowej za 120 000 PLN).
              </div>
            ) : (
              <div className="biuro-table-wrap">
                <table className="biuro-table">
                  <thead>
                    <tr>
                      <th>Zakład</th>
                      <th>Surowiec (wsad)</th>
                      <th>Gotowy wyrób</th>
                    </tr>
                  </thead>
                  <tbody>
                    {PLANT_IDS.map((pid) => {
                      const cfg = PLANTS[pid];
                      const st = S.plants[pid];
                      const pct = Math.round((st.input / cfg.inputCap) * 100);
                      return (
                        <tr key={pid}>
                          <td>
                            <b>{cfg.name}</b>
                            <div className="biuro-sub">{cfg.ratePerDay}/dzień</div>
                          </td>
                          <td>
                            {Math.round(st.input)} / {cfg.inputCap} {cfg.inputUnit} ({pct}%)
                            <div className="bar" style={{ marginBottom: 0 }}>
                              <i style={{ width: `${Math.min(100, pct)}%` }} />
                            </div>
                          </td>
                          <td>
                            <b>
                              {Math.floor(st.output)} / {cfg.outputCap} {cfg.outputUnit}
                            </b>
                            <div className="biuro-sub">{cfg.outputName}</div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="box">
          <h3>Stan hodowli w budynkach</h3>
          <div className="biuro-table-wrap">
            <table className="biuro-table">
              <thead>
                <tr>
                  <th>Budynek</th>
                  <th>Pogłowie</th>
                  <th>Pasza główna</th>
                  <th>Pszenica / Dodatki</th>
                  <th>Ściółka</th>
                  <th>Produkcja / Gotowe</th>
                </tr>
              </thead>
              <tbody>
                {LIVESTOCK_IDS.map((id) => {
                  const cfg = LIVESTOCK[id];
                  const st = S.livestock[id];
                  const isPgrBaza = id === 'pigsty_pgr' || id === 'cowshed_pgr';
                  const lockedByStage = isPgrBaza && !S.bazaHodowlanaOdblokowana;

                  let prodText = '—';
                  if (id === 'coop') {
                    prodText = `Jaja w kurniku: ${Math.floor(st.pending)} szt.`;
                  } else if (id === 'pigsty' || id === 'pigsty_pgr') {
                    const ready = pigReadyCount(S, id);
                    const avg = pigAvgWeight(S, id);
                    prodText = st.count > 0 ? `Śr. ${avg} kg · gotowe: ${ready} szt.` : 'Brak prosiąt';
                  } else {
                    prodText = `Mleko w zbiorniku: ${Math.floor(st.pending)} L`;
                  }

                  return (
                    <tr key={id}>
                      <td>
                        <b>{cfg.name}</b>
                      </td>
                      <td>
                        {lockedByStage ? (
                          <span className="biuro-sub">Wymaga Etapu III</span>
                        ) : !st.unlocked ? (
                          <span className="biuro-amber">Wymaga remontu ({fmtMoney(cfg.unlockCost)})</span>
                        ) : (
                          <b>
                            {st.count} / {cfg.maxAnimals} szt.
                          </b>
                        )}
                      </td>
                      <td>
                        {st.unlocked && !lockedByStage ? `${Math.round(st.feed)} / ${cfg.feedCap} kg` : '—'}
                      </td>
                      <td>
                        {st.unlocked && !lockedByStage && cfg.feed2Cap
                          ? `${Math.round(st.feed2 || 0)} / ${cfg.feed2Cap} kg` +
                            ((st.cornFeed || 0) > 0 || (st.beetFeed || 0) > 0
                              ? ` (+${Math.round(st.cornFeed || 0)} kuk.${st.beetFeed ? `, ${Math.round(st.beetFeed)} bur.` : ''})`
                              : '')
                          : '—'}
                      </td>
                      <td>
                        {st.unlocked && !lockedByStage && cfg.beddingCap
                          ? `${Math.round(st.bedding || 0)} / ${cfg.beddingCap} kg`
                          : '—'}
                      </td>
                      <td>{st.unlocked && !lockedByStage ? prodText : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  const renderFinanseTab = () => {
    const history = (S.historiaFinansowa || []).slice(-7);
    const totalIncome = history.reduce((a, e) => a + e.income, 0);
    const totalExpense = history.reduce((a, e) => a + e.expense, 0);
    const totalNet = totalIncome - totalExpense;
    const avgNet = history.length ? totalNet / history.length : 0;
    const maxAbsNet = Math.max(200, ...history.map((e) => Math.abs(e.income - e.expense)));

    const daysToNextSeason = CONFIG.DAYS_PER_SEASON - S.dzienPory + 1;
    const activeRadio = getActiveRadioEvents();
    const nowDays = totalGameDays();

    return (
      <div className="biuro-stack">
        <div className="biuro-grid2">
          <div className="box">
            <h3>Wykres zysku i strat (ostatnie {history.length} dni)</h3>
            <div className="biuro-chart">
              {history.map((entry) => {
                const net = entry.income - entry.expense;
                const hPct = Math.min(100, Math.max(4, Math.round((Math.abs(net) / maxAbsNet) * 100)));
                const isPos = net >= 0;
                return (
                  <div className="biuro-bar-col" key={entry.day} title={`Dzień ${entry.day}: ${net >= 0 ? '+' : ''}${fmtMoney(net)}`}>
                    <div className="biuro-bar-val">{net >= 0 ? `+${Math.round(net)}` : Math.round(net)}</div>
                    <div className="biuro-bar-half up-half">
                      {isPos && <div className="biuro-bar-fill pos" style={{ height: `${hPct}%` }} />}
                    </div>
                    <div className="biuro-bar-axis" />
                    <div className="biuro-bar-half down-half">
                      {!isPos && <div className="biuro-bar-fill neg" style={{ height: `${hPct}%` }} />}
                    </div>
                    <div className="biuro-bar-lbl">D{entry.day}</div>
                  </div>
                );
              })}
            </div>
            <div className="biuro-summary-row">
              <span>
                Przychody (7d): <b className="biuro-ok">+{fmtMoney(totalIncome)}</b>
              </span>
              <span>
                Koszty (7d): <b className="biuro-warn">-{fmtMoney(totalExpense)}</b>
              </span>
              <span>
                Śr. zysk/dzień:{' '}
                <b className={avgNet >= 0 ? 'biuro-ok' : 'biuro-warn'}>
                  {avgNet >= 0 ? '+' : ''}
                  {fmtMoney(avgNet)}
                </b>
              </span>
            </div>
          </div>

          <div className="box">
            <h3>Kalendarz, Radio i Kontrakty</h3>
            <div className="row">
              <span>Aktualna pora roku</span>
              <b>
                ROK {S.rok} · {seasonCfg.upper} (dzień {S.dzienPory}/{CONFIG.DAYS_PER_SEASON})
              </b>
            </div>
            <div className="row">
              <span>Do zmiany pory roku</span>
              <b>{daysToNextSeason} dni</b>
            </div>
            <div className="row">
              <span>Cena paliwa CPN</span>
              <b>{fmtPrice(effectiveFuelPrice())} PLN/L</b>
            </div>
            <div className="row row-sub">
              <span>Komunikaty Radia Rolniczego</span>
            </div>
            {activeRadio.length === 0 ? (
              <div className="biuro-sub">Brak aktywnych anomalii rynkowych z radia.</div>
            ) : (
              activeRadio.map((ev) => (
                <div key={ev.id} className="biuro-sub biuro-amber">
                  [RADIO] {ev.title} (jeszcze {formatDurationShort(ev.endAt - nowDays)})
                </div>
              ))
            )}
            <div className="row row-sub">
              <span>Fucha sąsiada</span>
              <b>
                {S.contract
                  ? `${S.contract.title} (${formatDurationShort(S.contract.deadlineAt - nowDays)})`
                  : S.contractOffer
                    ? `Oferta na Skupie: ${S.contractOffer.title}`
                    : 'Brak'}
              </b>
            </div>
            <div className="row">
              <span>Kontrakt sezonowy GS</span>
              <b>
                {S.seasonalContract
                  ? `${S.seasonalContract.deliveredQty}/${S.seasonalContract.targetQty} (${CONFIG.SEASONS[S.seasonalContract.deadlineSeason].label} R${S.seasonalContract.deadlineYear})`
                  : 'Brak'}
              </b>
            </div>
            <div className="row">
              <span>Bank Spółdzielczy (kredyt)</span>
              <b className={S.loan ? 'biuro-warn' : ''}>
                {S.loan
                  ? `${fmtMoney(S.loan.totalRemaining)} (${S.loan.daysLeft} rat po ${fmtMoney(S.loan.dailyInstallment)})`
                  : 'Brak kredytu'}
              </b>
            </div>
          </div>
        </div>

        <div className="box">
          <h3>Księga rachunkowa — zestawienie dzienne (ostatnie 7 dni)</h3>
          <div className="biuro-table-wrap">
            <table className="biuro-table">
              <thead>
                <tr>
                  <th>Dzień</th>
                  <th>Plony / Jaja</th>
                  <th>Mleko</th>
                  <th>Przetwórnia</th>
                  <th>Fuchy / Kontr.</th>
                  <th>Paliwo / Napr.</th>
                  <th>Zakupy / Utrzym.</th>
                  <th>Płace / SKR</th>
                  <th>Bank / Kary</th>
                  <th>Bilans netto</th>
                </tr>
              </thead>
              <tbody>
                {[...history].reverse().map((e) => {
                  const net = e.income - e.expense;
                  return (
                    <tr key={e.day}>
                      <td>
                        <b>D{e.day}</b> ({CONFIG.SEASONS[e.poraRoku]?.label || e.poraRoku} {e.dzienPory}/
                        {CONFIG.DAYS_PER_SEASON})
                      </td>
                      <td>{e.incCrops > 0 ? `+${Math.round(e.incCrops)}` : '—'}</td>
                      <td>{e.incMilk > 0 ? `+${Math.round(e.incMilk)}` : '—'}</td>
                      <td>{e.incProcessed > 0 ? `+${Math.round(e.incProcessed)}` : '—'}</td>
                      <td>{e.incContracts > 0 ? `+${Math.round(e.incContracts)}` : '—'}</td>
                      <td>{e.expFuelRepair > 0 ? `-${Math.round(e.expFuelRepair)}` : '—'}</td>
                      <td>{e.expPurchases > 0 ? `-${Math.round(e.expPurchases)}` : '—'}</td>
                      <td>{e.expWages > 0 ? `-${Math.round(e.expWages)}` : '—'}</td>
                      <td>{e.expLoan > 0 ? `-${Math.round(e.expLoan)}` : '—'}</td>
                      <td>
                        <b className={net >= 0 ? 'biuro-ok' : 'biuro-warn'}>
                          {net >= 0 ? '+' : ''}
                          {fmtMoney(net)}
                        </b>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="box">
          <h3>Aktualne ceny skupu i przetwórni</h3>
          <div className="biuro-prices-strip">
            {CROP_IDS.map((cid) => (
              <span key={cid}>
                {CROPS[cid].name}: <b>{fmtPrice(effectiveCropPrice(cid))}</b>
              </span>
            ))}
            <span>
              {ANIMAL_PRODUCTS.eggs.name}: <b>{fmtPrice(effectiveAnimalPrice('eggs'))}</b>
            </span>
            <span>
              {ANIMAL_PRODUCTS.milk.name}: <b>{fmtPrice(effectiveAnimalPrice('milk'))}</b>
            </span>
            {S.przetworniaOdblokowana && (
              <>
                <span>
                  Mąka: <b>{fmtPrice(effectiveProcessedPrice('flour'))}</b>
                </span>
                <span>
                  Sery: <b>{fmtPrice(effectiveProcessedPrice('cheese'))}</b>
                </span>
                <span>
                  Olej: <b>{fmtPrice(effectiveProcessedPrice('oil'))}</b>
                </span>
              </>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      className="biuro-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="window biuro-modal" role="dialog" aria-modal="true" aria-label="Biuro Kombinatu / Dyspozytornia">
        <div className="titlebar">
          <span>BIURO KOMBINATU / DYSPOZYTORNIA</span>
          <div className="biuro-title-right">
            <span className="biuro-title-meta">
              ROK {S.rok} · {seasonCfg.upper} ({S.dzienPory}/{CONFIG.DAYS_PER_SEASON}) · {fmtMoney(S.cash)}
            </span>
            <button type="button" className="btn dev-close" onClick={onClose} aria-label="Zamknij Biuro">
              X
            </button>
          </div>
        </div>

        <div className="biuro-tabs" role="tablist">
          {(
            [
              ['pola', '1. Pola i Łąki (Agrotechnika)'],
              ['flota', '2. Flota i Pracownicy (Dyspozytornia)'],
              ['magazyny', '3. Magazyny, Hodowla i Przetwórnia'],
              ['finanse', '4. Finanse i Kontrakty'],
            ] as [BiuroTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`biuro-tab${tab === id ? ' active' : ''}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="biuro-content">
          {tab === 'pola' && renderPolaTab()}
          {tab === 'flota' && renderFlotaTab()}
          {tab === 'magazyny' && renderMagazynyTab()}
          {tab === 'finanse' && renderFinanseTab()}
        </div>

        <div className="biuro-footer">
          <span>Klawisz [Tab] lub [Esc] otwiera/zamyka Biuro</span>
          <button type="button" className="btn" onClick={onClose}>
            Zamknij [Tab]
          </button>
        </div>
      </div>
    </div>
  );
}

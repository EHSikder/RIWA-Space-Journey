/**
 * The glass cockpit's display units, drawn to 2D canvases (the cockpit maps them onto the screens in 3D
 * and the HUD can show one full size). Each unit has a row of page keys along the top and soft keys
 * along the bottom whose meaning depends on the page — the Orion layout in spirit. `hitDu` turns a click
 * (texture coordinates) into a key press.
 */
import { MU_EARTH, MU_MOON, R_EARTH, R_MOON } from '../sim/core/constants';
import { formatUtc } from '../sim/core/time';
import { ROSTER } from '../sim/systems/crew';
import { CW_RULES, masterAlarm } from '../sim/systems/cw';
import { itemsAt } from '../sim/systems/crew';
import { DU_PAGES, flight, type DuPage } from './flightState';
import type { AttitudeMode, FlightSim } from './flightSim';

export const DU_W = 1024, DU_H = 640;
const TOP = 54, BOTTOM = 54;
const AMBER = '#ffb547', RED = '#ff5a4f', GREEN = '#5fe08a', CYAN = '#7fd6ff', WHITE = '#e8eef5', DIM = '#7d8a99';

const PAGE_LABEL: Record<DuPage, string> = { flight: 'FLT', traj: 'TRAJ', burn: 'BURN', sys: 'SYS', comm: 'COMM', timeline: 'PLAN', relay: 'RELAY', cw: 'C&W' };

export type SoftKey = { id: string; label: string; lit?: boolean };
export type DuAction = { kind: 'page'; page: DuPage } | { kind: 'soft'; id: string };

/** Per-unit page state the soft keys change (subpage, scroll, map scale). */
export const duState = [0, 1, 2].map(() => ({ sys: 0, scroll: 0, mapMoon: false }));

const SYS_TABS = ['PWR', 'THERM', 'ECLSS', 'RAD'];
const ATT: [AttitudeMode, string][] = [['sun', 'SUN'], ['prograde', 'PRO'], ['retrograde', 'RETRO'], ['earth', 'EARTH']];

export function softKeys(page: DuPage, du: number, sim: FlightSim | null): SoftKey[] {
  const st = duState[du];
  const keys: SoftKey[] = [];
  if (page === 'flight') for (const [m, l] of ATT) keys.push({ id: `att:${m}`, label: l, lit: sim?.attitude === m });
  if (page === 'traj') keys.push({ id: 'map:earth', label: 'EARTH', lit: !st.mapMoon }, { id: 'map:moon', label: 'MOON', lit: st.mapMoon });
  if (page === 'sys') SYS_TABS.forEach((l, i) => keys.push({ id: `sys:${i}`, label: l, lit: st.sys === i }));
  if (page === 'timeline') keys.push({ id: 'scroll:up', label: '▲' }, { id: 'scroll:down', label: '▼' }, { id: 'scroll:now', label: 'NOW' });
  if (page === 'burn') keys.push({ id: 'burn:request', label: 'REQ PAD' }, { id: 'burn:arm', label: 'ARM' });
  if (page === 'cw') keys.push({ id: 'cw:ack', label: 'ACK', lit: !!sim && masterAlarm(sim.sys.alarms) });
  if (page === 'comm') keys.push({ id: 'comm:shelter', label: 'SHELTER', lit: !!sim?.sheltered });
  keys.push({ id: 'zoom', label: 'ZOOM' });
  return keys;
}

/** Which key a click at texture coordinates (u right, v up) pressed. */
export function hitDu(page: DuPage, du: number, sim: FlightSim | null, u: number, v: number): DuAction | null {
  const x = u * DU_W, y = (1 - v) * DU_H;
  if (y < TOP) return { kind: 'page', page: DU_PAGES[Math.min(DU_PAGES.length - 1, Math.floor(x / (DU_W / DU_PAGES.length)))] };
  if (y > DU_H - BOTTOM) {
    const keys = softKeys(page, du, sim);
    const i = Math.floor(x / (DU_W / 8));
    // ZOOM always sits in the last slot; the page's own keys fill from the left
    if (i === 7) return { kind: 'soft', id: 'zoom' };
    const k = keys[i];
    return k && k.id !== 'zoom' ? { kind: 'soft', id: k.id } : null;
  }
  return null;
}

const met = (s: number) => {
  const sign = s < 0 ? '-' : '';
  s = Math.abs(s);
  const d = Math.floor(s / 86_400), h = Math.floor((s % 86_400) / 3600), m = Math.floor((s % 3600) / 60), ss = Math.floor(s % 60);
  return `${sign}${d}/${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
};
const km = (m: number) => `${(m / 1000).toLocaleString('en-US', { maximumFractionDigits: 0 })} km`;

function frameKeys(g: CanvasRenderingContext2D, page: DuPage, du: number, sim: FlightSim | null) {
  g.fillStyle = '#05080c';
  g.fillRect(0, 0, DU_W, DU_H);
  const w = DU_W / DU_PAGES.length;
  g.font = 'bold 22px monospace';
  g.textAlign = 'center';
  DU_PAGES.forEach((p, i) => {
    const on = p === page;
    g.fillStyle = on ? '#1d3a52' : '#0e151d';
    g.fillRect(i * w + 3, 3, w - 6, TOP - 8);
    g.fillStyle = on ? CYAN : DIM;
    if (p === 'cw' && sim && masterAlarm(sim.sys.alarms)) g.fillStyle = sim.sys.alarms.some((a) => a.level === 'warning') ? RED : AMBER;
    g.fillText(PAGE_LABEL[p], i * w + w / 2, 36);
  });
  const keys = softKeys(page, du, sim);
  const sw = DU_W / 8;
  for (let i = 0; i < 8; i++) {
    const k = i === 7 ? keys[keys.length - 1] : keys[i] && keys[i].id !== 'zoom' ? keys[i] : null;
    g.fillStyle = k?.lit ? '#2b4a1f' : '#0e151d';
    g.fillRect(i * sw + 3, DU_H - BOTTOM + 5, sw - 6, BOTTOM - 8);
    if (k) {
      g.fillStyle = k.lit ? GREEN : WHITE;
      g.fillText(k.label, i * sw + sw / 2, DU_H - 18);
    }
  }
  g.textAlign = 'left';
}

function rows(g: CanvasRenderingContext2D, x: number, y: number, list: [string, string, string?][], dy = 34) {
  g.font = '24px monospace';
  list.forEach(([k, v, c], i) => {
    g.fillStyle = DIM;
    g.fillText(k, x, y + i * dy);
    g.fillStyle = c ?? WHITE;
    g.fillText(v, x + 250, y + i * dy);
  });
}

function title(g: CanvasRenderingContext2D, text: string, right?: string) {
  g.font = 'bold 26px monospace';
  g.fillStyle = CYAN;
  g.fillText(text, 24, TOP + 38);
  if (right) {
    g.textAlign = 'right';
    g.fillStyle = WHITE;
    g.fillText(right, DU_W - 24, TOP + 38);
    g.textAlign = 'left';
  }
}

/** Orbit about whichever body dominates: apsides if bound. */
function orbitAbout(sim: FlightSim) {
  const m = sim.ephem.position(sim.t), mv = sim.ephem.velocity(sim.t);
  const s = sim.s;
  const dM = Math.hypot(s[0] - m.x, s[1] - m.y, s[2] - m.z);
  const moon = dM < 6.6e7;
  const r = moon ? [s[0] - m.x, s[1] - m.y, s[2] - m.z] : [s[0], s[1], s[2]];
  const v = moon ? [s[3] - mv.x, s[4] - mv.y, s[5] - mv.z] : [s[3], s[4], s[5]];
  const mu = moon ? MU_MOON : MU_EARTH, R = moon ? R_MOON : R_EARTH;
  const rr = Math.hypot(r[0], r[1], r[2]), vv = Math.hypot(v[0], v[1], v[2]);
  const a = 1 / (2 / rr - (vv * vv) / mu);
  const h = [r[1] * v[2] - r[2] * v[1], r[2] * v[0] - r[0] * v[2], r[0] * v[1] - r[1] * v[0]];
  const e = Math.sqrt(Math.max(0, 1 - (h[0] ** 2 + h[1] ** 2 + h[2] ** 2) / (mu * a)));
  return { body: moon ? 'MOON' : 'EARTH', alt: rr - R, speed: vv, peri: a * (1 - e) - R, apo: a > 0 ? a * (1 + e) - R : Infinity, dM };
}

function pageFlight(g: CanvasRenderingContext2D, sim: FlightSim) {
  title(g, 'FLIGHT', `MET ${met(sim.met)}`);
  const o = orbitAbout(sim);
  const next = sim.events.find((e) => e.t > sim.t);
  const nav = sim.navSigma();
  rows(g, 24, TOP + 90, [
    ['UTC', formatUtc(sim.t)],
    ['ATTITUDE', sim.attitude.toUpperCase()],
    [`ALT (${o.body})`, km(o.alt)],
    ['SPEED', `${o.speed.toFixed(0)} m/s`],
    ['ORBIT', o.apo === Infinity ? `escape · peri ${km(o.peri)}` : `${km(o.peri)} × ${km(o.apo)}`],
    ['MOON DIST', km(o.dM - R_MOON)],
    ['ΔV LEFT', `${sim.dvRemaining().toFixed(0)} m/s`],
    ['PROPELLANT', `${sim.propellantKg.toFixed(0)} kg`],
    ['NAV 1σ', `${(nav.pos / 1000).toFixed(2)} km · ${(nav.vel * 100).toFixed(1)} cm/s`],
    ['NEXT', next ? `${next.title} in ${met(next.t - sim.t)}` : '—', next ? AMBER : DIM],
  ]);
}

const L0 = 384_400_000;

/** A geocentric position in the Earth–Moon rotating frame at t, scaled to the mean distance (as the predictor). */
function rotatingOf(sim: FlightSim, x: number, y: number, z: number, t: number): [number, number] {
  const m = sim.ephem.position(t), mv = sim.ephem.velocity(t);
  const L = Math.hypot(m.x, m.y, m.z);
  const ex = [m.x / L, m.y / L, m.z / L];
  const hz = [m.y * mv.z - m.z * mv.y, m.z * mv.x - m.x * mv.z, m.x * mv.y - m.y * mv.x];
  const hl = Math.hypot(hz[0], hz[1], hz[2]);
  const ez = [hz[0] / hl, hz[1] / hl, hz[2] / hl];
  const ey = [ez[1] * ex[2] - ez[2] * ex[1], ez[2] * ex[0] - ez[0] * ex[2], ez[0] * ex[1] - ez[1] * ex[0]];
  const f = L0 / L;
  return [(x * ex[0] + y * ex[1] + z * ex[2]) * f, (x * ey[0] + y * ey[1] + z * ey[2]) * f];
}

function pageTraj(g: CanvasRenderingContext2D, sim: FlightSim, du: number) {
  const moonView = duState[du].mapMoon;
  const pred = flight.pred;
  title(g, moonView ? 'TRAJECTORY · NEAR MOON' : 'TRAJECTORY · EARTH–MOON', pred?.impact ? `IMPACT ${pred.impact.toUpperCase()}` : 'rotating frame');
  const cx0 = moonView ? L0 : L0 * 0.45;
  const span = moonView ? 1.6e8 : 1.25 * L0;
  const ox = DU_W / 2, oy = (TOP + DU_H - BOTTOM) / 2 + 20, sc = (DU_W - 80) / span;
  const X = (x: number) => ox + (x - cx0) * sc, Y = (y: number) => oy - y * sc;
  const disc = (x: number, y: number, r: number, col: string) => {
    g.fillStyle = col;
    g.beginPath();
    g.arc(x, y, Math.max(3, r), 0, 2 * Math.PI);
    g.fill();
  };
  g.save();
  g.beginPath();
  g.rect(0, TOP + 50, DU_W, DU_H - TOP - BOTTOM - 50);
  g.clip();
  disc(X(0), Y(0), R_EARTH * sc, '#3a7bd5');
  disc(X(L0), Y(0), R_MOON * sc, '#9aa0a6');
  if (pred && pred.rotating.length >= 6) {
    g.strokeStyle = pred.impact ? RED : GREEN;
    g.lineWidth = 2;
    g.beginPath();
    for (let i = 0; i < pred.rotating.length; i += 3) {
      if (i === 0) g.moveTo(X(pred.rotating[i]), Y(pred.rotating[i + 1]));
      else g.lineTo(X(pred.rotating[i]), Y(pred.rotating[i + 1]));
    }
    g.stroke();
  }
  const [sx, sy] = rotatingOf(sim, sim.s[0], sim.s[1], sim.s[2], sim.t);
  g.fillStyle = AMBER;
  g.fillRect(X(sx) - 6, Y(sy) - 6, 12, 12);
  g.font = '20px monospace';
  g.fillStyle = DIM;
  g.fillText('EARTH', X(0) + 10, Y(0) - 12);
  g.fillText('MOON', X(L0) + 10, Y(0) - 12);
  g.restore();
}

function pageBurn(g: CanvasRenderingContext2D, sim: FlightSim) {
  const pad = sim.pad;
  title(g, 'BURN PAD', pad ? pad.title : '');
  if (!pad) {
    g.font = '26px monospace';
    g.fillStyle = DIM;
    g.fillText('No burn uplinked. Houston sends the PAD before each burn;', 24, TOP + 120);
    g.fillText('in Expert you may request one from the FDO solver (REQ PAD).', 24, TOP + 156);
    return;
  }
  const b = pad.impulse;
  const toTig = pad.tig - sim.t;
  rows(g, 24, TOP + 90, [
    ['TIG', `${formatUtc(pad.tig)}`],
    ['TIME TO TIG', met(toTig), toTig < 300 ? AMBER : WHITE],
    ['ΔV TOTAL', `${Math.hypot(b.prograde, b.normal, b.radial).toFixed(1)} m/s`],
    ['  PROGRADE', `${b.prograde.toFixed(2)} m/s`],
    ['  NORMAL', `${b.normal.toFixed(2)} m/s`],
    ['  RADIAL', `${b.radial.toFixed(2)} m/s`],
    ['FRAME', b.body === 'moon' ? 'LVLH (MOON)' : 'LVLH (EARTH)'],
    ['DURATION', `${pad.durationS.toFixed(0)} s on ${sim.engine.name ?? 'main engine'}`],
    ['PROPELLANT', `${pad.propellantKg.toFixed(0)} kg of ${sim.propellantKg.toFixed(0)}`],
    ['TARGET', pad.result, CYAN],
  ]);
}

function bar(g: CanvasRenderingContext2D, x: number, y: number, w: number, frac: number, col: string) {
  g.strokeStyle = DIM;
  g.strokeRect(x, y - 18, w, 20);
  g.fillStyle = col;
  g.fillRect(x + 2, y - 16, Math.max(0, Math.min(1, frac)) * (w - 4), 16);
}

function pageSys(g: CanvasRenderingContext2D, sim: FlightSim, du: number) {
  const tab = duState[du].sys;
  title(g, `SYSTEMS · ${SYS_TABS[tab]}`);
  const o = sim.last;
  const tm = o?.telemetry;
  if (!o || !tm) return;
  const C = (k: number) => `${(k - 273.15).toFixed(1)} °C`;
  if (tab === 0) {
    rows(g, 24, TOP + 90, [
      ['ARRAYS', `${(o.genW / 1000).toFixed(2)} kW`],
      ['LOADS', `${(o.loadW / 1000).toFixed(2)} kW`],
      ['BATTERY', `${(tm.soc * 100).toFixed(0)} %`, tm.soc < 0.4 ? AMBER : GREEN],
      ['BUS', `${tm.busV.toFixed(1)} V`],
      ['SHED', tm.shed.length ? tm.shed.join(', ') : 'none', tm.shed.length ? AMBER : WHITE],
      ['COMPUTERS', `${tm.stringsUp} of ${tm.strings} strings`, tm.stringsUp < tm.strings ? AMBER : WHITE],
    ]);
    bar(g, 520, TOP + 158, 440, tm.soc, tm.soc < 0.4 ? AMBER : GREEN);
  } else if (tab === 1) {
    rows(g, 24, TOP + 90, [
      ['CABIN', C(tm.cabinK), tm.cabinK > 300 || tm.cabinK < 291 ? AMBER : WHITE],
      ['COOLANT LOOP', C(tm.loopK), tm.loopK > 290 ? AMBER : WHITE],
      ['PROPELLANT BAY', C(tm.tankK), tm.tankK < 278 ? AMBER : WHITE],
      ['HEATERS', sim.sys.heaterDuty > 0 ? 'ON' : 'OFF'],
    ]);
  } else if (tab === 2) {
    const a = o.air;
    rows(g, 24, TOP + 90, [
      ['CABIN P', `${a.totalKpa.toFixed(1)} kPa`, a.totalKpa < 95 ? AMBER : WHITE],
      ['dP/dt', `${tm.dpdtKpaH.toFixed(2)} kPa/h`, tm.dpdtKpaH < -0.3 ? AMBER : WHITE],
      ['ppO₂', `${a.o2Kpa.toFixed(1)} kPa`],
      ['ppCO₂', `${(a.co2Kpa * 7.50062).toFixed(1)} mmHg`, a.co2Kpa > 0.53 ? AMBER : WHITE],
      ['O₂ TANKS', `${(tm.o2TankFrac * 100).toFixed(0)} %`],
      ['N₂ TANKS', `${(tm.n2TankFrac * 100).toFixed(0)} %`, tm.n2TankFrac < 0.3 ? AMBER : WHITE],
      ['WATER', `${(tm.waterFrac * 100).toFixed(0)} %`],
      ...(sim.design.co2Removal === 'lioh'
        ? [['LiOH', `${sim.sys.eclss.spareCanisters} spares · beds ${sim.sys.eclss.canisters.map((c) => ((c / sim.sysSpec.eclss.canisterKg) * 100).toFixed(0) + '%').join(' / ')}`] as [string, string]]
        : []),
    ]);
  } else {
    rows(g, 24, TOP + 90, [
      ['DOSE RATE', `${(tm.doseRateMSvH * 1000).toFixed(1)} µSv/h`, tm.doseRateMSvH > 1 ? AMBER : WHITE],
      ['CREW DOSE', `${sim.sys.doseMSv.toFixed(2)} mSv of 150`],
      ['SHELTER', sim.sheltered ? 'CREW IN SHELTER' : 'not in use', sim.sheltered ? AMBER : WHITE],
    ]);
  }
}

function pageComm(g: CanvasRenderingContext2D, sim: FlightSim) {
  title(g, 'COMMUNICATIONS');
  const link = sim.last?.link;
  const st = sim.station;
  if (!link || link.blackout || !st) {
    g.font = 'bold 34px monospace';
    g.fillStyle = AMBER;
    g.fillText('LOSS OF SIGNAL', 24, TOP + 130);
    g.font = '24px monospace';
    g.fillStyle = DIM;
    g.fillText(st ? 'transmitter off' : 'no DSN station in view (or behind the Moon)', 24, TOP + 170);
    return;
  }
  rows(g, 24, TOP + 90, [
    ['STATION', `DSS ${st.station.name.toUpperCase()}`],
    ['ELEVATION', `${((st.elevation * 180) / Math.PI).toFixed(1)}°`],
    ['RANGE', km(st.range)],
    ['LIGHT TIME', `${link.lightTime.toFixed(2)} s one way`],
    ['ANTENNA', link.antenna === 'hga' ? 'HIGH GAIN' : 'LOW GAIN (omni)', link.antenna === 'hga' ? WHITE : AMBER],
    ['DOWNLINK', `${link.mbps.toFixed(2)} Mbit/s`],
    ['VOICE MARGIN', `${link.marginDb.toFixed(1)} dB`, link.marginDb < 3 ? AMBER : WHITE],
  ]);
}

function pageTimeline(g: CanvasRenderingContext2D, sim: FlightSim, du: number) {
  title(g, 'FLIGHT PLAN', `MET ${met(sim.met)}`);
  const now = itemsAt(sim.timeline, sim.t);
  const startIdx = Math.max(0, sim.timeline.findIndex((it) => it.t1 > sim.t) + duState[du].scroll);
  const list = sim.timeline.slice(startIdx, startIdx + 12);
  g.font = '22px monospace';
  list.forEach((it, i) => {
    const active = now.includes(it);
    g.fillStyle = active ? GREEN : it.kind === 'burn' || it.kind === 'burnPrep' ? AMBER : WHITE;
    const who = it.crew.length === sim.design.crewSize ? 'ALL' : it.crew.map((c) => ROSTER[c].role).join(' ');
    g.fillText(`${met(it.t0 - sim.t0).padEnd(12)} ${it.title.slice(0, 44).padEnd(45)} ${who}`, 24, TOP + 90 + i * 34);
  });
}

function pageRelay(g: CanvasRenderingContext2D, sim: FlightSim) {
  const r = sim.relay;
  title(g, 'RELAY-1', r.status.toUpperCase());
  rows(g, 24, TOP + 90, [
    ['STATUS', r.status.toUpperCase(), r.status === 'failed' ? RED : r.status === 'onStation' ? GREEN : WHITE],
    ['DESIGN ORBIT', sim.design.relayOrbit === 'l2halo' ? 'L2 HALO 13 000 km' : 'ELFO 200 × 16 000 km'],
    ['DISH', `${sim.design.relayDishM.toFixed(1)} m · ${sim.design.relayTxW} W X-band`],
    ['MASS', r.massKg ? `${r.massKg.toFixed(0)} kg` : '—'],
    ['HYDRAZINE', r.propellantKg ? `${r.propellantKg.toFixed(1)} kg` : `${sim.design.relayPropellantKg} kg loaded`],
    ['NOTE', r.note],
  ]);
}

function pageCw(g: CanvasRenderingContext2D, sim: FlightSim) {
  const alarms = sim.sys.alarms;
  title(g, 'CAUTION & WARNING', masterAlarm(alarms) ? 'MASTER ALARM' : '');
  const cols = 4, w = (DU_W - 48) / cols, h = 46;
  CW_RULES.forEach((r, i) => {
    const x = 24 + (i % cols) * w, y = TOP + 64 + Math.floor(i / cols) * (h + 8);
    const a = alarms.find((x) => x.id === r.id);
    g.fillStyle = a ? (r.level === 'warning' ? '#5a1410' : '#4a3308') : '#0e151d';
    g.fillRect(x + 2, y, w - 4, h);
    g.font = 'bold 19px monospace';
    g.fillStyle = a ? (r.level === 'warning' ? RED : AMBER) : '#3a4552';
    g.textAlign = 'center';
    g.fillText(r.text, x + w / 2, y + 30);
    g.textAlign = 'left';
  });
  const log = sim.log.slice(-4);
  g.font = '20px monospace';
  log.forEach((l, i) => {
    g.fillStyle = l.level === 'warning' ? RED : l.level === 'caution' ? AMBER : DIM;
    g.fillText(`${met(l.t - sim.t0)} ${l.who} ${l.text}`.slice(0, 80), 24, DU_H - BOTTOM - 110 + i * 26);
  });
}

/** Draw one display unit. */
export function drawDu(g: CanvasRenderingContext2D, page: DuPage, du: number, sim: FlightSim | null) {
  frameKeys(g, page, du, sim);
  if (!sim) return;
  switch (page) {
    case 'flight': pageFlight(g, sim); break;
    case 'traj': pageTraj(g, sim, du); break;
    case 'burn': pageBurn(g, sim); break;
    case 'sys': pageSys(g, sim, du); break;
    case 'comm': pageComm(g, sim); break;
    case 'timeline': pageTimeline(g, sim, du); break;
    case 'relay': pageRelay(g, sim); break;
    case 'cw': pageCw(g, sim); break;
  }
}

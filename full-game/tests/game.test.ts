import { beforeEach, describe, expect, it } from 'vitest';
import { cmGeom, smGeom } from '../src/game/ait/geometry';
import { currentTask, isPlaced } from '../src/game/ait/engine';
import { emptyDraft, groupComplete, GROUP_KEYS, toDesign } from '../src/game/draft';
import { currentObjective } from '../src/game/quests';
import { groupLocked, planOf, useGame } from '../src/game/store';
import { ORION_REFERENCE } from '../src/sim/design/design';
import { cmStand, SM_STAND, smStand } from '../src/world/build/stands';
import { COLLIDERS, findPath, PALLETS, SPAWN, STORES, TOOL_BOARD, zoneAt } from '../src/world/layout';
import { findPath3, setLevels, stepTo, supportAt, workSpot } from '../src/world/levels';

const designEverything = () => {
  const g = useGame.getState();
  for (const [k, v] of Object.entries(ORION_REFERENCE)) g.setField(k as keyof typeof ORION_REFERENCE, v as never);
  for (const k of GROUP_KEYS) useGame.getState().release(k);
};
/** Jump the program clock far enough for every delivery and run one tick. */
const deliverAll = () => {
  const s = useGame.getState();
  useGame.setState({ ait: { ...s.ait, clock: 2_000 } });
  useGame.getState().tick(Date.now());
};

describe('nothing is preset', () => {
  it('a new draft has every decision undecided', () => {
    const d = emptyDraft();
    expect(Object.values(d).every((v) => v === null)).toBe(true);
    expect(toDesign(d)).toBeNull();
    expect(GROUP_KEYS.some((g) => groupComplete(d, g))).toBe(false);
  });
});

describe('game flow', () => {
  beforeEach(() => useGame.getState().newGame('guided'));

  it('releasing a design puts its hardware into fabrication, then delivers it', () => {
    designEverything();
    const st = useGame.getState();
    const plan = planOf(st.draft);
    const physical = plan.items.filter((d) => d.carry !== 'none');
    expect(physical.every((d) => st.ait.items[d.id]?.status === 'fab')).toBe(true);
    deliverAll();
    const after = useGame.getState().ait;
    expect(physical.every((d) => after.items[d.id].status === 'stores')).toBe(true);
    // crane parts take pallets in Receiving (some may wait outside for a free pallet)
    const onPallets = Object.keys(after.pallets);
    expect(onPallets.length).toBeGreaterThan(5);
    expect(new Set(Object.values(after.pallets)).size).toBe(onPallets.length);
  });

  it('a part is issued, seated on its mount, and the order moves to its fasteners', () => {
    designEverything();
    deliverAll();
    const g = useGame.getState();
    g.activate('sm.long1');
    // longerons need the aft bulkhead: put it on first
    useGame.getState().startCrane({ kind: 'place', item: 'sm.aft', mount: 'stand' });
    useGame.getState().finishCrane();
    const plan = planOf(useGame.getState().draft);
    expect(isPlaced(plan.byId['sm.aft'], useGame.getState().ait.items['sm.aft'])).toBe(true);
    useGame.getState().kit('sm.long1');
    expect(useGame.getState().carried).toBe('sm.long1');
    useGame.getState().seat('sm.long1', 'l0');
    const s = useGame.getState().ait.items['sm.long1'];
    expect(useGame.getState().carried).toBeNull();
    expect(currentTask(plan.byId['sm.long1'], s)?.step.kind).toBe('torque');
  });

  it('installed hardware locks its subsystem until an engineering change order', () => {
    designEverything();
    deliverAll();
    useGame.getState().startCrane({ kind: 'place', item: 'sm.aft', mount: 'stand' });
    useGame.getState().finishCrane();
    expect(groupLocked(useGame.getState(), 'D')).toBe(true);
    useGame.getState().setField('propellantKg', 5000);
    expect(useGame.getState().draft.propellantKg).toBe(ORION_REFERENCE.propellantKg);
    useGame.getState().engineeringChange('D');
    expect(groupLocked(useGame.getState(), 'D')).toBe(false);
    useGame.getState().setField('propellantKg', 5000);
    expect(useGame.getState().draft.propellantKg).toBe(5000);
  });

  it('the guide walks from the manual to the first work order', () => {
    const id = () => currentObjective(useGame.getState())?.id;
    expect(id()).toBe('manual');
    useGame.getState().setFlag('manualRead');
    expect(id()).toBe('brief');
    useGame.getState().setFlag('briefRead');
    expect(id()).toBe('design-A');
    designEverything();
    expect(id()).toBe('systems');
    useGame.getState().setFlag('systemsChecked');
    expect(id()).toBe('gown');
    useGame.getState().toggleOutfit();
    expect(id()).toBe('enter');
    useGame.getState().setZone('highbay');
    expect(id()).toBe('board');
    useGame.getState().setFlag('boardSeen');
    deliverAll(); // guided players are handed the first order on the tick
    expect(useGame.getState().ait.activeWo).toBe('sm.aft');
    expect(id()).toBe('lift-sm.aft');
  });
});

describe('facility layout', () => {
  it('the spawn point is in the office and not inside furniture or walls', () => {
    expect(zoneAt(SPAWN.x, SPAWN.z)).toBe('office');
    const inside = COLLIDERS.some((c) => !c.door && SPAWN.x > c.x0 - 0.3 && SPAWN.x < c.x1 + 0.3 && SPAWN.z > c.z0 - 0.3 && SPAWN.z < c.z1 + 0.3);
    expect(inside).toBe(false);
  });

  it('a walking path goes from the office through the gowning room and air shower to the stands', () => {
    const path = findPath(SPAWN.x, SPAWN.z, SM_STAND.x - 7, SM_STAND.z);
    expect(path.length).toBeGreaterThan(4);
    expect(path.some(([x, z]) => zoneAt(x, z) === 'gowning')).toBe(true);
    const crossing = path.findIndex(([x], i) => i > 0 && path[i - 1][0] <= 8 && x >= 11);
    expect(crossing).toBeGreaterThan(0);
    const [, za] = path[crossing - 1];
    const [, zb] = path[crossing];
    expect(Math.min(za, zb)).toBeGreaterThan(-9.6);
    expect(Math.max(za, zb)).toBeLessThan(-8.4);
  });

  it('pallets, stores and the tool crib are inside the high bay and do not overlap', () => {
    for (const p of PALLETS) expect(zoneAt(p.x, p.z)).toBe('highbay');
    expect(zoneAt(STORES.counter.x, STORES.counter.z + 1)).toBe('highbay');
    expect(zoneAt(TOOL_BOARD.x0, TOOL_BOARD.z + 1)).toBe('highbay');
    for (let i = 0; i < PALLETS.length; i++)
      for (let j = i + 1; j < PALLETS.length; j++) {
        const a = PALLETS[i], b = PALLETS[j];
        const overlap = Math.abs(a.x - b.x) < (a.size + b.size) / 2 && Math.abs(a.z - b.z) < (a.size + b.size) / 2;
        expect(overlap, `${a.id}/${b.id}`).toBe(false);
      }
  });
});

describe('walking on stands', () => {
  const g = smGeom(ORION_REFERENCE);
  const sm = smStand(g);
  const cm = cmStand(cmGeom(ORION_REFERENCE));
  setLevels({ surfaces: [...sm.surfaces, ...cm.surfaces], obstacles: [], solids: [], nav: [...sm.nav, ...cm.nav], links: [...sm.navLinks, ...cm.navLinks] }, 'test');

  it('the stand has platforms that reach the top of the service module and its adapter', () => {
    const top = sm.platforms[sm.platforms.length - 1].y;
    expect(top + 2.55).toBeGreaterThanOrEqual(SM_STAND.deck + g.L + g.adapterH);
  });

  it('you can climb the stairs one step at a time, but not walk off the deck edge', () => {
    let { x, z, y } = sm.tower.foot;
    // walk east up the first flight
    for (let i = 0; i < 80; i++) [x, z, y] = stepTo(x, z, y, x + 0.1, z);
    expect(y).toBeGreaterThan(1.7);
    // from the deck, stepping outward past the railing is refused
    const r = SM_STAND.radius - 0.1;
    const dy = SM_STAND.deck;
    const [nx, nz, ny] = stepTo(SM_STAND.x + r, SM_STAND.z, dy, SM_STAND.x + r + 0.3, SM_STAND.z);
    expect(nx).toBe(SM_STAND.x + r);
    expect(nz).toBe(SM_STAND.z);
    expect(ny).toBe(dy);
    expect(supportAt(SM_STAND.x + 3, SM_STAND.z, dy)).toBe(dy);
  });

  it('the guide finds a way from the floor up to the deck', () => {
    const path = findPath3({ x: 14.6, z: -3, y: 0 }, { x: SM_STAND.x + 3, z: SM_STAND.z, y: SM_STAND.deck });
    expect(path.length).toBeGreaterThan(3);
    expect(path[path.length - 1].y).toBe(SM_STAND.deck);
    // it climbs: some node in between is at the half landing
    expect(path.some((n) => Math.abs(n.y - SM_STAND.deck / 2) < 0.01)).toBe(true);
  });

  it('a bolt high on the service module is worked from a platform', () => {
    const spot = workSpot(SM_STAND.x + g.R, SM_STAND.deck + g.L - 0.1, SM_STAND.z);
    expect(spot).not.toBeNull();
    expect(spot!.y).toBeGreaterThan(SM_STAND.deck - 0.01);
  });
});

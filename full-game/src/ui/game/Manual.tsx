import { useState } from 'react';
import { CAPSULES, ENGINES, LAUNCH_VEHICLES } from '../../sim/design/catalog';
import { LUNAR_ORBITS, MISSION, RELAY_ORBITS } from '../../sim/design/mission';
import { GROUP_INFO, GROUP_KEYS } from '../../game/draft';

const CHAPTERS = [
  'Welcome, Lead Engineer',
  'Controls',
  'The mission',
  'How a spacecraft is designed',
  'Subsystem guide',
  'Clean room & integration',
  'Launch site',
  'Reference data',
] as const;

const fmt = (n: number) => n.toLocaleString('en-US');

function Chapter({ i }: { i: number }) {
  switch (i) {
    case 0:
      return (
        <>
          <h2>Welcome, Lead Engineer</h2>
          <p>
            You lead the engineering team for the <b>Far-Side Relay</b> mission, and you are assigned to its crew. In a few weeks you will
            ride the spacecraft you are about to design and build. Every decision you make here, you will live with in space.
          </p>
          <p>Your job, in order:</p>
          <ol>
            <li>Read the mission brief on the north wall of the engineering office.</li>
            <li>Design each subsystem at its workstation, then <b>release</b> it to fabrication.</li>
            <li>Check the mission budgets at the Systems Engineering console. Every subsystem affects every other.</li>
            <li>Put on clean-room garments and enter the high bay through the air shower.</li>
            <li>Build the spacecraft with your own hands on the two work stands, one work order at a time: structure, propulsion, wiring, boxes, panels, mechanisms, the crew cabin. Every job is bought off by QA.</li>
            <li>Mate the crew module onto the service module and run the test campaign: floor tests, then acoustic, vibration, thermal vacuum and EMC in the test wing.</li>
            <li>Install the launch abort system, close out, and pass the Flight Readiness Review in the glass Review Board room.</li>
          </ol>
          <p className="note">Nothing is pre-designed. The reference data in chapter 7 shows what real spacecraft use; it is your call whether to follow it.</p>
        </>
      );
    case 1:
      return (
        <>
          <h2>Controls</h2>
          <table className="keys">
            <tbody>
              {[
                ['Click', 'Look around (captures the mouse). Esc releases it.'],
                ['W A S D', 'Walk'],
                ['Shift', 'Run'],
                ['E', 'Interact: workstations, displays, garments, stores, tools on the shadow board, offering a part up to its mount, seating it'],
                ['Hold left mouse', 'Use the tool in your hand on what the crosshair is on: pull a torque wrench to its click, turn a connector to its detent, sniff a joint, tape a seam'],
                ['1 – 6', 'Choose a tool from your bag'],
                ['R + wheel', 'Set the torque wrench (Guided sets it for you)'],
                ['F', 'Call QA to buy off the active work order'],
                ['J', 'Work-order board'],
                ['Q', 'Back off while fitting a part'],
                ['Arrows, R / F', 'Crane pendant (Expert lifts): bridge, trolley, hoist'],
                ['V', 'Switch third-person / first-person view'],
                ['Mouse wheel', 'Camera distance (third person)'],
                ['M', 'This manual'],
                ['Tab', 'Facility directory and map'],
                ['Esc', 'Close a screen'],
              ].map(([k, v]) => (
                <tr key={k}><td><kbd>{k}</kbd></td><td>{v}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      );
    case 2:
      return (
        <>
          <h2>The mission</h2>
          <p>
            A robotic rover is exploring <b>{MISSION.site.name}</b> on the lunar far side. The far side never faces Earth, so the rover cannot
            talk home. Your crew carries the relay satellite <b>RELAY-1</b> to the Moon, releases it into its own orbit, and teleoperates the
            rover from lunar orbit through it. Then the crew must be able to come home.
          </p>
          <table className="req-table">
            <tbody>
              {MISSION.requirements.map((r) => (
                <tr key={r.id}><td className="req">{r.id}</td><td><b>{r.title}.</b> {r.text}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      );
    case 3:
      return (
        <>
          <h2>How a spacecraft is designed</h2>
          <p>
            Engineers keep <b>budgets</b>: mass, ΔV (velocity change), power, heat, data rate, consumables, radiation dose, cost and risk.
            Each must close with a <b>margin</b>, because real hardware always grows heavier and hungrier than planned.
          </p>
          <h3>The mass spiral</h3>
          <p>
            One more astronaut needs more oxygen, water and food, more power and radiator area, a bigger battery. All that mass needs more
            propellant to push it, which needs bigger tanks and more structure… and the rocket must lift all of it. Change one thing and
            everything moves.
          </p>
          <h3>The rocket equation</h3>
          <p className="formula">Δv = Isp · g₀ · ln(m₀ / m_f)</p>
          <p>
            Isp (specific impulse, seconds) measures engine efficiency. Each burn needs propellant in proportion to the mass being pushed, so
            burns early in the mission are the most expensive.
          </p>
          <h3>Coupling to watch</h3>
          <ul>
            <li>Lunar orbit choice sets the ΔV, eclipses, thermal environment and Earth visibility.</li>
            <li>Every watt you use becomes heat the radiators must reject.</li>
            <li>The relay's dish size sets the data rate from the far side; its orbit sets the coverage.</li>
          </ul>
        </>
      );
    case 4:
      return (
        <>
          <h2>Subsystem guide</h2>
          {GROUP_KEYS.map((g) => (
            <div key={g} className="sub">
              <h3><span className="dec-id">{g}</span> {GROUP_INFO[g].title} <small>· {GROUP_INFO[g].station} workstation</small></h3>
              <p>{GROUP_INFO[g].blurb}.</p>
            </div>
          ))}
        </>
      );
    case 5:
      return (
        <>
          <h2>Clean room & integration</h2>
          <p>
            Flight hardware is integrated in an <b>ISO 8 clean room</b>. A single human hair or fingerprint on an optical sensor, a seal or a
            connector can end a mission. Rules:
          </p>
          <ol>
            <li>Gown in the gowning room: coverall, hood, face mask, gloves, boots.</li>
            <li>Pass the air shower; jets blow off remaining particles.</li>
            <li>Carry flight parts with clean gloves, one at a time.</li>
            <li>Heavy parts move only by the bridge crane. Nobody stands under a suspended load.</li>
          </ol>
          <h3>How a job is done</h3>
          <ol>
            <li><b>Work order.</b> Every part comes with a paper work order: its part number, the mount, each step with its torque value, and where QA inspects. It is on the right of your screen.</li>
            <li><b>Tools.</b> Take them from the shadow board at the tool crib. Check the calibration sticker: a wrench past its due date reads wrong, and QA traces everything torqued with it.</li>
            <li><b>ESD.</b> Electronics marked ESD die from static you never feel. Plug your wrist strap into the stand's ground point before you touch them.</li>
            <li><b>Parts.</b> Bonded stores issue the part against your work order. Heavy parts come up from Receiving on the crane.</li>
            <li><b>Fit.</b> Offer the part up to its mount and line up the guide pins before you push it home. Many parts have more than one mount: where the heavy and hot things go changes the centre of mass, the heat each bay must reject and the length of RF cables.</li>
            <li><b>Torque.</b> A click wrench clicks at its setting: stop pulling the moment it does. Follow the cross pattern. Then stripe every bolt.</li>
            <li><b>Connect.</b> Turn a connector's coupling until it clicks and the red band disappears. Torque B-nuts with the crowfoot and sniff every joint for helium. Bond straps must read under 2.5 mΩ.</li>
            <li><b>Close out.</b> Before a panel goes on, inspect the bay with a flashlight and pick up anything loose. Anything left inside flies to the Moon.</li>
            <li><b>QA buy-off.</b> Press F. The inspector checks connectors, audits torques and tool calibration. A rejection reopens the step.</li>
          </ol>
          <h3>Build order</h3>
          <p>
            Service module: aft bulkhead, engine and its gimbal actuators, longerons, tanks, helium bottles, forward ring, struts, plumbing, the
            main harness, the equipment bays, closeouts, panels, radiators and blankets, then thrusters, arrays, antennas and RELAY-1, and the
            crew module adapter. Crew module: pressure vessel, the cabin from the inside (seats last), cabin closeout, exterior, parachutes, heat
            shield. Then the mate, the tests, and the abort system last.
          </p>
          <h3>Tests</h3>
          <p>
            Mistakes rarely show when you make them. A loose bolt, a half-mated connector, a skimpy thermal pad sit quietly until a test
            shakes, cooks or radiates them out — or until they fail in flight. A test passes only when it finds nothing; whatever it finds you
            fix and test again. Fixing something inside a closed bay means taking the bay apart.
          </p>
          <p>
            Changing a design after its hardware is installed requires an <b>engineering change order</b>: the hardware (and everything that
            depends on it) comes off and the work is redone.
          </p>
        </>
      );
    case 6:
      return (
        <>
          <h2>Launch site</h2>
          <p>
            After a GO at the Flight Readiness Review the spacecraft goes by convoy to the <b>Multi-Payload Processing Facility</b> at Kennedy,
            then to wherever your rocket is integrated: the <b>VAB</b> (SLS), the <b>Falcon Heavy hangar</b> at 39A or the <b>Vertical
            Integration Facility</b> at SLC-41. The ground-operations desk in each building moves you (by van) and the spacecraft (by convoy).
          </p>
          <h3>Hypergols: the hazardous servicing bay</h3>
          <ol>
            <li>The fuel and the oxidizer ignite on contact. <b>One propellant in the bay at a time</b>: the bay console moves the carts. Decontaminate after fuel before the oxidizer comes in.</li>
            <li>Nobody enters without a <b>SCAPE suit</b>. It carries its own air: watch the timer and be out before it runs low.</li>
            <li>Cap off, quick-disconnect on until the sleeve locks, B-nut to torque, then <b>sniff both joints</b> with the vapor detector.</li>
            <li>Load <b>by mass</b> at the cart console, in the ratio the engine burns them. An off-ratio load strands propellant: it flies as dead weight.</li>
            <li>Drain and <b>purge the line</b> with nitrogen for long enough before you disconnect, or it spills.</li>
            <li>On a vapor alarm, <b>leave the bay</b> at once. A leak with the other propellant present is a fire.</li>
          </ol>
          <h3>The servicing console</h3>
          <p>
            Helium fills slowly: compressing the gas heats the bottle (liner limit 65 °C), and a hot fill settles short when it cools, so top
            it off. Ammonia, water, oxygen/nitrogen and the crew module's hydrazine go in by mass. Everything you load is in the launch readiness
            review, and it all flies: propellant sets your Δv, helium your pressurant margin, the rest your life-support margins.
          </p>
          <h3>On the rocket, and the rollout</h3>
          <p>
            The crane lifts the spacecraft onto the rocket (the integration cart rolls it on in the Falcon Heavy hangar); it seats only when it is
            right over the guide pins. Torque the adapter bolts, connect the umbilical, close out, and hold the launch readiness review. Then roll
            out: the crawler carries SLS at up to 1 mph and must keep the stack within ±10 arcminutes of vertical up the 5% ramp to the pad.
          </p>
          <h3>Launch day</h3>
          <ol>
            <li><b>Call to stations</b> starts the count about two days out. It runs fast while nobody needs you and in real time when the crew has a job; a job not done by its time <b>holds the count</b>.</li>
            <li>The evening before, at the <b>Flight Dynamics</b> desk in Firing Room 1, design the turn for the measured winds and check the loads (q·α) against the limit. Sign it. A late balloon on launch morning is re-run.</li>
            <li>Sleep in the crew quarters. In the morning: the weather briefing, then the suit-up room (lock every seal; the leak check finds what you miss), the walkout door and the Astrovan.</li>
            <li>At the pad: the elevator, the crew access arm, the white room, the hatch. In the seat: comm checks on the right loop, the suit and cabin leak checks, the switch configuration, the abort modes, the final poll, visors down.</li>
            <li><b>Weather rules</b>: no cumulus or anvil within 10 nmi, no lightning within 10 nmi for 30 min, field mills under 1.5 kV/m, peak winds ≤ 34 kn, at least 40 °F, abort-zone seas ≤ 7 ft, upper-level winds GO. If they stay NO-GO until the window closes, it is a scrub: 24 hours later (48 if the rocket was fueled), and it costs money.</li>
          </ol>
        </>
      );
    default:
      return (
        <>
          <h2>Reference data</h2>
          <h3>Rockets (payload to trans-lunar injection)</h3>
          <table className="data">
            <tbody>
              {Object.values(LAUNCH_VEHICLES).map((lv) => (
                <tr key={lv.name}><td>{lv.name}</td><td>{fmt(lv.tliKg)} kg</td><td>{lv.crewRated ? 'crew-rated' : 'not crew-rated'}</td><td>${fmt(lv.costM)}M</td></tr>
              ))}
            </tbody>
          </table>
          <h3>Lunar orbits</h3>
          <table className="data">
            <tbody>
              {Object.values(LUNAR_ORBITS).map((o) => (
                <tr key={o.name}><td>{o.name}</td><td>in {o.insertionDv} / out {o.departureDv} m/s</td><td>eclipse {o.eclipseMin} min</td></tr>
              ))}
              {Object.values(RELAY_ORBITS).map((o) => (
                <tr key={o.name}><td>Relay: {o.name}</td><td>coverage {Math.round(o.siteCoverage * 100)}%</td><td>{fmt(o.siteDistanceM / 1000)} km to site</td></tr>
              ))}
            </tbody>
          </table>
          <h3>Real spacecraft</h3>
          <table className="data">
            <tbody>
              <tr><td>Orion crew module</td><td>~9.3 t · {CAPSULES.orion.diameter} m · {CAPSULES.orion.habitableM3} m³ · 4 seats</td></tr>
              <tr><td>ESA service module</td><td>~6.2 t dry · ~8,600 kg propellant · 11.2 kW from 4 wings (~49 m²)</td></tr>
              <tr><td>Orion main engine</td><td>{ENGINES.aj10_190.name}: {(ENGINES.aj10_190.thrustN / 1000).toFixed(1)} kN, Isp {ENGINES.aj10_190.isp} s</td></tr>
              <tr><td>Orion heat shield</td><td>Avcoat, up to 4.06 cm thick</td></tr>
              <tr><td>Apollo crew module</td><td>~5.8 t · {CAPSULES.apollo.diameter} m · {CAPSULES.apollo.habitableM3} m³ · 3 seats</td></tr>
              <tr><td>Queqiao-1 relay</td><td>~450 kg · 4.2 m dish · L2 halo orbit</td></tr>
              <tr><td>Crew consumables</td><td>O₂ 0.84 · water ~3.0 · food ~1.8 kg per person per day</td></tr>
            </tbody>
          </table>
          <p className="note">Sources: NASA, ESA, NASA OIG, Apollo records. See docs/01-space-mission-knowledge-base.md.</p>
        </>
      );
  }
}

export function ManualBook() {
  const [i, setI] = useState(0);
  return (
    <div className="manual">
      <nav>
        <div className="manual-title">MISSION MANUAL</div>
        <div className="manual-sub">RIWA-FSR-001 · Rev A</div>
        {CHAPTERS.map((c, k) => (
          <button key={c} className={k === i ? 'on' : ''} onClick={() => setI(k)}>
            <span>{k + 1}</span>
            {c}
          </button>
        ))}
      </nav>
      <article>
        <Chapter i={i} />
        <div className="manual-nav">
          {i > 0 && <button onClick={() => setI(i - 1)}>◀ {CHAPTERS[i - 1]}</button>}
          {i < CHAPTERS.length - 1 && <button className="primary" onClick={() => setI(i + 1)}>{CHAPTERS[i + 1]} ▶</button>}
        </div>
      </article>
    </div>
  );
}

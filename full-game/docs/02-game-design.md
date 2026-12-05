# Game Design Document: Space Mission Design Game

**Name:** *RIWA Space Game* (chosen 2026-10-12)
**Challenge:** NASA Space Apps 2026, "Space Mission Design Game"
**Platform:** desktop web browser, high-fidelity 3D
**Audience:** engineers, astronauts-in-training, advanced students (Guided mode also lets beginners play)

Domain numbers and equations live in [01-space-mission-knowledge-base.md](01-space-mission-knowledge-base.md).

---

## 1. Decisions locked with the product owner (2026-10-10)

| Topic | Decision |
|---|---|
| Crew | **Crewed from the start** |
| Satellite | **Far-side comms relay**, released **in lunar orbit** |
| Mothership end state (MVP) | **Lunar orbit operations**. Earth return and re-entry come in build step 2, but return ΔV, consumables and heat shield are **budgeted and checked from the design phase**. |
| Lunar orbits available | **LLO, elliptical frozen orbit (ELFO) and NRHO from the start** |
| Flight control | **Plan + manual override**: players plan burns as maneuver nodes, the autopilot executes them, and manual attitude/throttle is available |
| Launch | **Full ascent physics in the MVP** |
| Crew ship building | **Modular parts**, with an **Orion-like reference preset** |
| Rockets | **Real vehicles with public data**, cited |
| Assistance | **Guided + Expert** modes |
| Failures | **Random failures from the MVP**, driven by reliability choices and a **seeded** RNG (replayable) |

---

## 2. Vision

> Design a crewed lunar mission from a blank parts list. Launch it on a real rocket through real physics. Fly it to the Moon and deliver a relay satellite to the far side. Then live with every choice you made.

There are **no scripted outcomes**. Every result emerges from the physics and subsystem models fed by the player's design. When something goes wrong, the debrief traces it back to the decision that caused it.

---

## 3. The mission (default scenario)

**Mission brief:** A robotic lander is operating on the lunar far side at **Schrödinger basin (~75° S, 132° E ⚠)**. The far side never faces Earth, so the lander can't talk home. Your crew will:

1. Launch on a crew-rated vehicle and reach Earth parking orbit.
2. Perform trans-lunar injection (TLI).
3. Insert into the chosen lunar orbit (LLO, ELFO or NRHO).
4. Release **RELAY-1** (a satellite carried in the service module or adapter). RELAY-1 then flies itself into its relay orbit (L2 halo or ELFO).
5. Use the relay link to **teleoperate the lander's rover from lunar orbit** during an N-day operations period.
6. End the MVP with the crew ship **ready to return** (step 2 adds the actual return and re-entry).

### Mission requirements (scored; values tunable per scenario)

| ID | Requirement |
|---|---|
| R1 | **Crew safety (gate).** No loss of crew. Peak ascent acceleration ≤ 4 g. Crew dose ≤ mission limit. ppCO₂ ≤ 0.5 kPa. Cabin 18–27 °C. |
| R2 | RELAY-1 reaches its target orbit within tolerance by day X. |
| R3 | Far-side site link availability ≥ 80% through the relay during operations, at ≥ 2 Mbps rover video (return link) and ≥ 64 kbps commands (forward link). Raised from 256 kbps in Step 2: Queqiao's 256 kbps supports science data, but teleoperating a rover from orbit needs live compressed video. |
| R4 | **Return readiness** at the end of operations: crew-ship ΔV ≥ return requirement + 10%, consumables ≥ return days + 2 days, heat shield rated for ~11 km/s entry. |
| R5 | Total program cost ≤ $5.5B including reserve. Raised from a $5.0B placeholder in Step 2 after checking NASA OIG (IG-22-003): ~$4.1B per SLS/Orion launch (SLS $2.2B, Orion $1.0B, ESA service module $0.3B, ground systems ~$0.6B), plus the relay, operations and reserve. |
| R6 | Schedule: launch within the assigned launch window. |

---

> **Direction change (2026-10-13):** the game now opens inside a walkable **RIWA Mission Integration Center** on Earth. The player is a person (third or first person) who designs at workstations, gowns up, and builds the spacecraft by hand and by crane. See **section 17**. The flow below still describes the mission after the spacecraft ships to the pad.

## 4. Game flow

```
TITLE → MISSION BRIEF → DESIGN BAY → DESIGN REVIEW (gate)
      → LAUNCH PAD → ASCENT → EARTH PARKING ORBIT → TLI
      → TRANSLUNAR COAST (MCCs, events)
      → LUNAR ARRIVAL (LOI / powered flyby + NRHO insertion)
      → RELAY RELEASE → RELAY INSERTION (second vehicle)
      → LUNAR OPERATIONS (teleop sessions, events, time warp)
      → DEBRIEF (score + consequence trace + telemetry)
      [Step 2: → TRANS-EARTH INJECTION → ENTRY → SPLASHDOWN]
```

### 4.1 Mission brief
- Objectives, requirements, budget cap, launch window, site location.
- Optional "historical context" cards (Queqiao, Apollo 13, Artemis).

### 4.2 Design bay (the engineering game)
- **3D view** of the stack as it is assembled. The procedural model scales visibly with choices: tank size from propellant volume, array area from power, dish diameter from antenna choice.
- **Live budget panel:** mass, ΔV (per phase, against requirements), power (sunlit and eclipse), thermal (hot and cold case), link margin, consumables (days), radiation estimate, cost, reliability (loss-of-crew and loss-of-mission estimate).
- **Design review gate:** checks every budget.
  - Guided mode explains each failure and suggests fixes.
  - Expert mode only lists the violated budgets.
  - **Players may fly a design that fails review.** The physics will show them why it was a bad idea.

### 4.3 Flight
- Mission-control style **console tabs**: FLIGHT, FDO, GNC, POWER/THERMAL, ECLSS, COMMS, SURGEON, BOOSTER (ascent only).
- **3D views:** chase camera, Earth–Moon system map with predicted trajectories, cockpit-style instrument view (later).
- **Time warp:** 1× to 100,000× during coast; automatically limited to ≤ 10× during burns and critical events.
- **Go/No-Go polls** before launch, TLI, lunar insertion and relay release. In Guided mode each console reports its status.

### 4.4 Debrief
- Score per requirement.
- **Consequence trace** (see §7): a causal chain from each outcome back to design and operational decisions.
- Telemetry charts: battery state of charge, temperatures, ΔV used vs planned, link availability, crew dose, CO₂.
- "What-if" hints in Guided mode, for example "with a 1.5 m relay dish instead of 1.0 m, link availability would have been ~93%".

---

## 5. Decision catalog

Each decision has an **immediate effect** (budgets in the design bay) and **downstream consequences** (the flight phase where it bites).

### A. Mission architecture

| ID | Decision | Options | Immediate effect | Bites later in… |
|---|---|---|---|---|
| A1 | Crew size | 2 / 3 / 4 | Consumables, ECLSS mass and power, cabin volume, metabolic heat | Whole mission. More crew = more teleop shifts (better objective score) but a heavier stack. |
| A2 | Planned lunar ops duration | 3–20 days | Consumables, array degradation, propellant for station-keeping | Radiation dose, SPE exposure probability, return readiness |
| A3 | Crew-ship lunar orbit | LLO 100 km / ELFO / NRHO 9:2 | ΔV budget (LLO round trip ≈ 1.8 km/s vs NRHO ≈ 0.85 km/s ⚠) | Eclipses (LLO 47 min every 2 h), thermal (lunar IR), Earth comms (LLO blocked ~40% of each orbit), relay deployment ΔV, navigation difficulty |
| A4 | Translunar trajectory | Fast direct / **Free-return** / (low-energy: robotic only, locked for crew) | TLI and arrival ΔV, transit time | Engine-failure survivability (free-return = automatic way home), Van Allen dose, consumables |
| A5 | Launch time within window | Slider within the 2 h window | — | Plane-change ΔV, arrival phasing (NRHO), lighting |
| A6 | Relay target orbit | L2 halo (Queqiao-1 style) / ELFO (Queqiao-2 style) | Relay ΔV and propellant | Far-side coverage %, link distance (power), relay eclipses, station-keeping |

### B. Launch vehicle

| ID | Decision | Options | Immediate effect | Bites later in… |
|---|---|---|---|---|
| B1 | Rocket | SLS Block 1, Falcon Heavy, Vulcan VC6, New Glenn… (real public data) | TLI capacity, cost, fairing volume, crew-rating | Ascent (simulated): overweight = lower orbit or failure. Non-crew-rated vehicles add loss-of-crew risk and human-rating cost. |
| B2 | Launch abort system | Tower LAS / none | ~7 t extra mass during early ascent ⚠ | Ascent failure survivability (random failures can strike the booster) |
| B3 | Ascent profile | Pitch-over time and angle, throttle bucket, parking-orbit altitude | — | Max-Q, peak g (crew limit), gravity/drag losses, insertion accuracy |

### C. Crew module

| ID | Decision | Options | Immediate effect | Bites later in… |
|---|---|---|---|---|
| C1 | Capsule size | 2-seat / 4-seat / stretched | Mass, habitable volume, heat-shield diameter | Crew performance, fatigue on long ops |
| C2 | Heat shield | Avcoat / PICA-class; thickness | Mass | Return readiness (R4); actually flown in step 2 |
| C3 | CO₂ removal | LiOH canisters / regenerable amine swing-bed | Mass vs power | CO₂ rise if power is shed or the scrubber fails |
| C4 | Radiation shelter | None / stowage-based (Orion-style) / dedicated water wall | Mass | SPE dose (random event) |
| C5 | Consumable margin | 0–50% | Mass | Survival time if delayed (failures, missed burns) |

### D. Service module and propulsion

| ID | Decision | Options | Immediate effect | Bites later in… |
|---|---|---|---|---|
| D1 | Main engine | AJ10-class hypergolic (~26.6 kN, ~316 s) / RL10-class LH2-LOX (110 kN, 465 s) / methalox (~360 s) / twin-engine | ΔV per kg, tank volume, mass | **Cryo boil-off** over long ops eats return ΔV. Long low-thrust burns cause gravity losses. Restart reliability; engine-out survivability. |
| D2 | Propellant load | Tank size and fill % | ΔV, mass | Every maneuver; return readiness |
| D3 | Auxiliary thrusters as engine backup | None / 8× ~490 N set (Orion-style) | Mass | Main-engine failure: can the crew still complete a burn? |
| D4 | RCS propellant | kg | Mass | Attitude control, wheel desaturation, docking/separation |

### E. Power

| ID | Decision | Options | Immediate effect | Bites later in… |
|---|---|---|---|---|
| E1 | Primary source | Solar arrays (area, cell type) / fuel cells (also make water) / hybrid | Power, mass | Sun-angle constraints vs fuel-cell reactant depletion; fuel cells couple to water supply and O₂ tank risk |
| E2 | Battery capacity | kWh | Mass | Eclipses (LEO 37 min, LLO 47 min every orbit, possible lunar eclipse lasting hours), safe-mode survival |
| E3 | Array gimbal | Fixed / 1-axis / 2-axis | Mass, cost | Power under attitude constraints (burn attitude, antenna pointing) |

### F. Thermal

| ID | Decision | Options | Immediate effect | Bites later in… |
|---|---|---|---|---|
| F1 | Radiator area and coating | m², α/ε choice | Mass | Overheating in LLO (lunar IR), high crew metabolic loads |
| F2 | Heater power budget / MLI quality | W, blanket grade | Power, mass | Cold cases: NRHO deep cold, eclipses, frozen hydrazine lines |

### G. Communications

| ID | Decision | Options | Immediate effect | Bites later in… |
|---|---|---|---|---|
| G1 | Band(s) | S / X / Ka / optical demo | Mass, power, cost | Data rate vs pointing precision |
| G2 | High-gain antenna diameter and transmitter power | 0.5–2 m, W | Mass, power | Link margin, video downlink, ops efficiency |
| G3 | Ground network | DSN 34 m / commercial network / both | Cost | Coverage gaps and achievable rates |

### H. GNC and avionics

| ID | Decision | Options | Immediate effect | Bites later in… |
|---|---|---|---|---|
| H1 | Navigation | Ground tracking only / + optical navigation camera | Mass, cost | Burn dispersions, correction ΔV, autonomy behind the Moon |
| H2 | Avionics grade | Rad-hard / COTS + redundancy | Cost, mass | Single-event-upset failures (random), radiation dose effects |
| H3 | Redundancy level | Single / dual / triple for computers, IMUs, transponders | Mass, cost | Random failures become recoverable or fatal |

### I. RELAY-1 satellite (the payload)

| ID | Decision | Options | Immediate effect | Bites later in… |
|---|---|---|---|---|
| I1 | Relay dish size and transmitter power | 1.0–4.2 m, W | Relay mass and power | Far-side link rate and availability (R3) |
| I2 | Relay propulsion and propellant | Monoprop / biprop, kg | ΔV, mass | Correcting release errors, reaching and keeping its orbit |
| I3 | Relay power and battery | m², Wh | Mass | Relay eclipses (ELFO), survival during lunar eclipse |
| I4 | Release point and time (operational) | Chosen in flight | — | Relay ΔV used, time to begin service |

### J. Program

| ID | Decision | Options | Immediate effect | Bites later in… |
|---|---|---|---|---|
| J1 | Test campaign | Protoflight / full qualification | Cost, schedule | Infant-mortality failure probability |
| J2 | Flight-proven vs new parts | Per component | Cost, mass growth allowance | Failure rates, performance |
| J3 | Cost reserve | % | Budget headroom | Schedule-slip events consume reserve; overrun penalty |

### K. Operational decisions in flight (examples)

- Manual ascent override: throttle and pitch, abort.
- Parking-orbit loiter time (consumables, boil-off and plane drift versus waiting for a better alignment).
- When to perform correction burns (earlier is cheaper).
- Attitude mode: thermal roll vs array pointing vs antenna pointing conflicts.
- Load shedding during low battery charge.
- Solar particle event response: shelter now, or keep operating.
- Failure response: switch to backup, safe mode, abort to free return, early return.
- Relay release timing and orbit.

---

## 6. Simulation models

All models live in a **pure TypeScript simulation core** with no rendering code. It can be unit-tested and reviewed by engineers.

| Model | MVP fidelity | Later upgrade |
|---|---|---|
| **Gravity / trajectory** | Earth + Moon point masses; Moon on a **circular orbit (CR3BP-consistent)**, plane inclined to the ecliptic. Earth J2 in Earth orbit. Integrated with adaptive Dormand–Prince RK5(4) during coast and fixed-step RK4 during burns. | Eccentric Moon + Sun gravity (bicircular), then JPL ephemeris (Horizons/SPICE) |
| **Ascent** | 3-DOF point mass over a rotating Earth. US Standard Atmosphere 1976. Mach-dependent drag. Thrust varies with ambient pressure. Real staging, throttle and burn times per vehicle. Gravity-turn + closed-loop upper-stage guidance. Max-Q and g tracking. LAS jettison. | 6-DOF with aerodynamic moments, wind, engine-out cases |
| **Maneuvers** | Finite burns with thrust and Isp from the engine choice, mass depletion and execution error (seeded). Maneuver nodes with prograde/normal/radial ΔV. | Closed-loop burn guidance |
| **Targeting assistant (FDO)** | Differential-correction targeting for TLI → LLO/ELFO, free return, and CR3BP NRHO (9:2) with outbound powered flyby + insertion. Precomputed reference trajectory families. | Full multiple-shooting optimizer |
| **Attitude** | Mode-based (inertial hold, Sun point, Earth point, burn attitude, thermal roll) with slew-rate limits. Reaction-wheel momentum tracked; desaturation consumes RCS propellant. | Full rigid-body dynamics |
| **Power** | Array output from real Sun angle and shadow (Earth and Moon, cylindrical/conical model), cell degradation, battery state of charge with efficiencies and depth-of-discharge stress, load list per mode, automatic load shedding (flight rules). | Temperature-dependent cell output |
| **Thermal** | Lumped nodes (cabin, avionics, battery, propellant, radiator) with heat capacity; Sun/albedo/IR loads from Earth and Moon; radiators; heaters. | View-factor model |
| **Comms** | Geometric visibility (Moon/Earth occultation, ground-station elevation for 3 DSN sites), full link budget, rate = min(power-limited, bandwidth-limited). Relay chain: site ↔ relay ↔ Earth. Data storage and downlink. | Weather (Ka), antenna pointing errors |
| **ECLSS** | Cabin O₂/CO₂/H₂O mass balance per crew; scrubber capacity and power; consumable depletion; cabin temperature coupled to thermal. | Trace contaminants, humidity |
| **Radiation** | Dose rate by region (Van Allen belt model by L-shell/altitude, GCR in deep space) times shielding factor. SPE events with seeded Poisson arrivals and solar-cycle rate; storm shelter reduces dose. | AP8/AE8-class belt models |
| **Reliability / failures** | Per-component failure rate λ (per hour) and per-event probabilities (engine start, separation, deployment). Modifiers: test level, heritage, redundancy, radiation dose, thermal stress. Seeded RNG. | Failure propagation trees, symptom-first diagnosis |
| **Cost** | Parametric gameplay cost model, mass-based per subsystem and calibrated to real anchors (launch prices, Orion-class costs), plus operations cost per day and reserve. | Schedule simulation |

### 6.1 Why the Moon is on a circular orbit in the MVP
NRHO and halo orbits are three-body orbits. In the CR3BP they are exactly periodic and can be computed reliably in the browser. With the real eccentric Moon they need ephemeris-based multiple shooting, which takes much more work. The CR3BP is the standard first model in NASA cislunar mission design, so it is a defensible choice for the MVP. The physics core is written so the Moon model can be swapped later.

### 6.2 Scale and precision
- The simulation uses 64-bit floats in SI units, in an Earth-centered inertial frame.
- Rendering uses a **floating origin** (the scene is re-centered on the camera's focus every frame) and a **logarithmic depth buffer**. That lets one scene show a 5 m antenna and the 384,000 km Earth–Moon distance without jitter.

---

## 7. Making every decision matter: the consequence engine

1. **Design parameters carry IDs** (A1, D1, E2…, §5).
2. Every model output that matters (battery charge, temperatures, ΔV remaining, link rate, dose) records **which parameters it depends on**.
3. When an **event** fires (low battery, missed comm pass, scrubber saturation, insufficient ΔV), it is logged with its **causes**: the parameters involved and how far each was from a value that would have avoided the event.
4. The debrief builds a **causal chain**, for example:

```
❌ R3 failed: far-side link availability 61% (required 80%)
   ← RELAY-1 spent 3 days reaching its orbit (planned: 1 day)
      ← Release-point error required 142 m/s; relay carried 95 m/s
         ← [I2] Relay propellant 18 kg (needed ≥ 27 kg)
         ← [K] Released 6 h early during a comm blackout
            ← [A3] LLO chosen: Earth link blocked ~40% of each orbit
```

5. **Guided mode** also shows "what-if" fixes by rerunning a cheap analytic estimate with the parameter changed.

---

## 8. Random failures (seeded)

- Every run has a **seed** shown in the corner (e.g. `SEED 7F3A-91C2`). The same seed and the same design give **exactly the same flight**, so instructors can hand out a scenario and compare trainees fairly.
- **Failure sources:**
  - Component failure rates (λ), affected by test level, heritage, redundancy, radiation and thermal stress.
  - Per-event probabilities: ignition, staging, separation, array deployment, relay release.
  - Environment: solar particle events (rate set by the solar-cycle phase), micrometeoroid hits (small).
- **Symptoms first:** failures show up in telemetry before the alarm, for example a pressure drop or current spike. Expert players can catch them early.
- **Instructor mode** (after the MVP): inject chosen failures at chosen times.

---

## 9. Modes

| | Guided | Expert |
|---|---|---|
| Design review | Explains every violation and suggests fixes | Lists violated budgets only |
| FDO assistant | Proposes burns; player accepts or edits | Player plans every burn; solver available as a tool, but its use is recorded |
| Alarms | Explained with a recommended procedure | Raw caution-and-warning tones and codes |
| Debrief | Consequence trace + what-ifs | Consequence trace + full telemetry export (CSV) |

---

## 10. Scoring

- **R1 crew safety is a gate.** Loss of crew means the mission failed; the debrief still shows the full trace.
- Then a weighted score:
  - Objective achievement (R2, R3)
  - Return readiness (R4)
  - Cost (R5)
  - Schedule (R6)
  - **Efficiency**, which lightly penalizes over-design (e.g. a huge unused ΔV margin) so players learn to optimize rather than over-build
- Training metrics: response time to failures, correct use of procedures.

---

## 11. Art direction

- **Photoreal, physically based:** PBR materials, HDR, ACES/AgX tone mapping, bloom on the Sun and engine plumes, atmospheric scattering on Earth's limb, earthshine on the Moon.
- **True scale and true lighting**: one light source, the Sun; deep space is black and star-filled.
- **Spacecraft:**
  - MVP: procedural geometry driven by the design (tanks, arrays, dish, capsule).
  - Later: glTF parts from NASA 3D Resources and other CC0/CC-BY sources.
- **UI:** dark mission-control aesthetic, monospace telemetry, clean charts. **No NASA insignia or logos.**

### Assets needed (free / public domain where possible)

| Asset | Source | Format we want |
|---|---|---|
| Earth day map | NASA Visible Earth: Blue Marble Next Generation | 8k JPG |
| Earth night lights | NASA Black Marble | 8k JPG |
| Earth clouds | NASA Visible Earth cloud composite | 8k JPG/PNG |
| Earth ocean/specular mask, bump | NASA Visible Earth (topography, land/water mask) | 4–8k |
| Moon color | NASA SVS CGI Moon Kit: `lroc_color_poles` | 8k–16k TIFF → we convert |
| Moon relief | CGI Moon Kit: LOLA displacement `ldem_16` | Float TIFF → we convert |
| Star background | NASA SVS Deep Star Maps (or a Hipparcos-based star catalog rendered as points) | EXR/TIFF or CSV |
| Orion-like capsule, SLS, others | NASA 3D Resources (science.nasa.gov/3d-resources) | GLB preferred; OBJ/STL acceptable |

---

## 12. Technical architecture

| Layer | Choice | Why |
|---|---|---|
| Language / build | **TypeScript (strict) + Vite** | Fast dev server, type safety for the physics |
| 3D | **three.js** via **React Three Fiber + drei**, **postprocessing** for bloom and tone mapping | Most mature web 3D ecosystem; glTF support |
| UI | **React** + a small state store (**Zustand**) | The design bay and consoles are UI-heavy |
| Charts | **uPlot** | Very fast telemetry plots |
| Tests | **Vitest** | Validate physics against known answers |
| Hosting | Static site (Vercel / Netlify / GitHub Pages) | Judges open one link and play |

### Folder layout (planned)

```
src/
  sim/            pure physics + subsystem models (no three.js, no DOM)
    core/         constants, vector math, integrators, RNG, events
    orbit/        gravity, moon model, CR3BP, targeting, maneuvers
    ascent/       atmosphere, aero, staging, guidance
    systems/      power, thermal, comms, eclss, radiation, reliability, cost
    mission/      phases, requirements, scoring, consequence engine
  data/           parts catalog, launch vehicles, engines (each value with a source note)
  render/         three.js scene: earth, moon, sun, stars, spacecraft, trajectories, cameras
  ui/             React screens: brief, design bay, consoles, debrief
tests/            physics validation tests
docs/             knowledge base, design document, decision log
public/assets/    textures, models
```

### Physics validation tests (planned)
These are the "trust me" layer for engineers and judges:
- LEO period (185 km ≈ 88.2 min) and vis-viva speeds
- Hohmann ΔV and TLI ΔV (≈ 3.13 km/s)
- LLO period (100 km ≈ 118 min)
- Energy conservation of the integrator over 30 days of coast
- CR3BP Jacobi-constant conservation and NRHO period ≈ 6.5 days
- Rocket-equation round trips
- Ascent payload to LEO within ±10% of published figures per vehicle
- Link budget versus a DSN handbook example

---

## 13. Build plan (≈ 25–28 coding hours)

| Step | Hours (est.) | Deliverable | Demo moment for teammates |
|---|---|---|---|
| 0 | done | Knowledge base + this design document | — |
| 1 | ~3 | Project scaffold, physics core (constants, vectors, integrators, gravity, Moon model) + validation tests. 3D Earth–Moon–Sun scene with real textures, stars, camera controls, time warp. | "Fly the camera from Earth to the Moon at true scale" |
| 2 | ~4 | Parts catalog + design bay: 3D procedural ship, live budgets, Orion-like preset, design review (Guided/Expert) | "Add a crew member and watch the rocket stop being able to lift it" |
| 3 | ~4 | Launch-vehicle data + full ascent physics, ascent HUD (altitude, speed, Q, g), manual override, LAS | "Real launch; overweight stacks fail to make orbit" |
| 4 | ~4 | Maneuver nodes, trajectory prediction, finite burns, TLI with FDO assistant, free return, correction burns | "Plan TLI, watch the trajectory reach the Moon" |
| 5 | ~3 | Lunar orbits: LLO/ELFO insertion; NRHO via CR3BP corrector + powered flyby + insertion | "Orion-like ship parked in NRHO" |
| 6 | ~3 | Subsystem simulation in flight: power/eclipse, thermal, comms/occultation/DSN, ECLSS, radiation; console tabs | "Lose the Earth link behind the Moon" |
| 7 | ~2 | RELAY-1 release + its own insertion, far-side coverage objective, teleop sessions | "Relay comes online; link to the far side lights up" |
| 8 | ~2 | Seeded random failures + solar particle events + flight-rule responses | "Engine fails; free-return saves the crew" |
| 9 | ~2 | Debrief, scoring, consequence trace, polish, deploy | Full MVP run |

If time runs short, the fallback order is:
1. Simplify NRHO targeting to a precomputed "assist" solution.
2. Reduce the thermal model to 2 nodes.
3. Defer the Ka/optical comms options.

**Step 2 of the project (after the MVP):** Earth return + entry + splashdown, instructor mode, high-fidelity ephemeris, glTF part models, more scenarios (crewed landing, Gateway logistics), multiplayer console roles.

---

## 14. Resolved questions (2026-10-12)

1. Name: **RIWA Space Game**.
2. Budget cap and requirement thresholds in §3 are accepted as the defaults; they can be retuned later against real program data.
3. **Desktop first.**
4. Code is hosted on the owner's GitHub account and deployed on Vercel.

## 15. Implementation notes (Step 1)

- **Time** is TT seconds since J2000. Wall clock is UTC with TT − UTC = 69.184 s; UT1 ≈ UTC.
- **Frame** is Earth-centred inertial, J2000 equator. Precession since 2000 (~0.36°) is ignored.
- **Floating origin:** the focused body sits at the render origin. Positions are differenced in float64 and only then converted to float32 km.
- **Exposure:** surface radiance = albedo × SURFACE_SUN × cos i. The atmosphere uses the matching irradiance (π × SURFACE_SUN). The Moon's display-stretched LROC map is scaled to its real ~0.12 albedo, and auto-exposure opens when the Moon fills the view.
- **Validation found a documentation error:** a 185 km orbit takes 88.2 min, not 88.4 (corrected in the knowledge base).

## 16. Implementation notes (Step 2: design bay)

Code: `src/sim/design/` holds the catalog, mission tables, budgets and review as pure TypeScript. `src/ui/design/` is the interface and `src/render/ship/` the 3D model. Every catalog value carries a source note; estimates are flagged ⚠ in the UI.

**Budget models** (`budgets.ts`):

| Budget | Model |
|---|---|
| Mass | Itemized dry mass per subsystem plus a mass growth allowance (5% flown, 15% new), crew, and consumables sized to mission days + 2 contingency days + margin. The LAS counts as a 15% equivalent TLI penalty (jettisoned at ~3 min; Step 3 simulates it exactly). |
| ΔV | Burns are sequenced through the rocket equation with the mass falling as propellant, consumables and RELAY-1 leave. Finite-burn losses scale with thrust/mass. Cryogenic boil-off accrues per day. The ship is "stranded" at the first burn it cannot complete. |
| Power | Array output = flux × efficiency × area × packing × losses × pointing, calibrated to the ESM's 11.2 kW. While sunlit, generation must also recharge the eclipse energy. The battery's depth-of-discharge limit tightens with cycle count. |
| Thermal | Hot case: radiator emission at 280 K minus the absorbed environment for the chosen orbit (LLO lunar IR is large). Cold case: radiator leak with flow control vs internal dissipation, plus propellant-line heaters. |
| Comms | Full link budgets (EIRP, free-space loss, G/T, Eb/N0 = 2.5 dB + 3 dB margin). Rate = min(power-limited, bandwidth-limited). Relay return link (rover 10 W, 20 dBi), forward link to the rover's low-gain antenna, and relay trunk to Earth. |
| Radiation | Belt crossings + GCR per day + solar particle event probability (Poisson, 3/yr) × shelter factor. |
| Cost | Gameplay cost model calibrated so the reference design reproduces NASA OIG per-unit costs. Ops cost per day; test campaign; reserve. |
| Risk | Simplified probabilistic risk assessment: launch vehicle (with or without LAS), engine starts (aux thrusters / free return as mitigations), avionics strings (exponential failure, redundancy), life support, heat-shield margin, background. |

**Reference design results:**

| Item | Model | Public figure |
|---|---|---|
| Crew module | 9.67 t | ~9.3 t |
| Service module dry | 6.43 t | 6.2 t |
| Arrays | 11.2 kW | 11.2 kW |
| ΔV at TLI | 1,291 m/s | 1.05–1.35 km/s |
| Stack at TLI | 25.2 t (666 kg margin on SLS Block 1) | — |
| Cost | $5.36B | under the $5.5B cap |
| Loss of crew | 1 in 210 (warning vs 1-in-270 target) | — |

**Consequences locked in by tests** (`tests/design.test.ts`):
- LLO strands an Orion-class ship.
- An ELFO relay can't reach 80% coverage.
- A 1 m relay dish can't carry rover video from L2.
- Falcon Heavy can't lift the stack.
- No storm shelter fails the dose limit.
- A 3 cm heat shield fails.
- 11 t of propellant breaks the SLS mass limit.
- A cryogenic engine boils off more than 500 kg.
- Removing the LAS more than triples loss-of-crew risk.
- LLO forces deeper power and battery margins.

## 17. The RIWA Mission Integration Center (first chapter, 2026-10-13)

**Product decisions from the owner:**
- The player is the mission's **lead engineer, who later flies** the spacecraft.
- Big modules move by **crane**, small parts are **carried by hand**.
- A **stand-in mannequin** is used now; a real character model comes later.
- CC0 assets may be downloaded.
- **Nothing is preset:** every decision starts undecided.

**The building** (`src/world/layout.ts`; real-world reference: Orion integration at KSC's O&C building):

| Area | What it holds |
|---|---|
| Engineering office | Ten subsystem workstations A–J; your desk with the Mission Manual; the mission brief wall display; the Systems Engineering console and wall screen; the glass Review Board room |
| Gowning room | Lockers and a rack of clean-room garments (coverall, hood, mask, gloves, boots) |
| Air shower | Doors open only for a gowned person |
| High bay (ISO 8 clean room) | 44 × 44 × 24 m. Elevated ring integration stand, 20 t bridge crane with console, receiving pallets for crane parts, carts for hand-carried parts |

**Gameplay loop:**
1. **Design.** At each workstation the player makes that subsystem's decisions; every decision starts empty. Live readouts show the engineering numbers and say which other stations they depend on. **Release to fabrication** is possible only once every decision is made.
2. **Fabrication.** Release turns the design into flight parts (17 for an Orion-like design). Each arrives in the high bay after a short delay: crane parts on pallets, hand parts on carts.
3. **Budget closure.** The Systems Engineering console runs the full budget engine and design review (section 16).
4. **Clean-room protocol.** Gown up → air shower → high bay. Leaving to the office takes the garments off.
5. **Integration in real order** (`src/game/parts.ts`):
   - service module structure;
   - engine, radiators, arrays (stowed for launch), batteries, antenna, radio, RELAY-1;
   - crew module adapter, then the crew module;
   - avionics, navigation camera, life support, shelter, provisions;
   - launch abort tower last.

   Crane lifts are animated (bridge → trolley → hoist → place). Hand parts are carried in sealed containers.
6. **Engineering change orders.** A subsystem with installed hardware is locked. An ECO de-integrates its parts and everything mounted on them.
7. **Flight Readiness Review** in the Review Board room. GO requires a complete design, all hardware integrated, and no failed requirement.

**Guided vs Expert:**

| | Guided | Expert |
|---|---|---|
| Mission Manual | Handed over at the start (chapters: role, controls, mission, design principles, subsystem guide, clean room and integration, reference data) | Lying on the desk to find |
| Objectives | On-screen objective card, plus an amber arrow over the target (visible through walls) and a flowing chevron path on the floor routed through doors | None |
| Hints | Under every decision | None |
| Facility directory (Tab) | Available | Available: floor plan with your position, and a list of what is where |

**Tech:**
- The world is a separate R3F canvas: PBR materials from Poly Haven CC0 textures, CC0 props (desks, chairs, plants, carts, shelves, extinguishers, cameras), area and spot lights, ambient occlusion (N8AO), bloom, AgX tone mapping, SMAA.
- Movement uses kinematic circle-vs-box collision with door states.
- The third-person camera avoids walls.
- Game state (`src/game/store.ts`) is saved in the browser.
- Tests in `tests/game.test.ts` cover integration order, change orders, guide progression and the walkable route.

**Superseded in part by section 18:** the 17-part integration became a hands-on build floor with a test campaign; the stand-in mannequin was replaced by a CC0 rigged character.

## 18. The build floor and the test campaign (2026-10-13)

**Owner decisions (answered in a question round):**
- **What you build:** a structure kit plus parts. You assemble the bare structure first, then install every component.
- **Where:** the high bay is the build floor, with a tool crib, bonded stores and a new environmental test wing.
- **Level of detail:** about 100–130 components.
- **How:** carry the part, line it up on its guide pins, then fasten it with skill actions.
- **Design, then build:** the workstations size the parts. Changing hardware that is already installed needs an engineering change order.
- **Tools:** all four sets (mechanical, electrical, fluids, thermal and alignment), under full tool control with FOD.
- **Mistakes:** hidden defects. Tests catch some; the rest fly.
- **Build sequence:** two work stands, then the crew module is mated onto the service module.
- **Work orders:** real work orders with QA buy-off in both modes, shown as a side panel.
- **Mount choices:** many parts have 2–3 alternative mounts, which affect center of mass, heat and cable runs.
- **Cabin:** you can climb inside the crew module.
- **Crane:** automatic in Guided, a hand pendant in Expert.
- **People:** a small team of technicians and a QA inspector.
- **Schedule:** a program clock and a launch date.
- **Tests:** the full campaign now (shaker, acoustic, thermal-vacuum, EMC).
- **Assets:** a Quaternius CC0 character, and a mix of procedural and downloaded models.
- **Sound:** now.

### 18.1 The build plan (`src/game/ait/plan.ts`)
Every flight item comes from the released design:
- tank radius and length from the propellant load and engine (cryogenic tanks are unequal: LH2 needs about 3× the volume of LOX);
- battery pack count from the battery capacity;
- seat count from the crew size;
- flight-computer count from the redundancy;
- array wing length from the array area;
- radiator height from the radiator area;
- stowage-bag count from the consumables.

Item masses split the budget masses, so the built spacecraft weighs what the design says (tested within ±15%).

Each item carries:
- **Mounts.** Equipment-bay slots are shared by all bay boxes. Other choices: the RELAY-1 deployer and the high-gain antenna side, star-tracker positions, stowage lockers, optional ballast.
- **Steps**, chosen from:
  - placing: place, crane operation;
  - preparation: thermal pad, bond-surface prep;
  - fastening: torque (spec and cross pattern), torque stripe, lockwire;
  - connections: 38999 connectors, SMA RF connectors, B-nut fittings;
  - checks: helium leak check, bonding measurement;
  - finishing: MLI seam tape, harness clamps, stowage straps;
  - alignment with the laser tracker and shims;
  - closeout: FOD inspection, photographs, hatch;
  - final closeout: remove-before-flight tags;
  - QA buy-off.
- **Real values:**
  - bolt torques: M4 2.5, M5 5, M6 8.5, M8 21, M10 41, M12 72, M16 180 N·m;
  - B-nuts: 1/4 in 15, 3/8 in 30, 1/2 in 50 N·m;
  - SMA connectors: 0.9 N·m;
  - bonding: ≤ 2.5 mΩ (NASA-STD-4003 class R);
  - helium leak: ≤ 1×10⁻⁶ scc/s per joint;
  - lockwire: 7–10 twists per inch.

**Build sequence (enforced by item dependencies):**
1. Service-module structure: aft bulkhead, engine and gimbal actuators (you stand on the open bulkhead), 8 longerons, 4 tanks (opposite pairs hold the same fluid so the center of mass stays on the axis), helium bottles, forward ring, tank struts.
2. Propulsion plumbing: regulator panel, feed lines, pressurant lines.
3. Main harness, then the equipment-bay boxes.
4. Bay closeouts, then shear panels, radiators and MLI blankets.
5. Exterior hardware: RCS pods, auxiliary engines, array drives and stowed wings, antennas, RELAY-1 deployer and satellite.
6. Crew module adapter and star trackers.
7. Crew module: the pressure vessel, then the cabin from inside (harness, flight computers, IMUs, displays, hand controllers, life support, tanks, toilet, stowage, shelter, seats last), then the cabin closeout and hatch.
8. Crew module exterior: RCS clusters, backshell panels, parachutes, forward bay cover.
9. Heat-shield mate (lift the crew module, place the shield, lower onto it).
10. Crew module to service module mate (six tension ties).
11. Test campaign.
12. Launch abort system, final closeout.

**Safeguards:** a bay cannot be closed while equipment still needs its slots, so a build cannot soft-lock.

### 18.2 The rules (`src/game/ait/engine.ts`, `campaign.ts`)

**Skill actions decide quality.** Each of these becomes a hidden defect you only learn about if a check or test finds it:
- a click-type torque wrench pulled past the click is over-torqued; let go early and the bolt is loose;
- a connector coupling released before the last detent is half-mated (red band visible);
- a partial thermal pad overheats the box in vacuum;
- a lifted blanket seam leaks heat;
- an unlatched clamp lets the harness chafe;
- lockwire with too few twists works loose (too many and it snaps immediately);
- a loose strap lets stowage shift;
- handling an ESD-sensitive unit without the wrist strap plugged in causes a 30% latent failure;
- torquing out of the cross pattern (Expert) leaves uneven preload;
- the out-of-calibration wrench TW-0417 makes every bolt about 18% tighter than the dial says;
- a washer dropped while closing a panel is trapped behind it as FOD.

**Checks that fail on the spot:**
- B-nut leaks: under-torque leaks 80% of the time, over-torque 60%, correct torque 3%.
- Bonding fails 70% of the time without surface prep.

**QA buy-off:** the inspector walks over and checks:
- connector red bands (55% chance to notice);
- a two-fastener torque audit at 90% of spec;
- the calibration of the tools used (70%); finding an expired wrench raises a nonconformance report and every fastener torqued with it is redone;
- the alignment report.

**As-built engineering:**
- lateral center of mass against a 0.5° gimbal-trim limit;
- heat per equipment bay against its cold-plate share of radiator capacity;
- RF cable loss from amplifier to antenna side;
- star-tracker separation.

**Program clock:** 16 working hours a day.
- Tasks add their labor hours, and walking around runs 1 working minute per real second.
- The launch window is day 120, with backups every 29.5 days; the standing army costs $1M a day.
- Part deliveries follow their lead times.

**Technicians and QA:**
- Technicians take routine orders and slip about 1.5% of the time.
- The QA inspector walks to you for each buy-off.

### 18.3 The test campaign
It starts once the crew module is mated and every order except the abort system is bought off.

| Test | Site | Days | Finds |
|---|---|---|---|
| Harness continuity and isolation | SM stand | 2 | half-mated connectors, chafe |
| Integrated functional test | SM stand | 3 | ESD damage, connectors, RF |
| Mechanism deployment | SM stand | 2 | loose hold-down bolts, lockwire |
| Mass properties | SM stand | 1 | measures mass and center of mass |
| Reverberant acoustic (141 dB) | Acoustic chamber | 3 | seams, loose bolts, FOD, straps |
| Sine and random vibration | Vibration lab | 7 | loose and over-torqued bolts, preload, FOD (particle noise), lockwire, clamps, straps |
| Thermal vacuum (4 cycles plus balance) | TVAC chamber | 21 | thermal pads, seams, ESD, connectors |
| EMC | Anechoic chamber | 6 | RF connectors, connectors |

**How a test plays out:**
- The stack rides a transporter into the test wing.
- Each run rolls detection for every hidden defect, with a probability by defect kind × severity.
- Each find becomes a discrepancy report (DR) that reopens the work order with rework.
- Fixing something inside a closed bay costs the bay: the panel, radiator, MLI and everything bolted to them come off. If the adapter is affected, the crew module is de-mated too.
- A test passes only when a run finds nothing.
- A protoflight campaign (J1) runs 20% faster and detects 10% better.

Whatever no test finds is still on board. These latent defects are the seeded failures of the flight chapters.

### 18.4 What you see and use
- **Stands:** the service-module stand has a deck at 3.6 m and platforms every 2 m up to the adapter, reached by a switchback stair tower. The crew-module stand has a pedestal and two platforms; the upper one folds back when the crew module is lifted. Walking uses surfaces, stairs as ramps, step height and head clearance (`src/world/levels.ts`). The guide routes across levels.
- **Tool crib:** a shadow board with 16 tools showing serial numbers and calibration stickers. You can carry 6 tools.
- **Bonded stores:** parts are issued over the counter against the active work order.
- **Receiving:** crane parts wait on pallets; when the pallets are full, they wait outside.
- **Work-order board:** every order, assigning technicians, skipping to the next delivery.
- **QA desk.**
- **Laser trackers:** shim three pads; a shim of *t* under a pad *r* from the center tilts the axis by *t*/*r*.
- **ESD ground points:** the strap cord reaches 8 m.
- **Crane console** and **test conductor console.**
- **Test wing:** reverberant acoustic room with horns, a shaker on a seismic block, a thermal-vacuum chamber with LN2 shroud, and an anechoic chamber lined with absorber pyramids.
- **HUD:**
  - the paper work order (steps, specs, rework);
  - tool belt with wrench settings;
  - gauges (Guided shows the torque band; Expert hears only the click);
  - guide-pin fit read-out;
  - crane pendant read-out;
  - program clock.
- **People:** the Quaternius Universal Animation Library mannequin (CC0), recolored per role by baked body regions:
  - office clothes;
  - clean-room coverall, hood, mask and nitrile gloves;
  - QA wears a blue hood and the stores clerk an orange one.
- **Sound:** synthesized with Web Audio, no downloads (wrench click, ratchet, washer clink, QA stamp, crane horn, air shower, footsteps, clean-room air handling).

**Guided vs Expert on the floor:**

| | Guided | Expert |
|---|---|---|
| Work order | Highlighted step, next point glows, cross pattern enforced | Paper only; cross-pattern order listed; any order allowed |
| Wrench | Auto-set to spec; gauge shows the target band | Set it yourself (R + wheel); only the click |
| Work points | All glow, arrow and floor path to the next | Faint markers only within 3 m |
| Crane | Automatic lift | Hand pendant, load swing, guide pins |
| FOD | Told when something drops | Only the sound |

**Next for this chapter:**
- Visible remove-before-flight streamers.
- Colleague voice lines.
- A cabin-specific exposure.
- Chamber doors that close during tests.
- The launch campaign (rollout, stacking on the rocket, ascent).

## 19. The launch campaign, part A: the pad and the ascent (2026-10-14)

**Owner decisions (question round):**
- **Site flow:** the full Kennedy flow.
  - Hands-on hazardous fueling in SCAPE suits.
  - Stacking in the VAB.
  - Crawler rollout.
  - The pad.
  - SLS gets all of it. Falcon Heavy (39A) and Vulcan (SLC-41) get their real pads with a shorter flow.
- **Player at launch:** in the crew seat. You see the cockpit displays and the external cameras, and hear launch control on the voice loop.
- **Who flies:** guidance flies the plan, and the player makes the abort calls. In Expert mode the player can also take the throttle and fly-by-wire rate command (a hand controller through the flight computer).
- **Ascent plan:** a nominal plan is set in design. On launch day the Flight Dynamics desk updates it against the morning's winds.
- **Countdown:** the real count, compressed, with built-in holds, GO/NO-GO polls, seeded weather and scrubs.
- **Physics:** full 6-DOF.
- **End of the chapter:** the parking orbit after the perigee raise. Translunar injection starts the next chapter.
- **Failures:** seeded launch-vehicle failures and build defects that escaped the test campaign, handled with real abort modes.
- **Look:** a multi-camera cinematic.
- **Models:** the rocket and pad are procedural, from published dimensions.
  - NASA 3D Resources models are used for large static structures only where they beat the procedural version.
  - The NASA mobile launcher model is a 0.6 MB FBX with 256 px textures, so the tower is procedural.
- **Build order:** Part A is the ascent and the pad (this section), Part B the site flow, Part C the crew's day and the countdown.

### 19.1 Simulation (`src/sim/ascent/`)

| File | What it models |
|---|---|
| `atmosphere.ts` | US Standard Atmosphere 1976: the seven geopotential layers to 86 km, then the published density table to 1,000 km. Tested against Table I. |
| `vehicles.ts` | SLS Block 1 and 1B, Falcon Heavy and Vulcan VC6, stage by stage with sources: dry and propellant masses, tank positions, and every engine's vacuum and sea-level thrust, Isp, throttle range and gimbal limit. Solid motors run on thrust traces normalised to propellant × Isp × g₀. Nozzle exit areas come from F_vac − F_sl = p₀·A_e. |
| `stack.ts` | The stages plus the player's spacecraft, as mass parts. Spacecraft masses come from the design budgets and the lateral CG from the as-built spacecraft. Mass properties update every 0.1 s; liquid settles aft, so the CG moves as tanks drain. |
| `winds.ts` | Seeded winds aloft over the Cape: a seasonal jet stream (strong in winter), shear layers, and calm air above 25 km. |
| `flight.ts` | The 6-DOF vehicle and its flight software (below). |
| `guidance.ts` | Closed-loop linear-tangent steering, the law behind Saturn's IGM and Shuttle/SLS PEG. A predictor–corrector Newton iteration solves it over the remaining burn, including staging coasts and the g-limit throttle. |
| `abort.ts` | Aborts in 3-DOF (details below). |

**`abort.ts` abort modes:**
- **Launch abort system:**
  - the abort-motor thrust trace;
  - attitude-control steering away from the stack;
  - the turn to heat shield forward;
  - tower jettison;
  - drogues, then mains, with wind drift under the canopies.
- **Abort to orbit, and the service-module perigee raise,** both on the service-module engine.
- **Lifting entry,** with Sutton–Graves heating.
- **Landing:** a land mask of Florida's shoreline and the Atlantic corridor decides ocean or land.

**6-DOF model:**
- **Integration:** a rigid body integrated with RK4 at 50 Hz, over a rotating oblate Earth (J2).
- **Aerodynamics:**
  - axial force from a Mach table;
  - normal force at a centre of pressure ahead of the CG, so the airframe is unstable, as real launchers are;
  - pitch damping.
- **Engines:** each engine has its own thrust with back-pressure losses, start-up ramp, throttle, and gimbal actuator (lag and a 10°/s rate limit).
- **Slosh:** pendulum modes in the big tanks, frequency √(a·1.84/R·tanh(1.84h/R)), 1% damping.
- **Flight computer:**
  - attitude error → rate command → moment command;
  - feed-forward of 80% of the aerodynamic moment and of the thrust trim, so it holds through an engine-out;
  - thrust-vector allocation into common pitch/yaw gimbal plus differential roll;
  - single-engine stages roll on RCS.
- **Guidance phases:**
  1. vertical rise;
  2. roll and pitch-over after the tower;
  3. gravity turn following the air-relative velocity, with load relief that keeps q·α inside the structural limit;
  4. closed loop after booster separation, with a floor that never lets the vehicle sink back into dense air;
  5. cutoff on the target speed;
  6. coast to apogee;
  7. perigee raise.
- **Day-of-launch trajectory design:** this is what flight dynamics teams do with the morning's balloon soundings.
  - A bisection on the pitch-over angle flies the 6-DOF model through the day's winds.
  - It finds the angle that reaches booster separation at the planned flight-path angle (20° for SLS).
  - Flatter, and the low-thrust SLS core is left too low to climb out of the air. Steeper, and it wastes propellant.
- **Monitoring and the emergency detection system:**
  - max-Q and Mach 1 events;
  - q·α warnings, with an automatic abort above 130% of the limit and break-up at 170%;
  - loss of control, from rates and attitude error;
  - booster case breach, a fireball the crew survives only if the abort started at least 0.5 s before.
- **Failures:**
  - **Kinds:** engine-out, booster breach, TVC hard-over, booster separation failure, core underperformance, IMU drift (voted out with redundancy ≥ 2), upper-stage ignition failure.
  - **Source:** seeded from the vehicle's reliability in the career; chosen by the instructor in the simulator.
- **Build defects:** latent defects from the build floor surface at the moment that would expose them. Each event carries its consequence for the rest of the mission.

  | Defect | Shows up at |
  |---|---|
  | Half-mated connector | Ignition (drops a bus) |
  | Loose bolts, lockwire | Max-Q |
  | Over-torqued bolt | Separation (cracks) |
  | FOD | Orbit (floats free) |

**Validation (`tests/ascent.test.ts`):**

SLS Block 1 against Artemis I:

| Quantity | Simulation | Artemis I / NASA |
|---|---|---|
| Liftoff mass | 2.60 million kg | 2.61 million kg |
| Max-Q | 34 kPa near T+62 s | — |
| Booster separation | T+2:11, ≈ 50 km | T+2:12 |
| LAS jettison | T+3:15 | T+3:16 |
| Main engine cutoff | T+7:50, into 30 × 1,807 km | T+8:03, into 30 × 1,806 km |
| Perigee raise | 40 m/s, to 185 × 1,802 km | — |
| Peak acceleration | 3.5 g | — |

After the perigee raise, 28 t of ICPS propellant is left for translunar injection.

Other checks:
- Falcon Heavy reaches a 185 km circular orbit inside 3.6 g.
- A late engine-out still makes orbit.
- An overweight stack reports its shortfall.
- A booster breach aborts, and the crew splashes down under 15 g.
- A pad abort in calm air lands offshore. In an onshore wind it drifts back over the beach, which is why pad-abort landing winds are a launch weather rule.
- An entry abort lands in the Atlantic.
- Abort-to-orbit becomes available late in the core burn.
- Vulcan cannot lift an Orion-class stack to orbit: it falls ≈ 1.5 km/s short, consistent with its 27 t LEO capacity.

### 19.2 What you see (`src/launch/`)
- **Coordinates:** a pad-centred east-up-south frame, in metres. Simulation states are converted from ECEF in float64, so nothing jitters even 2,000 km downrange.
- **Sky and haze:** single-scattering Rayleigh and Mie through a 100 km shell, used for both the sky dome and aerial perspective on the ground. The sky turns black with altitude; stars show at night and in space.
- **Earth:** the NASA Blue/Black Marble globe. Around the pad, a curved terrain tile (±120 km) drawn from real coordinates:
  - the Atlantic shoreline;
  - the Indian and Banana Rivers and Mosquito Lagoon;
  - the crawlerway and roads;
  - the pads and the VAB.

  A 2 m/px detail tile covers the area round the pad. The ocean has waves and sun glitter, and the tile edge blends into the globe's colours.
- **Pad:**
  - LC-39B's mound and flame trench;
  - Mobile Launcher 1: the base on its mounts, the 118 m lattice tower, umbilical arms that swing away at liftoff, tail service masts;
  - three lightning towers with catenary wires;
  - the water tower and the LH2 and LOX spheres;
  - landmarks: the VAB with its flag, and Pads 39A and 41.
- **Vehicle:** built from the same data as the simulation:
  - stages and adapters;
  - every nozzle gimballing as commanded;
  - the service module with its stowed arrays and fairing panels;
  - the crew module under its boost protective cover;
  - the abort tower with its scarfed nozzles.
- **Separations:** separated stages, panels and the tower tumble away on their own trajectories. After an abort you see the capsule with its abort-motor plumes, drogues, mains and risers.
- **Exhaust:**
  - shader plumes per engine type: solid; hydrolox with shock diamonds; kerolox with soot; methalox;
  - plumes widen and fade as the air thins;
  - a transonic condensation collar;
  - the plume as a light source;
  - CPU particles for flame-trench exhaust and deluge steam, booster smoke trails that drift with the winds aloft, and fire and smoke for a break-up.
- **Cameras:**
  - pad;
  - tower;
  - a long-range tracker at the press site that auto-zooms down to a 0.2° field of view;
  - chase (drag to orbit, wheel to zoom);
  - onboard, looking aft from the core and then the upper stage;
  - cockpit;
  - a director that cuts between them.
- **Cockpit:**
  - three display units drawn live: flight (attitude ball and flight director), trajectory, and systems with abort modes;
  - windows that stay dark under the boost protective cover until the tower goes.
- **HUD:**
  - clock;
  - altitude, speed, Mach, q, g, q·α and throttle tapes;
  - stage propellant;
  - guidance mode and time to cutoff;
  - orbit;
  - abort modes, with spacecraft Δv against Δv to orbit;
  - launch-control callouts;
  - camera, time-warp and abort controls;
  - a post-flight summary and flight log.
- **Sound:** synthesised rumble, roar and solid-motor crackle. On the ground the sound arrives at 343 m/s; in the cabin it is structure-borne.
- **Entry points:**
  - **Career:** "Ship to the launch site" after a GO at the Flight Readiness Review.
  - **Title screen:** "Ascent simulator", an instructor station where you choose the vehicle, an injected failure and its time, the season, the time of day and the weather seed.

**Next for this chapter:**
- **Part B:** shipping, the hazardous fueling facility in SCAPE suits, VAB stacking with the crane, crawler rollout.
- **Part C:**
  - the crew's launch day: weather brief, suit-up and leak check, Astrovan, white room, strap-in, hatch;
  - the compressed real countdown with holds, polls, weather and scrubs;
  - the Flight Dynamics desk in the launch control center.

## 20. The launch campaign, part B: the launch site (2026-10-14)

**Owner decisions (question rounds):**
- **Where:** new walkable buildings in the existing world map: the Multi-Payload Processing Facility (MPPF), VAB High Bay 3, the Falcon Heavy hangar at 39A and Vulcan's Vertical Integration Facility at SLC-41. Travel and convoys are time skips on the program clock; the rollout plays in the launch-site scene.
- **Fueling:** the hypergols (MMH and MON-3, or Aerozine 50 and N₂O₄ for an AJ10) by hand in SCAPE suits; helium, ammonia, water, O₂/N₂ and the crew module's hydrazine from a console with real limits.
- **VAB:** the crane lifts the spacecraft about 90 m onto an already-stacked SLS; torque the joint, connect the umbilical, close out.
- **Hazards:** full rules: SCAPE air, one propellant at a time, vapor alarms and evacuation, a leak with the other propellant present is a fire.
- **Loads carry into the flight:** usable propellant sets the Δv; stranded propellant flies as dead mass; off-nominal loads are flagged at the review.
- **All three rockets now:** the Falcon Heavy hangar and its transporter-erector; Vulcan's VIF and its rail platform.
- **Rollout:** driven and time-lapsed (Expert steers and levels the crawler); procedural crawler.

### 20.1 Site work orders (`src/game/site/`)

The launch-site jobs reuse the build-floor engine: each is an `ItemDef` with a `site` that only opens when the spacecraft is in that building (`ait.at`, a mirror of `campaign.stackAt`).

| Order | Steps |
|---|---|
| `site.fuel`, `site.ox` | bay configuration (console) → flight cap off → quick-disconnect on → hose B-nut to torque → vapor check → load by mass (console) → drain and purge (console) → disconnect → cap to torque → final vapor check → QA |
| `site.svc` | helium (slow fill), ammonia, water, O₂/N₂, hydrazine (console) → QA |
| `site.mate` | crane lift or cart roll-on (guide pins) → 12× M16 adapter bolts → torque stripe → ground umbilical → closeout inspection → photographs → QA |

- **`loads.ts`:**
  - load targets from the design (the propellant split at the engine's mixture ratio; water and oxygen from crew × days);
  - `usablePropellant`: the engine burns at its ratio, so the excess of either propellant is stranded;
  - the readiness table (good within 0.5%, waiver within 2%);
  - helium fill thermodynamics: compression heating grows with the fill rate, the bottle cools toward ambient, and the settled pressure scales with absolute temperature.
- **`siteRules.ts`:** shipping gates, cart rules (Guided refuses, Expert warns), the chance a transfer leaks from the state of the quick-disconnect and B-nut, spills after a short purge, hazards with a 90 s evacuation, fire when the other propellant (or its residue) is present, SCAPE air.

### 20.2 The buildings (`src/world/siteLayout.ts`, `Site.tsx`, `build/SiteCrane.tsx`)

- **MPPF:** lobby, SCAPE dress-out room (the bay door only opens to a suited player), control room behind blast glass, and the 44 × 48 m bay: the servicing stand, the fuel and oxidizer carts (only in the bay when moved in), hoses while a quick-disconnect is mated, the scrubber, vapor sensors with alarm beacons.
- **VAB:** Mobile Launcher 1 on its mounts with SLS (built from the same vehicle data as the flight), the work platform at the payload interface, the tower elevator, the 325-ton bridge crane, the transporter in the transfer aisle.
- **Falcon Heavy hangar:** the rocket horizontal on the erector's cradles; the spacecraft lies on its side on the integration cart (module +y along world +x); scaffolds and stairs at the payload interface.
- **VIF:** Vulcan on its mobile launch platform (deck at the pad's height), platform and elevator, crane.
- **Lights:** a fixed pool of four lights moves into whichever building you are in (no shader recompiles).
- **Crane and cart:** Guided runs the sequence (lift out of the aisle, across from the side away from the tower, down onto the adapter). Expert drives it from the pendant; the guide pins stop a misaligned load just above the adapter, and the cart's cradle must be trimmed to within 2 mm.

### 20.3 Rollout (`src/launch/rollout.ts`, `scene/Rollout.tsx`, `scene/Gse.tsx`)

- **Routes:** drawn from real coordinates and also painted on the terrain: the 39B crawlerway from the VAB (two curves, then straight north up the ramp); Falcon Heavy from the hangar at the foot of the 39A ramp; Vulcan's rails from the VIF.
- **Ramp:** a trapezoidal grade profile with 40 m vertical curves at the foot and the top, set so the ramp climbs exactly from the ground (−13 m) to the pad deck; about 5% for the crawler.
- **Crawler:** up to 1 mph (0.8 mph on the ramp); drifts off the centreline unless steered; the JEL cylinders level the launcher as the crawler pitches up. Beyond ±10′ for over a minute is a loads finding; past 30′ the convoy stops for a 12-hour structural inspection; off the lane, a 2-hour re-alignment. At the pad the launcher is lowered onto its six mounts (now 6.4 m tall, with the vehicle base 16 m above the deck).
- **Transporter-erector:** carries Falcon Heavy horizontal, nose back, docks to the launch mount and raises it in about ten minutes; it leans back 1.5° for the count.
- **Rail:** Vulcan's platform rides a 2.5% grade to SLC-41.
- **Hand-off:** the carrier keeps the stack in the same place on it as at the pad, so the last frame of the rollout is exactly the pad pose the flight starts from. The rollout's hours and incidents go back to the program clock and the launch-site record.
- **Sun:** the rollout starts at 9 a.m. two days before launch.

**Tests (`tests/site.test.ts`, `tests/ait.test.ts`):** mixture-ratio split and stranding, the load table, helium heating and settling, cart and fire rules, purge spills, the ramp profile, a guided crawler rollout (no incidents, 3–8 hours, under 10′), an expert rollout that never levels (stopped), Falcon Heavy erected and Vulcan on rails, loads into the flight, and the whole site flow (fuel, oxidizer, servicing, then the mate in the VAB) through the engine.

**Next:** Part C (§21).

## 21. The launch campaign, part C: launch day (2026-10-14)

**Owner decisions (question rounds):** full Part C before the Moon; the pad walked in the real launch scene; a hands-on crew checklist in the seat with mistakes causing holds; the count from call to stations to T-0 (long parts time-lapsed, the crew day at walking pace, the last 10 minutes in real time); the Flight Dynamics desk in a walkable firing room the evening before, with a late-balloon re-run on launch morning; real seeded weather rules; the voice loop in browser speech; NPC crewmates.

### 21.1 The count (`src/game/launchday/countdown.ts`)

- **Clock:** the T-minus clock stops in holds while the calendar runs on. Built-in holds (T-27 h, T-8:10, T-40 min, T-10 min) are planned backwards from the window so T-0 falls at its opening; the T-10 hold is flexible and absorbs unplanned holds.
- **Milestones:** call to stations, power-up, pad closeouts, recovery forces, the wake-up call, the L-1 and launch-morning forecasts, tanking (per vehicle: SLS hydrogen chill-down to topping; Falcon Heavy load-and-go at T-35 min; Vulcan LNG/LOX), the late balloon, hatch closure, the closeout crew off the pad, the crew access arm retracting, the terminal count, the hand-off at T-40 s.
- **Crew gates:** each job opens at a T (once the previous one is done) and is due by another; late holds the count. FD sign-off, crew rest, the briefing, suit-up, walkout, ingress, comm checks, suit and cabin leak checks, switches, abort modes, the poll (in the T-10 hold), visors.
- **Holds and scrubs:** mistakes become timed issues (a hold while the team works them). The T-10 hold releases only when the window is open and everything is GO. A weather violation in the terminal count recycles to T-10. If even resuming at once would put T-0 after the window closes, the attempt is scrubbed; recycle 24 h (48 h after tanking), the window coming back about 50 minutes later; scrub costs per vehicle (SLS $0.8M dry, $3M after tanking).
- **Pace:** live (1×) while a crew job is open or in the terminal count; 10× while the crew is awaited in the scene or in the final hold; otherwise 900× in the world and 60× in the scene.

### 21.2 Weather (`src/game/launchday/weather.ts`)

A seeded day of convective cells (more and later in summer, sea-breeze afternoons) that grow, mature with anvils, lightning and charged clouds, and decay as they pass at their own closest distance; ground winds with a sea breeze and gusts; a diurnal temperature; sea state; winter fronts with strong winds, cold mornings, thick cloud layers and rough seas. The rules: cumulus and anvils within 10 nmi, lightning within 10 nmi in 30 min, field mills ≥ 1.5 kV/m, thick cloud layers, peak winds > 34 kn, below 40 °F, abort-zone seas > 7 ft, upper-level winds NO-GO. The Launch Weather Officer's forecast is the fraction of the window that is acceptable, with seeded error growing with lead time; a forecast under 20% at the tanking poll scrubs before tanking.

### 21.3 Flight Dynamics (`src/launch/flightDynamics.ts`)

Each attempt has the evening balloon and a late balloon drifting 15–65% toward another profile. The desk designs the pitch-over against the winds (bisection on the staging flight-path angle with the 6-DOF model), flies a check case through max-Q and reads the peak q·α against the vehicle limit: the structural margin and GO/NO-GO. Expert and Guided can both try more load relief or a gentler turn. Typical margins: SLS 30–60%, Falcon Heavy 5–45%; Vulcan with an Orion-class spacecraft runs out of performance and comes out NO-GO on most winter days, a consequence of choosing it.

### 21.4 Where it happens

- **World** (`siteLayout.ts`, `LaunchDayWorld.tsx`, `LaunchDayOverlays.tsx`): the O&C crew quarters (bunks, the briefing room with the weather on the wall, the suit-up room with recliners, orange suits and technicians, the walkout door) and LCC Firing Room 1 (three console rows, the FD desk, the Launch Director's console, wall displays drawn live from the count). Crewmates sit at the table, then in the recliners, then wait by the door.
- **Launch scene** (`scene/CrewDay.tsx`, `CrewChecklist.tsx`, `CrewDayHud.tsx`): the Astrovan up the last half kilometre to the pad with three camera shots; the third-person pad walk (`padAccess.ts`: the ground by the tower, the elevator, the walkway along the tower face, the crew access arm, the white room), crewmates following in single file, the closeout crew in the white room; the crew access arm swings away when the count retracts it. In the seat the cockpit's flight display shows the count, and at the hand-off the existing final 40 seconds and the 6-DOF flight take over with the signed plan and the late winds, the Sun at the actual T-0.
- **Voice** (`voice.ts`): browser speech, a voice per console position, a radio click per line, a trimmed queue.

**Tests (`tests/launchday.test.ts`):** the holds plan T-0 onto the window; a perfect crew in good weather reaches the hand-off on time; a late crew holds the count and it resumes; a mistake costs an issue hold; a stormy window scrubs and recycles; summer afternoons are stormier than winter mornings; the FD desk designs and reads the margin; the late balloon differs.

**Next:** Step 4, translunar injection from the parking orbit and the flight to the Moon.

## 22. To the Moon, part A: cislunar flight dynamics (2026-10-20)

**Owner decisions (question rounds):** Step 4 runs from the parking orbit through RELAY-1's arrival on station (lunar operations and the debrief are Step 5); the player sits at the glass cockpit; the full ephemeris (Earth, Moon and Sun from offline analytic series), with the NRHO and the halo as real three-body orbits; every system live (power with eclipses, thermal, life support, radiation, DSN passes and blackouts); Houston uplinks the burns in Guided, Expert plans them with the same solvers (and that is recorded); a real crew timeline; failures seeded from the design's reliability plus escaped build defects, symptoms first; clickable 3D displays; RELAY-1 commanded from the cockpit; NASA LRO Moon maps (each file approved before download); the ship as built on the floor. Step 4 comes in four committed parts: **4A** the physics (this section), **4B** live systems and the crew day, **4C** the flight scene and the glass cockpit, **4D** the mission flow.

### 22.1 Ephemeris (`src/sim/ephem/`)

- **Moon:** ELP-2000/82 truncated as in Meeus ch. 47 (60 + 60 terms; λ, β, Δ to ~10″ and ~10 km). **Sun:** VSOP87 Earth series (Meeus appendix III). Both in the mean equator and equinox of date (mean obliquity, Meeus 22.2), the frame the sim already uses with GMST.
- **Ephemeris class:** cubic Hermite tables (Moon hourly, Sun daily, velocities by central difference) so the integrators can call it millions of times; IAU 2009 lunar orientation (with the E1–E13 terms) precessed to the frame of date, for selenographic coordinates and lunar gravity.
- **Gravity** (`orbit/gravity.ts`): Earth point mass + J2, the Moon and the Sun as third bodies (direct and indirect terms), optional lunar J2/C22 in the body frame; the 42-state variational equations (STM) for the shooting methods.

### 22.2 Three-body orbits (`orbit/periodic.ts`, `orbit/multishoot.ts`)

- CR3BP periodic orbits by symmetric differential correction and continuation: the **9:2 NRHO** (6.562 d, perilune ≈ 3 250 km, apolune ≈ 70 000 km) and a **Queqiao-like L2 halo** (A_z 13 000 km, 14.79 d).
- Into the real ephemeris: the CR3BP orbit is laid out from an epoch through the instantaneous Earth–Moon frame, cut into patch points (16 per revolution) and corrected by **multiple shooting** (minimum-norm Newton, damped by an RMS merit of all position and velocity defects) until the segments join to millimetres. Windows of 2–3 revolutions; every epoch tried converges in 1–3 s.

### 22.3 Flight-dynamics solvers (`src/sim/fdo/`)

- **Launch window** (`window.ts`): the parking orbit must contain the departure direction (opposite the Moon at arrival); the azimuth through the pad must stay in 72°–108°: two windows a day of about 4.5 h.
- **TLI and course corrections** (`targeting.ts`): coarse and pattern search, then Newton with finite differences and minimum-norm steps. Goals: perilune radius, inclination by **B-plane** targeting (cos i = cos θ cos δ), and a **free return** (aim behind the Moon, bracket the perilune distance that brings the return perigee into the entry corridor). A trajectory that would hit the Moon still reports its virtual perilune, so a correction can be aimed from it.
- **Insertion:** LLO (circularise at 100 km, ≈ 880 m/s), the crew **ELFO** 300 × 8 500 km, 12 h, 57.7° (≈ 400 m/s), the **NRHO** Artemis-style (`nrho.ts`): TLI to a 100 km lunar flyby, an outbound powered flyby burn, insertion where the paths meet. With no station to meet, the NRHO's phase is chosen so its apolune falls where the braked transfer peaks. For each of 12 flyby aims a free-time Newton finds a first arc (paths through the Moon rejected), then the meeting time is swept and refined with fixed-time **full-gravity Lambert** shots (`lambert.ts`: Newton + Broyden, warm starts), polished to metres. Result ≈ 290 + 265 m/s, then on the NRHO to the metre for days.
- **Finite burns** (`burns.ts`): the engine's thrust, Isp and mass flow, LVLH-held steering, accelerometer cutoff, seeded thrust/pointing/cutoff errors. **Finite-burn targeting** adjusts Δv, ignition and pitch until the burn as flown meets its goals. A 12-minute LOI on an AJ10 sinks the ship while it brakes, so LOI-1 is targeted as flown and a small LOI-2 circularises, as on Apollo.
- **RELAY-1** (`relay.ts`): to the **halo**, direct from the NRHO (a porkchop of Lambert shots run *backward* from the slow halo end, each cell warm-started, then a pattern search; ≈ 620–660 m/s, 4 d); from LLO or the ELFO first a tangential kick to a 40 000 km staging orbit, with the plane change on the slow transfer near its apolune (ELFO ≈ 360–620, LLO ≈ 850–1 010 m/s). To the relay **ELFO** (200 × 16 000 km, 24 h): two apse burns.
- **Geometry** (`geometry.ts`): conical Sun shadow with penumbra (Earth and Moon), line of sight past a body, the three DSN complexes with a 10° mask and the Moon in the way, elevation above a lunar site.
- **Navigation** (`nav.ts`): the error between the flight computer's estimate and the truth, and its covariance, carried by the true trajectory's STM with unmodelled-acceleration noise; DSN range and Doppler and optical fixes (Joseph-form Kalman updates on simulated innovations); burns add accelerometer scale and alignment errors. Planners target from the estimate, the ship flies the truth.

### 22.4 What the physics changed in the design tables (`sim/design/mission.ts`)

The design bay's estimates now carry the solvers' results (four May 2027 geometries, rounded up). **NRHO insertion 430 → 560 m/s** (the Artemis papers' ≈ 430 comes from longer optimisation than an in-game solver can afford). **RELAY-1 to the halo: from the NRHO 120 → 660 m/s, ELFO 450 → 630, LLO 750 → 1 010**; to the relay ELFO: NRHO 300 → 170, ELFO 30 → 85, LLO 550 → 600; transfer times updated. The reference design's relay hydrazine goes 60 → 145 kg (≈ 474 kg wet, Queqiao-1 was 449 kg). The crew ELFO perilune is 300 km (as the table always said). Saved designs keep their numbers, so a relay sized against the old 120 m/s will now come up short in the review.

**Tests (`tests/ephem.test.ts`, `tests/cislunar.test.ts`):** Meeus examples for the Moon, the Sun and obliquity; ephemeris interpolation; librations; the NRHO and halo against published values and convergence in the ephemeris; two launch windows a day; TLI and LOI to LLO; the crew ELFO; the free return; a midcourse correction rescuing a 0.3 m/s TLI error that would have hit the Moon; LOI-1/LOI-2 on an AJ10; the NRHO arrival held to the kilometre for six days; the relay to the halo (direct and staged) and to its ELFO; umbra and penumbra; a worst-case LLO eclipse of 40–48 min with Earth hidden 25–60% of the orbit; the DSN round the clock; navigation growing on a coast, shrinking on a pass, growing on a burn.

**Next:** 4B, the live systems and the crew day.

## 23. To the Moon, part B: the ship's systems and the crew day (2026-10-20)

Pure simulation modules in `src/sim/systems/`, driven by the player's design with the design budget's own coefficients, so what the design bay promised is what flight gives. The flight scene (4C) supplies the geometry and the crew's activities; `vehicle.ts` steps everything together in ≤ 60 s substeps (stable under time warp) and returns the telemetry and the caution-and-warning list.

- **Power** (`power.ts`): the arrays' output in the sunlight the shadow model gives (cells, area, gimbal pointing; gimbals parked for a main-engine burn halve it), a Li-ion battery (95% each way, C/2 charge limit), the budget's load lines switched by duty (heaters by thermostat, the transmitter by link state). Below 30% charge the bus sheds loads in order — crew systems, heaters, comms — never the computers, life support or pumps.
- **Thermal** (`thermal.ts`): three lumped nodes. The cabin, held at 22 °C by the heat-exchanger valve; the coolant loop and radiators, with a bypass that holds 5 °C in the cold, rising in a hot environment (infrared and albedo from the Earth and the Moon, the lunar surface 390 K at the subsolar point, 100 K at night); the propellant bay under insulation, kept warm by the heaters the player sized.
- **Life support** (`eclss.ts`): the cabin gases as masses in the free volume, the crew breathing by activity (sleep 0.7, rest 0.9, work 1.1, exercise 2.5 × the daily 0.84 kg O₂ / 1.0 kg CO₂), leakage, O₂ and N₂ makeup from the tanks loaded at the pad, water. CO₂ removal by the design's choice: amine swing-bed (holds ≈ 2 mmHg, vents water) or two LiOH canisters that load up and must be changed every 12 hours — skip the changes and CO₂ climbs past the caution within a day and a half.
- **Radiation** (`radiation.ts`): inner and outer belts in dipole L-shells, scaled to ≈ 2 mSv for a fast crossing; cosmic rays at 1 mSv/day beyond the magnetosphere, less inside it and low over the Moon; seeded solar particle events (Poisson at the budget's rate, lognormal sizes, X-ray warning 20–60 min ahead, rise over hours, decay over a day), cut by the storm shelter's factor when the crew is in it.
- **Communications** (`comms.ts`): the design budget's link equation at the real range to the DSN station in view; the omni when the high-gain antenna cannot point; a blackout with no station or behind the Moon; one-way light time.
- **Crew day** (`crew.ts`): CDR (the player), PLT, MS1, MS2. 8.5 h sleep in 24, post-sleep, meals, a 45-minute flywheel slot each, a daily public-affairs event, pre-sleep, LiOH changes. Burn preps and burns override the routine, and sleep moves clear of them (earlier if the day stays sensible, otherwise after).
- **Failures** (`failures.ts`): seeded at launch. Flight-computer strings at the avionics' failure rate, every engine start at the engine's start reliability, the scrubber at its reliability, generic rates for the rest, all scaled by the test campaign. **Escaped build defects** map by design group and defect kind to a failure of that subsystem (probability 0.2 + 0.6 × severity, loosening kinds early). A failure only bends the physics over its ramp time: a pump's flow falls, a leak opens, cells drop out.
- **Caution and warning** (`cw.ts`): limits on the telemetry with hysteresis, the master alarm until acknowledged. The symptom always comes before the alarm: the cabin warms before COOLANT/CABIN TEMP, and a slow leak is hidden in the pressure by nitrogen makeup until the N₂ TANK QTY caution gives it away.

**Tests (`tests/systems.test.ts`):** full battery in full Sun; LLO eclipses within the depth-of-discharge limit; an undersized battery sheds loads; the cabin at 22 °C in cruise; no heaters → propellant cold; a small radiator over the sunlit Moon overheats; a failing pump warms the cabin before any alarm; amine CO₂ and O₂ use; LiOH with and without changes; the hidden leak; ≈ 2 mSv belt crossing, 1 mSv/day, the Moon's shadowing, SPEs and the shelter; the link matches the budget; the crew day never sleeps through a burn and gets its sleep, exercise and canister changes; seeded failures, protoflight vs qualified, escaped defects, ramps and fixes, the master alarm.

**Next:** 4C, the flight scene and the glass cockpit.

## 24. To the Moon, part C: the flight scene and the glass cockpit (2026-10-24)

**Owner decision:** of the CGI Moon Kit files, only `ldem_16_uint.tif` (LOLA, 5760 × 2880, 31.7 MB) was downloaded, with approval; it became `moon_normal_8k.jpg` (tangent-space normals from the elevations, longitude wrapping, spacing shrinking with cos latitude), used on the 8k quality setting. The existing 8k LROC colour and 2k height maps stay.

- **The running flight** (`src/flight/flightSim.ts`): the ship's true state in the full ephemeris (one integrator carried frame to frame), mass and propellant, all the 4B systems every 60 s of sim time, the crew plan, seeded failures and solar events, the navigation filter with DSN tracking every 10 minutes in a pass, the event log. Finite burns, mass release, Houston's burn data sheet (`pad`) and RELAY-1's status are the hooks the mission flow (4D) uses.
- **Houston off the main thread** (`fdo.worker.ts`, `fdoClient.ts`): TLI, free return, MCC, NRHO arrival, relay transfers and finite-burn targeting run in a Web Worker; the HUD shows "Houston FDO is working a plan" while one is pending. A TLI plan solves in about half a second in the browser.
- **The scene** (`FlightCanvas.tsx`): the Step 1 Earth, Moon (now with the 8k normals), Sun and stars around a floating origin on the ship (on the Earth in the map), the ship as designed (`ShipModel`), pointed by its attitude mode (sun-tracking cruise, prograde, retrograde, Earth, Moon, burn). Three views: the **commander's couch** (cabin walls with four windows, the crew couches, the display panel; drag to look round), **outside** (orbit the ship), and the **map** (the Earth–Moon system, the predicted path, screen-sized markers). Sunlight follows the real Sun; the cabin light has no physical falloff because the scene is in kilometres.
- **Glass cockpit** (`displays.ts`, `actions.ts`): three display units drawn on canvases. Page keys along the top: FLT (MET, attitude, altitude, speed, orbit, Moon distance, ΔV and propellant left, navigation 1σ, next event), TRAJ (the predicted path in the Earth–Moon rotating frame, Earth-wide or near the Moon; red if it impacts), BURN (Houston's PAD: TIG, ΔV components and frame, duration, propellant, the targeted result), SYS (power, thermal, ECLSS with LiOH beds, radiation), COMM (station, elevation, range, light time, antenna, rate, voice margin, or LOSS OF SIGNAL), PLAN (the crew's flight plan, scrollable), RELAY, C&W (the annunciator matrix and the last loop lines). Soft keys along the bottom act on the page or the ship: attitude, map scale, subpages, scrolling, REQ PAD/ARM (handed to the mission flow), ACK, SHELTER, and ZOOM, which opens the unit full screen (clickable there too). Clicks in 3D land by texture coordinates.
- **HUD** (`FlightHud.tsx`): flight day, MET and UTC, cameras, pause and warp (1× to 10 000×), voice on/off, exit; the master-alarm button (caution amber, warning red) that acknowledges; the voice loop (CAPCOM, Flight Dynamics, and the crew calling out a master alarm) spoken with the launch-day voices. Keys: 1/2/3 cameras, , and . warp, space pause.
- **Predicted path** (`predict.ts`): 8 days ahead every 2 real seconds, half-hour samples, stopped at an impact, kept both inertial (map) and rotating at each sample's time scaled to the mean distance (TRAJ page).
- **Entry:** "Flight simulator" on the title screen starts the reference design in the parking orbit of the first lunar window on 11 May 2027. The career's hand-off from the ascent comes with the mission flow (4D).
- **Fixes found while flying it:** the belts no longer dose a 185 km parking orbit (they fade in above ~600 km, where the atmosphere stops absorbing them), and the radiation caution moved to solar-event rates (> 5 mSv/h; a belt crossing peaks near 2).

**Tests (`tests/flight.test.ts`):** five hours of warped parking orbit with the systems running and no alarms; the plan and failures are fixed by the seed; the predictor closes a parking orbit and carries a TLI arc to the Moon; the display keys map to pages, page keys and zoom.

**Next:** 4D, the mission flow: TLI on the upper stage, separation, the coast with course corrections, lunar orbit insertion, RELAY-1's release and its transfer to station.

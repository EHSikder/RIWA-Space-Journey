# Space Mission Knowledge Base

Reference for building the game's physics and engineering decisions. It covers how real missions are designed, the equations the simulator will use, and typical real-world numbers.

- Values are from public NASA/ESA documents and standard textbooks.
- **⚠** marks numbers that vary between sources or were not checked against a primary document. Verify these before quoting them to judges.
- Each section ends with **→ Game use**, which says how that knowledge turns into gameplay.

---

## 0. Constants and units

The simulator uses **SI units internally** (m, s, kg, N, W) and 64-bit floats (JavaScript `number`).

| Constant | Value | Notes |
|---|---|---|
| Standard gravity g₀ | 9.80665 m/s² | Used in Isp ↔ exhaust velocity |
| Earth GM (μ⊕) | 3.986004418 × 10¹⁴ m³/s² | |
| Earth equatorial radius R⊕ | 6,378,137 m | WGS-84 |
| Earth J2 | 1.08263 × 10⁻³ | Oblateness; drives orbit-plane drift |
| Earth rotation rate ω⊕ | 7.292115 × 10⁻⁵ rad/s | 465.1 m/s at the equator |
| Moon GM (μ☾) | 4.9028 × 10¹² m³/s² | |
| Moon mean radius R☾ | 1,737,400 m | LOLA reference radius |
| Earth–Moon mean distance | 384,400 km | Real orbit e ≈ 0.0549, i ≈ 5.145° to the ecliptic |
| Moon sidereal period | 27.3217 days | Synodic month (phases) 29.53 days |
| Moon orbital speed | ≈ 1.022 km/s | |
| Earth–Moon mass parameter (CR3BP μ) | 0.01215 | m☾ / (m⊕ + m☾) |
| Moon sphere of influence | ≈ 66,100 km | Laplace SOI = a·(m☾/m⊕)^(2/5) |
| Earth–Moon L1 | ≈ 326,400 km from Earth (≈ 58,000 km from the Moon) | |
| Earth–Moon L2 | ≈ 64,500 km beyond the Moon | Relay and NRHO region |
| Sun GM | 1.32712440018 × 10²⁰ m³/s² | |
| 1 AU | 1.495978707 × 10¹¹ m | |
| Solar flux at 1 AU | 1361 W/m² | Same at the Moon within ±3.4% (yearly variation) |
| Stefan–Boltzmann σ | 5.670374 × 10⁻⁸ W/m²K⁴ | Radiators |
| Boltzmann k | 1.380649 × 10⁻²³ J/K = −228.6 dBW/K/Hz | Link budgets |
| Speed of light c | 299,792,458 m/s | Earth–Moon one-way light time ≈ 1.28 s |

---

## 1. How real missions are designed

### 1.1 The process

1. **Objectives**: what must be achieved, for example "provide a far-side comms relay for a crewed lunar mission".
2. **Requirements**: measurable versions of the objectives, for example "≥ 90% link availability to a far-side site at ≥ 256 kbps for 14 days".
3. **Architecture**: launch vehicle, trajectory type, destination orbit, crew size, number of spacecraft.
4. **Design**: subsystems sized against requirements.
5. **Budgets**: mass, power, ΔV/propellant, data, link margin, thermal, pointing, cost, schedule, risk. Every subsystem is tracked against them.
6. **Reviews**: NASA life-cycle gates are MCR → SRR → PDR → CDR → … → FRR (Flight Readiness Review). Each gate checks the budgets still close.
7. **Operations**: the flight itself, run by flight controllers using flight rules and contingency procedures.

### 1.2 Margins engineers carry

| Budget | Typical margin at concept stage |
|---|---|
| Mass | 20–30% growth allowance on new designs; ~5% on flight-proven parts (AIAA S-120 style mass growth allowance) |
| Power | 20–30% |
| ΔV | 5–10% plus dedicated contingency/dispersion ΔV |
| Link | ≥ 3 dB |
| Consumables (crew) | Extra days for contingency return, often +1 to +3 days |
| Cost | 25–50% reserve; NASA budgets to a 70% Joint Confidence Level |

### 1.3 Coupling: why one decision ripples everywhere

This "mass spiral" is the core of the game:

```
+1 crew member
 → +O₂, water, food, CO₂ scrubbing per day          (life support mass)
 → +~120 W metabolic heat, +ECLSS power             (thermal + power)
 → bigger arrays/batteries, bigger radiators        (more dry mass)
 → more propellant for the same ΔV (rocket equation)
 → bigger tanks, more structure                     (more dry mass again)
 → heavier stack at launch → may exceed rocket capacity
 → lower parking orbit, or a bigger and costlier rocket
```

**→ Game use:** every part has mass, power, heat, cost and reliability. Budgets are recomputed live, so players feel the spiral.

---

## 2. Orbital mechanics

### 2.1 Two-body essentials

```
Vis-viva:              v² = μ (2/r − 1/a)
Circular speed:        v_c = √(μ/r)
Escape speed:          v_esc = √(2μ/r)
Period:                T = 2π √(a³/μ)
Hyperbolic periapsis:  v_p = √(v∞² + 2μ/r_p)
Plane change:          Δv = 2 v sin(Δi/2)      (cheapest where v is smallest)
```

- **Oberth effect:** a burn at high speed (low periapsis) changes orbital energy the most. That is why TLI and lunar insertion burns happen at periapsis.
- **Hohmann transfer:** two tangential burns between circular orbits. It is the minimum-ΔV two-impulse transfer for most ratios.

### 2.2 Earth parking orbit (LEO)

| Quantity | Value at 185 km circular |
|---|---|
| Speed | 7.793 km/s |
| Period | ≈ 88.2 min |
| Max eclipse | ≈ 37 min per orbit |
| J2 nodal drift (i = 28.5°) | ≈ −7.9°/day |

- **Launch-site effect:** Earth's rotation gives 465 m/s × cos(latitude). At KSC (28.57° N) that is about 408 m/s if you launch due east.
- The minimum orbit inclination equals the launch-site latitude unless you pay for a plane change.
- **Launch windows:** the parking-orbit plane must line up with where the Moon will be at arrival. That gives daily windows (from Earth's rotation) and monthly windows (from the Moon's position and declination, plus NRHO phasing for Artemis). Artemis windows are about 2 hours long on a few days each month.

**→ Game use:** waiting longer in the parking orbit costs consumables and cryo boil-off, and J2 drifts the plane. Launching late in the window costs ΔV.

### 2.3 Trans-lunar injection (TLI) and transfer types

| Transfer | Duration | TLI ΔV from 185 km LEO | Notes |
|---|---|---|---|
| Hohmann-like direct | ~5 days | ≈ 3.13 km/s (computed) | Minimum-energy two-body estimate |
| Fast direct (Apollo-like) | ~3 days | ≈ 3.15–3.2 km/s | Slightly more ΔV, less crew exposure |
| **Free-return** | ~3–4 days each way | ≈ 3.1–3.2 km/s | Figure-8 around the Moon. **Comes home with no further burns** (the Apollo 13 rescue). Constrains arrival geometry and costs more LOI ΔV. |
| Low-energy / ballistic lunar transfer | 3–4 months | ≈ 3.1 km/s, saves ~100+ m/s at the Moon ⚠ | Not suitable for crew (consumables, radiation) |
| Electric-propulsion spiral | months | — | Unsuitable for crew: weeks inside the Van Allen belts |

- Mid-course corrections (TCM/MCC) are budgeted at about 10–50 m/s total. Earlier corrections are cheaper; errors grow with time.
- Navigation comes from ground tracking (DSN range and Doppler) or onboard optical navigation (Orion carries an optical nav camera).

**→ Game use:** choosing the transfer type is a major decision that trades ΔV against duration, radiation and abort safety.

### 2.4 The three-body problem (Earth–Moon)

- **CR3BP** (Circular Restricted 3-Body Problem): the Earth and Moon move in circles about their barycenter, and the spacecraft is massless. It is the standard model for cislunar trajectory design.
- **Jacobi constant:** the energy-like quantity conserved in the CR3BP. It sets which regions are reachable.
- **Lagrange points:** L1 and L2 are unstable equilibria near the Moon. Orbits around them are *halo* or *Lyapunov* orbits.
- Real dynamics add the Moon's orbital eccentricity, the Sun's gravity and Earth J2. Orbits stay close to their CR3BP versions but need small station-keeping burns.

### 2.5 Lunar orbit options (crew ship and relay)

| Orbit | Key numbers | Pros | Cons |
|---|---|---|---|
| **LLO**, 100 km circular | v = 1.633 km/s, T ≈ 118 min, max eclipse ≈ 47 min every orbit | Close to the surface | **LOI ≈ 0.85–0.9 km/s and TEI ≈ 0.9–1.0 km/s**, so a round trip of ~1.8 km/s. Loses Earth contact ~40% of each orbit. Hot (lunar IR). Mascons perturb it, so only certain "frozen" inclinations (~27°, 50°, 76°, 86°) are long-term stable. |
| **ELFO** (elliptical frozen) | e.g. Queqiao-2: 12 h period; periselene over the far-side south pole ⚠ | Long dwell over one hemisphere, stable | Eclipses; more complex coverage |
| **NRHO 9:2** (Artemis/Gateway) | Period ≈ 6.5–6.56 days, perilune radius ≈ 3,200–3,550 km, apolune radius ≈ 70,000–72,000 km. Speed ≈ 1.67 km/s at perilune and ≈ 72 m/s at apolune. Designed to avoid Earth-shadow eclipses. Station-keeping is only a few m/s per year. | **Cheap to reach and leave.** Orion's round trip is ~0.8–0.9 km/s ⚠, which is why Gateway is there. Near-continuous Earth visibility. | Far from the surface. Hard to target (3-body). Dynamically unstable without station-keeping. |
| **DRO** (distant retrograde) | ~70,000 km from the Moon (Artemis I) | Very stable | Far; long transfers |
| **L2 halo** (relay) | e.g. Queqiao-1 | Sees the whole far side and Earth at once | Needs a correction roughly every 9 days (tiny ΔV) |

**Critical design consequence:** an Orion-class service module (~1.05–1.3 km/s total) **cannot** do an LLO round trip (~1.8 km/s), but it **can** do NRHO (~0.85 km/s ⚠). Players who pick LLO with an Orion-like ship will strand the crew unless they enlarge the service module. That makes the rocket bigger and the costs higher.

### 2.6 Lunar insertion math (example, 100 km LLO)

```
Arrival v∞ ≈ 0.9 km/s
v_p = √(0.9² + 2·4902.8/1837.4) = 2.479 km/s
LLO circular speed               = 1.633 km/s
LOI ΔV ≈ 0.85 km/s
```

**→ Game use:** the simulator integrates the real trajectory, so the actual ΔV depends on the player's arrival geometry. These numbers are only sanity checks.

---

## 3. Rocket propulsion

### 3.1 Core equations

```
Rocket equation:  Δv = Isp · g₀ · ln(m₀ / m_f)
Propellant need:  m_p = m₀ · (1 − e^(−Δv / (Isp·g₀)))
Mass flow:        ṁ = F / (Isp · g₀)
Burn time:        t_b = m_p / ṁ
Thrust vs alt:    F(h) = F_vac − p_atm(h) · A_exit
```

- **Finite-burn (gravity) losses:** low thrust-to-weight means long burns away from the ideal point, which wastes ΔV. Orion's single AJ10 (26.6 kN) pushing ~26 t gives about 0.1 g, so the TLI-scale burns are done by the upper stage instead.

### 3.2 Propellant options

| Propellant | Isp (s) SL / vac | Storability | Density (kg/m³) | Notes |
|---|---|---|---|---|
| Solid (APCP) | ~240 / ~265–270 | Excellent | ~1,800 | No shutdown or restart (SLS boosters) |
| RP-1/LOX | ~282 / ~311–348 | LOX boils off | RP-1 ~810, LOX 1,141 | Falcon 9 Merlin |
| LH2/LOX | 366 / 452 (RS-25); 465 vac (RL10B-2) | **Hard: LH2 boil-off in days** | LH2 70.8, LOX 1,141 | Highest chemical Isp; huge, light tanks |
| CH4/LOX | ~327 / ~380 | Moderate | CH4 ~422 | Starship, New Glenn |
| MMH/NTO (hypergolic) | — / ~310–320 (AJ10 ≈ 316) | **Excellent (months to years)** | MMH 880, NTO 1,440 | Ignites on contact, simple restart. Orion ESM, Apollo SPS. Toxic. |
| Hydrazine monoprop | — / ~220–235 | Excellent; freezes at ~2 °C | 1,004 | RCS and small satellites; needs heaters |
| Cold gas (N₂) | — / ~50–70 | Excellent | — | Tiny ΔV |
| Hall / ion (electric) | — / 1,500–3,000+ | Excellent (xenon) | — | Thrust in mN to N; far too slow for crew transfers |

**→ Game use:** the engine choice drives ΔV per kilogram, burn duration, boil-off over the mission, restart reliability, tank volume (and therefore structure mass) and toxicity/handling cost.

### 3.3 Tanks

- Tank volume = propellant mass / density × (1 + ullage ~3–5%).
- Tank and inert mass is roughly 5–15% of propellant mass. LH2 needs much larger, insulated tanks.
- Cryogenic boil-off is roughly 0.1–2% per day depending on insulation ⚠ (passive). Active cooling costs power and mass.

---

## 4. Launch and ascent physics

### 4.1 Equations of motion (point mass, rotating Earth)

```
m · dv/dt = F_thrust − D + m·g(r)     (inertial frame vectors)
D = ½ · ρ(h) · v_rel² · C_d(Mach) · A_ref
q = ½ · ρ · v_rel²                    dynamic pressure; "max-Q" ≈ 30–40 kPa typical ⚠
v_rel = v − ω⊕ × r                    velocity relative to the rotating atmosphere
```

- **Atmosphere:** US Standard Atmosphere 1976 (table-driven to 86 km, exponential above). ρ₀ = 1.225 kg/m³ at sea level, scale height ≈ 7–8.5 km.
- **Drag coefficient** rises steeply in the transonic region (Mach 0.8–1.2), then falls at supersonic speeds.
- **Typical ascent losses:** gravity 1.0–1.5 km/s, drag 0.05–0.15 km/s, steering 0.05–0.2 km/s. The total "ΔV to LEO" is ≈ 9.3–9.5 km/s even though the orbital speed is only 7.8 km/s.
- **Gravity turn:** a short vertical rise, a small pitch-over kick, then thrust follows the velocity vector. Upper stages use closed-loop guidance (Shuttle's PEG, Saturn's IGM).
- A **throttle bucket** around max-Q limits aerodynamic loads.

### 4.2 Crew constraints during ascent

- **Sustained acceleration limits:** human-rating requirements cap sustained ascent acceleration around **3–4 g** (eyeballs-in) ⚠. Shuttle throttled to 3 g, Saturn V peaked around 4 g.
- **Launch Abort System (LAS):** a tower that pulls the capsule away from a failing rocket. Orion's LAS is roughly 7 t ⚠ and is jettisoned a few minutes into flight.
- **Commercial Crew reliability targets** are on the order of ≤ 1/500 loss-of-crew on ascent and ≤ 1/270 for the whole mission ⚠.

### 4.3 Payload capability and launch vehicle data

| Vehicle | LEO (t) | Lunar TLI (t) | Crew-rated | Price | Notes |
|---|---|---|---|---|---|
| **SLS Block 1** | ~95 ⚠ | **≥ 26–27** | Yes (with Orion) | ~$2B+ ⚠ | 2× 5-segment SRBs (~16 MN each, ~126 s burn), 4× RS-25 (1,860 kN SL / 2,279 kN vac, Isp 366/452 s), ICPS (1× RL10B-2: 110 kN, 465 s) |
| SLS Block 1B | — | ≥ 34–37 | Yes | — | Exploration Upper Stage |
| **Falcon 9** | 22.8 (expended) | — | Yes (with Dragon) | ~$74M (2026 list) | 8.3 t to GTO |
| **Falcon Heavy** | 63.8 (expended) | ~15–20 ⚠ | No | ~$97M+ | 26.7 t GTO expended, ~15 t with recovered side cores |
| **Vulcan Centaur** | 10.8–27.2 | ~12 ⚠ (VC6) | No (planned for Starliner on Atlas V) | ~$110M | 3.5–15.3 t GTO by configuration |
| **Ariane 64** | ~21.65 | — | No | ~$77M ⚠ | 11.5 t GTO |
| New Glenn | ~45 | ~7 ⚠ | No | ⚠ | |
| Electron | 0.3 | — | No | ~$7.5M | Small-sat reference |

Stage-by-stage data (masses, thrust curves, burn times) for the full ascent simulation will be compiled per vehicle with citations in the game's data files.

**→ Game use:** the player's stack mass versus the rocket's real performance decides the achieved orbit. A non-crew-rated rocket increases loss-of-crew probability and adds human-rating cost.

---

## 5. Spacecraft subsystems

### 5.1 Structure and mass budget

Typical share of dry mass for a deep-space spacecraft (SMAD-style; varies widely):

| Subsystem | Share of dry mass |
|---|---|
| Structure and mechanisms | 20–25% |
| Power | 20–30% |
| Propulsion (dry) | 5–8% |
| ADCS / GNC | 6–8% |
| Thermal | 3–5% |
| Communications | 3–5% |
| Avionics / C&DH | 3–5% |
| Payload | 15–30% |

- Launch loads: axial ~4–6 g, lateral ~2 g. Structural safety factors are ~1.25 on yield and ~1.4 on ultimate.

### 5.2 Power

- **Solar arrays:** P = S · η · A · cos θ · (packing ≈ 0.85–0.9) · (inherent losses ≈ 0.77) · (1 − degradation)^years
  - Triple-junction GaAs cells reach 28–32%+ beginning-of-life efficiency. NASA's small-spacecraft state-of-the-art report lists > 32%.
  - Rule of thumb: ~280–360 W/m² of array facing the Sun.
  - Array specific power: ~40–100 W/kg (rigid) and up to ~150 W/kg (roll-out) ⚠.
  - Orion's ESM has four wings, ~11 kW total ⚠.
- **Array sizing (SMAD):** P_array = (P_eclipse·T_eclipse/X_e + P_day·T_day/X_d) / T_day, with path efficiencies X_e ≈ 0.6 and X_d ≈ 0.8.
- **Batteries (Li-ion):** cells up to ~265 Wh/kg (SOA report); packs ~100–150 Wh/kg. Limit depth of discharge (DoD) for cycle life: LEO ~20–30%, rare deep cycles ~60–80%.
  - Capacity sizing: C = P_eclipse · T_eclipse / (DoD · η_discharge).
- **Fuel cells (Apollo, Shuttle):** H₂ + O₂ → power **plus drinkable water**, roughly ~0.4 kg water per kWh ⚠. This couples power, life support and propellant-tank risk. Apollo 13's oxygen tank fed both the fuel cells and the crew.
- **Eclipse cases:**
  - LEO: ~37 min.
  - LLO: up to ~47 min every 2 h.
  - NRHO: designed to have none.
  - **Lunar eclipses** (the Moon in Earth's shadow) can mean several hours of darkness for a lunar orbiter. This is a mission-killer that LRO-class missions have to plan for.

**→ Game use:** the power model integrates battery state-of-charge every tick using the real Sun angle, shadow geometry (Earth and Moon) and the active load list. Low charge forces load shedding (heaters, comms, payload), which in turn hits thermal and communications.

### 5.3 Thermal control

```
Equilibrium: α·S·A_sun + Q_albedo + Q_IR + Q_internal = ε·σ·A_rad·T⁴
Radiator capacity at 290 K, ε = 0.85: ≈ 340 W/m² (one side, no external heating)
```

| Item | Value |
|---|---|
| White paint | α ≈ 0.2, ε ≈ 0.9 |
| Optical solar reflector | α ≈ 0.08, ε ≈ 0.8 |
| MLI blankets | Cut radiative leak to a few % |
| Earth albedo / IR | ~0.30 / ~237 W/m² |
| Moon albedo | ~0.12 |
| Moon IR | Up to ~1,300 W/m² near the subsolar point at low altitude. **LLO is thermally hot**; NRHO is mostly cold deep space. |
| Crew metabolic heat | ~100–140 W per person |
| Electronics | Dissipate nearly all of the power they draw |

| Operating limits | Range |
|---|---|
| Electronics | ~ −20 to +50 °C |
| Li-ion batteries | ~0 to +30 °C |
| Hydrazine | Freezes at ~+2 °C (heaters required) |
| Crew cabin | ~18–27 °C |

- Apollo used a slow "barbecue roll" (passive thermal control) during coast, which constrains attitude.

**→ Game use:** a lumped-node thermal model per spacecraft (cabin, avionics, propellant, battery, radiator nodes) with heat capacity. Out-of-limit temperatures raise failure rates (Arrhenius-style stress factor) or trigger safe mode.

### 5.4 Communications

```
Link budget:   Eb/N0 = EIRP − L_path − L_other + G/T − k − 10·log10(R)
EIRP           = P_tx(dBW) + G_tx − line losses
Path loss:     L = 20·log10(4π·d / λ)
Antenna gain:  G ≈ η·(π·D/λ)²,  η ≈ 0.55–0.7
Beamwidth:     θ_3dB ≈ 70·λ/D degrees  → large antennas need precise pointing
Achievable rate = min(power-limited rate, bandwidth-limited rate)
```

| Band | Frequency | Path loss at 384,400 km |
|---|---|---|
| S | ~2.2 GHz | ≈ 211 dB |
| X | ~8.4 GHz | ≈ 222.6 dB |
| Ka | ~32 GHz | ≈ 234 dB |
| Optical | — | Very high rates (Artemis II's O2O demo targets up to ~260 Mbps ⚠) with very tight pointing |

- **Ground networks:** the Deep Space Network has 34 m and 70 m dishes at Goldstone (USA), Madrid (Spain) and Canberra (Australia), 120° apart for continuous coverage. Commercial networks use smaller 10–20 m dishes.
- **Bandwidth vs power:** at lunar distance, links to big dishes are usually **bandwidth-limited** (by spectrum allocation and modulation). Links between small antennas (rover/lander ↔ relay, omni antennas) are **power-limited**.
- **Occultation:** the far side never faces Earth, because the Moon is tidally locked. A spacecraft behind the Moon or on the far-side surface has **no direct link**, so it needs a relay.
- **Relay references:**
  - Queqiao-1 (2018, L2 halo): ~425–449 kg ⚠, ~800 W ⚠, 4.2 m deployable dish, 4× 256 kbps X-band links to the lander/rover, 2 Mbps S-band to Earth.
  - Queqiao-2 (2024, elliptical frozen orbit): ~1,200 kg ⚠, about 8 h of far-side/south-pole visibility per 12 h orbit.

**→ Game use:** each tick computes geometric visibility (Moon/Earth occultation, ground-station elevation), link margin and data rate. The relay's antenna size, power and orbit directly decide whether the objective is met.

### 5.5 GNC: guidance, navigation and attitude control

- **Sensors:** star trackers (arcsecond accuracy), IMUs (drift), Sun sensors, optical navigation cameras.
- **Actuators:** reaction wheels (precise, but saturate; momentum must be "dumped" with thrusters), RCS thrusters (propellant), CMGs (large stations).
- **Pointing needs:** HGA ~0.1–0.5°, solar arrays a few degrees, main engine burns along the planned vector. Pointing conflicts (array vs antenna vs radiator vs thermal attitude) are real operational trade-offs.
- **Navigation uncertainty** grows between tracking passes. Larger uncertainty means larger correction burns and bigger insertion dispersions.

### 5.6 Avionics and radiation effects on electronics

- **Radiation-hardened** processors (e.g. RAD750 class) are slow, expensive and very robust. **COTS** parts are fast and cheap but vulnerable to single-event upsets and total dose.
- **Redundancy schemes:** dual, triple, voting computers, cross-strapping. Orion uses redundant flight computers ⚠.
- **Fault protection:** safe mode (Sun-pointing, minimal loads, wait for the ground).

### 5.7 Life support (ECLSS), crewed

Consumables per crew member per day (planning values ⚠; take final numbers from NASA's BVAD):

| Item | Value |
|---|---|
| Oxygen | ~0.84 kg |
| Water | ~2.5 kg (drinking and food prep) up to ~4.35 kg (all uses including hygiene) |
| Food | ~0.6–0.8 kg dry; ~1.8 kg with packaging ⚠ |
| CO₂ produced | ~1.0 kg (must be removed) |
| Metabolic heat | ~100–140 W |

- **Cabin atmosphere:** ~101 kPa, ppO₂ ~21 kPa. Keep ppCO₂ low, roughly below ~0.5 kPa (~4 mmHg) ⚠. High CO₂ causes headaches and impaired performance; Apollo 13 is the classic example.
- **CO₂ removal options:**
  - LiOH canisters (open loop): simple and reliable, but heavy, at ~1 kg of LiOH per ~0.9 kg of CO₂ ⚠.
  - Regenerable amine swing-bed (Orion): lighter for long missions, but needs power and is more complex.
- **Habitable volume:** Orion has ~9 m³ for 4 crew. Comfort and performance requirements grow with mission length.
- Crew time is itself a budget: sleep, exercise, meals, operations.

**→ Game use:** consumables mass = crew × days × rate × (1 + margin). The cabin model integrates O₂, CO₂ and temperature every tick. A scrubber failure becomes a race against rising CO₂.

### 5.8 Radiation (crew and electronics)

- **Van Allen belts:** the inner belt is mainly protons (~1,000–6,000 km altitude), the outer belt mainly electrons (~13,000–60,000 km). Fast transits take hours and are acceptable; slow spirals are not.
- **Galactic cosmic rays (GCR)** in deep space: ~1.3–1.8 mSv/day. Curiosity's RAD instrument measured ~1.8 mSv/day in cruise. Shielding helps only modestly.
- **Solar particle events (SPE):** rare, but can deliver hundreds of mSv behind light shielding within hours. Countermeasure: a **storm shelter**. Orion's crew build one from stowage bags around a protected area.
- **Solar cycle 25** peaked around 2024–2025, so SPE likelihood is still elevated in 2026 ⚠.
- **Crew limit:** NASA's career effective dose limit is 600 mSv (NASA-STD-3001, 2022 revision) ⚠. There are also short-term limits.
- **Electronics:** total ionizing dose (krad) and single-event effects. COTS parts degrade faster.

**→ Game use:** dose integration per crew member depends on location (belt model, GCR, SPE events) and shielding choice. SPEs are random events, seeded, with probability set by the solar-cycle phase.

### 5.9 Earth return and entry (step 2 of the build; budgeted from the design phase)

- Lunar-return entry speed is **~11 km/s** at entry interface (~122 km). Orion uses a skip-entry option.
- **Ablative heat shields:** Avcoat (Apollo, Orion) and PICA (Stardust, Dragon's PICA-X). Shield mass scales with heat load. Artemis I's heat shield showed unexpected char loss, which became a design lesson.
- **Entry corridor:** too steep means excessive g and heating; too shallow means skipping out. The corridor is about ±0.5–1° of flight-path angle ⚠.
- Nominal entry deceleration is ~4–5 g ⚠, followed by parachutes and splashdown.

### 5.10 Reliability and risk

```
Single item:               R(t) = e^(−λ·t)      (λ = failure rate, 1/MTBF)
Parallel redundancy (1 of n): R = 1 − (1 − R_single)^n
Event-based:               engine ignition success p per start; total = p^(number of starts)
```

- **Testing:** full qualification plus acceptance testing reduces infant-mortality failures at higher cost and schedule. Protoflight is cheaper and riskier.
- **Flight heritage:** flight-proven parts have lower failure rates and smaller mass-growth allowance.
- **Historical failure seeds** for scenarios:
  - Apollo 13: O₂ tank explosion.
  - Apollo 12: lightning strike during ascent.
  - Beresheet: IMU reset leading to engine shutdown.
  - Chandrayaan-2 lander: guidance anomaly.
  - Hakuto-R M1: altitude-estimate error.
  - CAPSTONE: thruster valve issue, recovered.
  - Artemis I: heat-shield char loss.

**→ Game use:** each component carries a failure rate λ and per-event probabilities, adjusted by testing level, heritage, redundancy, radiation dose and thermal stress. Failures are drawn with a **seeded RNG**, so the same seed and design give the same flight (replayable training scenarios).

---

## 6. Cost and schedule

- **Methods:** parametric cost estimating relationships (CERs, usually cost ∝ mass^b per subsystem), analogy to past missions, bottom-up. See the NASA Cost Estimating Handbook, and NICM for instruments.
- **Anchors:** Falcon 9 ~$74M (2026 list), Falcon Heavy ~$97M+, Vulcan ~$110M, Electron ~$7.5M, rideshare ~$7,000/kg. SLS ~$2B+ per launch ⚠.
- **Other cost drivers:**
  - Robotic spacecraft development: very roughly $0.1–1M per kg of dry mass ⚠. Crewed spacecraft cost far more.
  - Operations: cost per day of mission control plus DSN time.
  - Schedule slips raise cost (standing army).
  - Reserves are usually 25–50%.

**→ Game use:** the cost model uses simplified, clearly labelled gameplay CERs calibrated so that real-world anchors come out roughly right. The budget cap comes from the mission brief.

---

## 7. Mission operations

- **Flight controller roles** (NASA tradition). The game's flight UI is organized as these consoles:

| Console | Responsibility |
|---|---|
| FLIGHT | Flight director; overall Go/No-Go |
| FDO | Trajectory, maneuver planning |
| GNC | Guidance, navigation and attitude |
| EECOM / POWER | Electrical, thermal |
| ECLSS | Cabin atmosphere |
| INCO / COMMS | Communications |
| SURGEON | Crew health, radiation dose |
| BOOSTER | Launch vehicle during ascent |
| CAPCOM | The single voice to the crew |

- **Go/No-Go polls** happen before critical events (launch, TLI, lunar insertion, relay release).
- **Flight rules** are pre-agreed responses, for example "if battery state of charge < 30%, shed non-critical loads".
- **Safe mode** and **abort modes:** launch abort (LAS), abort to orbit, free-return abort, early return.

---

## 8. Reference missions (for presets and validation)

| Mission | Relevance |
|---|---|
| Apollo 8/11 | LOI ≈ 0.89 km/s, TEI ≈ 1.0 km/s; Apollo SPS engine 91 kN, Isp 314 s |
| Apollo 13 | Free-return abort; CO₂ scrubber improvisation; consumable crisis |
| Artemis I (2022) | SLS Block 1 + Orion (uncrewed), outbound powered flyby + DRO, ~25.5 days, heat-shield test at lunar-return speed |
| Artemis II | Crewed lunar flyby on a free-return-type trajectory |
| Gateway / CAPSTONE (2022) | NRHO 9:2 operations; CAPSTONE was a 25 kg pathfinder in NRHO |
| Queqiao-1 / Queqiao-2 | Far-side relay (L2 halo / elliptical frozen orbit). **Our satellite's real-world analog.** |
| LRO | Low lunar orbit mapping and thermal environment; long-duration lunar ops |

**Orion reference preset** (public values, ⚠ sources disagree):

| Item | Value |
|---|---|
| Crew module | ~8.5–9.3 t |
| European Service Module | ~15.5 t loaded, ~8.6 t MMH/MON propellant |
| Main engine | AJ10 (~26.6 kN, Isp ~316 s) |
| Auxiliary thrusters | 8 × ~490 N ⚠ |
| RCS thrusters | 24 × ~220 N ⚠ |
| Solar power | ~11 kW from 4 wings |
| Mass after TLI separation | ~26.4 t |
| Usable ΔV | ~1.05–1.3 km/s |

---

## 9. NASA tools, data and assets for this project

| Resource | Use in the game |
|---|---|
| **NASA SVS CGI Moon Kit**: LROC color map (up to 27k × 13k) + LOLA displacement (4/16/64 px/degree) | Photoreal Moon with real terrain relief |
| **NASA Visible Earth**: Blue Marble (day), Black Marble (night lights), clouds | Photoreal Earth |
| **NASA SVS Deep Star Maps** (or a Hipparcos/HYG star catalog) | Real night sky |
| **NASA 3D Resources** (science.nasa.gov/3d-resources, GitHub mirror) | Spacecraft and rocket models (check formats: GLB/OBJ/STL) |
| **JPL Horizons / NAIF SPICE** | Real Moon/Sun positions for the later high-fidelity mode and for validation |
| **NASA GMAT** (General Mission Analysis Tool, open source) | Validate our trajectories against NASA's own tool |
| **DSN Telecommunications Link Design Handbook (810-005)** | Real DSN antenna parameters for link budgets |
| **NASA State-of-the-Art Small Spacecraft Technology report** | Component performance tables (power, propulsion, comms) |
| **NASA BVAD** (life support baseline values) | Crew consumable rates |
| **NASA-STD-3001** | Crew health limits (radiation, acceleration, CO₂) |
| **US Standard Atmosphere 1976** | Ascent atmosphere model |

**Branding rule:** NASA imagery and data are generally free to use with credit, but **do not use NASA insignia or logos** (the "meatball" or the "worm") in the game; that implies endorsement. Follow the Space Apps brand guidelines.

---

## Sources

Checked during this research session:

- Challenge page: https://www.spaceappschallenge.org/2026/challenges/space-mission-design-game/
- Participant FAQs (rules and dates): https://www.spaceappschallenge.org/resources/participant-faqs/
- Falcon 9 price (2026): https://spacenexus.us/guide/cost-to-launch/falcon-9
- Launch cost comparison: https://spaceodysseyhub.com/articles/launch-cost-comparison-2025
- Vulcan vs competition: https://everydayastronaut.com/how-does-ulas-vulcan-compare-to-the-competition/
- NASA 3D Resources: https://science.nasa.gov/3d-resources/ and https://github.com/nasa/NASA-3D-Resources
- CGI Moon Kit: https://svs.gsfc.nasa.gov/4720
- NASA Small Spacecraft State of the Art: https://www.nasa.gov/smallsat-institute/sst-soa (2024 PDF: https://www.nasa.gov/wp-content/uploads/2025/02/soa-2024.pdf)
- European Service Module: https://en.wikipedia.org/wiki/European_Service_Module
- ESA ESM propulsion: https://www.esa.int/ESA_Multimedia/Images/2023/01/Orion_s_European_Service_Module_for_Artemis_propulsion_overview
- Orion spacecraft: https://en.wikipedia.org/wiki/Orion_(spacecraft)
- Life support rates: https://ntrs.nasa.gov/api/citations/20100036823/downloads/20100036823.pdf (O₂/CO₂) and https://www.frontiersin.org/journals/space-technologies/articles/10.3389/frspt.2024.1461389/full (water)
- SLS payload capability: https://ntrs.nasa.gov/api/citations/20180007861/downloads/20180007861.pdf
- NRHO for Artemis: https://www.nasa.gov/wp-content/uploads/2023/10/nrho-artemis-orbit.pdf and https://ntrs.nasa.gov/api/citations/20200011550/downloads/20200011550.pdf
- NRHO station-keeping (Purdue/AAS): https://engineering.purdue.edu/people/kathleen.howell.1/Publications/Conferences/2022_AAS_DavZimSchHow.pdf
- Queqiao-1: https://en.wikipedia.org/wiki/Queqiao-1 · Queqiao-2: https://en.wikipedia.org/wiki/Queqiao-2 and https://space.skyrocket.de/doc_sdat/queqiao-2.htm
- Human rating overview: https://blogs.nasa.gov/Constellation/2009/02/04/post_1232036291606

Standard references used from background knowledge (not re-checked this session):

- Wertz & Larson, *Space Mission Analysis and Design* (SMAD)
- Curtis, *Orbital Mechanics for Engineering Students*
- NASA GMAT; JPL Horizons; NAIF SPICE; DSN 810-005; US Standard Atmosphere 1976; NASA-STD-3001; NASA Cost Estimating Handbook

# RIWA Space Game

A browser game for the NASA Space Apps 2026 challenge [Space Mission Design Game](https://www.spaceappschallenge.org/2026/challenges/space-mission-design-game/). Players **design, manage and simulate a complete space mission**:

1. Choose what the mission is for.
2. Design the spacecraft and pick its instruments.
3. Choose the orbit and the rocket.
4. Keep six resources in balance: mass, power, money, data, communications and time.
5. Fly the mission through years of operations and surprises.
6. Read why it worked or failed.
7. Change the design and fly again.

You can play alone or as a team of up to four, on one screen or across a local network.

## Where this sits

This folder is the whole project, end to end: the Mission Design Studio and the crewed 3D lunar campaign it grew out of. The version we entered in NASA Space Apps 2026 is at the top of this repository: **RIWA Space Journey** by team Space Underdogs, the studio on its own, with its own server, tests, licence and sources. It's live at [riwaspace.earth](https://www.riwaspace.earth/), and the commit we submitted is tagged `space-apps-2026`.

[deploy.md](deploy.md) is our guide from the hackathon weekend (publishing, presenting, the team plan), kept as a record.

## Play

```bash
npm install
npm run dev        # then open http://localhost:5173 and choose "Mission Design Studio"
```

`http://localhost:5173/#studio` opens the studio directly.

- **Solo:** you hold all five roles and switch between the desks with the tabs.
- **Team on one screen:** enter 2–4 names. Each desk belongs to a player; hand over the keyboard with the player chips at the top.
- **Team on a network:**
  1. The host runs `npm run lan`, chooses a mission and "Host a network room".
  2. Teammates on the same Wi-Fi open the link the lobby shows (`http://<host-ip>:5173/#room=CODE`) and take their roles.
  3. Every screen replays the same ordered log of decisions, so everyone sees the same mission.

Requires Node.js 20+ and a desktop browser with WebGL2.

## The Mission Design Studio

| Mission | Customer and goal | What it teaches |
|---|---|---|
| **First Light** (tutorial) | A 12U CubeSat that photographs Angola | Payload, pointing, power, batteries, data rate: one idea per step |
| **Angola from Above** | Earth observation for Angola: crops, floods, coast and oil spills, forests, cities | Resolution against swath against revisit; clouds and radar; where to put ground stations |
| **Connecting Angola** | An ANGOSAT-style geostationary communications satellite | Power-hungry transponders, rain fade by band, propellant for 15 years, electric orbit raising |
| **Far Side Relay** | A relay linking landers on the far side of the Moon to Earth | Halo, elliptical and low lunar orbits; distance against data rate; renting deep-space antennas |
| **Red Planet Orbiter** | A Mars science orbiter: minerals, climate, buried ice, landing sites | Launch windows every 26 months, aerobraking, 0.5–2.5 AU links, solar power at Mars |

**Difficulty.**
- *Cadet:* more money and time, a coach, no random failures.
- *Engineer:* the real numbers, with surprises in flight.
- *Expert:* a tight budget, advanced options, more surprises.
- *Sandbox:* no limits.

**The loop.**
1. **Brief:** pick the objectives; set each requirement to its threshold or its goal.
2. **Five desks**, one per role:
   - Mission: orbit, launcher, schedule.
   - Spacecraft: structure, arrays, battery, computer, pointing, propulsion.
   - Payload: 23 instruments.
   - Comms: band, antenna, transmitter, storage, stations.
   - Resources: budget, reserve, insurance.
3. **Review board.**
4. **Flight:** development, launch, years of operations; events pause for a decision.
5. **Mission report.**

**Live consequences.** A dashboard shows the six resources with a margin, a status (an icon and a word, not colour alone) and the reason behind it. A feed says what each change did. Behind every number is a real model:
- **Orbits:** Kepler orbits; the sun-synchronous tilt from J2; eclipses from the β angle; drag decay from an exponential atmosphere; radiation dose.
- **Coverage:** revisit, mapping, contacts and latency, from a ground track sampled every 30 s over Angola, its coast and Luanda.
- **Links:** link budgets, with rain fade for the tropics.
- **Propulsion:** the rocket equation over a Δv budget.
- **Launch:** launcher capacity to each destination.
- **Power:** battery depth of discharge and cycle life.
- **Science value:** the value of each objective.

Numbers carry their sources; estimates are marked.

**Team play.**
- Roles split over 1–4 players.
- The Resource Manager splits mass, power and money among the desks; going over takes a change request.
- Each role has a secret goal that pulls against the others.
- Launch needs a unanimous GO/NO-GO poll.
- Flight decisions are voted on.
- The report scores teamwork.

**Score and report.** Out of 1 000:
- mission success, 400;
- value delivered, 300;
- efficient use of resources, 200;
- decisions and teamwork, 100.

The report shows every requirement as predicted and as flown, with the reason, then what worked, what limited the mission and what to try next. "Fly again (same luck)" replays the same random events, the fair way to test a change.

**Saving and comparing.** Designs can be saved, shared as a link (`#design=…`), compared with earlier flights and printed. There is a local leaderboard and, on a network, a leaderboard of every team.

**Help.**
- A coach for the tutorial and Cadet games.
- A searchable glossary.
- An explanation on every control.
- Larger text, keyboard operation and reduced motion.

The design is in [docs/03-mission-design-studio.md](docs/03-mission-design-studio.md).

## The crewed lunar campaign (advanced)

The title screen also opens the original 3D game, a much deeper mission:
- Walk the integration centre and build an Orion-class spacecraft by hand.
- Run its test campaign.
- Stack it on SLS, Falcon Heavy or Vulcan.
- Fly launch day and a 6-DOF ascent.
- Fly on to the Moon in a full Earth–Moon–Sun ephemeris, from a glass cockpit, and deliver a far-side relay.

Its design is in [docs/02-game-design.md](docs/02-game-design.md). The last steps of its mission flow are paused while the studio is the focus.

## How it is built

TypeScript, Vite, React, React Three Fiber (three.js), zustand, Vitest.

```
src/studio/model/   the studio's pure-TypeScript model: catalogs, scenarios, regions, orbit and coverage
                    models, link budgets, the consequence engine (analyze.ts), the mission run
                    (simulate.ts), scoring, team rules, coach and glossary
src/studio/ui/      the studio's screens, desks, dashboard, flight view, report, team and help
src/studio/three/   the 3D spacecraft built from the design
src/studio/net/     the LAN room client; scripts/roomServer.ts is the server (a Vite plugin, no dependencies)
src/sim/            physics core shared with the campaign: constants, integrators, orbits, ephemerides
src/flight/ src/launch/ src/world/ src/game/   the 3D campaign
tests/              Vitest suites (npm test)
docs/               knowledge base, campaign design, studio design
```

```bash
npm test           # model, physics, coverage, simulation, team and server tests
npm run build      # production build in dist/ (npm run preview, or vite preview --host for a LAN game)
```

Where the GGPEN data sets would go in the hackathon version is in the table in [the main README](../README.md).

## Rebuilding the textures

The large NASA source files are not in git. Download them into `assets-incoming/` (see the list in `scripts/build_textures.py`), then run:

```bash
python -m venv .venv
.venv\Scripts\pip install -r scripts\requirements.txt
.venv\Scripts\python scripts\build_textures.py
```

## Credits

Imagery: NASA SVS CGI Moon Kit (LRO LROC WAC colour, LOLA elevation), NASA Blue Marble Next Generation, NASA Black Marble 2016, NASA SVS Deep Star Maps 2020.

Props and PBR textures: [Poly Haven](https://polyhaven.com) (CC0). The full list is in `public/assets/CREDITS.json`; rebuild with `scripts/fetch_cc0_assets.py` and `node scripts/build_models.mjs`.

Characters: Quaternius [Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html) (CC0, standard version from [OpenGameArt](https://opengameart.org/node/174563)); rebuild with `node scripts/build_character.mjs`.

Mission data: instrument, launcher and spacecraft numbers come from public sources noted in the code; estimates are flagged. Angola's outline is simplified by hand from public-domain maps.

Licence: Apache License 2.0, see [LICENSE](LICENSE). The sources of the studio's numbers are in [REFERENCES.md](../REFERENCES.md) at the top of the repository.

AI use: the code, tests and documents were written with Claude Code (Anthropic) while we directed it. The game has no AI-generated images, video or audio.

This project is not endorsed by NASA or GGPEN and does not use their insignia.

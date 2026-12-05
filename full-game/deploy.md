# Deploy, present, and what is left

> Written for the Space Apps weekend (14 and 15 November 2026) and kept as a record. Paths like `hackathon/` mean the game that now sits at the top of this repository.

The `hackathon/` folder is the version of the game to submit: **RIWA Space Journey**, by team **Space Underdogs**. It is the mission design game on its own, with six missions (one of them crewed) but without the older 3D lunar campaign of the main project. **Make game changes there** until you move to the public repository; Part 2 explains the weekend. The rest of the project keeps its own older copy.

This guide stays outside that folder on purpose. Only `hackathon/` goes to the public repository, and these are your own notes, not for judges.

Written on 7 November 2026, updated on 12 November (Vercel and Render instead of GitHub Pages) and on 14 November (the big rework: build from nothing, tests, launch, problems in orbit, the crewed mission, Guided level, team roles, the new name). Rules marked **(2025)** come from last year's guides: check them against the 2026 guides that appeared on 13 November.

## The short version

1. **Now:** commit this version and push it (Part 1, "Updating the game later"). Vercel and Render rebuild by themselves. Optionally give Vercel the Render link so online rooms work there too (Step 5b).
2. **Today and tomorrow (14–15 November):** everyone works in the one repository, and every push updates both sites (Part 2). Put the challenge's data in the game, record the demo, fill in the project page, and submit before 23:59 local time on Sunday (Part 4).
3. **Decide about the name:** "RIWA" is a company name, and the rules ban material that promotes a commercial product (Part 5, "Also"). Ask your Local Lead, or keep RIWA Space Journey as the working name and submit under the team's name.

## What is in `hackathon/`

| | Whole project | `hackathon/` |
|---|---|---|
| Size of the built game | 97 MB | about 3.5 MB |
| The older crewed lunar campaign and title screen | Yes | No |
| Six missions, including **Crew Around the Moon** | Five | Yes |
| Build from an empty stand, test campaign, launch show, problems in orbit with telemetry | No | Yes |
| Guided level with a mission guide that points at the next click | No | Yes |
| Team play with a who-does-what grid, online rooms, one shared screen | Partly | Yes |
| Saved designs and side-by-side comparison | No | Yes |
| Sound effects and music (made in the browser, no files) | No | Yes |
| Real NASA Earth data: Landsat cloud cover over Angola, through the Microsoft Planetary Computer | No | Yes |
| Own server, works on a public host | No | Yes |
| Settings for Vercel and Render | No | `vercel.json`, `render.yaml` |

Tested here on 14 November: type check, 118 tests, a production build, full flights of **Crew Around the Moon** and **Angola from Above** in a headless Chromium (3D view, launch show, tests, anomalies, splashdown, report), an online room with two browsers (roles shared out as the second player joined, the host moving a role, a player taking one, edits arriving on the other screen), and one shared screen on Guided (the controls follow the desk that is opened).

**Not tested:** Vercel and Render themselves (they need your accounts), online rooms from the Vercel copy to the Render server (needs both live), real sound and music through speakers (the test browser has none), browsers other than Chromium, and a real phone (the phone layout, the ☰ menu and the brief were only checked at 390 px wide in the test browser). Step 6 covers them.

---

## Part 1. Deploy

| | Public link | Team on one screen | Network rooms | Always awake | Needs |
|---|---|---|---|---|---|
| **Vercel** (your submission link) | Yes | Yes | Only through Render (Step 5b) | Yes | Vercel account |
| **Render** | Yes | Yes | Yes, from anywhere | No, sleeps | Render account |
| **Your laptop** with `npm run lan` | No | Yes | Yes, same Wi-Fi | While it runs | Nothing, works offline |

Vercel serves the game as plain files: fast, always awake, but with no server of its own. Without Step 5b its "Team online" button is off and the game says why; with Step 5b it uses the rooms on your Render server. Render runs the game's own server, so online rooms always work there, but the free plan sleeps when nobody visits.

**Where the code lives.** Vercel and Render both build the game from a Git repository. They watch it and rebuild by themselves whenever it changes, so the code needs a home first. GitHub is the simplest, used only to store the code: nothing is hosted on GitHub. Judges need a public link to the source anyway, because the project must be open source. If you would rather not use GitHub at all, GitLab works the same way with both: replace the GitHub addresses below with GitLab ones.

### Step 1. Save the folder in Git

```bash
cd "E:/Agency/nasa- Hackathon"
```

```bash
git add hackathon deploy.md README.md docs team-video
```

```bash
git commit -m "RIWA Space Journey: build from nothing, tests, launch, crewed mission, Guided level, team roles"
```

### Step 2. Create the public repository

1. Go to https://github.com/new (or https://gitlab.com/projects/new) and sign in.
2. Name it `space-underdogs`.
3. Choose **Public**. Judges must be able to open it without logging in.
4. Do not add a README, a .gitignore or a licence. `hackathon/` already has them.

### Step 3. Send only `hackathon/` to it

Replace `YOUR-NAME` with your user name.

```bash
git subtree split --prefix=hackathon -b submission
```

```bash
git push https://github.com/ehsikder/space-underdogs.git submission:main
```

The first push may open a browser window to sign in.

### Step 4. Vercel

1. Sign up at https://vercel.com with the same GitHub (or GitLab) account. The free Hobby plan is enough.
2. Choose **Add New → Project** and import `space-underdogs`.
3. Vercel reads `vercel.json` (Vite, build `npm run build`, output `dist`). Leave every setting as it is, including **Root Directory**, and press **Deploy**.
4. About a minute later the game is live at an address like `https://space-underdogs.vercel.app`. If that name was taken, choose another under **Settings → Domains**.

### Step 5. Render

1. Sign up at https://render.com with the same account.
2. Choose **New → Blueprint** and connect `space-underdogs`. Render reads `render.yaml`: one free web service called `space-underdogs`. Press **Apply**.
3. The first build takes 3 to 5 minutes. You get a link ending in `.onrender.com`.

If you prefer to fill in the form yourself, choose **New → Web Service** instead:
- **Language:** Node
- **Build Command:** `npm ci --include=dev && npm run build`
- **Start Command:** `npm start`
- **Instance Type:** Free

### Step 5b. Optional: online rooms on the Vercel link too

The Vercel copy can use the rooms on your Render server, so judges can play "Team online" from the Vercel link as well.

1. In Vercel, open the project's **Settings → Environment Variables**.
2. Add `VITE_ROOMS_URL` with your Render link as the value, for example `https://space-underdogs.onrender.com` (no slash at the end), for **Production** and **Preview**.
3. **Deployments → ⋯ → Redeploy.** The address is read when the game is built, so it needs a new build.

The Render server already allows this. When the Render server is asleep, the first player waits up to a minute on the players screen while it wakes.

What to expect from Render's free plan:
- It [sleeps after 15 minutes](https://render.com/docs/free) with no visitors, and the next visitor waits about a minute. Open it a few minutes before you need it.
- A restart or a new deploy empties the rooms. The game tells players when that happens.
- Anyone with a room code can join, and the network leaderboard shows player names. Ask players to use first names or nicknames.

### Step 5c. Optional: your free Space Apps domain

Space Apps gives every participant a free domain for a year (Global Offers, GoDaddy Registry, registered through Porkbun).

1. Claim it at [spaceapps.earth](https://www.spaceapps.earth/). Pick a name without a company in it, for example the team's name, because of the rule against promoting a commercial product (Part 5). Only non-premium names are free.
2. **Vercel:** project **Settings → Domains → Add**, enter the domain, and add `www.` too. Vercel then shows the DNS records it wants, usually an `A` record for the bare domain and a `CNAME` for `www`. Use exactly what Vercel shows.
3. **Porkbun:** your domain → **DNS**. Delete the parking records Porkbun added, then add the records from step 2. Vercel turns green within minutes to an hour and makes the HTTPS certificate itself.
4. Optional, rooms on your domain too: in Render, the service's **Settings → Custom Domains → Add** `rooms.` plus your domain, add the `CNAME` Render shows at Porkbun, then change `VITE_ROOMS_URL` in Vercel (Step 5b) to `https://rooms.` plus your domain and redeploy.
5. Put the domain in the **Play it** line of `hackathon/README.md` and on the project page. Keep the `vercel.app` link there too: the free domain lasts one year, the Vercel link does not expire.

### Step 6. Check both links

Do this in a **private browser window**, so you see what a judge sees.

- [ ] The mission screen says **RIWA Space Journey · by team Space Underdogs**, with drifting stars, and appears with no login.
- [ ] Start **Angola from Above** on **Guided**. A green light sits on the next button to press; follow it for two or three steps. The 3D view shows the empty assembly stand, then the parts as you add them, and the camera flies to each.
- [ ] Open the **Resources** panel on the right: each card has a gauge from "too little" to "more than needed".
- [ ] Press **Example**, **Review**, **Build and fly**. Run the tests, watch the launch show (with sound), and fly to the report.
- [ ] **Designs:** save the design, open the hangar, tick two designs and compare them.
- [ ] **Copy share link**, paste it into a new private window, and the same design opens.
- [ ] Play **Crew Around the Moon** once on Engineer, to splashdown.
- [ ] **Render:** choose **Team online**, then join from a phone with the room code. **Vercel:** the same, if you did Step 5b; otherwise the button is off with a note.
- [ ] Try another browser (Edge, Chrome or Firefox) and a phone.

Then put both links in the **Play it** line of `hackathon/README.md` and send the update (next section).

### Updating the game later

Until the hackathon starts, run these four commands from `E:/Agency/nasa- Hackathon` after every change. Vercel updates about a minute later and Render a few minutes later. Press Ctrl+F5 if you still see the old version.

```bash
git add hackathon
```

```bash
git commit -m "Say what changed"
```

```bash
git subtree split --prefix=hackathon -b submission
```

```bash
git push https://github.com/ehsikder/space-underdogs.git submission:main
```

Change files on this computer only. An edit made on github.com's website (like the `index.html` one on 14 November) makes the next push fail until you bring it in: see "`git push` is rejected" in the troubleshooting table.

During the hackathon you work in the repository itself, which is simpler (Part 2).

### Optional: Vercel straight from this laptop

Vercel can also publish without a repository, using its command-line tool (npm downloads it the first time, and it asks you to log in):

```bash
cd "E:/Agency/nasa- Hackathon/hackathon"
```

```bash
npx vercel --prod
```

Render cannot do this: it always builds from a repository.

### On your laptop at the venue

```bash
cd "E:/Agency/nasa- Hackathon/hackathon"
```

```bash
npm install
```

```bash
npm run lan
```

- Open http://localhost:5173. The terminal shows the Wi-Fi address for teammates, and the room's lobby shows their join link.
- It needs no internet after `npm install`. Press Ctrl+C to stop it.
- It needs Node.js 20.19 or newer. On a teammate's laptop, clone the repository and run the last two commands there.
- **Windows firewall:** the first time, Windows asks whether Node.js may use the network. Allow it, or teammates cannot connect. Venue Wi-Fi often counts as a "public" network, so tick that box too.
- After `npm run build`, restart `npm start`: the server keeps the files it served in memory.

### If something goes wrong

| Problem | What to do |
|---|---|
| The Vercel build fails | Open the deployment's **Build Logs**. Check that **Root Directory** is empty and that `npm run check` passes on your laptop |
| The Render build fails | Open **Events → Deploy logs**. Check the Build and Start commands above |
| The Render link takes a minute | It was asleep. Normal on the free plan |
| "Team online" is off on Vercel | Expected unless you did Step 5b. Use the Render link, `npm run lan`, or do Step 5b |
| "Team online" on Vercel waits a long time | The Render server is waking up (up to a minute). If it never comes, check `VITE_ROOMS_URL` has no slash at the end and redeploy |
| The page is blank or says 404 | Wait for the build to finish, then press Ctrl+F5 |
| Teammates cannot connect to your laptop | Check the firewall (above). Many venues block devices from reaching each other: use a **phone hotspot**, the Render link, or **Team on this screen** |
| `Port 5173 is already in use` | Close the other copy of the game |
| `git push` is rejected ("the remote contains work that you do not have locally") | Something was changed on github.com. Bring it in with `git subtree pull --prefix=hackathon https://github.com/EHSikder/space-underdogs.git main`, then run the split and the push again. (On 14 November this happened after `index.html` was edited on the website; it is fixed.) If you only forgot the split, run `git subtree split --prefix=hackathon -b submission` first |
| The 3D view is missing on the design screen | The window is narrower than 1240 pixels and a desk is open. Close the desk (click its button again), or set browser zoom to 100% and press F11 |
| No sound or music | Click anything first (browsers only allow sound after a click), and check the speaker and music buttons in the top bar (in the ☰ menu on a tablet or phone) |

---

## Part 2. The weekend setup

The same setup carries through the hackathon: one public repository, everyone works in it, and every push to `main` rebuilds the game on Vercel and Render.

### Before Saturday

1. **Give the team access.** On GitHub: the repository's **Settings → Collaborators**. On GitLab: **Manage → Members**, role Developer.
2. **Each teammate installs** Node.js 20.19 or newer and Git, then runs these (with your real address):

   ```bash
   git clone https://github.com/YOUR-NAME/space-underdogs.git
   ```

   ```bash
   cd space-underdogs
   ```

   ```bash
   npm install
   ```

   ```bash
   npm run dev
   ```

3. **You do the same** in a new folder next to this project, for example `E:/Agency/space-underdogs`. From the hackathon's start, make game changes there, not in `hackathon/`. Teammates can then push directly, both sites rebuild on every push, and the repository's history shows exactly what was done during the event, which supports the honest development history in Part 6.
4. **The briefing video is out of date.** `team-video/out/` still holds the version made before the rework (old name, no build from nothing, no launch show, no crewed mission). Its explanation of the tournament still holds; its play-through does not. It can be re-recorded from the new game (`team-video/README.md`).

This file and the team video stay in this project. After the event, `git subtree pull --prefix=hackathon https://github.com/YOUR-NAME/space-underdogs.git main` brings the weekend's work back into `hackathon/` if you want it here too.

### The loop, for every change

```bash
git pull
```

Make one small change, then:

```bash
npm run check
```

```bash
git add -A
```

```bash
git commit -m "Say what changed"
```

```bash
git push
```

- Vercel is updated about a minute later, Render a few minutes later. Open both links to check.
- **Never push when `npm run check` fails:** both sites rebuild from `main`.
- Push small changes often. One person per file avoids clashes: the data person owns `src/studio/model/regions.ts` and `catalog.ts`, another `instruments.ts` and `scenarios.ts`, and so on.
- For a risky change, work on a branch: `git switch -c my-change`, then `git push -u origin my-change`. Vercel builds a preview link for that branch alone. Merge into `main` when it works.
- If you use Claude Code during the event, open it in the repository folder. It also counts as AI use for the project page (Part 6).

---

## Part 3. Present

### What judges score

**(2026, from the [Judging & Awards Guide](https://www.spaceappschallenge.org/resources/judging-awards-guide/) of 13 November)** Judges score five things, each from 1 to 5, at every level: Impact, Creativity, Validity, Relevance (which needs NASA data as a core part, "not a superficial addition") and Presentation. The guide asks teams to give the presentation as much care as the other four. Local judges pick the Global Nominees (announced 3 December), global judges pick the Finalists (17 December), and NASA and partner-agency executives pick the Global Winners (26 January 2027).

| Criterion | What to show | How strong we are |
|---|---|---|
| **Impact** | Students rarely get to try a whole mission. This is free, in any browser, and Guided lets someone with no space knowledge play it | Strong |
| **Creativity** | Build from an empty stand, find flaws in your own test campaign, read telemetry to fix problems in orbit, a crew around the Moon, a launch show, secret role goals | Strong |
| **Validity** | Real formulas, sourced numbers, estimates marked, 118 tests, built the way JPL's Team X and ESA's CDF work, NASA's phases and reviews | Strong |
| **Relevance** | Covers everything in the challenge. It must also use NASA data as a core part | **Better since 14 November:** every resource on the Resources tab that fits is in the game (`hackathon/CHALLENGE-RESOURCES.md`), and real Earth data now drives the Angola missions: Landsat 8 and 9 cloud cover from the Microsoft Planetary Computer (13,482 scenes) |
| **Presentation** | The demo and the page | Not made yet |

The ten Global Awards (2026): Best Use of Science, Best Use of Data, Best Use of Technology, Galactic Impact, Best Mission Concept, Most Inspirational, Best Storytelling, Global Connection, Art & Technology, Local Impact. The ones that fit us best: **Local Impact** (built for Angola), **Best Use of Data** ("makes space data accessible": the Landsat sky), **Art & Technology** and **Best Storytelling**.

### The required demo

**(2026, confirmed)** Every team must link a demo: **a slide presentation of 7 slides at most, title and intro slides included, or a video of 30 seconds at most**. Going over the limit makes a project ineligible. A video needs English subtitles; slides must be in English. Host it somewhere public with no login, such as YouTube (unlisted is fine), and test the link in a private window.

**The video is the better choice**, because the game is what impresses. This script fits 30 seconds, about 75 words.

| Time | Screen | Say and subtitle |
|---|---|---|
| 0:00 | Mission screen, stars drifting | "We're the Space Underdogs." |
| 0:02 | Empty assembly stand; the structure, wings and dish appear as you pick them, the camera flying to each | "Real missions make you balance everything at once. So in our game you build the spacecraft yourself, part by part." |
| 0:09 | The power gauge sliding into "more than needed" | "And more isn't better. Too much power is mass and money you didn't need." |
| 0:13 | Vibration test finds a cracked bracket → **Fix it** | "You test it like real teams do. Skip a test and the flaw flies with you." |
| 0:18 | The launch show (let the sound play) | "Then you launch it." |
| 0:21 | An anomaly card with its telemetry | "When something breaks, you read the telemetry and find the fix." |
| 0:25 | Splashdown of Palanca, then the report's score | "Six missions, up to four players, even a crew around the Moon. RIWA Space Journey." |

- Say "NASA and Angolan data" only if it is true on the day.
- Record the screen with Win+G or OBS at 1920 × 1080. Rehearse first; 30 seconds goes fast.
- Use no copyrighted music. Do not show or use the voice of anyone under 18.
- The team briefing video is for the team, not the demo. Its narration is an AI voice: if you reuse any of it, or use an AI voice or AI images in the demo, Part 5 applies.

### If you choose slides (7 at most)

The same look as the game (navy, stars, white headlines, sky blue), at most about 10 words per slide, equations big with the letters the player chooses in sky blue ("blue = your decision"). The numbers are the game's own (Angola from Above, example design).

1. **Title:** the orbit-mark logo, RIWA Space Journey, "Design it. Build it. Fly it.", team Space Underdogs with the members' names, the challenge's name small.
2. **The game:** "Every space mission is a trade-off." Five small screenshots in a row: Brief → Design → Review → Build & fly → Report.
3. **One choice ripples:** `T = 2π √((R + h)³ / μ)` and pixel size ∝ h. The same satellite at 500 / 600 / 700 km: pixels 8.3 / 10 / 11.7 m, data 46 / 37 / 30 Gbit a day, clear revisit 6.8 / 5.6 / 5.0 days, life 2.5 / 5 / 5 years (and at 700 km it would stay up 57 years, against NASA's 25-year debris rule).
4. **Power and the radio:** `P = η · 1361 · A · (1 − d)^years`, battery `DoD = E / (0.9 C)`, link `C/N₀ = EIRP − 20 log₁₀(4π d f / c) + G/T + 228.6`. Doubling the transmitter adds 3 dB but no extra data, because the camera only makes 37 Gbit a day: more isn't always better.
5. **Real NASA data:** the Landsat chart of Angola's sky (13,482 Landsat 8 and 9 pictures, 2021 to 2025, through the Microsoft Planetary Computer) and `1 − (1 − p_clear)^passes`. The same camera gets a clear look every 4.0 days in June and 9.2 in January; radar sees through.
6. **Built like a real mission:** five desks like JPL's Team X, NASA's phases and reviews, tests that find hidden flaws, telemetry to diagnose, margins like JPL's 35%, and `Δv = I_sp · g₀ · ln(m₀ / m_f)`.
7. **Play it:** free in any browser, Guided for beginners, up to four players, six missions including a crew around the Moon. The link (and a QR code), and the NASA data in one line.

### A 3-minute live demo

Some Local Events have live pitches, so ask your Local Lead.

**Before you start:**
- Open the game full screen (F11) at 100% zoom, with the sound on and the volume up.
- In a second window, get a team game ready: **Team on one screen** with two names, so the who-does-what grid is showing.
- Plug in the charger, and turn off notifications.
- Have the video ready as a backup.

| Time | Do | Say |
|---|---|---|
| 0:00 | Mission screen | "Students learn orbits, rockets and budgets one at a time. Real missions force you to balance them all. Nobody gets to try that, so we built RIWA Space Journey." |
| 0:20 | **Angola from Above** → **Guided** → **Solo** → **Start the mission** → **Start designing** | "GGPEN, Angola's space office, set this challenge. This is the level for people who know nothing about space: the green light shows what to click." |
| 0:35 | Follow the light: **Spacecraft** desk → **Platform** → the suggested card. Then **Solar arrays → Add solar arrays, sized for me** | "You start with an empty stand. Pick the body, add the solar arrays. Watch the gauge: just right." |
| 1:00 | Drag the array area up until the gauge says "more than needed", then press **Size it for me** again | "More power isn't better. It's mass and money you didn't need. Real engineers aim for a margin, not the biggest number." |
| 1:15 | **Example** (top bar), **Review**, **Build and fly** | "To save time, here's a finished design. The review board checks it." |
| 1:25 | Press the test buttons (vibration, thermal, …) | "We run our own tests. Each one can find a flaw. Skip one and the flaw flies." |
| 1:40 | **Launch** (let the show play) | (let it play) |
| 1:55 | **Unfold**, **Send the first command**, **Switch on the payload**; speed **16×** | "Unfold the wings, listen for the first signal, switch on the camera." |
| 2:10 | When a problem appears, read two telemetry lines aloud and pick the matching fix | "Something broke. The telemetry tells us which part. The right fix works today; a wrong guess costs days." |
| 2:30 | **⏭**, then **See the mission report** | "Score out of 1000, every requirement as promised and as flown, and why." |
| 2:45 | Switch to the second window | "Up to four players, each with their own desks and a secret goal. Online too, from anywhere. And there's a crew around the Moon." |
| 2:55 | Show the link | "It runs in any browser, free. Please try it." |

Which problems appear is random (Engineer and above). If the rocket fails, use it: "that's why you buy insurance," then **Fly again**.

### Questions you may get

- **How realistic is it?** The formulas are textbook: Kepler, J2, link budgets, the rocket equation. Numbers come from public sources, and the game marks our estimates with ⚠.
- **What NASA data do you use?** Answer exactly, from `REFERENCES.md` and `CHALLENGE-RESOURCES.md`. Do not overstate it.
- **Did you use AI?** Yes. Say which tool and for what (Part 6).
- **When did you build it?** Tell the truth (Part 5).
- **Can a beginner play?** Yes: the Guided level points at every click and suggests a choice that works, and there is the First Light tutorial, a glossary and an explanation on every control.
- **Is the guide AI?** No. It is the same rule checks the game runs all the time, pointed at the screen.
- **What are its limits?** It is best on a laptop. Rooms live in the server's memory, so a restart empties them. Angola's outline is simplified until GGPEN's data replaces it. The crewed mission's numbers come from Orion and Artemis where they are public and are our estimates elsewhere (marked ⚠).

---

## Part 4. What is left

**Right now**
- [ ] Play the new build yourself once on **Guided**, once on **Engineer** and once on **Crew Around the Moon**. Note anything that feels off and fix it or tell me.
- [ ] Commit and push this version (Part 1, "Updating the game later", or Part 2 if the team already works in the public repository).
- [ ] Optional: Step 5b, so the Vercel link has online rooms too.
- [ ] Optional: Step 5c, the free Space Apps domain.
- [ ] Put both links in the **Play it** line of `hackathon/README.md`.
- [ ] **The name.** The rules ban material that promotes a commercial product or service (Part 5). If RIWA is your company, "RIWA Space Journey" can read as promotion. Ask your Local Lead, or submit the project as "Space Underdogs" with RIWA Space Journey only as the game's working title. Changing the name back is a two-minute job.
- [ ] Have someone who has never seen the game play **Guided**. Watch where they get stuck.

**During the hackathon (14–15 November)**
- [ ] Check every teammate is registered, in the **same Local Event**, team named Space Underdogs, challenge selected.
- [ ] **Put GGPEN's data in the game:** regions, stations, catalogs (the table in `hackathon/README.md` says where). This also replaces the estimated Luanda station and the hand-drawn Angola outline.
- [x] **The challenge's Resources tab.** Done on 14 November: all 9 resources and the links inside them were read, and what fits is in the game (GMAT's constants, JPL's concept maturity checklist and margins, Goddard's Mission Design Lab, NASA's four segments and review names, CubeSat 101's rules, tests and licences, the Mission Viz orbit view, the Webb game's "real missions like yours"). What came from where: `hackathon/CHALLENGE-RESOURCES.md`.
- [x] **Real Earth data.** Done on 14 November: how clear Angola's sky is now comes from Landsat 8 and 9 (13,482 scenes, 2021 to 2025) through the Microsoft Planetary Computer, month by month (`npm run sky` fetches it again). Optional next: rain from [GPM](https://gpm.nasa.gov/data) could feed the rain-fade table in `src/studio/model/link.ts`.
- [ ] Update `REFERENCES.md` with everything you add.
- [ ] Run `npm run check`, push, and repeat Step 6 on both links.
- [ ] Record the demo, upload it, and test its link in a private window.
- [ ] Fill in the project page (Part 6).
- [ ] Press **Submit for Judging** before **Sunday 15 November, 11:59 pm local time** of your Local Event, with a few hours to spare. **(2025)** Submission is final.
- [ ] Download your participant certificate from your profile.

**Optional**
- [ ] Re-record the team briefing video from the new game (Part 2, item 4).
- [ ] The typefaces load from Google Fonts. Without internet at the venue the game falls back to Helvetica or Arial. Bundling the font files would fix that.

**Done since the last version:** the challenge's resources (see above), build from an empty stand, the test campaign, launch day, commissioning, problems in orbit with telemetry, the crewed mission, Guided, the who-does-what grid and "how playing together works", sweet-spot gauges, folding panels, the space backdrop, sound, saved designs with comparison (this answers the old "Save design" question), bigger text everywhere, the new name, background music, the Landsat sky data, a shorter brief, and a ☰ menu on tablets and phones.

---

## Part 5. What you need to know

**Dates** ([FAQ](https://www.spaceappschallenge.org/resources/participant-faqs/), [team guide](https://www.spaceappschallenge.org/resources/team-formation-guide/))
- The hackathon is 14–15 November 2026.
- Projects are due on 15 November at 23:59, in your Local Event's time zone. On the Universal Event, it is the Team Owner's local time.
- Nominees and finalists are announced in December 2026, and winners in January 2027.

**Starting before the event**
- The FAQ says: "Teams are not allowed to begin working on the challenges prior to the hackathon." You know this and made your choice. What changes now is that this version is what you would **submit**.
- This project's Git history starts on 12 October 2026. The public repository's history starts the day you push it, so it does not show that.
- **(2026, confirmed)** The submit form has a box confirming the project is your team's original work and that **every external resource (code, text and images, even open source or free) is listed in the References field**, with no copyrighted music, images or text used without permission. Our music is generated by our own code, the NASA images and Landsat data are public domain, and `hackathon/REFERENCES.md` holds the list to paste. The [terms](https://www.spaceappschallenge.org/legal/) let NASA remove a participant for breaking the rules.
- So: ask your Local Lead now (Part 4), do real work during the weekend, and never say or imply it was all built that weekend. Part 6 has honest wording.

**Team** ([team guide](https://www.spaceappschallenge.org/resources/team-formation-guide/))
- A Local Event team has 1 to 6 people. A Universal Event team needs at least 2 for global judging.
- Everyone must be registered for the same event. The Team Owner's event sets your deadline and your first judges.
- You can add members until the end of 15 November.
- Under-18s must be registered by a parent or guardian, who stays with them throughout.

**Who can take part** ([terms](https://www.spaceappschallenge.org/legal/))
- US federal civil servants cannot register. US government contractors have extra rules.
- Nobody may take part in connection with China or a Chinese-owned entity, such as a university. It is about affiliation, not nationality.
- That is why the Long March 3B launcher (a Chinese state-owned provider) is not in `hackathon/`. It was only a catalog option, not a collaboration, but there was no reason to invite the question. The game still mentions the Queqiao relay as a real-world example.

**The project page (2025)**
- Everything must be in English.
- Every link must open with no login, password or permission.
- You can upload images up to 10 MB, but not videos or documents.
- All required fields must be filled in.
- Answer one official challenge. "Create Your Own Challenge" projects are not eligible for global judging.

**NASA data (2025)**
- To win a Global Award, a project had to use NASA data or resources.
- The Relevance score rewards NASA data as a core part of the project, not an add-on.
- This version uses the Blue Marble map, the star map, NASA mission and technology figures, and now the challenge's own resources: GMAT, JPL's concept maturity levels, Goddard's Mission Design Lab, NASA's mission-design webinar and Systems Engineering Handbook, CubeSat 101 and NASA's launch rules for CubeSats, Mission Viz and the Webb telescope game (`hackathon/CHALLENGE-RESOURCES.md`), and real Earth data: Landsat 8 and 9 cloud cover over Angola, read through the Microsoft Planetary Computer, sets how often a camera sees the ground in each month.

**Licence and sources** ([terms](https://www.spaceappschallenge.org/legal/))
- Your original work must be open source. Without a stated licence, NASA would use Apache 2.0, so `hackathon/` uses Apache 2.0 (`LICENSE`).
- Cite **every** source, even free ones. NASA can take away an award for missing citations. `REFERENCES.md` is ready for this.
- List the licences of what you use, and use nothing you lack the rights to. The built game contains 13 software packages, all MIT, and NASA imagery only.
- Do not include export-controlled information.

**AI, called "SI" in 2026**
- The [FAQ](https://www.spaceappschallenge.org/resources/participant-faqs/) now uses the term Super Intelligence. AI tools are allowed, and your submission **must** say how you used them.
- **(2025)** AI images and video need a visible watermark. AI audio, code and data must be acknowledged in the description and in metadata. AI content may not use NASA logos or branding.
- `hackathon/` acknowledges AI code in its `README.md`. The line on the mission screen and the `ai-assistance` tag in `index.html` came off on 14 November (your own documents cover it); since the 2025 rule asks for metadata too, say it in the project page's fields. The sound effects and the music are generated by that code in the browser (tones and filtered noise), not AI audio files; the README says so.

**Also**
- No material that promotes a commercial product or service. Since 14 November the game is called **RIWA Space Journey** (your choice), and RIWA is a company name. The game shows no RIWA logo, tagline, links or services, only the name and the RIWA design system's look. Whether a company name in the title counts as promotion is the judges' call, so ask your Local Lead (Part 4). If in doubt, submit as "Space Underdogs".
- No personal details such as home addresses or birthdays. No names, voices or faces of anyone under 18. Anyone over 18 shown must agree to NASA using their likeness.
- No NASA logos. The game uses none, and says it is not endorsed by NASA or GGPEN.
- Taking part is free. If anyone asks you to pay, report it to info@spaceappschallenge.org.
- [Space Apps Connect](https://github.com/nasa/spaceapps) is the event's free forum, open until the hackathon ends. You can ask other teams and subject experts there.

**(2025)** guides, archived: [Project Submission](https://web.archive.org/web/20251229205712/https://www.spaceappschallenge.org/resources/project-submission-guide/) and [Judging & Awards](https://web.archive.org/web/20251128144656/https://www.spaceappschallenge.org/resources/judging-awards-guide/). Current versions will be on the [Resources page](https://www.spaceappschallenge.org/resources/) on 13 November.

---

## Part 6. Text for the project page

Drafts in the order of last year's form, written the way you write. Replace anything in [brackets], and change what is not true for your team.

**Project name**

RIWA Space Journey (or Space Underdogs, see Part 4)

**High-level summary**

RIWA Space Journey is a browser game where you build and fly a whole space mission, alone or with up to three friends. You start with an empty assembly stand and build the spacecraft part by part, pick the orbit and the rocket, and keep six things in balance: mass, power, money, data, communications and time. Then you test it, launch it and fly it, and when things break in orbit you read the telemetry and pick the fix. At the end the game tells you why it went the way it did, so you can change the design and fly again. Students rarely get to try a whole mission from start to finish. Now they can, in any browser.

**Link to project demo**

[Your video or slides link]

**Link to final project**

[Your Vercel link. Add the Render link and the repository link in the description below.]

**Detailed description**

*What it does.* Six missions: a CubeSat tutorial, an Earth observation satellite for Angola, an ANGOSAT style communications satellite, a relay for the far side of the Moon, a Mars orbiter, and a crewed capsule that flies around the Moon like Artemis II did. There are five levels, from Guided (a mission guide lights up every click for people who know nothing about space) to Expert and Sandbox. You work five desks like a real concurrent design team: Mission, Spacecraft, Payload, Comms and Resources. Every change shows up straight away, on the 3D spacecraft and on gauges that go from "too little" to "just right" to "more than needed", because in real engineering more isn't always better. Before launch you plan and run your own tests, and each one can find a hidden flaw. After launch you unfold the spacecraft, find the first signal and switch on the instruments. Problems in orbit come as telemetry, like flight controllers see them. The report scores the mission out of 1000 and explains every requirement as predicted and as flown.

*Team play.* Up to four players share five roles. The game shares them out and you can move any role with one click. Play on one screen (the controls go to whoever owns the desk you open), online from anywhere with a room code, or on the same Wi-Fi without internet. The Resource Manager splits mass, power and money, going over takes a change request, every role has a secret goal that pulls against the others, launch needs a GO from everyone, and decisions in flight are voted on.

*How it works.* The formulas are real ones: Kepler orbits, the sun-synchronous tilt from J2, eclipses, drag decay, coverage from a ground track, link budgets with tropical rain fade, the rocket equation, launcher capacity, battery wear, life support per crew-day and radiation dose, with the physical constants NASA's GMAT uses. Numbers carry their sources and our estimates are marked. We based the flow on the challenge's resources and on how real teams work: JPL's Team X, Goddard's Mission Design Lab and ESA's Concurrent Design Facility for the desks, NASA's four mission segments, project phases and reviews for the steps, JPL's concept maturity levels and point-design margins for the review board, and NASA's CubeSat 101 for the tests, the licences and what happens after launch. The report ends with real missions like yours, the way NASA's Webb telescope game does.

*Benefits.* It's free, runs in any browser with nothing to install, and explains why instead of just right or wrong. Beginners get the Guided level, the tutorial and a glossary; people who know more get the real numbers on Expert.

*What we hope to achieve.* [Your goal, for example: students in Angola and the SADC region using it in class, and more countries adding their own missions.]

*Tools.* TypeScript, React, three.js, React Three Fiber, zustand, Vite, Vitest, Node.js, Web Audio for the sound and music, Landsat data through the Microsoft Planetary Computer's STAC API. Hosted on Vercel, with online rooms on Render: [your Render link]. Source code: [your repository link].

*Development history.* [Use wording that matches what your Local Lead tells you. An honest form: "We started from a prototype built before the event. During the hackathon we added the challenge's data sets, including ___, and ___." The repository's history shows the weekend's work.]

**NASA data**

- Landsat 8 and 9 (NASA and USGS), Collection 2 Level-2, through the Microsoft Planetary Computer: the cloud cover of 13,482 scenes over Angola from 2021 to 2025. It sets how often a camera sees the ground in each month (38% clear in January, 86% in June); radar isn't affected.
- Blue Marble Next Generation: the Earth map under every ground track.
- Deep Star Maps 2020 (Scientific Visualization Studio): the star background.
- Mars Reconnaissance Orbiter, Lunar Reconnaissance Orbiter and MAVEN: figures for the instruments in the Mars and lunar missions.
- DSN Telecommunications Link Design Handbook (810-005): the Deep Space Network antennas in the link budgets.
- Small Spacecraft Technology State of the Art: solar cells, batteries, thrusters, computers and attitude control.
- Orion, SLS and the Artemis I and II missions: the crewed capsule, the free-return trajectory, the radiation measured on Artemis I, the life-support planning values (BVAD) and the NASA project life cycle the game's steps follow.
- From the challenge's Resources tab: GMAT (the physical constants of the Earth, Moon and Mars), JPL's Concept Maturity Levels paper (the maturity checklist and point-design margins on the review board), Goddard's Mission Design Lab (the 16 disciplines our 5 desks share), Design and Develop Science Missions with the NASA Systems Engineering Handbook and NPR 8705.4B (the four segments, the review names, the risk class), CubeSat 101 with the CubeSat Design Specification and NASA's launch rules for CubeSats (masses, tests, licences, deployment timers), NASA Mission Viz (the equations of the orbit view) and the Webb "Build It Yourself" game (real missions like yours). Details: `CHALLENGE-RESOURCES.md`.
- [Anything else you add, such as GGPEN's data, and how it changes the game.]

**Space agency partner and other data**

- GGPEN (Angola): [the data sets you used, and how].
- ESA and INTA (Maspalomas, Sentinel-2 class bands), SANSA (Hartebeesthoek) and ISRO (PSLV).
- CSA's Digital Games and Activities (the challenge's partner resource): reviewed; nothing from it is used.
- All other sources and software, with licences: [link to REFERENCES.md in your repository].

**Use of AI (SI)**

We used Claude Code (Anthropic), a code generation tool, all through the project. It wrote the game's code, tests and documents while we directed it. We [chose the game design, the missions and the rules, tested it by playing, and made the final calls; change this to what your team really did]. The sound effects and the music are made by that code in the browser (tones and noise), they aren't recordings or AI audio. The game has no AI-generated images or video. [If your demo uses an AI voice or AI images, say so here and watermark them.] The AI use is also written in the repository's README.

# How to present Namma Space in the final

The final is two days. Day 1: you capture an assigned venue, process it and deploy. Day 2: a 10 minute live pitch and demo, then 5 minutes of questions. This guide is the plan for both.

> **The one line to remember:** "We scanned this building this morning. Now you can walk it, ask it where things are, and be guided there." Everything you say supports that sentence.

## 1. How you are scored, and what wins each part

| Criterion | Weight | What wins it |
| --- | --- | --- |
| SOP execution and field capture | 20% | Calm, fast, visibly systematic capture on Day 1. Judges watch you scan. Follow the SOP out loud: perimeter, sweep, furniture, doorway overlap. |
| Reconstruction and visual quality | 20% | A clean, complete venue. Rescan holes on walking routes before you leave a room. The pipeline removes floating junk; it cannot invent missing walls. |
| Web viewer and UX | 20% | The guided tour starting by itself, smooth walking, room names on click, a clear overview. Nothing should need explaining. |
| Spatial search and path calculation | 20% | A typo search that still works, routes through doorways, a deliberate wrong turn that reroutes, distances that look right. |
| Pitch and technical Q&A | 20% | A tight 10 minutes with the demo at the centre, and crisp, honest answers. |
| AR navigation on site | +10% | Arrows on the real floor on the Android phone. Compass mode on iPhone as a fallback. |

## 2. Roles

| Person | Day 1 | Day 2 |
| --- | --- | --- |
| **Gagan** | Captures with the iPhone (LiDAR). Follows the SOP. | Narrates the demo and does the AR part on the Android phone. Presents "Today, on site" and "AR". |
| **Shaunak** | Runs the pipeline, reviews the result, fixes names, deploys. | Drives the laptop in the demo. Presents "How it understands a building", "Routes" and "Engineering". Takes technical questions. |
| **Rakesh** | Plans the capture route with Gagan, keeps time, notes room names and numbers from real signs. | Opens and closes. Presents "Problem", "Our answer" and "Next". Chairs the Q&A: hears each question, then hands it to the right person. |

## 3. Day 1 run sheet

1. **Walk the venue first (10 min).** Before scanning anything, walk it once together. Rakesh sketches the rooms and the order to scan them, and writes down every room name and number on the signs.
2. **Capture (2 to 4 min per room).** Gagan scans room by room with Polycam Space mode. Each scan includes the doorway and about a metre beyond it, so neighbouring scans overlap. Check each scan on the phone before moving on; rescan holes on walking routes.
3. **Export.** In Polycam: Export, glTF. AirDrop or Drive the zips into one folder on the laptop, for example `captures/lhc`.
4. **Process, build and deploy (about a minute per room):**

   ```bash
   npm run venue -- captures/lhc --name "Lecture Hall Complex" --deploy
   ```

   It unzips, joins the scans automatically, cleans them, finds rooms, doors and stairs, reads signs with Claude (needs `ANTHROPIC_API_KEY` set and internet), builds and deploys. Read its output: every scan should say "walls agree"; a warning means that scan did not overlap and needs a rescan or a manual position.
5. **Review (10 min).** Open the space. Walk every room. Check: rooms split where the doors are; names look right; the tour makes sense; routes go through doorways; the AR page loads on the Android phone.
6. **Fix names if needed (5 min).** Signs usually name rooms automatically. Where they did not, add names in `captures/lhc/space.json`, then run the same command again:

   ```json
   "zones": [{ "name": "LH 101", "at": [3.5, -2] }],
   "pois": [{ "name": "Fire exit", "category": "Exit", "position": [9, 4] }]
   ```

   The info panel in the viewer shows "Your position" live; stand where you want a name and copy the numbers.
7. **Point the pitch at the venue.** In `apps/web/src/app/pitch/venue.ts` set `VENUE_SPACE_ID` to the venue's id and `VENUE_CAPTURE` to the number of scans and minutes taken. Rebuild and deploy.
8. **Rehearse twice** with a timer, using presenter view (open `/pitch`, press P).

## 4. Day 2: the 10 minutes

Open `/pitch` on the laptop, press F for fullscreen, and keep the venue open, fully loaded, in a second tab. Presenter notes (P) on a second screen if there is one.

| Time | Slide | Who | What to get across |
| --- | --- | --- | --- |
| 0:00 | Title | Rakesh | The promise, in one sentence. |
| 0:30 | Problem | Rakesh | Indoor navigation stops at the door; floor plans are dead PDFs; 3D twins need specialists. |
| 1:15 | Our answer | Rakesh | Capture, reconstruct, explore, navigate. Hand over to the demo. |
| 1:45 | **Live demo** | Shaunak drives, Gagan narrates | The heart of it: almost four minutes. Script below. |
| 5:30 | Today, on site | Gagan | Real numbers from this morning, and the one command. |
| 6:15 | How it understands a building | Shaunak | Height map, rooms at doorways, doors and stairs, junk removed. |
| 6:50 | Claude looks around | Shaunak | Reads signs, describes rooms, spots exits and extinguishers, answers questions. Never invents. |
| 7:40 | Routes | Shaunak | Obstacle aware, step limited, replanned live. |
| 8:15 | AR | Gagan | Two taps align the phone; arrows on the floor. |
| 8:50 | Engineering | Shaunak | Nothing to crash, tested, repeatable. |
| 9:15 | Next | Rakesh | Multi floor, step free routes, AR without taps. |
| 9:45 | Close | Rakesh | Repeat the promise. Thank you. Stop. |

### Demo script (from 1:45 to 5:30)

1. **Tour (20 s).** Switch to the venue tab. The guided tour is already walking. Gagan: "Nobody set this up by hand. The rooms, doors and the tour came from the scan."
2. **Take over (20 s).** Press W. Walk into a wall. "Real collision." Climb a step if the venue has one.
3. **Rooms (30 s).** Press Tab. Click a room. The side panel shows a photo rendered from the scan, Claude's one line description and what is inside. "Rooms split themselves at doorways; Claude described each one from the scan."
4. **Ask (40 s).** Click the bar at the top and type "is there a fire extinguisher near me?" (or pick a suggestion). Read Claude's answer out loud, then press Route. "Claude spotted that extinguisher in the scan and placed it in 3D."
5. **Reroute (30 s).** Follow the route through a doorway, take a wrong turn on purpose, watch it correct. Point at a green label on a wall: a thing Claude spotted.
6. **Search (15 s).** Type a room name with a typo. "Plain search works without any AI or network."
7. **AR (50 s).** Gagan holds up the Android phone: open the AR page, pick a room, tap where you stand and what you face, start. Walk a few steps so the judges see arrows on the floor.

## 5. Backup plans

| If this happens | Do this |
| --- | --- |
| Venue wifi is down | Use a phone hotspot. If there is no internet at all, run the site from the laptop: `npm run build && npm start`, then open `localhost:3000`. Sign reading is skipped offline; names come from geometry and `space.json`. |
| A scan will not join the others | The pipeline says which one. Rescan with the shared doorway, or give that part a `position` and `rotationY` in `space.json`. |
| AR will not start on the Android phone | Check the site is opened over https (the deployed link, not a local address) and that Chrome has camera permission. Otherwise use compass mode and keep talking. |
| The venue scan looks poor | Demo the venue for search and routes, and show the Showcase House for visual polish. Say it honestly: "this corridor had glass; here is a clean space." |
| Anything crashes mid demo | Do not debug in front of the judges. Switch to the recorded demo video and narrate over it. |

## 6. Questions you will be asked

**How long does processing take?** Seconds per room on a laptop CPU, no GPU. The slow part is the phone's own export. The whole venue command took the time on the "Today" slide.

**How accurate are the routes?** Routes are planned on a 10 cm map of the floor built from the scan. They never pass through geometry and never climb more than one step (25 cm). Every route between places in our test spaces is found, each in milliseconds.

**How do you find rooms without anyone labelling them?** We measure how far each point of floor is from the nearest wall. Floor more than 55 cm from any wall is room interior; a doorway is about 90 cm wide, so its centre is closer than that and rooms do not join through it. Each room interior is then grown back over the rest of the floor.

**What exactly does Claude do?** Two things. At processing time, the pipeline renders photos inside the scan (at every doorway and around every room) and sends them to Claude in one request. It returns room names read from signs, a one line description per room, and a pixel position for each useful thing it sees. We turn each pixel into a 3D point with the photo's depth buffer, snap it to the floor, check a route exists, and publish it as a place. At visit time, a question typed in the bar goes to Claude with that space's rooms, places and the visitor's walking distances; it answers in a sentence and picks one place, and our A* draws the route.

**What if the network or the API is down during the demo?** Processing falls back to names from the geometry. In the viewer, everything except Ask is static files; Ask shows a message and search keeps working.

**How do you stop the AI from making up room names?** It only sees photos rendered from the scan, must quote the exact text it read, and gives a confidence. Only medium or high confidence renames a room, and names we set by hand always win. When a plate is half hidden, it says so instead of guessing.

**How do several scans fit together?** Each scan is levelled and squared, then reduced to a map of walls and open floor. Wall points vote for the shift that lines two scans up, and a placement is rejected if a wall would end up inside the other scan's open floor, or if the scans share no floor. The best one is refined with iterative closest point.

**How does AR know where you are?** Two taps on the plan (where you stand, what you face) line the phone up with the map. After that, the phone's own tracking moves you. Drift is fixed with Recenter. Next step: recognising the position from the camera image.

**Why LiDAR? What about phones without it?** LiDAR gives true scale and clean walls even on plain surfaces. The pipeline takes any glTF, so photo based reconstruction can feed it too; we have not relied on that path.

**Why not Gaussian splatting or NeRF for better visuals?** They look great but are heavy for phones, slow to train and give no clean geometry to walk on or route over. We need collision and a floor map, so meshes are the right base.

**How does it scale to a whole campus?** Rooms are captured independently and stitched, processing is per room in seconds, and the site is static files on a CDN, so serving a thousand visitors costs the same as serving one. Multiple floors are next: stairs and lifts as links between floor maps.

**Is there a database?** Not yet, by design: everything visitors need is static and cacheable, so nothing can go down. The only server code is the Ask endpoint, which holds the API key and limits requests per visitor. Tags visitors add are saved in their browser and exported into the config. Sharing tags with everyone is where a small database comes in.

**What did you build versus use?** We built the pipeline (stitching, floor and room analysis, height map, landmarks, cleanup, plan rendering, sign reading orchestration), the viewer, routing and AR. We use Polycam for capture, three.js for rendering, glTF Transform and meshoptimizer for compression, and Claude (claude-opus-5-5) for looking around the scan and answering questions.

**What about privacy?** The SOP says to capture only with permission and without people or private screens in view. Everything stays on our own deployment.

## 7. Delivery

- Slow down. Nerves make everyone talk fast; ten minutes is longer than it feels.
- Look at the judges, not the screen. Rehearse until you do not need the notes.
- Never apologise for the scan or the code. If something is imperfect, say what it does and move on.
- In Q&A, answer in one or two sentences, then stop. If a question is unclear, ask what they mean. If you do not know, say so and say how you would find out.
- Hand questions to the person who owns that part. Rakesh decides who answers.

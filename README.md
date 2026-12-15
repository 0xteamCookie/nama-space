# Namma Space

Turn a phone scan of a real indoor space into a 3D twin you can walk through in any browser.

Capture a room with a LiDAR phone, run one command, and get a web page where anyone can walk through it in first person with WASD and the mouse. Walls stop you, there is a cut away overview, a photographic minimap, and links that open at a specific spot. Rooms and corridors are detected automatically: click any room to reveal its name, and the viewer always shows which room you are in. Search rooms and places (typos are fine, results show walking distance) and the viewer draws a live, obstacle aware route on the floor with turn by turn directions, walks you there, or flies you there. Visitors can tag their own places in the browser.

| | |
| --- | --- |
| **Live viewer** | https://nama-space.vercel.app |
| **Capture SOP** | [docs/SOP.md](docs/SOP.md) (also at `/sop` in the app) |
| **Architecture** | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| **Sample data** | [test/sample-data](test/sample-data): five raw captures (a hostel room, an open hall, a classroom with its corridor, a long hall, and a corridor with no named places that gets waypoints automatically) |

## Quick start

Requires Node.js 20.9 or newer.

```bash
npm install

# Rebuild the sample space from the raw scan in test/sample-data (takes a few seconds)
npm run sample

# Start the app, then open http://localhost:3000
npm run dev
```

## Team

teamCookie() for Techfest 2026-27, IIT Bombay: Rakesh Kumar Rabha (leader), Gagan Deep, Shaunak Choudhury.

## Add your own space

1. Capture the space following the [SOP](docs/SOP.md) and export it from Polycam as **glTF (.glb)**.
2. Put the export in a folder of its own, for example `captures/library/scan.glb`.
3. Process it:

   ```bash
   npm run pipeline -- process captures/library
   ```

4. Open `http://localhost:3000/spaces/library`.

For several rooms, run `npm run pipeline -- init captures/library --name "Library"`, then set each part's `position` (metres) and `rotationY` (degrees) in the generated `space.json` to stitch them together.

### `space.json`

```jsonc
{
  "id": "room-01",                     // URL slug
  "name": "Room 01",
  "description": "",
  "location": "College campus",
  "capture": { "device": "iPhone 17 Pro (LiDAR)", "app": "Polycam", "mode": "Space", "capturedAt": "2026-10-30" },
  "parts": [{ "file": "scan.glb", "position": [0, 0, 0], "rotationY": 0 }],
  "zones": [                           // optional names for automatically detected rooms
    { "name": "Classroom", "category": "Room", "at": [0, 3] }
  ],
  "pois": [                            // places people can search for and be guided to
    { "name": "Classroom entrance", "category": "Doorway", "position": [1, -2] }
  ],
  "options": {
    "maxTextureSize": 4096,            // longest texture edge in the output
    "textureQuality": 85,              // WebP quality
    "simplifyRatio": 1,                // keep this fraction of triangles
    "autoAlign": true,                 // square the walls to the axes
    "cellSize": 0.1,                   // walkability grid resolution, metres
    "eyeHeight": 1.6,
    "agentRadius": 0.2,
    "stepHeight": 0.25,
    "headroom": 1.9
  }
}
```

Every field except `id`, `name` and `parts` is optional. POI positions are floor coordinates (x, z in metres) of the processed space; open the viewer, stand where the place is, and read **Your position** in the info panel. The pipeline snaps each POI onto reachable floor and warns if one cannot be reached from the start point. A folder with a single scan and no `space.json` also works.

## Round 2: rooms, search and navigation

| Feature | How it works |
| --- | --- |
| Rooms and corridors | The pipeline splits the walkable floor at doorways (distance transform, room cores, grow back by walking distance, merge slivers and archways) and ships a per cell room label inside the nav grid. Name rooms with `zones` in `space.json`, otherwise they are called Room or Corridor by shape. |
| Click to reveal | Click any room in the 3D view (or point the crosshair at it) to see its name, size and the places inside. Hover in the overview highlights the room. |
| Spatial index | The room layer answers "which room is this point in" in constant time; the title always shows the room you are in, and every place knows its room. |
| Search | One box for rooms and places. Matches prefixes, words inside names and one typo; ranked by name match, then shown with real walking distance. Arrow keys and Enter work. |
| Routes | A* on the 10 cm grid, smoothed, replanned three times a second; drawn on the floor and minimap with turn by turn directions. Walk me there, or Fly there with a smooth camera flight. |
| Tag a place | Add your own place where you stand or where you clicked. It is saved in the browser, searchable and routable at once, and Export gives the JSON for `space.json` to publish it for everyone. |

## Final round: automatic venue processing and AR

| Feature | How it works |
| --- | --- |
| Automatic stitching | Scans of separate rooms are joined from where their walls overlap: wall points vote for the shift, impossible overlaps are rejected, ICP refines it. No offsets to measure. |
| Height map | Every 10 cm cell knows the height you stand at, so tiered lecture halls, stairs and ramps are walkable while table tops are not. |
| Landmarks | Doors, open ends and stairs are found automatically and become searchable places. |
| Claude looks around | The pipeline renders photos inside the scan (doorways and every room) and sends them to Claude in one request. It reads door plates to name rooms, writes a one line description of each room, and points at useful things (exits, extinguishers, boards, water, sockets). Each pixel becomes a 3D point through the photo's depth buffer, then a searchable, routable place labelled on the object. Needs `ANTHROPIC_API_KEY`; without it rooms are named from their shape. |
| Ask | The bar at the top of the viewer takes names or questions. A question ("is there a fire extinguisher near me?") goes to `/api/ask`, which gives Claude this space's rooms, places and the visitor's walking distances; it answers in a sentence and picks one place, and the viewer offers the route. If Ask is unavailable, search still works. |
| Place panel | Clicking a room or place opens a side panel: a photo rendered from the scan, Claude's description, walking distance, what is inside, and route actions. |
| Cleanup | Floating fragments are removed before publishing. |
| One command venue | `npm run venue -- captures/<venue> --name "..." --deploy` unzips Polycam exports, processes, builds and deploys. |
| AR navigation | `/spaces/<id>/ar`: two taps align the phone with the map, then arrows on the real floor (WebXR on Android), or compass mode on iPhone. |
| Pitch | `/pitch` is the slide deck with presenter notes (press P); `/pitch/guide` is how to present it. |

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the web app in development mode |
| `npm run build` then `npm start` | Production build and server |
| `npm run pipeline -- process <folder...>` | Reconstruct one or more capture folders |
| `npm run pipeline -- init <folder>` | Write a `space.json` template |
| `npm run pipeline -- list` | List processed spaces |
| `npm run sample` | Reprocess the bundled sample capture |
| `npm run samples` | Reprocess all sample captures |
| `npm run venue -- <folder> --deploy` | Day of the event: unzip, stitch, process, build and deploy |
| `npm test` | Unit tests (synthetic rooms) and an end to end pipeline run |
| `npm run check` | Type check, lint and test |

## Viewer controls

| Input | Action |
| --- | --- |
| W A S D or arrow keys | Move |
| Mouse | Look (click once to capture the mouse, Esc to release) |
| Shift | Run |
| Space | Jump, or rise while flying |
| F | Fly mode (C to descend) |
| Tab or O | Switch between walk and overview |
| M, P, H | Minimap, performance stats, help |
| R | Back to the start point |
| / | Ask a question or search rooms and places |
| Click a room or label | Open its panel: photo, description, distance, what is inside, route |
| Click a floating label | Directions to that place |
| Phone | Drag the left side to walk, the right side to look |

## Deploy

Everything is static after the build except one route, `/api/ask`, which calls Claude.

- **Vercel:** import the repository and set the root directory to `apps/web`. Add `ANTHROPIC_API_KEY` under Project Settings, Environment Variables, to turn on Ask; without it the bar falls back to search.
- **Docker:** `docker build -t namma-space . && docker run -p 3000:3000 namma-space`

Processed spaces in `apps/web/public/spaces` are committed so a deployment never needs to run the pipeline.

## Project structure

```
apps/web/              Next.js app (landing, viewer, SOP, JSON API)
  src/viewer/          Framework agnostic 3D engine: collision, controls, minimap
  public/spaces/       Processed spaces, one folder each, plus index.json
packages/core/         Shared schemas: manifest, capture config, nav grid
packages/pipeline/     Reconstruction pipeline (CLI and library) with tests
test/sample-data/      Raw sample capture used to reproduce the demo space
docs/                  Capture SOP and architecture
```

## Credits

Every space is our own phone capture except **Showcase House**, an open source model included to show room detection and navigation in a clean multi room interior: ["House interior"](https://poly.pizza/m/AQQ2g0YE2D) by Gabriele Romagnoli, licensed [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), via Poly Pizza. It was scaled to metres (`scale` in its `space.json`) and is rendered with lights (`lighting: "lit"`), since unlike a scan it has no lighting baked into its textures. It is credited in the app wherever it appears.

## Tech

TypeScript throughout. Pipeline: glTF Transform, meshoptimizer, sharp. Viewer: three.js, three-mesh-bvh. App: Next.js 16, React 19. Tests: Vitest. CI on GitHub Actions rebuilds the sample space from the raw scan on every push.

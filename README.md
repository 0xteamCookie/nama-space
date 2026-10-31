# Namma Space

Turn a phone scan of a real indoor space into a 3D twin you can walk through in any browser.

Capture a room with a LiDAR phone, run one command, and get a web page where anyone can walk through it in first person with WASD and the mouse. Walls stop you, there is a cut away overview, a photographic minimap, and links that open at a specific spot. Search for a place ("Corridor, west end") and the viewer draws a live, obstacle aware route on the floor with turn by turn directions, or walks you there.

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

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the web app in development mode |
| `npm run build` then `npm start` | Production build and server |
| `npm run pipeline -- process <folder...>` | Reconstruct one or more capture folders |
| `npm run pipeline -- init <folder>` | Write a `space.json` template |
| `npm run pipeline -- list` | List processed spaces |
| `npm run sample` | Reprocess the bundled sample capture |
| `npm run samples` | Reprocess all five sample captures |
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
| / | Search places, then Show route, Walk me there, or Jump there |
| Click a floating label | Directions to that place |
| Phone | Drag the left side to walk, the right side to look |

## Deploy

The app is fully static after the build, so any static capable host works.

- **Vercel:** import the repository and set the root directory to `apps/web`. No environment variables are required.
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

## Tech

TypeScript throughout. Pipeline: glTF Transform, meshoptimizer, sharp. Viewer: three.js, three-mesh-bvh. App: Next.js 16, React 19. Tests: Vitest. CI on GitHub Actions rebuilds the sample space from the raw scan on every push.

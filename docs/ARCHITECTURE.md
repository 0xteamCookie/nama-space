# Architecture

Namma Space has two halves joined by one data contract.

```mermaid
flowchart LR
  subgraph Capture
    A[Phone with LiDAR<br/>Polycam Space mode] -->|glTF export| B[Capture folder<br/>scans + space.json]
  end
  subgraph Pipeline [Pipeline: packages/pipeline]
    B --> C[Load and stitch parts]
    C --> D[Extract world triangles]
    D --> E[Floor and ceiling<br/>height histograms]
    D --> F[Wall alignment<br/>normal heading mode]
    E & F --> G[Normalise<br/>floor y=0, centred, squared]
    G --> H[Walkability grid<br/>10 cm cells]
    G --> I[Top down plan<br/>CPU rasteriser]
    G --> J[Optimise<br/>weld, WebP, meshopt]
  end
  subgraph Space [Space folder: the contract]
    H --> K[nav.hash.json]
    I --> L[plan.hash.webp]
    H --> M[floorplan.hash.png]
    J --> N[scene.hash.glb]
    K & L & M & N --> O[manifest.json]
  end
  subgraph Web [Web app: apps/web]
    O --> P[Next.js pages<br/>static, CDN cached]
    P --> Q[Viewer engine<br/>three.js]
    Q --> R[Walk: capsule vs BVH]
    Q --> S[Overview: cut away orbit]
    Q --> T[Minimap and deep links]
  end
```

## Repository layout

| Path | What lives there |
| --- | --- |
| `packages/core` | Zod schemas for the space manifest, the capture config and the navigation grid. Shared by both halves, so a breaking change fails type checking everywhere. |
| `packages/pipeline` | Node CLI and library. Turns capture folders into space folders. |
| `apps/web` | Next.js app: landing page, viewer, SOP page and a read only JSON API. |
| `test/sample-data` | Raw sample capture used by CI to reproduce the published space from scratch. |
| `docs` | This document and the capture SOP (also rendered at `/sop`). |

## Pipeline stages

Every stage is a pure function over either a glTF document or a flat triangle array (9 floats per triangle, world space), which keeps the geometry analysis independent of file formats and easy to test with synthetic rooms.

| Stage | Method | Why it matters |
| --- | --- | --- |
| Load and stitch | Each part is read with glTF Transform, wrapped in a node carrying its `position` and `rotationY` from `space.json`, then merged into one document. | Large or multi room spaces are captured in short scans (less drift) and combined here. |
| Floor and ceiling | Area weighted histograms (2 cm bins) of the heights of upward and downward facing triangles. Floor is the **lowest** peak holding at least 30% of the strongest peak; ceiling is the highest such downward peak more than 2 m above the floor. | Desk tops also face up; choosing the lowest strong peak rather than the largest is what makes this robust in furnished rooms. |
| Wall alignment | Headings of near vertical triangle normals folded into a 90 degree period; the area weighted mode (0.5 degree bins, circular smoothing) is the room's orientation. Skipped when fewer than 15% of wall area agrees. | A squared room gives a clean minimap, a grid aligned with walls, and predictable axes for later routing. |
| Normalise | One root node rotates about Y then translates so the floor is at `y = 0` and the footprint is centred. Robust (0.2 to 99.8 percentile) bounds ignore stray fragments seen through windows. | Every space shares the same frame, so viewer logic needs no per scan tuning. |
| Walkability grid | Every triangle is sampled at half the cell size. Floor samples (upward faces within 12 cm of the floor) and obstacle samples (anything between step height 0.25 m and head height 1.9 m) are rasterised. Floor holes are closed morphologically, a chamfer distance transform removes cells closer than the body radius to an obstacle, and walkable specks under 0.25 m² are dropped. | Drives spawn selection (most open cell, facing the longest clear view), the walkability map, and the path planner in round 2. |
| Top down plan | A CPU triangle rasteriser with a height buffer renders the textured scan from above, cut below ceiling fans (at most 2.4 m). | A photographic floor plan with no GPU in the pipeline, used as thumbnail and plan image. |
| Optimise | `dedup`, `weld`, optional `simplify`, `prune`, WebP textures capped at 4096 px, then meshopt compression with quantisation. Materials are marked `KHR_materials_unlit` because the scan already contains real lighting. | On the sample room: 5.96 MB to 2.19 MB with no visible loss. |
| Automatic stitching | Each scan is levelled and squared alone, then reduced to a top down map of wall samples and open floor. For each quarter turn, wall point pairs vote for the shift that would join two scans; the strongest candidates are scored by walls landing on walls minus walls landing inside the other scan's open floor (checked in both directions), refined with 2D iterative closest point, and accepted only if the scans share open floor. | Rooms captured separately join without anyone measuring offsets. |
| Height map | The walkability grid stores a standing height per 10 cm cell: the lowest upward surface with head room above it. Neighbours connect only within one step (25 cm); surfaces not reachable from the main floor (table tops, sills) become furniture; cliffs keep the body radius away like walls. | Tiered lecture halls, stairs and ramps are walkable; routes never climb more than a step. |
| Rooms | Floor more than 55 cm from any wall is room interior; a doorway's centre is closer than that, so interiors stay separate. Interiors are grown back over the floor by walking distance; slivers merge, wide archways join. Rooms are typed by geometry (a quarter of the floor raised: lecture hall; long and narrow: corridor; large: hall) and the room label per cell is shipped as a spatial index. | Click to reveal names, "you are in", search by room, tours over rooms. |
| Landmarks | Doors where two rooms meet; open ends where connected floor runs past the scan (the two longest, at least 2 m); stairs where step edges climb 45 cm or more through three levels. Only reachable ones are kept. | Searchable places with no tagging. |
| Cleanup | Each mesh is split into connected pieces (vertices welded at 1 mm); specks under 0.01 m2 and small pieces more than a metre outside the floor are removed. | Cleaner visuals and plans. |
| Cover view | Eight low resolution probes from the start point; the heading with the deepest average view is rendered at 1280 by 800. | A card and preview image that shows the room, not a wall. |
| Claude looks around | A CPU perspective renderer with a depth buffer photographs the scan from inside: four looks around each room, and close, upward and angled shots at each doorway from both sides. Up to 36 photos go to Claude (claude-opus-5-5, structured output, server side fallback) in one request. It returns per room a name read from signs, a type, quoted evidence, a confidence, a one line description and the best photo; and a list of features, each with a category and a pixel in one photo. The depth buffer turns each pixel into a 3D point; the point is snapped to reachable floor in its room and published as a place with `source: claude` and an `anchor` for its label. | Real room names, descriptions and tagged objects with no manual work. Falls back to geometry names offline. |
| Write | Asset names carry a SHA-256 content hash; `index.json` is updated. | Assets are served with `immutable` caching; re-processing never serves stale files. |

## Viewer engine

The engine in `apps/web/src/viewer` is framework agnostic TypeScript. React only mounts it, listens to its events and calls its methods.

- **Collision.** All scan triangles are merged into one BVH (`three-mesh-bvh`). The walker is a capsule (radius 0.2 m, ankle to just above the eyes) resolved against the BVH in five sub steps per frame. It slides along walls, settles onto uneven LiDAR floors and steps over small lips. If a hole in the scan drops it out of the world it returns to the last place it stood.
- **Movement.** Velocity eases toward the input direction (no sudden starts or stops), with walk, run, jump and a fly mode for exploring past clutter. Head bob is subtle and can be turned off.
- **Overview.** An orbit camera with a global clipping plane below the ceiling gives a dollhouse view. Clicking the floor drops the walker at that spot; transitions are animated.
- **Minimap.** Rendered once at load with an orthographic camera from above with the same cut, read back to a 2D canvas; only the position marker redraws each frame. Click to move.
- **Performance.** Frame rate is sampled twice a second and render resolution adapts between 0.6x and the device pixel ratio. three.js is code split so it never loads on the landing page.
- **Rooms and the spatial index.** The pipeline splits the walkable floor into rooms and corridors: a distance transform finds floor more than 0.55 m from any wall (a doorway's centre is closer than that, so doorways separate rooms), these room cores are grown back over the rest of the floor by walking distance, slivers under 4 m² are merged into their neighbour, and zones joined by an opening wider than 2.4 m are merged as one room with an archway. Each 10 cm cell then carries a room label inside the nav grid file, which turns "which room is this point in" into a constant time lookup. The viewer uses it to show the current room, reveal a room's name on click, tint the hovered room in the overview, and tell every place which room it is in.
- **Search.** Rooms, named places and visitor tagged places share one index. Every query word must match a name, type or room, as a prefix, a word inside a name, or with one typo (two for long words); exact and leading name matches rank first. Results show the real walking distance from the visitor, computed with the same A* used for routes.
- **Places and routes.** POIs from the manifest float as labels (hidden when a wall is in the way, checked against the BVH). Picking one runs A* over the walkability grid: 8 way moves, no corner cutting, a cost penalty near obstacles so routes keep to the middle of aisles and doorways, then string pulling with line of sight checks. The route is replanned from the live position about three times a second, so wrong turns are corrected automatically. It is drawn as an animated chevron ribbon that follows the real floor height (with a faint copy visible through furniture), on the minimap, and as turn by turn text ("In 7 m, turn left"). Autopilot steers the walker along a look ahead point on the same route, with collision still on; any key or mouse movement hands control back.
- **Sharing.** `#at=x,z,yawDegrees` in the URL opens the viewer at a specific spot; `?view=overview` opens in overview.
- **Input.** Keyboard, pointer lock mouse, drag to look when pointer lock is unavailable, and a two thumb touch scheme on phones.

## On site AR

`/spaces/<id>/ar` downloads only the manifest and the walkability grid. The visitor picks a destination, taps where they stand on the plan and then something they face; at the first tracked WebXR frame that pose is taken as the tapped spot and heading (`apps/web/src/ar/align.ts`), so the phone's own six degree tracking moves them across the map. The same Navigator replans from the live position, the same ribbon draws the route on the real floor (heights relative to the start), and arrival is detected. Browsers without `immersive-ar` (iPhone Safari) get compass mode: the rear camera with an arrow toward the next turn, tied to the map by the compass reading at the start.

## Data contract

`manifest.json` (schema in `packages/core/src/manifest.ts`) is the only thing the web app knows about a space. It records capture metadata, asset names, bounds, floor and ceiling, spawn pose, the alignment applied, agent dimensions, size statistics and per stage timings. The nav grid file stores one byte per cell (empty, walkable, clearance, obstacle) as base64.

## Why there is no database yet

Spaces and their POIs are produced by the pipeline and are read only, so spaces are static files on a CDN: no cold starts, no running costs, nothing to break during judging. The one server route is `/api/ask`: it reads the space's manifest from the CDN, builds a compact list of rooms and places with the visitor's walking distances, asks Claude for an answer and one destination id, validates the id and returns it. It keeps the API key server side and limits each visitor to 12 questions a minute. Round 2 adds POIs authored in the browser; at that point POIs and labels move to a small database behind the same manifest contract, while heavy assets stay on the CDN.

## Roadmap

| Round | Addition | Built on |
| --- | --- | --- |
| 2 | Automatic rooms, click to reveal, typo tolerant search, fly to transitions, visitor tagged places, obstacle aware routing, turn by turn guidance, autopilot | Room layer and A* over the shipped walkability grid |
| Next | Sharing visitor tags with everyone | A small database for tags; assets stay on the CDN (today tags are saved in the browser and exported to `space.json`) |
| 3 | AR navigation | Same grid, POIs and routes, localised on site with the phone's AR session |

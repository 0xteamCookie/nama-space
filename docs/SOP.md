# Capture SOP

This is the standard operating procedure for capturing a real indoor space so the Namma Space pipeline can turn it into a walkable 3D twin. It is written so that someone with no 3D experience can follow it with a phone and get a usable result on the first attempt.

> **Goal of a capture:** every surface a visitor could see while walking through the space is seen by the phone at least twice, from less than 3 metres away, while moving slowly.

## 1. Equipment

| Item | Requirement | Why |
| --- | --- | --- |
| Phone | iPhone 12 Pro or newer, or iPad Pro (any model with LiDAR) | LiDAR gives metric scale and clean geometry in seconds, even on blank walls |
| App | Polycam (free plan), **Space** mode | Fuses LiDAR depth and camera images into a textured mesh, exports glTF for free |
| Fallback without LiDAR | Any phone, Polycam **Photo** mode, 80 to 200 photos | Photogrammetry works on textured rooms but struggles on plain walls |
| Storage and battery | At least 2 GB free, battery above 50% | One large room is roughly 150 to 400 MB of raw capture |
| Optional | Tape measure | Spot check scale: measure one door width and compare in the viewer |

## 2. Before you scan

- [ ] Get permission to capture the space. Remove or turn away anything private: screens, documents, name boards.
- [ ] Switch on **all** lights. Even, bright light gives the best textures. Close blinds if direct sunlight makes hard bright patches.
- [ ] Open the doors you want to walk through, and keep them in the same position for the whole capture.
- [ ] Ask people to step out, or wait until the space is empty. Moving people leave ghost geometry.
- [ ] Clear loose items off the floor along the main walking routes.
- [ ] Wipe the camera and LiDAR lenses.

## 3. Capture path

### 3.1 One room

1. **Start in the doorway.** Hold the phone upright at chest height (about 1.2 m), screen facing you.
2. **Perimeter loop.** Walk the room's edge clockwise, about 1 m from the walls, pointing the phone at the walls. Move at one slow step per second.
3. **Up and down sweep.** Do a second loop. At each wall, tilt the phone up to capture where the wall meets the ceiling, then down to capture the floor and the bottom edges of furniture.
4. **Furniture.** Walk an arc around every large object (desks, benches, shelves, counters) so its sides and top are seen. Low objects need a downward look from above.
5. **Close the loop.** Finish back at the doorway, pointing the same way you started. This lets the app correct accumulated drift.
6. **Review before leaving.** Open the processed scan. If there are holes on the floor along walking routes or missing wall sections, scan again. It is far cheaper than coming back.

### 3.2 Large spaces and multiple rooms

Classrooms, corridors and lecture hall complexes are captured **one room at a time** and stitched by the pipeline automatically. Shorter scans drift less.

1. Scan each room with the procedure above. Keep each scan under about 5 minutes.
2. Include the doorway and about 1 m beyond it in **both** neighbouring scans. This overlap is what the pipeline uses to find where each room sits; without it a scan cannot be joined.
3. **Pause on every sign.** Hold the phone still for a second, about 1 m away, in front of each door plate, room number and direction sign. The pipeline photographs these from inside the scan and reads them to name the rooms.
4. Name files in walking order: `01-corridor.glb`, `02-room-a.glb`, and so on. The first file anchors the space.
5. Optional: sketch the layout. You only need it if a scan fails to join (the pipeline says so), to set that part's position by hand.

### 3.3 Rules of thumb

| Do | Avoid |
| --- | --- |
| Stay 0.5 to 3 m from surfaces | Pointing at surfaces more than 5 m away (LiDAR range) |
| Move slowly and smoothly | Fast turns on the spot, which blur textures and break tracking |
| Overlap each pass with the last | Leaving gaps you plan to "fill later" |
| Keep lighting constant | Switching lights on or off mid scan |
| Capture glass and mirrors from an angle | Standing square to a mirror, which creates a fake room behind it |

## 4. Export

1. In Polycam, open the processed scan and choose **Export, glTF**. The `.glb` file is available on the free plan.
2. Move the file to the computer that runs the pipeline (AirDrop, Google Drive, or USB).
3. Put it in its own capture folder:

```
captures/
  ground-floor/
    01-corridor.glb
    02-room-a.glb
    space.json        (optional for single rooms)
```

## 5. Process

```bash
# On the day: unzip the Polycam exports, stitch, process, build and deploy in one go
npm run venue -- captures/ground-floor --name "Ground Floor" --deploy

# Or step by step: process a folder of scans (several scans are stitched automatically)
npm run pipeline -- process captures/ground-floor
```

Set `ANTHROPIC_API_KEY` before running so Claude can look around the scan: read signs to name rooms, describe each room and tag exits, extinguishers, boards and water. Without it, rooms are named from their shape (Corridor, Lecture hall, Hall, Room).

The pipeline prints each stage as it runs. Read these lines before publishing:

| Stage | What to check |
| --- | --- |
| Detect floor and ceiling | A ceiling height between 2.4 and 4.5 m means both planes were found. "Not captured" means the up sweep was skipped. |
| Align walls to axes | Confidence above 30% means the walls were clearly visible. Low confidence on a rectangular room usually means a poor perimeter loop. |
| Build walkability grid | Walkable area should be roughly the free floor you would expect. Near zero means the floor was not captured. |
| Stitch scans automatically | Every scan after the first should report how many walls agree. A warning means that scan did not overlap the others: rescan with the shared doorway. |
| Detect rooms and corridors | One entry per real room. Rooms that run together usually mean a doorway too wide to split; name them in `space.json`. |
| Claude looks around | The names it read, how confident it was, and how many things it spotted. Low confidence names are not applied. |
| Place what Claude spotted | How many spotted things became places. Things off the floor plan or with no route are dropped. |

## 6. Acceptance checklist

A capture is ready to publish when all of these hold in the viewer:

- [ ] You start standing inside the space, facing into it.
- [ ] Walking the main routes, you never fall through the floor or pass through a wall.
- [ ] Every wall and the floor along walking routes is present, with no holes wider than about 30 cm.
- [ ] Walls look straight and the minimap shows the room squared to the screen.
- [ ] Text on boards and signs is readable from 1 m away.
- [ ] One measured distance (a door width) matches the viewer within 5 cm.

## 7. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Walls look doubled or bent | Tracking drift on a long scan | Split the space into shorter scans and stitch them |
| Black or blurry patches | Moved too fast, or low light | Rescan that area slowly with lights on |
| Holes in the floor | Phone was never pointed down there | Do the down sweep; look under the edges of furniture |
| Fake room behind a mirror | Mirror captured face on | Cover the mirror, or scan it only at an angle |
| You spawn outside the room | Floor detected on a large table top | Make sure the floor is captured across most of the room |
| Rooms do not line up | Wrong `position` or `rotationY` in `space.json` | Adjust the part placement and run the pipeline again; it takes seconds |

## 8. Time budget

| Step | Typical time per room |
| --- | --- |
| Preparation | 2 to 5 minutes |
| Capture | 2 to 4 minutes |
| In app processing and export | 1 to 3 minutes |
| Pipeline | Under 10 seconds |
| Review in the viewer | 2 minutes |

For an on site deadline, scan rooms back to back first, then process and review them in one batch.

## 9. Privacy and safety

- Capture only spaces you have permission to capture.
- Do not capture identifiable people, private screens or documents. Retake the scan if someone walked through it.
- Watch your footing. You will be looking at the screen while walking; clear trip hazards first and move slowly near stairs.

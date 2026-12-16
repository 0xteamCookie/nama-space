import type { ReactNode } from 'react';
import styles from './Deck.module.css';

export interface PitchStats {
  venueName: string;
  venueId: string;
  scans: number;
  captureMinutes: number;
  rooms: number;
  roomNames: string[];
  places: number;
  landmarks: number;
  spotted: number;
  spottedNames: string[];
  also: string;
  descriptions: { name: string; text: string }[];
  walkable: number;
  seconds: number;
  rawMb: number;
  webMb: number;
  spaces: number;
  siteUrl: string;
}

export interface Slide {
  id: string;
  title: string;
  /** Target time on the 10 minute clock, shown in presenter view. */
  at: string;
  /** Who speaks. */
  speaker: string;
  notes: string[];
  body: (s: PitchStats) => ReactNode;
}

const team = ['Rakesh Kumar Rabha', 'Gagan Deep', 'Shaunak Choudhury'];

export const SLIDES: Slide[] = [
  {
    id: 'title',
    title: 'Title',
    at: '0:00',
    speaker: 'Rakesh',
    notes: [
      'Stand, smile, slow down. One sentence on who we are: teamCookie, three students.',
      'Say the promise exactly: "We scanned part of this building this morning. In the next ten minutes you will search it, walk it and get guided through it."',
      'Point at the screen, not at your notes.',
    ],
    body: () => (
      <div className={styles.title}>
        <p className={styles.eyebrow}>Techfest 2026-27 · Namma Space · teamCookie()</p>
        <h1 className={styles.display}>
          Scan a building this morning.
          <br />
          <span className={styles.blue}>Find your way in it</span> this afternoon.
        </h1>
        <p className={styles.lede}>
          A phone capture becomes a walkable 3D twin. Claude looks around it to name rooms and find exits, extinguishers and
          boards, so visitors can simply ask the way. Routes stay on the floor, and AR guides you on site.
        </p>
        <ul className={styles.team}>
          {team.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </div>
    ),
  },
  {
    id: 'problem',
    title: 'The problem',
    at: '0:30',
    speaker: 'Rakesh',
    notes: [
      'Make it personal: "Everyone here walked into the Lecture Hall Complex at some point and had to ask where a room was."',
      'Three gaps, one line each. Do not read the cards; the judges can read.',
      'End with: "We wanted the Google Maps experience, indoors, from data anyone can capture."',
    ],
    body: () => (
      <div className={styles.split}>
        <div>
          <p className={styles.eyebrow}>The problem</p>
          <h2 className={styles.h2}>Indoors, maps stop working.</h2>
        </div>
        <div className={styles.cards3}>
          <div className={styles.card}>
            <strong>Navigation stops at the door</strong>
            <p>Outdoor maps get you to the building. Inside a lecture complex, a hospital or a mall, you are on your own.</p>
          </div>
          <div className={styles.card}>
            <strong>Floor plans are out of date</strong>
            <p>A PDF on a wall or a static image. No search, no route, and nobody updates it.</p>
          </div>
          <div className={styles.card}>
            <strong>3D twins need specialists</strong>
            <p>Today they take expensive scanners, modelling software and days of manual work per floor.</p>
          </div>
        </div>
      </div>
    ),
  },
  {
    id: 'answer',
    title: 'Our answer',
    at: '1:15',
    speaker: 'Rakesh',
    notes: [
      'This slide is the whole product in four boxes. Walk left to right, one breath each.',
      'Hand over: "Gagan scanned this venue this morning. Shaunak, show them."',
    ],
    body: () => (
      <div className={styles.stack}>
        <p className={styles.eyebrow}>What we built</p>
        <h2 className={styles.h2}>Phone scan in, navigable twin out.</h2>
        <ol className={styles.flow}>
          <li>
            <span>01</span>
            <strong>Capture</strong>
            <p>A LiDAR phone and our SOP. Two to four minutes per room.</p>
          </li>
          <li>
            <span>02</span>
            <strong>Reconstruct</strong>
            <p>One command joins the scans and finds rooms, doors and stairs. Claude reads signs and spots what visitors look for.</p>
          </li>
          <li>
            <span>03</span>
            <strong>Explore</strong>
            <p>A link opens a first person twin in any browser, with real collision.</p>
          </li>
          <li>
            <span>04</span>
            <strong>Navigate</strong>
            <p>Search, or ask in plain words. Follow the route on the floor, or with AR on site.</p>
          </li>
        </ol>
      </div>
    ),
  },
  {
    id: 'demo',
    title: 'Live demo',
    at: '1:45',
    speaker: 'Shaunak (drives), Gagan (narrates)',
    notes: [
      'Have the venue already open in a second tab, loaded, fullscreen. Never load anything live in front of judges.',
      '1. Let the guided tour run for ten seconds. Say: "Nobody set this up by hand. The rooms and doors were found from the scan."',
      '2. Press a key to take over, walk into a wall: "Real collision, not a model viewer."',
      '3. Press Tab. Click a room: the panel shows a photo from the scan, Claude\'s one line description, and what is inside.',
      '4. Click the ask bar and type "where is the nearest fire exit?". Read Claude\'s answer out loud, then press Route and follow it up the aisle.',
      '5. Follow the route through a doorway. Take a wrong turn on purpose and let it reroute.',
      '6. Point at a green label on a wall: "Claude spotted this in the scan and placed it in 3D from the photo\'s depth."',
      '7. Search a room name with a typo to show plain search still works without AI.',
      '8. Gagan holds up the Android phone: AR page, pick a room, two taps, arrows on the floor. If AR misbehaves, switch to compass mode and keep talking.',
      'Backup: if anything breaks, play the recorded demo video from the laptop without apologising.',
    ],
    body: (s) => (
      <div className={styles.demo}>
        <div>
          <p className={styles.eyebrow}>Live demo</p>
          <h2 className={styles.h2}>{s.venueName}, captured today.</h2>
          <ol className={styles.checklist}>
            <li>Guided tour, rooms found automatically</li>
            <li>Take over: walk, collide, climb steps</li>
            <li>Click a room: photo, description, what is inside</li>
            <li>Ask in plain words, get a route to the answer</li>
            <li>Route through a doorway, live rerouting</li>
            <li>Things Claude spotted, labelled in 3D</li>
            <li>AR on the phone, arrows on the floor</li>
          </ol>
          <p className={styles.url}>{s.siteUrl}/spaces/{s.venueId}</p>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className={styles.shot} src="/pitch/walk-auditorium.jpg" alt="Guided tour in the auditorium captured today" />
      </div>
    ),
  },
  {
    id: 'venue',
    title: 'Today, on site',
    at: '5:30',
    speaker: 'Gagan',
    notes: [
      'This is the "we really did it here" slide. Read the numbers slowly; they are from this morning.',
      'Explain the SOP in one sentence: perimeter loop, then sweep up and down, arcs around furniture, include each doorway in both neighbouring scans.',
      'Then the command: everything after the phone is one command.',
    ],
    body: (s) => (
      <div className={styles.stack}>
        <p className={styles.eyebrow}>Today, on site</p>
        <h2 className={styles.h2}>From phone to published in one command.</h2>
        <dl className={styles.stats}>
          <div>
            <dt>Scans</dt>
            <dd>{s.scans}</dd>
          </div>
          <div>
            <dt>Capture time</dt>
            <dd>{s.captureMinutes} min</dd>
          </div>
          <div>
            <dt>Rooms found</dt>
            <dd>{s.rooms}</dd>
          </div>
          <div>
            <dt>Spotted by Claude</dt>
            <dd>{s.spotted}</dd>
          </div>
          <div>
            <dt>Walkable floor</dt>
            <dd>{Math.round(s.walkable)} m²</dd>
          </div>
          <div>
            <dt>Processing</dt>
            <dd>{s.seconds.toFixed(0)} s</dd>
          </div>
        </dl>
        <pre className={styles.code}>
          <code>npm run venue -- captures/{s.venueId} --deploy</code>
        </pre>
        <p className={styles.small}>
          Unzips the exports, joins the scans automatically, cleans them, finds rooms, doors and stairs, lets Claude look around, compresses{' '}
          {s.rawMb.toFixed(0)} MB of scans to {s.webMb.toFixed(1)} MB and deploys. Rooms: {s.roomNames.join(', ')}.
        </p>
        {s.also ? <p className={styles.small}>{s.also}</p> : null}
      </div>
    ),
  },
  {
    id: 'understand',
    title: 'How it understands a building',
    at: '6:15',
    speaker: 'Shaunak',
    notes: [
      'This is where technical judges lean in. Pick the two you are most confident explaining in depth: usually the height map and room splitting.',
      'Height map: every 10 cm cell stores the height you stand at; neighbours connect only within one step. That is why tiered lecture halls and stairs work and table tops do not.',
      'Rooms: floor more than 55 cm from any wall is room interior. Doorways are narrower than that, so they split rooms automatically.',
      'Then hand to the next slide for Claude.',
    ],
    body: () => (
      <div className={styles.understand}>
        <div>
          <p className={styles.eyebrow}>How it understands a building</p>
          <h2 className={styles.h2}>Geometry first.</h2>
          <dl className={styles.points}>
            <div>
              <dt>Height map, not a flat floor</dt>
              <dd>Every 10 cm cell knows the height you stand at. Tiers, steps and ramps are walkable; table tops are not.</dd>
            </div>
            <div>
              <dt>Rooms split at doorways</dt>
              <dd>Open floor far from walls marks a room; doorways are too narrow to join two, so rooms separate themselves.</dd>
            </div>
            <div>
              <dt>Doors, stairs, open ends</dt>
              <dd>Found where rooms meet, where step edges climb, and where floor runs past the scan.</dd>
            </div>
            <div>
              <dt>Junk removed</dt>
              <dd>Floating fragments and the ghost of the person scanning are cut before anything is published.</dd>
            </div>
          </dl>
        </div>
        <div className={styles.pair}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/pitch/plan-classroom.webp" alt="Top down plan with rooms and the guided tour" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/pitch/plan-longhall.webp" alt="Top down plan of a larger hall" />
        </div>
      </div>
    ),
  },
  {
    id: 'claude',
    title: 'Claude looks around',
    at: '6:50',
    speaker: 'Shaunak',
    notes: [
      'The point: the slow manual part of a twin, naming and tagging, is automatic. On Day 1 that is what lets us finish in time.',
      'How: we render photos from inside the scan, at doors and in every room, and send them to Claude in one request. It returns names, descriptions and a pixel for each useful thing. The photo\'s depth buffer turns the pixel into a 3D point.',
      'Honesty line, say it before they ask: "It only renames a room when it can read the sign, and it says when a plate is too blurry. Nothing is invented."',
      'Ask: the visitor\'s question goes to Claude with this space\'s rooms, what it spotted and their walking distances. The answer picks a place; our A* draws the route. If the network is down, plain search still works.',
    ],
    body: (s) => (
      <div className={styles.understand}>
        <div>
          <p className={styles.eyebrow}>Claude looks around</p>
          <h2 className={styles.h2}>It reads the building like a visitor.</h2>
          <dl className={styles.points}>
            <div>
              <dt>Reads signs, names rooms</dt>
              <dd>Photos rendered at every doorway; a room is renamed only when its plate is legible.</dd>
            </div>
            <div>
              <dt>Describes every room</dt>
              <dd>{s.descriptions[0] ? `“${s.descriptions[0].text}”` : 'One plain sentence per room, shown when you click it.'}</dd>
            </div>
            <div>
              <dt>Spots what people look for</dt>
              <dd>
                {s.spotted
                  ? `${s.spotted} here today: ${s.spottedNames.slice(0, 4).join(', ')}. Each placed in 3D from the photo’s depth.`
                  : 'Exits, extinguishers, boards, water. Each placed in 3D from the photo’s depth.'}
              </dd>
            </div>
            <div>
              <dt>Answers questions</dt>
              <dd>Ask in plain words; Claude picks the place, our A* draws the route. Search still works offline.</dd>
            </div>
          </dl>
        </div>
        <div className={styles.pair}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/pitch/panel-auditorium.jpg" alt="Auditorium room panel with a photo from the scan and Claude's description" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/pitch/ask-auditorium.jpg" alt="Asking for the nearest fire exit and getting a route" />
        </div>
      </div>
    ),
  },
  {
    id: 'routes',
    title: 'Routes you can trust',
    at: '7:40',
    speaker: 'Shaunak',
    notes: [
      'Accuracy is a judging criterion; say "obstacle aware" and "never through a wall" out loud.',
      'If asked about speed: a route plans in well under 10 ms on a 10 cm grid, so we replan three times a second as you walk.',
    ],
    body: () => (
      <div className={styles.split}>
        <div>
          <p className={styles.eyebrow}>Search and routes</p>
          <h2 className={styles.h2}>Routes that stay on the floor.</h2>
          <ul className={styles.bullets}>
            <li>A* on the 10 cm height map: never through a wall, never up more than one step.</li>
            <li>A cost near obstacles keeps routes in the middle of aisles and doorways.</li>
            <li>Replanned three times a second from where you are, so wrong turns fix themselves.</li>
            <li>Search forgives typos and ranks by real walking distance.</li>
            <li>Every route between places on our test spaces is found, each in milliseconds.</li>
          </ul>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className={styles.shot} src="/pitch/rooms-overview.jpg" alt="Overview with rooms, labels and a room card" />
      </div>
    ),
  },
  {
    id: 'ar',
    title: 'AR on site',
    at: '8:15',
    speaker: 'Gagan',
    notes: [
      'Hold the phone up while you talk. Two taps align the phone with the map: where you stand, and what you face.',
      'After that the phone tracks itself; we replan from your live position and say when you arrive.',
      'iPhones have no web AR, so they get compass mode. Say this before a judge asks.',
    ],
    body: () => (
      <div className={styles.split}>
        <div>
          <p className={styles.eyebrow}>On site</p>
          <h2 className={styles.h2}>Arrows on the real floor.</h2>
          <ul className={styles.bullets}>
            <li>Pick a room, tap where you stand and what you face: the phone and the map line up.</li>
            <li>WebXR tracking moves you across the map; the route replans and announces arrival.</li>
            <li>No scan download needed, only the 10 cm map: it loads on mobile data.</li>
            <li>Phones without web AR get compass mode: camera view and an arrow to the next turn.</li>
          </ul>
        </div>
        <div className={styles.phones}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/pitch/ar-locate.jpg" alt="Tapping your position on the plan" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/pitch/ar-compass.jpg" alt="Compass mode arrow" />
        </div>
      </div>
    ),
  },
  {
    id: 'engineering',
    title: 'Built to work on the day',
    at: '8:50',
    speaker: 'Shaunak',
    notes: [
      'Judges reward reliability. Everything except Ask is static files: nothing can crash on a server during judging, and if Ask fails, search takes over.',
      'Mention tests and that CI rebuilds a space from the raw scan on every push.',
    ],
    body: (s) => (
      <div className={styles.stack}>
        <p className={styles.eyebrow}>Engineering</p>
        <h2 className={styles.h2}>Built to work on the day.</h2>
        <div className={styles.cards3}>
          <div className={styles.card}>
            <strong>Nothing to crash</strong>
            <p>The twin is static files on a CDN. Only Ask calls a server, and search takes over if it fails. A laptop copy runs offline.</p>
          </div>
          <div className={styles.card}>
            <strong>Tested</strong>
            <p>Unit tests on synthetic rooms, tiered halls, stairs and stitched scans, plus a full pipeline run on a real capture.</p>
          </div>
          <div className={styles.card}>
            <strong>Repeatable</strong>
            <p>{s.spaces} spaces published, each rebuilt from raw scans with one command; CI does it on every push.</p>
          </div>
        </div>
        <div className={styles.figures}>
          <div>
            <strong>50</strong>
            <span>automated tests</span>
          </div>
          <div>
            <strong>{s.seconds.toFixed(0)} s</strong>
            <span>to process today&apos;s venue</span>
          </div>
          <div>
            <strong>10 cm</strong>
            <span>navigation grid</span>
          </div>
          <div>
            <strong>0</strong>
            <span>servers to fail</span>
          </div>
        </div>
      </div>
    ),
  },
  {
    id: 'next',
    title: 'What comes next',
    at: '9:15',
    speaker: 'Rakesh',
    notes: ['Keep it to the three most believable items. Say them as plans, not as features.'],
    body: () => (
      <div className={styles.stack}>
        <p className={styles.eyebrow}>Next</p>
        <h2 className={styles.h2}>From one floor to a whole campus.</h2>
        <ul className={styles.next}>
          <li>
            <strong>Multiple floors</strong>
            <span>Stairs and lifts as links between floor maps.</span>
          </li>
          <li>
            <strong>Step free routes</strong>
            <span>The height map already knows every step; wheelchair routing is a cost change.</span>
          </li>
          <li>
            <strong>AR without taps</strong>
            <span>Recognise where the phone is from the camera image against the scan.</span>
          </li>
          <li>
            <strong>Shared tags</strong>
            <span>Places tagged in the browser saved for everyone, with a small database.</span>
          </li>
        </ul>
      </div>
    ),
  },
  {
    id: 'close',
    title: 'Close',
    at: '9:45',
    speaker: 'Rakesh',
    notes: ['Repeat the promise, say thank you, stop talking. Silence is fine. Then: "We would love your questions."'],
    body: (s) => (
      <div className={styles.title}>
        <p className={styles.eyebrow}>Thank you</p>
        <h1 className={styles.display}>
          Scanned this morning.
          <br />
          <span className={styles.blue}>Navigable</span> this afternoon.
        </h1>
        <p className={styles.url}>{s.siteUrl}</p>
        <p className={styles.lede}>We would love your questions.</p>
      </div>
    ),
  },
];

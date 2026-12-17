import {
  ACESFilmicToneMapping,
  Box3,
  Color,
  DirectionalLight,
  HemisphereLight,
  PMREMGenerator,
  ConeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Plane,
  Quaternion,
  Raycaster,
  RingGeometry,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { findPath, NavGrid, pathLength, zoneToPoi, type Poi, type SpaceManifest, type Zone } from '@namma/core';
import { Collider } from './Collider.ts';
import { Emitter } from './emitter.ts';
import { Input } from './Input.ts';
import { Minimap } from './Minimap.ts';
import { Navigator, type RouteState } from './Navigator.ts';
import { PoiLabels } from './PoiLabels.ts';
import { RouteRibbon } from './RouteRibbon.ts';
import { ZoneOverlay } from './ZoneOverlay.ts';
import { Perf, type FrameStats } from './Perf.ts';
import { DEFAULT_SETTINGS, type ViewerSettings } from './settings.ts';
import { CameraTween } from './tween.ts';
import { WalkController } from './WalkController.ts';
import type { Pose } from './deeplink.ts';

export type ViewerMode = 'walk' | 'overview';

export type ViewerEvents = {
  progress: number;
  ready: { loadMs: number };
  error: Error;
  mode: ViewerMode;
  lock: boolean;
  flying: boolean;
  stats: FrameStats;
  /** Keyboard shortcuts the UI layer handles (help, map, stats). */
  action: string;
  /** Live route guidance, null when no route is active. */
  route: RouteState | null;
  arrived: Poi;
  /** A POI label was clicked in the 3D view. */
  poiSelect: Poi;
  /** The room or corridor the walker is in changed. */
  zone: Zone | null;
  /** A room was clicked: reveal its name. `interactive` is false while the mouse is captured. */
  zoneClick: { zone: Zone; point: [number, number]; screen: [number, number]; interactive: boolean };
  /** The pointer moved over a room in the overview. */
  zoneHover: { zone: Zone; screen: [number, number] } | null;
};

export interface ViewerOptions {
  /** URL of the folder holding the space's assets, with trailing slash. */
  baseUrl: string;
  initialPose?: Pose | null;
  initialMode?: ViewerMode;
  settings?: ViewerSettings;
}

const BACKGROUND = new Color('#15171c');

/**
 * Owns the WebGL renderer, the loaded scan and the two ways of looking at it:
 * a first person walk with collision, and an orbiting overview with the ceiling cut away.
 * Framework agnostic; the React layer only listens to events and calls methods.
 */
export class Viewer {
  readonly events = new Emitter<ViewerEvents>();
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;

  private input: Input;
  private perf: Perf;
  private collider: Collider | null = null;
  private walk: WalkController | null = null;
  private orbit: OrbitControls;
  private tween: CameraTween;
  private minimap: Minimap | null = null;
  private marker: Group;
  private cut: Plane;
  private settings: ViewerSettings;
  private model: Object3D | null = null;
  private nav: NavGrid | null = null;
  private navigator: Navigator | null = null;
  private ribbon: RouteRibbon | null = null;
  private labels: PoiLabels | null = null;
  private zoneLabels: PoiLabels | null = null;
  private zoneOverlay: ZoneOverlay | null = null;
  /** Everything a route can lead to: named places, user added places and rooms. */
  private places: Poi[] = [];
  private currentZone = -1;
  private zoneTimer = 0;
  private hoverZone = -1;
  private selectedZone = -1;
  private pointerNdc: Vector2 | null = null;
  private raycaster = new Raycaster();
  private routeEmitTimer = 0;
  /** Autopilot progress watch: best remaining distance so far and how long since it last improved. */
  private stuck = { best: Infinity, timer: 0 };
  private time = 0;
  private resizeObserver: ResizeObserver;
  private disposed = false;
  private lastTime = 0;
  private clickStart: { x: number; y: number; t: number } | null = null;
  private abort = new AbortController();

  mode: ViewerMode = 'walk';

  constructor(
    private container: HTMLElement,
    private manifest: SpaceManifest,
    private opts: ViewerOptions,
  ) {
    this.settings = opts.settings ?? DEFAULT_SETTINGS;
    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.setClearColor(BACKGROUND, 1);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);
    this.scene.background = BACKGROUND;

    this.camera = new PerspectiveCamera(this.settings.fov, 1, 0.03, 500);
    this.perf = new Perf(this.renderer);
    this.tween = new CameraTween(this.camera);

    const { ceilingHeight } = manifest.floor;
    const top = manifest.bounds.max[1];
    // Overview cut: below fans and lights, never below door height. The plane keeps y <= constant.
    const ceiling = ceilingHeight ?? top;
    this.cut = new Plane(new Vector3(0, -1, 0), Math.max(2.1, Math.min(ceiling - 0.25, 2.4)));

    this.input = new Input(container);
    this.input.onAction = (code) => this.handleAction(code);
    this.input.onLockChange = (locked) => this.events.emit('lock', locked);

    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.enabled = false;
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.maxPolarAngle = Math.PI * 0.49;
    this.orbit.minDistance = 1;
    this.orbit.maxDistance = 60;

    this.marker = makeMarker();
    this.marker.visible = false;
    this.scene.add(this.marker);

    const sig = { signal: this.abort.signal };
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown, sig);
    this.renderer.domElement.addEventListener('pointerup', this.onPointerUp, sig);
    this.renderer.domElement.addEventListener('pointermove', this.onPointerMove, sig);
    this.renderer.domElement.addEventListener('pointerleave', this.onPointerLeave, sig);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.applySettings(this.settings);
  }

  async load(): Promise<void> {
    const t0 = performance.now();
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    try {
      const navPromise = fetch(this.opts.baseUrl + this.manifest.assets.navGrid)
        .then((r) => (r.ok ? r.json() : null))
        .then((f) => (f ? NavGrid.fromFile(f) : null))
        // The grid only refines teleports; the walkthrough works without it.
        .catch(() => null);
      const gltf = await loader.loadAsync(this.opts.baseUrl + this.manifest.assets.scene, (e) => {
        if (e.total) this.events.emit('progress', e.loaded / e.total);
      });
      this.nav = await navPromise;
      if (this.disposed) return disposeObject(gltf.scene);
      this.model = gltf.scene;
      const aniso = this.renderer.capabilities.getMaxAnisotropy();
      this.model.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        for (const m of materials(mesh)) {
          const map = (m as MeshBasicMaterial).map;
          if (map) map.anisotropy = aniso;
        }
      });
      this.scene.add(this.model);
      if (this.manifest.lighting === 'lit') this.addLights();
      this.events.emit('progress', 1);

      // Building the BVH takes a moment on large scans; let the progress bar paint first.
      await new Promise((r) => setTimeout(r, 16));
      this.collider = new Collider(this.model);
      const { eyeHeight, radius } = this.manifest.agent;
      this.walk = new WalkController(this.camera, this.collider, this.input, {
        eyeHeight,
        radius,
        killY: this.manifest.bounds.min[1] - 2,
      });
      this.applySettings(this.settings);

      const pose = this.opts.initialPose;
      if (pose) {
        const [x, z] = this.snapToFloor(pose.x, pose.z);
        this.walk.teleport(x, z, pose.yaw);
      }
      else this.resetToSpawn();
      this.walk.update(0);

      const b = new Box3().setFromObject(this.model);
      const pad = 0.3;
      this.minimap = new Minimap(this.renderer, this.scene, {
        minX: b.min.x - pad,
        maxX: b.max.x + pad,
        minZ: b.min.z - pad,
        maxZ: b.max.z + pad,
      }, this.cut);
      this.minimap.onPick = (x, z) => this.flyTo(x, z);

      if (this.nav) {
        this.navigator = new Navigator(this.nav);
        const grid = this.nav;
        if (grid.heights) this.walk.standHeight = (x, z) => grid.heightAt(...grid.worldToCell(x, z));
        const collider = this.collider;
        this.ribbon = new RouteRibbon(
          (x, z, fromY) => collider.floorAt(x, z, fromY),
          (x, z) => (grid.heights ? grid.heightAt(...grid.worldToCell(x, z)) : null),
        );
        this.scene.add(this.ribbon.group);
        this.places = [...this.manifest.pois, ...this.manifest.zones.map(zoneAsPoi)];
        this.labels = new PoiLabels(this.container, this.manifest.pois, this.collider);
        this.labels.onSelect = (poi) => this.events.emit('poiSelect', poi);
        if (this.manifest.zones.length && this.nav.zones) {
          this.zoneLabels = new PoiLabels(this.container, this.manifest.zones.map(zoneAsPoi), this.collider, {
            height: 0.3,
            overviewOnly: true,
            variant: 'zone',
          });
          this.zoneLabels.onSelect = (poi) => {
            const k = this.manifest.zones.findIndex((z) => z.id === poi.id);
            const zone = this.manifest.zones[k];
            if (!zone) return;
            this.selectedZone = k;
            const v = new Vector3(zone.position[0], 0.3, zone.position[1]).project(this.camera);
            this.events.emit('zoneClick', {
              zone,
              point: zone.position,
              screen: [((v.x + 1) / 2) * this.container.clientWidth, ((1 - v.y) / 2) * this.container.clientHeight],
              interactive: true,
            });
          };
          this.zoneOverlay = new ZoneOverlay(this.nav);
          this.scene.add(this.zoneOverlay.mesh);
        }
        this.walk.onTakeOver = () => {
          if (this.navigator?.state) {
            this.navigator.state.autopilot = false;
            this.events.emit('route', { ...this.navigator.state });
          }
        };
      }

      if (this.opts.initialMode === 'overview') this.setMode('overview', true);
      this.lastTime = performance.now();
      this.renderer.setAnimationLoop(this.frame);
      this.events.emit('ready', { loadMs: performance.now() - t0 });
    } catch (err) {
      if (!this.disposed) this.events.emit('error', err instanceof Error ? err : new Error(String(err)));
    }
  }

  /**
   * Modelled interiors carry PBR materials rather than baked light, so they get a soft image based
   * environment (for believable reflections), a sky and ground fill, and one key light.
   */
  private addLights(): void {
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    const pmrem = new PMREMGenerator(this.renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = env;
    // Modelled interiors often have no ceiling; a pale sky reads far better overhead than a black void.
    if (this.manifest.floor.ceilingHeight === null) {
      const sky = new Color('#e4e9f1');
      this.scene.background = sky;
      this.renderer.setClearColor(sky, 1);
    }
    this.scene.environmentIntensity = 0.6;
    this.scene.add(new HemisphereLight(0xf4f6ff, 0x2a2622, 1.1));
    const key = new DirectionalLight(0xfff4e6, 1.6);
    key.position.set(4, 10, 6);
    this.scene.add(key);
  }

  attachMinimap(canvas: HTMLCanvasElement | null): void {
    this.minimap?.attach(canvas);
  }

  get floorplanImage(): HTMLCanvasElement | null {
    return this.minimap?.floorplan ?? null;
  }

  applySettings(s: ViewerSettings): void {
    this.settings = s;
    this.camera.fov = s.fov;
    this.camera.updateProjectionMatrix();
    if (this.walk) {
      this.walk.sensitivity = s.sensitivity;
      this.walk.invertY = s.invertY;
      this.walk.headBob = s.headBob;
    }
  }

  /** Pointer lock is only available from a user gesture, so the UI calls this on click. */
  requestLock(): void {
    if (this.mode === 'walk') this.input.requestLock();
  }

  requestUnlock(): void {
    this.input.exitLock();
  }

  setKeyboardEnabled(enabled: boolean): void {
    this.input.enabled = enabled;
  }

  get isTouch(): boolean {
    return this.input.touchActive;
  }

  getPose(): Pose | null {
    if (!this.walk) return null;
    return { x: this.walk.position.x, z: this.walk.position.z, yaw: this.walk.yaw };
  }

  resetToSpawn(): void {
    const { position, yaw } = this.manifest.spawn;
    this.walk?.teleport(position[0], position[2], yaw);
    if (this.mode !== 'walk') this.setMode('walk');
  }

  toggleFly(): void {
    if (!this.walk || this.mode !== 'walk') return;
    this.walk.flying = !this.walk.flying;
    this.walk.velocity.set(0, 0, 0);
    this.events.emit('flying', this.walk.flying);
  }

  /** Walks the player to a point on the floor plan (minimap click or overview click). */
  goTo(x: number, z: number, yaw?: number): void {
    if (!this.walk) return;
    this.walk.flying = false;
    this.events.emit('flying', false);
    const [sx, sz] = this.snapToFloor(x, z);
    this.walk.teleport(sx, sz, yaw ?? this.walk.yaw);
    if (this.mode === 'overview') this.setMode('walk');
  }

  setMode(mode: ViewerMode, instant = false): void {
    if (!this.walk || !this.model || mode === this.mode) return;
    this.mode = mode;
    this.events.emit('mode', mode);

    if (mode === 'overview') {
      this.input.exitLock();
      const b = new Box3().setFromObject(this.model);
      const size = b.getSize(new Vector3());
      const centre = b.getCenter(new Vector3()).setY(0);
      const dist = Math.max(size.x, size.z) * 0.95 + 1.2;
      // Look from behind the player's current heading so the overview feels connected to the walk.
      const yaw = this.walk.yaw;
      const pos = new Vector3(Math.sin(yaw) * dist * 0.75, dist * 0.95, Math.cos(yaw) * dist * 0.75).add(centre);
      const quat = lookQuat(pos, centre);
      this.orbit.target.copy(centre);
      this.renderer.clippingPlanes = [this.cut];
      this.marker.visible = true;
      const done = () => {
        this.orbit.enabled = true;
        this.orbit.update();
      };
      if (instant) {
        this.camera.position.copy(pos);
        this.camera.quaternion.copy(quat);
        done();
      } else {
        this.tween.start(pos, quat, done);
      }
    } else {
      this.orbit.enabled = false;
      const eye = this.walk.eyePosition(new Vector3());
      const quat = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), this.walk.yaw);
      this.walk.pitch = 0;
      this.tween.start(eye, quat, () => {
        this.renderer.clippingPlanes = [];
        this.marker.visible = false;
      });
    }
  }

  get pois(): Poi[] {
    return this.places.filter((p) => !p.id.startsWith('zone-'));
  }

  get zones(): Zone[] {
    return this.manifest.zones;
  }

  /** Room or corridor containing a floor point, using the grid's zone layer (constant time). */
  zoneAt(x: number, z: number): Zone | null {
    const k = this.nav?.zoneAt(x, z) ?? -1;
    return this.manifest.zones[k] ?? null;
  }

  findPlace(id: string): Poi | undefined {
    return this.places.find((p) => p.id === id);
  }

  /** Walking distance in metres from the walker to each place along real routes; null if unreachable. */
  walkingDistances(): Map<string, number | null> {
    const out = new Map<string, number | null>();
    if (!this.nav || !this.walk) return out;
    const from: [number, number] = [this.walk.position.x, this.walk.position.z];
    for (const p of this.places) {
      const path = findPath(this.nav, from, p.position);
      out.set(p.id, path ? pathLength(path) : null);
    }
    return out;
  }

  /** Adds a place tagged by the user; it becomes searchable, routable and labelled immediately. */
  addPlace(poi: Poi): void {
    this.removePlace(poi.id);
    this.places.unshift(poi);
    this.labels?.add(poi, true);
  }

  removePlace(id: string): void {
    const i = this.places.findIndex((p) => p.id === id);
    if (i < 0) return;
    if (this.navigator?.state?.poi.id === id) this.stopRoute();
    this.places.splice(i, 1);
    this.labels?.remove(id);
  }

  /** Highlights a room in the overview (or clears with null). */
  selectZone(id: string | null): void {
    this.selectedZone = id ? this.manifest.zones.findIndex((z) => z.id === id) : -1;
  }

  /** Highlights a place's label (kept visible even when far away), or clears with null. */
  highlightPlace(id: string | null): void {
    if (this.labels && !this.navigator?.state) this.labels.selectedId = id;
  }

  /**
   * Smoothly flies the camera to a floor point and stands there: the camera lifts, glides over and
   * settles at eye height, so the jump reads as movement through the space rather than a cut.
   */
  flyTo(x: number, z: number, yaw?: number): void {
    const walk = this.walk;
    if (!walk || !this.collider) return;
    walk.flying = false;
    walk.steer = null;
    this.events.emit('flying', false);
    const [sx, sz] = this.snapToFloor(x, z);
    const targetYaw = yaw ?? Math.atan2(-(sx - walk.position.x), -(sz - walk.position.z));
    if (this.mode === 'overview') {
      walk.teleport(sx, sz, targetYaw);
      this.setMode('walk');
      return;
    }
    const floor = this.collider.floorAt(sx, sz, walk.position.y + 1.5) ?? 0;
    const eye = new Vector3(sx, floor + this.manifest.agent.eyeHeight, sz);
    const quat = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), targetYaw);
    const dist = Math.hypot(sx - walk.position.x, sz - walk.position.z);
    this.tween.start(eye, quat, () => walk.teleport(sx, sz, targetYaw, floor), Math.min(2.2, 0.4 + dist * 0.12), Math.min(1.8, 0.7 + dist * 0.05));
  }

  get canNavigate(): boolean {
    return !!this.navigator;
  }

  /** Starts obstacle aware guidance to a POI. Returns false if no route exists. */
  navigateTo(poiId: string, autopilot = false): boolean {
    const poi = this.findPlace(poiId);
    if (!poi || !this.navigator || !this.walk) return false;
    const state = this.navigator.start(poi, [this.walk.position.x, this.walk.position.z], this.walk.yaw, autopilot);
    if (this.labels) this.labels.selectedId = state ? poi.id : null;
    this.ribbon?.set(state?.path ?? null);
    this.walk.steer = null;
    if (state && autopilot) {
      this.walk.flying = false;
      if (this.mode !== 'walk') this.setMode('walk');
    }
    this.events.emit('route', state ? { ...state } : null);
    return !!state;
  }

  setAutopilot(on: boolean): void {
    const st = this.navigator?.state;
    if (!st || !this.walk) return;
    st.autopilot = on;
    if (!on) this.walk.steer = null;
    else {
      this.walk.flying = false;
      if (this.mode !== 'walk') this.setMode('walk');
    }
    this.events.emit('route', { ...st });
  }

  stopRoute(): void {
    this.navigator?.stop();
    this.ribbon?.set(null);
    if (this.walk) this.walk.steer = null;
    if (this.labels) this.labels.selectedId = null;
    this.events.emit('route', null);
  }

  /** Turns on the spot toward the route to a POI, so the next leg starts by walking forward. */
  faceToward(poiId: string): void {
    const poi = this.findPlace(poiId);
    if (!poi || !this.nav || !this.walk) return;
    const path = findPath(this.nav, [this.walk.position.x, this.walk.position.z], poi.position);
    const next = path?.[1];
    if (next) this.walk.faceTarget = [next[0], next[1]];
  }

  /** Flies to a place and stands there. */
  jumpTo(poiId: string): void {
    const poi = this.findPlace(poiId);
    if (!poi || !this.walk) return;
    this.stopRoute();
    this.flyTo(poi.position[0], poi.position[1]);
  }

  /** A floor point along the longest clear line of sight from (x, z) on the walkability grid. */
  private openView(x: number, z: number): [number, number] | null {
    const grid = this.nav;
    if (!grid) return null;
    let best: [number, number] | null = null;
    let bestLen = 0;
    for (let r = 0; r < 48; r++) {
      const a = (r / 48) * Math.PI * 2;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      let len = 0;
      for (let d = 0.1; d < 30; d += grid.cellSize) {
        const [cx, cz] = grid.worldToCell(x + dx * d, z + dz * d);
        const c = grid.get(cx, cz);
        if (c !== 1 && c !== 2) break;
        len = d;
      }
      if (len > bestLen) {
        bestLen = len;
        best = [x + dx * len, z + dz * len];
      }
    }
    return bestLen > 1 ? best : null;
  }

  /** Nearest open floor to a point, so jumps never land on a bed or inside a cupboard. */
  private snapToFloor(x: number, z: number): [number, number] {
    const cell = this.nav?.nearestWalkable(x, z, 15);
    return cell && this.nav ? this.nav.cellToWorld(cell[0], cell[1]) : [x, z];
  }

  private handleAction(code: string): void {
    switch (code) {
      case 'Tab':
      case 'KeyO':
        this.setMode(this.mode === 'walk' ? 'overview' : 'walk');
        break;
      case 'KeyF':
        this.toggleFly();
        break;
      case 'KeyR':
        this.resetToSpawn();
        break;
      default:
        this.events.emit('action', code);
    }
  }

  private frame = (now: number) => {
    // The first animation frame can carry a timestamp from before load finished; never step backwards.
    const realDt = Math.max(0, (now - this.lastTime) / 1000);
    // Physics uses a clamped step so a long frame (tab switch) cannot tunnel through walls.
    const dt = Math.min(0.05, realDt);
    this.lastTime = now;
    const walk = this.walk;
    if (!walk) return;

    if (this.tween.active) {
      // Transitions run on wall clock time so they take the same time on slow devices.
      this.tween.update(Math.min(realDt, 0.25));
      // Drain look input during transitions so it does not snap afterwards.
      this.input.consumeLook();
    } else if (this.mode === 'walk') {
      walk.update(dt);
    } else {
      this.orbit.update();
      this.input.consumeLook();
    }

    this.time += dt;
    const nav = this.navigator;
    if (nav?.state && !this.tween.active) {
      const from: [number, number] = [walk.position.x, walk.position.z];
      const goal = nav.state.poi;
      let result = nav.update(dt, from, walk.yaw);
      // Stuck guard: scans have furniture edges (seat arms, table legs) the 10 cm floor map lets through
      // but the body collides with. If the autopilot stops closing in, hop a step along the route, and
      // close to the goal simply count it as reached, so a tour or "Walk me there" never stalls.
      if (nav.state && result !== 'arrived' && nav.state.autopilot && this.mode === 'walk') {
        const left = nav.state.distance;
        if (left < this.stuck.best - 0.15) this.stuck = { best: left, timer: 0 };
        else this.stuck.timer += dt;
        if (this.stuck.timer > 1.1) {
          if (left < 2.5) {
            nav.stop();
            result = 'arrived';
          } else {
            const hop = nav.lookAhead(from, 0.9);
            if (hop) walk.teleport(hop[0], hop[1], walk.yaw);
          }
          this.stuck = { best: left, timer: 0 };
        }
      } else {
        this.stuck = { best: Infinity, timer: 0 };
      }
      if (result === 'arrived') {
        const poi = goal;
        this.ribbon?.set(null);
        walk.steer = null;
        // Turn to face the most open view from here rather than whatever wall we walked at.
        walk.faceTarget = this.openView(walk.position.x, walk.position.z);
        if (this.labels) this.labels.selectedId = null;
        this.events.emit('route', null);
        if (poi) this.events.emit('arrived', poi);
      } else if (nav.state) {
        if (result === 'changed') this.ribbon?.set(nav.state.path);
        walk.steer = nav.state.autopilot && this.mode === 'walk' ? nav.lookAhead(from) : null;
        this.routeEmitTimer += dt;
        if (this.routeEmitTimer > 0.15) {
          this.routeEmitTimer = 0;
          this.events.emit('route', { ...nav.state });
        }
      }
    }
    this.ribbon?.update(realDt, this.time);

    // Which room are we in? Checked four times a second against the grid's zone layer.
    this.zoneTimer += dt;
    if (this.zoneTimer > 0.25 && this.nav) {
      this.zoneTimer = 0;
      const k = this.nav.zoneAt(walk.position.x, walk.position.z, 6);
      if (k !== this.currentZone) {
        this.currentZone = k;
        this.events.emit('zone', this.manifest.zones[k] ?? null);
      }
    }
    if (this.zoneOverlay) {
      this.zoneOverlay.mesh.visible = this.mode === 'overview' && !this.tween.active;
      if (this.mode === 'overview' && this.pointerNdc && !this.tween.active) this.updateHover();
      this.zoneOverlay.set(this.hoverZone, this.selectedZone);
    }

    if (this.marker.visible) {
      this.marker.position.set(walk.position.x, walk.position.y + 0.02, walk.position.z);
      this.marker.rotation.y = walk.yaw;
    }

    this.renderer.render(this.scene, this.camera);
    this.labels?.update(this.camera, this.container.clientWidth, this.container.clientHeight, this.mode === 'overview');
    this.zoneLabels?.update(this.camera, this.container.clientWidth, this.container.clientHeight, this.mode === 'overview' && !this.tween.active);
    if (this.settings.showMinimap) {
      this.minimap?.draw(walk.position.x, walk.position.z, walk.yaw, horizontalFov(this.camera), {
        pois: this.pois,
        zones: this.manifest.zones,
        path: nav?.state?.path ?? null,
        goalId: nav?.state?.poi.id ?? null,
      });
    }
    const stats = this.perf.tick(dt);
    if (stats) this.events.emit('stats', stats);
  };

  private onPointerDown = (e: PointerEvent) => {
    this.clickStart = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (this.input.locked) {
      // Mouse captured: the crosshair is the pointer. A label under it selects that place,
      // otherwise whatever room the crosshair points at reveals its name.
      const w = this.container.clientWidth;
      const h = this.container.clientHeight;
      const poi = this.labels?.atCentre(w, h);
      if (poi) this.events.emit('poiSelect', poi);
      else this.revealZoneAt(new Vector2(0, 0), [w / 2, h / 2], false);
    }
    if (this.mode === 'walk' && e.pointerType === 'mouse' && e.button === 0) this.input.requestLock();
  };

  /** A click (not a drag) on a room reveals its name; in overview it also selects the room. */
  private onPointerUp = (e: PointerEvent) => {
    const start = this.clickStart;
    this.clickStart = null;
    if (!start || !this.collider || this.tween.active || this.input.locked) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6 || performance.now() - start.t > 400) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.revealZoneAt(ndc, [e.clientX - rect.left, e.clientY - rect.top], true);
  };

  private onPointerMove = (e: PointerEvent) => {
    if (this.mode !== 'overview' || e.pointerType !== 'mouse') return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc = new Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  };

  private onPointerLeave = () => {
    this.pointerNdc = null;
    if (this.hoverZone !== -1) {
      this.hoverZone = -1;
      this.events.emit('zoneHover', null);
    }
  };

  private floorHit(ndc: Vector2): Vector3 | null {
    if (!this.collider) return null;
    this.raycaster.setFromCamera(ndc, this.camera);
    const maxY = this.mode === 'overview' ? this.cut.constant : Infinity;
    return this.collider.raycast(this.raycaster.ray, maxY)?.point ?? null;
  }

  private revealZoneAt(ndc: Vector2, screen: [number, number], interactive: boolean): void {
    const hit = this.floorHit(ndc);
    if (!hit || !this.nav) return;
    const k = this.nav.zoneAt(hit.x, hit.z, 8);
    const zone = this.manifest.zones[k];
    if (!zone) return;
    if (this.mode === 'overview') this.selectedZone = k;
    this.events.emit('zoneClick', { zone, point: [hit.x, hit.z], screen, interactive });
  }

  private updateHover(): void {
    const hit = this.pointerNdc ? this.floorHit(this.pointerNdc) : null;
    const k = hit && this.nav ? this.nav.zoneAt(hit.x, hit.z, 8) : -1;
    if (k === this.hoverZone) return;
    this.hoverZone = k;
    const zone = this.manifest.zones[k];
    if (!zone || !this.pointerNdc) return this.events.emit('zoneHover', null);
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    this.events.emit('zoneHover', { zone, screen: [((this.pointerNdc.x + 1) / 2) * w, ((1 - this.pointerNdc.y) / 2) * h] });
  }

  private resize(): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.abort.abort();
    this.resizeObserver.disconnect();
    this.input.dispose();
    this.orbit.dispose();
    this.minimap?.dispose();
    this.labels?.dispose();
    this.zoneLabels?.dispose();
    this.zoneOverlay?.dispose();
    this.ribbon?.dispose();
    this.collider?.dispose();
    disposeObject(this.scene);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    this.events.clear();
  }
}

function lookQuat(from: Vector3, to: Vector3): Quaternion {
  const cam = new PerspectiveCamera();
  cam.position.copy(from);
  cam.lookAt(to);
  return cam.quaternion.clone();
}

function makeMarker(): Group {
  const g = new Group();
  const mat = new MeshBasicMaterial({ color: '#2fb873', depthTest: false, transparent: true, opacity: 0.95 });
  const ring = new Mesh(new RingGeometry(0.18, 0.26, 40), mat);
  ring.rotation.x = -Math.PI / 2;
  const arrow = new Mesh(new ConeGeometry(0.12, 0.3, 3), new MeshBasicMaterial({ color: '#ff6a1a', depthTest: false }));
  arrow.rotation.x = -Math.PI / 2;
  arrow.position.set(0, 0.01, -0.42);
  g.add(ring, arrow);
  g.renderOrder = 10;
  ring.renderOrder = 10;
  arrow.renderOrder = 11;
  return g;
}

function materials(mesh: Mesh): Material[] {
  return Array.isArray(mesh.material) ? mesh.material : [mesh.material];
}

function disposeObject(root: Object3D): void {
  const textures = new Set<Texture>();
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    for (const m of materials(mesh)) {
      for (const v of Object.values(m)) if (v && (v as Texture).isTexture) textures.add(v as Texture);
      m.dispose();
    }
  });
  textures.forEach((t) => t.dispose());
}

function horizontalFov(cam: PerspectiveCamera): number {
  const v = (cam.fov * Math.PI) / 180;
  return (2 * Math.atan(Math.tan(v / 2) * cam.aspect) * 180) / Math.PI;
}

const zoneAsPoi = (z: Zone): Poi => zoneToPoi(z);

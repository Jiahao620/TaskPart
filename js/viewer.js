// TaskPart project page: the part viewer. One shared WebGL renderer draws every view on the page into its own 2D canvas,
// so the number of views is not bound by the browser's limit on WebGL contexts.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export const PALETTE = ['#5B8FF9', '#F6903D', '#EC7FB3', '#61C96B', '#F2CB3C', '#A78BEE', '#F0625D', '#36BFC2', '#C08A5A',
  '#8AD4F5', '#B4DC5A', '#D96FCF', '#7C8CF8', '#F4A9A0', '#4FB58A', '#E0B84E', '#9AA7B8', '#C96A4A'];
const DIM = new THREE.Color('#23262b');
const LIME = new THREE.Color('#c5f955');

const draco = new DRACOLoader();
draco.setDecoderPath(new URL('../vendor/draco/', import.meta.url).href);
const gltfLoader = new GLTFLoader();
gltfLoader.setDRACOLoader(draco);
const GLB = new Map();
export function loadGLB(url) {
  if (!GLB.has(url)) {
    GLB.set(url, new Promise((res, rej) => gltfLoader.load(url, res, undefined, rej)));
  }
  return GLB.get(url);
}

let STAGE = null;
class Stage {
  constructor() {
    this.canvas = document.createElement('canvas');
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    r.setPixelRatio(1);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.08;
    r.localClippingEnabled = true;
    const pm = new THREE.PMREMGenerator(r);
    this.env = pm.fromScene(new RoomEnvironment(), 0.035).texture;
    this.w = 0; this.h = 0;
    this.views = new Set();
    this.clock = new THREE.Clock();
    const tick = () => {
      const dt = Math.min(this.clock.getDelta(), 0.2);
      for (const v of this.views) v._tick(dt);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  draw(v) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * (v.o.supersample || 1);
    const w = Math.round(v.el.clientWidth * dpr), h = Math.round(v.el.clientHeight * dpr);
    if (!w || !h) return;
    if (w > this.w || h > this.h) {
      this.w = Math.max(w, this.w); this.h = Math.max(h, this.h);
      this.renderer.setSize(this.w, this.h, false);
    }
    const r = this.renderer;
    r.setViewport(0, 0, w, h); r.setScissor(0, 0, w, h); r.setScissorTest(true);
    r.setClearColor(0x000000, 0); r.clear();
    if (v.camera.aspect !== w / h) { v.camera.aspect = w / h; v._fit(); }
    r.render(v.scene, v.camera);
    const c = v.canvas;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    v.ctx.clearRect(0, 0, w, h);
    v.ctx.drawImage(this.canvas, 0, this.h - h, w, h, 0, 0, w, h);
  }
}
function stage() { return STAGE || (STAGE = new Stage()); }

let SHADOW_TEX = null;
function shadowTexture() {
  if (SHADOW_TEX) return SHADOW_TEX;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 8, 128, 128, 128);
  grd.addColorStop(0, 'rgba(0,0,0,0.42)'); grd.addColorStop(0.3, 'rgba(0,0,0,0.22)'); grd.addColorStop(0.62, 'rgba(0,0,0,0.05)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  SHADOW_TEX = new THREE.CanvasTexture(c);
  return SHADOW_TEX;
}

// the connected pieces of a part's mesh as geometries of their own: every region that carries at least `share` of the part's area
// (and `floor` area) becomes a piece; smaller scraps stay with the largest one
function splitPieces(ge, floor, share = 0.04, minTris = 24) {
  const pos = ge.attributes.position;
  let idx = ge.index ? ge.index.array : null;
  const nv = pos.count;
  if (!idx) return [ge];
  const parent = new Int32Array(nv);
  for (let i = 0; i < nv; i++) parent[i] = i;
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  for (let t = 0; t < idx.length; t += 3) {
    const a = find(idx[t]), b = find(idx[t + 1]); if (a !== b) parent[b] = a;
    const c = find(idx[t + 2]), a2 = find(a); if (a2 !== c) parent[c] = a2;
  }
  const area = new Map(), tris = new Map();
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  let total = 0;
  for (let t = 0; t < idx.length; t += 3) {
    A.fromBufferAttribute(pos, idx[t]); B.fromBufferAttribute(pos, idx[t + 1]); C.fromBufferAttribute(pos, idx[t + 2]);
    const ar = B.sub(A).cross(C.sub(A)).length() * 0.5, r = find(idx[t]);
    area.set(r, (area.get(r) || 0) + ar); tris.set(r, (tris.get(r) || 0) + 1); total += ar;
  }
  const roots = [...area.keys()].sort((x, y) => area.get(y) - area.get(x));
  if (roots.length < 2) return [ge];
  const keep = roots.filter((r, k) => k === 0 || (area.get(r) >= share * total && area.get(r) >= floor && tris.get(r) >= minTris));
  if (keep.length < 2) return [ge];
  const slot = new Map(keep.map((r, k) => [r, k]));
  const faces = keep.map(() => []);
  for (let t = 0; t < idx.length; t += 3) faces[slot.has(find(idx[t])) ? slot.get(find(idx[t])) : 0].push(idx[t], idx[t + 1], idx[t + 2]);
  return faces.map((f) => {
    const map = new Int32Array(nv).fill(-1); const P = []; const I = new Uint32Array(f.length);
    for (let k = 0; k < f.length; k++) {
      let m = map[f[k]];
      if (m < 0) { m = map[f[k]] = P.length / 3; P.push(pos.getX(f[k]), pos.getY(f[k]), pos.getZ(f[k])); }
      I[k] = m;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setIndex(new THREE.BufferAttribute(I, 1));
    return g;
  });
}

const ease = (cur, tgt, dt, k = 7) => {
  const d = tgt - cur;
  return Math.abs(d) < 1e-4 ? tgt : cur + d * (1 - Math.exp(-k * dt));
};

export class PartView extends EventTarget {
  constructor(el, o = {}) {
    super();
    this.el = el;
    this.o = Object.assign({ interactive: true, zoom: false, autoRotate: false, az: 24, elev: 10, fov: 26, shadow: true, pad: 1.1, fit: 'turn' }, o);
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'pv-canvas';
    el.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    const st = stage();
    this.scene = new THREE.Scene();
    this.scene.environment = st.env;
    this.camera = new THREE.PerspectiveCamera(this.o.fov, 1, 0.05, 200);
    const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(2.5, 4, 3.5); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xbfd4ff, 0.9); rim.position.set(-3, 2, -3); this.scene.add(rim);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x30343c, 0.55));
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.partsG = new THREE.Group(); this.inputG = new THREE.Group(); this.inputG.visible = false;
    this.root.add(this.partsG, this.inputG);
    this.partsPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e3);     // keeps y <= constant
    this.inputPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e3);      // keeps y >= -constant
    this.scan = new THREE.Group(); this.scan.visible = false; this.scene.add(this.scan);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.35, 64),
      new THREE.MeshBasicMaterial({ color: LIME, transparent: true, opacity: 0.10, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.33, 1.36, 96),
      new THREE.MeshBasicMaterial({ color: LIME, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
    disc.rotation.x = ring.rotation.x = -Math.PI / 2; this.scan.add(disc, ring);
    if (this.o.shadow) {
      this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 2.5),
        new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, toneMapped: false }));
      this.shadow.rotation.x = -Math.PI / 2; this.shadow.visible = false; this.scene.add(this.shadow);
    }
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true; this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false; this.controls.enableZoom = !!this.o.zoom;
    this.controls.rotateSpeed = 0.75; this.controls.autoRotate = !!this.o.autoRotate; this.controls.autoRotateSpeed = 1.1;
    this.controls.minPolarAngle = 0.25; this.controls.maxPolarAngle = Math.PI - 0.6;
    this.controls.enabled = !!this.o.interactive;
    if (!this.o.zoom) this.canvas.style.touchAction = 'pan-y';
    this.controls.addEventListener('change', () => { this.dirty = true; if (!this._following) this.dispatchEvent(new Event('camera')); });
    this.controls.addEventListener('start', () => { this.dragging = true; this.dispatchEvent(new Event('grab')); });
    this.controls.addEventListener('end', () => { this.dragging = false; });
    this.parts = []; this.joints = [];
    this.explode = 0; this.explodeT = 0; this.reveal = 1; this.revealT = 1; this.open = 0; this.openT = 0;
    this.hover = -1; this.visible = false; this.dirty = true; this.ready = false; this.radiusFit = 1;
    this._dist0 = 5; this._az0 = this.o.az; this._elev0 = this.o.elev;
    this._placeCamera();
    if (this.o.interactive) {
      this.ray = new THREE.Raycaster();
      this.canvas.addEventListener('pointermove', (e) => this._onMove(e));
      this.canvas.addEventListener('pointerleave', () => this.setHover(-1));
      this.canvas.addEventListener('click', (e) => { if (this.hover >= 0) this.dispatchEvent(new CustomEvent('pick', { detail: { index: this.hover } })); });
    }
    this.io = new IntersectionObserver((es) => { this.visible = es[0].isIntersecting; this.dirty = true; }, { rootMargin: '120px' });
    this.io.observe(el);
    this.ro = new ResizeObserver(() => { this.dirty = true; });
    this.ro.observe(el);
    st.views.add(this);
  }

  _placeCamera() {
    const az = this.o.az * Math.PI / 180, el = this.o.elev * Math.PI / 180;
    const d = this._dist0;
    this.controls.target.set(0, 0, 0);
    this.camera.position.set(d * Math.sin(az) * Math.cos(el), d * Math.sin(el), d * Math.cos(az) * Math.cos(el));
    this.controls.update();
  }

  _fit() {
    const tv = Math.tan(this.o.fov * Math.PI / 360), a = this.camera.aspect || 1, th = tv * a;
    const f = this.frame, tg = this.controls.target;
    let d;
    if (!f) d = 1 / Math.sin(Math.atan(Math.min(tv, th)));
    else if (this.o.fit === 'view') {
      const dir = this.camera.position.clone().sub(tg).normalize();
      const right = new THREE.Vector3(0, 1, 0).cross(dir).normalize(), up = dir.clone().cross(right);
      d = 0;
      for (let k = 0; k < 8; k++) {
        const c = new THREE.Vector3(k & 1 ? f.max.x : f.min.x, k & 2 ? f.max.y : f.min.y, k & 4 ? f.max.z : f.min.z).sub(tg);
        const z = c.dot(dir);
        d = Math.max(d, z + Math.abs(c.dot(up)) / tv, z + Math.abs(c.dot(right)) / th);
      }
    } else {
      const hy = Math.max(Math.abs(f.min.y - tg.y), Math.abs(f.max.y - tg.y));
      d = Math.max(f.rxy + hy / tv, f.rxy * Math.sqrt(1 + 1 / (th * th)));
    }
    d *= this.o.pad;
    const off = this.camera.position.clone().sub(tg).multiplyScalar(d / this._dist0);
    this._dist0 = d;
    this.camera.position.copy(tg).add(off);
    this.controls.minDistance = d * 0.35; this.controls.maxDistance = d * 1.8;
    this.camera.updateProjectionMatrix();
  }

  resetCamera() { this._placeCamera(); this.dirty = true; }

  dispose() {
    stage().views.delete(this); this.io.disconnect(); this.ro.disconnect(); this.controls.dispose();
    this._clear(); this.canvas.remove();
  }

  _clear() {
    for (const g of [this.partsG, this.inputG]) {
      g.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); } });
      g.clear();
    }
    this.parts = []; this.joints = []; this.inputLoaded = false; this.ready = false; this.hover = -1;
  }

  // base: folder of the case ('cases/<id>/'); meta: {parts:[names], joints:bool}
  async load(base, meta = {}, file = 'parts.glb') {
    const token = this._token = (this._token || 0) + 1;
    this.base = base; this.meta = meta;
    const az = meta.az != null ? meta.az : this._az0, elev = file === 'plate.glb' ? 30 : this._elev0;
    if (az !== this.o.az || elev !== this.o.elev) { this.o.az = az; this.o.elev = elev; this._placeCamera(); }
    const g = await loadGLB(base + file);
    if (token !== this._token) return false;
    this._clear();
    g.scene.updateMatrixWorld(true);
    const found = [];
    g.scene.traverse((o) => { if (o.isMesh) found.push(o); });
    const order = (meta.parts || []).map((p) => (typeof p === 'string' ? p : p.name));
    const nameOf = (o) => (o.userData && o.userData.name) || (o.parent && o.parent.userData && o.parent.userData.name) || o.name.replace(/_/g, ' ');
    const rank = (n) => { const i = order.indexOf(n); return i < 0 ? 1e6 : i; };
    found.sort((a, b) => rank(nameOf(a)) - rank(nameOf(b)));
    const box = new THREE.Box3();
    let geos = found.map((o) => { const ge = o.geometry.clone(); ge.applyMatrix4(o.matrixWorld); ge.computeBoundingBox(); box.union(ge.boundingBox); return ge; });
    this.onPlate = file === 'plate.glb';
    if (this.onPlate) {                                              // a print plate: its thin direction becomes up
      const sz = box.getSize(new THREE.Vector3());
      if (sz.z < Math.min(sz.x, sz.y) * 0.7) {
        const turn = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
        box.makeEmpty();
        geos.forEach((ge) => { ge.applyMatrix4(turn); ge.computeBoundingBox(); box.union(ge.boundingBox); });
      }
    }
    let names = found.map(nameOf);
    if (meta.pieces) {                                               // every connected region a piece of its own (no names shown)
      let total = 0;
      const A = new THREE.Vector3(), B = new THREE.Vector3(), C3 = new THREE.Vector3();
      for (const ge of geos) {
        const pos = ge.attributes.position, ix = ge.index && ge.index.array;
        if (!ix) continue;
        for (let t = 0; t < ix.length; t += 3) { A.fromBufferAttribute(pos, ix[t]); B.fromBufferAttribute(pos, ix[t + 1]); C3.fromBufferAttribute(pos, ix[t + 2]); total += B.sub(A).cross(C3.sub(A)).length() * 0.5; }
      }
      const out = [], on = [];
      const whole = new Set(Array.isArray(meta.nosplit) ? meta.nosplit : []);   // parts kept in one piece (set per case)
      geos.forEach((ge, i) => (whole.has(names[i]) ? [ge] : splitPieces(ge, total * 0.001)).forEach((g) => { g.computeBoundingBox(); out.push(g); on.push(names[i]); }));
      geos = out; names = on;
    }
    const c = box.getCenter(new THREE.Vector3());
    const r = box.getSize(new THREE.Vector3()).length() / 2 || 1;
    const mn = box.min.clone().sub(c).multiplyScalar(1 / r), mx = box.max.clone().sub(c).multiplyScalar(1 / r);
    this.frame = { c, r, ymin: mn.y, ymax: mx.y, min: mn, max: mx, rxy: Math.hypot(Math.max(-mn.x, mx.x), Math.max(-mn.z, mx.z)) };
    let big = 0, bigV = -1;
    geos.forEach((ge, i) => {
      ge.translate(-c.x, -c.y, -c.z); ge.scale(1 / r, 1 / r, 1 / r);
      ge.deleteAttribute('normal'); ge.computeVertexNormals(); ge.computeBoundingBox();
      const s = ge.boundingBox.getSize(new THREE.Vector3()); const vol = s.x * s.y + s.y * s.z + s.z * s.x;
      if (vol > bigV) { bigV = vol; big = i; }
    });
    const core = geos.length ? geos[big].boundingBox.getCenter(new THREE.Vector3()).multiplyScalar(0.6) : new THREE.Vector3();
    // in pieces mode the colours are dealt so that pieces next to each other differ
    const auto = [];
    if (meta.pieces) {
      const by = geos.map((ge, i) => i).sort((x, y) => geos[y].boundingBox.getSize(new THREE.Vector3()).lengthSq() - geos[x].boundingBox.getSize(new THREE.Vector3()).lengthSq());
      const grown = geos.map((ge) => ge.boundingBox.clone().expandByScalar(0.015));
      let off = 0;                                                   // each asset starts somewhere else in the palette
      for (const ch of String(base)) off = (off * 31 + ch.charCodeAt(0)) % 9973;
      off %= PALETTE.length;
      by.forEach((i, n) => {
        const used = new Set(by.slice(0, n).filter((j) => grown[i].intersectsBox(grown[j])).map((j) => auto[j]));
        let pick = (n + off) % PALETTE.length;
        for (let k = 0; k < PALETTE.length; k++) { const q = (n + off + k) % PALETTE.length; if (!used.has(q)) { pick = q; break; } }
        auto[i] = pick;
      });
    }
    geos.forEach((ge, i) => {
      const name = names[i];
      const fixed = meta.colorIndex && meta.colorIndex[name];
      const ci = meta.pieces ? auto[i] : (fixed != null ? fixed : (order.indexOf(name) >= 0 ? order.indexOf(name) : i));
      const base = new THREE.Color(PALETTE[ci % PALETTE.length]);
      const mat = new THREE.MeshStandardMaterial({ color: base.clone(), roughness: 0.6, metalness: 0.03, envMapIntensity: 0.9,
        side: THREE.DoubleSide, clippingPlanes: [this.partsPlane] });
      const m = new THREE.Mesh(ge, mat);
      m.matrixAutoUpdate = false;
      const ctr = ge.boundingBox.getCenter(new THREE.Vector3());
      const v = ctr.clone().sub(core); const len = v.length();
      const dir = (this.onPlate || i === big || len < 0.02) ? new THREE.Vector3() : v.clone().multiplyScalar((0.38 + 0.95 * len) / len);
      this.partsG.add(m);
      this.parts.push({ name, mesh: m, base, dir, center: ctr, hidden: false, color: '#' + base.getHexString() });
    });
    // how much the exploded layout outgrows the object: the content is scaled down by that much as it comes apart
    let rxy = 1e-6, hy = 1e-6;
    for (const p of this.parts) {
      const b = p.mesh.geometry.boundingBox;
      for (let k = 0; k < 8; k++) {
        const q = new THREE.Vector3(k & 1 ? b.max.x : b.min.x, k & 2 ? b.max.y : b.min.y, k & 4 ? b.max.z : b.min.z).add(p.dir);
        rxy = Math.max(rxy, Math.hypot(q.x, q.z)); hy = Math.max(hy, Math.abs(q.y));
      }
    }
    const f0 = this.frame;
    this.explodeK = Math.max(0.15, Math.max(rxy / f0.rxy, hy / Math.max(-f0.ymin, f0.ymax)) - 1);
    if (this.shadow) { this.shadow.position.y = this.frame.ymin - 0.012; this.shadow.visible = !this.onPlate; }
    if (this.onPlate && !this.grid) { this.grid = new THREE.GridHelper(2.6, 13, 0x4a4f59, 0x2c3037); this.scene.add(this.grid); }
    if (this.grid) { this.grid.visible = this.onPlate; this.grid.position.y = this.frame.ymin - 0.004; }
    this.controls.target.set(0, 0, 0);
    this._placeCamera(); this._fit(); this.controls.update();
    this.ready = true; this.dirty = true;
    this._apply();
    this.dispatchEvent(new Event('load'));
    return true;
  }

  async loadJoints(list) {
    const { c, r } = this.frame;
    const byName = new Map(this.parts.map((p, i) => [p.name, i]));
    this.joints = [];
    for (const j of list || []) {
      if (!byName.has(j.part)) continue;
      const big = Math.abs(j.upper || 0) >= Math.abs(j.lower || 0) ? (j.upper || 0) : (j.lower || 0);
      this.joints.push({ i: byName.get(j.part), parent: byName.has(j.parent) ? byName.get(j.parent) : -1, type: j.type,
        origin: new THREE.Vector3(...j.origin).sub(c).multiplyScalar(1 / r), axis: new THREE.Vector3(...j.axis).normalize(),
        full: j.type === 'prismatic' ? big / r : big });
    }
    this.dirty = true;
  }

  async loadInput() {
    if (this.inputLoaded || !this.base) return;
    this.inputLoaded = true;
    const token = this._token;
    const g = await loadGLB(this.base + 'input.glb');
    if (token !== this._token) return;
    const s = g.scene.clone(true);
    s.traverse((o) => {
      if (!o.isMesh) return;
      const src = Array.isArray(o.material) ? o.material : [o.material];
      const out = src.map((m) => { const k = m.clone(); k.clippingPlanes = [this.inputPlane]; k.envMapIntensity = 0.75; k.side = THREE.DoubleSide; return k; });
      o.material = Array.isArray(o.material) ? out : out[0];
    });
    const { c, r } = this.frame;
    const wrap = new THREE.Group();
    wrap.scale.setScalar(1 / r); wrap.position.set(-c.x / r, -c.y / r, -c.z / r); wrap.add(s);
    this.inputG.add(wrap);
    this.dirty = true;
  }

  setExplode(e, now = false) { this.explodeT = Math.max(0, Math.min(1, e)); if (now) this.explode = this.explodeT; this.dirty = true; }
  setOpen(t, now = false) { this.openT = Math.max(0, Math.min(1, t)); if (now) this.open = this.openT; this.dirty = true; }
  // 'parts' or 'input' (the textured input mesh), with a scan line between the two
  async setMode(mode, now = false) {
    if (mode === 'input') await this.loadInput();
    this.revealT = mode === 'input' ? 0 : 1;
    if (now) this.reveal = this.revealT;
    this.dirty = true;
  }
  get mode() { return this.revealT === 0 ? 'input' : 'parts'; }
  setAutoRotate(on) { this.controls.autoRotate = !!on; this.dirty = true; }
  togglePart(i) { const p = this.parts[i]; if (!p) return; p.hidden = !p.hidden; this.dirty = true; this._paint(); }
  showAll() { this.parts.forEach((p) => { p.hidden = false; }); this._paint(); this.dirty = true; }

  setHover(i) {
    if (i === this.hover) return;
    this.hover = i; this._paint(); this.dirty = true;
    this.dispatchEvent(new CustomEvent('hover', { detail: { index: i, name: i >= 0 ? this.parts[i].name : '' } }));
  }

  _paint() {
    this.parts.forEach((p, i) => {
      const m = p.mesh.material;
      p.mesh.visible = !p.hidden;
      if (this.hover < 0 || this.hover === i) { m.color.copy(p.base); m.emissive.copy(p.base).multiplyScalar(this.hover === i ? 0.16 : 0); }
      else { m.color.copy(p.base).lerp(DIM, 0.74); m.emissive.setScalar(0); }
    });
  }

  _onMove(e) {
    if (!this.ready || this.dragging || this.reveal < 0.99) return;
    const b = this.canvas.getBoundingClientRect();
    const p = new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
    this.ray.setFromCamera(p, this.camera);
    const hit = this.ray.intersectObjects(this.parts.filter((q) => !q.hidden).map((q) => q.mesh), false)[0];
    this.setHover(hit ? this.parts.findIndex((q) => q.mesh === hit.object) : -1);
    this.pointer = { x: e.clientX - b.left, y: e.clientY - b.top };
  }

  // copy another view's camera (used to keep a row of views turning together)
  follow(other) {
    this._following = true;
    this.camera.position.copy(other.camera.position).multiplyScalar(this._dist0 / other._dist0);
    this.controls.target.copy(other.controls.target);
    this.camera.lookAt(this.controls.target);
    this.controls.update();
    this._following = false; this.dirty = true;
  }

  _apply() {
    const e = this.explode;
    this.root.scale.setScalar(1 / (1 + (this.explodeK || 0.5) * e));
    const J = new Map(this.joints.map((j) => [j.i, j]));
    const mats = new Map();
    const jointMatrix = (i, depth = 0) => {
      if (mats.has(i)) return mats.get(i);
      const m = new THREE.Matrix4();
      const j = J.get(i);
      if (j && depth < 8) {
        if (j.parent >= 0) m.copy(jointMatrix(j.parent, depth + 1));
        const v = j.full * this.open;
        const local = new THREE.Matrix4();
        if (j.type === 'prismatic') local.makeTranslation(j.axis.x * v, j.axis.y * v, j.axis.z * v);
        else {
          local.makeTranslation(j.origin.x, j.origin.y, j.origin.z)
            .multiply(new THREE.Matrix4().makeRotationAxis(j.axis, v))
            .multiply(new THREE.Matrix4().makeTranslation(-j.origin.x, -j.origin.y, -j.origin.z));
        }
        m.multiply(local);
      }
      mats.set(i, m); return m;
    };
    this.parts.forEach((p, i) => {
      const t = new THREE.Matrix4().makeTranslation(p.dir.x * e, p.dir.y * e, p.dir.z * e);
      p.mesh.matrix.copy(t.multiply(jointMatrix(i)));
      p.mesh.matrixWorldNeedsUpdate = true;
    });
    const f = this.frame || { ymin: -1, ymax: 1 };
    const y = f.ymin - 0.03 + (f.ymax - f.ymin + 0.06) * this.reveal;
    const mid = this.reveal > 0.001 && this.reveal < 0.999;
    this.partsPlane.constant = this.reveal >= 0.999 ? 1e3 : y;
    this.inputPlane.constant = this.reveal <= 0.001 ? 1e3 : -y;
    this.partsG.visible = this.reveal > 0.001;
    this.inputG.visible = this.reveal < 0.999;
    this.scan.visible = mid; this.scan.position.y = y;
  }

  _tick(dt) {
    if (!this.visible) return;
    const e0 = this.explode, r0 = this.reveal, o0 = this.open;
    this.explode = ease(this.explode, this.explodeT, dt, 5.5);
    this.open = ease(this.open, this.openT, dt, 5.5);
    if (this.reveal !== this.revealT) {
      const step = dt / 1.25;
      this.reveal = this.revealT > this.reveal ? Math.min(this.revealT, this.reveal + step) : Math.max(this.revealT, this.reveal - step);
    }
    const moved = e0 !== this.explode || r0 !== this.reveal || o0 !== this.open;
    const turning = this.controls.update();
    if (!(moved || turning || this.dirty)) return;
    if (this.ready) this._apply();
    stage().draw(this);
    this.dirty = false;
    if (moved) this.dispatchEvent(new Event('state'));
  }

  // true when no animation is running (used by the poster tool)
  get settled() { return this.ready && this.explode === this.explodeT && this.reveal === this.revealT && this.open === this.openT; }
}

// keep a set of views turning together: dragging any of them turns all; the one last grabbed leads (and auto-rotates when `auto`)
export function linkViews(views, auto = false) {
  let leader = views[0];
  const lead = (v) => { leader = v; for (const w of views) w.setAutoRotate(auto && w === v); };
  lead(leader);
  for (const v of views) {
    v.addEventListener('grab', () => lead(v));
    v.addEventListener('camera', () => { if (v === leader) for (const w of views) if (w !== v) w.follow(v); });
  }
  return { setAuto(on) { auto = on; lead(leader); } };
}

import * as THREE from 'three';
import { STYLES, type HallStyle } from './hallStyle';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * 3D-модель кинозала для превью «Вид из зала».
 * Координаты в метрах: экран в z = 0, зрители сидят при z > 0 и смотрят в сторону −z, y — вверх.
 * Ряды стоят на ступенях (амфитеатр), на занятых местах сидят люди, экран светит на зал.
 */
export type HallSeat = { id: number; row: string; number: number; x: number; y: number; category: string };
export type Hall3D = { setSeat: (id: number | null) => void; setTaken: (ids: Set<number>) => void; resetLook: () => void; dispose: () => void };
type Opts = { style?: HallStyle; seats: HallSeat[]; poster?: string | null; accent?: string; accent2?: string; taken?: Set<number>; onReady?: () => void };

const SW = 0.6, ROW_P = 1.15, EYE = 1.12;

function rnd(n: number) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

export function createHall3D(host: HTMLElement, o: Opts): Hall3D {
  const T = o.style ?? STYLES.comfort, RAKE = T.rake, FIRST = T.first;
  const accent = new THREE.Color(o.accent || '#7C5CFF'), accent2 = new THREE.Color(o.accent2 || '#22D3EE');
  const seats = o.seats;
  const minX = Math.min(...seats.map((s) => s.x)), maxX = Math.max(...seats.map((s) => s.x));
  const minY = Math.min(...seats.map((s) => s.y)), maxY = Math.max(...seats.map((s) => s.y));
  const depth = (y: number) => FIRST + (y - minY) * ROW_P;
  const floor = (y: number) => (y - minY) * RAKE;
  const cxHall = ((minX + maxX) / 2) * SW;
  const hallW = (maxX - minX + 2) * SW;
  const xL = minX * SW - 1.5, xR = maxX * SW + 1.5;
  const zBack = depth(maxY) + 2.6, zFront = -0.35;
  const maxFl = floor(maxY), ceilY = maxFl + T.ceil;
  const scrW = Math.max(6, hallW * T.scrFactor), scrH = scrW / T.aspect, scrY0 = 0.95, scrYc = scrY0 + scrH / 2;

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = (o.style ?? STYLES.comfort).exposure;
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:pan-y;cursor:grab';
  host.appendChild(renderer.domElement);

  let raf = 0, dirty = true, disposed = false;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#05060b');
  scene.fog = new THREE.FogExp2('#05060b', 0.028);
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.05, 80);

  // ---------- материалы ----------
  const carpet = canvasTex(256, 256, (c) => {
    c.fillStyle = T.carpet; c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) { const v = 40 + Math.random() * 60; c.fillStyle = `rgba(${v + 50},${v * 0.5},${v + 40},0.5)`; c.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
  }, [10, 20]);
  const wallTex = canvasTex(256, 256, (c) => {
    const g = c.createLinearGradient(0, 0, 256, 0); g.addColorStop(0, T.wallA); g.addColorStop(0.5, T.wallB); g.addColorStop(1, T.wallA);
    c.fillStyle = g; c.fillRect(0, 0, 256, 256);
    for (let x = 0; x < 256; x += 32) { c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(x, 0, 3, 256); c.fillStyle = 'rgba(255,255,255,0.05)'; c.fillRect(x + 4, 0, 2, 256); }
  }, [10, 2]);
  const matCarpet = new THREE.MeshStandardMaterial({ map: carpet, roughness: 1 });
  const matWall = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95, color: T.wallTint });
  const matDark = new THREE.MeshStandardMaterial({ color: '#07080f', roughness: 1 });
  const fabric = canvasTex(128, 128, (c) => { c.fillStyle = '#808080'; c.fillRect(0, 0, 128, 128); for (let i = 0; i < 1800; i++) { const v = 90 + Math.random() * 90; c.fillStyle = `rgb(${v},${v},${v})`; c.fillRect(Math.random() * 128, Math.random() * 128, 2, 2); } }, [2, 2]);
  const matSeat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, bumpMap: fabric, bumpScale: 0.45 });
  const matSeatSofa = new THREE.MeshStandardMaterial({ color: '#b8892f', roughness: 0.8 });
  const matMetal = new THREE.MeshStandardMaterial({ color: '#1d1f2b', roughness: 0.8, metalness: 0.1 });
  const matStepLight = new THREE.MeshBasicMaterial({ color: '#ffb35c' });
  const matLed = new THREE.MeshBasicMaterial({ color: T.led ? new THREE.Color(T.led) : accent2 });

  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.receiveShadow = true; scene.add(b); return b;
  };

  // ---------- зал: пол, ступени, стены, потолок ----------
  box(xR - xL, 0.2, depth(minY) - zFront, matCarpet, cxHall, -0.1, (zFront + depth(minY)) / 2 - 0.1);   // пол перед первым рядом
  const ys = [...new Set(seats.map((s) => s.y))].sort((a, b) => a - b);
  ys.forEach((y, i) => {
    const z0 = i === 0 ? depth(y) - ROW_P / 2 : (depth(ys[i - 1]) + depth(y)) / 2, z1 = i === ys.length - 1 ? zBack : (depth(y) + depth(ys[i + 1])) / 2;
    const h = floor(y) + 0.2, w = xR - xL;
    const m = box(w, h, z1 - z0, matCarpet, cxHall, floor(y) - h / 2 + 0.0, (z0 + z1) / 2);
    m.position.y = floor(y) - h / 2;
    // подсветка ступени (как в реальных залах)
    box(w - 0.4, 0.025, 0.03, matStepLight, cxHall, floor(y) - 0.02, z0 + 0.02);
  });
  const hh = ceilY + 0.5;
  const sideWall = (x: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(zBack - zFront, hh), matWall); m.rotation.y = x < cxHall ? Math.PI / 2 : -Math.PI / 2; m.position.set(x, hh / 2 - 0.5, (zFront + zBack) / 2); scene.add(m); };
  sideWall(xL); sideWall(xR);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(xR - xL, hh), matWall); back.rotation.y = Math.PI; back.position.set(cxHall, hh / 2 - 0.5, zBack); scene.add(back);
  const front = new THREE.Mesh(new THREE.PlaneGeometry(xR - xL, hh), matDark); front.position.set(cxHall, hh / 2 - 0.5, zFront); scene.add(front);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(xR - xL, zBack - zFront), matDark); ceil.rotation.x = Math.PI / 2; ceil.position.set(cxHall, ceilY, (zFront + zBack) / 2); scene.add(ceil);
  // светодиодные линии вдоль потолка и пола у стен
  for (const x of [xL + 0.03, xR - 0.03]) { box(0.04, 0.05, zBack - zFront, matLed, x, ceilY - 0.4, (zFront + zBack) / 2); }
  for (const x of [xL + 0.05, xR - 0.05]) { const m = box(0.05, 0.04, zBack - zFront, matStepLight, x, 0.0, (zFront + zBack) / 2); m.position.y = 0.25; }
  // световые панели на потолке
  const matSpot = new THREE.MeshBasicMaterial({ color: '#ffd9a0' });
  for (let z = 2; z < zBack; z += 2.6) for (const x of [xL + 1.4, cxHall, xR - 1.4]) { const m = new THREE.Mesh(new THREE.CircleGeometry(0.07, 12), matSpot); m.rotation.x = Math.PI / 2; m.position.set(x, ceilY - 0.01, z); scene.add(m); }
  // шторы по бокам от экрана
  for (const sgn of [-1, 1]) {
    const cur = new THREE.Mesh(new THREE.BoxGeometry(1.1, ceilY, 0.3), new THREE.MeshStandardMaterial({ color: T.curtain, roughness: 1 }));
    cur.position.set(cxHall + sgn * (scrW / 2 + 0.75), ceilY / 2, zFront + 0.25); scene.add(cur);
  }
  // проекторное окно и луч
  box(0.9, 0.5, 0.1, matDark, cxHall, ceilY - 1.1, zBack - 0.05);
  const P0 = new THREE.Vector3(cxHall, ceilY - 1.1, zBack - 0.1), S0 = new THREE.Vector3(cxHall, scrYc, 0.05);
  const beamGeo = new THREE.ConeGeometry(1, P0.distanceTo(S0), 4, 1, true); beamGeo.rotateY(Math.PI / 4); beamGeo.scale(scrW / 2 * Math.SQRT2, 1, scrH / 2 * Math.SQRT2);
  const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: '#cfe3ff', transparent: true, opacity: 0.012, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  beam.position.copy(P0).add(S0).multiplyScalar(0.5); beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), P0.clone().sub(S0).normalize()); scene.add(beam);


  // настенные бра, указатели выхода, пыль в луче проектора
  const matSconce = new THREE.MeshBasicMaterial({ color: '#ffd7a0' });
  for (let z = 3; z < zBack - 1; z += 3.2) for (const sgn of [-1, 1]) {
    const x = sgn < 0 ? xL + 0.06 : xR - 0.06, y = floor(Math.min(maxY, minY + z / ROW_P)) + 1.9;
    box(0.06, 0.34, 0.14, matSconce, x, y, z);
    const l = new THREE.PointLight(T.warm, 1.2, 4.5, 2); l.position.set(x + sgn * -0.35, y, z); scene.add(l);
  }
  const matExit = new THREE.MeshBasicMaterial({ color: '#2cff7a' });
  for (const x of [xL + 0.07, xR - 0.07]) box(0.04, 0.22, 0.5, matExit, x, maxFl + 2.6, zBack - 0.8);
  const DUST = 220, dg = new THREE.BufferGeometry(), dp = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) { const t = Math.random(), pt = new THREE.Vector3().lerpVectors(P0, S0, t); const sp = t * 0.5 + 0.05; dp[i * 3] = pt.x + (Math.random() - 0.5) * scrW * sp; dp[i * 3 + 1] = pt.y + (Math.random() - 0.5) * scrH * sp; dp[i * 3 + 2] = pt.z; }
  dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
  scene.add(new THREE.Points(dg, new THREE.PointsMaterial({ color: '#dfeaff', size: 0.02, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false })));

  // ---------- экран ----------
  const scrMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
  const scrGeo = new THREE.PlaneGeometry(scrW, scrH, 24, 1);
  const pos = scrGeo.attributes.position; for (let i = 0; i < pos.count; i++) { const x = pos.getX(i); pos.setZ(i, T.sag * (x / (scrW / 2)) ** 2); }  // лёгкий изгиб
  scrGeo.computeVertexNormals();
  const screen = new THREE.Mesh(scrGeo, scrMat); screen.position.set(cxHall, scrYc, 0.02); scene.add(screen);
  const scrFrame = new THREE.Mesh(new THREE.PlaneGeometry(scrW + 0.5, scrH + 0.5), matDark); scrFrame.position.set(cxHall, scrYc, -0.05); scene.add(scrFrame);
  const screenLight = new THREE.SpotLight('#9fb8ff', 900, 40, Math.PI / 2.6, 0.9, 1.6);
  screenLight.castShadow = true; screenLight.shadow.mapSize.set(2048, 2048); screenLight.shadow.bias = -0.0004; screenLight.shadow.normalBias = 0.03; screenLight.shadow.radius = 5; screenLight.shadow.camera.near = 0.5; screenLight.shadow.camera.far = zBack + 4;
  screenLight.position.set(cxHall, scrYc, 1.2); screenLight.target.position.set(cxHall, 1.2, zBack); scene.add(screenLight, screenLight.target);
  const fill = new THREE.PointLight(T.warm, 18, 14, 1.8); fill.position.set(cxHall, ceilY - 0.6, zBack * 0.55); scene.add(fill);
  scene.add(new THREE.AmbientLight(T.ambient, 1.6));
  scene.add(new THREE.HemisphereLight('#8a92e0', '#3a1c40', 1.0));

  function paintScreen(img?: HTMLImageElement) {
    const W = 1400, H = Math.round(W / 2.2);
    const t = canvasTex(W, H, (c) => {
      const g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#' + accent.getHexString()); g.addColorStop(1, '#' + accent2.getHexString()); c.fillStyle = g; c.fillRect(0, 0, W, H);
      if (img) {
        const r = Math.max(W / img.width, H / img.height);
        try { (c as any).filter = 'blur(28px) brightness(0.9)'; } catch { /* ignore */ }
        c.drawImage(img, (W - img.width * r) / 2, (H - img.height * r) / 2, img.width * r, img.height * r);
        (c as any).filter = 'none';
        const h2 = H * 0.96, w2 = img.width * (h2 / img.height);
        c.drawImage(img, (W - w2) / 2, (H - h2) / 2, w2, h2);
        const v = c.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, W * 0.62); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.55)'); c.fillStyle = v; c.fillRect(0, 0, W, H);
      }
    });
    scrMat.map = t; scrMat.needsUpdate = true;
    if (img) { // цвет подсветки зала — по средней окраске афиши
      const s = document.createElement('canvas'); s.width = s.height = 8; const sc = s.getContext('2d')!; sc.drawImage(img, 0, 0, 8, 8); const d = sc.getImageData(0, 0, 8, 8).data;
      let r = 0, g = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; } const n = d.length / 4;
      const col = new THREE.Color(r / n / 255, g / n / 255, b / n / 255); col.lerp(new THREE.Color('#b9c8ff'), 0.45); screenLight.color.copy(col);
    }
    request();
  }
  paintScreen();
  if (o.poster) { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => paintScreen(im); im.src = o.poster; }

  // ---------- кресла и зрители ----------
  const n = seats.length;
  const iBack = new THREE.InstancedMesh(new RoundedBoxGeometry(1, 1, 1, 3, 0.22), matSeat, n);
  const iCush = new THREE.InstancedMesh(new RoundedBoxGeometry(1, 1, 1, 3, 0.3), matSeat, n);
  const iArm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), matMetal, n * 2);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  const set = (im: THREE.InstancedMesh, i: number, x: number, y: number, z: number, w: number, h: number, d: number) => { p.set(x, y, z); sc.set(w, h, d); m4.compose(p, q, sc); im.setMatrixAt(i, m4); };
  const seatPos = new Map<number, THREE.Vector3>();
  seats.forEach((s, i) => {
    const sofa = s.category === 'sofa', w = sofa ? 1.15 : 0.52, x = s.x * SW, z = depth(s.y), fl = floor(s.y);
    seatPos.set(s.id, new THREE.Vector3(x, fl, z));
    set(iBack, i, x, fl + 0.66, z + 0.27, w, 0.58, 0.16);
    set(iCush, i, x, fl + 0.36, z, w, 0.16, 0.52);
    set(iArm, i * 2, x - w / 2 - 0.03, fl + 0.56, z + 0.02, 0.06, 0.06, 0.5);
    set(iArm, i * 2 + 1, x + w / 2 + 0.03, fl + 0.56, z + 0.02, 0.06, 0.06, 0.5);
    const col = new THREE.Color(sofa ? T.sofa : s.category === 'vip' ? T.vip : T.seat); iBack.setColorAt(i, col); iCush.setColorAt(i, col);
  });
  iBack.material = matSeat; iCush.material = matSeat;
  for (const im of [iBack, iCush, iArm]) { im.castShadow = true; im.receiveShadow = true; }
  scene.add(iBack, iCush, iArm);
  const sofaMask = seats.map((s) => s.category === 'sofa');
  void matSeatSofa; void sofaMask;

  const headG = new THREE.SphereGeometry(0.125, 18, 14), bodyG = new THREE.SphereGeometry(0.5, 12, 8);
  const heads = new THREE.InstancedMesh(headG, new THREE.MeshStandardMaterial({ roughness: 0.9 }), n * 2);
  const bodies = new THREE.InstancedMesh(bodyG, new THREE.MeshStandardMaterial({ roughness: 0.9 }), n * 2);
  heads.castShadow = bodies.castShadow = true; heads.receiveShadow = bodies.receiveShadow = true;
  scene.add(heads, bodies);
  const glasses = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.132, 0.132, 0.035, 16, 1, true), new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.4, side: THREE.DoubleSide }), n * 2); glasses.visible = T.glasses; scene.add(glasses);
  const HAIR = ['#0d0a08', '#1b130d', '#2e1d12', '#4a3320', '#7a5a3a', '#b8a07a', '#8a8a90', '#c9c9cf'];
  const TOPS = ['#2a3a5c', '#5c2a2a', '#2a5c46', '#3d3d46', '#6a5a2a', '#5c2a52', '#222', '#4a4f6a'];
  let ownId: number | null = null, takenSet = o.taken ?? new Set<number>();
  function placePeople() {
    let k = 0; const col = new THREE.Color();
    seats.forEach((s, i) => {
      if (!takenSet.has(s.id) || s.id === ownId) return;
      const base = seatPos.get(s.id)!, sofa = s.category === 'sofa';
      for (let j = 0; j < (sofa ? 2 : 1); j++) {
        const r = rnd(s.id * 3 + j), r2 = rnd(s.id * 7 + j + 1);
        const x = base.x + (sofa ? (j ? 0.27 : -0.27) : 0) + (r - 0.5) * 0.06, hy = base.y + 1.1 + (r2 - 0.5) * 0.1, z = base.z + 0.12 + (rnd(s.id + 9) - 0.5) * 0.06;
        const kid = rnd(s.id * 5) > 0.93; const hs = kid ? 0.75 : 0.92 + r2 * 0.25;
        p.set(x, hy - (kid ? 0.2 : 0), z); sc.set(hs, hs * (1.05 + r * 0.1), hs); m4.compose(p, q, sc); heads.setMatrixAt(k, m4); if (T.glasses) { p.y += 0.01; sc.set(hs, 1, hs); m4.compose(p, q, sc); glasses.setMatrixAt(k, m4); }
        col.set(HAIR[Math.floor(rnd(s.id * 11 + j) * HAIR.length)]); heads.setColorAt(k, col);
        p.set(x, base.y + 0.93 - (kid ? 0.2 : 0), z + 0.08); sc.set(0.5, 0.22, 0.22); m4.compose(p, q, sc); bodies.setMatrixAt(k, m4);
        col.set(TOPS[Math.floor(rnd(s.id * 13 + j) * TOPS.length)]); bodies.setColorAt(k, col);
        k++;
      }
      void i;
    });
    heads.count = k; bodies.count = k; glasses.count = k; glasses.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = bodies.instanceMatrix.needsUpdate = true;
    if (heads.instanceColor) heads.instanceColor.needsUpdate = true; if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
    request();
  }
  placePeople();

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { samples: 4, type: THREE.HalfFloatType }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(640, 360), 0.4, 0.6, 0.92); composer.addPass(bloom); composer.addPass(new OutputPass());

  // ---------- камера: плавный переезд + осмотр мышью/пальцем ----------
  const eyeFrom = new THREE.Vector3(), eyeTo = new THREE.Vector3(), eye = new THREE.Vector3();
  let t0 = 0, dur = 0, yaw = 0, pitch = 0, tYaw = 0, tPitch = 0;
  const target = new THREE.Vector3(cxHall, scrYc, 0);
  const look = new THREE.Vector3();
  function applyCamera() {
    camera.position.copy(eye);
    const dir = new THREE.Vector3().subVectors(target, eye).normalize();
    const base = Math.atan2(dir.x, -dir.z), bp = Math.asin(dir.y);
    const a = base + yaw, b = bp + pitch;
    look.set(eye.x + Math.sin(a) * Math.cos(b), eye.y + Math.sin(b), eye.z - Math.cos(a) * Math.cos(b));
    camera.lookAt(look);
  }
  function request() { dirty = true; if (!raf && !disposed) raf = requestAnimationFrame(frame); }
  function frame(now: number) {
    raf = 0; if (disposed) return;
    let moving = false;
    if (dur > 0) { const k = Math.min(1, (now - t0) / dur), e = k * k * (3 - 2 * k); eye.lerpVectors(eyeFrom, eyeTo, e); if (k < 1) moving = true; else dur = 0; }
    if (Math.abs(tYaw - yaw) > 1e-3 || Math.abs(tPitch - pitch) > 1e-3) { yaw += (tYaw - yaw) * 0.25; pitch += (tPitch - pitch) * 0.25; moving = true; } else { yaw = tYaw; pitch = tPitch; }
    applyCamera(); composer.render(); dirty = false;
    if (moving) raf = requestAnimationFrame(frame);
  }

  let seatId: number | null = null;
  function setSeat(id: number | null) {
    const s = seats.find((x) => x.id === id); if (!s) return;
    if (seatId === id) return; seatId = id; ownId = id; placePeople();
    const b = seatPos.get(s.id)!; eyeTo.set(b.x, b.y + EYE, b.z + 0.02);
    const first = eye.lengthSq() === 0;
    if (first) { eye.copy(eyeTo); dur = 0; } else { eyeFrom.copy(eye); t0 = performance.now(); dur = 450; }
    target.set(cxHall + (b.x - cxHall) * 0.0, scrYc, 0);
    request();
  }

  // управление: тянем — осматриваемся
  const el = renderer.domElement; let drag = false, lx = 0, ly = 0;
  const down = (e: PointerEvent) => { drag = true; lx = e.clientX; ly = e.clientY; el.setPointerCapture(e.pointerId); el.style.cursor = 'grabbing'; };
  const move = (e: PointerEvent) => {
    if (!drag) return; const k = 0.0045 * (camera.fov / 62);
    tYaw = Math.max(-1.25, Math.min(1.25, tYaw - (e.clientX - lx) * k)); tPitch = Math.max(-0.5, Math.min(0.5, tPitch + (e.clientY - ly) * k)); lx = e.clientX; ly = e.clientY; request();
  };
  const up = () => { drag = false; el.style.cursor = 'grab'; };
  const reset = () => { tYaw = 0; tPitch = 0; request(); };
  el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('dblclick', reset);

  const ro = new ResizeObserver(() => {
    const w = host.clientWidth || 640, h = host.clientHeight || 360; renderer.setSize(w, h, false); composer.setSize(w, h); composer.setPixelRatio(renderer.getPixelRatio()); camera.aspect = w / h; camera.fov = w / h < 1.2 ? 78 : 62; camera.updateProjectionMatrix(); request();
  });
  ro.observe(host);

  return {
    setSeat, resetLook: reset,
    setTaken(ids) { takenSet = ids; placePeople(); },
    dispose() {
      disposed = true; cancelAnimationFrame(raf); ro.disconnect();
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); el.removeEventListener('dblclick', reset);
      scene.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); const mat = m.material as THREE.Material | THREE.Material[] | undefined; if (mat) (Array.isArray(mat) ? mat : [mat]).forEach((x) => { (x as THREE.MeshBasicMaterial).map?.dispose(); x.dispose(); }); });
      composer.dispose(); renderer.dispose(); renderer.domElement.remove();
    },
  };
}

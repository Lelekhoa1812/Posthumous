"use client";

import { Canvas, useFrame, useThree, type RootState } from "@react-three/fiber";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import * as THREE from "three";

export type LanternSceneHandle = { release: (name: string) => void };

type Lantern = {
  pos: THREE.Vector3;
  speed: number;
  seed: number;
  water: boolean;
  scale: number;
  top: number;
};

type Released = { pos: THREE.Vector3; born: number; label: HTMLSpanElement | null; name: string; baseY: number };

const SKY_RADIUS = 80;
const MAX_RELEASED = 6;
const FOV = 46;
const CAMERA_Z = 9;
const RELEASE_Z = -1.5;

const skyVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const skyFragment = /* glsl */ `
uniform float uTime;
uniform vec3 uMoon;
varying vec3 vDir;
float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
void main() {
  vec3 dir = normalize(vDir);
  float h = dir.y;
  vec3 top = vec3(0.043, 0.036, 0.094);
  vec3 mid = vec3(0.137, 0.105, 0.231);
  vec3 low = vec3(0.420, 0.243, 0.318);
  vec3 glow = vec3(0.98, 0.66, 0.36);
  vec3 col = mix(low, mid, smoothstep(-0.02, 0.18, h));
  col = mix(col, top, smoothstep(0.18, 0.8, h));
  float horizon = exp(-abs(h) * 11.0) * (0.5 + 0.5 * smoothstep(1.0, 0.0, abs(dir.x - 0.25)));
  col += glow * horizon * 0.5;
  float m = max(dot(dir, uMoon), 0.0);
  float disc = smoothstep(0.9992, 0.9997, m);
  float halo = pow(m, 48.0) * 0.22;
  col = mix(col, vec3(1.0, 0.91, 0.78), disc * 0.72);
  col += vec3(1.0, 0.91, 0.78) * halo;
  vec3 grid = dir * 340.0;
  vec3 cell = floor(grid);
  float round = smoothstep(0.5, 0.12, length(fract(grid) - 0.5));
  float star = step(0.9965, hash(cell)) * smoothstep(0.08, 0.5, h) * round * (1.0 - disc);
  float twinkle = 0.55 + 0.45 * sin(uTime * (0.6 + hash(cell + 3.0) * 1.8) + hash(cell) * 40.0);
  col += vec3(1.0, 0.94, 0.84) * star * twinkle * 0.85;
  gl_FragColor = vec4(col, 1.0);
}`;

const waterVertex = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const waterFragment = /* glsl */ `
uniform float uTime;
uniform vec3 uCam;
uniform vec3 uMoon;
varying vec3 vWorld;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
void main() {
  vec2 p = vWorld.xz;
  float n = noise(p * vec2(0.32, 0.7) + vec2(uTime * 0.05, uTime * 0.02)) * 0.65
          + noise(p * vec2(0.55, 1.05) - vec2(uTime * 0.07, uTime * 0.015)) * 0.35;
  vec3 view = normalize(vWorld - uCam);
  float fres = pow(1.0 - max(dot(-view, vec3(0.0, 1.0, 0.0)), 0.0), 3.0);
  float dist = length(p - uCam.xz);
  vec3 deep = vec3(0.04, 0.034, 0.078);
  vec3 sky = vec3(0.22, 0.15, 0.24);
  vec3 col = mix(deep, sky, fres * 0.45 + n * 0.04);
  vec2 moonXZ = normalize(uMoon.xz);
  vec2 fromCam = vWorld.xz - uCam.xz;
  float along = dot(fromCam, moonXZ);
  float lateral = abs(dot(fromCam, vec2(-moonXZ.y, moonXZ.x)));
  float width = 0.04 + max(along, 0.0) * 0.016;
  float column = exp(-lateral / max(width, 0.04)) * smoothstep(0.0, 1.6, along);
  float gaps = smoothstep(0.4, 0.74, noise(vec2(along * 0.22, 2.4)));
  float spark = smoothstep(0.58, 0.9, noise(vec2(along * 0.55, uTime * 0.1)));
  col += vec3(0.98, 0.92, 0.78) * column * gaps * (0.55 + spark * 0.7);
  float haze = smoothstep(22.0, 62.0, dist);
  col = mix(col, vec3(0.48, 0.32, 0.38), haze * 0.75);
  float alpha = mix(mix(0.8, 0.95, fres), 1.0, haze);
  gl_FragColor = vec4(col, alpha);
}`;

const lanternVertex = /* glsl */ `
attribute float aSeed;
attribute float aGlow;
uniform float uTime;
varying vec2 vUv;
varying float vFlicker;
varying float vGlow;
void main() {
  vUv = uv;
  vGlow = aGlow;
  vFlicker = 0.82 + 0.18 * sin(uTime * (7.0 + aSeed * 5.0) + aSeed * 30.0) * sin(uTime * 3.1 + aSeed * 11.0);
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;

const lanternFragment = /* glsl */ `
varying vec2 vUv;
varying float vFlicker;
varying float vGlow;
void main() {
  float ribs = 1.0 - 0.22 * abs(sin(vUv.x * 3.14159 * 16.0));
  float rim = smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.94, vUv.y);
  float heat = pow(1.0 - vUv.y, 1.35);
  vec3 paper = mix(vec3(0.72, 0.28, 0.1), vec3(1.0, 0.84, 0.52), heat);
  vec3 col = paper * ribs * (0.62 + 0.7 * heat) * vFlicker;
  gl_FragColor = vec4(col, vGlow * rim);
}`;

const glowVertex = /* glsl */ `
attribute float aSeed;
attribute float aGlow;
uniform float uTime;
uniform float uStretch;
varying vec2 vUv;
varying float vAlpha;
void main() {
  vUv = uv;
  vec3 center = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float s = length(instanceMatrix[0].xyz);
  vec4 mv = modelViewMatrix * vec4(center, 1.0);
  float wobble = uStretch > 1.0 ? sin(uTime * 2.0 + aSeed * 20.0 + position.y * 6.0) * 0.12 : 0.0;
  mv.xy += vec2(position.x * s + wobble * s, position.y * s * uStretch);
  vAlpha = aGlow * (0.8 + 0.2 * sin(uTime * (6.0 + aSeed * 4.0) + aSeed * 17.0));
  gl_Position = projectionMatrix * mv;
}`;

const glowFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
varying vec2 vUv;
varying float vAlpha;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float core = pow(max(1.0 - d, 0.0), 2.4);
  gl_FragColor = vec4(uColor * core * uIntensity * vAlpha, 1.0);
}`;

/** Paper body: narrow foot, full belly, mouth tucked in. Eight profile points, height 0.72. */
function lanternGeometry() {
  const radii = [0.05, 0.14, 0.22, 0.23, 0.18, 0.11, 0.06, 0.05];
  const height = 0.72;
  const points = radii.map((radius, index) => new THREE.Vector2(radius, (index / (radii.length - 1)) * height));
  return new THREE.LatheGeometry(points, 28);
}

function ringGeometry(radius: number, tube: number, y: number) {
  const ring = new THREE.TorusGeometry(radius, tube, 8, 28);
  ring.rotateX(Math.PI / 2);
  ring.translate(0, y, 0);
  return ring;
}

/** Half the visible width at a depth, so lanterns fill the frame at any aspect ratio. */
function halfWidth(z: number, aspect: number) {
  return Math.tan(((FOV / 2) * Math.PI) / 180) * aspect * (CAMERA_Z - z);
}

function makeLantern(i: number, aspect: number, scatter: boolean): Lantern {
  const seed = (i * 0.618034) % 1;
  const water = i % 3 === 0;
  const z = water ? -1 - Math.pow(Math.random(), 0.8) * 26 : -6 - Math.pow(Math.random(), 0.65) * 40;
  const top = 5 + -z * 0.42;
  return {
    pos: new THREE.Vector3((Math.random() * 2 - 1) * halfWidth(z, aspect) * 1.1, water ? 0.02 : scatter ? Math.random() * top : -0.3, z),
    speed: water ? 0.04 + Math.random() * 0.06 : 0.1 + Math.random() * 0.14,
    seed,
    water,
    scale: water ? 0.42 + Math.random() * 0.14 : 0.8 + Math.random() * 0.45,
    top,
  };
}

function makeMaterials() {
  const time = { value: 0 };
  const moon = { value: new THREE.Vector3(0.42, 0.3, -1).normalize() };
  const cam = { value: new THREE.Vector3() };
  const sky = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uMoon: moon },
    vertexShader: skyVertex,
    fragmentShader: skyFragment,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const water = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uCam: cam, uMoon: moon },
    vertexShader: waterVertex,
    fragmentShader: waterFragment,
    transparent: true,
    depthWrite: false,
  });
  const lantern = new THREE.ShaderMaterial({
    uniforms: { uTime: time },
    vertexShader: lanternVertex,
    fragmentShader: lanternFragment,
    side: THREE.DoubleSide,
    transparent: true,
  });
  const glowMat = (stretch: number, intensity: number, color: THREE.Color) =>
    new THREE.ShaderMaterial({
      uniforms: { uTime: time, uStretch: { value: stretch }, uColor: { value: color }, uIntensity: { value: intensity } },
      vertexShader: glowVertex,
      fragmentShader: glowFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
  const ring = new THREE.MeshBasicMaterial({ color: new THREE.Color("#3a2a1c") });
  return {
    time,
    moon,
    cam,
    sky,
    water,
    lantern,
    glow: glowMat(1, 0.42, new THREE.Color(1.0, 0.62, 0.28)),
    mirrorGlow: glowMat(2.4, 0.38, new THREE.Color(1.0, 0.62, 0.28)),
    flame: glowMat(1.15, 1.7, new THREE.Color(1.0, 0.78, 0.42)),
    ring,
  };
}

function makeGeometry(total: number) {
  const lantern = lanternGeometry();
  const rim = ringGeometry(0.062, 0.013, 0.7);
  const foot = ringGeometry(0.078, 0.015, 0.02);
  const plane = new THREE.PlaneGeometry(1, 1);
  const flame = new THREE.PlaneGeometry(1, 1);
  const mirrorPlane = new THREE.PlaneGeometry(1, 1);
  const seeds = new Float32Array(total).map((_, i) => (i * 0.618034) % 1);
  for (const g of [lantern, plane, flame, mirrorPlane]) {
    g.setAttribute("aSeed", new THREE.InstancedBufferAttribute(new Float32Array(seeds), 1));
    g.setAttribute("aGlow", new THREE.InstancedBufferAttribute(new Float32Array(total).fill(1), 1));
  }
  return { lantern, plane, flame, mirrorPlane, rim, foot };
}

type Meshes = {
  body: THREE.InstancedMesh;
  rim: THREE.InstancedMesh;
  foot: THREE.InstancedMesh;
  glow: THREE.InstancedMesh;
  flame: THREE.InstancedMesh;
  mirror: THREE.InstancedMesh;
};

/** All mutable scene state. The frame loop and the DOM handlers talk to it through methods. */
class LanternSim {
  readonly count: number;
  readonly total: number;
  readonly mats = makeMaterials();
  readonly geo: ReturnType<typeof makeGeometry>;
  private lanterns: Lantern[] = [];
  private released: (Released | undefined)[] = [];
  private pointer = { x: 0, y: 0, wind: 0 };
  private aspect = 1.6;
  private now = 0;
  private viewCam: THREE.Camera | null = null;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly e = new THREE.Euler();

  constructor(count: number) {
    this.count = count;
    this.total = count + MAX_RELEASED;
    this.geo = makeGeometry(this.total);
  }

  resize(aspect: number) {
    this.aspect = aspect;
    if (this.lanterns.length === 0) this.lanterns = Array.from({ length: this.count }, (_, i) => makeLantern(i, aspect, true));
    const across = Math.min(0.42, Math.tan(((FOV / 2) * Math.PI) / 180) * aspect * 0.6);
    this.mats.moon.value.set(across, aspect < 1 ? 0.36 : 0.3, -1).normalize();
  }

  point(x: number, y: number) {
    this.pointer.x = x;
    this.pointer.y = y;
  }

  /** `at` is the horizontal position in the frame from -1 to 1; omitted, the lantern rises right of the copy. */
  release(name: string, at: number | undefined, labels: HTMLElement | null) {
    const half = halfWidth(RELEASE_Z, this.aspect);
    const releasedScale = 1.65;
    let x = at === undefined ? half * 0.42 : at * half;
    let y = 0.85;
    if (this.aspect < 1.05 && this.viewCam) {
      const mouthNdcY = this.aspect < 0.6 ? 0.64 : 0.44;
      this.v.set(at === undefined ? -0.02 : at * 0.55, mouthNdcY, 0.25);
      this.v.unproject(this.viewCam);
      this.p.copy(this.v).sub(this.viewCam.position);
      if (this.p.z < -0.05) {
        const travel = (RELEASE_Z - this.viewCam.position.z) / this.p.z;
        x = this.viewCam.position.x + this.p.x * travel;
        const mouthY = this.viewCam.position.y + this.p.y * travel;
        y = mouthY - 0.72 * releasedScale;
      }
    }
    let slot = this.released.findIndex((r) => !r);
    if (slot === -1) slot = this.released.length < MAX_RELEASED ? this.released.length : 0;
    this.released[slot]?.label?.remove();
    let label: HTMLSpanElement | null = null;
    if (name && labels) {
      label = document.createElement("span");
      label.className = "lantern-label";
      label.textContent = name;
      label.setAttribute("aria-hidden", "true");
      labels.appendChild(label);
    }
    this.released[slot] = { pos: new THREE.Vector3(x, y, RELEASE_Z), born: this.now, label, name, baseY: y };
  }

  dispose() {
    Object.values(this.geo).forEach((g) => g.dispose());
    [this.mats.sky, this.mats.water, this.mats.lantern, this.mats.glow, this.mats.mirrorGlow, this.mats.flame, this.mats.ring].forEach((m) => m.dispose());
    this.released.forEach((r) => r?.label?.remove());
  }

  private place(meshes: Meshes, i: number, pos: THREE.Vector3, scale: number, sway: number, glowAmount: number) {
    const { m, q, s, p, e } = this;
    e.set(Math.sin(sway) * 0.08, sway * 0.3, Math.cos(sway * 0.7) * 0.06);
    q.setFromEuler(e);
    s.setScalar(scale);
    m.compose(pos, q, s);
    meshes.body.setMatrixAt(i, m);
    meshes.rim.setMatrixAt(i, m);
    meshes.foot.setMatrixAt(i, m);
    p.set(pos.x, pos.y + 0.34 * scale, pos.z);
    s.setScalar(scale * 0.55);
    m.compose(p, q.identity(), s);
    meshes.glow.setMatrixAt(i, m);
    p.set(pos.x, pos.y + 0.78 * scale, pos.z);
    s.setScalar(scale * 0.12);
    m.compose(p, q, s);
    meshes.flame.setMatrixAt(i, m);
    p.set(pos.x, -pos.y * 0.15 - 0.08 * scale, pos.z);
    s.setScalar(scale * 1.15);
    m.compose(p, q, s);
    meshes.mirror.setMatrixAt(i, m);
    const glowAttr = this.geo.lantern.getAttribute("aGlow") as THREE.InstancedBufferAttribute;
    const flameAttr = this.geo.flame.getAttribute("aGlow") as THREE.InstancedBufferAttribute;
    const mirrorAttr = this.geo.mirrorPlane.getAttribute("aGlow") as THREE.InstancedBufferAttribute;
    glowAttr.setX(i, glowAmount);
    flameAttr.setX(i, glowAmount);
    mirrorAttr.setX(i, Math.max(0, 1 - pos.y / 6) * glowAmount);
  }

  step(state: RootState, delta: number, meshes: Meshes) {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const { camera, size } = state;
    const ptr = this.pointer;
    this.now = t;
    this.viewCam = camera;
    this.mats.time.value = t;
    this.mats.cam.value.copy(camera.position);

    camera.position.x += (ptr.x * 0.9 - camera.position.x) * 0.03;
    camera.position.y += (1.3 + ptr.y * 0.35 - camera.position.y) * 0.03;
    camera.lookAt(0, 2.6, -10);
    ptr.wind += (ptr.x * 0.25 - ptr.wind) * 0.02;

    for (let i = 0; i < this.lanterns.length; i++) {
      const l = this.lanterns[i]!;
      if (l.water) {
        l.pos.x += (l.speed + ptr.wind * 0.3) * dt;
        l.pos.y = 0.02 + Math.sin(t * 1.3 + l.seed * 20) * 0.025;
        const edge = halfWidth(l.pos.z, this.aspect) * 1.15;
        if (l.pos.x > edge) l.pos.x = -edge;
        if (l.pos.x < -edge) l.pos.x = edge;
      } else {
        l.pos.y += l.speed * dt;
        l.pos.x += (Math.sin(t * 0.25 + l.seed * 12) * 0.06 + ptr.wind) * dt;
        if (l.pos.y > l.top) Object.assign(l, makeLantern(i, this.aspect, false));
      }
      const fadeIn = l.water ? 1 : Math.min(1, (l.pos.y + 0.3) / 1.5);
      const fadeOut = l.water ? 1 : 1 - Math.max(0, (l.pos.y - l.top * 0.65) / (l.top * 0.35));
      this.place(meshes, i, l.pos, l.scale, t * 0.4 + l.seed * 10, Math.max(0.02, fadeIn * fadeOut));
    }

    for (let j = 0; j < MAX_RELEASED; j++) {
      const idx = this.count + j;
      const r = this.released[j];
      if (!r) {
        this.m.makeScale(0, 0, 0);
        for (const mesh of Object.values(meshes)) mesh.setMatrixAt(idx, this.m);
        continue;
      }
      const age = t - r.born;
      r.pos.y = r.baseY + Math.max(0, age - 1.4) * 0.26;
      r.pos.x += (Math.sin(t * 0.4 + j) * 0.05 + ptr.wind * 0.6) * dt;
      const fade = 1 - Math.max(0, (r.pos.y - 7) / 5);
      const releasedScale = 1.65;
      this.place(meshes, idx, r.pos, releasedScale, t * 0.5 + j, Math.max(0, Math.min(1, age * 1.2)) * fade);
      if (r.label) {
        this.v.set(r.pos.x, r.pos.y + 0.72 * releasedScale, r.pos.z).project(camera);
        const x = (this.v.x * 0.5 + 0.5) * size.width;
        const y = (-this.v.y * 0.5 + 0.5) * size.height;
        r.label.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, calc(-100% - 36px))`;
        r.label.style.opacity = String(Math.max(0, Math.min(1, age * 2.0)) * fade);
      }
      if (r.pos.y > 12) {
        r.label?.remove();
        this.released[j] = undefined;
      }
    }

    for (const mesh of Object.values(meshes)) mesh.instanceMatrix.needsUpdate = true;
    this.geo.lantern.getAttribute("aGlow").needsUpdate = true;
    this.geo.flame.getAttribute("aGlow").needsUpdate = true;
    this.geo.mirrorPlane.getAttribute("aGlow").needsUpdate = true;
  }
}

function Scene({ sim, onFirstFrame }: { sim: LanternSim; onFirstFrame: () => void }) {
  const size = useThree((s) => s.size);
  const body = useRef<THREE.InstancedMesh>(null);
  const rim = useRef<THREE.InstancedMesh>(null);
  const foot = useRef<THREE.InstancedMesh>(null);
  const glow = useRef<THREE.InstancedMesh>(null);
  const flame = useRef<THREE.InstancedMesh>(null);
  const mirror = useRef<THREE.InstancedMesh>(null);
  const first = useRef(false);

  useEffect(() => sim.resize(size.width / Math.max(1, size.height)), [sim, size]);

  useFrame((state, delta) => {
    if (!body.current || !rim.current || !foot.current || !glow.current || !flame.current || !mirror.current) return;
    sim.step(state, delta, {
      body: body.current,
      rim: rim.current,
      foot: foot.current,
      glow: glow.current,
      flame: flame.current,
      mirror: mirror.current,
    });
    if (!first.current) {
      first.current = true;
      requestAnimationFrame(onFirstFrame);
    }
  });

  return (
    <>
      <mesh material={sim.mats.sky}>
        <sphereGeometry args={[SKY_RADIUS, 48, 24]} />
      </mesh>
      <mesh material={sim.mats.water} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
        <planeGeometry args={[200, 120]} />
      </mesh>
      <instancedMesh ref={mirror} args={[sim.geo.mirrorPlane, sim.mats.mirrorGlow, sim.total]} frustumCulled={false} renderOrder={3} />
      <instancedMesh ref={body} args={[sim.geo.lantern, sim.mats.lantern, sim.total]} frustumCulled={false} renderOrder={4} />
      <instancedMesh ref={foot} args={[sim.geo.foot, sim.mats.ring, sim.total]} frustumCulled={false} renderOrder={4} />
      <instancedMesh ref={rim} args={[sim.geo.rim, sim.mats.ring, sim.total]} frustumCulled={false} renderOrder={5} />
      <instancedMesh ref={glow} args={[sim.geo.plane, sim.mats.glow, sim.total]} frustumCulled={false} renderOrder={5} />
      <instancedMesh ref={flame} args={[sim.geo.flame, sim.mats.flame, sim.total]} frustumCulled={false} renderOrder={6} />
    </>
  );
}

/**
 * Lanterns rising over water at dusk. Pauses when off screen or in a hidden tab.
 * Clicking the water releases a lantern; `release(name)` sends one up with the name above it.
 * A lost WebGL context calls `onLost` so the hero can fall back to its poster.
 */
export const LanternScene = forwardRef<
  LanternSceneHandle,
  { onReady?: () => void; onLost?: () => void }
>(function LanternScene({ onReady, onLost }, ref) {
  const wrap = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(true);
  const [sim] = useState(
    () => new LanternSim(window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 768 ? 26 : 48),
  );

  useEffect(() => () => sim.dispose(), [sim]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    let inView = true;
    const update = () => setActive(inView && document.visibilityState === "visible");
    const io = new IntersectionObserver(([entry]) => {
      inView = !!entry?.isIntersecting;
      update();
    });
    io.observe(el);
    document.addEventListener("visibilitychange", update);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  useImperativeHandle(ref, () => ({ release: (name: string) => sim.release(name.trim().slice(0, 40), undefined, labels.current) }), [sim]);

  const lowPower = sim.count < 40;
  return (
    <div
      ref={wrap}
      className="lantern-scene"
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        sim.point(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
      }}
    >
      <Canvas
        dpr={[1, lowPower ? 1.5 : 1.75]}
        frameloop={active ? "always" : "never"}
        gl={{ antialias: !lowPower, powerPreference: "high-performance", alpha: false }}
        camera={{ position: [0, 1.3, CAMERA_Z], fov: FOV, near: 0.1, far: 200 }}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener(
            "webglcontextlost",
            (event) => {
              event.preventDefault();
              onLost?.();
            },
            { once: true },
          );
        }}
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          sim.release("", ((e.clientX - r.left) / r.width) * 2 - 1, labels.current);
        }}
      >
        <Scene sim={sim} onFirstFrame={() => onReady?.()} />
      </Canvas>
      <div ref={labels} className="lantern-labels" />
    </div>
  );
});

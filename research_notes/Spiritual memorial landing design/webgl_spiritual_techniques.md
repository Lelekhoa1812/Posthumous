# WebGL techniques for a spiritual memorial landing page

Research date: 1 December 2026. Versions below are what the public npm registry returned that day. Bundle figures are Bundlephobia entry-point sizes (gzip / minified), not the tree-shaken cost inside a Next.js app.

Stack measured:

| Package | Version | Licence (npm) | Entry gzip | Entry minified | Peer notes |
|---|---|---|---|---|---|
| `three` | 0.187.0 | MIT | 185,679 B | 742,263 B | — |
| `@react-three/fiber` | 9.8.2 | MIT | 57,672 B | 182,891 B | `react` / `react-dom` `>=19 <19.4`; `three` `>=0.156` |
| `@react-three/drei` | 10.7.9 | MIT | 521,499 B | 1,680,394 B | `react` `^19`; `fiber` `^9`; `three` `>=0.159`; `sideEffects: false` |
| `@react-three/postprocessing` | 3.2.2 | MIT | 104,928 B | 232,077 B | `react` `^19`; `fiber` `>=9.7`; `postprocessing` `^6.36` |
| `postprocessing` | 6.39.6 | Zlib | 112,598 B | 327,038 B | — |
| `ogl` | 1.0.11 | Unlicense | 34,177 B | 131,430 B | Last publish found: 2025-01-27 |
| `gsap` | 3.15.1 | Standard “no charge” licence, not MIT | 27,434 B | 70,628 B | Plugins ship in the public package |
| `@gsap/react` | 2.1.2 | Same GSAP licence | not measured | not measured | `gsap` `^3.12.5`; `react` `>=17` |
| `motion` | 14.14.0 | MIT | 64,323 B | 187,900 B | `react` / `react-dom` `^18 \|\| ^19` |
| `framer-motion` | 14.14.0 | MIT | not re-measured | not re-measured | Same major line as `motion` on the registry |
| `lenis` | 1.3.29 | MIT | 6,139 B | 21,752 B | `react` `>=17` |
| `maath` | 0.10.8 | MIT | 10,388 B | 30,523 B | Useful, not required |
| `next` | 16.4.6 | — | — | — | `react` `^18.2.0 \|\| ^19.0.0` |
| `react` | 19.3.1 | — | — | — | Inside Fiber’s `<19.4` cap |

Sources for the table: npm registry (`npm view`, 1 Dec 2026) and [Bundlephobia size API](https://bundlephobia.com/package/three@0.187.0). Publish timestamps returned by npm `time`: `three@0.187.0` 2026-10-30, `@react-three/fiber@9.8.2` 2026-10-21, `@react-three/postprocessing@3.2.2` 2026-10-21, `postprocessing@6.39.6` 2026-11-01, `ogl@1.0.11` 2025-01-27, `lenis@1.3.29` 2026-11-27, `motion@14.14.0` 2026-11-13. `drei@10.7.9` is listed at 2026-09-25 in the package `time` map. drei 11 is only an alpha line (`11.0.0-alpha.7` at 2026-09-05); the stable dist-tag resolved to 10.7.9.

## Which stack is best for Next.js 16 and React 19?

### Takeaway

Use `@react-three/fiber` 9.8.2 with `three` 0.187.0 and a small set of imports from `@react-three/drei` 10.7.9. Keep the canvas off the first paint. Use CSS for the dawn wash and a still poster when WebGL or motion is unavailable. OGL is smaller but stale and has no React 19 renderer. A full-time WebGL page is the wrong default for this audience and this LCP budget.

### Cited Findings

- Fiber 9.8.2 declares peers `react` and `react-dom` `>=19 <19.4`, and `three` `>=0.156`. React 19.3.1 sits inside that range. Next 16.4.6 accepts `react` `^19.0.0`. — npm registry, 1 Dec 2026; peer strings captured in the table above.
- drei 10.7.9 declares peers `react` `^19`, `@react-three/fiber` `^9.0.0`, `three` `>=0.159`, and `sideEffects: false`. — npm registry, 1 Dec 2026.
- Bundlephobia’s gzip for the drei entry is about 521 KB. That figure is the package entry, not a tree-shaken scene. `sideEffects: false` is what allows a bundler to drop unused exports. — [Bundlephobia size API](https://bundlephobia.com/package/@react-three/drei@10.7.9); npm `sideEffects` field.
- `three` 0.187.0 entry is about 186 KB gzip. OGL 1.0.11 is about 34 KB gzip, Unlicense, and the registry `time` for 1.0.11 is 2025-01-27. No React peer was published for OGL. — npm registry; [Bundlephobia](https://bundlephobia.com/package/ogl@1.0.11).
- `@react-three/postprocessing` 3.2.2 is MIT and peers `postprocessing` `^6.36.0` plus Fiber `>=9.7.0`. `postprocessing` 6.39.6 satisfies that range. Its npm licence field is `Zlib`, not MIT. — npm registry, 1 Dec 2026.
- `next/dynamic` with `ssr: false` skips prerender of a client component. The Next.js docs say `ssr: false` only works for Client Components, and that a Server Component dynamically importing a Client Component does not get automatic code splitting. The documented form is `dynamic(() => import('../components/C'), { ssr: false })` inside a file that already opts into the client graph. — [Next.js: How to lazy load Client Components and libraries](https://nextjs.org/docs/app/guides/lazy-loading).
- Fiber runs a continuous frame loop by default. `frameloop="demand"` renders when the reconciler sees updates and is documented as the way to stop an idle scene burning battery. — [Scaling performance — React Three Fiber](https://r3f.docs.pmnd.rs/advanced/scaling-performance).
- The same page documents `PerformanceMonitor`: it averages FPS, calls `onIncline` / `onDecline` / `onChange` with a `factor` from 0 to 1, and can shut down after `flipflops` via `onFallback`. The documented DPR example starts at 1.5, rises to 2, and falls to 1. — [Scaling performance — React Three Fiber](https://r3f.docs.pmnd.rs/advanced/scaling-performance).
- `PerformanceMonitor` samples inside `useFrame`. An open r3f-perf issue states that `frameloop="demand"` (and `"never"`) does not produce a usable FPS series, because samples only exist on frames that actually render. — [utsuboco/r3f-perf#33](https://github.com/utsuboco/r3f-perf/issues/33).
- drei `AdaptiveDpr` sets DPR to `performance.current * initialDpr` and restores the initial DPR on unmount. — [drei `AdaptiveDpr.tsx`](https://github.com/pmndrs/drei/blob/master/src/core/AdaptiveDpr.tsx).
- drei `Sparkles` defaults to `count` 100 and draws `THREE.Points` with a custom shader (sine drift, point size attenuated by depth). — [drei `Sparkles.tsx`](https://github.com/pmndrs/drei/blob/master/src/core/Sparkles.tsx).
- drei `Instances` is a declarative wrapper around `THREE.InstancedMesh` (one draw for many objects) and supports `onClick` on an `Instance`. The docs warn that the declarative wrapper has CPU overhead, and that foliage-scale counts should use `InstancedMesh` directly. The same page shows `<Html>` nested in an `Instance` for DOM labels. — [Instances — Drei](https://drei.docs.pmnd.rs/performances/instances).

### Inferences

- Recommended production stack for this landing page: `three@0.187.0`, `@react-three/fiber@9.8.2`, `@react-three/drei@10.7.9` (only `PerformanceMonitor`, `Instances` or raw `InstancedMesh`, and maybe `Sparkles`). Add `@react-three/postprocessing@3.2.2` and `postprocessing@6.39.6` only on desktop profiles. Do not adopt OGL unless the hero shrinks to a single shader quad with a hand-written React binding. Do not adopt drei 11 alpha.
- Fiber’s peer cap is exclusive of React 19.4. Shipping React 19.3.1 is compatible today. A later React bump must re-check Fiber before it is merged.
- The 186 KB gzip Three.js entry will dominate the client graph. Keep it in a dynamic client chunk. Do not import it from the root layout or from any component that renders during LCP.
- Proposed mount pattern (composed from the Next.js dynamic-import docs and the Fiber frameloop docs, not copied from a single sample):

```tsx
'use client'
import dynamic from 'next/dynamic'

const MemorialScene = dynamic(() => import('./memorial-scene'), {
  ssr: false,
  loading: () => null,
})

export function HeroCanvas({ enabled }: { enabled: boolean }) {
  if (!enabled) return null
  return <MemorialScene />
}
```

`enabled` becomes true only after `matchMedia('(prefers-reduced-motion: reduce)')` is false, `WebGLRenderingContext` exists, and an `IntersectionObserver` has seen the hero. The poster `<img>` stays in the server HTML either way, so LCP does not wait on the canvas.

- A living scene cannot use `frameloop="demand"` as its steady state, or the lanterns freeze and `PerformanceMonitor` starves. Proposed loop policy: `frameloop="always"` only while the canvas intersects the viewport, `document.hidden` is false, and the user has not paused motion. Otherwise set `frameloop="never"`. Listen to `visibilitychange` and the intersection observer in the client wrapper, not inside the shader.
- Import drei by name from the package root and rely on `sideEffects: false`. Do not import transmission, water, or environment presets “just in case”; those helpers pull extra Three.js examples.

### Gaps

- Tree-shaken byte size of a scene that imports only `Canvas`, `PerformanceMonitor`, and `InstancedMesh` was not measured with Turbopack.
- No primary source in this pass said whether Fiber 9.8.2’s React peer bound `<19.4` is a real runtime break or a conservative range. Treat it as a hard peer constraint.
- OGL’s API surface versus Three.js r187 was not diffed. The staleness claim is only the registry date.
- Safari WebGPU support in late 2026 was not checked. This pass did not read the Three.js r187 migration notes, so WebGPURenderer is not recommended here.

## How should each spiritual motif be built?

### Takeaway

Put the warm wash in CSS. Spend the GPU budget on one instanced lantern field, one point cloud, and a single flame billboard material. Do not give every candle its own particle simulation. God rays, real volumetric fog, and transmission materials miss the mobile budget. Pointer motion should lag and stay small.

### Cited Findings

- Codrops’ scroll tutorial builds a Three.js scene behind normal HTML. Camera height is `-scrollY / viewportHeight * objectsDistance`. It uses 200 `Points` (`PointsMaterial`, size `0.03`, colour `#ffeded`). Cursor position is normalised to about `-0.5…0.5`. Parallax is applied to a `Group` that parents the camera, so it does not fight scroll. The documented ease is `position += (target - position) * 0.1`, then the frame-rate form `(target - position) * 5 * deltaTime`. — [Crafting Scroll Based Animations in Three.js](https://tympanus.net/codrops/2022/01/05/crafting-scroll-based-animations-in-three-js/) (5 Jan 2022).
- The same article’s particle block is a `BufferGeometry` plus one `Points` object: one draw call for the whole field. — same URL.
- Codrops’ GPGPU tutorial stores one particle per texel in a float `DataTexture`, samples a mesh with `MeshSurfaceSampler`, steps positions with `GPUComputationRenderer`, and pushes particles from the cursor. A code comment says the size example is 1500. The util class actually allocates `size * size` particles. Later snippets construct `GPUComputationRenderer` with `sizes.width` (the canvas width), which does not match that comment. Post is a modified `UnrealBloomPass` (`new MotionBloomPass(resolution, 1.5, 0.4, 0.85)`) inside Three’s `EffectComposer`. The write-up also points at `three-mesh-bvh` for the raycast. — [Crafting a Dreamy Particle Effect with Three.js and GPGPU](https://tympanus.net/codrops/2024/12/19/crafting-a-dreamy-particle-effect-with-three-js-and-gpgpu/) (19 Dec 2024).
- A Codrops TSL vortex tutorial lists practical cuts: fewer and smaller particles so they overlap less, a precomputed noise texture instead of live FBM, lower-poly meshes, and (WebGPU only) storage buffers. — [Rendering a Procedural Vortex Inside a Glass Sphere](https://tympanus.net/codrops/2025/03/10/rendering-a-procedural-vortex-inside-a-glass-sphere-with-three-js-and-tsl/) (10 Mar 2025).
- `GodRaysEffect` in pmndrs `postprocessing` needs a transparent light mesh or points object that does not write depth. Defaults in the documented constructor: `samples` 60, `density` 0.96, `decay` 0.9, `weight` 0.4, `exposure` 0.6, `blur` true, `resolutionScale` 0.5, blend `SCREEN`. The implementation keeps several render targets and re-renders the light source. — [GodRaysEffect.js](https://pmndrs.github.io/postprocessing/public/docs/file/src/effects/GodRaysEffect.js.html).
- The postprocessing wiki says an `EffectPass` bakes effects into one shader, and setting `BlendFunction.SKIP` does not stop the extra work. Disable a pass, do not “skip” the blend. — [Enabling and Disabling Effects](https://github.com/pmndrs/postprocessing/wiki/Enabling-and-Disabling-Effects).
- Candle Flame Simulator (MIT, browser port of a Python/OpenGL app) uses 800 flame particles, 120 smoke particles, and 3 octaves of fBm. Flame points use additive blending (`SRC_ALPHA, ONE`). Smoke uses normal alpha blending. Colour ramp stated by the author: above 0.8 white to blue-white, 0.5–0.8 orange to yellow, 0.2–0.5 red-orange to orange, below 0.2 dark red. Flicker is a sum of sines. That budget is for one candle you can orbit, not a field of candles. — [gddickinson/candle_flame](https://github.com/gddickinson/candle_flame); demo [candle_flame](https://gddickinson.github.io/candle_flame/).
- A Next.js 14 memorial, “1000 Candles” (20 Nov 2025), uses React Three Fiber and one fragment-style flame, not 800 particles per candle:

```glsl
float flicker = sin(time * 3.0 + position.y * 2.0) * 0.1;
float glow = 1.0 - length(uv) * 0.5;
vec3 flameColor = mix(vec3(1.0, 0.4, 0.0), vec3(1.0, 0.9, 0.3), glow + flicker);
```

The same article adds fireflies, leaves, ash, fog, and stars, and describes the scene as a haunting graveyard under a blood moon. The technique is relevant. The tone is not. — [Building 1000 Candles](https://dev.to/chrisbuildsonline/building-1000-candles-a-digital-memorial-that-taught-me-about-scale-optimization-and-remembrance-3ok3).

- drei `Sparkles` issue #2446: with bloom, point sprites show dark squares because the falloff is negative outside the core. A manual fix clamps strength to `0.0…1.0`. Commenters said the library fix landed on the v11 line (Feb 2026). Stable drei on 1 Dec 2026 is 10.7.9, so the clamp is not proven to be in the version you should install. — [pmndrs/drei#2446](https://github.com/pmndrs/drei/issues/2446).
- WCAG 2.2 success criterion 2.3.1 (Level A) forbids more than three flashes in any one second. Criterion 2.2.2 (Level A) requires a way to pause, stop, or hide moving content that starts by itself, lasts more than five seconds, and sits beside other content. Criterion 2.3.3 (Level AAA) says motion from interaction can be turned off. Decorative canvas can be ignored by assistive tech under 1.1.1. — [WCAG 2.2](https://www.w3.org/TR/WCAG22/).
- Chrome’s motion guidance: default to the still state and opt in with `@media (prefers-reduced-motion: no-preference)`. Do not globally set `animation-duration: 0.01ms`. Reduced motion does not replace a visible pause control. — [Chrome: motion](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-behaviors/motion).

### Inferences

Budgets below are proposed caps for a mid-range phone, chosen so this page stays under the counts in the tutorials above. They are not published vendor limits. Desktop can take the higher number. Drop a step when `PerformanceMonitor` declines.

| Motif | Technique | Draws | Count | Pointer / scroll |
|---|---|---|---|---|
| Dawn / aurora wash | CSS `linear-gradient` plus a slow background-position. No WebGL. | 0 | — | None, or a 2% background shift |
| Dark water | One `PlaneGeometry` (about 32×32) and a `ShaderMaterial`. Two scrolling noise octaves in the fragment shader. Fake the lantern reflection with a second instanced draw, `scale.y = -1`, opacity under 0.35. | 1–2 | 1 plane | Scroll does not move the plane. Parallax is the camera group only |
| Paper lanterns (hoa dang) | One `InstancedMesh` of a simple lathe or a box with an emissive map. Per-instance attribute: phase, hue (ivory to amber), rise speed. | 1 | 8 phone / 24 desktop | Drift toward the pointer with a falloff. Max offset about 0.2 units. Lerp like the Codrops `* 5 * deltaTime` ease. Click appends one instance that rises for 6–8 s |
| Lantern name | DOM label, not SDF text. drei documents `<Html>` inside an `Instance`. Cap visible names. | 0 GPU | 1 label | Appears after click. `aria-live="polite"` |
| Candle flame | One instanced camera-facing quad. Fragment shader uses the 1000 Candles flicker shape and the candle-sim colour ramp. Additive blending only on this small quad. | 1 | same as lanterns | Flicker stays local. Do not flash the page |
| Memory dust | One `Points` object. Attribute-driven drift (the Sparkles approach) is enough. GPGPU only if you later need curl flow. | 1 | 800 phone / 2,000 desktop | Very weak pointer push. No scatter explosion |
| God rays | Do not ship on phones. On desktop, prefer a soft radial sprite behind the hero flame. If you use `GodRaysEffect`, cut samples well below the default 60 and keep `resolutionScale` at or below 0.5. | extra light pass | 1 source | None |
| Bokeh | Large soft points in the dust shader. Skip `DepthOfField`. | 0 extra | — | None |
| Lotus | 8–12 instanced alpha cards, or one SVG. No transmission material. | 1 | ≤12 | Slow yaw, or still |
| Voice becomes light | A ribbon of points whose brightness follows a precomputed envelope (a `DataTexture` or a uniform array). No microphone. | 1 | ≤128 samples | Plays only after a user gesture |

Proposed flame fragment, derived from the two candle sources above. It is not a published shader:

```glsl
varying vec2 vUv;
uniform float uTime;
uniform float uPhase;
void main() {
  vec2 p = vUv - vec2(0.5, 0.42);
  float body = smoothstep(0.45, 0.0, length(p * vec2(1.6, 1.0)));
  float flick = sin(uTime * 2.2 + uPhase) * 0.03;
  float heat = clamp(body + flick, 0.0, 1.0);
  vec3 cool = vec3(0.55, 0.12, 0.05);
  vec3 hot = vec3(1.0, 0.82, 0.45);
  float alpha = smoothstep(0.0, 0.2, heat) * heat;
  gl_FragColor = vec4(mix(cool, hot, heat), alpha);
}
```

`sin(time * 2.2)` is under one cycle per second, so it stays far from the WCAG three-flashes rule. Keep the amplitude on the flame mesh, not on a full-screen white overlay.

Proposed dust vertex motion, same family as drei Sparkles (attribute noise, no FBM loop):

```glsl
transformed.y += sin(uTime * aSpeed + position.x) * 0.15;
transformed.x += cos(uTime * aSpeed + position.z) * 0.08;
```

Proposed interaction rules:

- Parallax amplitude about one third of the Codrops tutorial (that tutorial uses the full `-0.5…0.5` cursor as a world offset, which is a lot on a text page). Map the pointer to about `±0.15` world units.
- Ease every follow with the Codrops frame-rate form, `* 5 * deltaTime`, or slower (`* 2 * deltaTime`) for lanterns.
- A click releases one lantern. Recycle the oldest if the live count would pass the cap. The name is the person’s given name from the page copy, not free text from the visitor, on the marketing site.
- Scroll progress (0–1) adds a slow upward bias to lantern phases. It does not scrub a camera through a long 3D story on the phone.
- No bounce, elastic, shake, or sudden exposure spikes. Those read as play, not remembrance.
- The 1000 Candles graveyard, blood moon, ash, and owl bed are the wrong mood. Take the flame math only.

Water does not need a simulation. A dark `#14110e` to `#1c2830` plane, a slow normal offset, and a dim inverted lantern draw reads as Hoi An water at night. A real reflection pass doubles the scene cost.

GPGPU curl noise is the wrong first build. The Dec 2024 Codrops tutorial is the reference if dust later feels too mechanical. If you follow it, set the computation texture to a square of side `N` where `N*N` is the particle count. Do not copy the snippet that passes canvas width into `GPUComputationRenderer`. Avoid `three-mesh-bvh` on the landing page; a distance check in the dust shader is enough.

Aurora on this page should be the CSS dawn, not a northern-lights shader. A full-screen FBM fragment shader fights the text and the fill-rate budget. If a shader wash is still required, two octaves, half resolution, and no post stack.

### Gaps

- No sourced WebGL case study of a Hoi An lantern festival or a lotus memorial was found in this pass. The motif mapping is a design proposal.
- `DepthOfFieldEffect`, `BloomEffect`, `VignetteEffect`, and `NoiseEffect` class pages for postprocessing 6.39.6 were not opened. Only `GodRaysEffect` was.
- No 2026 mobile-GPU white paper was found for a safe particle cap. The 800 / 2,000 dust caps are judgements.
- The Codrops audio-reactive particle tutorial (Tiago Canzian, 19 Dec 2023) is listed on the [particles tag](https://tympanus.net/codrops/tag/particles/) but the article body was not opened, so its API is not cited.
- drei `Html` occlusion and accessibility behaviour on 10.7.9 was not tested. The Instances doc only shows that `<Html>` can sit inside an instance.

## GSAP ScrollTrigger, Motion, or Lenis?

### Takeaway

Drive typography and section reveals with Motion 14.14.0. Add GSAP 3.15.1 and `@gsap/react` 2.1.2 only if a section truly needs pinned scrub timelines. Leave Lenis out of the default build. GSAP is free for this commercial site, including plugins, under Webflow’s Standard licence. That licence is not MIT.

### Cited Findings

- Webflow’s update of 30 April 2025 says GSAP, including the former Club plugins, is free, and that the standard licence covers commercial use with no fee. — [Webflow: GSAP becomes free](https://webflow.com/updates/gsap-becomes-free).
- The GSAP 3.13 note (29 April 2025) says the same, and says bonus plugins moved into the public npm package. — [GSAP 3.13](https://gsap.com/blog/3-13/).
- The Standard licence grants use on websites, web apps, and digital interfaces. It withholds use in no-code tools that compete with Webflow’s visual animation builder, and reverse engineering for that purpose. An FAQ on that page says AI tools generating GSAP code is not a prohibited use. The npm licence field points at this licence, not at MIT. — [Standard “No Charge” GSAP License](https://gsap.com/community/standard-license/); [GSAP pricing](https://gsap.com/pricing/).
- A third-party summary checked 28 October 2026 against the 30 May 2025 licence text agrees that ScrollTrigger, SplitText, MorphSVG, and DrawSVG have no fee and no licence key. It is a summary, not the licence. — [GSAP Vault](https://gsapvault.com/gsap-license).
- `@gsap/react` 2.1.2 peers `react` `>=17` and `gsap` `^3.12.5`. `useGSAP()` cleans up with `gsap.context()` on unmount. The docs say to put `"use client"` at the top of App Router files, and to wrap click-time tweens in `contextSafe()` or they will not be reverted. — [React & GSAP](https://gsap.com/resources/React/); npm registry for the version and peers.
- `motion` 14.14.0 is MIT and peers React 18 or 19. `useScroll` returns scroll motion values and can run eligible animations on the browser `ScrollTimeline` / `ViewTimeline`. Import path in the docs is `motion/react`. — [useScroll](https://motion.dev/docs/react-use-scroll); npm registry.
- Motion’s migration note: scroll-triggered playback maps to `inView` (Intersection Observer). Scroll-scrubbed playback maps to `scroll(animation)`. `inView` does not measure layout every frame the way ScrollTrigger does. — [Migrate from GSAP to Motion](https://motion.dev/docs/migrate-from-gsap-to-motion).
- Motion’s Lenis guide: construct Lenis with `autoRaf: false`, then call `lenis.raf(timestamp)` from `frame.setup` so the scroll write happens before Motion’s read step. `ReactLenis` with `root` and `options={{ autoRaf: false }}` is the React form. `useScroll` then works unchanged. Lenis still writes the native scroll position. — [Lenis (Motion docs)](https://motion.dev/docs/lenis).
- Bundlephobia entry gzip: `gsap` about 27 KB, `motion` about 64 KB, `lenis` about 6 KB. Those are package entries. ScrollTrigger is a separate import and was not measured alone. — Bundlephobia API, 1 Dec 2026.
- A secondary blog shows the GSAP pairing as `lenis.on('scroll', ScrollTrigger.update)`, `gsap.ticker.add` calling `lenis.raf(time * 1000)`, and `gsap.ticker.lagSmoothing(0)`. This is not GSAP’s own docs. — [Empire UI: smooth scrolling in React](https://empire-ui.com/blog/smooth-scroll-react).

### Inferences

- One ticker only. Fiber already runs `requestAnimationFrame`. Motion has a frame loop. Lenis wants a raf. GSAP has a ticker. If more than one is alive, drive Lenis from a single loop and do not also set `autoRaf: true`.
- For this product, native scroll plus Motion is the default. Families will use the page to read. Smooth scroll changes find-in-page, anchor jumps, and overscroll. If Lenis is added later, do not construct it when `prefers-reduced-motion: reduce` matches, and destroy it on unmount.
- Use Motion `inView` for “section arrived” fades. Use `useScroll` only for a progress value (lantern rise, a thin reading progress rule). Use GSAP when a desktop section must pin and scrub. Do not pin on small screens.
- GSAP is acceptable commercially for Posthumous. It is a poor fit if the legal review requires MIT-only or OSI-only dependencies. Motion and Lenis are MIT. postprocessing is Zlib. Three, Fiber, and drei are MIT.

### Gaps

- Gzip of `gsap/ScrollTrigger` alone, and gzip of `motion/react` after tree-shaking, were not measured.
- Official GSAP docs for the Lenis ticker snippet were not opened. Only Motion’s Lenis page and a third-party blog were.
- Whether Motion’s hardware `ScrollTimeline` path still works when a pinned GSAP ScrollTrigger also owns the page was not tested. Do not mix them on the same scroll range until that is tried.

## Which real sites and tutorials are worth copying?

### Takeaway

Copy interaction patterns from a few award and tutorial sources, and reject their moods when the mood is horror, Halloween, or grief-as-spectacle. The useful techniques are instanced lights, one particle field, a gold-on-black palette, scroll-linked camera groups, and bloom that is easy to remove.

### Cited Findings

- I-remember (LNR), Awwwards SOTD, score 8.08. The listing says custom GLSL particle shaders and custom post-processing GLSL. The stated metaphor is memory loss: the site disappears if it is not given memories. Palette on the listing: `#000000`, `#ffffff`, `#ECD06F`. Tools listed include WebGL. — [Awwwards: I-remember](https://www.awwwards.com/sites/i-remember).
- Love Lost (Jam3), Awwwards SOTD, score 7.62. WebGL journey through five phases of poetry about loved ones. Tools on the listing: Three.js, GSAP, GLSL, plus click-and-hold and a pointer spotlight. Palette: `#000000`, `#FF9398`, `#ffffff`. — [Awwwards: Love Lost](https://www.awwwards.com/sites/love-lost).
- Near Miss Memorials (DDBNZ), Awwwards SOTD, score 7.46. WebGL storytelling with GSAP and Three.js. Subject is train near-misses, not a family memorial. — [Awwwards: Near Miss Memorials](https://www.awwwards.com/sites/near-miss-memorials).
- Nine Lanterns (Ferayna, Kacper Chlebowicz), Awwwards nominee. Scroll-driven WebGL, lanterns on a rock spire, cursor interaction. The listing describes it as a Halloween piece. — [Awwwards: Nine Lanterns](https://www.awwwards.com/sites/nine-lanterns-ferayna-2).
- Codrops tutorials with code or a full walk-through:
  - Particles behind HTML, scroll, parallax, 200 points: [5 Jan 2022](https://tympanus.net/codrops/2022/01/05/crafting-scroll-based-animations-in-three-js/).
  - GPGPU dreamy particles, mouse push, bloom: [19 Dec 2024](https://tympanus.net/codrops/2024/12/19/crafting-a-dreamy-particle-effect-with-three-js-and-gpgpu/).
  - Volumetric rays as a live coding session (Yuri Artiukh) decompiling [moonfall.oblio.io](https://moonfall.oblio.io/desktop/). The page is mostly video. Setup gist is linked from the article. Little shader source is in the article body. — [27 Jun 2022](https://tympanus.net/codrops/2022/06/27/volumetric-light-rays-with-three-js/).
  - TSL vortex and the optimisation list (precomputed noise, fewer particles): [10 Mar 2025](https://tympanus.net/codrops/2025/03/10/rendering-a-procedural-vortex-inside-a-glass-sphere-with-three-js-and-tsl/).
- Further Codrops titles listed on the particles tag, not opened in this pass: “Simulating Life in the Browser” (UntilLabs, Bautista Berto, 10 Dec 2025), “Matrix Sentinels” (MisterPrada, 5 May 2025, TSL trails), “Creating Audio-Reactive Visuals with Dynamic Particles in Three.js” (Tiago Canzian, 19 Dec 2023), “Interactive Particles with Three.js” (Bruno Imbrizi, 17 Jan 2019). — [Codrops particles tag](https://tympanus.net/codrops/tag/particles/).
- MisterPrada’s Codrops interview says god rays were already in the Three.js examples when he started, which matches using a known pass instead of a new volumetric solver. — [Developer Spotlight: MisterPrada](https://tympanus.net/codrops/2025/05/30/developer-spotlight-misterprada/) (30 May 2025).

### Inferences

- The gold `#ECD06F` on near-black from I-remember is the closest public palette to “warm and reverent” in this set. Love Lost’s pink is a second accent, not the base. Nine Lanterns is the right interaction (stoke a lantern with the pointer, climb by scroll) and the wrong season (Halloween).
- Implementable order, mapped to those sources:
  1. HTML story first, WebGL behind it (Jan 2022 Codrops).
  2. One points field at a few hundred to a couple of thousand (Jan 2022 count, GPGPU article’s “thousands”, Sparkles default 100 as the reduced tier).
  3. Instanced lanterns with DOM names (drei Instances).
  4. Optional desktop bloom, removable without breaking the picture (GPGPU article’s bloom pass; wiki note that effects must be disabled as passes).
  5. Do not start from the volumetric-rays video. Start from `GodRaysEffect` or, better, a sprite.

### Gaps

- No FWA page was opened. Award coverage here is Awwwards listings plus Codrops.
- The live sites behind the Awwwards listings were not re-run, so current runtime stacks may differ from the listing.
- The Akella volumetric-rays gist was not fetched. The Codrops page truncates the gist URL.

## Performance, accessibility, CSP, and shader loading

### Takeaway

The LCP element must be HTML or a poster image. Clamp DPR, pause the loop offscreen and in hidden tabs, and ship a still frame for reduced motion, missing WebGL, and context loss. Keep shader source in ordinary strings. Do not add a glslify transform. A looping scene needs a visible pause control, not only a media query.

### Cited Findings

- Fiber’s performance guide: continuous loops are what spin fans and drain batteries; `frameloop="demand"` renders on demand; `PerformanceMonitor` adapts DPR. Documented incline/decline example uses DPR 2 / 1 around a 1.5 start, with `flipflops={3}` then `onFallback`. — [Scaling performance](https://r3f.docs.pmnd.rs/advanced/scaling-performance).
- `PerformanceMonitor` does not get a stable FPS reading when the loop is `demand` or `never`. — [r3f-perf#33](https://github.com/utsuboco/r3f-perf/issues/33).
- Next.js documents `ssr: false` on `next/dynamic` for client-only components. — [Lazy loading](https://nextjs.org/docs/app/guides/lazy-loading).
- Turbopack loader config lives at `turbopack.rules` (the old key `experimental.turbo` still aliases). Officially tested loaders include `raw-loader`. Loaders must return JavaScript. The documented shape is `{ loaders: ['…'], as: '*.js' }`. — [Next.js turbopack config](https://nextjs.org/docs/app/api-reference/config/next-config-js/turbopack).
- A Stack Overflow answer for Next 15 reports that GLSL loads when the rule is `'*.{glsl,vs,fs,vert,frag}'` with `raw-loader` and `as: '*.js'`. A later answer says the top-level `turbopack` key fixed an “Unknown module type” error on Next 16, and that `resolveExtensions` was required for `.txt` in that project. — [Stack Overflow: raw-loader with Turbopack](https://stackoverflow.com/questions/79500664/configuring-raw-loader-with-turbopack).
- A 2026 DEV Community walk-through uses the same brace glob under `turbopack.rules` for shader files. That is a tutorial, not Next.js docs. — [DEV: award-winning 3D site with Next, Three, GSAP](https://dev.to/robinzon100/build-an-award-winning-3d-website-with-scroll-based-animations-nextjs-threejs-gsap-3630).
- WebGL context loss is a specified flag. After loss, most calls return default values until restore. — [WebGL 1 spec, context creation](https://registry.khronos.org/webgl/specs/latest/1.0/).
- A pmndrs issue records that `powerPreference` is ignored unless `webglcontextlost` and `webglcontextrestored` listeners exist before context creation, and that Three.js installs those listeners when it creates the context itself. — [postprocessing#227](https://github.com/pmndrs/postprocessing/issues/227), citing Khronos and Three.js.
- Chrome motion guidance and WCAG 2.2.2 / 2.3.1 / 2.3.3 as cited in the motif section. — [Chrome motion](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-behaviors/motion); [WCAG 2.2](https://www.w3.org/TR/WCAG22/).
- drei Sparkles plus bloom can darken sprite edges on the v10 line; clamp the falloff if bloom stays on. — [drei#2446](https://github.com/pmndrs/drei/issues/2446).

### Inferences

- Paint order for LCP: server-rendered headline and a compressed poster (`<img>`, explicit width and height, `fetchpriority="high"` if it is the largest paint). The canvas is `position: absolute`, `aria-hidden`, and fades in only after the first WebGL frame. The poster remains underneath so a stall does not blank the hero.
- DPR: pass `dpr={[1, 1.25]}` on phones and `dpr={[1, 1.5]}` on desktops when any post pass is on. The Fiber doc’s jump to DPR 2 is for a scene without a heavy composer. `PerformanceMonitor` `onDecline` should, in order: set the lower DPR, drop dust count, disable bloom, then call `onFallback` to the poster-equivalent low scene (water plane and eight still lanterns, no points).
- Cap the animated loop at 30 fps in `useFrame` by accumulating delta, on any device where the monitor has already declined once. A memorial does not need 60 unique flame frames.
- `powerPreference: 'high-performance'` can pin a discrete GPU. Leave the default for a marketing page.
- Context loss: keep the poster mounted. On `webglcontextlost`, `preventDefault()` and unmount the Canvas. On a later user gesture, remount once. Do not spin on restore.
- Reduced motion and no WebGL share one component: the poster, the CSS dawn, and the HTML story. Do not ship a Canvas2D particle loop as the reduced-motion path. A still image is the safer match to the Chrome guidance (opt in to motion, do not run a quieter version of the same loop).
- Pause control: a button labelled “Pause motion” / “Play motion” that sets `frameloop="never"`. WCAG 2.2.2 applies because the scene runs longer than five seconds beside the headline. Persist the choice in `sessionStorage`, not in a cookie banner.
- Shaders: store them as template strings in `.ts` modules. That path needs no loader, no `eval`, and no glslify. Use `raw-loader` only if artists must edit `.glsl` files. No source in this pass shows Turbopack running glslify.
- CSP: do not add `unsafe-eval` for shaders. WebGL compiles shader source through the API. Do not use DRACO, Meshopt, or KTX2 workers on this page, so the policy does not need a blob worker. This pass did not audit Three.js 0.187 for a `Function` constructor or a blob URL inside the core renderer.
- Post stack to avoid on phones: god rays (60 default samples plus extra targets), depth of field, SSAO, and a full-resolution bloom. A 1-pixel warm `fog` on the scene, or a CSS vignette over the canvas, is the graceful substitute.

Proposed quality tiers:

| Tier | When | DPR cap | Dust | Lanterns | Post |
|---|---|---|---|---|---|
| Still | reduced motion, no WebGL, context lost, user pause | — | 0 | 0 | poster |
| Low | phone, or after `onFallback` | 1 | 0 | 8, slow shader | none |
| Mid | phone first success | 1.25 | 800 | 12 | none |
| High | desktop and `factor` high | 1.5 | 2,000 | 24 | half-res bloom only |

### Gaps

- A CSP report for `three@0.187.0` (eval, `new Function`, blob workers, `wasm-unsafe-eval`) was not produced.
- web.dev’s LCP article was not re-fetched. The 2.5 s target is the product requirement. This pass did not measure a Next.js trace.
- Turbopack raw-loader for `.glsl` is community-reported, including one Next 16 answer. It was not run in this repo.
- Battery impact in mAh was not measured.
- `framerate` cap APIs inside Fiber were not found beyond skipping work in `useFrame`.

## Type and motion choreography

### Takeaway

Set display type in Newsreader and interface type in Be Vietnam Pro. Both are OFL and both cover Vietnamese. Move type once, upward and into opacity, over about a second, with an ease-out. Do not scramble letters, and do not bounce.

### Cited Findings

- Newsreader (Production Type) is a variable face for on-screen reading. The project README says the Google Fonts Latin Plus set covers English, Western European languages, and Vietnamese, and that the licence is SIL OFL 1.1. — [Newsreader README](https://github.com/productiontype/Newsreader/blob/master/README.md).
- Be Vietnam Pro is OFL, category sans, designers Lâm Bảo, Tony Le, and ViệtAnh Nguyễn. Google Fonts metadata lists subsets `latin`, `latin-ext`, and `vietnamese`. — [Be Vietnam Pro METADATA.pb](https://github.com/google/fonts/blob/main/ofl/bevietnampro/METADATA.pb).
- Codrops’ parallax lesson treats linear follow as wrong for a camera with weight, and uses a fractional lerp (`0.1` per frame, then `5 * deltaTime`) so the move eases out and matches across refresh rates. — [Scroll-based animations in Three.js](https://tympanus.net/codrops/2022/01/05/crafting-scroll-based-animations-in-three-js/).
- Chrome’s guidance: opt in to decorative motion; keep colour transitions even when spatial motion is off; do not zero every duration globally. — [Chrome: motion](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-behaviors/motion).
- WCAG 2.3.3 (AAA) is specifically about motion from interaction. Opacity and colour, without a change of size, shape, or position, are not “motion animation” in that criterion’s definition. — [WCAG 2.2](https://www.w3.org/TR/WCAG22/).

### Inferences

- Pairing: Newsreader for the English and Vietnamese headlines (one family, so the two locales feel like the same memorial). Be Vietnam Pro for buttons, navigation, and any Vietnamese text under 18 px, where a text face designed for Vietnamese diacritics stays clearer.
- Do not animate per glyph. Vietnamese marks sit above the cap height and get clipped or jitter when a line is split into chars. Animate the whole line.
- Proposed DOM timing, in the same spirit as the Codrops camera ease (ease-out, no overshoot):
  - Headline: opacity 0→1 and translateY 16px→0, 1100 ms, ease-out, once, only if motion is allowed.
  - Supporting line: delay 180 ms, same curve, 900 ms.
  - A rule or a small lotus mark: opacity only, 700 ms. Opacity-only still runs under reduced motion if you need a state change, because it is not spatial motion. Prefer showing the final state immediately when motion is reduced.
  - Hover on a text link: colour only, 200 ms. No underline slide that moves layout.
  - Lantern release: 6–8 s rise, fast at the start and almost still at the end. Same curve family as `1 - pow(1 - t, 3)`.
- Do not use bounce, elastic, or back eases. Do not use a cursor spotlight as strong as Love Lost’s. A 12% warm lift under the pointer is enough.
- Stagger sections by about 80–120 ms. Longer staggers feel like a slideshow and delay reading.
- The gold from I-remember (`#ECD06F`) works as a small rule and as the lantern core. Body text should stay ivory (`#f4efe6` class) on a brown-black field, not pure white on pure black, so the page does not glare. That ivory is a proposal, not a measured brand token.

### Gaps

- Fraunces, Cormorant Garamond, Playfair Display, and Instrument Serif were not checked for Vietnamese coverage. They are not recommended until that check exists.
- Newsreader’s Vietnamese diacritics were not proofed in a browser at display sizes. The README claims Latin Plus coverage; it does not prove the drawing quality of each mark.
- GSAP and Motion ease galleries were not opened, so this note does not name `power3.out` or a Motion ease token as a sourced requirement. The cubic ease-out above is a proposal aligned with the Codrops lerp article.

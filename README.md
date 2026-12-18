# Mottle — Field Study Nº 07

An interactive, real-time 3D portrait of **Mottle**, a blue heeler × border collie, built with Three.js. She stands at the yards at last light in Hall's Gap, Victoria — blue-roan coat, heeler tan points, collie blaze, bib, socks and tail tip, one ice-blue eye and one amber. Orbit the camera, watch her track your cursor, and ask her to speak, sit, spin or lean into a pat.

https://heelerbench.dotdoing.com

## Run it

The built site is fully static. To preview the committed build, serve this folder with any static server:

```bash
npm start            # prebuilt bundle + static server on http://localhost:4173
# or: python3 -m http.server 4173
```

To work on the source, rebuild the bundle on change:

```bash
npm install
npm run dev          # esbuild watch + local server on http://localhost:4173
npm run build        # one-off production bundle -> bundle.js (~660 kB, Three.js included)
```

There is no framework runtime, no external network request, and no build step needed at page load. Fonts (Bricolage Grotesque and Hanken Grotesk) are self-hosted in `assets/fonts/`.

## Controls

| Input | Action |
|---|---|
| Drag / one-finger drag | Orbit the camera around Mottle |
| Wheel / pinch | Zoom in and out |
| `←` `→` `↑` `↓` | Orbit and tilt the camera |
| `+` / `=` and `-` / `_` | Zoom in / out |
| `R` | Reset the view to the hero framing |
| `1` | Speak — two sharp barks |
| `2` | Sit / stand back up |
| `3` | Spin |
| `4` | Pet — she leans in for a scratch |
| `N` | Open field notes |
| `M` | Mute / unmute sound |
| `Esc` | Close field notes (also the close button or a scrim click) |
| Click / tap Mottle | Pet her body; boop her nose for a sneeze |
| Hover the dog | Cursor changes to show she is touchable |

The top-right utility buttons mirror sound, field notes and reset. The action dock at the bottom shows each action with its keyboard shortcut on desktop.

## What is in the scene

Everything on screen is generated in code at load time — there are no downloaded models, textures or photographs.

- **Mottle** (`src/dog.js`, `src/dogShapes.js`) — a rigged dog assembled from signed-distance-field anatomy (torso, neck, head, jaw, nose, ears, four legs, paws, tail, collar, tag, eyes, teeth, tongue, lips, whiskers). Each part is polygonised with a Surface Nets isosurface mesher (`src/sdf.js`, `isosurface`), painted with a procedural coat (`src/coat.js`), and covered in layered shell fur (`src/fur.js`).
- **Coat** (`src/coat.js`) — authored blue-roan mottling with charcoal saddle, damp roan patches, tan cheek/brow/leg points, white blaze with mottled edges, white bib, four white socks and a white tail tip. Colour is computed per vertex, then per fur strand.
- **Fur** (`src/fur.js`) — a custom instanced shell shader that grows fluted strands along each vertex normal: strand-height discarding for tufts, anisotropic dark/silver ticking for the roan, wrapped key light, sky/ground ambient, soft fill, and warm rim light on the tips. Fur sways gently with wind and breathes with the body.
- **Rig and behavior** (`src/dog.js`) — layered transforms for breathing, blinking, ear flicks and semi-prick ear alert, jaw/pant cycle, head turn toward the pointer, heterochromatic eye tracking, tail wag, sit (haunches down, tail sweeping dust), spin, speak with a bark recoil, nose-boop sneeze, and a pet lean. Claws, whiskers, collar and brass tag ride the same rig.
- **Environment** (`src/environment.js`) — twilight gradient sky dome with sun glow, low amber key and rim lights, cool sky fill, exponential fog, layered ridge rings, a post-and-rail stockyard fence with a gate, windmill, rocks, three-segment dry grass tufts, airy eucalyptus trees, dust motes and drifting particles.
- **Sound** (`src/audio.js`) — fully synthesised Web Audio (no files): barks, sneeze, collar jingle, sit thump, whoosh, and soft whine. Sound is on by default and unlocks on the first click, tap or key press to respect autoplay policies; the speaker button (or `M`) mutes it.
- **Interface** (`index.html`, `styles.css`, `src/main.js`) — editorial hero, glass action dock, field-notes drawer, loader with progress and "Good dog" reveal, toasts via the live reaction line, vignette and film grain.

## Architecture

```
index.html          Markup: canvas stage, vignette, masthead, hero, dock, notes drawer, loader
styles.css          Design tokens + component styles, responsive breakpoints, reduced-motion rules
bundle.js           Prebuilt IIFE bundle (index.html loads this directly)
src/
  main.js           Boot, loader, camera rig (orbit/zoom/pinch/keys/intro/idle sway),
                    pointer picking, note drawer focus trap, sound, wiring
  dog.js            Mottle: SDF parts -> meshes, coat + fur, eyes/ears/mouth/collar, rig & animation
  dogShapes.js      SDF definitions for every body part and pivots
  sdf.js            Signed-distance primitives, smooth min/sub, Surface Nets isosurface mesher
  coat.js           Palette, roan/white/tan/leg/head/jaw/ear/tail coat functions, fur lengths
  fur.js            Custom shell-fur shader material and fur system
  textures.js       Canvas-generated iris, nose and ground textures
  environment.js    Sky, lights, fog, terrain, fence, windmill, eucalyptus, grass, particles
  audio.js          Web Audio synthesis
  noise.js          Hash/value noise helpers used by the SDF and environment generators
assets/fonts/       Self-hosted variable fonts (Bricolage Grotesque, Hanken Grotesk)
scripts/            esbuild build and watch/dev server
.impeccable/        Design-system sidecar, config, and final review captures
PRODUCT.md          Product truth and constraints
DESIGN.md           Design system extracted from the built world
```

### Rendering notes

- The dog is meshed procedurally at boot behind the loader (≈6 s on the reference machine); the bundle is ~660 kB minified and contains Three.js.
- Fur uses instanced shell layers per body part, with lower layer counts on small parts (jaw, paw, ear) to keep the triangle budget reasonable (~1.6 M rendered triangles per frame; 250–330 draw calls).
- The renderer caps pixel ratio at 2, uses ACES tone mapping, a 2048px shadow map and one directional key light; if the first few seconds run slow it drops pixel ratio once automatically.
- `prefers-reduced-motion` skips the camera intro, idle drift, dust/wind motion and reveal animations.
- Custom shaders include Three.js `tonemapping_fragment` and `colorspace_fragment` chunks so scene and UI color respond consistently.

## Accessibility

- Skip link to the controls; every button has an accessible name; the canvas is `aria-hidden` decoration.
- Action state is exposed with `aria-pressed`, the live reaction line is a polite live region, and the notes panel is a labelled dialog (`aria-modal`, `aria-hidden`, `aria-expanded` on the opener).
- The notes drawer traps Tab focus, moves focus to its close button when opened, closes on Escape or scrim click, and returns focus to the opener.
- Full keyboard support for camera, all four actions, notes and sound.
- Visible `:focus-visible` ochre outlines on every interactive element and ≥40px touch targets.
- Reduced-motion path verified in the test pass.

## Verification

The final pass was checked in headless Chromium at 1440×900 and 390×844: no console errors, all 30 automated interaction/accessibility/responsive/reduced-motion checks passing, and captured evidence in `.impeccable/review/desktop.png` and `.impeccable/review/mobile.png`.

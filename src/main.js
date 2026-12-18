// Mottle's stage: camera, interaction, sound and the field-journal interface.
import * as THREE from 'three';
import { createDog } from './dog.js';
import { createEnvironment } from './environment.js';
import { createAudio } from './audio.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const tick = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarsePointer = window.matchMedia('(hover: none), (pointer: coarse)').matches;

const body = document.body;
const canvas = $('#scene');
const loader = $('#loader');
const loaderFill = $('#loader-fill');
const loaderStatus = $('#loader-status');
const reactionEl = $('#reaction');
const notes = $('#notes');
const notesOpenBtn = $('#notes-open');
const notesCloseBtn = $('.notes-close');
const soundBtn = $('#sound-toggle');
const resetBtn = $('#reset-view');
const dockButtons = $$('.dock-btn');

const audio = createAudio();

let dog = null;
let environment = null;
let renderer = null;
let scene = null;
let camera = null;
let ready = false;
let failed = false;

/* ------------------------------------------------------------------ */
/*  Loader                                                             */
/* ------------------------------------------------------------------ */

function setProgress(pct, label) {
  if (loaderFill) loaderFill.style.transform = `scaleX(${clamp(pct, 0, 100) / 100})`;
  if (label && loaderStatus) loaderStatus.textContent = label;
}

function fail(message) {
  failed = true;
  loader.classList.add('is-error');
  setProgress(100, message);
}

/* ------------------------------------------------------------------ */
/*  Captions                                                           */
/* ------------------------------------------------------------------ */

let captionTimer = 0;
function say(text, hold = 3400) {
  if (!reactionEl || !text) return;
  reactionEl.textContent = text;
  reactionEl.classList.add('is-visible');
  clearTimeout(captionTimer);
  captionTimer = window.setTimeout(() => {
    reactionEl.classList.remove('is-visible');
  }, hold);
}

/* ------------------------------------------------------------------ */
/*  Dog events                                                         */
/* ------------------------------------------------------------------ */

let petJingled = false;
let fartCaptionIndex = 0;
const fartCaptions = [
  'A quiet toot drifts into the dusk. She blames the lamb chops.',
  'Pffft. She checks behind her with total innocence.',
  'A suspicious cloud rises from the haunches. Nobody moves.',
  'High-country breeze. Definitely not Mottle.',
];

function onDogEvent(e) {
  if (!ready) return;
  switch (e.type) {
    case 'speakStart':
      say('Two sharp barks. The sheep are somewhere else.');
      break;
    case 'bark':
      audio.bark(e.n === 2 ? 0.9 : 1.03);
      break;
    case 'sit':
      updateSitButton(e.value);
      say(e.value ? 'Down on the haunches. Tail sweeping the dust.' : 'Up she gets, ears first.');
      audio.huff();
      break;
    case 'standForSpin':
      say('Up she gets, ears first.');
      audio.huff();
      break;
    case 'spinStart':
      say('One fast turn, then back to work.');
      audio.huff();
      break;
    case 'spinEnd':
      say('Dust settles. Nothing missed.');
      audio.jingle(0.7);
      break;
    case 'petStart':
      petJingled = false;
      say('She leans into your hand.');
      break;
    case 'heart':
      if (!petJingled) {
        petJingled = true;
        audio.jingle(1);
      }
      break;
    case 'sneeze':
      say('A sharp sneeze. Nose boops are serious business.');
      audio.sneeze();
      break;
    case 'fart':
      say(fartCaptions[fartCaptionIndex % fartCaptions.length], 3800);
      fartCaptionIndex += 1;
      audio.fart();
      break;
    default:
      break;
  }
}

function updateSitButton(sitting) {
  const btn = $('[data-action="sit"]');
  if (!btn) return;
  btn.setAttribute('aria-pressed', String(!!sitting));
}

function pulseButton(action) {
  const btn = $(`[data-action="${action}"]`);
  if (!btn) return;
  btn.classList.remove('is-pulsing');
  void btn.offsetWidth;
  btn.classList.add('is-pulsing');
  window.setTimeout(() => btn.classList.remove('is-pulsing'), 900);
}

/* ------------------------------------------------------------------ */
/*  Actions                                                            */
/* ------------------------------------------------------------------ */

function doAction(action) {
  if (!ready || !dog) return;
  audio.unlock();
  if (action === 'speak') {
    dog.speak();
  } else if (action === 'sit') {
    dog.toggleSit();
  } else if (action === 'spin') {
    dog.spin();
  } else if (action === 'pet') {
    dog.pet();
  } else if (action === 'fart') {
    dog.fart();
  }
  pulseButton(action);
}

/* ------------------------------------------------------------------ */
/*  Sound                                                              */
/* ------------------------------------------------------------------ */

let soundOn = true;

function applySound() {
  audio.setMuted(!soundOn);
  body.classList.toggle('sound-on', soundOn);
  if (soundBtn) {
    soundBtn.setAttribute('aria-pressed', String(soundOn));
    soundBtn.setAttribute('aria-label', soundOn ? 'Mute sound' : 'Turn sound on');
    soundBtn.title = soundOn ? 'Mute sound' : 'Turn sound on';
  }
}

function toggleSound() {
  soundOn = !soundOn;
  audio.unlock();
  applySound();
  if (soundOn) audio.jingle(0.5);
}

/* ------------------------------------------------------------------ */
/*  Field notes                                                        */
/* ------------------------------------------------------------------ */

let notesOpen = false;
let lastFocus = null;

function openNotes() {
  if (notesOpen) return;
  notesOpen = true;
  lastFocus = document.activeElement;
  body.classList.add('notes-open');
  notes.setAttribute('aria-hidden', 'false');
  notesOpenBtn.setAttribute('aria-expanded', 'true');
  window.setTimeout(() => notesCloseBtn?.focus(), 380);
}

function closeNotes() {
  if (!notesOpen) return;
  notesOpen = false;
  body.classList.remove('notes-open');
  notes.setAttribute('aria-hidden', 'true');
  notesOpenBtn.setAttribute('aria-expanded', 'false');
  if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
}

notes.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab') return;
  const focusables = $$('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])', notes)
    .filter((el) => !el.disabled && el.offsetParent !== null);
  if (!focusables.length) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
});

notesOpenBtn.addEventListener('click', () => { audio.unlock(); openNotes(); });
$$('[data-close-notes]').forEach((el) => el.addEventListener('click', closeNotes));

/* ------------------------------------------------------------------ */
/*  Camera controls                                                    */
/* ------------------------------------------------------------------ */

const isMobile = () => window.matchMedia('(max-width: 720px)').matches;

function framing() {
  if (isMobile()) {
    return { target: new THREE.Vector3(-0.02, 0.1, -0.02), az: 0.64, pol: 1.46, rad: 5.3 };
  }
  return { target: new THREE.Vector3(-0.34, 0.445, 0.0), az: 0.72, pol: 1.435, rad: 2.95 };
}

const controls = {
  target: new THREE.Vector3(),
  az: 0,
  pol: 0,
  rad: 0,
  azT: 0,
  polT: 0,
  radT: 0,
  dragging: false,
  moved: false,
  userMoved: false,
  lastInteraction: 0,
  intro: null,
  downX: 0,
  downY: 0,
  downTime: 0,
  lastX: 0,
  lastY: 0,
  pointers: new Map(),
  pinchDist: 0,
};

function applyFraming({ snap = true } = {}) {
  const f = framing();
  controls.target.copy(f.target);
  if (snap) {
    controls.az = controls.azT = f.az;
    controls.pol = controls.polT = f.pol;
    controls.rad = controls.radT = f.rad;
  } else {
    controls.azT = f.az;
    controls.polT = f.pol;
    controls.radT = f.rad;
  }
  controls.userMoved = false;
  controls.intro = null;
}

function startIntro() {
  if (reducedMotion) {
    applyFraming({ snap: true });
    return;
  }
  const f = framing();
  controls.target.copy(f.target);
  controls.az = f.az - 0.26;
  controls.pol = f.pol + 0.045;
  controls.rad = f.rad + 1.15;
  controls.azT = f.az;
  controls.polT = f.pol;
  controls.radT = f.rad;
  controls.intro = { t: 0, dur: 2.9, from: { az: controls.az, pol: controls.pol, rad: controls.rad } };
  controls.userMoved = false;
}

function resetView() {
  const f = framing();
  controls.target.copy(f.target);
  controls.azT = f.az;
  controls.polT = f.pol;
  controls.radT = f.rad;
  controls.intro = null;
  controls.userMoved = false;
  controls.lastInteraction = performance.now();
}

function clampControls() {
  controls.polT = clamp(controls.polT, 0.34, 1.49);
  controls.radT = clamp(controls.radT, 1.7, 4.9);
}

function beginDrag(x, y) {
  controls.dragging = true;
  controls.moved = false;
  controls.lastX = x;
  controls.lastY = y;
  controls.downX = x;
  controls.downY = y;
  controls.downTime = performance.now();
  controls.intro = null;
  controls.userMoved = true;
  controls.lastInteraction = performance.now();
}

function endDrag() {
  controls.dragging = false;
  controls.moved = false;
  controls.pinchDist = 0;
  body.classList.remove('is-dragging');
}

canvas.addEventListener('pointerdown', (e) => {
  if (!ready) return;
  audio.unlock();
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  canvas.setPointerCapture?.(e.pointerId);
  controls.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (controls.pointers.size === 1) {
    beginDrag(e.clientX, e.clientY);
  } else {
    controls.moved = true;
    controls.dragging = true;
    controls.pinchDist = 0;
  }
});

canvas.addEventListener('pointermove', (e) => {
  const p = controls.pointers.get(e.pointerId);
  if (!p) {
    if (e.pointerType === 'mouse') scheduleHover(e);
    return;
  }
  const dx = e.clientX - p.x;
  const dy = e.clientY - p.y;
  p.x = e.clientX;
  p.y = e.clientY;

  if (controls.pointers.size === 1) {
    const totalX = e.clientX - controls.downX;
    const totalY = e.clientY - controls.downY;
    if (!controls.moved && Math.hypot(totalX, totalY) > 4) {
      controls.moved = true;
      body.classList.add('is-dragging');
    }
    if (controls.moved) {
      controls.azT -= dx * 0.0054;
      controls.polT -= dy * 0.004;
      clampControls();
      controls.lastInteraction = performance.now();
    }
  } else if (controls.pointers.size === 2) {
    const pts = Array.from(controls.pointers.values());
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    if (controls.pinchDist > 0 && dist > 0) {
      controls.radT *= controls.pinchDist / dist;
      clampControls();
      controls.lastInteraction = performance.now();
    }
    controls.pinchDist = dist;
  }
});

function releasePointer(e) {
  const p = controls.pointers.get(e.pointerId);
  if (!p) return;
  const wasTap = !controls.moved && performance.now() - controls.downTime < 650 && controls.pointers.size === 1;
  controls.pointers.delete(e.pointerId);
  if (controls.pointers.size === 0) {
    if (wasTap) handleTap(e.clientX, e.clientY);
    endDrag();
  } else {
    controls.pinchDist = 0;
  }
}

canvas.addEventListener('pointerup', releasePointer);
canvas.addEventListener('pointercancel', (e) => {
  controls.pointers.delete(e.pointerId);
  if (controls.pointers.size === 0) endDrag();
});

canvas.addEventListener('pointerleave', (e) => {
  if (e.pointerType === 'mouse' && !controls.dragging) body.classList.remove('is-hovering-dog');
});

canvas.addEventListener('wheel', (e) => {
  if (!ready) return;
  e.preventDefault();
  controls.intro = null;
  controls.userMoved = true;
  controls.radT *= Math.exp(e.deltaY * 0.0011);
  clampControls();
  controls.lastInteraction = performance.now();
}, { passive: false });

/* ------------------------------------------------------------------ */
/*  Raycasting: gaze, hover, taps                                      */
/* ------------------------------------------------------------------ */

const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();
const hitProxies = [];
let hoverTimer = 0;
let lastHoverCheck = 0;

function buildHitProxies(root) {
  const material = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false });
  const add = (radius, pos, scale) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(radius, 10, 8), material);
    m.position.set(...pos);
    m.scale.set(...scale);
    m.userData.hit = true;
    root.add(m);
    hitProxies.push(m);
  };
  add(0.068, [0, 0.763, 0.742], [1.15, 1, 1]); // nose
  add(0.175, [0, 0.8, 0.51], [0.84, 1.02, 1.1]); // head
  add(0.32, [0, 0.48, -0.06], [0.56, 0.84, 1.2]); // body
}

function setRayFromEvent(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNdc, camera);
}

function dogHitAt(clientX, clientY) {
  if (!dog || !hitProxies.length) return null;
  setRayFromEvent(clientX, clientY);
  dog.root.updateMatrixWorld(true);
  const hits = raycaster.intersectObjects(hitProxies, false);
  if (!hits.length) return null;
  return hits[0].object;
}

function scheduleHover(e) {
  const now = performance.now();
  if (now - lastHoverCheck < 90) return;
  lastHoverCheck = now;
  clearTimeout(hoverTimer);
  hoverTimer = window.setTimeout(() => {
    if (!ready) return;
    const hit = dogHitAt(e.clientX, e.clientY);
    body.classList.toggle('is-hovering-dog', !!hit);
  }, 40);
}

function handleTap(x, y) {
  const hit = dogHitAt(x, y);
  if (!hit) return;
  audio.unlock();
  const isNose = hit.position.z > 0.72 && Math.abs(hit.position.x) < 0.12;
  if (isNose) {
    dog.boop();
  } else {
    dog.pet();
    say('She leans into your hand.');
    audio.jingle(0.9);
  }
}

window.addEventListener('pointermove', (e) => {
  if (!dog || !ready) return;
  const nx = (e.clientX / window.innerWidth) * 2 - 1;
  const ny = (e.clientY / window.innerHeight) * 2 - 1;
  dog.setPointer(nx, ny, true);
  if (e.pointerType === 'mouse' && !controls.dragging && e.target === canvas) scheduleHover(e);
});

window.addEventListener('pointerleave', () => {
  dog?.setPointer(0, 0, false);
});

/* ------------------------------------------------------------------ */
/*  Buttons and keys                                                   */
/* ------------------------------------------------------------------ */

dockButtons.forEach((btn) => {
  btn.addEventListener('click', () => doAction(btn.dataset.action));
});

resetBtn.addEventListener('click', () => {
  audio.unlock();
  resetView();
});
soundBtn.addEventListener('click', toggleSound);

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (notesOpen) {
    if (e.key === 'Escape') closeNotes();
    return;
  }
  if (e.key === 'Escape') {
    closeNotes();
    return;
  }
  if (!ready) return;
  const key = e.key;
  if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown') {
    e.preventDefault();
    controls.intro = null;
    controls.userMoved = true;
    controls.lastInteraction = performance.now();
    if (key === 'ArrowLeft') controls.azT += 0.12;
    if (key === 'ArrowRight') controls.azT -= 0.12;
    if (key === 'ArrowUp') controls.polT -= 0.08;
    if (key === 'ArrowDown') controls.polT += 0.08;
    clampControls();
    return;
  }
  if (key === '+' || key === '=') {
    controls.radT *= 0.9;
    clampControls();
    return;
  }
  if (key === '-' || key === '_') {
    controls.radT *= 1.1;
    clampControls();
    return;
  }
  if (key === '1') doAction('speak');
  else if (key === '2') doAction('sit');
  else if (key === '3') doAction('spin');
  else if (key === '4') doAction('pet');
  else if (key === '5') doAction('fart');
  else if (key === 'r' || key === 'R') resetView();
  else if (key === 'n' || key === 'N') openNotes();
  else if (key === 'm' || key === 'M') toggleSound();
});

window.addEventListener('pointerdown', () => audio.unlock(), { once: true });

/* ------------------------------------------------------------------ */
/*  Render loop                                                        */
/* ------------------------------------------------------------------ */

const clock = new THREE.Timer();
let frameCount = 0;
let slowFrames = 0;
let adapted = false;

function updateControls(dt, elapsed) {
  if (controls.intro) {
    const it = controls.intro;
    it.t += dt;
    const p = clamp(it.t / it.dur, 0, 1);
    const e = 1 - Math.pow(1 - p, 3);
    controls.az = lerp(it.from.az, controls.azT, e);
    controls.pol = lerp(it.from.pol, controls.polT, e);
    controls.rad = lerp(it.from.rad, controls.radT, e);
    if (p >= 1) controls.intro = null;
  } else {
    const k = controls.dragging ? 18 : 6.5;
    const f = 1 - Math.exp(-k * dt);
    controls.az += (controls.azT - controls.az) * f;
    controls.pol += (controls.polT - controls.pol) * f;
    controls.rad += (controls.radT - controls.rad) * f;
  }

  const idleFor = performance.now() - controls.lastInteraction;
  let sway = 0;
  if (!reducedMotion && !controls.dragging && !controls.intro && idleFor > 2600) {
    const amount = clamp((idleFor - 2600) / 2400, 0, 1);
    sway = Math.sin(elapsed * 0.11) * 0.02 * amount;
  }

  const az = controls.az + sway;
  const sp = Math.sin(controls.pol);
  camera.position.set(
    controls.target.x + controls.rad * sp * Math.sin(az),
    controls.target.y + controls.rad * Math.cos(controls.pol),
    controls.target.z + controls.rad * sp * Math.cos(az)
  );
  camera.lookAt(controls.target);
}

function animate() {
  requestAnimationFrame(animate);
  if (!renderer || !scene || !camera || failed) return;
  clock.update();
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.getElapsed();

  environment?.update(dt, elapsed);
  dog?.update(dt, elapsed);
  if (ready) updateControls(dt, elapsed);
  renderer.render(scene, camera);

  // one-time adaptive resolution if the scene is struggling
  if (ready && !adapted) {
    frameCount += 1;
    if (frameCount > 60) {
      if (dt > 0.028) slowFrames += 1;
      if (frameCount > 200) {
        adapted = true;
        if (slowFrames > 45 && renderer.getPixelRatio() > 1.2) {
          renderer.setPixelRatio(1.15);
          resize();
        }
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/*  Resize                                                             */
/* ------------------------------------------------------------------ */

let lastMobile = isMobile();

function resize() {
  if (!renderer || !camera) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

window.addEventListener('resize', () => {
  if (!renderer) return;
  const mobile = isMobile();
  resize();
  if (mobile !== lastMobile) {
    lastMobile = mobile;
    applyFraming({ snap: !ready });
    if (ready) {
      controls.intro = null;
      controls.userMoved = false;
    }
  }
});

/* ------------------------------------------------------------------ */
/*  Boot                                                               */
/* ------------------------------------------------------------------ */

async function boot() {
  await tick();
  setProgress(3, 'Setting the light');

  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
  } catch (err) {
    console.error(err);
    fail('This browser could not start WebGL.');
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarsePointer ? 1.75 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(32, window.innerWidth / window.innerHeight, 0.08, 200);
  applyFraming({ snap: true });

  dockButtons.forEach((b) => { b.disabled = true; });
  applySound();

  try {
    await tick();
    setProgress(6, 'Reading the yard');
    environment = createEnvironment(scene, renderer, { reducedMotion });
    setProgress(12, 'Waking up');
    await tick();

    dog = await createDog({
      onProgress: (p, label) => {
        const pct = 12 + clamp(p / 12.5, 0, 1) * 82;
        setProgress(pct, label || 'Waking up');
      },
      onEvent: onDogEvent,
    });

    scene.add(dog.root);
    scene.add(dog.effects);
    buildHitProxies(dog.root);

    setProgress(96, 'Shaking off the dust');
    await Promise.race([
      document.fonts?.ready || Promise.resolve(),
      new Promise((r) => setTimeout(r, 900)),
    ]);
    await tick();
    setProgress(100, 'Good dog');

    await new Promise((r) => setTimeout(r, 420));
    reveal();
  } catch (err) {
    console.error(err);
    fail('The scene failed to load. Please refresh.');
    return;
  }

  animate();
}

function reveal() {
  ready = true;
  dockButtons.forEach((b) => { b.disabled = false; });
  body.classList.remove('is-loading');
  body.classList.add('is-ready');
  startIntro();
  window.setTimeout(() => say("She's watching the gate.", 4400), 1500);
  applySound();
}

boot();

// Mottle — sculpt, rig and animate the blue heeler × border collie.
import * as THREE from 'three';
import { surfaceGeometry, toLocal, addPlanarUV, smoothstep, clamp, mix } from './sdf.js';
import * as Shapes from './dogShapes.js';
import { PIV, TAIL_PTS } from './dogShapes.js';
import { createFurSystem, applyCoat, buildFurryPart } from './fur.js';
import { C, earCoat, classifyKind, blueRoan, tanColor } from './coat.js';
import {
  makeNoseNormal, makeLeatherNormal, makeIrisTexture, makeTagTexture,
} from './textures.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const tick = () => new Promise((r) => setTimeout(r, 0));
const damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));

const LAYERS = {
  torso: 9, neck: 8, head: 7, jaw: 4,
  frontUpper: 6, frontLower: 6,
  hindThigh: 8, hindShin: 6, hindMeta: 5, hindPaw: 3,
  tail: 6, ear: 4,
};

const SIT = {
  drop: 0.215, shiftZ: 0.052, body: 0.62,
  frontUpper: 0.62,
  hindThigh: 0.2, hindShin: 0.99, hindMeta: -1.55, hindPaw: 0.98,
  tail: [0.56, 0.22, 0.16, 0.08, -0.04, -0.04],
  tailYaw: [0.12, 0.1, 0.08, 0.06, 0.04, 0.02],
};

/* ------------------------------------------------------------------ */
/*  Small geometry helpers                                             */
/* ------------------------------------------------------------------ */

function gridGeometry(rows, cols, posFn, uvFn, flip = false) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const u = i / (cols - 1), v = j / (rows - 1);
      const p = posFn(u, v);
      pos.push(p[0], p[1], p[2]);
      const t = uvFn ? uvFn(u, v) : [u, v];
      uv.push(t[0], t[1]);
    }
  }
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
      if (!flip) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Spherical cap facing +Z, UV-mapped as a planar disc. */
function sphericalCapGeometry(radius, halfAngle, segs = 48, rings = 10) {
  const pos = [], uv = [], idx = [];
  const sinMax = Math.sin(halfAngle);
  pos.push(0, 0, radius); uv.push(0.5, 0.5);
  for (let r = 1; r <= rings; r++) {
    const phi = (r / rings) * halfAngle;
    const sp = Math.sin(phi), cp = Math.cos(phi);
    for (let s = 0; s < segs; s++) {
      const th = (s / segs) * Math.PI * 2;
      const x = sp * Math.cos(th), y = sp * Math.sin(th);
      pos.push(x * radius, y * radius, cp * radius);
      uv.push(0.5 + 0.5 * (x / sinMax) * 0.985, 0.5 + 0.5 * (y / sinMax) * 0.985);
    }
  }
  for (let s = 0; s < segs; s++) idx.push(0, 1 + s, 1 + ((s + 1) % segs));
  for (let r = 1; r < rings; r++) {
    const a0 = 1 + (r - 1) * segs, b0 = 1 + r * segs;
    for (let s = 0; s < segs; s++) {
      const s1 = (s + 1) % segs;
      idx.push(a0 + s, b0 + s, a0 + s1, a0 + s1, b0 + s, b0 + s1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function ellipseRingGeometry(inner, outer, segs = 64, z = 0) {
  const pos = [], idx = [], uv = [];
  for (let s = 0; s < segs; s++) {
    const a = (s / segs) * Math.PI * 2;
    const c = Math.cos(a), sn = Math.sin(a);
    pos.push(inner[0] * c, inner[1] * sn, z);
    pos.push(outer[0] * c, outer[1] * sn, z);
    uv.push(0.5 + 0.5 * c, 0.5 + 0.5 * sn, 0.5 + 0.5 * c, 0.5 + 0.5 * sn);
  }
  for (let s = 0; s < segs; s++) {
    const a = s * 2, b = ((s + 1) % segs) * 2;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Spherical lid skin around the eye. The inner edge follows an almond aperture curve in
 * longitude so the opening reads as a lidded eye rather than a round bead. Origin is the
 * eye centre; rotate the mesh about X to blink.
 */
function eyeLidGeometry(sphereR, lonMax, phiCenter, aperture, outerPhi, upper, rows = 12, cols = 24) {
  const pos = [], idx = [];
  for (let j = 0; j < rows; j++) {
    const s = j / (rows - 1);
    for (let i = 0; i < cols; i++) {
      const u = (i / (cols - 1)) * 2 - 1;
      const lam = u * lonMax;
      const open = aperture * Math.sqrt(Math.max(0, 1 - u * u));
      const edge = phiCenter + (upper ? open : -open);
      const phi = edge + s * (outerPhi - edge);
      const cp = Math.cos(phi);
      pos.push(sphereR * cp * Math.sin(lam), sphereR * Math.sin(phi), sphereR * cp * Math.cos(lam));
    }
  }
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
      if (upper) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function fixWinding(geometry, wantZSign) {
  geometry.computeVertexNormals();
  const n = geometry.getAttribute('normal');
  let sum = 0;
  for (let i = 0; i < n.count; i++) sum += n.getZ(i);
  if (Math.sign(sum) !== wantZSign) {
    const idx = geometry.getIndex();
    const arr = idx.array;
    for (let i = 0; i < arr.length; i += 3) { const t = arr[i + 1]; arr[i + 1] = arr[i + 2]; arr[i + 2] = t; }
    idx.needsUpdate = true;
    geometry.computeVertexNormals();
  }
}

/* ------------------------------------------------------------------ */
/*  Dog builder                                                        */
/* ------------------------------------------------------------------ */

export async function createDog({ onProgress = () => {}, onEvent = () => {} } = {}) {
  const fur = createFurSystem();
  const root = new THREE.Group();
  root.name = 'Mottle';
  // stockier working-dog proportions: broader, a touch lower to the ground
  root.scale.set(1.045, 0.94, 1.0);
  const effects = new THREE.Group();
  effects.name = 'MottleEffects';
  const clickTargets = [];
  const disposables = [];
  let tongue = null;
  const teethMat = new THREE.MeshStandardMaterial({ color: 0xe8ddc8, roughness: 0.3, metalness: 0, envMapIntensity: 0.8 });

  let progress = 0;
  const step = async (label, work) => {
    onProgress(progress, label);
    await tick();
    const res = await work();
    progress += 1;
    onProgress(progress, label);
    return res;
  };
  onProgress(0, 'Waking up');

  /* ---------- Skeleton groups (rest pivots are global dog-space) ---------- */
  const body = new THREE.Group();
  body.name = 'body';
  body.position.fromArray(PIV.body);
  root.add(body);

  const neck = new THREE.Group();
  neck.name = 'neck';
  neck.position.fromArray(sub(PIV.neck, PIV.body));
  neck.rotation.order = 'YXZ';
  body.add(neck);

  const head = new THREE.Group();
  head.name = 'head';
  head.position.fromArray(sub(PIV.head, PIV.neck));
  head.rotation.order = 'YXZ';
  head.scale.setScalar(1.06);
  neck.add(head);

  /* ---------- Generic furry SDF part ---------- */
  async function addFurryPart({ name, partName, parent, parentPivot, pivot, spec, side, layers, coatExtra = 0, sdfScale = 1 }) {
    const sdf = side !== undefined ? (x, y, z) => spec.sdf(x, y, z, side) : spec.sdf;
    const geo = surfaceGeometry({ min: spec.min, max: spec.max, res: spec.res, sdf, aoScale: sdfScale });
    applyCoat(geo, partName, { extraCoat: coatExtra });
    toLocal(geo, pivot);
    const group = new THREE.Group();
    group.name = name;
    group.position.fromArray(sub(pivot, parentPivot));
    group.userData.part = partName;
    const furry = buildFurryPart(geo, fur, layers);
    group.add(furry);
    parent.add(group);
    group.traverse((o) => { if (o.isMesh && !o.isInstancedMesh) { o.userData.part = partName; clickTargets.push(o); } });
    disposables.push(geo);
    return group;
  }

  /* ---------- 1. Torso ---------- */
  const torso = await step('Shaping the barrel chest', async () => {
    const g = await addFurryPart({
      name: 'torso', partName: 'torso', parent: body, parentPivot: PIV.body, pivot: PIV.body,
      spec: Shapes.TORSO, layers: LAYERS.torso, sdfScale: 0.9,
    });
    return g;
  });

  /* ---------- 2. Neck ---------- */
  await step('Ruffling the neck', async () => {
    await addFurryPart({
      name: 'neckGeo', partName: 'neck', parent: neck, parentPivot: PIV.neck, pivot: PIV.neck,
      spec: Shapes.NECK, layers: LAYERS.neck,
    });
  });

  /* ---------- 3. Head ---------- */
  await step('Sculpting the skull and muzzle', async () => {
    await addFurryPart({
      name: 'skull', partName: 'head', parent: head, parentPivot: PIV.head, pivot: PIV.head,
      spec: Shapes.HEAD, layers: LAYERS.head, sdfScale: 0.86,
    });
  });

  /* ---------- 4. Jaw ---------- */
  const jaw = await step('Setting the jaw', async () => {
    const g = await addFurryPart({
      name: 'jaw', partName: 'jaw', parent: head, parentPivot: PIV.head, pivot: PIV.jaw,
      spec: Shapes.JAW, layers: LAYERS.jaw, sdfScale: 0.82,
    });
    return g;
  });

  /* ---------- 5. Hind legs (thigh → shin → metatarsus → paw) ---------- */
  const legs = {};
  await step('Building the hind legs', async () => {
    for (const side of [1, -1]) {
      const tag = side > 0 ? 'hl' : 'hr';
      const hp = side > 0 ? PIV.hindL : PIV.hindR;
      const partPrefix = side > 0 ? 'hind' : 'hind';
      const thigh = await addFurryPart({
        name: `${tag}Thigh`, partName: 'hindThigh', parent: body, parentPivot: PIV.body, pivot: hp.H,
        spec: Shapes.HIND_THIGH, side, layers: LAYERS.hindThigh, coatExtra: 0,
      });
      const shin = await addFurryPart({
        name: `${tag}Shin`, partName: 'hindShin', parent: thigh, parentPivot: hp.H, pivot: hp.K,
        spec: Shapes.HIND_SHIN, side, layers: LAYERS.hindShin,
      });
      const metaPivot = [side * 0.102, 0.036, -0.262];
      const meta = await addFurryPart({
        name: `${tag}Meta`, partName: 'hindMeta', parent: shin, parentPivot: hp.K, pivot: hp.A,
        spec: Shapes.HIND_META, side, layers: LAYERS.hindMeta,
      });
      const paw = await addFurryPart({
        name: `${tag}Paw`, partName: 'hindPaw', parent: meta, parentPivot: hp.A, pivot: metaPivot,
        spec: Shapes.HIND_PAW, side, layers: LAYERS.hindPaw,
      });
      addClaws(paw, metaPivot, side * 0.102, -0.246, 'hind');
      legs[tag] = { thigh, shin, meta, paw };
    }
  });

  /* ---------- 6. Front legs ---------- */
  await step('Building the front legs', async () => {
    for (const side of [1, -1]) {
      const tag = side > 0 ? 'fl' : 'fr';
      const fp = side > 0 ? PIV.frontL : PIV.frontR;
      const upper = await addFurryPart({
        name: `${tag}Upper`, partName: 'frontUpper', parent: body, parentPivot: PIV.body, pivot: fp.S,
        spec: Shapes.FRONT_UPPER, side, layers: LAYERS.frontUpper,
      });
      const lower = await addFurryPart({
        name: `${tag}Lower`, partName: 'frontLower', parent: upper, parentPivot: fp.S, pivot: fp.E,
        spec: Shapes.FRONT_LOWER, side, layers: LAYERS.frontLower,
      });
      addClaws(lower, fp.E, side * 0.094, 0.264, 'front');
      legs[tag] = { upper, lower };
    }
  });

  /* ---------- 7. Tail ---------- */
  const tailSegs = [];
  await step('Letting the plume down', async () => {
    for (let i = 0; i < 6; i++) {
      const spec = Shapes.tailSegment(i);
      const parentPivot = i === 0 ? PIV.body : TAIL_PTS[i - 1];
      const parent = i === 0 ? body : tailSegs[i - 1];
      const seg = await addFurryPart({
        name: `tail${i}`, partName: `tail${i}`, parent, parentPivot, pivot: TAIL_PTS[i],
        spec, layers: LAYERS.tail, coatExtra: i,
      });
      tailSegs.push(seg);
    }
  });

  /* ---------- 8. Nose ---------- */
  const noseNormal = makeNoseNormal();
  await step('Shaping the nose leather', async () => {
    const geo = surfaceGeometry({
      min: Shapes.NOSE.min, max: Shapes.NOSE.max, res: Shapes.NOSE.res, sdf: Shapes.NOSE.sdf, ao: true, aoScale: 0.8,
    });
    addPlanarUV(geo, 'x', 'y', 26, [0.5, 0.5]);
    toLocal(geo, PIV.nose);
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#151517'),
      roughness: 0.52,
      metalness: 0.0,
      clearcoat: 0.34,
      clearcoatRoughness: 0.32,
      normalMap: noseNormal,
      normalScale: new THREE.Vector2(0.8, 0.8),
      envMapIntensity: 0.72,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'nose';
    mesh.userData.part = 'nose';
    mesh.position.fromArray(sub(PIV.nose, PIV.head));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    head.add(mesh);
    clickTargets.push(mesh);

    // dark nostril wells tucked inside the carved openings
    const wellMat = new THREE.MeshStandardMaterial({ color: 0x040405, roughness: 0.95 });
    const wellGeo = new THREE.SphereGeometry(0.0056, 14, 10);
    for (const sx of [1, -1]) {
      const w = new THREE.Mesh(wellGeo, wellMat);
      w.position.fromArray(sub([sx * 0.0108, 0.7668, 0.7505], PIV.head));
      w.scale.set(0.95, 1.0, 1.1);
      head.add(w);
    }

    // philtrum: the groove from nose to lip
    const grooveMat = new THREE.MeshStandardMaterial({ color: 0x151213, roughness: 0.72 });
    const grooveCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.748, 0.756),
      new THREE.Vector3(0, 0.742, 0.747),
      new THREE.Vector3(0, 0.7365, 0.736),
    ].map((v) => v.sub(new THREE.Vector3(...PIV.head))));
    const groove = new THREE.Mesh(new THREE.TubeGeometry(grooveCurve, 10, 0.0011, 6, false), grooveMat);
    head.add(groove);
  });

  /* ---------- 9. Eyes ---------- */
  const eyes = {};
  await step('Setting the odd eyes', async () => {
    for (const side of [1, -1]) {
      const tag = side > 0 ? 'L' : 'R';
      const center = side > 0 ? PIV.eyeL : PIV.eyeR;
      eyes[tag] = buildEye(side, center, side > 0 ? 'blue' : 'amber', head);
    }
  });

  /* ---------- 10. Ears ---------- */
  const ears = {};
  await step('Folding the ears', async () => {
    for (const side of [1, -1]) {
      const tag = side > 0 ? 'L' : 'R';
      const base = side > 0 ? PIV.earL : PIV.earR;
      const g = buildEar(side, base, fur, head);
      ears[tag] = g;
    }
  });

  /* ---------- 11. Mouth, teeth, tongue, whiskers ---------- */
  await step('Adding whiskers and expression', async () => {
    buildMouthDetails();
    buildWhiskers();
  });

  /* ---------- 12. Collar, buckle & brass tag ---------- */
  let tagPivot = null;
  await step('Buckling the collar', async () => {
    const collar = buildCollar(neck);
    tagPivot = collar.tagPivot;
  });

  buildExtraToes();

  /* ------------------------------------------------------------------ */
  /*  Claws and toe details                                              */
  /* ------------------------------------------------------------------ */

  function addClaws(parent, pivot, xc, cz, kind) {
    const offs = [-0.0186, -0.0062, 0.0062, 0.0186];
    const fwd = [0.024, 0.034, 0.034, 0.024];
    const mat = new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.42, metalness: 0.02 });
    const geo = new THREE.ConeGeometry(0.0027, 0.014, 7);
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(geo, mat);
      const gx = xc + offs[i] * 1.04;
      const gy = 0.0135;
      const gz = cz + fwd[i] + 0.026;
      m.position.fromArray(sub([gx, gy, gz], pivot));
      m.rotation.x = Math.PI / 2 + 0.42;
      m.rotation.z = (i - 1.5) * -0.06;
      m.castShadow = true;
      if (kind === 'hind') m.rotation.x += 0.02;
      parent.add(m);
    }
  }

  function buildExtraToes() {
    // no-op hook kept for clarity: dewclaws could be added here
  }

  /* ------------------------------------------------------------------ */
  /*  Eyes                                                               */
  /* ------------------------------------------------------------------ */

  function buildEye(side, center, irisKind, parent) {
    const eyeRoot = new THREE.Group();
    eyeRoot.name = `eye${side > 0 ? 'L' : 'R'}`;
    eyeRoot.position.fromArray(sub(center, PIV.head));
    eyeRoot.userData.part = 'eye';
    parent.add(eyeRoot);

    const staticPivot = new THREE.Group();
    staticPivot.rotation.order = 'YXZ';
    const baseYaw = side * 0.11;
    const basePitch = 0.02;
    staticPivot.rotation.set(basePitch, baseYaw, -side * 0.04);
    staticPivot.position.z = -0.0018; // seat the eye deeper behind the lids
    eyeRoot.add(staticPivot);

    const aim = new THREE.Group();
    staticPivot.add(aim);

    // dark sclera behind the iris
    const scleraMat = new THREE.MeshPhysicalMaterial({
      color: 0x090807, roughness: 0.55, metalness: 0, clearcoat: 0.2, clearcoatRoughness: 0.35, envMapIntensity: 0.35,
    });
    const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.0166, 36, 24), scleraMat);
    aim.add(sclera);

    // iris cap
    const irisTex = makeIrisTexture(irisKind);
    const irisMat = new THREE.MeshPhysicalMaterial({
      map: irisTex, roughness: 0.3, metalness: 0, clearcoat: 0.9, clearcoatRoughness: 0.04, envMapIntensity: 1.05,
    });
    const iris = new THREE.Mesh(sphericalCapGeometry(0.0172, 1.0, 48, 8), irisMat);
    aim.add(iris);

    // soft cornea gloss
    const corneaMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, transparent: true, opacity: 0.055, roughness: 0.02, metalness: 0,
      clearcoat: 1.0, clearcoatRoughness: 0.01, envMapIntensity: 2.0, depthWrite: false,
    });
    const cornea = new THREE.Mesh(sphericalCapGeometry(0.0182, 0.9, 36, 6), corneaMat);
    cornea.renderOrder = 6;
    aim.add(cornea);

    // Fur-matched lids give the eye an almond aperture and hide the socket rim.
    const lidR = 0.0194;
    const lonMax = 0.82, phiCenter = 0.05, aperture = 0.33;
    const lidMat = new THREE.MeshStandardMaterial({ color: 0x1a222c, roughness: 0.92, metalness: 0 });
    const upperGeo = eyeLidGeometry(lidR, lonMax, phiCenter, aperture, 1.22, true);
    const lowerGeo = eyeLidGeometry(lidR, lonMax, phiCenter, aperture, -1.28, false);
    const upperLid = new THREE.Mesh(upperGeo, lidMat);
    const lowerLid = new THREE.Mesh(lowerGeo, lidMat);
    upperLid.castShadow = false;
    lowerLid.castShadow = false;
    staticPivot.add(upperLid, lowerLid);

    const api = { eyeRoot, staticPivot, aim, upperLid, lowerLid, baseYaw, basePitch, side };
    // make the eye clickable for petting
    eyeRoot.traverse((o) => { if (o.isMesh) { o.userData.part = 'eye'; clickTargets.push(o); } });
    return api;
  }

  /* ------------------------------------------------------------------ */
  /*  Ears                                                               */
  /* ------------------------------------------------------------------ */

  function buildEar(side, base, furSystem, parent) {
    const H = 0.108, NU = 18, NV = 26;
    const foldAmt = side > 0 ? 0.62 : 0.24;
    const tipFold = (v) => Math.pow(smoothstep(0.64, 1.0, v), 1.8);
    const curveY = (v) => v * H - 0.032 * foldAmt * tipFold(v) - 0.01 * (1 - v);
    const curveZ = (v) => -0.012 * Math.sin(v * Math.PI * 0.86) + 0.026 * foldAmt * tipFold(v);
    const curveX = (v) => side * (0.028 * foldAmt * tipFold(v) + 0.008 * Math.pow(v, 1.65));
    const halfW = (v) => 0.052 * Math.pow(1 - v, 0.62) * (0.66 + 0.34 * smoothstep(0, 0.28, v));
    const thick = (v) => 0.006 * (1 - 0.5 * v) + 0.0018;
    const cupZ = (u, v) => 0.015 * u * u * (1 - 0.45 * v) + 0.004 * (1 - v);

    const point = (u, v, outer) => {
      const x = curveX(v) + u * halfW(v);
      const y = curveY(v) - 0.004 * (1 - u * u) * (1 - v);
      const zi = curveZ(v) + cupZ(u, v) + 0.012;
      const z = outer ? zi - thick(v) : zi;
      return [x, y, z];
    };

    const earGroup = new THREE.Group();
    earGroup.name = `ear${side > 0 ? 'L' : 'R'}`;
    earGroup.position.fromArray(sub(base, PIV.head));
    parent.add(earGroup);

    // outer (back, furred) surface
    const outerPos = [], outerUV = [], outerIdx = [];
    const innerPos = [], innerUV = [], innerIdx = [];
    for (let j = 0; j < NV; j++) {
      const v = j / (NV - 1);
      for (let i = 0; i < NU; i++) {
        const u = (i / (NU - 1)) * 2 - 1;
        const po = point(u, v, true);
        const pi = point(u * 0.74, v * 0.94 + 0.025, false);
        outerPos.push(...po); outerUV.push(u * 0.5 + 0.5, v);
        innerPos.push(...pi); innerUV.push(u * 0.5 + 0.5, v);
      }
    }
    for (let j = 0; j < NV - 1; j++) {
      for (let i = 0; i < NU - 1; i++) {
        const a = j * NU + i, b = a + 1, c = a + NU, d = c + 1;
        outerIdx.push(a, c, b, b, c, d);
        innerIdx.push(a, b, c, b, d, c);
      }
    }
    // close the two long edges with a thin rim strip geometry
    const rimPos = [], rimIdx = [];
    for (let j = 0; j < NV; j++) {
      const v = j / (NV - 1);
      for (const uEdge of [-1, 1]) {
        const po = point(uEdge, v, true), pi = point(uEdge, v, false);
        rimPos.push(...po, ...pi);
      }
    }
    for (let e = 0; e < 2; e++) {
      for (let j = 0; j < NV - 1; j++) {
        const a = (j * 2 + e) * 2, b = ((j + 1) * 2 + e) * 2;
        rimIdx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const rimGeo = new THREE.BufferGeometry();
    rimGeo.setAttribute('position', new THREE.Float32BufferAttribute(rimPos, 3));
    rimGeo.setIndex(rimIdx);
    rimGeo.computeVertexNormals();
    disposables.push(rimGeo);

    const outerGeo = new THREE.BufferGeometry();
    outerGeo.setAttribute('position', new THREE.Float32BufferAttribute(outerPos, 3));
    outerGeo.setAttribute('uv', new THREE.Float32BufferAttribute(outerUV, 2));
    outerGeo.setIndex(outerIdx);
    outerGeo.computeVertexNormals();

    // global rest approximation for the ear's coat + strand noise
    const rest = new Float32Array(outerPos.length);
    for (let i = 0; i < outerPos.length; i += 3) {
      rest[i] = base[0] + outerPos[i];
      rest[i + 1] = base[1] + outerPos[i + 1];
      rest[i + 2] = base[2] + outerPos[i + 2];
    }
    outerGeo.setAttribute('aRest', new THREE.BufferAttribute(rest, 3));
    outerGeo.setAttribute('aAO', new THREE.BufferAttribute(new Float32Array(rest.length / 3).fill(0.95), 1));
    applyCoat(outerGeo, side > 0 ? 'earL' : 'earR', { minFur: 0.004 });
    // custom fur lengths: short velvet outside, slightly longer near base and tip tufts
    const furAttr = outerGeo.getAttribute('aFur');
    const posAttr = outerGeo.getAttribute('position');
    for (let i = 0; i < furAttr.count; i++) {
      const v = (posAttr.getY(i) + 0.016) / H;
      furAttr.setX(i, clamp(0.0055 + 0.0045 * smoothstep(0.32, 0.0, v) + 0.0015 * smoothstep(0.8, 0.98, v), 0.0035, 0.011));
      const k = outerGeo.getAttribute('aKind');
      k.setX(i, 3);
    }
    // ensure outer surface points backward/outward
    fixWinding(outerGeo, -1);
    disposables.push(outerGeo);

    const furry = buildFurryPart(outerGeo, furSystem, LAYERS.ear);
    earGroup.add(furry);

    // inner (front, skin) surface
    const innerGeo = new THREE.BufferGeometry();
    innerGeo.setAttribute('position', new THREE.Float32BufferAttribute(innerPos, 3));
    innerGeo.setAttribute('uv', new THREE.Float32BufferAttribute(innerUV, 2));
    innerGeo.setIndex(innerIdx);
    fixWinding(innerGeo, 1);
    const cols = new Float32Array(innerPos.length);
    const pinkA = new THREE.Color('#1d1516');
    const pinkB = new THREE.Color('#63463f');
    const pinkC = new THREE.Color('#352625');
    for (let i = 0; i < innerPos.length; i += 3) {
      const u = (innerUV[(i / 3) * 2] - 0.5) * 2;
      const v = innerUV[(i / 3) * 2 + 1];
      const glow = smoothstep(0.02, 0.28, v) * (1 - smoothstep(0.42, 0.76, v)) * (1 - smoothstep(0.1, 0.62, Math.abs(u)));
      const c = pinkA.clone().lerp(pinkB, clamp(glow * 1.0, 0, 1));
      c.lerp(pinkC, smoothstep(0.55, 1.0, v) * 0.55 + smoothstep(0.58, 1.0, Math.abs(u)) * 0.5);
      c.multiplyScalar(0.74 + 0.26 * (1 - smoothstep(0.5, 1.0, Math.abs(u))));
      cols[i] = c.r; cols[i + 1] = c.g; cols[i + 2] = c.b;
    }
    innerGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const innerRest = new Float32Array(innerPos.length);
    for (let i = 0; i < innerPos.length; i += 3) {
      innerRest[i] = base[0] + innerPos[i];
      innerRest[i + 1] = base[1] + innerPos[i + 1];
      innerRest[i + 2] = base[2] + innerPos[i + 2];
    }
    innerGeo.setAttribute('aRest', new THREE.BufferAttribute(innerRest, 3));
    innerGeo.setAttribute('aFur', new THREE.BufferAttribute(new Float32Array(innerPos.length / 3).fill(0.0075), 1));
    innerGeo.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(innerPos.length / 3).fill(3), 1));
    disposeLater(innerGeo);
    const innerFur = buildFurryPart(innerGeo, furSystem, 3);
    innerFur.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.userData.part = 'ear'; } });
    const innerMesh = innerFur.children[0];
    earGroup.add(innerFur);
    clickTargets.push(innerMesh);

    const restRot = side > 0
      ? { x: -0.1, y: 0.34, z: -0.25 }
      : { x: -0.12, y: -0.38, z: 0.27 };
    earGroup.rotation.set(restRot.x, restRot.y, restRot.z);
    earGroup.userData.restRot = restRot;
    earGroup.userData.side = side;
    earGroup.userData.part = 'ear';
    furry.traverse((o) => { if (o.isMesh) { o.userData.part = 'ear'; if (!o.isInstancedMesh) clickTargets.push(o); } });
    return earGroup;
  }

  function disposeLater(g) { disposables.push(g); }

  /* ------------------------------------------------------------------ */
  /*  Mouth, teeth, tongue, lips, whiskers                               */
  /* ------------------------------------------------------------------ */

  function tubeFromGlobal(points, radius, mat, parent, radial = 7, segments = 20) {
    const pts = points.map((p) => new THREE.Vector3(p[0] - PIV.head[0], p[1] - PIV.head[1], p[2] - PIV.head[2]));
    const curve = new THREE.CatmullRomCurve3(pts);
    const geo = new THREE.TubeGeometry(curve, segments, radius, radial, false);
    const mesh = new THREE.Mesh(geo, mat);
    parent.add(mesh);
    disposables.push(geo);
    return mesh;
  }

  function buildMouthDetails() {
    // dark mouth interior
    const cavityMat = new THREE.MeshStandardMaterial({ color: 0x0e0707, roughness: 0.95 });
    const cavity = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), cavityMat);
    cavity.scale.set(0.03, 0.027, 0.064);
    cavity.position.fromArray(sub([0, 0.738, 0.6], PIV.head));
    head.add(cavity);

    // upper teeth (attached to skull)
    const mkTooth = (parent, pivot, global, r, h, flip = false) => {
      const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 10), teethMat);
      m.position.fromArray(sub(global, pivot));
      m.rotation.x = flip ? Math.PI : 0;
      m.scale.z = 0.9;
      parent.add(m);
      return m;
    };
    for (const sx of [1, -1]) {
      mkTooth(head, PIV.head, [sx * 0.022, 0.746, 0.672], 0.0034, 0.015, true);
      mkTooth(head, PIV.head, [sx * 0.011, 0.74, 0.69], 0.0026, 0.009, true);
      mkTooth(head, PIV.head, [sx * 0.0165, 0.741, 0.683], 0.0027, 0.01, true);
      mkTooth(jaw, PIV.jaw, [sx * 0.02, 0.738, 0.646], 0.0032, 0.012, false);
      mkTooth(jaw, PIV.jaw, [sx * 0.01, 0.742, 0.662], 0.0024, 0.008, false);
      mkTooth(jaw, PIV.jaw, [sx * 0.015, 0.741, 0.656], 0.0025, 0.009, false);
    }

    // tongue: lofted, flattened and slightly grooved
    const tongueGeo = makeTongueGeometry();
    disposeLater(tongueGeo);
    const tongueMat = new THREE.MeshPhysicalMaterial({
      color: 0xc65d68, roughness: 0.5, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.35, envMapIntensity: 0.6,
    });
    // vertex-colour a darker central groove
    const tp = tongueGeo.getAttribute('position');
    const tc = new Float32Array(tp.count * 3);
    const tBase = new THREE.Color(0xc7626c);
    const tDark = new THREE.Color(0x8d3b49);
    const tSide = new THREE.Color(0xd67a80);
    for (let i = 0; i < tp.count; i++) {
      const x = tp.getX(i), y = tp.getY(i);
      const groove = 1 - smoothstep(0.0, 0.007, Math.abs(x));
      const c = tBase.clone().lerp(tDark, groove * 0.55 * (y < 0.001 ? 1 : 0.25)).lerp(tSide, smoothstep(0.008, 0.017, Math.abs(x)) * 0.3);
      tc[i * 3] = c.r; tc[i * 3 + 1] = c.g; tc[i * 3 + 2] = c.b;
    }
    tongueGeo.setAttribute('color', new THREE.BufferAttribute(tc, 3));
    tongueMat.vertexColors = true;
    const tMesh = new THREE.Mesh(tongueGeo, tongueMat);
    tongue = new THREE.Group();
    tongue.position.fromArray(sub([0, 0.734, 0.59], PIV.jaw));
    tongue.add(tMesh);
    jaw.add(tongue);

    // lips and philtrum continuation
    const lipMat = new THREE.MeshStandardMaterial({ color: 0x141011, roughness: 0.68 });
    for (const sx of [1, -1]) {
      tubeFromGlobal([
        [0.0, 0.7405, 0.734],
        [sx * 0.011, 0.7365, 0.728],
        [sx * 0.022, 0.7325, 0.712],
        [sx * 0.031, 0.7315, 0.693],
        [sx * 0.039, 0.736, 0.67],
        [sx * 0.044, 0.744, 0.64],
        [sx * 0.046, 0.752, 0.607],
      ], 0.0015, lipMat, head, 6, 24);
    }
  }

  function makeTongueGeometry() {
    const L = 0.158, NS = 20, NR = 14;
    const pos = [], idx = [], uv = [];
    for (let j = 0; j < NS; j++) {
      const s = j / (NS - 1);
      // width profile: hidden root, wide middle, rounded tip
      const root = 0.55 + 0.45 * smoothstep(0.0, 0.25, s);
      const tip = Math.sqrt(Math.max(0.0, 1 - Math.pow(smoothstep(0.82, 1.0, s), 2)));
      const w = 0.0168 * root * Math.max(0.08, tip) * (0.9 + 0.1 * Math.sin(Math.PI * s));
      const h = 0.0072 * root * Math.max(0.12, tip);
      const z = s * L;
      const yOff = 0.002 * Math.sin(s * Math.PI) - 0.004 * smoothstep(0.55, 1, s);
      for (let i = 0; i < NR; i++) {
        const a = (i / NR) * Math.PI * 2;
        const cx = Math.cos(a), sy = Math.sin(a);
        const x = cx * w;
        let y = sy * h + yOff;
        if (sy > 0) y -= 0.0018 * Math.exp(-(cx * cx) * 18) * (1 - s * 0.4); // central groove
        pos.push(x, y, z);
        uv.push(i / NR, s);
      }
    }
    for (let j = 0; j < NS - 1; j++) {
      for (let i = 0; i < NR; i++) {
        const i1 = (i + 1) % NR;
        const a = j * NR + i, b = j * NR + i1, c = (j + 1) * NR + i, d = (j + 1) * NR + i1;
        idx.push(a, c, b, b, c, d);
      }
    }
    // close tip
    const tipCenter = pos.length / 3;
    pos.push(0, -0.004, L + 0.002); uv.push(0.5, 1);
    const last = (NS - 1) * NR;
    for (let i = 0; i < NR; i++) idx.push(last + i, tipCenter, last + ((i + 1) % NR));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  function buildWhiskers() {
    const pts = [];
    const pushWhisker = (start, dir, len, curveOut, curveDown, n = 8) => {
      const p = [...start];
      const segs = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const x = start[0] + dir[0] * len * t + curveOut[0] * t * t;
        const y = start[1] + dir[1] * len * t + curveDown * t * t;
        const z = start[2] + dir[2] * len * t + curveOut[2] * t * t;
        segs.push([x, y, z]);
      }
      for (let i = 0; i < n; i++) {
        const a = segs[i], b = segs[i + 1];
        pts.push(a[0] - PIV.head[0], a[1] - PIV.head[1], a[2] - PIV.head[2]);
        pts.push(b[0] - PIV.head[0], b[1] - PIV.head[1], b[2] - PIV.head[2]);
      }
    };
    for (const sx of [1, -1]) {
      const bases = [
        [0.04, 0.778, 0.66], [0.042, 0.771, 0.668], [0.043, 0.764, 0.674],
        [0.041, 0.758, 0.664], [0.038, 0.774, 0.652], [0.035, 0.765, 0.645],
      ];
      bases.forEach((b, i) => {
        const ang = (i - 2.5) * 0.2;
        const len = 0.07 + (i % 3) * 0.014;
        pushWhisker([b[0] * sx, b[1], b[2]], [sx * 0.78, 0.1 + Math.sin(ang) * 0.25, -0.25], len, [sx * 0.025, -0.004, -0.018], -0.02 - (i % 2) * 0.012);
      });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const m = new THREE.LineBasicMaterial({ color: 0xe8dfd2, transparent: true, opacity: 0.42, depthWrite: false });
    const lines = new THREE.LineSegments(g, m);
    lines.renderOrder = 4;
    head.add(lines);
    disposables.push(g);
  }

  /* ------------------------------------------------------------------ */
  /*  Collar, buckle, tag                                                */
  /* ------------------------------------------------------------------ */

  function buildCollar(parentNeck) {
    const Cc = [0, 0.653, 0.33];
    const U = new THREE.Vector3(0, 0.737, 0.676).normalize(); // toward the head
    const V = new THREE.Vector3(0, -0.676, 0.737).normalize(); // toward the throat (+Z, down)
    const Rx = 0.117, Rv = 0.143, halfW = 0.0175, thick = 0.0075;

    const group = new THREE.Group();
    group.name = 'collar';
    group.position.fromArray(sub(Cc, PIV.neck));
    group.userData.part = 'collar';
    parentNeck.add(group);

    const leatherNormal = makeLeatherNormal();
    const leatherMat = new THREE.MeshStandardMaterial({
      color: 0x6a3a22, roughness: 0.58, metalness: 0.02, normalMap: leatherNormal,
      normalScale: new THREE.Vector2(0.7, 0.7), envMapIntensity: 0.75, side: THREE.DoubleSide,
    });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xc59a4a, roughness: 0.28, metalness: 0.95, envMapIntensity: 1.2 });

    const bandPoint = (theta, s, radial) => {
      const c = Math.cos(theta), sn = Math.sin(theta);
      const rx = Rx + radial, rv = Rv + radial;
      const px = c * rx + 0;
      const py = U.y * (s * 2 - 1) * halfW + V.y * sn * rv;
      const pz = U.z * (s * 2 - 1) * halfW + V.z * sn * rv;
      return [px, py, pz];
    };

    const NS = 72, NT = 5;
    const pos = [], uv = [], idx = [];
    // outer surface (radial = thick)
    for (let j = 0; j < NS; j++) {
      const th = (j / NS) * Math.PI * 2;
      for (let k = 0; k < NT; k++) {
        const s = k / (NT - 1);
        pos.push(...bandPoint(th, s, thick));
        uv.push((j / NS) * 5.0, s * 1.2);
      }
    }
    const outerCount = NS * NT;
    // inner surface
    for (let j = 0; j < NS; j++) {
      const th = (j / NS) * Math.PI * 2;
      for (let k = 0; k < NT; k++) {
        const s = k / (NT - 1);
        pos.push(...bandPoint(th, s, 0));
        uv.push((j / NS) * 5.0, s * 1.2);
      }
    }
    // edge strips (top s=1 / bottom s=0)
    const edgeBase = pos.length / 3;
    for (let e = 0; e < 2; e++) {
      const s = e;
      for (let j = 0; j < NS; j++) {
        const th = (j / NS) * Math.PI * 2;
        pos.push(...bandPoint(th, s, 0));
        uv.push((j / NS) * 5.0, 0);
        pos.push(...bandPoint(th, s, thick));
        uv.push((j / NS) * 5.0, 1);
      }
    }
    for (let j = 0; j < NS; j++) {
      const j1 = (j + 1) % NS;
      for (let k = 0; k < NT - 1; k++) {
        const a = j * NT + k, b = j * NT + k + 1, c = j1 * NT + k, d = j1 * NT + k + 1;
        idx.push(a, b, c, b, d, c); // outer
        const a2 = outerCount + a, b2 = outerCount + b, c2 = outerCount + c, d2 = outerCount + d;
        idx.push(a2, c2, b2, b2, c2, d2); // inner
      }
      for (let e = 0; e < 2; e++) {
        const base = edgeBase + e * NS * 2 + j * 2;
        const next = edgeBase + e * NS * 2 + j1 * 2;
        if (e === 1) idx.push(base, next, base + 1, base + 1, next, next + 1);
        else idx.push(base, base + 1, next, base + 1, next + 1, next);
      }
    }
    const bandGeo = new THREE.BufferGeometry();
    bandGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    bandGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    bandGeo.setIndex(idx);
    bandGeo.computeVertexNormals();
    disposables.push(bandGeo);
    const band = new THREE.Mesh(bandGeo, leatherMat);
    band.castShadow = true;
    band.receiveShadow = true;
    group.add(band);

    // saddle-stitch piping along both band edges
    const stitchMat = new THREE.MeshStandardMaterial({ color: 0xd3b283, roughness: 0.72 });
    for (const s of [0.14, 0.86]) {
      const pts = [];
      for (let j = 0; j <= 96; j++) {
        const th = (j / 96) * Math.PI * 2;
        const p = bandPoint(th, s, thick + 0.0011);
        pts.push(new THREE.Vector3(p[0], p[1], p[2]));
      }
      const curve = new THREE.CatmullRomCurve3(pts, true);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 144, 0.0011, 5, true), stitchMat);
      group.add(tube);
    }

    // brass buckle on the +X side
    const bTheta = 0.0;
    const bCenter = new THREE.Vector3(...bandPoint(bTheta, 0.5, thick + 0.0034));
    const bW = 0.026, bH = 0.021, br = 0.007;
    const rect = [];
    const addCorner = (cx, cy, a0) => {
      for (let i = 0; i <= 6; i++) {
        const a = a0 + (i / 6) * Math.PI * 0.5;
        rect.push([cx + Math.cos(a) * br, cy + Math.sin(a) * br]);
      }
    };
    addCorner(bW - br, bH - br, 0);
    addCorner(-bW + br, bH - br, Math.PI * 0.5);
    addCorner(-bW + br, -bH + br, Math.PI);
    addCorner(bW - br, -bH + br, Math.PI * 1.5);
    const bucklePts = rect.map(([sx, sy]) => new THREE.Vector3()
      .copy(bCenter)
      .addScaledVector(V, sx)
      .addScaledVector(U, sy));
    const buckleCurve = new THREE.CatmullRomCurve3(bucklePts, true);
    const buckle = new THREE.Mesh(new THREE.TubeGeometry(buckleCurve, 64, 0.0027, 6, true), brassMat);
    buckle.castShadow = true;
    group.add(buckle);
    const prongPts = [
      new THREE.Vector3().copy(bCenter).addScaledVector(V, 0).addScaledVector(new THREE.Vector3(1, 0, 0), -0.002),
      new THREE.Vector3().copy(bCenter).addScaledVector(V, 0.0).addScaledVector(new THREE.Vector3(1, 0, 0), 0.0045),
      new THREE.Vector3().copy(bCenter).addScaledVector(V, bW + 0.006).addScaledVector(new THREE.Vector3(1, 0, 0), 0.0035),
    ];
    const prong = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(prongPts), 12, 0.0021, 6, false), brassMat);
    group.add(prong);

    // D-ring and hanging tag at the throat
    const hingeGlobal = [0, 0.548, 0.448];
    const tagPivotLocal = sub(hingeGlobal, PIV.neck);
    const tagSwing = new THREE.Group();
    tagSwing.position.fromArray(tagPivotLocal);
    parentNeck.add(tagSwing);

    const dRing = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0022, 8, 24), brassMat);
    dRing.rotation.y = Math.PI / 2;
    dRing.position.set(0, 0.004, 0);
    tagSwing.add(dRing);

    const tagGroup = new THREE.Group();
    tagGroup.position.set(0, -0.034, 0.004);
    tagGroup.rotation.y = 0.42;
    tagSwing.add(tagGroup);

    const tagBody = new THREE.Mesh(new THREE.CylinderGeometry(0.0255, 0.0255, 0.004, 48), brassMat);
    tagBody.rotation.x = Math.PI / 2;
    tagBody.castShadow = true;
    tagGroup.add(tagBody);
    const faceMat = new THREE.MeshStandardMaterial({
      map: makeTagTexture(), roughness: 0.3, metalness: 0.85, envMapIntensity: 1.15,
    });
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.0247, 48), faceMat);
    face.position.z = 0.0022;
    tagGroup.add(face);
    const back = new THREE.Mesh(new THREE.CircleGeometry(0.0247, 48), brassMat);
    back.position.z = -0.0022;
    back.rotation.y = Math.PI;
    tagGroup.add(back);
    // tiny bail connecting the ring to the tag
    const bail = new THREE.Mesh(new THREE.TorusGeometry(0.006, 0.0018, 6, 18), brassMat);
    bail.position.set(0, -0.004, 0);
    tagGroup.add(bail);

    return { group, tagPivot: tagSwing };
  }

  /* ------------------------------------------------------------------ */
  /*  Rear smoke-puff emitter (world-space cloud sprites)                */
  /* ------------------------------------------------------------------ */

  const fartOrigin = new THREE.Object3D();
  fartOrigin.name = 'fartOrigin';
  fartOrigin.position.fromArray(sub([0, 0.525, -0.485], PIV.body));
  body.add(fartOrigin);

  function makeSmokePuffTexture() {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const blobs = [
      [64, 64, 34, 0.44],
      [45, 57, 25, 0.34],
      [83, 60, 24, 0.34],
      [56, 44, 22, 0.3],
      [73, 79, 23, 0.3],
      [42, 74, 18, 0.24],
      [85, 74, 18, 0.22],
      [64, 52, 16, 0.26],
    ];
    for (const [cx, cy, r, a] of blobs) {
      const g = ctx.createRadialGradient(cx, cy, r * 0.12, cx, cy, r);
      g.addColorStop(0, `rgba(255, 255, 250, ${a})`);
      g.addColorStop(0.55, `rgba(232, 242, 206, ${a * 0.55})`);
      g.addColorStop(1, 'rgba(195, 212, 162, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    disposables.push(tex);
    return tex;
  }

  const smokeTex = makeSmokePuffTexture();
  const smokePalette = [0xc2d484, 0xadc272, 0xd9dec0, 0x9ab068, 0xc9d496];
  const smokePool = [];
  for (let i = 0; i < 48; i++) {
    const mat = new THREE.SpriteMaterial({
      map: smokeTex,
      color: smokePalette[i % smokePalette.length],
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    sprite.renderOrder = 4;
    effects.add(sprite);
    smokePool.push({
      sprite,
      mat,
      active: false,
      age: 0,
      life: 1,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      startScale: 0.06,
      endScale: 0.3,
      peakOpacity: 0.72,
      rot: 0,
      rotSpeed: 0,
    });
  }
  let smokeCursor = 0;
  const _vOrigin = new THREE.Vector3();
  const _vRear = new THREE.Vector3();
  const _qBody = new THREE.Quaternion();

  function spawnFartPuffs(count, power = 1) {
    root.updateMatrixWorld(true);
    fartOrigin.getWorldPosition(_vOrigin);
    body.getWorldQuaternion(_qBody);
    _vRear.set(0, 0.08, -1).applyQuaternion(_qBody).normalize();
    // Keep puffs cleanly above the ground even when sitting
    _vOrigin.y = Math.max(_vOrigin.y, 0.14);

    for (let i = 0; i < count; i++) {
      const p = smokePool[smokeCursor];
      smokeCursor = (smokeCursor + 1) % smokePool.length;
      p.active = true;
      p.age = 0;
      p.life = 1.55 + Math.random() * 0.85;
      p.pos.copy(_vOrigin);
      p.pos.x += (Math.random() - 0.5) * 0.05;
      p.pos.y += (Math.random() - 0.4) * 0.04;
      p.pos.z += (Math.random() - 0.5) * 0.04;

      const speed = (0.72 + Math.random() * 0.65) * power;
      p.vel.copy(_vRear).multiplyScalar(speed);
      p.vel.x += (Math.random() - 0.45) * 0.42 * power;
      p.vel.y += (0.08 + Math.random() * 0.26) * power;
      p.vel.z += (Math.random() - 0.5) * 0.2 * power;

      p.startScale = 0.05 + Math.random() * 0.04;
      p.endScale = (0.24 + Math.random() * 0.22) * (0.85 + 0.25 * power);
      p.peakOpacity = 0.36 + Math.random() * 0.18;
      p.rot = Math.random() * Math.PI * 2;
      p.rotSpeed = (Math.random() - 0.5) * 1.1;

      p.mat.color.setHex(smokePalette[Math.floor(Math.random() * smokePalette.length)]);
      p.mat.rotation = p.rot;
      p.mat.opacity = 0;
      p.sprite.position.copy(p.pos);
      p.sprite.scale.setScalar(p.startScale);
      p.sprite.visible = true;
    }
  }

  function updateSmokePuffs(dt, time) {
    const drag = Math.exp(-3.1 * dt);
    for (let i = 0; i < smokePool.length; i++) {
      const p = smokePool[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      const u = p.age / p.life;
      p.vel.multiplyScalar(drag);
      // Warm buoyant drift upward + gentle twilight breeze
      p.pos.x += (p.vel.x + Math.sin(time * 1.3 + i) * 0.03) * dt;
      p.pos.y += (p.vel.y + 0.16 + 0.06 * u) * dt;
      p.pos.z += (p.vel.z - 0.05) * dt;
      if (p.pos.y < 0.08) p.pos.y = 0.08;

      const easeOut = 1 - Math.pow(1 - u, 2.2);
      const scale = mix(p.startScale, p.endScale, easeOut);
      const fadeIn = smoothstep(0, 0.08, u);
      const fadeOut = 1 - smoothstep(0.28, 1.0, u);
      p.rot += p.rotSpeed * dt;

      p.sprite.position.copy(p.pos);
      p.sprite.scale.setScalar(scale);
      p.mat.rotation = p.rot;
      p.mat.opacity = p.peakOpacity * fadeIn * fadeOut;
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Animation state                                                    */
  /* ------------------------------------------------------------------ */

  const restEar = {
    L: ears.L.userData.restRot,
    R: ears.R.userData.restRot,
  };
  const restEarX = { L: ears.L.rotation.x, R: ears.R.rotation.x };
  void restEarX;

  const baseYaw = 0.0;
  let timeAcc = 0;
  let sitTarget = 0, sit = 0;
  let spinT = -1, pendingSpin = false, spinDur = 1.12;
  let speakT = -1, spoke1 = false, spoke2 = false;
  let petT = -1, petDur = 2.5, petHeartT = 0;
  let boopT = -1, booped = false;
  let fartT = -1, fartDur = 1.75, fartStage = 0;
  let happy = 0;
  let lookYaw = 0, lookPitch = 0, lookTargetYaw = 0, lookTargetPitch = 0, pointerActive = false;
  let blinkT = 0, blinking = false, nextBlink = 1.8, blinkClose = 0;
  let twitchL = 0, twitchR = 0, nextTwitchL = 3.4, nextTwitchR = 5.1;
  let wagPhase = 0;
  let lastPetAmt = 0;

  const api = {
    root, effects, fur,
    clickTargets,
    baseYaw,
    setPointer(nx, ny, active) {
      pointerActive = active;
      lookTargetYaw = clamp(nx * 0.42, -0.42, 0.42);
      lookTargetPitch = clamp(-ny * 0.24, -0.24, 0.22);
    },
    speak() {
      speakT = 0; spoke1 = false; spoke2 = false; happy = Math.max(happy, 0.8);
      onEvent({ type: 'speakStart' });
    },
    toggleSit() {
      sitTarget = sitTarget > 0.5 ? 0 : 1;
      onEvent({ type: 'sit', value: sitTarget > 0.5 });
      return sitTarget > 0.5;
    },
    setSit(v) { sitTarget = v ? 1 : 0; },
    spin() {
      if (spinT >= 0) return;
      petT = -1;
      if (sit > 0.25 || sitTarget > 0.25) {
        sitTarget = 0;
        pendingSpin = true;
        onEvent({ type: 'standForSpin' });
      } else {
        startSpin();
      }
    },
    pet() {
      petT = 0; petHeartT = 0.0; happy = 1;
      onEvent({ type: 'petStart' });
    },
    boop() {
      boopT = 0; booped = false; happy = 1;
    },
    fart() {
      fartT = 0; fartStage = 0;
    },
    getState() {
      return {
        sitting: sitTarget > 0.5,
        sittingAmt: sit,
        speaking: speakT >= 0,
        spinning: spinT >= 0 || pendingSpin,
        petting: petT >= 0,
        farting: fartT >= 0,
        happy,
      };
    },
    update(dt, elapsed) {
      updateDog(dt, elapsed);
    },
  };

  function startSpin() {
    spinT = 0;
    onEvent({ type: 'spinStart' });
  }

  function pulse(t, a, b, peak) {
    if (t <= a || t >= b) return 0;
    const p = (t - a) / (b - a);
    return Math.pow(Math.sin(p * Math.PI), 1.3);
  }

  function updateDog(dt, time) {
    dt = Math.min(Math.max(dt, 0.0001), 0.05);
    timeAcc = time;
    fur.uniforms.uTime.value = time;

    if (pendingSpin && sit < 0.18) { pendingSpin = false; startSpin(); }

    // --- smooth state machines ---
    sit = damp(sit, sitTarget, 6.2, dt);
    const s = smoothstep(0, 1, sit);

    let spinAngle = 0, spinHop = 0, spinP = 0;
    if (spinT >= 0) {
      spinT += dt;
      spinP = clamp(spinT / spinDur, 0, 1);
      const e = spinP < 0.5 ? 4 * spinP ** 3 : 1 - Math.pow(-2 * spinP + 2, 3) / 2;
      spinAngle = e * Math.PI * 2;
      spinHop = Math.pow(Math.sin(Math.PI * clamp((spinP - 0.04) / 0.9, 0, 1)), 1.15) * 0.09;
      if (spinT >= spinDur) {
        spinT = -1; spinAngle = 0; spinHop = 0;
        onEvent({ type: 'spinEnd' });
      }
    }

    let barkOpen = 0, barkBounce = 0, barkLift = 0;
    if (speakT >= 0) {
      speakT += dt;
      const b1 = pulse(speakT, 0.08, 0.34, 0.21);
      const b2 = pulse(speakT, 0.50, 0.80, 0.26);
      barkOpen = Math.max(b1, b2);
      barkBounce = pulse(speakT, 0.02, 0.36, 0.18) * 0.6 + pulse(speakT, 0.44, 0.84, 0.18) * 0.7;
      barkLift = pulse(speakT, 0.0, 0.42, 0.14) + pulse(speakT, 0.42, 0.92, 0.14);
      if (!spoke1 && speakT >= 0.09) { spoke1 = true; onEvent({ type: 'bark', n: 1 }); happy = 1; }
      if (!spoke2 && speakT >= 0.51) { spoke2 = true; onEvent({ type: 'bark', n: 2 }); happy = 1; }
      if (speakT >= 1.5) speakT = -1;
    }

    let petAmt = 0;
    if (petT >= 0) {
      petT += dt;
      const p = petT / petDur;
      petAmt = smoothstep(0, 0.16, p) * (1 - smoothstep(0.74, 1.0, p));
      happy = Math.max(happy, 1);
      if (petT > petHeartT && p < 0.78) {
        petHeartT += 0.32;
        onEvent({ type: 'heart', strength: petAmt });
      }
      if (petT >= petDur) petT = -1;
    }
    lastPetAmt = petAmt;

    let boopAmt = 0, boopRecoil = 0;
    if (boopT >= 0) {
      boopT += dt;
      const p = boopT / 0.95;
      boopAmt = pulse(boopT, 0.0, 0.95, 0.22);
      boopRecoil = pulse(boopT, 0.0, 0.5, 0.16);
      if (!booped && boopT >= 0.2) { booped = true; onEvent({ type: 'sneeze' }); }
      if (p >= 1) boopT = -1;
    }

    let fartLift = 0, fartJolt = 0, fartLookBack = 0, fartSheepish = 0;
    if (fartT >= 0) {
      fartT += dt;
      fartLift = pulse(fartT, 0.0, 0.42, 0.14);
      fartJolt = pulse(fartT, 0.05, 0.34, 0.15);
      fartSheepish = pulse(fartT, 0.1, 0.72, 0.28);
      fartLookBack = smoothstep(0.32, 0.62, fartT) * (1 - smoothstep(1.22, fartDur, fartT));
      if (fartStage === 0 && fartT >= 0.06) {
        fartStage = 1;
        onEvent({ type: 'fart' });
        spawnFartPuffs(13, 1.08);
      } else if (fartStage === 1 && fartT >= 0.16) {
        fartStage = 2;
        spawnFartPuffs(8, 0.85);
      } else if (fartStage === 2 && fartT >= 0.28) {
        fartStage = 3;
        spawnFartPuffs(5, 0.62);
      }
      if (fartT >= fartDur) {
        fartT = -1;
        happy = Math.max(happy, 0.45);
      }
    }

    happy = Math.max(0, happy - dt * 0.75);

    // --- idle life ---
    if (!blinking) {
      nextBlink -= dt;
      if (nextBlink <= 0) { blinking = true; blinkT = 0; nextBlink = 2.4 + Math.random() * 3.2; }
    } else {
      blinkT += dt;
      const d = 0.18;
      if (blinkT >= d) { blinking = false; blinkClose = 0; }
      else {
        const p = blinkT / d;
        blinkClose = p < 0.32 ? smoothstep(0, 0.32, p) : 1 - smoothstep(0.32, 1, p);
      }
    }
    nextTwitchL -= dt;
    if (nextTwitchL <= 0) { twitchL = 0.32; nextTwitchL = 3.2 + Math.random() * 4.5; }
    nextTwitchR -= dt;
    if (nextTwitchR <= 0) { twitchR = 0.3; nextTwitchR = 4.1 + Math.random() * 5.0; }
    twitchL = Math.max(0, twitchL - dt);
    twitchR = Math.max(0, twitchR - dt);
    const twL = twitchL > 0 ? Math.sin((twitchL / 0.32) * Math.PI) : 0;
    const twR = twitchR > 0 ? Math.sin((twitchR / 0.3) * Math.PI) : 0;

    const breath = Math.sin(time * 1.65) * 0.5 + 0.5;
    const pantWave = Math.sin(time * 8.2) * 0.5 + 0.5;

    // --- pointer / gaze ---
    if (pointerActive) {
      lookYaw = damp(lookYaw, lookTargetYaw, 5.5, dt);
      lookPitch = damp(lookPitch, lookTargetPitch, 5.5, dt);
    } else {
      const autoYaw = 0.12 * Math.sin(time * 0.33) + 0.05 * Math.sin(time * 0.81 + 1.2);
      const autoPitch = 0.04 * Math.sin(time * 0.41 + 0.6) + 0.02 * Math.sin(time * 1.1);
      lookYaw = damp(lookYaw, autoYaw, 2.2, dt);
      lookPitch = damp(lookPitch, autoPitch, 2.2, dt);
    }

    // --- root, body ---
    const rootY = -SIT.drop * s + spinHop + barkBounce * 0.012 + petAmt * 0.004 + fartJolt * 0.009 + (breath - 0.5) * 0.0025;
    root.position.set(0, rootY, SIT.shiftZ * s);
    root.rotation.y = baseYaw + spinAngle;
    // slight roll during a happy wiggle
    root.rotation.z = Math.sin(wagPhase * 0.5) * 0.018 * Math.max(happy, petAmt);

    body.rotation.x = -SIT.body * s - 0.035 * spinHop / 0.09 * (spinT >= 0 ? 1 : 0) + petAmt * 0.02 - boopRecoil * 0.35 + fartJolt * 0.055;
    body.rotation.z = Math.sin(time * 1.65 + 0.4) * 0.004 + petAmt * Math.sin(time * 19.0) * 0.014 - fartJolt * 0.025;
    body.position.z = PIV.body[2] + 0; // fixed
    torso.children[0].scale.set(1 + 0.012 * (breath - 0.5), 1 + 0.018 * (breath - 0.5), 1 + 0.01 * (breath - 0.5));

    // --- legs ---
    legs.fl.upper.rotation.x = SIT.frontUpper * s;
    legs.fr.upper.rotation.x = SIT.frontUpper * s + 0.012 * s;
    legs.fl.lower.rotation.x = 0;
    legs.fr.lower.rotation.x = 0;
    legs.hl.thigh.rotation.x = SIT.hindThigh * s;
    legs.hr.thigh.rotation.x = SIT.hindThigh * s;
    legs.hl.shin.rotation.x = SIT.hindShin * s;
    legs.hr.shin.rotation.x = SIT.hindShin * s;
    legs.hl.meta.rotation.x = SIT.hindMeta * s;
    legs.hr.meta.rotation.x = SIT.hindMeta * s;
    legs.hl.paw.rotation.x = SIT.hindPaw * s;
    legs.hr.paw.rotation.x = SIT.hindPaw * s;
    // tiny contented paw flex when petting
    legs.fl.lower.rotation.x += 0.06 * petAmt * Math.sin(time * 9);
    legs.fl.upper.rotation.x += 0.05 * petAmt * (1 - s);
    // spin crouch
    if (spinT >= 0) {
      const crouch = Math.sin(spinP * Math.PI) * 0.14;
      legs.fl.upper.rotation.x += crouch; legs.fr.upper.rotation.x += crouch;
      legs.hl.thigh.rotation.x += crouch * 0.5; legs.hr.thigh.rotation.x += crouch * 0.5;
      legs.hl.shin.rotation.x -= crouch * 0.4; legs.hr.shin.rotation.x -= crouch * 0.4;
    }

    // --- neck & head ---
    const headRoll = -0.035 + lookYaw * 0.07 - 0.3 * petAmt + 0.09 * boopAmt / 0.22 * 0.25 + twL * 0.018 + 0.18 * fartLookBack;
    neck.rotation.set(
      0.4 * s + 0.1 * lookPitch - 0.09 * barkLift - 0.05 * petAmt - 0.12 * boopRecoil + 0.025 * spinP * (spinT >= 0 ? 1 : 0) + 0.12 * fartLookBack,
      lookYaw * 0.28 + 0.05 * petAmt + 0.42 * fartLookBack,
      -0.035 * petAmt - 0.06 * fartLookBack
    );
    head.rotation.set(
      0.13 * s + 0.3 * lookPitch - 0.13 * barkLift + 0.05 * petAmt - 0.24 * boopRecoil / 0.16 * 0.8 + 0.14 * fartLookBack - 0.05 * fartJolt,
      lookYaw * 0.45 + 0.11 * petAmt + 0.04 * boopAmt / 0.22 + 0.58 * fartLookBack,
      headRoll
    );
    // sniff / head bob idle
    head.rotation.x += 0.012 * Math.sin(time * 0.7 + 1.0) * (1 - s * 0.5);
    head.position.y = sub(PIV.head, PIV.neck)[1] + (breath - 0.5) * 0.002;

    // --- ears ---
    const alert = clamp(barkLift * 0.85 + boopAmt * 2.2 + spinHop * 2.0 + fartLookBack * 0.35, 0, 1);
    const relax = clamp(petAmt + fartSheepish * 0.85, 0, 1);
    for (const tag of ['L', 'R']) {
      const ear = ears[tag];
      const rr = restEar[tag];
      const side = tag === 'L' ? 1 : -1;
      const tw = tag === 'L' ? twL : twR;
      const perkZ = tag === 'L' ? 0.13 : 0.05;
      ear.rotation.z = rr.z + perkZ * alert + (tag === 'L' ? -0.11 : 0.1) * relax + side * tw * 0.07;
      ear.rotation.x = rr.x - 0.09 * alert + 0.1 * relax - 0.16 * tw + 0.04 * Math.sin(time * 1.1 + side) * 0.4;
      ear.rotation.y = rr.y + side * 0.05 * alert + side * 0.04 * relax;
    }

    // --- eyes ---
    const squint = clamp(0.74 * petAmt + 0.52 * boopAmt / 0.22 * 0.0 + 0.35 * s * 0.3 + 0.45 * (boopT >= 0 ? pulse(boopT, 0, 0.7, 0.2) : 0), 0, 0.92);
    const lidAmount = clamp(Math.max(blinkClose, squint), 0, 1);
    for (const tag of ['L', 'R']) {
      const e = eyes[tag];
      const side = e.side;
      let aimYaw = lookYaw * 0.42 + 0.06 * petAmt * side + 0.02 * Math.sin(time * 0.9 + side) + 0.26 * fartLookBack;
      let aimPitch = lookPitch * 0.5 - 0.03 * barkLift + 0.02 * Math.sin(time * 0.6 + side * 2) + 0.08 * fartLookBack;
      if (spinT >= 0) aimYaw += 0.1;
      e.aim.rotation.set(clamp(aimPitch, -0.28, 0.24), clamp(aimYaw, -0.3, 0.3), 0);
      e.upperLid.rotation.x = lidAmount * 0.5;
      e.lowerLid.rotation.x = -lidAmount * 0.17;
    }

    // --- jaw & tongue ---
    const pant = s * s;
    const sitPant = pant * (0.095 + 0.022 * pantWave);
    const jawOpen = 0.34 * barkOpen + sitPant + 0.045 * petAmt + 0.0025 * Math.sin(time * 1.4) * (1 - pant);
    jaw.rotation.x = jawOpen;
    const tongueAmt = clamp(pant * 0.92 + barkOpen * 0.85 + petAmt * 0.12, 0, 1);
    if (tongue) {
      tongue.scale.set(0.9 + 0.14 * tongueAmt, 1, 0.72 + 0.5 * tongueAmt + 0.035 * Math.sin(time * 6.6) * tongueAmt);
      tongue.rotation.x = 0.06 - 0.04 * (1 - tongueAmt) + 0.2 * tongueAmt + 0.055 * Math.sin(time * 6.8) * tongueAmt;
      tongue.rotation.z = Math.sin(time * 3.4) * 0.05 * tongueAmt;
    }

    // --- tail ---
    const wagFreq = 1.9 + happy * 5.4 + petAmt * 2.2;
    wagPhase += dt * wagFreq * Math.PI * 2;
    const wagAmp = 0.075 + 0.035 * Math.sin(time * 0.8) + happy * 0.36 + petAmt * 0.12 + s * 0.06 + alert * 0.05;
    for (let i = 0; i < tailSegs.length; i++) {
      const lag = i * 0.62;
      const env = 0.62 + 0.16 * i;
      let yRot = wagAmp * env * Math.sin(wagPhase - lag);
      let xRot = SIT.tail[i] * s;
      // happy uplift when standing
      xRot += -0.055 * happy * (1 - s) * (i === 0 ? 1.6 : 0.6);
      // gentle idle curl
      yRot += Math.sin(time * 1.1 - i * 0.5) * 0.018 * (1 - s);
      // spin: tail flares outward
      if (spinT >= 0) {
        const flare = Math.sin(spinP * Math.PI);
        xRot += -0.16 * flare * (i < 2 ? 1.2 : 0.5);
        yRot += 0.16 * flare * (i < 2 ? 1 : 0.45);
      }
      // fart: tail flicks up out of the way to let the puff out
      if (fartLift > 0) {
        xRot += -0.34 * fartLift * (i === 0 ? 1.5 : i === 1 ? 0.95 : 0.35);
      }
      // lap of the ground when sitting
      yRot += SIT.tailYaw[i] * s;
      tailSegs[i].rotation.set(xRot, yRot, 0);
    }

    updateSmokePuffs(dt, time);

    // --- tag pendulum ---
    if (tagPivot) {
      const swingX = 0.1 * Math.sin(wagPhase * 0.5 + 0.3) * (0.4 + happy) + 0.35 * boopRecoil / 0.16 * 0.4 - 0.15 * s + 0.28 * (spinT >= 0 ? Math.sin(spinP * Math.PI * 2) * Math.sin(spinP * Math.PI) : 0);
      const swingZ = 0.16 * Math.sin(wagPhase * 0.5 + 1.1) * (0.3 + happy * 0.6) + 0.1 * petAmt * Math.sin(time * 11);
      tagPivot.rotation.x = swingX;
      tagPivot.rotation.z = swingZ;
    }

    // keep a tiny idle pant visible when relaxed
    void lastPetAmt;
    void timeAcc;
  }

  onProgress(progress + 0.5, 'Ready');
  return api;
}

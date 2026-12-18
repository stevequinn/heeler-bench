// Coat genetics: blue-roan cattle dog body, collie white trim, tan heelers points and a white-tipped plume.
import * as THREE from 'three';
import { noise3, fbm3 } from './noise.js';
import { clamp, smoothstep, mix } from './sdf.js';
import { TAIL_PTS } from './dogShapes.js';

const col = (hex) => new THREE.Color(hex);

export const C = {
  blueLight: col('#91a3b3'),
  blueMid: col('#4a6076'),
  blueDark: col('#223447'),
  charcoal: col('#19222c'),
  black: col('#0b0e12'),
  tan: col('#9e6034'),
  tanLight: col('#c18a56'),
  tanDark: col('#5e3a21'),
  white: col('#d4cfc4'),
  whiteShade: col('#9f9d95'),
  pink: col('#87665f'),
  pinkDark: col('#594340'),
};

function whiteColor(p) {
  const n = fbm3(p[0] * 21 + 3, p[1] * 21 - 2, p[2] * 21 + 7, 2);
  return C.white.clone().lerp(C.whiteShade, smoothstep(0.35, 0.75, n) * 0.55);
}

function tanColor(p) {
  const n = fbm3(p[0] * 27 - 4, p[1] * 27 + 3, p[2] * 27 + 1, 2);
  const fine = noise3(p[0] * 63, p[1] * 63 + 2, p[2] * 63);
  return C.tan.clone().lerp(C.tanLight, smoothstep(0.34, 0.84, n) * 0.48).lerp(C.tanDark, smoothstep(0.62, 0.88, fine) * 0.24);
}

function ellipseMask(x, y, z, cx, cy, cz, rx, ry, rz) {
  const dx = (x - cx) / rx, dy = (y - cy) / ry, dz = (z - cz) / rz;
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  return 1 - smoothstep(0.62, 1.05, d);
}

/** Blue heeler roan: slate base, merle-like dark mottling, black and silver ticking. */
export function blueRoan(p, { mottle = 1, darkTop = 0, light = 1 } = {}) {
  const x = p[0], y = p[1], z = p[2];
  const n1 = fbm3(x * 6.2 + 3.1, y * 6.2 - 1.7, z * 6.2 + 7.2, 3);
  const n2 = fbm3(x * 16.5 - 4.0, y * 16.5 + 2.2, z * 16.5 + 9.5, 2);
  const n3 = noise3(x * 56 + 1.3, y * 56 - 3.3, z * 56 + 5.1);
  const n4 = noise3(x * 96 + 13.0, y * 96 + 4.0, z * 96 - 6.0);

  // slate roan: mid-slate base with fine, less blotchy mottling
  const base = smoothstep(0.26, 0.78, n1 * 0.5 + n2 * 0.5);
  let c = C.blueDark.clone().lerp(C.blueMid, 0.44 + 0.56 * base);
  c.lerp(C.blueLight, smoothstep(0.6, 0.9, n1 * 0.42 + n2 * 0.58) * 0.22 * light);
  // damp charcoal roan patches, broken up fine so they read as fur
  const dampN = fbm3(x * 14 + 7.1, y * 14 - 2.4, z * 14 + 1.3, 2) * 0.72 + n3 * 0.28;
  const damp = smoothstep(0.55, 0.76, dampN);
  c.lerp(C.charcoal, damp * 0.17 * mottle);
  // darker saddle over the topline, kept soft instead of patchy
  const top = smoothstep(0.56, 0.69, y) * 0.1 + darkTop;
  c.lerp(C.charcoal, clamp(top * 1.0, 0, 0.4));
  // restrained black and silver ticking (the shell shader adds strand-level flecks)
  const tick = smoothstep(0.66, 0.76, n4 * 0.58 + n3 * 0.42);
  c.lerp(C.black, tick * 0.2 * mottle);
  const silver = smoothstep(0.72, 0.88, n3 * 0.55 + n4 * 0.45 + (n1 - 0.5) * 0.25);
  c.lerp(C.blueLight, silver * 0.17 * light * (1 - tick * 0.45));
  return c;
}

/** White bib shared by torso and neck. */
export function bibMask(p) {
  const [x, y, z] = p;
  const e1 = (noise3(x * 24 + 7, y * 24 - 2, z * 24 + 2) - 0.5) * 0.04;
  const e2 = (noise3(x * 59 + 1, y * 59 + 4, z * 59 - 2) - 0.5) * 0.016;
  const width = 0.072 - 0.038 * smoothstep(0.6, 0.38, y);
  const axx = Math.abs(x + e1 + e2);
  const side = 1 - smoothstep(width - 0.024, width + 0.024, axx);
  const front = smoothstep(0.11, 0.2, z + (y - 0.5) * 0.1);
  const top = 1 - smoothstep(0.685, 0.715, y + e1 * 0.5);
  const bottom = smoothstep(0.37, 0.42, y + e2);
  return side * front * top * bottom;
}

/* ------------------------------------------------------------------ */
/*  Per-part coat functions                                            */
/* ------------------------------------------------------------------ */

export function torsoCoat(p) {
  const [x, y, z] = p;
  const axx = Math.abs(x);
  let c = blueRoan(p, { mottle: 1.02, darkTop: 0.03 });
  // soft warm roan on the point of shoulder and flank, no ringed patches
  const sideTan = ellipseMask(axx, y, z, 0.088, 0.468, 0.24, 0.038, 0.05, 0.058) * 0.2;
  const flankTan = ellipseMask(axx, y, z, 0.086, 0.48, -0.12, 0.038, 0.042, 0.1) * 0.22;
  const patchN = 0.7 + 0.42 * noise3(x * 31 + 4, y * 31 - 2, z * 31 + 6);
  const tMask = clamp((sideTan + flankTan) * patchN, 0, 0.8);
  c.lerp(tanColor(p), tMask * 0.6);
  const wb = bibMask(p);
  c.lerp(whiteColor(p), smoothstep(0.36, 0.64, wb));
  return c;
}

export function neckCoat(p) {
  const [x, y, z] = p;
  const axx = Math.abs(x);
  let c = blueRoan(p, { mottle: 0.95, darkTop: 0.04, light: 0.9 });
  // darker mane over the nape
  const nape = smoothstep(0.655, 0.765, y) * (1 - smoothstep(0.275, 0.35, z + axx * 0.3)) * 0.58;
  c.lerp(C.charcoal, clamp(nape, 0, 0.74));
  // soft tan under the throat sides
  const tMask = ellipseMask(axx, y, z, 0.068, 0.598, 0.29, 0.036, 0.044, 0.052) * 0.3;
  c.lerp(tanColor(p), tMask);
  const wb = bibMask(p);
  c.lerp(whiteColor(p), smoothstep(0.34, 0.62, wb));
  return c;
}

export function headCoat(p) {
  const [x, y, z] = p;
  const axx = Math.abs(x);
  const eN = noise3(x * 43 + 2, y * 43 - 4, z * 43 + 8) - 0.5;
  const eN2 = noise3(x * 31 - 7, y * 31 + 1, z * 31 + 3) - 0.5;
  const tickN = smoothstep(0.58, 0.78, noise3(x * 86 + 4, y * 86 - 3, z * 86 + 7));

  let c = blueRoan(p, { mottle: 0.95, darkTop: -0.04, light: 0.95 });

  // dark collie cap over crown and back of skull
  const crown = smoothstep(0.834, 0.868, y + eN2 * 0.012) * smoothstep(0.415, 0.475, z + axx * 0.1);
  c.lerp(C.charcoal, clamp(crown * 0.86, 0, 0.88));
  c.lerp(C.black, smoothstep(0.3, 0.75, crown + (noise3(x * 45, y * 45 + 3, z * 45) - 0.5) * 0.35) * 0.4);

  // dark mask hugging the eye, kept tight so it reads as markings, not spectacles
  const de = Math.hypot((axx - 0.0525) / 1.05, (y - 0.826) / 0.92, (z - 0.548));
  c.lerp(C.black, (1 - smoothstep(0.03, 0.05, de + eN * 0.09)) * 0.56);

  // white blaze from forehead to nose leather, with softly mottled edges
  const mx = x + eN * 0.011;
  const my = y + eN2 * 0.008;
  const mz = z + eN * 0.008;
  const blazeHalf = 0.012 + 0.007 * smoothstep(0.54, 0.615, mz) + 0.017 * smoothstep(0.64, 0.72, mz);
  const blaze = (1 - smoothstep(blazeHalf - 0.006, blazeHalf + 0.006, Math.abs(mx)))
    * smoothstep(0.47, 0.535, mz)
    * (1 - smoothstep(0.872, 0.894, my));
  // white whisker pads around the philtrum and lower front of the muzzle
  const padHalf = 0.02 + 0.014 * smoothstep(0.67, 0.735, mz);
  const pads = smoothstep(0.646, 0.686, mz) * (1 - smoothstep(padHalf - 0.008, padHalf + 0.008, Math.abs(mx)))
    * (1 - smoothstep(0.744, 0.762, my));
  // speckled junction where white meets roan
  const white = clamp(Math.max(blaze * (0.94 + 0.06 * tickN), pads), 0, 1);

  // small muted tan brow points sitting above the eyes
  const browD = Math.hypot((axx - 0.047) / 0.024, (y - 0.851) / 0.0105, (z - 0.55) / 0.022);
  const tanBrow = clamp((1 - smoothstep(0.5, 1.04, browD + eN * 0.34)) * 0.72, 0, 1);
  // muted tan cheek, broken by ticking instead of an airbrushed patch
  const cheekD = Math.hypot((axx - 0.057) / 0.034, (y - 0.763) / 0.04, (z - 0.566) / 0.052);
  const tanCheek = clamp((1 - smoothstep(0.38, 1.0, cheekD + eN * 0.34)) * 0.54 * (0.72 + 0.5 * tickN), 0, 1);
  // faint tan on the lower muzzle sides above the lip
  const flews = smoothstep(0.6, 0.64, z) * (1 - smoothstep(0.738, 0.752, y + eN2 * 0.006)) * smoothstep(0.016, 0.034, axx);

  const whiteW = smoothstep(0.34, 0.62, white);
  c.lerp(tanColor(p), tanCheek * (1 - whiteW));
  c.lerp(tanColor(p), tanBrow * (1 - whiteW) * 0.9);
  c.lerp(tanColor(p), flews * (1 - whiteW) * 0.24);
  c.lerp(whiteColor(p), whiteW);
  // sparse tick marks inside the white to keep it from looking airbrushed
  c.lerp(C.blueMid, tickN * whiteW * 0.08);

  // black eyeliner and a fine lip line
  c.lerp(C.black, (1 - smoothstep(0.023, 0.035, de)) * 0.62);
  const lip = smoothstep(0.652, 0.684, z) * (1 - smoothstep(0.737, 0.748, y + eN2 * 0.005)) * (1 - whiteW * 0.3);
  c.lerp(C.black, lip * 0.66);
  return c;
}

export function jawCoat(p) {
  const [x, y, z] = p;
  const axx = Math.abs(x);
  const eN = noise3(x * 48, y * 48 + 2, z * 48) - 0.5;
  const eN2 = noise3(x * 74 - 3, y * 74 + 6, z * 74 + 2) - 0.5;
  // lower jaw: slate roan toward the throat, muted tan along the sides
  let c = blueRoan(p, { mottle: 0.8, light: 0.85 });
  const sideTan = smoothstep(0.008, 0.03, axx + eN * 0.01) * 0.68;
  c.lerp(tanColor(p), sideTan);
  // small white chin under the closed lip
  const chin = (1 - smoothstep(0.012, 0.028, axx + eN2 * 0.008)) * (1 - smoothstep(0.724, 0.738, y + eN2 * 0.005));
  c.lerp(whiteColor(p), chin * 0.82);
  // dark upper lip edge all the way along the jaw so no pale strip shows
  const lip = smoothstep(0.729, 0.746, y + eN2 * 0.004);
  c.lerp(C.black, lip * 0.78);
  return c;
}

function legTanMask(part, p) {
  const [x, y, z] = p;
  const n = noise3(x * 45 + 3, y * 45 - 7, z * 45 + 1) - 0.5;
  const yy = y + n * 0.028;
  let m = 0;
  if (part === 'frontUpper') {
    // faint tan on the back of the elbow only
    m = smoothstep(0.46, 0.375, yy) * (1 - smoothstep(0.345, 0.28, yy)) * smoothstep(0.235, 0.165, z + n * 0.03) * 0.46;
  } else if (part === 'frontLower') {
    const sock = x >= 0 ? 0.2 : 0.148;
    // heeler point: a short tan band just above the white sock, not a whole orange shin
    m = smoothstep(sock - 0.004, sock + 0.03, yy) * (1 - smoothstep(sock + 0.07, sock + 0.118, yy)) * 0.74;
  } else if (part === 'hindThigh') {
    m = smoothstep(0.455, 0.365, yy) * (1 - smoothstep(0.34, 0.295, yy)) * (0.32 + 0.38 * smoothstep(-0.17, -0.25, z)) * 0.5;
  } else if (part === 'hindShin') {
    const sock = x >= 0 ? 0.19 : 0.14;
    m = smoothstep(sock - 0.004, sock + 0.03, yy) * (1 - smoothstep(sock + 0.062, sock + 0.108, yy)) * 0.7;
  } else if (part === 'hindPaw') {
    m = 0;
  }
  return clamp(m, 0, 1) * (0.82 + 0.26 * noise3(x * 63 + 9, y * 63, z * 63));
}

export function legCoat(part, p) {
  const [x, y, z] = p;
  const e1 = (noise3(x * 36 + 5, y * 36 - 2, z * 36 + 4) - 0.5) * 0.035;
  const e2 = (noise3(x * 71 - 3, y * 71 + 8, z * 71) - 0.5) * 0.014;
  let c = blueRoan(p, { mottle: 1.0, darkTop: -0.15 });

  // darker toward the back of the upper limbs
  c.lerp(C.charcoal, smoothstep(0.22, 0.1, z) * smoothstep(0.28, 0.39, y) * 0.32);

  // tan points bleeding into white socks
  c.lerp(tanColor(p), legTanMask(part, p));

  // white socks
  let sock = 0;
  if (part === 'frontLower') sock = x >= 0 ? 0.2 : 0.148;
  else if (part === 'hindShin') sock = x >= 0 ? 0.19 : 0.14;
  else if (part === 'hindMeta') sock = 0.4;
  if (sock > 0) {
    const w = 1 - smoothstep(sock - 0.034, sock + 0.038, y + e1 * 0.6 + e2);
    c.lerp(whiteColor(p), w * 0.97);
  }
  // paws and toes: warm ivory with dark toe separation shading is handled by AO
  if (y < 0.062) c.lerp(whiteColor(p), 0.96);
  // light ticking that runs down the limbs
  const tick = smoothstep(0.68, 0.78, noise3(x * 84, y * 84 + 3, z * 84)) * (1 - smoothstep(0.2, 0.28, y)) * 0.22;
  c.lerp(C.whiteShade, tick);
  return c;
}

function projectOnSeg(p, a, b) {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const apx = p[0] - a[0], apy = p[1] - a[1], apz = p[2] - a[2];
  const l2 = abx * abx + aby * aby + abz * abz || 1;
  return clamp((apx * abx + apy * aby + apz * abz) / l2, -0.2, 1.2);
}

export function tailCoat(p, seg) {
  const [x, y, z] = p;
  const t = projectOnSeg(p, TAIL_PTS[seg], TAIL_PTS[seg + 1]);
  const frac = (seg + clamp(t, 0, 1)) / (TAIL_PTS.length - 1);
  const n = noise3(x * 52 + 4, y * 52 - 1, z * 52 + 6) - 0.5;
  const whiteEdge = 0.68 + n * 0.04;
  const w = smoothstep(whiteEdge - 0.04, whiteEdge + 0.04, frac);

  let c = blueRoan(p, { mottle: 0.95, darkTop: 0.02, light: 0.95 });
  // darker flags along the outer plume
  c.lerp(C.charcoal, smoothstep(0.15, 0.62, frac) * (1 - w) * 0.3);
  // tan flecks under the tail root
  const rootTan = ellipseMask(p[0], p[1], p[2], 0, 0.588, -0.49, 0.05, 0.05, 0.06) * 0.3;
  c.lerp(tanColor(p), rootTan * (1 - w));
  c.lerp(whiteColor(p), w * 0.98);
  return c;
}

/* ------------------------------------------------------------------ */
/*  Fur lengths (metres)                                               */
/* ------------------------------------------------------------------ */

export function furLength(part, p, n) {
  const [x, y, z] = p;
  const axx = Math.abs(x);
  const clump = 0.86 + 0.26 * noise3(x * 21 + 1, y * 21 - 3, z * 21 + 7);
  let f = 0.025;

  switch (part) {
    case 'torso': {
      f = 0.017;
      f += 0.007 * smoothstep(0.16, 0.27, z) * smoothstep(0.42, 0.58, y); // chest ruff
      f += 0.004 * smoothstep(0.6, 0.665, y) * (1 - smoothstep(0.25, 0.4, z)); // back
      f -= 0.005 * (1 - smoothstep(0.41, 0.47, y)); // tight belly
      f -= 0.004 * smoothstep(0.33, 0.42, y); // feather the underline short
      break;
    }
    case 'neck': {
      f = 0.026;
      f += 0.006 * smoothstep(0.265, 0.335, z) * smoothstep(0.59, 0.66, y) * (1 - smoothstep(0.715, 0.78, y)); // bib ruff
      f -= 0.007 * smoothstep(0.75, 0.83, y); // close around the skull
      break;
    }
    case 'head': {
      f = 0.010;
      // cheek ruff and back of skull
      f += 0.005 * smoothstep(0.54, 0.45, z) * smoothstep(0.73, 0.79, y);
      f += 0.004 * ellipseMask(axx, y, z, 0.066, 0.768, 0.505, 0.046, 0.056, 0.062);
      f = mix(f, 0.006, smoothstep(0.55, 0.6, z)); // short on the face
      f = mix(f, 0.0035, smoothstep(0.64, 0.7, z)); // close-clipped muzzle
      const dEye = Math.hypot(axx - 0.0525, y - 0.827, z - 0.549);
      f *= smoothstep(0.03, 0.056, dEye);
      // lips and chin line
      if (z > 0.56) f *= mix(0.24, 1, smoothstep(0.734, 0.752, y));
      // around nose leather
      const dNose = Math.hypot(x, (y - 0.766) * 1.2, z - 0.748);
      f *= mix(0.1, 1, smoothstep(0.026, 0.052, dNose));
      break;
    }
    case 'jaw': {
      f = 0.005;
      f += 0.006 * smoothstep(0.746, 0.725, y) * (1 - smoothstep(0.62, 0.67, z));
      f *= mix(0.25, 1, smoothstep(0.52, 0.57, z));
      if (z > 0.655) f = mix(f, 0.003, smoothstep(0.655, 0.69, z));
      break;
    }
    case 'frontUpper':
      f = 0.014 + 0.003 * ellipseMask(axx, y, z, 0.094, 0.44, 0.2, 0.058, 0.075, 0.065);
      break;
    case 'frontLower': {
      const feather = smoothstep(0.22, 0.165, z) * smoothstep(0.10, 0.2, y) * (1 - smoothstep(0.29, 0.37, y));
      f = 0.009 + 0.006 * feather;
      f = mix(f, 0.0075, smoothstep(0.12, 0.075, y));
      f = mix(f, 0.0065, smoothstep(0.07, 0.045, y));
      break;
    }
    case 'hindThigh': {
      const breeches = smoothstep(-0.26, -0.325, z) * smoothstep(0.46, 0.35, y) * smoothstep(0.25, 0.31, y);
      f = 0.018 + 0.008 * breeches;
      break;
    }
    case 'hindShin': {
      const feather = smoothstep(-0.25, -0.31, z) * smoothstep(0.09, 0.16, y) * (1 - smoothstep(0.26, 0.33, y));
      f = 0.013 + 0.007 * feather;
      break;
    }
    case 'hindMeta': {
      f = 0.010 + 0.005 * smoothstep(0.21, 0.15, z) * (1 - smoothstep(0.10, 0.15, y));
      f = mix(f, 0.0072, smoothstep(0.085, 0.045, y));
      break;
    }
    case 'hindPaw': {
      f = 0.0062;
      break;
    }
    default:
      if (part.startsWith('tail')) {
        f = 0.020;
      } else {
        f = 0.015;
      }
  }
  return Math.max(0, f * clump);
}

/** Coarse coat category for the fur shader: 0 roan, 1 white, 2 tan, 3 deep black. */
export function classifyKind(c) {
  const max = Math.max(c.r, c.g, c.b);
  const min = Math.min(c.r, c.g, c.b);
  if (max > 0.45 && max - min < 0.24) return 1;
  if (c.r > c.b * 2.3 + 0.01 && c.g > c.b * 1.25) return 2;
  if (max < 0.045) return 3;
  return 0;
}

export function coatForPart(part, p, extra) {
  let c;
  if (part === 'torso') c = torsoCoat(p);
  else if (part === 'neck') c = neckCoat(p);
  else if (part === 'head') c = headCoat(p);
  else if (part === 'jaw') c = jawCoat(p);
  else if (part.startsWith('tail')) c = tailCoat(p, extra || 0);
  else if (part.startsWith('ear')) c = earCoat(p, part);
  else c = legCoat(part, p);
  return c;
}

export function earCoat(p, part) {
  // outer ear: blue-roan velvet, darkest toward the leather edge and tip
  const n = fbm3(p[0] * 35 + 3, p[1] * 35 - 2, p[2] * 35 + 8, 2);
  let c = blueRoan(p, { mottle: 1.05, light: 0.9 });
  c.lerp(C.charcoal, smoothstep(0.4, 0.84, n) * 0.5);
  c.lerp(C.blueDark, smoothstep(0.62, 0.87, noise3(p[0] * 69, p[1] * 69, p[2] * 69)) * 0.24);
  return c;
}

export const whiteColorForShader = () => C.white;
export { whiteColor, tanColor };

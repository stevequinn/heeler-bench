// Anatomical rest-pose sculpt: every form is a signed distance field in dog-space metres.
// Dog faces +Z, ground is y = 0, its left side is +X (the side nearest the default camera).
import {
  sdEllipsoid, sdRoundCone, sdSphere, smin, smax, ssub,
} from './sdf.js';

const ax = (x) => (x < 0 ? -x : x);

/* ------------------------------------------------------------------ */
/*  Rest-pose pivots (global dog-space)                                */
/* ------------------------------------------------------------------ */

export const PIV = {
  body: [0, 0.50, -0.20],
  neck: [0, 0.60, 0.275],
  head: [0, 0.78, 0.44],
  jaw: [0, 0.776, 0.512],
  eyeL: [0.0525, 0.827, 0.549],
  eyeR: [-0.0525, 0.827, 0.549],
  earL: [0.064, 0.858, 0.436],
  earR: [-0.064, 0.858, 0.436],
  nose: [0, 0.766, 0.742],
  collar: [0, 0.652, 0.318],
  tag: [0, 0.548, 0.43],
  frontL: { S: [0.094, 0.532, 0.192], E: [0.094, 0.386, 0.172] },
  frontR: { S: [-0.094, 0.532, 0.192], E: [-0.094, 0.386, 0.172] },
  hindL: { H: [0.102, 0.525, -0.262], K: [0.102, 0.335, -0.175], A: [0.102, 0.15, -0.312] },
  hindR: { H: [-0.102, 0.525, -0.262], K: [-0.102, 0.335, -0.175], A: [-0.102, 0.15, -0.312] },
};

// Tail spine in rest space. The final three segments sweep to +X so the plume reads from the default camera.
export const TAIL_PTS = [
  [0.0, 0.612, -0.435],
  [0.014, 0.624, -0.525],
  [0.04, 0.602, -0.612],
  [0.074, 0.552, -0.686],
  [0.108, 0.474, -0.739],
  [0.136, 0.388, -0.766],
  [0.152, 0.302, -0.766],
];
export const TAIL_RADII = [0.026, 0.025, 0.024, 0.022, 0.019, 0.015, 0.008];

/* ------------------------------------------------------------------ */
/*  Torso                                                              */
/* ------------------------------------------------------------------ */

export const TORSO = {
  res: 0.0082,
  min: [-0.145, 0.36, -0.495],
  max: [0.145, 0.725, 0.355],
  pivot: PIV.body,
  sdf(x, y, z) {
    const a = ax(x);
    let d = sdEllipsoid(x, y, z, 0, 0.55, 0.085, 0.096, 0.132, 0.195); // deep chest
    d = smin(d, sdEllipsoid(x, y, z, 0, 0.556, -0.085, 0.085, 0.104, 0.17), 0.05); // barrel
    d = smin(d, sdEllipsoid(x, y, z, 0, 0.573, -0.225, 0.07, 0.075, 0.1), 0.05); // loin tuck
    d = smin(d, sdEllipsoid(x, y, z, 0, 0.56, -0.335, 0.092, 0.108, 0.13), 0.05); // croup
    d = smin(d, sdEllipsoid(x, y, z, 0, 0.64, 0.205, 0.058, 0.056, 0.105), 0.048); // neck root
    d = smin(d, sdEllipsoid(x, y, z, 0, 0.652, -0.065, 0.035, 0.033, 0.215), 0.05); // topline
    d = smin(d, sdEllipsoid(a, y, z, 0.084, 0.552, 0.18, 0.044, 0.09, 0.105), 0.045); // shoulders
    d = smin(d, sdEllipsoid(a, y, z, 0.082, 0.552, -0.295, 0.047, 0.09, 0.108), 0.05); // haunches
    // slight belly tuck
    d = smax(d, -sdEllipsoid(x, y, z, 0, 0.505, -0.15, 0.09, 0.105, 0.25), 0.035);
    return d;
  },
};

/* ------------------------------------------------------------------ */
/*  Neck                                                               */
/* ------------------------------------------------------------------ */

export const NECK = {
  res: 0.008,
  min: [-0.13, 0.50, 0.165],
  max: [0.13, 0.87, 0.535],
  pivot: PIV.neck,
  sdf(x, y, z) {
    let d = sdRoundCone(x, y, z, 0, 0.605, 0.255, 0, 0.775, 0.405, 0.087, 0.064);
    d = smin(d, sdEllipsoid(x, y, z, 0, 0.66, 0.318, 0.057, 0.084, 0.058), 0.04);
    d = smin(d, sdEllipsoid(x, y, z, 0, 0.712, 0.31, 0.045, 0.076, 0.054), 0.04);
    return d;
  },
};

/* ------------------------------------------------------------------ */
/*  Head                                                               */
/* ------------------------------------------------------------------ */

export const HEAD = {
  res: 0.0042,
  min: [-0.108, 0.695, 0.345],
  max: [0.108, 0.905, 0.815],
  pivot: PIV.head,
  sdf(x, y, z) {
    const a = ax(x);
    let d = sdEllipsoid(x, y, z, 0, 0.805, 0.481, 0.085, 0.076, 0.104); // cranium
    d = smin(d, sdEllipsoid(x, y, z, 0, 0.837, 0.507, 0.059, 0.046, 0.066), 0.045); // domed forehead
    d = smin(d, sdEllipsoid(a, y, z, 0.06, 0.756, 0.494, 0.042, 0.054, 0.062), 0.04); // cheek
    d = smin(d, sdEllipsoid(a, y, z, 0.046, 0.845, 0.546, 0.032, 0.02, 0.032), 0.028); // brow
    // strong stop, bridge and a shorter, fuller collie muzzle
    d = smin(d, sdEllipsoid(x, y, z, 0, 0.789, 0.592, 0.046, 0.043, 0.07), 0.036);
    d = smin(d, sdEllipsoid(x, y, z, 0, 0.769, 0.664, 0.038, 0.036, 0.062), 0.032);
    d = smin(d, sdEllipsoid(a, y, z, 0.027, 0.752, 0.642, 0.028, 0.027, 0.054), 0.026); // flews
    // carve a compact eye socket so the lidded eyes sit into the skull
    const orbit = sdEllipsoid(a, y, z, 0.0525, 0.827, 0.556, 0.0178, 0.0178, 0.022);
    d = ssub(d, orbit, 0.006);
    return d;
  },
};

export const JAW = {
  res: 0.0046,
  min: [-0.068, 0.70, 0.48],
  max: [0.068, 0.80, 0.72],
  pivot: PIV.jaw,
  sdf(x, y, z) {
    const a = ax(x);
    let d = sdEllipsoid(x, y, z, 0, 0.74, 0.602, 0.032, 0.025, 0.08);
    d = smin(d, sdEllipsoid(a, y, z, 0.029, 0.748, 0.566, 0.021, 0.025, 0.07), 0.025);
    d = smin(d, sdEllipsoid(x, y, z, 0, 0.74, 0.652, 0.029, 0.023, 0.042), 0.028);
    return d;
  },
};

/* ------------------------------------------------------------------ */
/*  Nose                                                               */
/* ------------------------------------------------------------------ */

export const NOSE = {
  res: 0.0014,
  min: [-0.04, 0.722, 0.705],
  max: [0.04, 0.808, 0.782],
  pivot: PIV.nose,
  sdf(x, y, z) {
    const a = ax(x);
    // broad, slightly flattened nose leather
    let d = sdEllipsoid(x, y, z, 0, 0.772, 0.744, 0.0192, 0.0134, 0.0118);
    d = smin(d, sdEllipsoid(a, y, z, 0.0138, 0.7645, 0.7405, 0.0118, 0.0128, 0.014), 0.0105);
    d = smin(d, sdEllipsoid(x, y, z, 0, 0.7555, 0.7385, 0.0094, 0.0112, 0.0122), 0.0105);
    // nostrils
    const n1 = sdEllipsoid(a, y, z, 0.0108, 0.7665, 0.752, 0.004, 0.0048, 0.008);
    d = ssub(d, n1, 0.003);
    // philtrum cleft
    d = ssub(d, sdEllipsoid(x, y, z, 0, 0.746, 0.749, 0.0018, 0.010, 0.007), 0.0028);
    return d;
  },
};

/* ------------------------------------------------------------------ */
/*  Legs                                                               */
/* ------------------------------------------------------------------ */

function pawSdf(x, y, z, cx, cz) {
  // compact paw base + four distinct forward toe lobes
  let d = sdEllipsoid(x, y, z, cx, 0.03, cz - 0.008, 0.0235, 0.026, 0.025);
  const offs = [-0.0186, -0.0062, 0.0062, 0.0186];
  const fwd = [0.024, 0.034, 0.034, 0.024];
  const rr = [0.0082, 0.0096, 0.0096, 0.0082];
  for (let i = 0; i < 4; i++) {
    d = smin(d, sdEllipsoid(x, y, z, cx + offs[i], 0.02, cz + fwd[i] + 0.006, rr[i], 0.0195, 0.0245), 0.0055);
  }
  // knuckle ridge behind the toes
  d = smin(d, sdEllipsoid(x, y, z, cx, 0.034, cz + 0.004, 0.019, 0.015, 0.018), 0.012);
  return d;
}

export const FRONT_UPPER = {
  res: 0.0056,
  min: [-0.175, 0.31, 0.105],
  max: [0.175, 0.585, 0.30],
  sdf(x, y, z, side) {
    const xc = side * 0.094;
    // shoulder down the upper arm to a set-back elbow
    let d = sdRoundCone(x, y, z, xc, 0.53, 0.19, xc, 0.388, 0.172, 0.05, 0.035);
    d = smin(d, sdEllipsoid(x, y, z, xc, 0.462, 0.19, 0.04, 0.075, 0.052), 0.032); // upper arm
    d = smin(d, sdEllipsoid(x, y, z, xc, 0.388, 0.174, 0.033, 0.034, 0.038), 0.022); // elbow
    return d;
  },
};

export const FRONT_LOWER = {
  res: 0.0052,
  min: [-0.172, -0.012, 0.12],
  max: [0.172, 0.44, 0.35],
  sdf(x, y, z, side) {
    const xc = side * 0.094;
    // forearm to a defined carpus, then a forward-sloped pastern into the paw
    let d = sdRoundCone(x, y, z, xc, 0.39, 0.174, xc, 0.122, 0.222, 0.035, 0.023);
    d = smin(d, sdEllipsoid(x, y, z, xc, 0.305, 0.19, 0.031, 0.072, 0.038), 0.026); // forearm belly
    d = smin(d, sdEllipsoid(x, y, z, xc, 0.116, 0.22, 0.026, 0.026, 0.03), 0.02); // carpus
    d = smin(d, sdEllipsoid(x, y, z, xc, 0.108, 0.198, 0.016, 0.02, 0.014), 0.014); // carpal pad
    d = smin(d, sdRoundCone(x, y, z, xc, 0.106, 0.226, xc, 0.05, 0.252, 0.024, 0.026), 0.016);
    d = smin(d, pawSdf(x, y, z, xc, 0.264), 0.015);
    return d;
  },
};

export const HIND_THIGH = {
  res: 0.006,
  min: [-0.205, 0.265, -0.405],
  max: [0.205, 0.605, -0.09],
  sdf(x, y, z, side) {
    const xc = side * 0.102;
    // hip to stifle, built from thigh planes instead of a round haunch ball
    let d = sdRoundCone(x, y, z, xc, 0.52, -0.25, xc, 0.34, -0.18, 0.058, 0.04);
    d = smin(d, sdEllipsoid(x, y, z, xc, 0.435, -0.226, 0.04, 0.085, 0.052), 0.04); // thigh muscle
    d = smin(d, sdEllipsoid(x, y, z, xc, 0.512, -0.3, 0.044, 0.066, 0.064), 0.042); // buttock
    d = smin(d, sdEllipsoid(x, y, z, xc, 0.34, -0.182, 0.032, 0.034, 0.036), 0.024); // stifle
    return d;
  },
};

export const HIND_SHIN = {
  res: 0.0052,
  min: [-0.19, 0.08, -0.37],
  max: [0.19, 0.40, -0.105],
  sdf(x, y, z, side) {
    const xc = side * 0.102;
    // gaskin with a calf plane and a set-back hock
    let d = sdRoundCone(x, y, z, xc, 0.342, -0.182, xc, 0.15, -0.31, 0.04, 0.026);
    d = smin(d, sdEllipsoid(x, y, z, xc, 0.272, -0.214, 0.03, 0.064, 0.04), 0.028);
    d = smin(d, sdEllipsoid(x, y, z, xc, 0.148, -0.312, 0.026, 0.03, 0.03), 0.02);
    return d;
  },
};

export const HIND_META = {
  res: 0.005,
  min: [-0.185, 0.0, -0.37],
  max: [0.185, 0.205, -0.17],
  pivot: [0.102, 0.036, -0.262],
  sdf(x, y, z, side) {
    const xc = side * 0.102;
    let d = sdRoundCone(x, y, z, xc, 0.152, -0.314, xc, 0.046, -0.26, 0.028, 0.026);
    d = smin(d, sdEllipsoid(x, y, z, xc, 0.038, -0.262, 0.028, 0.028, 0.033), 0.018);
    return d;
  },
};

export const HIND_PAW = {
  res: 0.0044,
  min: [-0.185, -0.012, -0.315],
  max: [0.185, 0.085, -0.16],
  pivot: [0.102, 0.036, -0.262],
  sdf(x, y, z, side) {
    const xc = side * 0.102;
    return pawSdf(x, y, z, xc, -0.246);
  },
};

/* ------------------------------------------------------------------ */
/*  Tail segments                                                      */
/* ------------------------------------------------------------------ */

export function tailSegment(i) {
  const p0 = TAIL_PTS[i], p1 = TAIL_PTS[i + 1];
  const r0 = TAIL_RADII[i], r1 = TAIL_RADII[i + 1];
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
  const l = Math.hypot(dx, dy, dz) || 1;
  const ux = dx / l, uy = dy / l, uz = dz / l;
  const ext = 0.042;
  const a = [p0[0] - ux * ext, p0[1] - uy * ext, p0[2] - uz * ext];
  const b = [p1[0] + ux * ext, p1[1] + uy * ext, p1[2] + uz * ext];
  const m = 0.06;
  const min = [Math.min(a[0], b[0]) - r0 - m, Math.min(a[1], b[1]) - r0 - m, Math.min(a[2], b[2]) - r0 - m];
  const max = [Math.max(a[0], b[0]) + r0 + m, Math.max(a[1], b[1]) + r0 + m, Math.max(a[2], b[2]) + r0 + m];
  return {
    res: 0.0068,
    min, max, pivot: p0,
    sdf(x, y, z) {
      // pure overlapping round cones: the generous overlap hides the joints, leaving one tapered plume
      return sdRoundCone(x, y, z, a[0], a[1], a[2], b[0], b[1], b[2], r0, r1);
    },
  };
}

export { sdSphere };

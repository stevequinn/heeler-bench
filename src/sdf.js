// Signed-distance sculpting helpers and surface-nets meshing.
import isosurfacePkg from 'isosurface';
import * as THREE from 'three';

const { surfaceNets } = isosurfacePkg;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const mix = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export function sdSphere(x, y, z, cx, cy, cz, r) {
  const dx = x - cx, dy = y - cy, dz = z - cz;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
}

// Approximate ellipsoid distance (Inigo Quilez's bound), negative inside.
export function sdEllipsoid(x, y, z, cx, cy, cz, rx, ry, rz) {
  const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz;
  const k0 = Math.sqrt(px * px + py * py + pz * pz);
  if (k0 < 1e-6) return -Math.min(rx, ry, rz);
  const qx = px / rx, qy = py / ry, qz = pz / rz;
  const k1 = Math.sqrt(qx * qx + qy * qy + qz * qz);
  return (k0 * (k0 - 1)) / k1;
}

export function sdCapsule(x, y, z, ax, ay, az, bx, by, bz, r) {
  const pax = x - ax, pay = y - ay, paz = z - az;
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const h = clamp((pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz), 0, 1);
  const dx = pax - bax * h, dy = pay - bay * h, dz = paz - baz * h;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
}

// Exact rounded cone from (a, r1) to (b, r2).
export function sdRoundCone(x, y, z, ax, ay, az, bx, by, bz, r1, r2) {
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const pax = x - ax, pay = y - ay, paz = z - az;
  const yy = pax * bax + pay * bay + paz * baz;
  const zz = yy - l2;
  const qx = pax * l2 - bax * yy, qy = pay * l2 - bay * yy, qz = paz * l2 - baz * yy;
  const x2 = qx * qx + qy * qy + qz * qz;
  const y2 = yy * yy * l2;
  const z2 = zz * zz * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
  return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - r1;
}

export function smin(a, b, k) {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

export function smax(a, b, k) {
  return -smin(-a, -b, k);
}

// Smooth subtraction: carve b out of a.
export function ssub(a, b, k) {
  return smax(a, -b, k);
}

/**
 * Mesh an SDF with Surface Nets.
 * Returns an indexed BufferGeometry with position, normal, aRest, aAO.
 */
export function surfaceGeometry({ min, max, res, sdf, ao = true, aoScale = 1 }) {
  const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const dims = [
    Math.max(4, Math.round(size[0] / res)),
    Math.max(4, Math.round(size[1] / res)),
    Math.max(4, Math.round(size[2] / res)),
  ];
  const mesh = surfaceNets(dims, sdf, [min, max]);
  const verts = mesh.positions;
  const cells = mesh.cells;
  const n = verts.length;

  const positions = new Float32Array(n * 3);
  const normals = new Float32Array(n * 3);
  const rest = new Float32Array(n * 3);
  const aoAttr = new Float32Array(n);
  const step = Math.min(size[0] / dims[0], size[1] / dims[1], size[2] / dims[2]);
  const eps = step * 0.75;
  const inv = 1 / (2 * eps);

  for (let i = 0; i < n; i++) {
    const v = verts[i];
    const x = v[0], y = v[1], z = v[2];
    const i3 = i * 3;
    positions[i3] = x; positions[i3 + 1] = y; positions[i3 + 2] = z;
    rest[i3] = x; rest[i3 + 1] = y; rest[i3 + 2] = z;

    let nx = sdf(x + eps, y, z) - sdf(x - eps, y, z);
    let ny = sdf(x, y + eps, z) - sdf(x, y - eps, z);
    let nz = sdf(x, y, z + eps) - sdf(x, y, z - eps);
    const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    normals[i3] = nx; normals[i3 + 1] = ny; normals[i3 + 2] = nz;

    if (ao) {
      const hs = [0.012, 0.03, 0.065];
      const ws = [0.45, 0.35, 0.2];
      let occ = 0;
      for (let k = 0; k < 3; k++) {
        const h = hs[k] * Math.max(0.65, Math.min(1.4, step / 0.005));
        const d = sdf(x + nx * h, y + ny * h, z + nz * h);
        occ += ws[k] * clamp((h - d) / h, 0, 1);
      }
      aoAttr[i] = clamp(1 - occ * 0.86 * aoScale, 0.28, 1);
    } else {
      aoAttr[i] = 1;
    }
  }

  const indices = new Uint32Array(cells.length * 3);
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    indices[i * 3] = c[0];
    indices[i * 3 + 1] = c[1];
    indices[i * 3 + 2] = c[2];
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('aRest', new THREE.BufferAttribute(rest, 3));
  geometry.setAttribute('aAO', new THREE.BufferAttribute(aoAttr, 1));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}

/**
 * Carve a geometry's rest-space positions by subtracting a pivot, keeping aRest global.
 */
export function toLocal(geometry, pivot) {
  const pos = geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(i, pos.getX(i) - pivot[0], pos.getY(i) - pivot[1], pos.getZ(i) - pivot[2]);
  }
  pos.needsUpdate = true;
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}

/** Planar UVs from rest coordinates, useful for small non-furry parts. */
export function addPlanarUV(geometry, axisA = 'x', axisB = 'y', scale = 1, offset = [0, 0]) {
  const rest = geometry.getAttribute('aRest') || geometry.getAttribute('position');
  const uv = new Float32Array(rest.count * 2);
  const ia = axisA === 'x' ? 0 : axisA === 'y' ? 1 : 2;
  const ib = axisB === 'x' ? 0 : axisB === 'y' ? 1 : 2;
  for (let i = 0; i < rest.count; i++) {
    uv[i * 2] = rest.array[i * 3 + ia] * scale + offset[0];
    uv[i * 2 + 1] = rest.array[i * 3 + ib] * scale + offset[1];
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

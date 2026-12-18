// Last light at the yards: a procedural twilight stockyard, eucalypt silhouettes and dust.
import * as THREE from 'three';
import { makeMoteTexture } from './textures.js';
import { hash2, hashInt, noise3 } from './noise.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function noise2(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
}

function fbm2(x, y, octaves = 3) {
  let amp = 0.5, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2(x * freq + i * 13.7, y * freq - i * 7.1);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

/* ------------------------------------------------------------------ */
/*  Sky                                                                */
/* ------------------------------------------------------------------ */

function createSky(sunDir) {
  const geo = new THREE.SphereGeometry(90, 48, 32);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uSunDir: { value: sunDir.clone() },
      uZenith: { value: new THREE.Color('#101a36') },
      uMid: { value: new THREE.Color('#3d4c74') },
      uHorizon: { value: new THREE.Color('#d29272') },
      uHaze: { value: new THREE.Color('#e8b78c') },
      uSun: { value: new THREE.Color('#ffd39b') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vDir;
      uniform vec3 uSunDir;
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uHaze;
      uniform vec3 uSun;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i), b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm(vec2 p) {
        float s = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) {
          s += a * vnoise(p);
          p = p * 2.03 + vec2(11.7, 5.3);
          a *= 0.5;
        }
        return s;
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -0.15, 1.0);
        float t = smoothstep(-0.02, 0.5, h);
        // the cool slate band rises quickly out of the warm horizon
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.24, t));
        col = mix(col, uZenith, smoothstep(0.24, 0.86, t));

        // shallow warm haze hugging the horizon only
        float band = exp(-pow(max(h - 0.004, 0.0) * 17.0, 2.0));
        col = mix(col, uHaze, band * 0.3);

        // sun glow
        float sd = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSun * (pow(sd, 300.0) * 1.2 + pow(sd, 26.0) * 0.18 + pow(sd, 4.0) * 0.03);

        // high dusty cloud streaks, cool above and lit from below by the set sun
        vec2 cuv = vec2(atan(d.z, d.x) * 1.7, d.y * 5.8);
        float cloud = fbm(cuv + vec2(2.0, 1.0));
        cloud = smoothstep(0.54, 0.76, cloud) * smoothstep(0.02, 0.12, h) * (1.0 - smoothstep(0.36, 0.62, h));
        vec3 cloudCol = mix(vec3(0.22, 0.21, 0.33), uHaze, 0.32 + 0.36 * sd);
        col = mix(col, cloudCol, cloud * 0.42);

        // order dither keeps the gradient and glow free of banding
        col += (hash21(gl_FragCoord.xy + vec2(0.37, 0.71)) - 0.5) / 255.0;

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'sky';
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return mesh;
}

/* ------------------------------------------------------------------ */
/*  Ground texture                                                     */
/* ------------------------------------------------------------------ */

function createGroundTexture(radius = 22, size = 640) {
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);

  const clay = [104, 83, 65];
  const dry = [112, 102, 74];
  const loam = [64, 51, 44];
  const yard = [122, 101, 80];
  const track = [142, 120, 95];
  const outer = [52, 44, 42];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const nx = u - 0.5, ny = v - 0.5;
      const r = Math.hypot(nx, ny) * 2;

      const n = fbm2(u * 5.4 + 3.1, v * 5.4 - 1.7, 3);
      const patch = fbm2(u * 2.2 + 9.3, v * 2.2 + 4.4, 2);
      const fine = fbm2(u * 44 + 1.2, v * 44 + 7.7, 2);

      let R = clay[0], G = clay[1], B = clay[2];
      const grass = smoothstep(0.41, 0.62, n * 0.62 + patch * 0.38);
      R = lerp(R, dry[0], grass); G = lerp(G, dry[1], grass); B = lerp(B, dry[2], grass);
      const shade = smoothstep(0.5, 0.8, patch);
      R = lerp(R, loam[0], shade * 0.52); G = lerp(G, loam[1], shade * 0.52); B = lerp(B, loam[2], shade * 0.52);

      // the packed yard around the dog
      const yardAmt = 1 - smoothstep(0.03, 0.34, r);
      const yardN = smoothstep(0.35, 0.7, fine) * 0.5;
      R = lerp(R, yard[0], yardAmt * (0.5 + yardN)); G = lerp(G, yard[1], yardAmt * (0.5 + yardN)); B = lerp(B, yard[2], yardAmt * (0.5 + yardN));

      // an old hoof-worn ring
      const ring = Math.exp(-Math.pow((r - 0.16) / 0.028, 2)) * (0.35 + 0.4 * fbm2(u * 8, v * 8, 2));
      R = lerp(R, track[0], ring * 0.42); G = lerp(G, track[1], ring * 0.42); B = lerp(B, track[2], ring * 0.42);

      // fine grit
      const grit = (hash2(x * 3, y * 3) - 0.5) * 20 + (fine - 0.5) * 22;
      R += grit; G += grit * 0.92; B += grit * 0.8;

      // melt into the haze at the edge
      const edge = smoothstep(0.68, 0.99, r) * 0.55;
      R = lerp(R, outer[0], edge); G = lerp(G, outer[1], edge); B = lerp(B, outer[2], edge);

      const i = (y * size + x) * 4;
      img.data[i] = clamp(R, 0, 255);
      img.data[i + 1] = clamp(G, 0, 255);
      img.data[i + 2] = clamp(B, 0, 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // pebbles, twigs and straw
  let seed = 8123;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 1200; i++) {
    const x = rnd() * size, y = rnd() * size;
    const w = 0.6 + rnd() * 2.4, h = 0.5 + rnd() * 1.7;
    const light = rnd() < 0.5;
    ctx.fillStyle = light
      ? `rgba(${168 + rnd() * 30},${146 + rnd() * 26},${118 + rnd() * 22},${0.16 + rnd() * 0.2})`
      : `rgba(${48 + rnd() * 30},${36 + rnd() * 24},${28 + rnd() * 18},${0.18 + rnd() * 0.22})`;
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, rnd() * Math.PI, 0, TAU);
    ctx.fill();
  }
  for (let i = 0; i < 460; i++) {
    const x = rnd() * size, y = rnd() * size;
    const a = rnd() * TAU;
    const l = 2 + rnd() * 8;
    ctx.strokeStyle = rnd() < 0.6
      ? `rgba(${150 + rnd() * 40},${130 + rnd() * 30},${84 + rnd() * 26},${0.22 + rnd() * 0.24})`
      : `rgba(64,48,34,${0.18 + rnd() * 0.2})`;
    ctx.lineWidth = 0.6 + rnd() * 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }

  // scattered dry straw / grass litter clumps
  for (let c = 0; c < 150; c++) {
    const cx0 = rnd() * size, cy0 = rnd() * size;
    const rad = 4 + rnd() * 10;
    const n = 5 + Math.floor(rnd() * 7);
    for (let k = 0; k < n; k++) {
      const a = rnd() * TAU, l = rad * (0.5 + rnd() * 0.8);
      ctx.strokeStyle = `rgba(${158 + rnd() * 42},${134 + rnd() * 34},${88 + rnd() * 26},${0.2 + rnd() * 0.24})`;
      ctx.lineWidth = 0.7 + rnd() * 1.3;
      ctx.beginPath();
      ctx.moveTo(cx0 + Math.cos(a) * l * 0.2, cy0 + Math.sin(a) * l * 0.2);
      ctx.lineTo(cx0 + Math.cos(a) * l, cy0 + Math.sin(a) * l);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/* ------------------------------------------------------------------ */
/*  Grass                                                              */
/* ------------------------------------------------------------------ */

function makeGrassGeometry(blades = 9) {
  const pos = [], col = [], idx = [], nrm = [];
  const base = new THREE.Color('#413a24');
  const tip = new THREE.Color('#c9b172');
  const segs = 3;
  for (let b = 0; b < blades; b++) {
    const ang = (b / blades) * TAU + hash2(b, 31) * 1.2;
    const lean = 0.18 + hash2(b, 7) * 0.42;
    const h = 0.38 + hash2(b, 11) * 0.42;
    const w = 0.016 + hash2(b, 17) * 0.017;
    const dx = Math.cos(ang), dz = Math.sin(ang);
    const sx = -dz, sz = dx;
    const twist = (hash2(b, 23) - 0.5) * 0.7;
    for (let k = 0; k <= segs; k++) {
      const t = k / segs;
      const y = h * t;
      const bend = lean * t * t;
      const cx = dx * bend, cz = dz * bend;
      const half = w * (1 - t * 0.9);
      const tx = sx * half + dx * twist * t * half;
      const tz = sz * half + dz * twist * t * half;
      pos.push(cx + tx, y, cz + tz, cx - tx, y, cz - tz);
      const c = base.clone().lerp(tip, smoothstep(0.1, 1.0, t) * 0.9);
      c.offsetHSL(0, 0, (hash2(b, k + 40) - 0.5) * 0.05);
      col.push(c.r, c.g, c.b, c.r, c.g, c.b);
      nrm.push(0, 1, 0, 0, 1, 0);
    }
    for (let k = 0; k < segs; k++) {
      const q = (b * (segs + 1) + k) * 2;
      idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/* ------------------------------------------------------------------ */
/*  Timber, rocks, trees                                               */
/* ------------------------------------------------------------------ */

function beamBetween(a, b, radius, material, radial = 6) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(radius, radius, len, radial);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function makeTimberTexture() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const warp = fbm2(x * 0.014, y * 0.006 + 4.2, 2) * 34 + Math.sin(y * 0.045 + x * 0.006) * 5;
      const grain = Math.pow(Math.abs(Math.sin((x + warp) * 0.32)), 0.72);
      const fine = fbm2(x * 0.32, y * 0.035, 2);
      const crack = smoothstep(0.82, 0.97, Math.abs(Math.sin((x + warp * 1.6) * 0.15 + y * 0.007)));
      const v = 122 + grain * 52 + (fine - 0.5) * 34 + (hash2(x * 3, y) - 0.5) * 16 - crack * 42;
      const i = (y * S + x) * 4;
      img.data[i] = clamp(v * 1.06, 0, 255);
      img.data[i + 1] = clamp(v * 0.96, 0, 255);
      img.data[i + 2] = clamp(v * 0.83, 0, 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // weathered knots
  let seed = 919;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 5; i++) {
    const kx = 22 + rnd() * (S - 44), ky = rnd() * S, kr = 3 + rnd() * 5;
    const g = ctx.createRadialGradient(kx, ky, 0.5, kx, ky, kr * 2.2);
    g.addColorStop(0, 'rgba(42,30,20,0.85)');
    g.addColorStop(0.4, 'rgba(62,46,32,0.55)');
    g.addColorStop(1, 'rgba(74,58,42,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(kx, ky, kr * 1.25, kr * 2.1, 0.25, 0, TAU);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createFence() {
  const group = new THREE.Group();
  group.name = 'stockyard';
  const timber = makeTimberTexture();
  const wood = new THREE.MeshStandardMaterial({ color: 0x9a8d7f, map: timber, roughness: 0.9, metalness: 0 });
  const woodDark = new THREE.MeshStandardMaterial({ color: 0x7f7367, map: timber, roughness: 0.93, metalness: 0 });
  let seed = 4711;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  function run(points, heights = [0.3, 0.58, 0.84]) {
    const posts = [];
    for (const [x, z] of points) {
      const h = 1.04 + (rnd() - 0.5) * 0.08;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.085, h, 0.085), wood);
      post.position.set(x + (rnd() - 0.5) * 0.05, h / 2 - 0.02, z + (rnd() - 0.5) * 0.05);
      post.rotation.set((rnd() - 0.5) * 0.035, rnd() * 0.4, (rnd() - 0.5) * 0.05);
      post.castShadow = true;
      post.receiveShadow = true;
      group.add(post);
      posts.push(post.position.clone());
    }
    for (let i = 0; i < posts.length - 1; i++) {
      const a = posts[i], b = posts[i + 1];
      for (const h of heights) {
        const pa = a.clone(), pb = b.clone();
        pa.y = h + (rnd() - 0.5) * 0.02;
        pb.y = h + (rnd() - 0.5) * 0.02;
        const rail = beamBetween(pa, pb, 0.028, woodDark, 4);
        rail.rotation.z += (rnd() - 0.5) * 0.008;
        group.add(rail);
      }
    }
  }

  const lineA = [];
  for (let i = 0; i < 12; i++) lineA.push([-4.1 + (rnd() - 0.5) * 0.05, -11.5 + i * 1.28]);
  run(lineA);
  const lineB = [];
  for (let i = 0; i < 9; i++) lineB.push([-4.1 + i * 1.32, -11.5 + (rnd() - 0.5) * 0.06]);
  run(lineB);

  // a diagonal brace in one bay
  const brace = beamBetween(new THREE.Vector3(-4.1, 0.12, -10.2), new THREE.Vector3(-4.1, 1.05, -8.9), 0.024, woodDark, 4);
  group.add(brace);

  return group;
}

function createRocks() {
  const group = new THREE.Group();
  group.name = 'rocks';
  const mats = [
    new THREE.MeshStandardMaterial({ color: 0x58483b, roughness: 1, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: 0x4a3d34, roughness: 1, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: 0x6a5745, roughness: 1, flatShading: true }),
  ];
  let seed = 90210;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 18; i++) {
    const ang = rnd() * TAU;
    const dist = 2.2 + Math.pow(rnd(), 0.7) * 15;
    const s = 0.09 + Math.pow(rnd(), 2.2) * 0.42;
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const p = geo.getAttribute('position');
    for (let v = 0; v < p.count; v++) {
      const nx = p.getX(v), ny = p.getY(v), nz = p.getZ(v);
      const n = noise3(nx * 2.2 + i * 3.1, ny * 2.2, nz * 2.2 + 7);
      const k = 0.78 + n * 0.4;
      p.setXYZ(v, nx * k, ny * k * 0.62, nz * k);
    }
    geo.computeVertexNormals();
    const rock = new THREE.Mesh(geo, mats[i % mats.length]);
    rock.scale.setScalar(s);
    rock.position.set(Math.cos(ang) * dist, s * 0.24 - 0.01, Math.sin(ang) * dist);
    rock.rotation.y = rnd() * TAU;
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
  }
  return group;
}

function createEucalyptus(x, z, height, seed) {
  let s = seed;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  const bark = new THREE.MeshStandardMaterial({ color: 0x5d564e, roughness: 0.95 });
  const barkLight = new THREE.MeshStandardMaterial({ color: 0x847b6e, roughness: 0.95 });

  const trunkH = height * 0.48;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(height * 0.011, height * 0.026, trunkH, 7), bark);
  trunk.position.y = trunkH / 2;
  trunk.rotation.z = (rnd() - 0.5) * 0.08;
  trunk.castShadow = true;
  group.add(trunk);
  // pale upper limb, eucalypts shed their lower bark
  const upper = new THREE.Mesh(new THREE.CylinderGeometry(height * 0.006, height * 0.012, height * 0.3, 6), barkLight);
  upper.position.y = trunkH + height * 0.14;
  upper.rotation.z = (rnd() - 0.5) * 0.14;
  group.add(upper);

  // one small crumpled leaf spray, instanced into airy clusters per tree
  const leafGeo = new THREE.IcosahedronGeometry(1, 0);
  {
    const p = leafGeo.getAttribute('position');
    for (let v = 0; v < p.count; v++) {
      const nx = p.getX(v), ny = p.getY(v), nz = p.getZ(v);
      const n = noise3(nx * 2.6 + seed, ny * 2.6 + 1.3, nz * 2.6 - 2.1);
      const k = 0.8 + n * 0.38;
      p.setXYZ(v, nx * k, ny * k * 0.72, nz * k);
    }
    leafGeo.computeVertexNormals();
  }
  const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, flatShading: true });
  const leafA = new THREE.Color(0x3f4c3f);
  const leafDark = new THREE.Color(0x2a3531);
  const leafWarm = new THREE.Color(0x595a43);
  const leafOlive = new THREE.Color(0x4a5741);
  const leaves = [];
  const dummy = new THREE.Object3D();
  const addLeaf = (px, py, pz, sx, sy, sz) => {
    dummy.position.set(px, py, pz);
    dummy.rotation.set((rnd() - 0.5) * 1.7, rnd() * TAU, (rnd() - 0.5) * 1.7);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    const c = leafA.clone().lerp(rnd() < 0.36 ? leafDark : rnd() < 0.55 ? leafWarm : leafOlive, 0.2 + rnd() * 0.6);
    const up = clamp((py - trunkH) / Math.max(0.001, height - trunkH), 0, 1);
    c.multiplyScalar((0.72 + 0.26 * up) * (0.84 + rnd() * 0.3));
    leaves.push({ m: dummy.matrix.clone(), c });
  };
  // each loose clump becomes a spray of small sickle-leaved clusters rather than one flat pad
  const addClump = (px, py, pz, sx, sy, sz) => {
    const fs = (sx + sz) * 0.5;
    const sub = 8;
    for (let i = 0; i < sub; i++) {
      const a = rnd() * TAU;
      const r = Math.pow(rnd(), 0.62);
      const ox = Math.cos(a) * r * sx * 0.78;
      const oz = Math.sin(a) * r * sz * 0.78;
      const oy = (rnd() - 0.5) * fs * 1.45;
      const ls = fs * (i === 0 ? 0.4 : 0.24 + rnd() * 0.2);
      addLeaf(px + ox, py + oy, pz + oz, ls * (0.8 + rnd() * 0.55), ls * (0.55 + rnd() * 0.5), ls * (0.78 + rnd() * 0.5));
    }
  };

  const branches = 5;
  for (let i = 0; i < branches; i++) {
    const a = (i / branches) * TAU + (rnd() - 0.5) * 0.8;
    const startY = trunkH * (0.68 + rnd() * 0.28);
    const reach = height * (0.2 + rnd() * 0.13);
    const rise = height * (0.12 + rnd() * 0.16);
    const start = new THREE.Vector3(Math.cos(a) * 0.06, startY, Math.sin(a) * 0.06);
    const end = new THREE.Vector3(Math.cos(a) * reach, startY + rise, Math.sin(a) * reach);
    const br = beamBetween(start, end, height * 0.008, barkLight, 5);
    group.add(br);

    // airy drooping sprays of leaves along the outer half of each limb
    const fSize = height * (0.046 + rnd() * 0.022);
    for (let c = 0; c < 11; c++) {
      const t = 0.46 + c * 0.068 + (rnd() - 0.5) * 0.04;
      const off = new THREE.Vector3((rnd() - 0.5) * reach * 0.68, (rnd() - 0.58) * rise * 1.05, (rnd() - 0.5) * reach * 0.68);
      const px = end.x * t + off.x;
      const py = start.y + (end.y - start.y) * Math.min(t, 1.1) - c * fSize * 0.16 + off.y;
      const pz = end.z * t + off.z;
      const sx = fSize * (1.05 + rnd() * 0.8);
      const sz = sx * (0.8 + rnd() * 0.4);
      addClump(px, py, pz, sx, fSize * 0.4, sz);
    }
  }
  // loose crown sprays
  for (let c = 0; c < 17; c++) {
    const a = rnd() * TAU;
    const r = height * (0.04 + rnd() * 0.22);
    const f = height * (0.044 + rnd() * 0.022);
    addClump(
      Math.cos(a) * r,
      trunkH + height * (0.16 + rnd() * 0.26),
      Math.sin(a) * r,
      f * (1.05 + rnd() * 0.7), f * 0.4, f * (0.9 + rnd() * 0.7)
    );
  }
  if (leaves.length) {
    const inst = new THREE.InstancedMesh(leafGeo, leafMat, leaves.length);
    for (let i = 0; i < leaves.length; i++) {
      inst.setMatrixAt(i, leaves[i].m);
      inst.setColorAt(i, leaves[i].c);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.castShadow = false;
    inst.receiveShadow = false;
    inst.frustumCulled = false;
    inst.name = 'eucalypt-foliage';
    group.add(inst);
  }
  group.rotation.y = rnd() * Math.PI;
  return group;
}

function createWindmill(x, z) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = 0.45;
  const metal = new THREE.MeshStandardMaterial({ color: 0x33313a, roughness: 0.62, metalness: 0.55 });
  const metalDark = new THREE.MeshStandardMaterial({ color: 0x24232a, roughness: 0.7, metalness: 0.4 });
  const H = 4.4;

  const base = 0.62, top = 0.16;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [sx, sz] of corners) {
    const a = new THREE.Vector3(sx * base, 0, sz * base);
    const b = new THREE.Vector3(sx * top, H, sz * top);
    group.add(beamBetween(a, b, 0.028, metalDark, 5));
  }
  // cross bracing
  for (let level = 1; level <= 3; level++) {
    const t = level / 4;
    const r = lerp(base, top, t);
    const y = H * t;
    const pts = [[-r, -r], [r, -r], [r, r], [-r, r]];
    for (let i = 0; i < 4; i++) {
      const p = pts[i], q = pts[(i + 1) % 4];
      const a = new THREE.Vector3(p[0], y, p[1]);
      const b = new THREE.Vector3(q[0], y, q[1]);
      group.add(beamBetween(a, b, 0.014, metalDark, 4));
    }
  }
  // platform and head
  const platform = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.045, 0.52), metal);
  platform.position.y = H + 0.02;
  group.add(platform);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.22, 0.52), metal);
  head.position.set(0, H + 0.17, 0.05);
  head.castShadow = true;
  group.add(head);

  // tail vane
  const tail = new THREE.Group();
  tail.position.set(0, H + 0.2, -0.1);
  const tailArm = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 1.0), metal);
  tailArm.position.z = -0.5;
  tail.add(tailArm);
  const vane = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.34, 0.02), metal);
  vane.position.set(0, 0.02, -0.98);
  tail.add(vane);
  group.add(tail);

  // rotor
  const rotor = new THREE.Group();
  rotor.position.set(0, H + 0.19, 0.42);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.12, 10), metal);
  hub.rotation.x = Math.PI / 2;
  rotor.add(hub);
  const bladeGeo = new THREE.BoxGeometry(0.085, 0.62, 0.012);
  const blades = 14;
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * TAU;
    const b = new THREE.Mesh(bladeGeo, metal);
    b.position.set(Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0);
    b.rotation.z = a - Math.PI / 2;
    b.rotation.y = 0.55;
    rotor.add(b);
  }
  const hoopGeo = new THREE.TorusGeometry(0.86, 0.012, 5, 48);
  const hoop = new THREE.Mesh(hoopGeo, metalDark);
  rotor.add(hoop);
  group.add(rotor);
  group.userData.rotor = rotor;

  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return group;
}

/* ------------------------------------------------------------------ */
/*  Distant ridges                                                     */
/* ------------------------------------------------------------------ */

function createRidgeRing(radius, baseHeight, variance, color, seed) {
  const segs = 160;
  const pos = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * TAU;
    const x = Math.cos(a) * radius;
    const z = Math.sin(a) * radius;
    const n = noise3(Math.cos(a) * 3.1 + seed, Math.sin(a) * 3.1, seed * 0.7);
    const n2 = noise3(Math.cos(a) * 7.7 + seed, Math.sin(a) * 7.7, 3.3);
    const h = baseHeight + n * variance + n2 * variance * 0.35;
    pos.push(x, -1.2, z);
    pos.push(x, h, z);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2, b = a + 2;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.MeshBasicMaterial({ color, fog: true, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'ridge';
  return mesh;
}

/* ------------------------------------------------------------------ */
/*  Environment map                                                    */
/* ------------------------------------------------------------------ */

function createEnvMap(renderer, sunDir) {
  const w = 512, h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#1a2340');
  grad.addColorStop(0.32, '#4b4f72');
  grad.addColorStop(0.47, '#b07c66');
  grad.addColorStop(0.52, '#e2a878');
  grad.addColorStop(0.56, '#5b4435');
  grad.addColorStop(1, '#241a15');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const az = Math.atan2(sunDir.z, sunDir.x);
  const el = Math.asin(clamp(sunDir.y, -1, 1));
  const sx = ((az / TAU) + 0.5) * w;
  const sy = (0.5 - el / Math.PI) * h;
  const sun = ctx.createRadialGradient(sx, sy, 1, sx, sy, 90);
  sun.addColorStop(0, 'rgba(255,244,220,1)');
  sun.addColorStop(0.06, 'rgba(255,225,170,1)');
  sun.addColorStop(0.24, 'rgba(255,180,110,0.6)');
  sun.addColorStop(1, 'rgba(255,150,80,0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, w, h);
  const sun2 = ctx.createRadialGradient(sx + 140, sy - 50, 4, sx + 140, sy - 50, 160);
  sun2.addColorStop(0, 'rgba(255,236,205,0.32)');
  sun2.addColorStop(1, 'rgba(255,220,180,0)');
  ctx.fillStyle = sun2;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromEquirectangular(tex);
  tex.dispose();
  pmrem.dispose();
  return rt.texture;
}

/* ------------------------------------------------------------------ */
/*  Public builder                                                     */
/* ------------------------------------------------------------------ */

export function createEnvironment(scene, renderer, { reducedMotion = false } = {}) {
  const sunDir = new THREE.Vector3(-0.52, 0.075, -0.84).normalize();
  const quality = window.innerWidth < 760 ? 0.6 : 1;

  scene.fog = new THREE.FogExp2(0x4a4058, 0.0115);

  const sky = createSky(sunDir);
  scene.add(sky);

  // sun and its halo
  const sunPos = sunDir.clone().multiplyScalar(74);
  const glowTex = makeMoteTexture();
  const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, color: 0xffb877, transparent: true, opacity: 0.55,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  }));
  sunSprite.position.copy(sunPos);
  sunSprite.scale.setScalar(13);
  scene.add(sunSprite);
  const core = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, color: 0xffe9c4, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  }));
  core.position.copy(sunPos);
  core.scale.setScalar(4.2);
  scene.add(core);

  // stars
  {
    const N = 360;
    const positions = new Float32Array(N * 3);
    let seed = 55;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < N; i++) {
      const az = rnd() * TAU;
      const y = 0.12 + Math.pow(rnd(), 0.6) * 0.85;
      const r = Math.sqrt(1 - y * y);
      positions[i * 3] = Math.cos(az) * r * 84;
      positions[i * 3 + 1] = y * 84;
      positions[i * 3 + 2] = Math.sin(az) * r * 84;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const m = new THREE.PointsMaterial({
      color: 0xdde6ff, size: 0.17, sizeAttenuation: true, transparent: true,
      opacity: 0.7, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
    });
    const stars = new THREE.Points(g, m);
    stars.renderOrder = -9;
    scene.add(stars);
  }

  // ground
  const groundTex = createGroundTexture(22, 640);
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(22, 96),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.99, metalness: 0, color: 0xffffff })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.name = 'yard';
  scene.add(ground);

  const outer = new THREE.Mesh(
    new THREE.CircleGeometry(90, 64),
    new THREE.MeshStandardMaterial({ color: 0x4a392e, roughness: 1, metalness: 0 })
  );
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.004;
  outer.receiveShadow = true;
  scene.add(outer);

  // ridge lines
  scene.add(createRidgeRing(52, 1.5, 3.1, 0x3c3348, 2.7));
  scene.add(createRidgeRing(72, 2.1, 4.3, 0x302c40, 7.9));

  // grass
  {
    const geo = makeGrassGeometry(9);
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide,
    });
    const count = Math.round(920 * quality);
    const inst = new THREE.InstancedMesh(geo, mat, count);
    inst.name = 'grass';
    inst.frustumCulled = false;
    inst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    let seed = 2024;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < count; i++) {
      let x = 0, z = 0, dist = 0;
      for (let attempt = 0; attempt < 8; attempt++) {
        const ang = rnd() * TAU;
        dist = 1.65 + Math.pow(rnd(), 0.62) * 18.5;
        x = Math.cos(ang) * dist;
        z = Math.sin(ang) * dist;
        // keep the camera side of the yard clear so no blade blots out the dog or copy
        const foreground = x > 0.35 && z > 0.05 && Math.hypot(x - 1.3, z - 1.7) < 3.3;
        if (!foreground) break;
      }
      dummy.position.set(x, 0, z);
      dummy.rotation.set(0, rnd() * TAU, 0);
      const near = dist < 2.5 ? 0.72 : 1;
      const s = (0.44 + Math.pow(rnd(), 1.5) * 0.68) * near;
      dummy.scale.set(s * (0.8 + rnd() * 0.45), s, s * (0.8 + rnd() * 0.45));
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      color.setHSL(0.12 + rnd() * 0.055, 0.2 + rnd() * 0.18, 0.42 + rnd() * 0.18);
      inst.setColorAt(i, color);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    scene.add(inst);
  }

  scene.add(createRocks());
  scene.add(createFence());

  const windmill = createWindmill(7.6, -10.2);
  scene.add(windmill);

  scene.add(createEucalyptus(-15, -13.5, 7.4, 12));
  scene.add(createEucalyptus(13.5, -15.5, 8.0, 31));
  scene.add(createEucalyptus(-19, -5, 7.2, 77));
  scene.add(createEucalyptus(19, 4, 8.2, 104));
  scene.add(createEucalyptus(-10, 12, 6.6, 155));
  // eucalypt silhouettes framing the last light behind the yards
  scene.add(createEucalyptus(-11.6, -8.4, 6.1, 211));
  scene.add(createEucalyptus(5.4, -16.4, 6.4, 267));

  // lights — low amber key from the camera side, cool sky fill, hot sunset rim from behind
  const hemi = new THREE.HemisphereLight(0x7f93cf, 0x2c2320, 0.6);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xffd2a4, 2.2);
  key.position.set(4.6, 7.4, 5.4);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -2.6;
  key.shadow.camera.right = 2.6;
  key.shadow.camera.top = 2.6;
  key.shadow.camera.bottom = -2.6;
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 20;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.022;
  key.shadow.radius = 3.5;
  key.target.position.set(0, 0.45, 0);
  scene.add(key, key.target);

  const rim = new THREE.DirectionalLight(0xff8342, 3.6);
  rim.position.copy(sunDir).multiplyScalar(12);
  rim.position.y = 2.8;
  rim.target.position.set(0, 0.5, 0);
  scene.add(rim, rim.target);

  const fill = new THREE.DirectionalLight(0x7f9bff, 0.72);
  fill.position.set(-5.5, 3.2, 4.2);
  fill.target.position.set(0, 0.5, 0);
  scene.add(fill, fill.target);

  scene.environment = createEnvMap(renderer, sunDir);
  scene.environmentIntensity = 0.45;

  // floating dust
  const dustCount = Math.round((reducedMotion ? 90 : 240) * quality);
  const dustPos = new Float32Array(dustCount * 3);
  const dustBase = [];
  let seed = 31;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < dustCount; i++) {
    const x = (rnd() - 0.5) * 14;
    const y = 0.08 + rnd() * 3.4;
    const z = (rnd() - 0.5) * 14;
    dustPos[i * 3] = x; dustPos[i * 3 + 1] = y; dustPos[i * 3 + 2] = z;
    dustBase.push({ x, y, z, p: rnd() * TAU, s: 0.12 + rnd() * 0.3 });
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    map: glowTex, color: 0xffd9a6, size: 0.055, sizeAttenuation: true,
    transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  scene.add(dust);

  return {
    sunDir,
    key,
    update(dt, elapsed) {
      const t = elapsed;
      if (windmill.userData.rotor) windmill.userData.rotor.rotation.z += dt * 0.55;
      if (!reducedMotion) {
        const arr = dustGeo.getAttribute('position');
        for (let i = 0; i < dustCount; i++) {
          const b = dustBase[i];
          arr.setXYZ(
            i,
            b.x + Math.sin(t * b.s + b.p) * 0.55,
            b.y + Math.sin(t * b.s * 0.7 + b.p * 1.7) * 0.22,
            b.z + Math.cos(t * b.s * 0.8 + b.p) * 0.55
          );
        }
        arr.needsUpdate = true;
        dustMat.opacity = 0.42 + 0.14 * Math.sin(t * 0.3);
      }
    },
    dispose() {
      groundTex.dispose();
      glowTex.dispose();
      scene.environment?.dispose?.();
    },
  };
}

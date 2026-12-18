// Layered shell fur: a custom instanced shader that grows fluted strands along each vertex normal.
import * as THREE from 'three';
import { coatForPart, furLength, classifyKind } from './coat.js';

const shellVertex = /* glsl */ `
  attribute vec3 aRest;
  attribute float aFur;
  attribute float aKind;
  attribute float aAO;
  attribute float aLayer;

  uniform float uTime;
  uniform float uWind;

  varying vec3 vColor;
  varying vec3 vRest;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying float vT;
  varying float vKind;
  varying float vAO;

  void main() {
    float t = aLayer;
    float len = aFur;
    vT = t;
    vKind = aKind;
    vAO = aAO;
    vRest = aRest;
    vColor = color;

    // grow outward, comb downward and slightly backward, with a whisper of breeze at the tips
    vec3 disp = normal * (len * t);
    disp += vec3(0.0, -0.34, 0.04) * len * t * t;
    float sway = sin(uTime * 1.35 + aRest.x * 10.0 + aRest.z * 8.5 + aRest.y * 6.0);
    float sway2 = sin(uTime * 2.3 + aRest.z * 14.0 + aRest.x * 5.0);
    disp += vec3(0.75, 0.08, 0.6) * (sway * 0.0028 + sway2 * 0.0012) * t * t * uWind;

    vec3 pos = position + disp;
    vec4 wp = modelMatrix * vec4(pos, 1.0);
    vWorldPos = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const shellFragment = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uWind;
  uniform vec3 uKeyDir;
  uniform vec3 uKeyColor;
  uniform vec3 uRimDir;
  uniform vec3 uRimColor;
  uniform vec3 uFillDir;
  uniform vec3 uFillColor;
  uniform vec3 uSkyColor;
  uniform vec3 uGroundColor;

  varying vec3 vColor;
  varying vec3 vRest;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying float vT;
  varying float vKind;
  varying float vAO;

  float hash13(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
  }

  float vnoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash13(i);
    float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash13(i + vec3(1.0, 1.0, 1.0));
    float x00 = mix(n000, n100, f.x);
    float x10 = mix(n010, n110, f.x);
    float x01 = mix(n001, n101, f.x);
    float x11 = mix(n011, n111, f.x);
    return mix(mix(x00, x10, f.y), mix(x01, x11, f.y), f.z);
  }

  void main() {
    vec3 r = vRest;

    // Strand height field. Each cell holds a tuft; only shells up to that height render.
    float clump = vnoise(r * 46.0);
    float mid = vnoise(r * 112.0 + vec3(7.3, 1.2, -4.4));
    float fine = vnoise(r * 236.0 - vec3(3.1, 8.5, 2.0));
    float tallest = vnoise(r * 20.0 + vec3(2.0, 5.0, 9.0)) - 0.5;

    // Anisotropic noise: long in Y, tight across X/Z, so tufts read as combed hair rather than speckle.
    float streak = vnoise(vec3(r.x * 430.0, r.y * 56.0, r.z * 430.0));
    float streak2 = vnoise(vec3(r.x * 540.0 + 5.0, r.y * 46.0 + 3.0, r.z * 540.0 - 4.0));

    float h;
    if (vKind > 1.5 && vKind < 2.5) {
      h = 0.40 + clump * 0.24 + mid * 0.29 + fine * 0.24 + tallest * 0.15;
    } else if (vKind > 0.5 && vKind < 1.5) {
      h = 0.42 + clump * 0.24 + mid * 0.27 + fine * 0.22 + tallest * 0.14;
    } else if (vKind > 2.5) {
      h = 0.40 + clump * 0.25 + mid * 0.28 + fine * 0.25 + tallest * 0.15;
    } else {
      h = 0.37 + clump * 0.25 + mid * 0.29 + fine * 0.25 + tallest * 0.17;
    }
    if (vT > h) discard;

    // Per-strand colour: roan ticking, warm tips, sun-bleached ends.
    float tipT = smoothstep(0.0, 0.95, vT);
    vec3 base = vColor;
    vec3 col = mix(base * 0.72, base * 1.06 + vec3(0.024, 0.02, 0.014), tipT);

    if (vKind < 0.5) {
      // Blue roan: restrained black guard hairs and silver ticking over slate.
      float darkStrand = smoothstep(0.56, 0.72, streak);
      float silverStrand = smoothstep(0.70, 0.88, streak2);
      col = mix(col, vec3(0.012, 0.015, 0.020), darkStrand * (0.07 + 0.14 * tipT));
      col = mix(col, vec3(0.28, 0.34, 0.42), silverStrand * (0.035 + 0.075 * tipT));
    } else if (vKind > 0.5 && vKind < 1.5) {
      // Collie white: strand shadows keep bib, socks and tail tip from reading flat.
      col *= mix(0.66, 1.0, streak) * 0.92;
      col = mix(col, col * vec3(0.68, 0.72, 0.80), smoothstep(0.66, 0.94, streak2) * 0.5);
    } else if (vKind > 1.5 && vKind < 2.5) {
      col *= mix(0.82, 1.02, streak);
      col = mix(col, vec3(0.24, 0.12, 0.06), smoothstep(0.70, 0.92, streak2) * 0.14);
    } else {
      col *= mix(0.84, 1.08, streak);
    }

    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uKeyDir);
    vec3 R = normalize(uRimDir);
    vec3 F = normalize(uFillDir);

    float ao = vAO;
    float occ = mix(ao * 0.70, 1.0, vT * 0.62);

    // Wrapped key diffuse, stronger on outer shells
    float ndl = dot(N, L);
    float wrapK = clamp((ndl + 0.32) / 1.32, 0.0, 1.0);
    float diffK = mix(max(ndl, 0.0), wrapK, 0.42) * (0.42 + 0.58 * vT);
    vec3 lit = col * uKeyColor * diffK * occ;

    // Cool sky / warm ground ambient
    float hemi = N.y * 0.5 + 0.5;
    vec3 amb = mix(uGroundColor, uSkyColor, hemi) * mix(0.62, 1.0, vT);
    lit += col * amb * ao;

    // Soft opposing fill
    float ndf = max(dot(N, F), 0.0);
    float wrapF = clamp((dot(N, F) + 0.4) / 1.4, 0.0, 1.0) * 0.35 + ndf * 0.65;
    lit += col * uFillColor * wrapF * (0.45 + 0.55 * vT) * occ;

    // Rim: low amber sun catching tips, topline and silhouette edges
    float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.2);
    float back = max(dot(N, R), 0.0);
    float tipGlow = smoothstep(0.4, 1.0, vT);
    vec3 rimTint = col * 0.85 + vec3(0.075, 0.032, 0.008);
    lit += rimTint * uRimColor * fres * (0.5 + 0.7 * back + 0.5 * tipGlow) * (0.5 + 0.5 * ao);

    // Gentle top-light sheen on the crown of the coat
    float sheen = pow(max(dot(N, normalize(L + V)), 0.0), 24.0) * 0.06 * tipT;
    lit += uKeyColor * sheen * (0.4 + col.g);

    gl_FragColor = vec4(lit, 1.0);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createFurSystem() {
  const uniforms = {
    uTime: { value: 0 },
    uWind: { value: 1 },
    uKeyDir: { value: new THREE.Vector3(0.45, 0.8, 0.55).normalize() },
    uKeyColor: { value: new THREE.Color(1.0, 0.74, 0.50).multiplyScalar(2.1) },
    uRimDir: { value: new THREE.Vector3(-0.52, 0.30, -0.80).normalize() },
    uRimColor: { value: new THREE.Color(1.0, 0.34, 0.09).multiplyScalar(3.4) },
    uFillDir: { value: new THREE.Vector3(-0.7, 0.3, 0.55).normalize() },
    uFillColor: { value: new THREE.Color(0.40, 0.55, 1.0).multiplyScalar(1.0) },
    uSkyColor: { value: new THREE.Color(0.36, 0.45, 0.72).multiplyScalar(0.62) },
    uGroundColor: { value: new THREE.Color(0.30, 0.16, 0.09).multiplyScalar(0.45) },
  };

  const shellMaterial = new THREE.ShaderMaterial({
    vertexShader: shellVertex,
    fragmentShader: shellFragment,
    uniforms,
    vertexColors: true,
    toneMapped: true,
    side: THREE.FrontSide,
  });

  const baseMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0,
    color: new THREE.Color(0.82, 0.82, 0.82),
    envMapIntensity: 0.35,
  });

  const innerEarMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0,
    envMapIntensity: 0.3,
  });

  return { uniforms, shellMaterial, baseMaterial, innerEarMaterial };
}

const _identity = new THREE.Matrix4();

/**
 * Add coat attributes to a geometry whose aRest attribute holds global rest-pose coordinates.
 * Returns { geometry, layers } ready for a mesh + shell instances.
 */
export function applyCoat(geometry, part, { extraCoat = 0, furOverride = null, kindOverride = null, minFur = 0 } = {}) {
  const rest = geometry.getAttribute('aRest');
  const pos = geometry.getAttribute('position');
  const n = rest.count;
  const colors = new Float32Array(n * 3);
  const kind = new Float32Array(n);
  const fur = new Float32Array(n);
  const p = [0, 0, 0], nn = [0, 0, 0];

  for (let i = 0; i < n; i++) {
    p[0] = rest.getX(i); p[1] = rest.getY(i); p[2] = rest.getZ(i);
    nn[0] = pos.getX(i); nn[1] = pos.getY(i); nn[2] = pos.getZ(i); // local approx
    const c = coatForPart(part, p, extraCoat);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    kind[i] = kindOverride != null ? kindOverride : classifyKind(c);
    const f = furOverride != null ? furOverride : furLength(part, p, nn);
    fur[i] = Math.max(minFur, f);
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
  geometry.setAttribute('aFur', new THREE.BufferAttribute(fur, 1));
  return geometry;
}

export function buildFurryPart(geometry, furSystem, layers) {
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(geometry, furSystem.baseMaterial);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'coat-base';
  group.add(mesh);

  if (layers > 0) {
    const shellGeo = geometry.clone();
    const layerAttr = new Float32Array(layers);
    for (let i = 0; i < layers; i++) layerAttr[i] = (i + 0.65) / layers;
    shellGeo.setAttribute('aLayer', new THREE.InstancedBufferAttribute(layerAttr, 1));
    const shells = new THREE.InstancedMesh(shellGeo, furSystem.shellMaterial, layers);
    for (let i = 0; i < layers; i++) shells.setMatrixAt(i, _identity);
    shells.instanceMatrix.needsUpdate = true;
    shells.castShadow = false;
    shells.receiveShadow = false;
    shells.frustumCulled = false;
    shells.renderOrder = 2;
    shells.name = 'fur-shells';
    group.add(shells);
  }
  return group;
}

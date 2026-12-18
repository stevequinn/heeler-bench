// Small deterministic value-noise helpers used for coat patterns and surface detail.

export function hashInt(x, y, z) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

export function hash2(x, y) {
  return hashInt(x, y, 1931);
}

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;

export function noise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = fade(x - ix), fy = fade(y - iy), fz = fade(z - iz);
  const n000 = hashInt(ix, iy, iz), n100 = hashInt(ix + 1, iy, iz);
  const n010 = hashInt(ix, iy + 1, iz), n110 = hashInt(ix + 1, iy + 1, iz);
  const n001 = hashInt(ix, iy, iz + 1), n101 = hashInt(ix + 1, iy, iz + 1);
  const n011 = hashInt(ix, iy + 1, iz + 1), n111 = hashInt(ix + 1, iy + 1, iz + 1);
  const x00 = lerp(n000, n100, fx), x10 = lerp(n010, n110, fx);
  const x01 = lerp(n001, n101, fx), x11 = lerp(n011, n111, fx);
  return lerp(lerp(x00, x10, fy), lerp(x01, x11, fy), fz);
}

export function fbm3(x, y, z, octaves = 3, lacunarity = 2.03, gain = 0.5) {
  let amp = 0.5, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise3(x * freq + i * 17.31, y * freq - i * 9.17, z * freq + i * 4.71);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

// Signed-ish ridged noise in 0..1 for fur clumping.
export function ridge3(x, y, z) {
  const n = noise3(x, y, z) * 2 - 1;
  return 1 - Math.abs(n);
}

// Procedural detail textures: irises, nose leather, collar grain and the brass ID tag.
import * as THREE from 'three';
import { hashInt } from './noise.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function heightToNormalTexture(src, strength = 2.0) {
  const w = src.width, h = src.height;
  const sctx = src.getContext('2d');
  const srcData = sctx.getImageData(0, 0, w, h).data;
  const out = canvas(w, h);
  const octx = out.getContext('2d');
  const img = octx.createImageData(w, h);
  const height = (x, y) => {
    x = (x + w) % w; y = (y + h) % h;
    return srcData[(y * w + x) * 4] / 255;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = height(x - 1, y - 1), t = height(x, y - 1), tr = height(x + 1, y - 1);
      const l = height(x - 1, y), r = height(x + 1, y);
      const bl = height(x - 1, y + 1), b = height(x, y + 1), br = height(x + 1, y + 1);
      const dx = (tr + 2 * r + br - tl - 2 * l - bl) * strength;
      const dy = (bl + 2 * b + br - tl - 2 * t - tr) * strength;
      let nx = -dx, ny = -dy, nz = 1;
      const il = 1 / Math.hypot(nx, ny, nz);
      nx *= il; ny *= il; nz *= il;
      const i = (y * w + x) * 4;
      img.data[i] = (nx * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(out);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function makeNoseNormal() {
  const S = 256;
  const c = canvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#7c7c7c';
  ctx.fillRect(0, 0, S, S);
  let seed = 7;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  // cobbled leather: overlapping pebbles with shaded rims
  for (let i = 0; i < 1500; i++) {
    const x = rnd() * S, y = rnd() * S;
    const rx = 3.5 + rnd() * 5.5, ry = 3 + rnd() * 4.5;
    const rot = rnd() * Math.PI;
    contextEllipse(ctx, x, y, rx, ry, rot, rnd());
  }
  const tex = heightToNormalTexture(c, 2.6);
  tex.repeat.set(2.2, 1.3);
  return tex;
}

function contextEllipse(ctx, x, y, rx, ry, rot, v) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  const g = ctx.createRadialGradient(-rx * 0.2, -ry * 0.2, 0.5, 0, 0, Math.max(rx, ry));
  const lo = Math.round(92 + v * 30), hi = Math.round(175 + v * 55);
  g.addColorStop(0, `rgb(${hi - 8},${hi - 8},${hi - 8})`);
  g.addColorStop(0.62, `rgb(${hi - 35},${hi - 35},${hi - 35})`);
  g.addColorStop(1, `rgb(${lo - 30},${lo - 30},${lo - 30})`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function makeLeatherNormal() {
  const S = 256;
  const c = canvas(S, S);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let v = 128;
      v += (hashInt(x >> 1, y >> 1, 3) - 0.5) * 34;
      v += (hashInt(x >> 3, y >> 3, 9) - 0.5) * 46;
      v += Math.sin(x * 0.35 + Math.sin(y * 0.13) * 3) * 5;
      const i = (y * S + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.max(0, Math.min(255, v + 128 - 128));
      img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.max(0, Math.min(255, v));
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = heightToNormalTexture(c, 1.4);
  tex.repeat.set(3, 2);
  return tex;
}

/** Draw a radial iris texture. kind: 'blue' | 'amber' */
export function makeIrisTexture(kind = 'blue') {
  const S = 512;
  const c = canvas(S, S);
  const ctx = c.getContext('2d');
  const cx = S / 2, cy = S / 2;
  // sclera rim
  const scleraG = ctx.createRadialGradient(cx, cy, 200, cx, cy, 365);
  scleraG.addColorStop(0, '#100b0a');
  scleraG.addColorStop(0.75, '#1a110e');
  scleraG.addColorStop(1, '#24170f');
  ctx.fillStyle = scleraG;
  ctx.fillRect(0, 0, S, S);

  const irisR = 226;
  const pupilR = 92;
  const palettes = kind === 'blue'
    ? { inner: '#d3e3ea', midA: '#86a8bf', midB: '#507891', outer: '#29485f', limbal: '#091520', fiberA: 'rgba(226,240,246,0.5)', fiberB: 'rgba(18,44,64,0.5)', collarette: 'rgba(214,232,238,0.42)' }
    : { inner: '#e3b36d', midA: '#b57b39', midB: '#84501f', outer: '#4e2b0f', limbal: '#1a0c04', fiberA: 'rgba(250,212,148,0.48)', fiberB: 'rgba(52,26,8,0.5)', collarette: 'rgba(236,186,108,0.4)' };

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, irisR, 0, Math.PI * 2);
  ctx.clip();

  let seed = kind === 'blue' ? 1337 : 4242;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  // base radial gradient: bright around the pupil, deep at the limbus
  const g = ctx.createRadialGradient(cx, cy, pupilR * 0.8, cx, cy, irisR);
  g.addColorStop(0, palettes.inner);
  g.addColorStop(0.24, palettes.midA);
  g.addColorStop(0.58, palettes.midB);
  g.addColorStop(0.88, palettes.outer);
  g.addColorStop(1, palettes.limbal);
  ctx.fillStyle = g;
  ctx.fillRect(cx - irisR, cy - irisR, irisR * 2, irisR * 2);

  // radial fibres
  for (let i = 0; i < 360; i++) {
    const a = rnd() * Math.PI * 2;
    const r0 = pupilR * (0.92 + rnd() * 0.28);
    const r1 = irisR * (0.72 + rnd() * 0.3);
    const bend = (rnd() - 0.5) * 0.16;
    const w = 0.6 + rnd() * 2.2;
    ctx.strokeStyle = rnd() < 0.55 ? palettes.fiberA : palettes.fiberB;
    ctx.lineWidth = w;
    ctx.globalAlpha = 0.28 + rnd() * 0.45;
    ctx.beginPath();
    const x0 = cx + Math.cos(a) * r0, y0 = cy + Math.sin(a) * r0;
    const xm = cx + Math.cos(a + bend * 0.35) * (r0 + r1) * 0.5, ym = cy + Math.sin(a + bend * 0.35) * (r0 + r1) * 0.5;
    const x1 = cx + Math.cos(a + bend) * r1, y1 = cy + Math.sin(a + bend) * r1;
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(xm, ym, x1, y1);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // collarette: irregular pale ring just outside the pupil
  ctx.strokeStyle = palettes.collarette;
  ctx.lineWidth = 9;
  ctx.filter = 'blur(5px)';
  ctx.beginPath();
  for (let i = 0; i <= 80; i++) {
    const a = (i / 80) * Math.PI * 2;
    const r = pupilR * 1.24 + Math.sin(a * 7 + 1.3) * 5 + Math.sin(a * 13) * 3;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.filter = 'none';

  // dark crypts
  ctx.fillStyle = palettes.fiberB;
  for (let i = 0; i < 70; i++) {
    const a = rnd() * Math.PI * 2;
    const r = pupilR * 1.7 + rnd() * (irisR - pupilR * 1.9);
    ctx.globalAlpha = 0.18 + rnd() * 0.25;
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 2 + rnd() * 3.5, 1 + rnd() * 2, a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // limbal ring
  const ring = ctx.createRadialGradient(cx, cy, irisR * 0.78, cx, cy, irisR);
  ring.addColorStop(0, 'rgba(0,0,0,0)');
  ring.addColorStop(0.7, 'rgba(0,0,0,0.35)');
  ring.addColorStop(1, palettes.limbal);
  ctx.fillStyle = ring;
  ctx.fillRect(cx - irisR, cy - irisR, irisR * 2, irisR * 2);
  ctx.restore();

  // pupil, slightly irregular soft edge
  ctx.save();
  ctx.filter = 'blur(2px)';
  ctx.fillStyle = '#030405';
  ctx.beginPath();
  for (let i = 0; i <= 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const r = pupilR * (1 + Math.sin(a * 5 + 0.7) * 0.025 + Math.sin(a * 9) * 0.018);
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.filter = 'none';
  ctx.restore();

  // limbal soft edge to blend with the sclera
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, irisR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(6,9,12,0.9)';
  ctx.lineWidth = 11;
  ctx.filter = 'blur(3px)';
  ctx.stroke();
  ctx.restore();

  // soft cornea reflections (in addition to live environment reflections)
  const hl = ctx.createRadialGradient(cx - 74, cy - 80, 1, cx - 74, cy - 80, 27);
  hl.addColorStop(0, 'rgba(255,255,255,0.82)');
  hl.addColorStop(0.35, 'rgba(235,245,255,0.42)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hl;
  ctx.beginPath();
  ctx.ellipse(cx - 74, cy - 80, 29, 21, -0.5, 0, Math.PI * 2);
  ctx.fill();
  const h2 = ctx.createRadialGradient(cx + 64, cy + 62, 1, cx + 64, cy + 62, 14);
  h2.addColorStop(0, 'rgba(255,238,214,0.55)');
  h2.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = h2;
  ctx.beginPath();
  ctx.arc(cx + 64, cy + 62, 14, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Engraved brass tag face. */
export function makeTagTexture() {
  const S = 512;
  const c = canvas(S, S);
  const ctx = c.getContext('2d');
  const cx = S / 2, cy = S / 2;
  const bg = ctx.createRadialGradient(cx - 70, cy - 90, 30, cx, cy, 260);
  bg.addColorStop(0, '#f4d892');
  bg.addColorStop(0.35, '#cfa24e');
  bg.addColorStop(0.75, '#9a6f2c');
  bg.addColorStop(1, '#6f4c1c');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(cx, cy, 250, 0, Math.PI * 2);
  ctx.fill();

  // brushed metal streaks
  let seed = 99;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 400; i++) {
    const y = rnd() * S;
    ctx.strokeStyle = `rgba(${rnd() < 0.5 ? '255,240,200' : '70,45,15'},${0.03 + rnd() * 0.05})`;
    ctx.lineWidth = 1 + rnd() * 2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(S * 0.3, y + rnd() * 16 - 8, S * 0.7, y + rnd() * 16 - 8, S, y + rnd() * 8 - 4);
    ctx.stroke();
  }

  // raised rim
  ctx.strokeStyle = '#3f2a0f';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.arc(cx, cy, 222, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,230,170,0.55)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 232, 0, Math.PI * 2);
  ctx.stroke();

  // arc text helper
  const arcText = (text, radius, centerAngle, spread, size, color) => {
    ctx.save();
    ctx.font = `800 ${size}px Georgia, 'Times New Roman', serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    const n = text.length;
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : i / (n - 1);
      const a = centerAngle + (t - 0.5) * spread;
      ctx.save();
      ctx.translate(cx + Math.cos(a - Math.PI / 2) * radius, cy + Math.sin(a - Math.PI / 2) * radius);
      ctx.rotate(a);
      ctx.fillText(text[i], 0, 0);
      ctx.restore();
    }
    ctx.restore();
  };
  // lower arc: flip orientation so it reads left-to-right
  const lowerText = (text, radius, centerAngle, spread, size, color) => {
    ctx.save();
    ctx.font = `700 ${size}px Georgia, 'Times New Roman', serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    const n = text.length;
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : i / (n - 1);
      const a = centerAngle - (t - 0.5) * spread;
      ctx.save();
      ctx.translate(cx + Math.cos(a + Math.PI / 2) * radius, cy + Math.sin(a + Math.PI / 2) * radius);
      ctx.rotate(a + Math.PI);
      ctx.fillText(text[i], 0, 0);
      ctx.restore();
    }
    ctx.restore();
  };

  arcText('MOTTLE', 158, 0, 1.55, 72, '#3a250c');
  lowerText("HALL'S GAP", 158, 0, 1.45, 42, '#3a250c');

  // central star / compass mark
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = '#3a250c';
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 === 0 ? 62 : 20;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,235,185,0.45)';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Soft radial particle sprite. */
export function makeMoteTexture() {
  const S = 64;
  const c = canvas(S, S);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,244,214,1)');
  g.addColorStop(0.25, 'rgba(255,224,170,0.65)');
  g.addColorStop(0.6, 'rgba(255,190,120,0.16)');
  g.addColorStop(1, 'rgba(255,180,100,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return new THREE.CanvasTexture(c);
}

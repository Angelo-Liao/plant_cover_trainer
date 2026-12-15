import * as THREE from 'three';
import { SeededRNG } from './prng';

export interface ProceduralTextureBundle {
  leafVeinMap: THREE.CanvasTexture;
  grassBladeMap: THREE.CanvasTexture;
  soilAlbedoMap: THREE.CanvasTexture;
  soilRoughnessMap: THREE.CanvasTexture;
  barkAlbedoMap: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Generates high-resolution procedural botanical textures in code (zero external assets).
 * All albedo maps are tagged SRGBColorSpace and configured with anisotropy.
 */
export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureBundle {
  const leafVeinMap = createBroadleafVeinTexture(maxAnisotropy);
  const grassBladeMap = createParallelVeinTexture(maxAnisotropy);
  const { albedo: soilAlbedoMap, roughness: soilRoughnessMap } =
    createQuadratSoilTextures(maxAnisotropy);
  const barkAlbedoMap = createWoodyBarkTexture(maxAnisotropy);

  return {
    leafVeinMap,
    grassBladeMap,
    soilAlbedoMap,
    soilRoughnessMap,
    barkAlbedoMap,
    dispose: () => {
      leafVeinMap.dispose();
      grassBladeMap.dispose();
      soilAlbedoMap.dispose();
      soilRoughnessMap.dispose();
      barkAlbedoMap.dispose();
    },
  };
}

function createBroadleafVeinTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Neutral white-to-soft-warm base so material/vertex color multiplies cleanly
  const grad = ctx.createLinearGradient(0, size, 0, 0);
  grad.addColorStop(0, '#cfd8c2');
  grad.addColorStop(0.45, '#e8efe0');
  grad.addColorStop(1, '#f7faf1');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle cellular organic mottling
  const rng = new SeededRNG(4201);
  for (let i = 0; i < 600; i++) {
    const x = rng.range(0, size);
    const y = rng.range(0, size);
    const r = rng.range(4, 20);
    const alpha = rng.range(0.015, 0.045);
    ctx.fillStyle = rng.chance(0.5)
      ? `rgba(255,255,245,${alpha})`
      : `rgba(60,82,48,${alpha})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Central midrib
  ctx.strokeStyle = 'rgba(235, 245, 212, 0.85)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size);
  ctx.lineTo(size * 0.5, size * 0.04);
  ctx.stroke();

  // Midrib recessed shadow edges
  ctx.strokeStyle = 'rgba(42, 62, 34, 0.22)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(size * 0.5 - 3.5, size);
  ctx.lineTo(size * 0.5 - 1.2, size * 0.05);
  ctx.moveTo(size * 0.5 + 3.5, size);
  ctx.lineTo(size * 0.5 + 1.2, size * 0.05);
  ctx.stroke();

  // Secondary pinnate lateral veins curving toward apex
  const pairs = 9;
  for (let i = 1; i <= pairs; i++) {
    const t = i / (pairs + 1.2);
    const yStart = size * (1 - t * 0.88);
    const yEnd = Math.max(size * 0.04, yStart - size * (0.22 - t * 0.1));
    const spread = size * (0.48 - Math.abs(t - 0.42) * 0.25);

    for (const dir of [-1, 1]) {
      ctx.strokeStyle = 'rgba(232, 244, 210, 0.55)';
      ctx.lineWidth = Math.max(1.2, 3.2 * (1 - t * 0.55));
      ctx.beginPath();
      ctx.moveTo(size * 0.5, yStart);
      ctx.quadraticCurveTo(
        size * 0.5 + dir * spread * 0.58,
        yStart - (yStart - yEnd) * 0.28,
        size * 0.5 + dir * spread,
        yEnd,
      );
      ctx.stroke();

      // Fine dark crease next to vein
      ctx.strokeStyle = 'rgba(38, 56, 30, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(size * 0.5, yStart + 2);
      ctx.quadraticCurveTo(
        size * 0.5 + dir * spread * 0.58,
        yStart - (yStart - yEnd) * 0.28 + 2,
        size * 0.5 + dir * spread,
        yEnd + 2,
      );
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createParallelVeinTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, h, 0, 0);
  grad.addColorStop(0, '#c2cea9');
  grad.addColorStop(0.55, '#e6efda');
  grad.addColorStop(1, '#f4f8e8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Parallel graminoid striations
  for (let i = 0; i < 24; i++) {
    const x = (i / 23) * w;
    ctx.strokeStyle =
      i === 11 || i === 12
        ? 'rgba(244, 250, 224, 0.85)'
        : i % 2 === 0
          ? 'rgba(46, 68, 34, 0.16)'
          : 'rgba(240, 248, 224, 0.32)';
    ctx.lineWidth = i === 11 || i === 12 ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.lineTo(x, 0);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createQuadratSoilTextures(maxAnisotropy: number): {
  albedo: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
} {
  const size = 512;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const actx = albedoCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;

  // Natural warm loamy field soil base (balanced value so green foliage pops clearly)
  actx.fillStyle = '#9D8E7A';
  actx.fillRect(0, 0, size, size);

  rctx.fillStyle = '#E0E0E0';
  rctx.fillRect(0, 0, size, size);

  const rng = new SeededRNG(9107);

  // Soft moisture & humus patches
  for (let i = 0; i < 160; i++) {
    const x = rng.range(0, size);
    const y = rng.range(0, size);
    const r = rng.range(18, 70);
    const darker = rng.chance(0.55);
    const grad = actx.createRadialGradient(x, y, 2, x, y, r);
    grad.addColorStop(0, darker ? 'rgba(92, 78, 60, 0.18)' : 'rgba(186, 173, 150, 0.16)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    actx.fillStyle = grad;
    actx.beginPath();
    actx.arc(x, y, r, 0, Math.PI * 2);
    actx.fill();
  }

  // Fine mineral soil grains & tiny pebbles
  for (let i = 0; i < 4800; i++) {
    const x = rng.range(0, size);
    const y = rng.range(0, size);
    const rad = rng.range(0.7, 2.8);
    const v = rng.next();
    if (v < 0.35) {
      actx.fillStyle = 'rgba(72, 60, 46, 0.42)';
      rctx.fillStyle = 'rgba(245, 245, 245, 0.5)';
    } else if (v < 0.72) {
      actx.fillStyle = 'rgba(136, 121, 102, 0.42)';
      rctx.fillStyle = 'rgba(220, 220, 220, 0.4)';
    } else {
      actx.fillStyle = 'rgba(196, 184, 163, 0.48)';
      rctx.fillStyle = 'rgba(175, 175, 175, 0.45)';
    }
    actx.beginPath();
    actx.arc(x, y, rad, 0, Math.PI * 2);
    actx.fill();

    rctx.beginPath();
    rctx.arc(x, y, rad, 0, Math.PI * 2);
    rctx.fill();
  }

  // Sparse dried litter flecks
  for (let i = 0; i < 160; i++) {
    const x = rng.range(0, size);
    const y = rng.range(0, size);
    const len = rng.range(4, 13);
    const ang = rng.range(0, Math.PI * 2);
    actx.strokeStyle = rng.chance(0.5)
      ? 'rgba(148, 128, 92, 0.45)'
      : 'rgba(104, 86, 62, 0.4)';
    actx.lineWidth = rng.range(0.8, 1.7);
    actx.beginPath();
    actx.moveTo(x, y);
    actx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    actx.stroke();
  }

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(2, 2);
  albedo.anisotropy = Math.min(8, maxAnisotropy);
  albedo.needsUpdate = true;

  const roughness = new THREE.CanvasTexture(roughCanvas);
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  roughness.repeat.set(2, 2);
  roughness.anisotropy = Math.min(8, maxAnisotropy);
  roughness.needsUpdate = true;

  return { albedo, roughness };
}

function createWoodyBarkTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#c4bab0';
  ctx.fillRect(0, 0, w, h);

  const rng = new SeededRNG(7719);
  // Longitudinal bark fissures and pale ridges
  for (let i = 0; i < 190; i++) {
    const x = rng.range(0, w);
    const y = rng.range(0, h);
    const segH = rng.range(30, 140);
    const dark = rng.chance(0.58);
    ctx.strokeStyle = dark
      ? `rgba(42, 34, 28, ${rng.range(0.18, 0.42)})`
      : `rgba(235, 228, 218, ${rng.range(0.12, 0.28)})`;
    ctx.lineWidth = rng.range(1.2, 4.2);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(
      x + rng.range(-5, 5),
      y + segH * 0.33,
      x + rng.range(-5, 5),
      y + segH * 0.66,
      x + rng.range(-3, 3),
      y + segH,
    );
    ctx.stroke();
  }

  // Subtle lichen/bark grain flecks
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = rng.chance(0.5)
      ? 'rgba(55, 45, 36, 0.16)'
      : 'rgba(195, 204, 184, 0.14)';
    ctx.fillRect(rng.range(0, w), rng.range(0, h), rng.range(2, 6), rng.range(2, 10));
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

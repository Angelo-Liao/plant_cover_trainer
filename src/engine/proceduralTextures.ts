import * as THREE from 'three';
import { SeededRNG } from './prng';

export interface ProceduralTextureBundle {
  leafVeinMap: THREE.CanvasTexture;
  canopyLeafBacklitMap: THREE.CanvasTexture;
  grassBladeMap: THREE.CanvasTexture;
  soilAlbedoMap: THREE.CanvasTexture;
  soilRoughnessMap: THREE.CanvasTexture;
  barkAlbedoMap: THREE.CanvasTexture;
  barkBumpMap: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Generates high-resolution procedural botanical textures in code (zero external assets).
 * All albedo maps are tagged SRGBColorSpace and configured with anisotropy.
 */
export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureBundle {
  const leafVeinMap = createBroadleafVeinTexture(maxAnisotropy);
  const canopyLeafBacklitMap = createCanopyBacklitLeafTexture(maxAnisotropy);
  const grassBladeMap = createParallelVeinTexture(maxAnisotropy);
  const { albedo: soilAlbedoMap, roughness: soilRoughnessMap } =
    createQuadratSoilTextures(maxAnisotropy);
  const { albedo: barkAlbedoMap, bump: barkBumpMap } =
    createWoodyBarkTextures(maxAnisotropy);

  return {
    leafVeinMap,
    canopyLeafBacklitMap,
    grassBladeMap,
    soilAlbedoMap,
    soilRoughnessMap,
    barkAlbedoMap,
    barkBumpMap,
    dispose: () => {
      leafVeinMap.dispose();
      canopyLeafBacklitMap.dispose();
      grassBladeMap.dispose();
      soilAlbedoMap.dispose();
      soilRoughnessMap.dispose();
      barkAlbedoMap.dispose();
      barkBumpMap.dispose();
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

/**
 * Generates a stained-glass-like backlit canopy leaf underside texture:
 * Luminous sunlit mesophyll tissue with crisp, darker primary midrib, arcuate lateral veins,
 * and delicate reticulate tertiary venation visible when looking up against daylight sky.
 */
function createCanopyBacklitLeafTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Base-to-tip luminous cellular gradient (brighter & slightly warmer toward sunlit margin/tip)
  const grad = ctx.createLinearGradient(0, size, 0, 0);
  grad.addColorStop(0, '#c6d6b0');
  grad.addColorStop(0.35, '#e2eecd');
  grad.addColorStop(0.78, '#f0f8df');
  grad.addColorStop(1, '#f8fdec');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const rng = new SeededRNG(8841);

  // Fine organic mesophyll light-dapple mottling
  for (let i = 0; i < 900; i++) {
    const x = rng.range(0, size);
    const y = rng.range(0, size);
    const r = rng.range(3, 18);
    const alpha = rng.range(0.02, 0.055);
    ctx.fillStyle = rng.chance(0.55)
      ? `rgba(255, 255, 224, ${alpha})`
      : `rgba(42, 72, 30, ${alpha})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine reticulate tertiary vein web (subtle dark vascular lines)
  ctx.strokeStyle = 'rgba(46, 74, 34, 0.14)';
  ctx.lineWidth = 0.85;
  for (let i = 0; i < 140; i++) {
    const x0 = rng.range(20, size - 20);
    const y0 = rng.range(20, size - 20);
    const ang = rng.range(0, Math.PI * 2);
    const len = rng.range(16, 48);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(
      x0 + Math.cos(ang + 0.35) * len * 0.5,
      y0 + Math.sin(ang + 0.35) * len * 0.5,
      x0 + Math.cos(ang) * len,
      y0 + Math.sin(ang) * len,
    );
    ctx.stroke();
  }

  // Secondary pinnate arcuate lateral veins (thicker dark opaque vascular shadow when backlit)
  const pairs = 10;
  for (let i = 1; i <= pairs; i++) {
    const t = i / (pairs + 1.15);
    const yStart = size * (0.96 - t * 0.86);
    const yEnd = Math.max(size * 0.04, yStart - size * (0.24 - t * 0.11));
    const spread = size * (0.48 - Math.abs(t - 0.42) * 0.22);

    for (const dir of [-1, 1]) {
      // Backlit dark vascular silhouette
      ctx.strokeStyle = 'rgba(44, 68, 30, 0.42)';
      ctx.lineWidth = Math.max(1.2, 3.6 * (1 - t * 0.55));
      ctx.beginPath();
      ctx.moveTo(size * 0.5, yStart);
      ctx.bezierCurveTo(
        size * 0.5 + dir * spread * 0.38,
        yStart - (yStart - yEnd) * 0.16,
        size * 0.5 + dir * spread * 0.78,
        yStart - (yStart - yEnd) * 0.52,
        size * 0.5 + dir * spread,
        yEnd,
      );
      ctx.stroke();

      // Thin pale woody highlight ridge on underside of vein
      ctx.strokeStyle = 'rgba(232, 246, 198, 0.45)';
      ctx.lineWidth = Math.max(0.7, 1.5 * (1 - t * 0.55));
      ctx.beginPath();
      ctx.moveTo(size * 0.5, yStart - 1);
      ctx.bezierCurveTo(
        size * 0.5 + dir * spread * 0.38,
        yStart - (yStart - yEnd) * 0.16 - 1,
        size * 0.5 + dir * spread * 0.78,
        yStart - (yStart - yEnd) * 0.52 - 1,
        size * 0.5 + dir * spread,
        yEnd - 1,
      );
      ctx.stroke();

      // Tertiary forks branching off each lateral vein
      for (let b = 0; b < 2; b++) {
        const bt = 0.45 + b * 0.28;
        const bx = size * 0.5 + dir * spread * bt;
        const by = yStart - (yStart - yEnd) * (bt * 0.65);
        ctx.strokeStyle = 'rgba(48, 74, 34, 0.26)';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + dir * 24, by - 22);
        ctx.stroke();
      }
    }
  }

  // Prominent central midrib tapering smoothly from petiole base to apex
  for (let s = 0; s < 16; s++) {
    const t0 = s / 16;
    const t1 = (s + 1) / 16;
    const y0 = size * (1 - t0 * 0.95);
    const y1 = size * (1 - t1 * 0.95);
    ctx.strokeStyle = 'rgba(40, 62, 28, 0.56)';
    ctx.lineWidth = Math.max(1.4, 8.2 * (1 - t0 * 0.78));
    ctx.beginPath();
    ctx.moveTo(size * 0.5, y0);
    ctx.lineTo(size * 0.5, y1);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(222, 238, 186, 0.55)';
    ctx.lineWidth = Math.max(0.8, 3.2 * (1 - t0 * 0.78));
    ctx.beginPath();
    ctx.moveTo(size * 0.5, y0);
    ctx.lineTo(size * 0.5, y1);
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

function createWoodyBarkTextures(maxAnisotropy: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const w = 256;
  const h = 512;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const ctx = albedoCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bctx = bumpCanvas.getContext('2d')!;

  ctx.fillStyle = '#aba095';
  ctx.fillRect(0, 0, w, h);

  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, w, h);

  const rng = new SeededRNG(7719);

  // Interlacing deep bark furrows and rough weathered plates
  for (let i = 0; i < 260; i++) {
    const x = rng.range(0, w);
    const y = rng.range(0, h);
    const segH = rng.range(36, 175);
    const dark = rng.chance(0.62);
    const c1x = x + rng.range(-7, 7);
    const c2x = x + rng.range(-7, 7);
    const ex = x + rng.range(-4, 4);
    const lw = rng.range(1.4, 5.2);

    ctx.strokeStyle = dark
      ? `rgba(28, 22, 18, ${rng.range(0.28, 0.58)})`
      : `rgba(226, 218, 206, ${rng.range(0.16, 0.34)})`;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(c1x, y + segH * 0.33, c2x, y + segH * 0.66, ex, y + segH);
    ctx.stroke();

    bctx.strokeStyle = dark
      ? `rgba(18, 18, 18, ${rng.range(0.35, 0.65)})`
      : `rgba(235, 235, 235, ${rng.range(0.25, 0.5)})`;
    bctx.lineWidth = lw * 1.1;
    bctx.beginPath();
    bctx.moveTo(x, y);
    bctx.bezierCurveTo(c1x, y + segH * 0.33, c2x, y + segH * 0.66, ex, y + segH);
    bctx.stroke();
  }

  // Horizontal lenticels & bark plate cracks
  for (let i = 0; i < 140; i++) {
    const x = rng.range(0, w);
    const y = rng.range(0, h);
    const len = rng.range(6, 18);
    ctx.strokeStyle = 'rgba(34, 26, 20, 0.32)';
    ctx.lineWidth = rng.range(0.8, 1.8);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y + rng.range(-2, 2));
    ctx.stroke();
  }

  // Subtle pale crustose lichen & mossy bark grain flecks
  for (let i = 0; i < 420; i++) {
    const x = rng.range(0, w);
    const y = rng.range(0, h);
    const rw = rng.range(2, 7);
    const rh = rng.range(2, 12);
    const v = rng.next();
    ctx.fillStyle =
      v < 0.45
        ? 'rgba(42, 34, 26, 0.22)'
        : v < 0.78
          ? 'rgba(176, 188, 162, 0.16)'
          : 'rgba(128, 148, 102, 0.14)';
    ctx.fillRect(x, y, rw, rh);
  }

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.anisotropy = Math.min(8, maxAnisotropy);
  albedo.needsUpdate = true;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = Math.min(8, maxAnisotropy);
  bump.needsUpdate = true;

  return { albedo, bump };
}


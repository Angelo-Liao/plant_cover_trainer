import * as THREE from 'three';
import { SeededRNG } from './prng';

export interface ProceduralTextureBundle {
  leafVeinMap: THREE.CanvasTexture;
  canopyLeafBacklitMap: THREE.CanvasTexture;
  canopyOakLeafMap: THREE.CanvasTexture;
  canopyConiferNeedleMap: THREE.CanvasTexture;
  grassBladeMap: THREE.CanvasTexture;
  soilAlbedoMap: THREE.CanvasTexture;
  soilRoughnessMap: THREE.CanvasTexture;
  barkAlbedoMap: THREE.CanvasTexture;
  barkBumpMap: THREE.CanvasTexture;
  oakBarkAlbedoMap: THREE.CanvasTexture;
  oakBarkBumpMap: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Generates high-resolution procedural botanical textures in code (zero external assets).
 * All albedo maps are tagged SRGBColorSpace and configured with anisotropy.
 */
export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureBundle {
  const leafVeinMap = createBroadleafVeinTexture(maxAnisotropy);
  const canopyLeafBacklitMap = createCanopyBacklitLeafTexture(maxAnisotropy);
  const canopyOakLeafMap = createCanopyOakLeafTexture(maxAnisotropy);
  const canopyConiferNeedleMap = createCanopyConiferNeedleTexture(maxAnisotropy);
  const grassBladeMap = createParallelVeinTexture(maxAnisotropy);
  const { albedo: soilAlbedoMap, roughness: soilRoughnessMap } =
    createQuadratSoilTextures(maxAnisotropy);
  const { albedo: barkAlbedoMap, bump: barkBumpMap } =
    createWoodyBarkTextures(maxAnisotropy);
  const { albedo: oakBarkAlbedoMap, bump: oakBarkBumpMap } =
    createOakBarkTextures(maxAnisotropy);

  return {
    leafVeinMap,
    canopyLeafBacklitMap,
    canopyOakLeafMap,
    canopyConiferNeedleMap,
    grassBladeMap,
    soilAlbedoMap,
    soilRoughnessMap,
    barkAlbedoMap,
    barkBumpMap,
    oakBarkAlbedoMap,
    oakBarkBumpMap,
    dispose: () => {
      leafVeinMap.dispose();
      canopyLeafBacklitMap.dispose();
      canopyOakLeafMap.dispose();
      canopyConiferNeedleMap.dispose();
      grassBladeMap.dispose();
      soilAlbedoMap.dispose();
      soilRoughnessMap.dispose();
      barkAlbedoMap.dispose();
      barkBumpMap.dispose();
      oakBarkAlbedoMap.dispose();
      oakBarkBumpMap.dispose();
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
  ctx.strokeStyle = 'rgba(242, 250, 222, 0.92)';
  ctx.lineWidth = 6.5;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size);
  ctx.lineTo(size * 0.5, size * 0.04);
  ctx.stroke();

  // Midrib recessed shadow edges
  ctx.strokeStyle = 'rgba(32, 52, 24, 0.34)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(size * 0.5 - 3.6, size);
  ctx.lineTo(size * 0.5 - 1.2, size * 0.05);
  ctx.moveTo(size * 0.5 + 3.6, size);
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
      ctx.strokeStyle = 'rgba(238, 248, 218, 0.68)';
      ctx.lineWidth = Math.max(1.3, 3.4 * (1 - t * 0.55));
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
      ctx.strokeStyle = 'rgba(30, 48, 24, 0.24)';
      ctx.lineWidth = 1.15;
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

  // Subtle botanical margin darkening along outer UV edges to sharpen leaf silhouettes
  const leftEdge = ctx.createLinearGradient(0, 0, 18, 0);
  leftEdge.addColorStop(0, 'rgba(24, 42, 20, 0.34)');
  leftEdge.addColorStop(1, 'rgba(24, 42, 20, 0)');
  ctx.fillStyle = leftEdge;
  ctx.fillRect(0, 0, 18, size);

  const rightEdge = ctx.createLinearGradient(size, 0, size - 18, 0);
  rightEdge.addColorStop(0, 'rgba(24, 42, 20, 0.34)');
  rightEdge.addColorStop(1, 'rgba(24, 42, 20, 0)');
  ctx.fillStyle = rightEdge;
  ctx.fillRect(size - 18, 0, 18, size);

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

  // Parallel graminoid striations with crisp blade-edge margins
  for (let i = 0; i < 24; i++) {
    const x = (i / 23) * w;
    ctx.strokeStyle =
      i === 11 || i === 12
        ? 'rgba(248, 252, 228, 0.92)'
        : i === 0 || i === 23
          ? 'rgba(32, 48, 18, 0.45)'
          : i % 2 === 0
            ? 'rgba(40, 62, 28, 0.24)'
            : 'rgba(242, 250, 226, 0.42)';
    ctx.lineWidth = i === 11 || i === 12 ? 3.5 : i === 0 || i === 23 ? 5 : 1.6;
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

/**
 * Generates an authentic backlit Abies (Fir / 冷杉) flat linear needle underside texture:
 * Deep pine-emerald revolute margins, prominent dark central midrib keel, and two luminous
 * silvery-glaucous greenish-white stomatal bands (粉白氣孔帶) lined with fine stomatal pore rows.
 */
function createCanopyConiferNeedleTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 128;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Longitudinal waxy needle-body gradient (slightly darker near basal petiole, brighter toward tip)
  const baseGrad = ctx.createLinearGradient(0, h, 0, 0);
  baseGrad.addColorStop(0.0, '#728d76');
  baseGrad.addColorStop(0.14, '#8fab93');
  baseGrad.addColorStop(0.65, '#a8c4ab');
  baseGrad.addColorStop(1.0, '#bdd8be');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Two signature Abies silvery-white stomatal bands flanking the central midrib (u: 0.17..0.44 & 0.56..0.83)
  const drawStomatalBand = (xStart: number, bandW: number) => {
    const bandGrad = ctx.createLinearGradient(xStart, 0, xStart + bandW, 0);
    bandGrad.addColorStop(0.0, 'rgba(220, 240, 226, 0.15)');
    bandGrad.addColorStop(0.22, 'rgba(238, 250, 242, 0.88)');
    bandGrad.addColorStop(0.5, 'rgba(248, 255, 250, 0.96)');
    bandGrad.addColorStop(0.78, 'rgba(238, 250, 242, 0.88)');
    bandGrad.addColorStop(1.0, 'rgba(220, 240, 226, 0.15)');
    ctx.fillStyle = bandGrad;
    ctx.fillRect(xStart, h * 0.05, bandW, h * 0.89);

    // Fine longitudinal stomatal lines (6–8 white waxy rows characteristic of Abies kawakamii)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1.1;
    const rows = 5;
    for (let r = 0; r < rows; r++) {
      const rx = xStart + ((r + 0.5) / rows) * bandW;
      ctx.beginPath();
      ctx.moveTo(rx, h * 0.07);
      ctx.lineTo(rx, h * 0.92);
      ctx.stroke();
    }
  };

  drawStomatalBand(w * 0.17, w * 0.27);
  drawStomatalBand(w * 0.56, w * 0.27);

  // Fine waxy stomatal pore speckles along the two bands
  const rng = new SeededRNG(5521);
  for (let i = 0; i < 420; i++) {
    const inLeft = rng.chance(0.5);
    const x = inLeft ? rng.range(w * 0.19, w * 0.42) : rng.range(w * 0.58, w * 0.81);
    const y = rng.range(h * 0.07, h * 0.91);
    ctx.fillStyle = rng.chance(0.65)
      ? 'rgba(255, 255, 255, 0.36)'
      : 'rgba(130, 162, 142, 0.24)';
    ctx.fillRect(x, y, 1.5, rng.range(2, 5));
  }

  // Thick deep-green revolute lateral margins (sharp silhouette contrast against daylight sky)
  const leftMargin = ctx.createLinearGradient(0, 0, w * 0.2, 0);
  leftMargin.addColorStop(0.0, 'rgba(34, 62, 42, 0.82)');
  leftMargin.addColorStop(0.65, 'rgba(54, 88, 62, 0.52)');
  leftMargin.addColorStop(1.0, 'rgba(54, 88, 62, 0.0)');
  ctx.fillStyle = leftMargin;
  ctx.fillRect(0, 0, w * 0.2, h);

  const rightMargin = ctx.createLinearGradient(w, 0, w * 0.8, 0);
  rightMargin.addColorStop(0.0, 'rgba(34, 62, 42, 0.82)');
  rightMargin.addColorStop(0.65, 'rgba(54, 88, 62, 0.52)');
  rightMargin.addColorStop(1.0, 'rgba(54, 88, 62, 0.0)');
  ctx.fillStyle = rightMargin;
  ctx.fillRect(w * 0.8, 0, w * 0.2, h);

  // Prominent central midrib keel (raised dark green vascular ridge on fir underside)
  const midribGrad = ctx.createLinearGradient(w * 0.43, 0, w * 0.57, 0);
  midribGrad.addColorStop(0.0, 'rgba(42, 74, 48, 0.0)');
  midribGrad.addColorStop(0.32, 'rgba(36, 68, 44, 0.72)');
  midribGrad.addColorStop(0.5, 'rgba(28, 56, 36, 0.86)');
  midribGrad.addColorStop(0.68, 'rgba(36, 68, 44, 0.72)');
  midribGrad.addColorStop(1.0, 'rgba(42, 74, 48, 0.0)');
  ctx.fillStyle = midribGrad;
  ctx.fillRect(w * 0.43, h * 0.03, w * 0.14, h * 0.97);

  // Subtle darker basal pulvinus / suction-cup attachment cushion (v near 0 -> bottom of canvas)
  const basalPad = ctx.createLinearGradient(0, h, 0, h * 0.88);
  basalPad.addColorStop(0.0, 'rgba(54, 48, 34, 0.72)');
  basalPad.addColorStop(1.0, 'rgba(54, 48, 34, 0.0)');
  ctx.fillStyle = basalPad;
  ctx.fillRect(0, h * 0.88, w, h * 0.12);

  // Subtle notched/emarginate apex highlight at top of needle (v near 1 -> top of canvas)
  const tipGlow = ctx.createLinearGradient(0, 0, 0, h * 0.08);
  tipGlow.addColorStop(0.0, 'rgba(196, 224, 186, 0.45)');
  tipGlow.addColorStop(1.0, 'rgba(196, 224, 186, 0.0)');
  ctx.fillStyle = tipGlow;
  ctx.fillRect(0, 0, w, h * 0.08);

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

/**
 * Generates an authentic Quercus (Oak) leaf texture matching botanical reference:
 * Rich leathery bullate/reticulate mesophyll, prominent luminous pale yellow-green central midrib,
 * bold craspedodromous lateral veins running directly into each rounded lobe, and subtle bright
 * backlit lobe margins.
 */
function createCanopyOakLeafTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Rich glossy oak lamina base warming toward sunlit outer lobe rims
  const baseGrad = ctx.createLinearGradient(0, size, 0, 0);
  baseGrad.addColorStop(0.0, '#b8ca9c');
  baseGrad.addColorStop(0.32, '#d3e3b4');
  baseGrad.addColorStop(0.75, '#e7f2ca');
  baseGrad.addColorStop(1.0, '#f3fae0');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  const rng = new SeededRNG(6143);

  // Subtle leathery bullate/puckered cellular surface patches
  for (let i = 0; i < 850; i++) {
    const x = rng.range(0, size);
    const y = rng.range(0, size);
    const r = rng.range(3, 15);
    const alpha = rng.range(0.02, 0.06);
    ctx.fillStyle = rng.chance(0.54)
      ? `rgba(255, 255, 215, ${alpha})`
      : `rgba(38, 66, 24, ${alpha})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine crisp reticulate tertiary vein network across the oak blade
  ctx.strokeStyle = 'rgba(218, 236, 168, 0.34)';
  ctx.lineWidth = 0.9;
  for (let i = 0; i < 240; i++) {
    const x0 = rng.range(12, size - 12);
    const y0 = rng.range(12, size - 12);
    const ang = rng.range(0, Math.PI * 2);
    const len = rng.range(12, 34);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
    ctx.stroke();
  }

  // Prominent craspedodromous lateral lobe veins (matching the 4–5 pairs of rounded oak lobes)
  const lobeVeins = [
    { tStart: 0.14, tEnd: 0.25, spread: 0.44, width: 3.4 },
    { tStart: 0.31, tEnd: 0.45, spread: 0.48, width: 4.2 },
    { tStart: 0.50, tEnd: 0.66, spread: 0.49, width: 4.4 },
    { tStart: 0.68, tEnd: 0.83, spread: 0.46, width: 3.6 },
    { tStart: 0.82, tEnd: 0.94, spread: 0.32, width: 2.6 },
  ];

  for (const v of lobeVeins) {
    const y0 = size * (1 - v.tStart);
    const y1 = size * (1 - v.tEnd);
    const dx = size * v.spread;

    for (const dir of [-1, 1]) {
      // Soft dark recessed crease flanking the pale vein
      ctx.strokeStyle = 'rgba(34, 58, 22, 0.34)';
      ctx.lineWidth = v.width + 2.4;
      ctx.beginPath();
      ctx.moveTo(size * 0.5, y0);
      ctx.quadraticCurveTo(
        size * 0.5 + dir * dx * 0.52,
        y0 - (y0 - y1) * 0.36,
        size * 0.5 + dir * dx,
        y1,
      );
      ctx.stroke();

      // Luminous bright yellow-green oak lobe vein (signature feature of Quercus)
      ctx.strokeStyle = 'rgba(244, 252, 198, 0.94)';
      ctx.lineWidth = v.width;
      ctx.beginPath();
      ctx.moveTo(size * 0.5, y0);
      ctx.quadraticCurveTo(
        size * 0.5 + dir * dx * 0.52,
        y0 - (y0 - y1) * 0.36,
        size * 0.5 + dir * dx,
        y1,
      );
      ctx.stroke();

      // Secondary sub-lobe vein branches forking off each main lobe vein
      for (const bf of [0.42, 0.68]) {
        const bx = size * 0.5 + dir * dx * bf;
        const by = y0 - (y0 - y1) * (bf * 0.72);
        ctx.strokeStyle = 'rgba(235, 248, 186, 0.62)';
        ctx.lineWidth = Math.max(1.1, v.width * 0.42);
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + dir * 32, by - 26);
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + dir * 24, by + 16);
        ctx.stroke();
      }
    }
  }

  // Bold tapered yellow-green central midrib from basal petiole to rounded apex
  for (let s = 0; s < 18; s++) {
    const t0 = s / 18;
    const t1 = (s + 1) / 18;
    const y0 = size * (1 - t0 * 0.96);
    const y1 = size * (1 - t1 * 0.96);

    ctx.strokeStyle = 'rgba(30, 52, 20, 0.42)';
    ctx.lineWidth = Math.max(2.2, 11.2 * (1 - t0 * 0.76));
    ctx.beginPath();
    ctx.moveTo(size * 0.5, y0);
    ctx.lineTo(size * 0.5, y1);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(246, 254, 202, 0.96)';
    ctx.lineWidth = Math.max(1.3, 6.8 * (1 - t0 * 0.78));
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

/**
 * Generates deeply furrowed, craggy, blocky-ridged ancient Oak (Quercus) bark albedo & bump maps:
 * High-contrast dark charcoal-umber vertical interlacing fissures, rugged gray-brown/taupe
 * raised bark plates with horizontal fractures, and soft olive-moss tinting along shaded ridges.
 */
function createOakBarkTextures(maxAnisotropy: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 512;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const ctx = albedoCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bctx = bumpCanvas.getContext('2d')!;

  // Deep recessed shadow base inside bark crevices
  ctx.fillStyle = '#2A231D';
  ctx.fillRect(0, 0, w, h);

  bctx.fillStyle = '#181818';
  bctx.fillRect(0, 0, w, h);

  const rng = new SeededRNG(9427);

  // 1. Thick interlacing vertical-diamond raised oak bark ridges (tileable horizontally)
  const ridgeCols = 14;
  for (let col = 0; col < ridgeCols; col++) {
    const baseX = ((col + 0.5) / ridgeCols) * w + rng.range(-8, 8);
    const ridgeW = rng.range(16, 28);
    const phase = rng.range(0, Math.PI * 2);
    const amp = rng.range(8, 17);
    const steps = 28;

    // Draw wrapped across x = -w, 0, +w for clean seamless trunk wrapping
    for (const xWrap of [-w, 0, w]) {
      // Wide raised gray-taupe ridge crown
      ctx.strokeStyle = rng.chance(0.55) ? '#8E8273' : '#7D7264';
      ctx.lineWidth = ridgeW;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let s = 0; s <= steps; s++) {
        const y = (s / steps) * h;
        const x =
          baseX +
          xWrap +
          Math.sin((s / steps) * Math.PI * 2 + phase) * amp +
          Math.sin((s / steps) * Math.PI * 4 + phase * 1.7) * (amp * 0.35);
        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Matching bright raised height in bump map
      bctx.strokeStyle = '#C8C8C8';
      bctx.lineWidth = ridgeW * 0.94;
      bctx.lineCap = 'round';
      bctx.beginPath();
      for (let s = 0; s <= steps; s++) {
        const y = (s / steps) * h;
        const x =
          baseX +
          xWrap +
          Math.sin((s / steps) * Math.PI * 2 + phase) * amp +
          Math.sin((s / steps) * Math.PI * 4 + phase * 1.7) * (amp * 0.35);
        if (s === 0) bctx.moveTo(x, y);
        else bctx.lineTo(x, y);
      }
      bctx.stroke();

      // Bright weathered crest highlight along center of each bark ridge
      ctx.strokeStyle = 'rgba(182, 170, 154, 0.55)';
      ctx.lineWidth = ridgeW * 0.42;
      ctx.stroke();

      bctx.strokeStyle = '#F0F0F0';
      bctx.lineWidth = ridgeW * 0.45;
      bctx.stroke();
    }
  }

  // 2. Deep, craggy dark vertical-diagonal fissures carving between the bark plates
  for (let i = 0; i < 110; i++) {
    const x = rng.range(0, w);
    const y = rng.range(-40, h);
    const segH = rng.range(60, 210);
    const lw = rng.range(3.2, 9.5);
    const c1x = x + rng.range(-16, 16);
    const c2x = x + rng.range(-16, 16);
    const ex = x + rng.range(-12, 12);

    ctx.strokeStyle = `rgba(18, 14, 11, ${rng.range(0.62, 0.92)})`;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(c1x, y + segH * 0.33, c2x, y + segH * 0.66, ex, y + segH);
    ctx.stroke();

    bctx.strokeStyle = `rgba(6, 6, 6, ${rng.range(0.75, 0.98)})`;
    bctx.lineWidth = lw * 1.15;
    bctx.beginPath();
    bctx.moveTo(x, y);
    bctx.bezierCurveTo(c1x, y + segH * 0.33, c2x, y + segH * 0.66, ex, y + segH);
    bctx.stroke();
  }

  // 3. Horizontal/oblique blocky plate cracks characteristic of mature Quercus bark
  for (let i = 0; i < 320; i++) {
    const x = rng.range(0, w);
    const y = rng.range(0, h);
    const len = rng.range(10, 32);
    const dy = rng.range(-5, 5);
    const lw = rng.range(1.4, 3.6);

    ctx.strokeStyle = `rgba(22, 18, 14, ${rng.range(0.45, 0.78)})`;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y + dy);
    ctx.stroke();

    bctx.strokeStyle = `rgba(14, 14, 14, ${rng.range(0.55, 0.85)})`;
    bctx.lineWidth = lw;
    bctx.beginPath();
    bctx.moveTo(x, y);
    bctx.lineTo(x + len, y + dy);
    bctx.stroke();
  }

  // 4. Subtle olive-moss & pale lichen mottling clinging to weathered oak ridges (matching Photo 2)
  for (let i = 0; i < 240; i++) {
    const x = rng.range(0, w);
    const y = rng.range(0, h);
    const rx = rng.range(4, 14);
    const ry = rng.range(8, 28);
    const v = rng.next();
    ctx.fillStyle =
      v < 0.42
        ? `rgba(88, 118, 56, ${rng.range(0.14, 0.34)})` // mossy green ridge patina
        : v < 0.72
          ? `rgba(196, 188, 174, ${rng.range(0.12, 0.28)})` // weathered pale ash-gray plate highlight
          : `rgba(54, 44, 34, ${rng.range(0.18, 0.35)})`; // rough dark bark grain
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rng.range(-0.2, 0.2), 0, Math.PI * 2);
    ctx.fill();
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


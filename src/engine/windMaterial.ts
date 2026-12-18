import * as THREE from 'three';

export interface WindUniforms {
  uTime: { value: number };
  uWindStrength: { value: number };
}

/**
 * Injects organic, asynchronous GPU breeze sway into any built-in Three.js material
 * via onBeforeCompile. Uses vertex attribute `aWindParam` (x = flexibility * tipWeight, y = phase).
 * When uWindStrength == 0.0, vertices remain strictly at their exact rest-pose positions.
 */
function attachWindShader(
  material: THREE.Material,
  uniforms: WindUniforms,
  cacheKeySuffix: string,
  leafEdgeDarken = 0.0,
): void {
  const hasLeafEdge = leafEdgeDarken > 0.001;
  material.customProgramCacheKey = () =>
    `pct-wind-${cacheKeySuffix}-${hasLeafEdge ? Math.round(leafEdgeDarken * 100) : '0'}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWindStrength = uniforms.uWindStrength;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      attribute vec2 aWindParam;
      uniform float uTime;
      uniform float uWindStrength;
      ${hasLeafEdge ? 'attribute float aLeafEdge; varying float vLeafEdge;' : ''}`,
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      ${hasLeafEdge ? 'vLeafEdge = aLeafEdge;' : ''}
      if (uWindStrength > 0.0001) {
        float flex = aWindParam.x;
        float phase = aWindParam.y;
        // Layered non-periodic gust harmonics so plants sway naturally out of sync
        float primary = sin(uTime * 1.65 + phase + position.x * 3.8 + position.z * 2.1);
        float gust = sin(uTime * 2.85 + phase * 1.7 + position.z * 5.2) * 0.42;
        float flutter = cos(uTime * 4.6 + phase * 2.3 + position.x * 7.5) * 0.16;
        float sway = (primary + gust + flutter) * flex * uWindStrength;
        transformed.x += sway * 0.015;
        transformed.z += (gust * 0.7 - primary * 0.35) * flex * uWindStrength * 0.011;
        transformed.y -= abs(sway) * 0.0045;
      }`,
    );

    if (hasLeafEdge) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>
        varying float vLeafEdge;`,
      );

      // Natural crisp leaf-margin bevel: subtle inner highlight ridge + sharp darker perimeter cuticle
      // separates overlapping leaves clearly in dense multi-species stands without cartoony outlines
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float edgeBand = smoothstep(0.68, 0.99, vLeafEdge);
        float innerHighlight = smoothstep(0.42, 0.70, vLeafEdge) * (1.0 - edgeBand);
        diffuseColor.rgb *= mix(1.0, ${(1.0 - leafEdgeDarken).toFixed(3)}, edgeBand);
        diffuseColor.rgb *= (1.0 + innerHighlight * 0.09);`,
      );
    }
  };
}

export interface SpeciesMaterialSet {
  naturalLeaf: THREE.MeshStandardMaterial;
  naturalStem: THREE.MeshStandardMaterial;
  silhouette: THREE.MeshBasicMaterial;
  speciesColor: THREE.MeshStandardMaterial;
  speciesColorStem: THREE.MeshStandardMaterial;
  dispose: () => void;
}

/**
 * Creates all three display-mode materials sharing the exact same wind uniforms,
 * allowing instantaneous zero-rebuild switching between Natural, Silhouette, and Species Color modes.
 */
export function createSpeciesMaterialSet(
  leafMap: THREE.Texture,
  roughness: number,
  speciesColorHex: string,
  windUniforms: WindUniforms,
): SpeciesMaterialSet {
  const naturalLeaf = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: leafMap,
    vertexColors: true,
    roughness,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  attachWindShader(naturalLeaf, windUniforms, 'std-leaf', 0.42);

  const naturalStem = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: Math.min(0.92, roughness + 0.18),
    metalness: 0.0,
    side: THREE.FrontSide,
  });
  attachWindShader(naturalStem, windUniforms, 'std-stem', 0.0);

  // High-contrast dark ink silhouette preserving every fine tooth & blade contour
  const silhouette = new THREE.MeshBasicMaterial({
    color: 0x151a17,
    side: THREE.DoubleSide,
  });
  attachWindShader(silhouette, windUniforms, 'basic-sil', 0.0);

  // Distinct species color with crisp leaf-margin bevel so overlapping leaves stay clearly readable
  const speciesColor = new THREE.MeshStandardMaterial({
    color: new THREE.Color(speciesColorHex),
    roughness: 0.72,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  attachWindShader(speciesColor, windUniforms, 'std-species-leaf', 0.28);

  const speciesColorStem = new THREE.MeshStandardMaterial({
    color: new THREE.Color(speciesColorHex).multiplyScalar(0.82),
    roughness: 0.82,
    metalness: 0.0,
    side: THREE.FrontSide,
  });
  attachWindShader(speciesColorStem, windUniforms, 'std-species-stem', 0.0);

  return {
    naturalLeaf,
    naturalStem,
    silhouette,
    speciesColor,
    speciesColorStem,
    dispose: () => {
      naturalLeaf.dispose();
      naturalStem.dispose();
      silhouette.dispose();
      speciesColor.dispose();
      speciesColorStem.dispose();
    },
  };
}

/**
 * Attaches the same crisp leaf-margin bevel shader (without wind displacement)
 * to offscreen static materials used for 2D orthographic snapshots and specimen portraits.
 */
export function attachStaticLeafEdgeShader(
  material: THREE.Material,
  leafEdgeDarken = 0.42,
): void {
  const zeroWind: WindUniforms = {
    uTime: { value: 0 },
    uWindStrength: { value: 0 },
  };
  attachWindShader(material, zeroWind, 'static-leaf', leafEdgeDarken);
}

export interface CanopyMaterialSet {
  naturalLeaf: THREE.MeshStandardMaterial;
  naturalWood: THREE.MeshStandardMaterial;
  silhouette: THREE.MeshBasicMaterial;
  layerLeaf: THREE.MeshStandardMaterial;
  layerWood: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export interface CanopyOrthoMaskUniforms {
  /** 0.0 = off (all color), 1.0 = on (exterior beyond ±uOrthoHalfSize turns B&W) */
  uOrthoMaskStrength: { value: number };
  /** Half-width of the vertical orthographic square in meters (5.0 for 10x10 m plot) */
  uOrthoHalfSize: { value: number };
}

function attachCanopyWindShader(
  material: THREE.Material,
  uniforms: WindUniforms,
  cacheKeySuffix: string,
  enableBacklitTranslucency = false,
  orthoMaskUniforms?: CanopyOrthoMaskUniforms,
  isSilhouette = false,
): void {
  const hasOrthoMask = Boolean(orthoMaskUniforms);
  const needWorldPos = enableBacklitTranslucency || hasOrthoMask;
  material.customProgramCacheKey = () =>
    `pct-canopy-wind-${cacheKeySuffix}-${enableBacklitTranslucency ? 'sss' : 'std'}${
      hasOrthoMask ? (isSilhouette ? '-silmask' : '-omask') : ''
    }`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWindStrength = uniforms.uWindStrength;
    if (orthoMaskUniforms) {
      shader.uniforms.uOrthoMaskStrength = orthoMaskUniforms.uOrthoMaskStrength;
      shader.uniforms.uOrthoHalfSize = orthoMaskUniforms.uOrthoHalfSize;
    }

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      attribute vec3 aWindParam;
      uniform float uTime;
      uniform float uWindStrength;
      ${needWorldPos ? 'varying vec3 vCanopyWorldPos;' : ''}`,
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      if (uWindStrength > 0.0001) {
        float macroFlex = aWindParam.x;
        float treePhase = aWindParam.y;
        float tipFlutter = aWindParam.z;

        // 1. Spatially continuous canopy macro sway: identical on both sides of every joint
        float boughSway = sin(uTime * 0.92 + treePhase + position.x * 0.34 + position.z * 0.28);
        float gust = sin(uTime * 1.72 + treePhase * 1.35 + position.z * 0.62 - position.x * 0.24) * 0.42;
        float sway = (boughSway + gust) * macroFlex * uWindStrength;
        transformed.x += sway * 0.082;
        transformed.z += (gust * 0.72 - boughSway * 0.38) * macroFlex * uWindStrength * 0.064;
        transformed.y += sin(uTime * 1.65 + treePhase + position.x * 0.25) * macroFlex * uWindStrength * 0.018;

        // 2. Base-anchored local leaf/needle tip flutter (strictly 0 at wood, petioles & blade bases)
        if (tipFlutter > 0.0001) {
          float flX = sin(uTime * 3.8 + position.x * 5.2 + position.z * 4.1 + treePhase * 2.1);
          float flY = cos(uTime * 4.5 + position.z * 5.8 - position.x * 3.7 + treePhase * 1.7);
          float flAmp = tipFlutter * uWindStrength;
          transformed.x += flX * flAmp * 0.018;
          transformed.z += flY * flAmp * 0.015;
          transformed.y += (flX * 0.6 + flY * 0.4) * flAmp * 0.014;
        }
      }`,
    );

    if (needWorldPos) {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vCanopyWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>
        varying vec3 vCanopyWorldPos;
        ${
          hasOrthoMask
            ? 'uniform float uOrthoMaskStrength;\nuniform float uOrthoHalfSize;'
            : ''
        }`,
      );
    }

    if (enableBacklitTranslucency) {
      // Authentic backlit sunlit canopy translucency: thin mesophyll glows warm chartreuse-emerald
      // while darker vascular veins & deeper lower-crown leaves retain rich botanical contrast
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        vec3 canopyViewDir = normalize(vCanopyWorldPos - cameraPosition);
        vec3 canopySunDir = normalize(vec3(0.32, 0.91, 0.26));
        float sunForward = pow(clamp(dot(canopyViewDir, canopySunDir), 0.0, 1.0), 2.2);
        float skyGlow = clamp(canopyViewDir.y * 0.7 + 0.3, 0.0, 1.0);
        // Modulate translucency by diffuseColor luminance so dark veins stay crisp like stained glass
        float tissueTrans = smoothstep(0.08, 0.55, dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)));
        vec3 backlitTint = diffuseColor.rgb * vec3(1.18, 1.38, 0.58);
        totalEmissiveRadiance += backlitTint * (0.28 * skyGlow + 0.55 * sunForward) * (0.45 + 0.55 * tissueTrans);`,
      );
    }

    if (hasOrthoMask) {
      // Desaturate everything outside the vertical orthographic 10 x 10 m square column (|x| <= half && |z| <= half)
      // Applied post-lighting in linear space so colored sun/hemisphere/backlit light never tints exterior B&W foliage.
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
        if (uOrthoMaskStrength > 0.001) {
          float orthoDist = max(abs(vCanopyWorldPos.x), abs(vCanopyWorldPos.z)) - uOrthoHalfSize;
          float orthoOutside = smoothstep(-0.04, 0.04, orthoDist) * uOrthoMaskStrength;
          if (orthoOutside > 0.001) {
            ${
              isSilhouette
                ? 'gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.56, 0.58, 0.57), orthoOutside);'
                : 'float luma = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));\nvec3 bwColor = vec3(luma * 0.95 + 0.012);\ngl_FragColor.rgb = mix(gl_FragColor.rgb, bwColor, orthoOutside);'
            }
          }
        }`,
      );
    }
  };
}

/**
 * Creates a static (rest-pose) backlit leaf material for offscreen 2D canopy snapshot parity.
 */
export function createStaticCanopyBacklitLeafMaterial(
  leafMap: THREE.Texture,
): THREE.MeshStandardMaterial {
  const zeroWind: WindUniforms = {
    uTime: { value: 0 },
    uWindStrength: { value: 0 },
  };
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: leafMap,
    vertexColors: true,
    roughness: 0.58,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  attachCanopyWindShader(mat, zeroWind, 'static-leaf', true);
  return mat;
}

/**
 * Creates zero-rebuild Natural, Silhouette, and Canopy-Stratum Color materials for woody trees.
 */
export function createCanopyTreeMaterialSet(
  leafMap: THREE.Texture,
  barkMap: THREE.Texture,
  barkBumpMap: THREE.Texture | undefined,
  treeColorHex: string,
  windUniforms: WindUniforms,
  bumpScale = 0.032,
  orthoMaskUniforms?: CanopyOrthoMaskUniforms,
): CanopyMaterialSet {
  const naturalLeaf = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: leafMap,
    vertexColors: true,
    roughness: 0.58,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  attachCanopyWindShader(naturalLeaf, windUniforms, 'std-leaf', true, orthoMaskUniforms, false);

  const naturalWood = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: barkMap,
    bumpMap: barkBumpMap ?? null,
    bumpScale,
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.0,
  });
  attachCanopyWindShader(naturalWood, windUniforms, 'std-wood', false, orthoMaskUniforms, false);

  const silhouette = new THREE.MeshBasicMaterial({
    color: 0x121714,
    side: THREE.DoubleSide,
  });
  attachCanopyWindShader(silhouette, windUniforms, 'basic-sil', false, orthoMaskUniforms, true);

  const layerLeaf = new THREE.MeshStandardMaterial({
    color: new THREE.Color(treeColorHex),
    roughness: 0.72,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  attachCanopyWindShader(layerLeaf, windUniforms, 'std-layer-leaf', false, orthoMaskUniforms, false);

  const layerWood = new THREE.MeshStandardMaterial({
    color: new THREE.Color(treeColorHex).multiplyScalar(0.58),
    roughness: 0.88,
    metalness: 0.0,
  });
  attachCanopyWindShader(layerWood, windUniforms, 'std-layer-wood', false, orthoMaskUniforms, false);

  return {
    naturalLeaf,
    naturalWood,
    silhouette,
    layerLeaf,
    layerWood,
    dispose: () => {
      naturalLeaf.dispose();
      naturalWood.dispose();
      silhouette.dispose();
      layerLeaf.dispose();
      layerWood.dispose();
    },
  };
}

/**
 * Pure white unlit rest-pose material strictly for GPU offscreen binary coverage counting.
 * Never applies wind displacement or lighting/AA artifacts.
 */
export function createAnalysisMaskMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: 0xffffff,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

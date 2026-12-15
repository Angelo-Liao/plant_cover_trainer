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
): void {
  material.customProgramCacheKey = () => `pct-wind-${cacheKeySuffix}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWindStrength = uniforms.uWindStrength;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      attribute vec2 aWindParam;
      uniform float uTime;
      uniform float uWindStrength;`,
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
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
  };
}

export interface SpeciesMaterialSet {
  naturalLeaf: THREE.MeshStandardMaterial;
  naturalStem: THREE.MeshStandardMaterial;
  silhouette: THREE.MeshBasicMaterial;
  speciesColor: THREE.MeshStandardMaterial;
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
  attachWindShader(naturalLeaf, windUniforms, 'std-leaf');

  const naturalStem = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: Math.min(0.92, roughness + 0.18),
    metalness: 0.0,
    side: THREE.FrontSide,
  });
  attachWindShader(naturalStem, windUniforms, 'std-stem');

  // High-contrast dark ink silhouette preserving every fine tooth & blade contour
  const silhouette = new THREE.MeshBasicMaterial({
    color: 0x151a17,
    side: THREE.DoubleSide,
  });
  attachWindShader(silhouette, windUniforms, 'basic-sil');

  // Distinct species color with light diffuse shading so 3D form & overlap stay legible
  const speciesColor = new THREE.MeshStandardMaterial({
    color: new THREE.Color(speciesColorHex),
    roughness: 0.74,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  attachWindShader(speciesColor, windUniforms, 'std-species');

  return {
    naturalLeaf,
    naturalStem,
    silhouette,
    speciesColor,
    dispose: () => {
      naturalLeaf.dispose();
      naturalStem.dispose();
      silhouette.dispose();
      speciesColor.dispose();
    },
  };
}

export interface CanopyMaterialSet {
  naturalLeaf: THREE.MeshStandardMaterial;
  naturalWood: THREE.MeshStandardMaterial;
  silhouette: THREE.MeshBasicMaterial;
  layerLeaf: THREE.MeshStandardMaterial;
  layerWood: THREE.MeshStandardMaterial;
  dispose: () => void;
}

function attachCanopyWindShader(
  material: THREE.Material,
  uniforms: WindUniforms,
  cacheKeySuffix: string,
  enableBacklitTranslucency = false,
): void {
  material.customProgramCacheKey = () =>
    `pct-canopy-wind-${cacheKeySuffix}-${enableBacklitTranslucency ? 'sss' : 'std'}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWindStrength = uniforms.uWindStrength;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      attribute vec2 aWindParam;
      uniform float uTime;
      uniform float uWindStrength;
      ${enableBacklitTranslucency ? 'varying vec3 vCanopyWorldPos;' : ''}`,
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      if (uWindStrength > 0.0001) {
        float flex = aWindParam.x;
        float phase = aWindParam.y;
        // Slower, deeper forest canopy breeze with asynchronous leaf flutter
        float boughSway = sin(uTime * 0.95 + phase + position.x * 0.45 + position.z * 0.35);
        float gust = sin(uTime * 1.85 + phase * 1.4 + position.z * 0.85) * 0.45;
        float flutter = cos(uTime * 3.6 + phase * 2.1 + position.x * 1.6) * 0.18;
        float sway = (boughSway + gust + flutter) * flex * uWindStrength;
        transformed.x += sway * 0.085;
        transformed.z += (gust * 0.72 - boughSway * 0.38) * flex * uWindStrength * 0.068;
        transformed.y += sin(uTime * 2.2 + phase) * flex * uWindStrength * 0.022;
      }`,
    );

    if (enableBacklitTranslucency) {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vCanopyWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>
        varying vec3 vCanopyWorldPos;`,
      );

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
  barkBumpMap: THREE.Texture,
  treeColorHex: string,
  windUniforms: WindUniforms,
): CanopyMaterialSet {
  const naturalLeaf = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: leafMap,
    vertexColors: true,
    roughness: 0.58,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  attachCanopyWindShader(naturalLeaf, windUniforms, 'std-leaf', true);

  const naturalWood = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: barkMap,
    bumpMap: barkBumpMap,
    bumpScale: 0.032,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
  });
  attachCanopyWindShader(naturalWood, windUniforms, 'std-wood', false);

  const silhouette = new THREE.MeshBasicMaterial({
    color: 0x121714,
    side: THREE.DoubleSide,
  });
  attachCanopyWindShader(silhouette, windUniforms, 'basic-sil', false);

  const layerLeaf = new THREE.MeshStandardMaterial({
    color: new THREE.Color(treeColorHex),
    roughness: 0.72,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  attachCanopyWindShader(layerLeaf, windUniforms, 'std-layer-leaf', false);

  const layerWood = new THREE.MeshStandardMaterial({
    color: new THREE.Color(treeColorHex).multiplyScalar(0.58),
    roughness: 0.88,
    metalness: 0.0,
  });
  attachCanopyWindShader(layerWood, windUniforms, 'std-layer-wood', false);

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

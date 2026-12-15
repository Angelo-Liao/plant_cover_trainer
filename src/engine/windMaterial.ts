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
): void {
  material.customProgramCacheKey = () => `pct-canopy-wind-${cacheKeySuffix}`;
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
        // Slower, deeper forest canopy breeze with asynchronous leaf flutter
        float boughSway = sin(uTime * 0.95 + phase + position.x * 0.45 + position.z * 0.35);
        float gust = sin(uTime * 1.85 + phase * 1.4 + position.z * 0.85) * 0.45;
        float flutter = cos(uTime * 3.6 + phase * 2.1 + position.x * 1.6) * 0.18;
        float sway = (boughSway + gust + flutter) * flex * uWindStrength;
        transformed.x += sway * 0.095;
        transformed.z += (gust * 0.72 - boughSway * 0.38) * flex * uWindStrength * 0.075;
        transformed.y += sin(uTime * 2.2 + phase) * flex * uWindStrength * 0.025;
      }`,
    );
  };
}

/**
 * Creates zero-rebuild Natural, Silhouette, and Canopy-Stratum Color materials for woody trees.
 */
export function createCanopyTreeMaterialSet(
  leafMap: THREE.Texture,
  barkMap: THREE.Texture,
  treeColorHex: string,
  windUniforms: WindUniforms,
): CanopyMaterialSet {
  const naturalLeaf = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: leafMap,
    vertexColors: true,
    roughness: 0.62,
    metalness: 0.0,
    emissive: new THREE.Color(0x1e3c1b),
    emissiveIntensity: 0.25,
    side: THREE.DoubleSide,
  });
  attachCanopyWindShader(naturalLeaf, windUniforms, 'std-leaf');

  const naturalWood = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: barkMap,
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.0,
  });
  attachCanopyWindShader(naturalWood, windUniforms, 'std-wood');

  const silhouette = new THREE.MeshBasicMaterial({
    color: 0x121714,
    side: THREE.DoubleSide,
  });
  attachCanopyWindShader(silhouette, windUniforms, 'basic-sil');

  const layerLeaf = new THREE.MeshStandardMaterial({
    color: new THREE.Color(treeColorHex),
    roughness: 0.72,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  attachCanopyWindShader(layerLeaf, windUniforms, 'std-layer-leaf');

  const layerWood = new THREE.MeshStandardMaterial({
    color: new THREE.Color(treeColorHex).multiplyScalar(0.62),
    roughness: 0.86,
    metalness: 0.0,
  });
  attachCanopyWindShader(layerWood, windUniforms, 'std-layer-wood');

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

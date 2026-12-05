#!/usr/bin/env node
// Generates `public/assets/models/phantom.glb` — the Phantom enemy's model, a
// small flickering wraith (hood + inverted mantle cone + glowing eyes). The
// nose points along the model's local +Z (the eyes sit on the front of the
// hood), matching the convention every enemy model in `ENEMY_MODELS` follows
// (`prepareModel` yaws it into the enemy's direction of travel).
//
// Run from the repo root: `node scripts/generate-phantom-model.mjs`.
// The output is committed; re-run only to regenerate it.
//
// `GLTFExporter` (the binary path) reads its own Blob output through the
// browser `FileReader` global, which Node has no: shim it with a minimal
// async implementation (Node ≥ 15 has global `Blob`/`File`).

globalThis.FileReader ??= class FileReader {
  readAsArrayBuffer(blob) {
    blob
      .arrayBuffer()
      .then((result) => {
        this.result = result;
        this.onloadend?.();
      })
      .catch((error) => {
        this.error = error;
        this.onerror?.(error);
      });
  }
};

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const outputPath = join(repoRoot, "public", "assets", "models", "phantom.glb");

// Matches `enemyTypes.phantom.color` in `public/configs/game.json`.
const PURPLE = 0xa855f7;

const buildRoot = () => {
  const root = new THREE.Group();
  root.name = "Enemy_Phantom_ROOT";

  const bodyMaterial = new THREE.MeshStandardMaterial({
    color: PURPLE,
    roughness: 0.55,
    metalness: 0.2,
    emissive: PURPLE,
    emissiveIntensity: 0.25,
  });
  const eyeMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xd8b4fe,
    emissiveIntensity: 2,
    roughness: 0.3,
    metalness: 0,
  });

  // The hood: a stretched sphere.
  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 16), bodyMaterial);
  hood.name = "Phantom_Hood";
  hood.scale.set(1, 1.25, 1.1);
  hood.position.set(0, 1.35, 0);

  // The mantle: an inverted cone (apex down) for the ghost silhouette.
  const mantle = new THREE.Mesh(
    new THREE.ConeGeometry(0.55, 1.8, 20),
    bodyMaterial
  );
  mantle.name = "Phantom_Mantle";
  mantle.rotation.x = Math.PI;
  mantle.position.set(0, 0.75, 0);

  // The eyes: two glowing studs on the front of the hood (local +Z = the nose).
  const eyeGeometry = new THREE.SphereGeometry(0.09, 10, 8);
  const eyeLeft = new THREE.Mesh(eyeGeometry, eyeMaterial);
  eyeLeft.name = "Phantom_Eye_L";
  eyeLeft.position.set(-0.18, 1.45, 0.48);
  const eyeRight = new THREE.Mesh(eyeGeometry, eyeMaterial);
  eyeRight.name = "Phantom_Eye_R";
  eyeRight.position.set(0.18, 1.45, 0.48);

  root.add(hood, mantle, eyeLeft, eyeRight);
  return root;
};

const disposeTree = (object) => {
  const materials = new Set();
  object.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      if (child.material instanceof THREE.Material) {
        materials.add(child.material);
      }
    }
  });
  // Materials are shared between meshes in the tree: dispose them once.
  materials.forEach((material) => material.dispose());
};

const exportBinary = (root) =>
  new Promise((resolve, reject) => {
    new GLTFExporter().parse(
      root,
      (result) => resolve(result),
      (error) => reject(error),
      { binary: true }
    );
  });

// Loads the written file back and asserts the node `EnemyModel` looks up
// (`Enemy_Phantom_ROOT`) exists and carries meshes — the same lookup the
// app's `ModelLoader` performs.
const verify = async (buffer) => {
  const gltf = await new GLTFLoader().parseAsync(buffer, "");
  const node = gltf.scene.getObjectByName("Enemy_Phantom_ROOT");
  if (!node) {
    throw new Error("Enemy_Phantom_ROOT node missing from the exported GLB");
  }
  let meshCount = 0;
  node.traverse((child) => {
    if (child instanceof THREE.Mesh) meshCount += 1;
  });
  if (meshCount === 0) {
    throw new Error("Enemy_Phantom_ROOT has no meshes");
  }
  const box = new THREE.Box3().setFromObject(node);
  const size = new THREE.Vector3();
  box.getSize(size);
  console.log(
    `OK: ${meshCount} meshes, span ${size
      .toArray()
      .map((n) => n.toFixed(2))
      .join(" x ")}, nodes: ${JSON.stringify(gltf.scene.children.map((c) => c.name))}`
  );
};

const main = async () => {
  const root = buildRoot();
  const buffer = await exportBinary(root);
  disposeTree(root);
  writeFileSync(outputPath, Buffer.from(buffer));
  console.log(`Wrote ${outputPath} (${buffer.byteLength} bytes)`);
  await verify(buffer);
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

import ReactThreeTestRenderer from "@react-three/test-renderer";
import { Group, Mesh, BoxGeometry, MeshStandardMaterial } from "three";
import { describe, expect, it, vi } from "vitest";

import { LodProvider } from "../../core/contexts/LodContext";

vi.mock("@react-three/drei", () => {
  const fakeScene = new Group();
  fakeScene.name = "scene";
  const fakeNode = new Group();
  fakeNode.name = "Test_ROOT";
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());
  fakeNode.add(mesh);
  fakeScene.add(fakeNode);
  return {
    useGLTF: Object.assign(vi.fn(() => ({ scene: fakeScene })), {
      preload: vi.fn(),
    }),
  };
});

import { ModelLoader } from "./ModelLoader";

// The test renderer's scene is a wrapper, not a three.js Scene, so the tree is
// walked manually (the same way the frustum-culling tests reach their groups).
const collectLods = (node: { type: string; children: unknown[] }): number => {
  let count = node.type === "LOD" ? 1 : 0;
  for (const child of node.children) {
    count += collectLods(child as { type: string; children: unknown[] });
  }
  return count;
};

describe("ModelLoader lod", () => {
  it("renders an LOD object when lod is set", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <ModelLoader url="fake.glb" node="Test_ROOT" fallback={null} lod />
    );
    expect(collectLods(renderer.scene)).toBe(1);
  });

  it("renders a plain clone when lod is not set", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <ModelLoader url="fake.glb" node="Test_ROOT" fallback={null} />
    );
    expect(collectLods(renderer.scene)).toBe(0);
  });

  it("skips the LOD when the scene's LodProvider disables it", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <LodProvider mode="none">
        <ModelLoader url="fake.glb" node="Test_ROOT" fallback={null} lod />
      </LodProvider>
    );
    expect(collectLods(renderer.scene)).toBe(0);
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  Box3,
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Raycaster,
  Scene,
  Vector3,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

import { muzzlePosition } from "../../game/mechanics/muzzlePosition";
import { gameConfigSchema } from "../../game/configs/gameConfig";
import type { TowerType } from "../../game/types/game";
import {
  flatFieldToSphereSurface,
  getSurfaceQuaternion,
} from "../../game/level/planetSurfaceMapping";
import { buildGhostMaterials, prepareTowerModel } from "./TowerModel";
import {
  SNIPER_BULLET_LENGTH,
  SNIPER_BULLET_SEAT_GAP,
  sniperBulletGeometry,
} from "../graphics/sniperRound";

// Pin the "invalid" tint to a known red.
vi.mock("../../ui/kit/lib/cssUtils", () => ({
  getCssColorValue: vi.fn().mockReturnValue("#ff0000"),
}));

const material = () => new MeshStandardMaterial();

// A stand-in for one extracted Tower_*_ROOT.
const buildSource = (): Object3D => {
  const root = new Group();
  root.name = "Tower_Slow_ROOT";
  root.position.set(3, 0, -3);

  const base = new Mesh(new BoxGeometry(1, 0.3, 1), material());
  base.position.y = 0.15; // bottom at y = 0, touches the ground
  root.add(base);

  const overhang = new Mesh(new BoxGeometry(0.5, 0.5, 1.5), material());
  overhang.position.set(0, 0.55, 0.5); // elevated, sticks out beyond the base
  root.add(overhang);

  root.updateWorldMatrix(true, true);
  return root;
};

const worldBox = (obj: Object3D): Box3 => {
  const scene = new Scene();
  scene.add(obj);
  // Update the whole subtree first, as the app does before measuring.
  obj.updateWorldMatrix(true, true);
  return new Box3().setFromObject(obj);
};

describe("prepareTowerModel", () => {
  it("fits the base footprint (not the full model) to the target size", () => {
    const group = prepareTowerModel(buildSource(), 0.9);
    const fullSize = new Vector3();
    worldBox(group).getSize(fullSize);
    // The base is scaled to 0.9; the full box is larger because the overhang extends beyond the base.
    expect(Math.min(fullSize.x, fullSize.z)).toBeCloseTo(0.9, 5);
    expect(Math.max(fullSize.x, fullSize.z)).toBeGreaterThan(0.9);
  });

  it("centers the base on the origin (ignoring the overhang)", () => {
    const group = prepareTowerModel(buildSource(), 0.9);
    const fullCenter = new Vector3();
    worldBox(group).getCenter(fullCenter);
    // The full model center is pulled toward the overhang.
    expect(fullCenter.z).toBeGreaterThan(0.05);

    const baseCenter = new Vector3();
    let baseSpan = 0;
    group.traverse((obj) => {
      if (obj.children.length > 0) return;
      const partBox = new Box3().setFromObject(obj);
      if (partBox.min.y <= 0.02) {
        partBox.getCenter(baseCenter);
        const partSize = new Vector3();
        partBox.getSize(partSize);
        baseSpan = Math.max(partSize.x, partSize.z);
      }
    });
    expect(baseCenter.x).toBeCloseTo(0, 5);
    expect(baseCenter.z).toBeCloseTo(0, 5);
    expect(baseSpan).toBeCloseTo(0.9, 5);
  });

  it("grounds the base at y = 0", () => {
    const group = prepareTowerModel(buildSource(), 0.9);
    const box = worldBox(group);
    expect(box.min.y).toBeCloseTo(0, 5);
  });

  it("does not mutate the shared source node", () => {
    const source = buildSource();
    const before = source.position.clone();
    const childCount = source.children.length;
    prepareTowerModel(source, 0.9);
    expect(source.position.equals(before)).toBe(true);
    expect(source.children.length).toBe(childCount);
  });

  it("uses the model's lowest part as the base when nothing else touches the ground", () => {
    const root = new Group();
    root.name = "Floating";
    const part = new Mesh(new BoxGeometry(1, 1, 1), material());
    part.position.y = 1; // the only part, so it is the "ground" part
    root.add(part);
    root.updateWorldMatrix(true, true);
    const group = prepareTowerModel(root, 0.9);
    const box = worldBox(group);
    const size = new Vector3();
    box.getSize(size);
    expect(Math.max(size.x, size.y, size.z)).toBeCloseTo(0.9, 5);
    expect(box.min.y).toBeCloseTo(0, 5);
  });

  it("marks every mesh to cast and receive shadows", () => {
    const group = prepareTowerModel(buildSource(), 0.9);
    let meshCount = 0;
    group.traverse((obj) => {
      const mesh = obj as Mesh;
      if (!mesh.isMesh) return;
      meshCount += 1;
      expect(mesh.castShadow).toBe(true);
      expect(mesh.receiveShadow).toBe(true);
    });
    expect(meshCount).toBeGreaterThan(0);
  });
});

describe("buildGhostMaterials", () => {
  it("returns one translucent clone per mesh, in traverse order", () => {
    const source = buildSource();
    const ghost = buildGhostMaterials(source, "preview");
    expect(ghost.length).toBe(2);
    for (const entry of ghost) {
      const mat = Array.isArray(entry) ? entry[0] : entry;
      expect(mat).toBeInstanceOf(MeshStandardMaterial);
      expect(mat.transparent).toBe(true);
      expect(mat.opacity).toBeCloseTo(0.5, 5);
    }
  });

  it("does not mutate the shared source's materials", () => {
    const source = buildSource();
    const before: MeshStandardMaterial[] = [];
    source.traverse((obj) => {
      const mesh = obj as Mesh;
      if (mesh.isMesh && !Array.isArray(mesh.material)) {
        before.push(mesh.material as MeshStandardMaterial);
      }
    });
    buildGhostMaterials(source, "preview");
    // The original materials must be untouched.
    for (const mat of before) {
      expect(mat.transparent).toBe(false);
      expect(mat.opacity).toBe(1);
    }
  });

  it("preserves the model's per-part colour for a valid preview", () => {
    const source = new Group();
    const red = new Mesh(
      new BoxGeometry(1, 1, 1),
      new MeshStandardMaterial({ color: "#ff0000" })
    );
    source.add(red);
    source.updateWorldMatrix(true, true);
    const ghost = buildGhostMaterials(source, "preview");
    const mat = (
      Array.isArray(ghost[0]) ? ghost[0][0] : ghost[0]
    ) as MeshStandardMaterial;
    expect(mat.color.getHex()).toBe(0xff0000);
  });

  it("tints every mesh the destructive colour when invalid", () => {
    const source = buildSource();
    const ghost = buildGhostMaterials(source, "invalid");
    for (const entry of ghost) {
      const mat = (
        Array.isArray(entry) ? entry[0] : entry
      ) as MeshStandardMaterial;
      expect(mat.color.getHex()).toBe(0xff0000);
    }
  });

  it("shares one ghost clone across meshes that reuse a source material", () => {
    const source = new Group();
    const shared = new MeshStandardMaterial();
    const a = new Mesh(new BoxGeometry(1, 1, 1), shared);
    const b = new Mesh(new BoxGeometry(1, 1, 1), shared);
    const c = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());
    source.add(a, b, c);
    source.updateWorldMatrix(true, true);
    const ghost = buildGhostMaterials(source, "preview");
    expect(ghost.length).toBe(3);
    expect(ghost[0]).toBe(ghost[1]);
    expect(ghost[0]).not.toBe(ghost[2]);
  });

  it("clones each material in a multi-material mesh individually", () => {
    const source = new Group();
    const matA = new MeshStandardMaterial({ color: "#ff0000" });
    const matB = new MeshStandardMaterial({ color: "#00ff00" });
    const multi = new Mesh(new BoxGeometry(1, 1, 1), [matA, matB]);
    source.add(multi);
    source.updateWorldMatrix(true, true);
    const ghost = buildGhostMaterials(source, "preview");
    expect(ghost.length).toBe(1);
    const pair = ghost[0] as MeshStandardMaterial[];
    expect(pair.length).toBe(2);
    expect(pair[0].color.getHex()).toBe(0xff0000);
    expect(pair[1].color.getHex()).toBe(0x00ff00);
    for (const m of pair) {
      expect(m.transparent).toBe(true);
      expect(m.opacity).toBeCloseTo(0.5, 5);
    }
  });
});

describe("Basic cannon geometry", () => {
  const { towerTypes } = gameConfigSchema.parse(
    JSON.parse(readFileSync("public/configs/game.json", "utf8"))
  );
  const { model, muzzle } = towerTypes.basic!;
  it.each([model.url, model.lod!.mid, model.lod!.low])(
    "centers the configured muzzle on the physical front rim in %s",
    async (url) => {
      const buffer = readFileSync("public/" + url.split("?")[0]);
      const { scene } = await new GLTFLoader().parseAsync(
        new Uint8Array(buffer).buffer,
        ""
      );
      const root = scene.getObjectByName(model.node)!;
      const turret = root.getObjectByName(muzzle.turretNode!)!;
      const barrel = turret.getObjectByName(muzzle.barrelNode!)!;
      const vertices: Vector3[] = [];
      barrel.traverse((part) => {
        // GLTFLoader can construct meshes from a different Three.js module instance.
        const mesh = part as Mesh;
        if (!mesh.isMesh) return;
        const positions = mesh.geometry.getAttribute("position");
        for (let i = 0; i < positions.count; i++) {
          const point = new Vector3().fromBufferAttribute(positions, i);
          vertices.push(turret.worldToLocal(mesh.localToWorld(point)));
        }
      });
      const front = new Box3().setFromPoints(vertices).max.z;
      const rim = vertices.filter((point) => front - point.z < 0.00001);
      const center = new Box3().setFromPoints(rim).getCenter(new Vector3());
      const { x, y, z } = muzzle.muzzle!;
      expect(rim.length).toBeGreaterThanOrEqual(6);
      expect(center.distanceTo(new Vector3(x, y, z))).toBeLessThan(0.00001);

      // A centerline ray must reach a recessed surface behind the rim.
      const origin = turret.localToWorld(center.clone());
      const direction = turret.getWorldDirection(new Vector3()).negate();
      const [hit] = new Raycaster(origin, direction).intersectObject(barrel);
      expect(hit.distance).toBeGreaterThan(0.01);
      expect(hit.distance).toBeLessThan(0.1);
    }
  );
});

describe.each([
  {
    type: "sniper",
    barrelName: "Elevation",
    rimName: "Elevation_Geometry_Steel",
    depth: [0.61, 0.74],
  },
  {
    type: "laser",
    barrelName: "Elevation002",
    rimName: "Elevation002_Geometry_Steel",
    depth: [1.00, 1.04],
  },
  {
    type: "brl",
    barrelName: "Elevation001",
    rimName: "Cube047_2",
    depth: [0.18, 0.26],
  },
] as const)("$type weapon geometry", ({ type, barrelName, rimName, depth }) => {
  const { towerTypes } = gameConfigSchema.parse(
    JSON.parse(readFileSync("public/configs/game.json", "utf8"))
  );
  const { model, muzzle } = towerTypes[type]!;
  const upward = type === "brl";
  const axis = upward ? "y" : "z";
  const hingeAxis = new Vector3(1, 0, 0);
  const tilt = upward ? (48 * Math.PI) / 180 : 0;

  it.each([model.url, model.lod!.mid, model.lod!.low])(
    "aligns each launch point with the physical bore in %s",
    async (url) => {
      const buffer = readFileSync("public/" + url.split("?")[0]);
      const { scene } = await new GLTFLoader().parseAsync(
        new Uint8Array(buffer).buffer,
        ""
      );
      const root = scene.getObjectByName(model.node)!;
      const turret = root.getObjectByName(muzzle.turretNode!)!;
      const barrel = turret.getObjectByName(barrelName)!;
      expect(turret.parent).toBe(root);
      expect(barrel.parent).toBe(turret);
      const rim = barrel.getObjectByName(rimName) as Mesh;
      const positions = rim.geometry.getAttribute("position");
      const points = Array.from({ length: positions.count }, (_, i) =>
        turret.worldToLocal(
          rim.localToWorld(new Vector3().fromBufferAttribute(positions, i))
        )
      );
      if (type === "sniper") {
        const tip = muzzle.muzzle!;
        expect(barrel.position.y).toBeCloseTo(tip.y, 5);
        // Check the round's full diameter along its path out of the muzzle.
        sniperBulletGeometry.computeBoundingBox();
        const radius = sniperBulletGeometry.boundingBox!.max.x;
        const seat = tip.z - SNIPER_BULLET_LENGTH - SNIPER_BULLET_SEAT_GAP;
        for (let z = seat; z < tip.z; z += 0.003) {
          const origin = turret.localToWorld(new Vector3(tip.x, tip.y, z));
          for (let i = 0; i < 24; i++) {
            const angle = (i * 2 * Math.PI) / 24;
            const direction = new Vector3(Math.cos(angle), Math.sin(angle), 0)
              .transformDirection(turret.matrixWorld);
            expect(new Raycaster(origin, direction, 0, radius).intersectObject(barrel))
              .toHaveLength(0);
          }
        }
        const kick = (tip.z - barrel.position.z) * 0.15;
        let rear = 0;
        barrel.traverse((part) => {
          const mesh = part as Mesh;
          if (!mesh.isMesh) return;
          const vertices = mesh.geometry.getAttribute("position");
          for (let index = 0; index < vertices.count; index++) {
            const vertex = new Vector3().fromBufferAttribute(vertices, index);
            const point = turret.worldToLocal(mesh.localToWorld(vertex));
            rear = Math.min(rear, point.z);
            const z = point.z - kick;
            if (z < 0) {
              // An inscribed radius fits the rear of the rifle inside
              // the clipped chassis at every turret yaw.
              expect(Math.hypot(point.x, z)).toBeLessThan(0.46);
            }
          }
        });
        expect(rear).toBeLessThan(-0.25);
      }
      if (type === "laser") {
        const lens = barrel.getObjectByName("Laser_CoreLens")!;
        const housing = barrel.getObjectByName("Laser_CoreHousing") as Mesh;
        expect(lens.getObjectByName("Laser_CoreEmitter")).toBeDefined();
        expect(Math.abs(lens.position.z)).toBeLessThan(0.08);
        // See motion through both roof slots. The bridge and side wall
        // should still enclose the chamber.
        const viewCore = (x: number, z: number, view: Vector3) => {
          const target = barrel.localToWorld(new Vector3(x, lens.position.y, z));
          const start = target.clone().add(view);
          const [hit] = new Raycaster(start, view.negate()).intersectObject(barrel);
          return hit?.object;
        };
        for (const x of [-0.025, 0, 0.025]) {
          for (const z of [-0.003, 0.088]) {
            expect(viewCore(x, z, new Vector3(0, 1, 0))?.parent).toBe(lens);
          }
          expect(viewCore(x, 0.043, new Vector3(0, 1, 0))).toBe(housing);
        }
        const side = viewCore(0, lens.position.z, new Vector3(1, 0, 0));
        expect(side).toBeDefined();
        expect(side?.parent).not.toBe(lens);
        const guides = barrel.getObjectByName("Cylinder031_1") as Mesh;
        expect(guides.material).toBe(rim.material);
        expect(housing.material).toBe(rim.material);
        // The raised rails stay in phase along the optical tube.
        const step = Math.PI / 4;
        for (const z of [0.46, 0.7, 0.81, 1.025]) {
          const section = new Vector3(0, lens.position.y, z);
          const hitsGuide = (angle: number) => {
            const radial = new Vector3(Math.cos(angle), Math.sin(angle), 0);
            const origin = barrel.localToWorld(
              section.clone().addScaledVector(radial, 0.25)
            );
            const inward = radial.negate().transformDirection(barrel.matrixWorld);
            const ray = new Raycaster(origin, inward, 0, 0.1);
            return ray.intersectObject(guides).length > 0;
          };
          for (let i = 0; i < 8; i++) {
            expect(hitsGuide((i + 0.5) * step), `guide ${i} at z=${z}`).toBe(true);
            expect(hitsGuide(i * step), `slot ${i} at z=${z}`).toBe(false);
          }
        }
        // The tube keeps a consistent aperture along its working length.
        for (const z of [0.7, 0.81, 1.025, 1.12]) {
          const origin = barrel.localToWorld(new Vector3(0, lens.position.y, z));
          for (let i = 0; i < 8; i++) {
            const angle = i * step;
            const direction = new Vector3(Math.cos(angle), Math.sin(angle), 0)
              .transformDirection(barrel.matrixWorld);
            const [wall] = new Raycaster(origin, direction).intersectObject(rim);
            expect(wall.distance).toBeGreaterThan(0.097);
            expect(wall.distance).toBeLessThan(0.11);
          }
        }
      }
      const tips = muzzle.muzzleOffsets ?? [muzzle.muzzle!];
      expect(tips).toHaveLength(upward ? 4 : 1);
      for (const tip of tips) {
        const tipVector = new Vector3(tip.x, tip.y, tip.z);
        const rimCenter = tipVector.clone();
        if (type === "laser") rimCenter.z = 1.1725;
        const local = points.map((p) =>
          p.clone().sub(rimCenter).applyAxisAngle(hingeAxis, -tilt)
        );
        const mouth = upward
          ? local.filter((p) => Math.abs(p.x) < 0.22 && Math.abs(p.z) < 0.175)
          : local;
        expect(Math.max(...mouth.map((p) => p[axis]))).toBeCloseTo(0, 5);
        const front = mouth.filter((p) => Math.abs(p[axis]) < 0.00001);
        expect(front.length).toBeGreaterThanOrEqual(6);
        const center = new Box3().setFromPoints(front).getCenter(new Vector3());
        expect(center.length()).toBeLessThan(0.00001);

        // The centerline clears the jaws or inner wall before hitting the
        // rail feed, lens, or the back of the launch well.
        const direction = new Vector3();
        direction[axis] = -1;
        direction.applyAxisAngle(hingeAxis, tilt);
        const origin = rimCenter.clone().addScaledVector(direction, -0.001);
        const [hit] = new Raycaster(
          turret.localToWorld(origin),
          direction.transformDirection(turret.matrixWorld)
        ).intersectObject(barrel);
        expect(hit.distance - 0.001).toBeGreaterThan(depth[0]);
        expect(hit.distance - 0.001).toBeLessThan(depth[1]);
        if (type === "laser") {
          expect(hit.object.name).toBe("Laser_FocusingGlass");
          expect(tipVector.z).toBeLessThan(rimCenter.z);
          const emitter = barrel.getObjectByName("Laser_CoreEmitter")!;
          const source = turret.worldToLocal(
            emitter.getWorldPosition(new Vector3())
          );
          expect(source.x).toBeCloseTo(tipVector.x, 5);
          expect(source.y).toBeCloseTo(tipVector.y, 5);
          expect(source.z).toBeLessThan(tipVector.z);
        }
      }
    }
  );
});

it("matches every logical muzzle to its fitted model under menu spin", async () => {
  const { towerTypes, tileSize } = gameConfigSchema.parse(
    JSON.parse(readFileSync("public/configs/game.json", "utf8"))
  );
  const spin = new Group();
  spin.rotation.y = 1.8;
  const position = { x: 3, z: -5 };
  const { surfacePoint, normal } = flatFieldToSphereSurface(
    position.x,
    position.z,
    400
  );
  for (const type of Object.keys(towerTypes) as TowerType[]) {
    if (type === "relay") continue;
    const { model, muzzle } = towerTypes[type]!;
    const urls = [model.url];
    if (
      model.lod &&
      (type === "sniper" || type === "laser" || type === "brl")
    ) {
      urls.push(model.lod.mid, model.lod.low);
    }
    for (const url of urls) {
      const buffer = readFileSync("public/" + url.split("?")[0]);
      const { scene } = await new GLTFLoader().parseAsync(
        new Uint8Array(buffer).buffer,
        ""
      );
      const modelGroup = prepareTowerModel(
        scene.getObjectByName(model.node)!,
        tileSize * 0.9
      );
      const foot = new Group();
      foot.position.copy(surfacePoint);
      foot.quaternion.copy(getSurfaceQuaternion(normal));
      spin.add(foot);
      foot.add(modelGroup);
      const turret = modelGroup.getObjectByName(muzzle.turretNode!)!;
      for (const yaw of [0, 1.2, -2.6]) {
        turret.rotation.y = yaw;
        for (const tip of muzzle.muzzleOffsets ?? [muzzle.muzzle!]) {
          const logical = muzzlePosition(
            type,
            tip,
            yaw,
            position,
            400,
            tileSize,
            new Vector3()
          );
          const visible = turret.localToWorld(new Vector3(tip.x, tip.y, tip.z));
          expect(
            spin.localToWorld(logical).distanceTo(visible),
            type
          ).toBeLessThan(0.00001);
        }
      }
      spin.remove(foot);
    }
  }
});

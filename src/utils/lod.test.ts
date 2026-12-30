import { describe, expect, it } from "vitest";
import {
  BoxGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  LOD,
  Mesh,
  MeshStandardMaterial,
  Object3D,
} from "three";

import { bakeStaticModel } from "./bakeStaticModel";
import {
  LOD_LEVEL_DISTANCES,
  LOD_LEVEL_RATIOS,
  buildBakedLod,
  buildBakedLodTemplate,
  buildLod,
  buildLodTemplate,
  isRuntimeCriticalNode,
  mirrorNodeTransformAcrossLodLevels,
} from "./lod";

const material = () => new MeshStandardMaterial();

// A stand-in for one parsed GLTF node: a root Group with a couple of meshes
// (a base and an elevated part), the shape the decimation and the bake see.
const buildSource = (): Object3D => {
  const root = new Group();
  root.name = "Test_ROOT";
  const base = new Mesh(new BoxGeometry(1, 0.3, 1), material());
  base.position.y = 0.15;
  const top = new Mesh(new BoxGeometry(0.5, 0.5, 0.5), material());
  top.position.y = 0.55;
  root.add(base, top);
  root.updateWorldMatrix(true, true);
  return root;
};

const countMeshes = (root: Object3D): number => {
  let count = 0;
  root.traverse((object) => {
    if ((object as Partial<Mesh>).isMesh) count += 1;
  });
  return count;
};

describe("lod", () => {
  it("builds a three-level LOD with the full-detail level first", () => {
    const lod = buildLod(buildSource());
    expect(lod.isLOD).toBe(true);
    expect(lod.levels).toHaveLength(3);
    // The levels are ordered by distance: level 0 (full detail) at 0, the
    // decimated levels further out.
    expect(lod.levels[0].distance).toBe(0);
    expect(lod.levels[1].distance).toBeGreaterThan(lod.levels[0].distance);
    expect(lod.levels[2].distance).toBeGreaterThan(lod.levels[1].distance);
    // Every level carries the model's meshes.
    for (const level of lod.levels) {
      expect(countMeshes(level.object)).toBeGreaterThan(0);
    }
  });

  it("exposes the level distances and ratios as constants", () => {
    expect(LOD_LEVEL_DISTANCES).toHaveLength(3);
    expect(LOD_LEVEL_RATIOS).toHaveLength(3);
    expect(LOD_LEVEL_RATIOS[0]).toBe(1);
    // The ratios strictly decrease (each level is cheaper than the last).
    expect(LOD_LEVEL_RATIOS[1]).toBeLessThan(LOD_LEVEL_RATIOS[0]);
    expect(LOD_LEVEL_RATIOS[2]).toBeLessThan(LOD_LEVEL_RATIOS[1]);
    // The distances strictly increase.
    expect(LOD_LEVEL_DISTANCES[1]).toBeGreaterThan(LOD_LEVEL_DISTANCES[0]);
    expect(LOD_LEVEL_DISTANCES[2]).toBeGreaterThan(LOD_LEVEL_DISTANCES[1]);
  });

  it("caches the template per source node and clones it per instance", () => {
    const source = buildSource();
    const template = buildLodTemplate(source);
    const instanceA = buildLod(source);
    const instanceB = buildLod(source);
    // The template is the same object across calls (cached per node).
    expect(buildLodTemplate(source)).toBe(template);
    // The instances are distinct scene-graph nodes (they must not share one).
    expect(instanceA).not.toBe(instanceB);
    expect(instanceA).not.toBe(template);
    // But they share the generated geometries (the decimation ran once).
    const geomA = (instanceA.levels[1].object.children[0] as Mesh).geometry;
    const geomB = (instanceB.levels[1].object.children[0] as Mesh).geometry;
    expect(geomA).toBe(geomB);
  });

  it("keeps the runtime-critical nodes un-decimated in every level", () => {
    const source = buildSource();
    const leg = new Object3D();
    leg.name = "Leg_L";
    const legMesh = new Mesh(new BoxGeometry(0.1, 0.3, 0.1), material());
    leg.add(legMesh);
    source.add(leg);
    source.updateWorldMatrix(true, true);

    const lod = buildLod(source);
    // The leg pivot survives in every level with its name and its mesh.
    for (const level of lod.levels) {
      const found = level.object.getObjectByName("Leg_L");
      expect(found).toBeTruthy();
      expect(countMeshes(found!)).toBe(1);
    }
  });

  it("flags the runtime-critical nodes by name prefix", () => {
    const leg = new Object3D();
    leg.name = "Leg_L001";
    expect(isRuntimeCriticalNode(leg)).toBe(true);
    const turret = new Object3D();
    turret.name = "Azimuth001";
    expect(isRuntimeCriticalNode(turret)).toBe(true);
    const barrel = new Object3D();
    barrel.name = "Elevation";
    expect(isRuntimeCriticalNode(barrel)).toBe(true);
    // The chain's field array and the relay's pulse array: their energy
    // material is shared with chassis meshes across the pivot, so a level-0
    // bake would merge the animated parts into the root chassis mesh.
    const fieldArray = new Object3D();
    fieldArray.name = "Field_Array";
    expect(isRuntimeCriticalNode(fieldArray)).toBe(true);
    const pulseArray = new Object3D();
    pulseArray.name = "Pulse_Array";
    expect(isRuntimeCriticalNode(pulseArray)).toBe(true);
    const plain = new Object3D();
    plain.name = "Chassis_Geometry";
    expect(isRuntimeCriticalNode(plain)).toBe(false);
  });

  it("mirrors a node's pose into the other LOD levels (LOD wrapped in a group)", () => {
    // The runtime holds the prepared model group (the transform wrapper), which
    // contains the LOD — the mirror must locate the LOD by traversal, not
    // assume the root is the LOD itself.
    const source = buildSource();
    const turret = new Object3D();
    turret.name = "Azimuth";
    turret.rotation.y = 0.4;
    source.add(turret);
    source.updateWorldMatrix(true, true);

    const lod = buildLod(source);
    const group = new Group();
    group.add(lod);
    const node = lod.levels[0].object.getObjectByName("Azimuth")!;
    node.rotation.y = 1.1;
    const mirrored = mirrorNodeTransformAcrossLodLevels(group, node.name, node);
    expect(mirrored.length).toBe(lod.levels.length - 1);
    for (const mirror of mirrored) {
      expect(mirror.rotation.y).toBeCloseTo(1.1, 6);
    }
    // The mirrors live inside the LOD's other levels.
    for (let i = 1; i < lod.levels.length; i++) {
      expect(mirrored).toContainEqual(
        lod.levels[i].object.getObjectByName("Azimuth")
      );
    }
  });

  it("returns no mirrors for a model without LOD levels", () => {
    const source = buildSource();
    const node = source.children[0];
    expect(
      mirrorNodeTransformAcrossLodLevels(source, node.name, node)
    ).toHaveLength(0);
  });

  it("keeps the source geometry when decimation would empty the mesh", () => {
    // A single-triangle quad: a vertex-collapse budget of one removes every
    // face (the modifier always sets an index), so the decimated level must
    // fall back to the source geometry instead of rendering nothing.
    const quad = new BufferGeometry();
    quad.setAttribute(
      "position",
      new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3)
    );
    const source = buildSource();
    const mesh = new Mesh(quad, material());
    source.add(mesh);
    source.updateWorldMatrix(true, true);

    const lod = buildLod(source);
    // Every decimated level renders the quad's three positions: the quad mesh
    // is the only one with a 3-position geometry (the boxes have 24).
    for (let i = 1; i < lod.levels.length; i++) {
      let quadPositions: number | null = null;
      lod.levels[i].object.traverse((object) => {
        const candidate = object as Partial<Mesh>;
        if (!candidate.isMesh) return;
        const position = (candidate.geometry as BufferGeometry).attributes[
          "position"
        ];
        if (position && position.count === 3) {
          quadPositions = position.count;
        }
      });
      expect(quadPositions).toBe(3);
    }
  });

  it("decimates a duplicate-heavy geometry instead of falling back to the source", () => {
    // A 2×2 grid (9 unique vertices, 8 triangles) with every vertex duplicated
    // across its two triangles: 48 raw positions weld down to 9. The collapse
    // budget must be measured on the welded count — a raw-count budget would
    // ask for more removals than welded vertices exist, empty the mesh, and
    // fall back to full detail, leaving the distant level with no reduction.
    const grid = new BufferGeometry();
    const unique: number[] = [];
    for (let y = 0; y <= 2; y++) {
      for (let x = 0; x <= 2; x++) unique.push(x, 0, y);
    }
    const positions: number[] = [];
    for (let y = 0; y < 2; y++) {
      for (let x = 0; x < 2; x++) {
        const a = y * 3 + x;
        const b = a + 1;
        const c = a + 3;
        const d = c + 1;
        for (const idx of [a, c, b, b, c, d]) {
          positions.push(
            unique[idx * 3],
            unique[idx * 3 + 1],
            unique[idx * 3 + 2]
          );
        }
      }
    }
    grid.setAttribute("position", new Float32BufferAttribute(positions, 3));
    const source = buildSource();
    const mesh = new Mesh(grid, material());
    source.add(mesh);
    source.updateWorldMatrix(true, true);

    const lod = buildLod(source);
    // Each decimated level actually reduces the geometry below the 48-position
    // source (it welds to 9 and collapses further) rather than falling back.
    for (let i = 1; i < lod.levels.length; i++) {
      let gridPositions: number | null = null;
      lod.levels[i].object.traverse((object) => {
        const candidate = object as Partial<Mesh>;
        if (!candidate.isMesh) return;
        const position = (candidate.geometry as BufferGeometry).attributes[
          "position"
        ];
        // The grid is the only mesh with a non-box position count.
        if (position && position.count !== 24) {
          gridPositions = position.count;
        }
      });
      expect(gridPositions).not.toBeNull();
      expect(gridPositions!).toBeLessThan(positions.length / 3);
    }
  });

  it("keeps the source geometry when the welded-count probe cannot weld it", () => {
    // `mergeVertices` (the probe) throws on an interleaved attribute, and the
    // probe runs before the modifier: the throw must stay inside the fallback
    // guard, so the mesh keeps its full-detail geometry instead of aborting
    // the whole LOD build.
    const interleaved = new BufferGeometry();
    const buffer = new InterleavedBuffer(
      new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      3
    );
    interleaved.setAttribute(
      "position",
      new InterleavedBufferAttribute(buffer, 3, 0)
    );
    const source = buildSource();
    const mesh = new Mesh(interleaved, material());
    source.add(mesh);
    source.updateWorldMatrix(true, true);

    // The build must not throw, and the interleaved mesh must survive in the
    // decimated levels with its geometry intact (the fallback kept the source).
    const lod = buildLod(source);
    for (let i = 1; i < lod.levels.length; i++) {
      let interleavedPositions: number | null = null;
      lod.levels[i].object.traverse((object) => {
        const candidate = object as Partial<Mesh>;
        if (!candidate.isMesh) return;
        const position = (candidate.geometry as BufferGeometry).attributes[
          "position"
        ];
        // The interleaved mesh is the only one with a 3-position geometry.
        if (position && position.count === 3) {
          interleavedPositions = position.count;
        }
      });
      expect(interleavedPositions).toBe(3);
    }
  });

  it("bakeStaticModel returns a clone for an LOD source (no cross-level merge)", () => {
    const source = buildSource();
    const lod = buildLod(source);
    const baked = bakeStaticModel(lod, () => false);
    // The bake does not collapse the levels into one mesh: the clone keeps the
    // LOD's three levels and their meshes.
    expect(baked).not.toBe(lod);
    expect((baked as LOD).isLOD).toBe(true);
    expect((baked as LOD).levels).toHaveLength(3);
    for (const level of (baked as LOD).levels) {
      expect(countMeshes(level.object)).toBeGreaterThan(0);
    }
  });

  it("builds a three-level baked LOD from pre-baked variant sources", () => {
    const sources = {
      high: buildSource(),
      mid: buildSource(),
      low: buildSource(),
    };
    const lod = buildBakedLod(sources);
    expect(lod.isLOD).toBe(true);
    expect(lod.levels).toHaveLength(3);
    // The levels use the shared distance thresholds and are ordered by distance.
    expect(lod.levels[0].distance).toBe(LOD_LEVEL_DISTANCES[0]);
    expect(lod.levels[1].distance).toBe(LOD_LEVEL_DISTANCES[1]);
    expect(lod.levels[2].distance).toBe(LOD_LEVEL_DISTANCES[2]);
    // Every level carries the variant's meshes.
    for (const level of lod.levels) {
      expect(countMeshes(level.object)).toBeGreaterThan(0);
    }
  });

  it("caches the baked template per high source and clones it per instance", () => {
    const sources = {
      high: buildSource(),
      mid: buildSource(),
      low: buildSource(),
    };
    const template = buildBakedLodTemplate(sources);
    const instanceA = buildBakedLod(sources);
    const instanceB = buildBakedLod(sources);
    // The template is the same object across calls (cached per high node).
    expect(buildBakedLodTemplate(sources)).toBe(template);
    // The instances are distinct scene-graph nodes (they must not share one).
    expect(instanceA).not.toBe(instanceB);
    expect(instanceA).not.toBe(template);
    // But they share the baked geometries (the bake ran once).
    const geomA = (instanceA.levels[1].object.children[0] as Mesh).geometry;
    const geomB = (instanceB.levels[1].object.children[0] as Mesh).geometry;
    expect(geomA).toBe(geomB);
  });

  it("does not reuse a baked template across different mid/low sources", () => {
    const high = buildSource();
    const midA = buildSource();
    const lowA = buildSource();
    const midB = buildSource();
    const lowB = buildSource();
    const templateA = buildBakedLodTemplate({
      high,
      mid: midA,
      low: lowA,
    });
    // A second spec sharing the same high node but different lower variants
    // must get its own template (the cache keys the full triple).
    const templateB = buildBakedLodTemplate({
      high,
      mid: midB,
      low: lowB,
    });
    expect(templateB).not.toBe(templateA);
    // The same triple still reuses its template.
    expect(
      buildBakedLodTemplate({
        high,
        mid: midB,
        low: lowB,
      })
    ).toBe(templateB);
  });

  it("keeps the runtime-critical nodes in every baked level", () => {
    const leg = new Object3D();
    leg.name = "Leg_L";
    const legMesh = new Mesh(new BoxGeometry(0.1, 0.3, 0.1), material());
    leg.add(legMesh);
    const sources = {
      high: (() => {
        const root = buildSource();
        root.add(leg.clone(true));
        root.updateWorldMatrix(true, true);
        return root;
      })(),
      mid: buildSource(),
      low: buildSource(),
    };
    const lod = buildBakedLod(sources);
    // The leg pivot survives in the high level with its name and its mesh.
    const highLeg = lod.levels[0].object.getObjectByName("Leg_L");
    expect(highLeg).toBeTruthy();
    expect(countMeshes(highLeg!)).toBe(1);
  });
});

it("applies identical shadow and transition policy to overrides and baked assets", () => {
  const fallback = buildLod(buildSource());
  const baked = buildBakedLod({
    high: buildSource(),
    mid: buildSource(),
    low: buildSource(),
  });
  for (const lod of [fallback, baked]) {
    expect(
      lod.levels.map(({ distance, hysteresis }) => [distance, hysteresis])
    ).toEqual([
      [0, 0],
      [12, 0.08],
      [20, 0.08],
    ]);
    for (const { object } of lod.levels)
      object.traverse((child) => {
        if (child instanceof Mesh)
          expect(child.castShadow && child.receiveShadow).toBe(true);
      });
  }
});

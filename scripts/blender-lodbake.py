"""Bake a lower-detail LOD variant of a GLB model with Blender.

The runtime decimation path (`SimplifyModifier` in `src/render/graphics/lod.ts`) tears
holes into these low-poly hard-surface shells, so the mid/low LOD variants are
authored offline instead: weld the mesh (collapse duplicate vertices), then
apply a decimate modifier at the given ratio. The result is exported as a GLB
that keeps the original node names (including the root node the runtime looks
up by name), so the runtime can use it as a pre-baked LOD level.

Use the canonical full-detail GLB in public/assets/models as input, and
write the bakes under lod-mid and lod-low.

Usage (after `--`, Blender passes these to the script):
    Blender --background --python scripts/blender-lodbake.py -- \
        <in.glb> <out.glb> <ratio>   (mid = 0.5, low = 0.22; the player
         base is the exception: its 0.22 low level mangles the silhouette,
         so it bakes low at 0.35)

The script prints per-mesh boundary-edge counts (edges with a single face) so
a torn (non-watertight) bake is visible immediately: 0 means clean.
"""

import sys

import bmesh
import bpy


def bake(in_path, out_path, ratio, refine=None):
    """Apply optional model-specific contact corrections before mesh validation."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=in_path)

    # Weld duplicate vertices positionally (the source GLBs are unwelded, so
    # decimating them would tear). A tiny threshold catches float jitter.
    welded = 0
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0001)
        welded += 1
        bm.to_mesh(obj.data)
        bm.free()
    print(f"welded {welded} meshes")

    # Decimate each mesh with a modifier at the requested ratio.
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        mod = obj.modifiers.new(name="LODBake", type="DECIMATE")
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
        if refine is not None:
            refine(obj)

    # Report per-mesh boundary edges (0 = watertight shell).
    total_tris = 0
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        boundary = sum(1 for e in bm.edges if len(e.link_faces) == 1)
        tris = sum(len(f.verts) - 2 for f in bm.faces)
        total_tris += tris
        print(f"  {obj.name}: boundary={boundary} tris={tris}")
        bm.free()
    print(f"total tris: {total_tris}")

    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB")
    print(f"exported {out_path}")


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:]
    bake(args[0], args[1], float(args[2]))

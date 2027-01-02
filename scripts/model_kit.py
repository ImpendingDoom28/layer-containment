"""Shared Blender 4.2 hard-surface profiles. Dimensions use game axes, Y up, +Z forward."""

from math import cos, sin, tau

import bmesh
import bpy
from mathutils import Vector


COAT, FRAME, STEEL, GAP = "Coating", "Graphite", "Steel", "Recess"
# Linear headroom for local wear, metalness, roughness. The vertex colors
# below bring quiet panels back down to their intended linear reflectance.
FINISHES = {
    COAT: ((.195, .225, .265), .12, .70),
    FRAME: ((.37, .44, .50), .48, .46),
    STEEL: ((.62, .66, .65), .53, .36),
    GAP: ((.39, .47, .50), .28, .55),
}
PANEL_RGB = {
    COAT: (.055, .058, .065),
    FRAME: (.100, .136, .165),
    STEEL: (.39, .425, .42),
    GAP: (.031, .037, .044),
}
BEVEL = .035
GRAIN_PITCH = .14  # world units
GRAIN_AMPLITUDE = .035
JOINT_TINT = .70
PANEL_TINT = .93
WEAR_TINT = 1.


def finish(name, rgb, metallic, roughness, emission=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = True
    tree = mat.node_tree
    inputs = tree.nodes.get("Principled BSDF").inputs
    inputs["Base Color"].default_value = (*rgb, 1)
    inputs["Metallic"].default_value = metallic
    inputs["Roughness"].default_value = roughness
    if emission:
        inputs["Emission Color"].default_value = (*rgb, 1)
        inputs["Emission Strength"].default_value = emission
    return mat


def xyz(x, y, z):
    return Vector((x, -z, y))


def link(name, parent=None, location=(0, 0, 0), data=None):
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = xyz(*location)
    return obj


def clipped(width, height, cut):
    a, b = width / 2, height / 2
    assert 0 < cut < min(a, b)
    return [(-a+cut, -b), (a-cut, -b), (a, -b+cut), (a, b-cut),
            (a-cut, b), (-a+cut, b), (-a, b-cut), (-a, -b+cut)]


class Shells:
    """Collect closed lofts into a single mesh per pivot and finish."""

    def __init__(self, parent, scale):
        self.parent = parent
        self.scale = scale
        self.parts = {}

    def loft(self, mat, origin, axis, rings, wear=None, *, closed_profile=False):
        # Each section gives axial offset, 2D perimeter and a linear edge tint.
        # Wear keys select the strip between ring k and ring k+1.
        verts, faces, colors, bands = self.parts.setdefault(mat, ([], [], [], []))
        n = len(rings[0][1])
        start = len(verts)
        phase = tau * self.scale / GRAIN_PITCH
        for i, (depth, points, tint) in enumerate(rings):
            assert len(points) == n
            for j, (a, b) in enumerate(points):
                offset = {"x": (depth, a, b), "y": (b, depth, a), "z": (a, b, depth)}[axis]
                v = xyz(*origin) + xyz(*offset)
                verts.append(v)
                grain = GRAIN_AMPLITUDE * sin(phase * v.x) * cos(phase * (v.y + v.z))
                colors.append((tint, grain))
                if i:
                    k = start + (i-1)*n
                    p, q = k+j, k+(j+1) % n
                    faces.append((p, q, q+n, p+n))
                    bands.append((wear or {}).get(i-1, 0))
        if closed_profile:
            # Join the last inner ring to the first outer ring to seal
            # the walls of a through-bore without capping the bore itself.
            end = len(verts) - n
            for j in range(n):
                k = (j+1) % n
                faces.append((end+j, end+k, start+k, start+j))
                bands.append((wear or {}).get(len(rings)-1, 0))
        else:
            bands.extend((0, 0))
            faces.append(tuple(reversed(range(start, start+n))))
            faces.append(tuple(range(len(verts)-n, len(verts))))

    def plate(self, mat, origin, size, cut, edge=None, axis="y", taper=0, wear=.18):
        w, h, d = size
        a, b, length = {"x": (h, d, w), "y": (d, w, h), "z": (w, h, d)}[axis]
        r = length / 2
        e = edge if edge is not None else BEVEL * min(a, b)
        assert 0 <= e < r
        def section(z, inset, tint):
            return z, clipped(a-2*inset, b-2*inset, cut-inset*.48), tint
        rings = [section(-r, e, JOINT_TINT)]
        if e:
            rings.extend([section(-r+e, 0, PANEL_TINT), section(r-e, taper, WEAR_TINT)])
        rings.append(section(r, e+taper, PANEL_TINT))
        self.loft(mat, origin, axis, rings, {0: wear, 2: wear} if e else None)

    def lathe(self, mat, origin, axis, sides, profile, wear=None, *, closed_profile=False):
        unit = [(cos(tau*(j+.5)/sides), sin(tau*(j+.5)/sides)) for j in range(sides)]
        self.loft(mat, origin, axis, [
            (depth, [(a*r, b*r) for a, b in unit], tint)
            for depth, r, tint in profile
        ], wear, closed_profile=closed_profile)

    def build(self):
        for mat, (verts, faces, colors, bands) in self.parts.items():
            name = self.parent.name + "_" + mat
            mesh = bpy.data.meshes.new(name)
            mesh.from_pydata(verts, [], faces)
            bm = bmesh.new()
            bm.from_mesh(mesh)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            assert all(e.is_manifold for e in bm.edges), name
            bm.to_mesh(mesh)
            bm.free()
            # Corner color lets a chamfer catch light without painting a
            # gradient across the entire adjacent face. Flat normals already
            # split those corners on export.
            paint = mesh.color_attributes.new(name="Finish", type="BYTE_COLOR", domain="CORNER")
            for face, wear in zip(mesh.polygons, bands, strict=True):
                for i in face.loop_indices:
                    rgb = (1, 1, 1)
                    if mat in PANEL_RGB:
                        tint, grain = colors[mesh.loops[i].vertex_index]
                        mix = wear * (.85 + 4 * grain)
                        rgb = tuple(mix + (1-mix) * (tint+grain) * base / cap
                                    for base, cap in zip(PANEL_RGB[mat], FINISHES[mat][0]))
                    paint.data[i].color = (*rgb, 1)
            mesh.materials.append(bpy.data.materials[mat])
            link(name, self.parent, data=mesh)
            print(name, sum(len(f.vertices)-2 for f in mesh.polygons), "tris")

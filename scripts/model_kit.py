"""Shared Blender 4.2 hard-surface profiles. Dimensions use game axes, Y up, +Z forward."""

from math import cos, sin, tau

import bmesh
import bpy
from mathutils import Vector


COAT, FRAME, STEEL, GAP = "Coating", "Graphite", "Steel", "Recess"
# Linear base, metalness, roughness. Emission belongs to a separate finish.
FINISHES = {
    COAT: ((.055, .058, .065), .12, .70),
    FRAME: ((.130, .145, .160), .72, .38),
    STEEL: ((.230, .270, .280), .78, .30),
    GAP: ((.040, .043, .048), .20, .80),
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

    def loft(self, mat, origin, axis, rings):
        # Each section gives axial offset, 2D perimeter and a linear edge tint.
        verts, faces, colors = self.parts.setdefault(mat, ([], [], []))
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
                value = tint + grain if tint < 1 else 1
                colors.append((value, value, value, 1))
                if i:
                    k = start + (i-1)*n
                    p, q = k+j, k+(j+1) % n
                    faces.append((p, q, q+n, p+n))
        faces.append(tuple(reversed(range(start, start+n))))
        faces.append(tuple(range(len(verts)-n, len(verts))))

    def plate(self, mat, origin, size, cut, edge=None, axis="y", taper=0):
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
        self.loft(mat, origin, axis, rings)

    def lathe(self, mat, origin, axis, sides, profile):
        unit = [(cos(tau*(j+.5)/sides), sin(tau*(j+.5)/sides)) for j in range(sides)]
        self.loft(mat, origin, axis, [
            (depth, [(a*r, b*r) for a, b in unit], tint)
            for depth, r, tint in profile
        ])

    def build(self):
        for mat, (verts, faces, colors) in self.parts.items():
            name = self.parent.name + "_" + mat
            mesh = bpy.data.meshes.new(name)
            mesh.from_pydata(verts, [], faces)
            bm = bmesh.new()
            bm.from_mesh(mesh)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            assert all(e.is_manifold for e in bm.edges), name
            bm.to_mesh(mesh)
            bm.free()
            paint = mesh.color_attributes.new(name="Finish", type="BYTE_COLOR", domain="POINT")
            for point, color in zip(paint.data, colors):
                point.color = color
            mesh.materials.append(bpy.data.materials[mat])
            link(name, self.parent, data=mesh)
            print(name, sum(len(f.vertices)-2 for f in mesh.polygons), "tris")

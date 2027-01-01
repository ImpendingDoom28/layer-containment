import { BufferGeometry, Float32BufferAttribute, Sphere, Vector3 } from "three";

export type BurstKind = "spawn" | "death" | "sale" | "end";
export const PORTAL_FUNNEL_REFERENCE_SIZE = 0.4;

type Point = [number, number, number];
type Vertex = [Point, number, number];
const TRACE = 0;
const PANEL = 1;
const RESIDUE = 2;
const FLARE = 3;
const PORTAL_GRID = 4;

const polar = (angle: number, radius: number, y: number): Point => [
  Math.cos(angle) * radius,
  y,
  Math.sin(angle) * radius,
];

const createSilhouette = (kind: BurstKind) => {
  const positions: number[] = [];
  const uvs: number[] = [];
  const anchors: number[] = [];
  const parts: number[] = [];
  const add = (vertices: Vertex[], style: number, anchor: Point, phase = 0) => {
    for (const [point, u, v] of vertices) {
      positions.push(...point);
      uvs.push(u, v);
      anchors.push(...anchor);
      parts.push(style, phase);
    }
  };
  const quad = (
    a: Vertex,
    b: Vertex,
    c: Vertex,
    d: Vertex,
    style: number,
    anchor: Point,
    phase = 0
  ) => add([a, b, c, a, c, d], style, anchor, phase);
  const card = (
    points: [Point, Point, Point, Point],
    style: number,
    anchor: Point,
    phase = 0
  ) =>
    quad(
      [points[0], 0, 0],
      [points[1], 1, 0],
      [points[2], 1, 1],
      [points[3], 0, 1],
      style,
      anchor,
      phase
    );

  if (kind === "spawn") {
    // U wraps around the funnel. V runs from its throat to the mouth along +X.
    const sides = 16;
    const sections = 6;
    const vertex = (u: number, v: number): Vertex => {
      const angle = u * 2 * Math.PI - 0.38 * v;
      // The middle and mouth clear the fitted body's cross-section at rest.
      const radius = 0.50 + 0.18 * v ** 1.1;
      return [
        [-0.15 + 0.74 * v, Math.cos(angle) * radius, Math.sin(angle) * radius],
        u,
        v,
      ];
    };
    for (let side = 0; side < sides; side++) {
      const left = side / sides;
      const right = (side + 1) / sides;
      for (let section = 0; section < sections; section++) {
        const start = section / sections;
        const end = (section + 1) / sections;
        quad(
          vertex(left, start),
          vertex(right, start),
          vertex(right, end),
          vertex(left, end),
          PORTAL_GRID,
          [0, 0, 0]
        );
      }
    }
    card(
      [
        [-0.20, -0.44, -0.36],
        [0.66, -0.44, -0.36],
        [0.66, -0.44, 0.36],
        [-0.20, -0.44, 0.36],
      ],
      RESIDUE,
      [0, 0, 0]
    );
  }

  if (kind === "death") {
    // Short, jagged fracture jets in the plane of the hull. The debris batch
    // carries the longer trajectory and rotation after this hot center cools.
    const angles = [0.22, 1.04, 2.1, 2.65, 3.75, 4.46, 5.46];
    const lengths = [0.67, 0.36, 0.56, 0.31, 0.64, 0.39, 0.54];
    angles.forEach((angle, i) => {
      const length = lengths[i];
      const y = 0.18 + (i % 3) * 0.095;
      const a = polar(angle, 0.025, 0.25);
      const b = polar(angle - 0.15, length * 0.47, y);
      const c = polar(angle + 0.1, length, y + 0.065);
      const d = polar(angle + 0.22, length * 0.44, y + 0.045);
      card([a, b, c, d], FLARE, [0, 0.22, 0], i * 0.09);
    });
    card(
      [
        [-0.78, -0.085, -0.58],
        [0.78, -0.085, -0.58],
        [0.78, -0.085, 0.58],
        [-0.78, -0.085, 0.58],
      ],
      RESIDUE,
      [0, 0, 0]
    );
  }

  if (kind === "sale") {
    // Four chamfered sections fold off the former tower footprint.
    for (let i = 0; i < 4; i++) {
      const angle = 0.78 + (i * Math.PI) / 2;
      const at = (radial: number, lateral: number, y: number): Point => [
        Math.cos(angle) * radial - Math.sin(angle) * lateral,
        y,
        Math.sin(angle) * radial + Math.cos(angle) * lateral,
      ];
      const anchor = at(0.54, 0, 0.025);
      card(
        [
          at(0.28, -0.22, 0.01),
          at(0.28, 0.22, 0.01),
          at(0.69, 0.15, 0.065),
          at(0.69, -0.15, 0.065),
        ],
        PANEL,
        anchor,
        i * 0.12
      );
      card(
        [
          at(0.35, -0.013, 0.019),
          at(0.35, 0.013, 0.019),
          at(0.78, 0.018, 0.074),
          at(0.78, -0.018, 0.074),
        ],
        TRACE,
        anchor,
        i * 0.12
      );
      // Crossed pickup streak, visible from either side of the board.
      card(
        [
          at(0.0, -0.059, 0.05),
          at(0.0, 0.059, 0.05),
          at(0.0, 0.022, 1.08),
          at(0.0, -0.022, 1.08),
        ],
        FLARE,
        [0, 0, 0],
        i * 0.07
      );
    }
  }

  if (kind === "end") {
    // A raised, broken shield crown clears the HQ's foundation and reads
    // as a localized shear. The gaps are deliberately staggered in height.
    for (let i = 0; i < 5; i++) {
      const angle = 0.24 + (i * Math.PI * 2) / 5;
      const radius = [0.69, 0.73, 0.59, 0.68, 0.71][i];
      const low = [0.35, 0.42, 0.62, 0.36, 0.5][i];
      const high = [1.02, 0.85, 1.11, 0.95, 1.06][i];
      const anchor = polar(angle, radius, low);
      // Rotate the panel and its crack UVs 180° around the center of the face.
      const a = polar(angle + 0.39, radius, high);
      const b = polar(angle - 0.42, radius, high - 0.11);
      const c = polar(angle - 0.26, radius - 0.07, low);
      const d = polar(angle + 0.25, radius - 0.06, low + 0.08);
      card([a, b, c, d], PANEL, anchor, i * 0.13);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("anchor", new Float32BufferAttribute(anchors, 3));
  geometry.setAttribute("part", new Float32BufferAttribute(parts, 2));
  // Cover the widest shader-displaced pose, including the ground residue.
  geometry.boundingSphere = new Sphere(new Vector3(0, 0.35, 0), 1.85);
  return geometry;
};

export const BURST_SILHOUETTES = {
  spawn: createSilhouette("spawn"),
  death: createSilhouette("death"),
  sale: createSilhouette("sale"),
  end: createSilhouette("end"),
};

import { BufferGeometry, Float32BufferAttribute, PlaneGeometry } from "three";

// Cross-sections run from the inner lip over the bevel to the outer wall.
// Bake all plates, light guides and rank keys into one immutable draw.
type Section = [radius: number, depth: number, finish: number][];
type Point = [number, number, number];
const buildRim = () => {
  const positions: number[] = [];
  const parts: number[] = [];
  const graphite = 0.22;
  const steel = 0.52;
  const light = 1;
  const key = 2;

  const sweep = (
    angle: number,
    halfSpan: number,
    steps: number,
    section: Section,
    tier = 0
  ) => {
    const point = (i: number, j: number): Point => {
      const a = angle + halfSpan * ((2 * i) / steps - 1);
      const [r, z] = section[j];
      return [Math.sin(a) * r, Math.cos(a) * r, z];
    };
    const face = (a: Point, b: Point, c: Point, finish: number) => {
      positions.push(...a, ...b, ...c);
      for (let i = 0; i < 3; i++) parts.push(angle, finish, tier);
    };
    for (let j = 0; j < section.length; j++) {
      const next = (j + 1) % section.length;
      const finish = section[j][2];
      for (let i = 0; i < steps; i++) {
        const a = point(i, j),
          b = point(i + 1, j);
        const c = point(i + 1, next),
          d = point(i, next);
        face(a, b, c, finish);
        face(a, c, d, finish);
      }
      if (j > 0 && next > 0) {
        face(point(0, 0), point(0, j), point(0, next), graphite);
        face(point(steps, 0), point(steps, next), point(steps, j), graphite);
      }
    }
  };

  for (let i = -4; i <= 4; i++) {
    const angle = (i * Math.PI) / 5;
    const shoulder = Math.abs(i) === 2 || Math.abs(i) === 4;
    const r = shoulder ? 0.548 : 0.508;
    const z = shoulder ? 0.13 : 0.092;
    sweep(angle, 0.29, 3, [
      [0.407, -z + 0.025, light],
      [0.407, z - 0.025, steel],
      [0.43, z, graphite],
      [r - 0.022, z, steel],
      [r, z - 0.023, 0.14],
      [r, -z + 0.023, steel],
      [r - 0.022, -z, graphite],
      [0.43, -z, steel],
    ]);
    sweep(angle, 0.24, 3, [
      [r - 0.004, -0.023, light],
      [r + 0.004, -0.023, light],
      [r + 0.004, 0.023, light],
      [r - 0.004, 0.023, graphite],
    ]);
    if (shoulder) {
      for (const side of [-1, 1]) {
        const d = z * side;
        sweep(angle, 0.184, 2, [
          [0.46, d, steel],
          [0.474, d + 0.016 * side, light],
          [0.496, d + 0.016 * side, graphite],
          [0.51, d, graphite],
        ]);
      }
    }
  }
  // The two bottom shoes telescope to the road as the preview size changes.
  for (const side of [-1, 1]) {
    sweep(
      side * 2.48,
      0.17,
      1,
      [
        [0.38, -0.14, graphite],
        [0.38, 0.14, steel],
        [0.44, 0.18, graphite],
        [0.59, 0.18, graphite],
        [0.59, -0.18, graphite],
        [0.44, -0.18, steel],
      ],
      -1
    );
  }
  // Project from both faces of the crown, so the count survives a reverse view.
  for (let rank = 1; rank <= 3; rank++) {
    sweep(
      (rank - 2) * 0.27,
      0.084,
      1,
      [
        [0.475, -0.14, graphite],
        [0.475, 0.14, key],
        [0.61, 0.106, steel],
        [0.64, 0.072, key],
        [0.64, -0.072, steel],
        [0.61, -0.106, key],
      ],
      rank
    );
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("part", new Float32BufferAttribute(parts, 3));
  geometry.computeVertexNormals();
  return geometry;
};

export const PORTAL_RIM = buildRim();
export const PORTAL_FIELD = new PlaneGeometry(1, 1);

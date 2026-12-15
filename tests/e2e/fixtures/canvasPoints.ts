export type CanvasPoint = {
  x: number;
  y: number;
};

// These points are calibrated for the fixed 1280x720 Playwright viewport and
// the default level (level_1) under the fixed top-down camera (a ~65° pitch,
// the board centered in frame). They sit on open land on the left of the
// field (the level_1 path runs through the centre and the water is on the
// right, so the centre/right-side points land on non-buildable tiles). Tests
// try them in order until a tower is successfully placed.
export const gamePlacementPoints: CanvasPoint[] = [
  { x: 480, y: 269 },
  { x: 510, y: 269 },
  { x: 480, y: 240 },
  { x: 540, y: 269 },
  { x: 480, y: 294 },
  { x: 510, y: 294 },
  { x: 450, y: 269 },
  { x: 510, y: 240 },
  { x: 480, y: 320 },
  { x: 540, y: 294 },
];

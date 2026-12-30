import { Quaternion } from "three";

// The planet's live orientation (tilt + spin), written by `PlanetSpin` every
// frame and read by `MainMenuCamera`: the board rides the planet's turn, so
// the camera places itself from this rotation instead of re-deriving the tilt
// — the camera flies to the rotating planet, and the board it aims at moves
// with it (see `MainMenuCamera`). A plain mutable holder rather than a store:
// per-frame values must never trigger React re-renders.
export const planetSpinRotation = new Quaternion();
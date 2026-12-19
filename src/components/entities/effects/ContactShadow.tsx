import { FC, memo, useMemo } from "react";
import {
  CanvasTexture,
  CircleGeometry,
  MeshBasicMaterial,
  NormalBlending,
  type Texture,
} from "three";

// One soft radial-gradient texture shared by every contact shadow: a dark
// core fading to transparent at the rim, so the decal reads as ambient
// occlusion pooling under the unit instead of a hard disc.
let contactShadowTexture: Texture | null = null;

const getContactShadowTexture = (): Texture => {
  if (contactShadowTexture) return contactShadowTexture;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2
  );
  gradient.addColorStop(0, "rgba(0, 0, 0, 0.55)");
  gradient.addColorStop(0.55, "rgba(0, 0, 0, 0.32)");
  gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  contactShadowTexture = new CanvasTexture(canvas);
  return contactShadowTexture;
};

// One shared geometry + material: the decal never varies per unit beyond its
// scale, so every instance references the same buffers (the R3F rule: share
// geometries and materials).
let contactShadowGeometry: CircleGeometry | null = null;
let contactShadowMaterial: MeshBasicMaterial | null = null;

const getContactShadowGeometry = (): CircleGeometry => {
  if (!contactShadowGeometry) {
    contactShadowGeometry = new CircleGeometry(1, 24);
  }
  return contactShadowGeometry;
};

const getContactShadowMaterial = (): MeshBasicMaterial => {
  if (!contactShadowMaterial) {
    contactShadowMaterial = new MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      // The decal lies on the surface, so it must not occlude the tile/path
      // under it; it only darkens what is drawn beneath its own alpha.
      blending: NormalBlending,
    });
  }
  return contactShadowMaterial;
};

type ContactShadowProps = {
  /** World-space radius of the soft decal (the unit's footprint). */
  radius: number;
  /** Local offset from the group's origin (the surface plane). */
  position?: [number, number, number];
};

// The default offset is a fixed tuple: a `number[]` default would not satisfy
// the mesh's `position` prop type.
const DEFAULT_POSITION: [number, number, number] = [0, 0, 0];

/**
 * A soft contact-shadow decal that grounds a unit on the planet surface: a
 * radial-gradient disc drawn just above the tile, darkening the regolith
 * under the unit so it sits *in* the surface instead of hovering over it.
 * Shared geometry/material/texture across every instance (the disc never
 * varies beyond its scale); the mesh only writes color, never depth, so it
 * can't z-fight with the tile or the path strips.
 */
export const ContactShadow: FC<ContactShadowProps> = memo(
  ({ radius, position = DEFAULT_POSITION }) => {
    const geometry = useMemo(() => getContactShadowGeometry(), []);
    const material = useMemo(() => getContactShadowMaterial(), []);
    return (
      <mesh
        geometry={geometry}
        material={material}
        position={position}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={radius}
        renderOrder={1}
      />
    );
  }
);

ContactShadow.displayName = "ContactShadow";
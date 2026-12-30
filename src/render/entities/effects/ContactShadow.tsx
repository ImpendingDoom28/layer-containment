import { FC, memo, useMemo } from "react";
import {
  CanvasTexture,
  CircleGeometry,
  MeshBasicMaterial,
  NormalBlending,
  type Texture,
} from "three";

// One shared soft radial-gradient texture.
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

// One shared geometry + material.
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
      // The decal must not occlude the tile/path under it.
      blending: NormalBlending,
    });
  }
  return contactShadowMaterial;
};

type ContactShadowProps = {
  /** World-space radius of the soft decal. */
  radius: number;
  /** Local offset from the group's origin. */
  position?: [number, number, number];
};

// A `number[]` default would not satisfy the mesh's `position` prop type.
const DEFAULT_POSITION: [number, number, number] = [0, 0, 0];

/** A soft contact-shadow decal grounding a unit on the surface; shared
 * geometry/material/texture, writes color but never depth (no z-fighting). */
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

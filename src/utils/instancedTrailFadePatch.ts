import type { WebGLProgramParametersWithUniforms } from "three";

/**
 * Per-instance trail fade for instanced spheres: fades from full brightness at
 * the local +Y tip (head) to transparent at the -Y tip (tail). The trail
 * geometry is a radius-0.5 sphere, so `position.y` is in [-0.5, 0.5]:
 * fade = 0.5 + y is 0 at the tail and 1 at the head.
 */

const TRAIL_FADE_VARYING = "vTrailFade";
const TRAIL_FADE_MARKER = "varying float " + TRAIL_FADE_VARYING + ";";

export const patchInstancedTrailFade = (
  shader: WebGLProgramParametersWithUniforms
): void => {
  if (shader.vertexShader.includes(TRAIL_FADE_MARKER)) {
    return;
  }

  shader.vertexShader =
    TRAIL_FADE_MARKER + "\n" +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\n" + TRAIL_FADE_VARYING + " = position.y;"
    );

  shader.fragmentShader =
    TRAIL_FADE_MARKER + "\n" +
    shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      "#include <emissivemap_fragment>\n" +
        "float trailFade = clamp( 0.5 + " +
        TRAIL_FADE_VARYING +
        ", 0.0, 1.0 );\n" +
        "diffuseColor.a *= trailFade;\n" +
        "totalEmissiveRadiance *= trailFade;"
    );
};

import { Color, DoubleSide, ShaderMaterial } from "three";

import { transparentEffectProps } from "./primitives/emissiveMaterial";

export const DEFAULT_PORTAL_COLOR = new Color().setRGB(0.0224, 1, 0.232);

const output = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

const common = /* glsl */ `
  uniform float uTime;
  uniform float uTier;
  uniform float uRise;
  uniform float uDetail;
  uniform float uFloor;
  uniform vec3 uColor;
  vec3 energyColor() { return uColor * 1.25; }
  const vec3 ember = vec3(2.7, 0.45, 0.028);
  float fall(float a, float b, float x) { return 1.0 - smoothstep(a, b, x); }
`;

const rimVertex = /* glsl */ `
  ${common}
  attribute vec3 part;
  varying vec3 vColor;
  varying float vClearance;
  void main() {
    float a = part.x;
    float lock = smoothstep(0.05, 0.89 - 0.11 * abs(a), uRise);
    vec3 p = position;
    if (part.z < 0.0 && length(p.xy) > 0.56) p.y = uFloor;
    if (part.z > 0.0) {
      float turn = (uTier - 3.0) * 0.135;
      p.xy = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * p.xy;
    }
    p.xy += vec2(sin(a), cos(a)) * (1.0 - lock) * 0.21;
    p.z += sin(7.0 * a + 1.1) * 0.24 * (1.0 - lock);
    vClearance = p.y - uFloor;
    if (part.z > uTier) p = vec3(0.);
    vec3 n = normalize(normalMatrix * normal);
    float light = abs(dot(n, normalize(vec3(0.28, 0.84, 0.45))));
    float edge = pow(1.0 - min(abs(n.z), 1.0), 3.0);
    vec3 metal = part.y * (0.055 + 0.55 * light * light + 0.16 * edge)
      * vec3(0.53, 0.71, 0.86);
    float heat = fall(0.14, 0.93, uRise);
    float accent = uTier / 3.0 * smoothstep(0.48, 0.52, length(position.xy));
    vec3 guide = mix(energyColor(), ember, max(heat, accent));
    vColor = part.y < 1.0 ? metal + heat * ember * (0.012 + 0.16 * part.y)
      : (part.y > 1.5 ? ember * 1.12 : guide * (length(position.xy) < 0.42 ? 0.38 : 1.0));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const fieldVertex = /* glsl */ `
  varying vec2 vPoint;
  varying vec2 vView;
  void main() {
    vPoint = position.xy * 2.0;
    vec3 eye = -modelViewMatrix[3].xyz;
    vView = (normalize(eye) * mat3(modelViewMatrix)).xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const aperture = /* glsl */ `
  ${common}
  varying vec2 vPoint;
  varying vec2 vView;
  void main() {
    vec2 p = vPoint / 0.84;
    float r = length(p);
    if (r > 1.13 || p.y * 0.42 < uFloor) discard;
    // Parallax falls to zero at the lip. Bend the outgoing grid back into
    // the throat, contracting the spacing toward its vanishing point.
    vec2 q = p - 0.38 * vView * max(0., 1.0 - r * r);
    float d = max(length(q), 0.005);
    float a = atan(q.y, q.x);
    float depth = -log(d);
    float t = uTime * 0.86;
    float phase = a + 0.58 * depth;
    float eddy = sin(3.0 * phase - t + sin(5.0 * d + t));
    float current = 0.5 + 0.5 * sin(depth * 9.0 - t * 2.3 + 2.1 * eddy);
    float lines = 0.0;
    if (uDetail < 1.5) {
      float ribs = uDetail < 0.5 ? 14.0 : 12.0;
      vec2 grid = vec2(phase * ribs / 6.2831853, depth * 3.5 - t);
      vec2 w = clamp(fwidth(grid), 0.012, 0.5);
      vec2 wire = 1.0 - smoothstep(vec2(0.015), 0.036 + w, abs(fract(grid + 0.5) - 0.5));
      lines = max(wire.x, wire.y) * smoothstep(0.22, 0.84, d);
    }
    float rim = fall(0.015, 0.075, abs(r - 0.93));
    float veil = pow(min(r, 1.), 3.) * (0.18 + 0.29 * current);
    float band = fall(0.0, 0.055, abs(r - 0.79 - 0.075 * eddy));
    float heat = fall(0.16, 0.85, uRise);
    vec3 tint = mix(energyColor(), ember, heat);
    vec3 col = vec3(0.002, 0.014, 0.026) + tint *
      (veil + 0.14 * lines + 0.24 * band * current + 1.22 * rim);
    col += vec3(0.46) * rim + vec3(0.0, 0.08, 0.13) * current * min(1., d);
    float density = gl_FrontFacing ? 0.94 : 0.40;
    gl_FragColor = vec4(col, mix(density, 1.0, rim) * fall(0.99, 1.12, r));
    ${output}
  }
`;

const contact = /* glsl */ `
  ${common}
  varying vec2 vPoint;
  void main() {
    vec2 p = vPoint;
    float r = length(p * vec2(0.94, 1.5));
    float heat = fall(0.22, 1.0, uRise);
    float shade = fall(0.15, 0.83, r);
    float pool = fall(0.0, 0.6, r);
    float seam = abs(p.x) - (0.22 + p.y * 0.1);
    float rail = fall(0.005, 0.034, abs(seam)) * fall(0.04, 0.49, abs(p.y));
    vec3 c = mix(energyColor(), ember, heat);
    gl_FragColor = vec4(c * (0.12 * pool + 0.68 * rail + heat * pool), shade * 0.68);
    ${output}
  }
`;

export const createPortalMaterials = () => {
  const uniforms = {
    uColor: { value: DEFAULT_PORTAL_COLOR.clone() },
    uTime: { value: 0 },
    uTier: { value: 0 },
    uRise: { value: 1 },
    uDetail: { value: 0 },
    uFloor: { value: -0.42 },
  };
  const rim = new ShaderMaterial({
    uniforms,
    vertexShader: rimVertex,
    fragmentShader: `varying vec3 vColor;
      varying float vClearance;
      void main() {
        if (vClearance < -0.001) discard;
        gl_FragColor = vec4(vColor, 1.);
        ${output}
      }`,
    side: DoubleSide,
  });
  const field = (fragmentShader: string) =>
    new ShaderMaterial({
      ...transparentEffectProps(1),
      uniforms,
      vertexShader: fieldVertex,
      fragmentShader,
      side: DoubleSide,
      forceSinglePass: true,
    });
  return { uniforms, rim, aperture: field(aperture), contact: field(contact) };
};

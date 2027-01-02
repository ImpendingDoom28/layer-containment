const noise = /* glsl */ `
  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float grain(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1,0)), f.x),
               mix(hash(i + vec2(0,1)), hash(i + 1.), f.x), f.y);
  }
  float fall(float a, float b, float x) { return 1.0 - smoothstep(a, b, x); }
`;

const output = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

export const rockVertex = /* glsl */ `
  varying vec3 vPoint;
  varying vec3 vNormal;
  void main() {
    vPoint = position;
    vNormal = normal;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }
`;

export const rockFragment = /* glsl */ `
  ${noise}
  uniform vec3 uLeading;
  uniform float uImpact;
  varying vec3 vPoint;
  varying vec3 vNormal;
  void main() {
    vec3 p = vPoint;
    float face = dot(normalize(p), uLeading);
    vec2 rock = (p.xy + p.z * vec2(0.53, 0.8)) * 4.1;
    float n = grain(rock) + 0.24 * grain(rock * 3.0);
    float fracture = abs(n - 0.61 + 0.16 * sin(p.z * 9.));
    float crack = fall(0.0, 0.045, fracture);
    float light = dot(vNormal, uLeading) * 0.5 + 0.5;
    float heat = smoothstep(0.41, 1.08, face + 0.41 * (n - 0.48) + uImpact);
    float melt = heat + (0.18 + 0.68 * light) * crack + 0.17 * fall(0., 0.13, fracture);
    vec3 stone = vec3(0.094, 0.072, 0.066) * (0.23 + light * light * 2.1 + n * 0.36);
    vec3 lava = vec3(2.9, 0.22, 0.016) * melt * melt
              + vec3(2.1, 1.8, 0.7) * smoothstep(0.72, 1.21, melt);
    gl_FragColor = vec4(stone + lava, 1.);
    ${output}
  }
`;

// Face the ribbon toward the camera without losing its world-space flight axis.
export const wakeVertex = /* glsl */ `
  uniform vec3 uIncoming;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 axis = mat3(modelViewMatrix) * uIncoming;
    vec3 head = modelViewMatrix[3].xyz;
    vec3 across = normalize(cross(axis, head) + vec3(0.00001));
    vec3 p = head + axis * (uv.y * 5.7 - 0.46)
           + across * (uv.x - 0.5) * 2.28;
    gl_Position = projectionMatrix * vec4(p, 1.);
  }
`;

export const wakeFragment = /* glsl */ `
  ${noise}
  uniform float uTime;
  uniform float uImpact;
  uniform float uDetail;
  varying vec2 vUv;
  void main() {
    float x = vUv.x * 2. - 1., y = vUv.y;
    vec2 flow = vec2(x * 4., y * 5. - uTime * 5.8);
    float n = grain(flow);
    if (uDetail < 1.5) n += 0.33 * grain(flow * vec2(3.6, 2.4));
    float r = abs(x + (n - 0.6) * 0.23 * y);
    float taper = (0.68 - 0.50 * y) * smoothstep(0., 0.1, y + 0.038);
    float flame = fall(0.01, taper + 0.2, r + (0.5 - n) * 0.34);
    float streak = fall(0., 0.065, abs(r - taper * 0.68 + 0.12 * n));
    float fade = fall(0.11, 1., y) * smoothstep(0., 0.09, y) * fall(0., 0.32, uImpact);
    vec3 c = vec3(1.55, 0.22, 0.022) * (flame + streak * n)
           + vec3(1.4, 0.86, 0.27) * flame * flame * fall(0.12, 0.79, y);
    gl_FragColor = vec4(c, fade * (0.61 + 0.42 * n));
    ${output}
  }
`;

export const impactFragment = /* glsl */ `
  ${noise}
  uniform float uImpact;
  uniform float uDetail;
  uniform float uReduced;
  uniform vec3 uIncoming;
  varying vec2 vUv;
  void main() {
    vec2 p = (vUv - 0.5) * 2.;
    float t = uImpact;
    float spread = 1.0 - pow(1.0 - t, 3.);
    float r = length(p);
    float n = grain(p * 7.);
    float fine = uDetail > 1.5 ? 0.5 : grain(p * 28.);
    float front = length(p + vec2(uIncoming.x, -uIncoming.z) * spread * 0.09)
                  + n * 0.13 + fine * 0.05;
    float plume = fall(0., 0.225, abs(front - 0.83 * spread - 0.09))
                * (0.12 + n * 0.67 + fine * 0.35) * (1. - uReduced);
    float soot = fall(0.07, 0.51, r + (n - 0.5) * 0.16);
    float a = atan(p.y, p.x) * 1.43239;
    float split = abs(fract(a + n * 0.71 + fine * 0.31) - 0.5);
    float seam = fall(0.012, 0.065, split) * fall(0.21, 0.58, r + n * 0.16)
                 * smoothstep(0.035, 0.135, r);
    float spark = fall(0.0, 0.38, r) * fall(0.0, 0.61, t);
    float heat = seam * 0.88 + spark + 0.38 * fall(0., 0.11, r);
    vec3 dust = mix(vec3(0.41, 0.30, 0.24), vec3(0.125, 0.112, 0.108), t);
    vec3 col = mix(vec3(0.023, 0.013, 0.011), dust, plume)
             + vec3(3.8, 0.53, 0.033) * heat;
    float alpha = max(plume, soot * 0.83 + seam) * fall(0.35, 1., t)
                * fall(0.89, 1., r) * (1. - 0.57 * uReduced);
    gl_FragColor = vec4(col, min(alpha, 1.) * fall(0.62, 1.0, t));
    ${output}
  }
`;

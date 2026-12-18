/**
 * Cheap screen-space "speed" effect: radial blur toward the screen centre +
 * a vignette and a slight chromatic split at the edges. `strength` 0..1 is
 * driven by the game (e.g. car speed and boost).
 */
export const SpeedBlurShader = {
  name: 'SpeedBlurShader',
  uniforms: {
    tDiffuse: { value: null },
    strength: { value: 0 },
    center: { value: [0.5, 0.45] },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float strength;
    uniform vec2 center;
    varying vec2 vUv;
    void main() {
      vec2 dir = vUv - center;
      float dist = length(dir);
      // Only blur the edges: the middle of the screen stays sharp.
      float amount = strength * smoothstep(0.15, 0.75, dist) * 0.06;
      vec4 col = vec4(0.0);
      const int SAMPLES = 8;
      for (int i = 0; i < SAMPLES; i++) {
        float t = float(i) / float(SAMPLES - 1);
        vec2 uv = vUv - dir * amount * t;
        col.r += texture2D(tDiffuse, uv + dir * amount * 0.08).r;
        col.g += texture2D(tDiffuse, uv).g;
        col.b += texture2D(tDiffuse, uv - dir * amount * 0.08).b;
      }
      col /= float(SAMPLES);
      float vig = smoothstep(0.95, 0.35, dist * (1.0 + strength * 0.35));
      gl_FragColor = vec4(col.rgb * mix(1.0, vig, 0.55), 1.0);
    }`,
};

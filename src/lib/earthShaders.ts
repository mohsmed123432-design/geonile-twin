import * as THREE from 'three';
import type { EarthTextureBundle } from './proceduralEarth';

export type VisionMode = 'TRUE_COLOR' | 'NIGHT_VISION' | 'TACTICAL_SAR';

const EARTH_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const EARTH_FRAG = /* glsl */ `
  uniform sampler2D uDayMap;
  uniform sampler2D uNightMap;
  uniform sampler2D uBumpMap;
  uniform sampler2D uWaterMap;
  uniform vec3 uSunDir;
  uniform int uVisionMode;
  uniform float uTime;

  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 L = normalize(uSunDir);
    vec3 V = normalize(cameraPosition - vWorldPos);

    float ndotl = dot(N, L);
    float dayMix = smoothstep(-0.14, 0.22, ndotl);
    float twilight = exp(-pow((ndotl + 0.02) / 0.14, 2.0));

    vec3 dayCol = texture2D(uDayMap, vUv).rgb;
    vec3 nightCol = texture2D(uNightMap, vUv).rgb;
    float bump = texture2D(uBumpMap, vUv).r;
    float water = texture2D(uWaterMap, vUv).r;

    // Specular ocean glint
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 48.0) * water * 0.48 * dayMix;

    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);

    if (uVisionMode == 1) {
      // NIGHT VISION (NVG Green Phosphor + Thermal City Glow)
      float lum = dot(dayCol, vec3(0.299, 0.587, 0.114));
      float cityLum = dot(nightCol, vec3(0.5, 0.4, 0.1));
      float scan = 0.92 + 0.08 * sin(vUv.y * 420.0 + uTime * 3.0);
      float base = (0.14 + lum * (0.45 + 0.45 * dayMix) + cityLum * 1.65) * scan;
      vec3 nvg = vec3(0.06, 0.95, 0.38) * base + vec3(0.6, 1.0, 0.75) * cityLum * 0.85;
      nvg += vec3(0.08, 0.85, 0.42) * fresnel * 0.35;
      gl_FragColor = vec4(nvg, 1.0);
      return;
    }

    if (uVisionMode == 2) {
      // TACTICAL SAR MODE (Radar Backscatter Relief + Urban Corner Reflectors + Grid)
      float bx = texture2D(uBumpMap, vUv + vec2(0.0015, 0.0)).r;
      float by = texture2D(uBumpMap, vUv + vec2(0.0, 0.0015)).r;
      float slope = abs(bx - bump) * 18.0 + abs(by - bump) * 14.0;
      float landMask = 1.0 - smoothstep(0.2, 0.7, water);
      float backscatter = (0.09 + bump * 0.32 + slope * 0.85) * landMask + water * 0.035;
      float cityRadar = dot(nightCol, vec3(0.6, 0.3, 0.1));

      // Subtle tactical lat/lon grid overlay
      float gx = smoothstep(0.985, 1.0, abs(cos(vUv.x * 3.14159265 * 24.0)));
      float gy = smoothstep(0.985, 1.0, abs(cos(vUv.y * 3.14159265 * 12.0)));
      float grid = max(gx, gy) * 0.14;

      vec3 sarCol = vec3(0.55, 0.78, 0.92) * backscatter;
      sarCol += vec3(1.0, 0.38, 0.48) * cityRadar * 1.45;
      sarCol += vec3(0.18, 0.72, 0.95) * (grid + fresnel * 0.45);
      gl_FragColor = vec4(sarCol, 1.0);
      return;
    }

    // TRUE COLOR DAY / NIGHT TERMINATOR
    vec3 litDay = dayCol * (0.06 + max(ndotl, 0.0) * 1.18) + vec3(0.55, 0.74, 1.0) * spec;
    litDay += vec3(0.95, 0.44, 0.18) * twilight * 0.15;

    vec3 litNight = dayCol * 0.032 + nightCol * (1.0 - dayMix) * 1.65;
    vec3 rim = vec3(0.2, 0.58, 1.0) * fresnel * (0.3 + 0.55 * smoothstep(-0.25, 0.4, ndotl));

    vec3 finalCol = mix(litNight, litDay, dayMix) + rim;
    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

const ATMO_VERT = /* glsl */ `
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ATMO_FRAG = /* glsl */ `
  uniform vec3 uSunDir;
  uniform int uVisionMode;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float rim = pow(1.0 - max(dot(-N, V), 0.0), 3.3);
    float sunSide = smoothstep(-0.35, 0.55, dot(N, normalize(uSunDir)));
    float alpha = rim * (0.24 + 0.68 * sunSide) * 0.85;

    vec3 col = vec3(0.22, 0.62, 1.0);
    if (uVisionMode == 1) col = vec3(0.12, 0.92, 0.45);
    if (uVisionMode == 2) col = vec3(0.25, 0.75, 0.98);

    gl_FragColor = vec4(col, alpha);
  }
`;

export function createEarthMaterial(textures: EarthTextureBundle): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: EARTH_VERT,
    fragmentShader: EARTH_FRAG,
    uniforms: {
      uDayMap: { value: textures.dayMap },
      uNightMap: { value: textures.nightMap },
      uBumpMap: { value: textures.bumpMap },
      uWaterMap: { value: textures.waterMap },
      uSunDir: { value: new THREE.Vector3(1, 0.3, 0.5).normalize() },
      uVisionMode: { value: 0 },
      uTime: { value: 0 },
    },
  });
}

export function createAtmosphereMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: ATMO_VERT,
    fragmentShader: ATMO_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(1, 0.3, 0.5).normalize() },
      uVisionMode: { value: 0 },
    },
  });
}

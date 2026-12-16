import { Color, DoubleSide, ShaderMaterial, Vector3 } from "three";
import { PALETTE } from "./palette.js";

const CLAY_VERTEX_SHADER = /* glsl */ `
varying vec3 vNormalWorld;
varying vec3 vWorldPos;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  vNormalWorld = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const CLAY_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uAlbedo;
uniform float uWrap;
uniform vec3 uLightDir;
uniform vec3 uLightColor;
uniform vec3 uAmbientColor;

varying vec3 vNormalWorld;
varying vec3 vWorldPos;

void main() {
  vec3 normal = normalize(vNormalWorld);
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float ndotl = dot(normal, normalize(uLightDir));
  float wrapped = clamp((ndotl + uWrap) / (1.0 + uWrap), 0.0, 1.0);
  float broad = smoothstep(0.15, 0.85, wrapped);
  float crest = smoothstep(0.72, 0.95, wrapped);
  float rim = pow(1.0 - clamp(dot(normal, viewDir), 0.0, 1.0), 2.4);

  vec3 diffuse = uAlbedo * (
    uAmbientColor * 0.45 +
    uLightColor * (0.15 + broad * 0.50 + crest * 0.18 + rim * 0.18)
  );
  gl_FragColor = vec4(diffuse, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const WATER_VERTEX_SHADER = /* glsl */ `
varying vec2 vCoast;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vCoast = worldPos.xz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const WATER_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform float uTime;

varying vec2 vCoast;

void main() {
  float x = vCoast.x;
  float drift = uTime * 0.86;
  float shore = 13.0 + 0.10 * sin(x * 2.36) + 0.037 * cos(x * 5.46);
  float depth = vCoast.y - shore - 0.058 * sin(drift + x * 1.47);
  if (depth < 0.0) {
    discard;
  }

  float swell = 0.5 + 0.5 * sin(depth * 7.5 + drift * 1.6 + 0.9 * sin(2.7 * x));
  float pool = 1.0 - smoothstep(0.02, 3.7, depth + 0.2 * sin(2.3 * x + drift));
  vec3 lagoon = mix(uDeep, uShallow * vec3(0.64, 1.0, 0.88), pool * (0.48 + 0.11 * swell));
  float foam = 1.0 - smoothstep(0.052, 0.088, depth - 0.021 * sin(x * 9.0 - drift));
  float curl = (1.0 - smoothstep(0.017, 0.042, abs(depth - 0.29 - 0.046 * swell)))
    * smoothstep(-0.1, 0.5, sin(4.5 * x + drift));
  float ripple = cos(23.0 * vCoast.y + drift * 2.7 + 1.3 * sin(x * 2.2 + depth * 1.8));
  float flecks = smoothstep(0.86, 1.0, ripple) * smoothstep(0.68, 0.98, sin(x * 4.0 + depth * 5.0 + drift));

  vec3 albedo = mix(lagoon, vec3(0.61, 0.85, 0.78), max(foam, max(0.5 * curl, 0.26 * flecks)));
  gl_FragColor = vec4(albedo * 1.05, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function sunDirectionFromGodotDegrees(rxDeg: number, ryDeg: number): Vector3 {
  const rx = (rxDeg * Math.PI) / 180;
  const ry = (ryDeg * Math.PI) / 180;
  // Godot DirectionalLight shines along its -Z forward axis; direction *towards* light is +Z rotated.
  const dir = new Vector3(0, 0, 1);
  dir.applyAxisAngle(new Vector3(1, 0, 0), rx);
  dir.applyAxisAngle(new Vector3(0, 1, 0), ry);
  return dir.normalize();
}

const DEFAULT_SUN_DIR = sunDirectionFromGodotDegrees(-48, -26);

export function createClayMaterial(colorHex: string, wrap = 0.55): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: CLAY_VERTEX_SHADER,
    fragmentShader: CLAY_FRAGMENT_SHADER,
    uniforms: {
      uAlbedo: { value: new Color(colorHex) },
      uWrap: { value: wrap },
      uLightDir: { value: DEFAULT_SUN_DIR.clone() },
      uLightColor: { value: new Color("#FFF3DA").multiplyScalar(1.25) },
      uAmbientColor: { value: new Color("#E2EBFF") },
    },
  });
}

export function setClayColor(material: ShaderMaterial, colorHex: string): void {
  const uniform = material.uniforms["uAlbedo"];
  if (uniform !== undefined && uniform.value instanceof Color) {
    uniform.value.set(colorHex);
  }
}

export function createWaterMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: WATER_VERTEX_SHADER,
    fragmentShader: WATER_FRAGMENT_SHADER,
    side: DoubleSide,
    uniforms: {
      uDeep: { value: new Color(PALETTE.seaDeep) },
      uShallow: { value: new Color(PALETTE.seaShallow) },
      uTime: { value: 0 },
    },
  });
}

export function setWaterTime(material: ShaderMaterial, seconds: number): void {
  const uniform = material.uniforms["uTime"];
  if (uniform !== undefined && typeof uniform.value === "number") {
    uniform.value = seconds;
  }
}

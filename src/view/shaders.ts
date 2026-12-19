import {
  Color,
  DoubleSide,
  Mesh,
  MeshStandardMaterial,
  ShaderMaterial,
  Vector3,
  type MeshStandardMaterialParameters,
  type Object3D,
} from "three";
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
uniform float uAmbientScale;
uniform float uLightScale;
uniform vec3 uLightTint;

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
    uAmbientColor * 0.45 * uAmbientScale +
    uLightColor * uLightTint * uLightScale * (0.15 + broad * 0.50 + crest * 0.18 + rim * 0.18)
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
uniform float uShoreZ;

varying vec2 vCoast;

void main() {
  float x = vCoast.x;
  float drift = uTime * 0.86;
  float shore = uShoreZ + 0.14 * sin(x * 1.45) + 0.055 * cos(x * 3.85) + 0.025 * sin(x * 7.2);
  float depth = vCoast.y - shore - 0.065 * sin(drift + x * 1.35);
  if (depth < 0.0) {
    discard;
  }

  float edgeAlpha = smoothstep(0.0, 0.28, depth);
  float swell = 0.5 + 0.5 * sin(depth * 7.5 + drift * 1.6 + 0.9 * sin(2.7 * x));
  float pool = 1.0 - smoothstep(0.02, 3.7, depth + 0.2 * sin(2.3 * x + drift));
  vec3 shallowTint = mix(uShallow * vec3(0.72, 1.0, 0.92), vec3(0.68, 0.92, 0.90), 1.0 - smoothstep(0.0, 0.85, depth));
  vec3 lagoon = mix(uDeep, shallowTint, pool * (0.56 + 0.11 * swell));
  float foam = (1.0 - smoothstep(0.04, 0.14, depth - 0.022 * sin(x * 7.5 - drift))) * smoothstep(0.0, 0.045, depth);
  float curl = (1.0 - smoothstep(0.018, 0.048, abs(depth - 0.30 - 0.048 * swell)))
    * smoothstep(-0.1, 0.5, sin(4.5 * x + drift));
  float ripple = cos(23.0 * vCoast.y + drift * 2.7 + 1.3 * sin(x * 2.2 + depth * 1.8));
  float flecks = smoothstep(0.86, 1.0, ripple) * smoothstep(0.68, 0.98, sin(x * 4.0 + depth * 5.0 + drift));

  vec3 withSurf = mix(lagoon, vec3(0.74, 0.92, 0.89), max(0.52 * curl, 0.26 * flecks));
  vec3 albedo = mix(withSurf, vec3(0.92, 0.98, 0.97), foam * 0.88);
  gl_FragColor = vec4(albedo * 1.04, edgeAlpha);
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
      uAmbientScale: { value: 1.0 },
      uLightScale: { value: 1.0 },
      uLightTint: { value: new Color("#FFFFFF") },
    },
  });
}

export function createCaveClayMaterial(
  params: MeshStandardMaterialParameters = {},
): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({
    roughness: 0.93,
    metalness: 0.0,
    ...params,
  });
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "float dotNL = saturate( dot( geometryNormal, directLight.direction ) );",
      [
        "float rawDotNL = dot( geometryNormal, directLight.direction );",
        "float wrappedDotNL = clamp( ( rawDotNL + 0.45 ) / 1.45, 0.0, 1.0 );",
        "float dotNL = smoothstep( 0.08, 0.92, wrappedDotNL );",
      ].join("\n"),
    );
  };
  mat.customProgramCacheKey = () => "cave-clay-wrap-v1";
  return mat;
}

export function applyClayLightingMode(
  root: Object3D,
  mode: "outdoor" | "cave" | "cave_1" | "cave_2",
): void {
  const ambientScale = mode === "cave_2" ? 0.62 : mode === "cave_1" || mode === "cave" ? 0.72 : 1.0;
  const lightScale = mode === "cave_2" ? 0.7 : mode === "cave_1" || mode === "cave" ? 0.78 : 1.0;
  const tintHex =
    mode === "cave_2" ? "#EBCFB8" : mode === "cave_1" || mode === "cave" ? "#EFE2D4" : "#FFFFFF";
  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) {
      return;
    }
    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of materials) {
      if (!(mat instanceof ShaderMaterial)) {
        continue;
      }
      const amb = mat.uniforms["uAmbientScale"];
      if (amb !== undefined) amb.value = ambientScale;
      const light = mat.uniforms["uLightScale"];
      if (light !== undefined) light.value = lightScale;
      const tint = mat.uniforms["uLightTint"];
      if (tint !== undefined && tint.value instanceof Color) {
        tint.value.set(tintHex);
      }
    }
  });
}

export function setClayColor(material: ShaderMaterial, colorHex: string): void {
  const uniform = material.uniforms["uAlbedo"];
  if (uniform !== undefined && uniform.value instanceof Color) {
    uniform.value.set(colorHex);
  }
}

export function createWaterMaterial(shoreZ = 20.0): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: WATER_VERTEX_SHADER,
    fragmentShader: WATER_FRAGMENT_SHADER,
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uDeep: { value: new Color(PALETTE.seaDeep) },
      uShallow: { value: new Color(PALETTE.seaShallow) },
      uTime: { value: 0 },
      uShoreZ: { value: shoreZ },
    },
  });
}

export function setWaterTime(material: ShaderMaterial, seconds: number): void {
  const uniform = material.uniforms["uTime"];
  if (uniform !== undefined && typeof uniform.value === "number") {
    uniform.value = seconds;
  }
}

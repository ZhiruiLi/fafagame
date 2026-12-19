import { Group, Vector3, type Mesh, type Object3D, type Scene } from "three";
import type { RejectReason, SimWorld } from "../sim/index.js";
import { addClayBall, addClayCapsule } from "./clay-kit.js";
import { PALETTE } from "./palette.js";
import type { PropFactory } from "./props.js";
import type { ShadeVisualState } from "./ui/ui-root.js";
import { createMulberry32, fishBobberHome, rngRange } from "./world-coords.js";

export type FishPhase = "None" | "Wait" | "Bite";
export type ShadePhase = "Idle" | "Out" | "Hold" | "In";

interface ClayParticle {
  readonly mesh: Mesh;
  vx: number;
  vy: number;
  vz: number;
  readonly life: number;
  age: number;
}

export interface FishingHooks {
  readonly setBanner: (
    text: string | null,
    bite: boolean,
    keyHint: string,
    cancelHint?: string,
  ) => void;
  readonly playAction: (name: string) => void;
  readonly showFailure: (reason: RejectReason) => void;
  readonly getKeyHints?: () => { readonly primary: string; readonly cancel: string };
}

export class FxAndFishing {
  public readonly fxRoot = new Group();
  private readonly bobber: Object3D;
  private readonly biteAlert = new Group();
  private readonly particles: ClayParticle[] = [];
  private readonly rng = createMulberry32(90125);

  private shadePhase: ShadePhase = "Idle";
  private shadeTime = 0;
  private shadeAction: (() => void) | null = null;
  private shadeHold: string | null = null;
  private shadeAlpha = 0;
  private shadeShowLabel = false;

  private fishPhase: FishPhase = "None";
  private fishTime = 0;
  private fishWait = 2;
  private splashCooldown = 0;

  constructor(props: PropFactory) {
    this.fxRoot.name = "Effects";
    this.bobber = props.model("fxBobber");
    this.bobber.visible = false;

    addClayCapsule(this.biteAlert, 0.04, 0.18, PALETTE.berry, { x: 0, y: 0.42, z: 0 });
    addClayBall(this.biteAlert, 0.045, PALETTE.berry, { x: 0, y: 0.24, z: 0 });
    this.biteAlert.visible = false;
  }

  public mount(scene: Scene): void {
    scene.add(this.fxRoot);
    scene.add(this.bobber);
    scene.add(this.biteAlert);
  }

  public get isShadeIdle(): boolean {
    return this.shadePhase === "Idle";
  }

  public get isFishing(): boolean {
    return this.fishPhase !== "None";
  }

  public get isBite(): boolean {
    return this.fishPhase === "Bite";
  }

  public getShadeVisualState(): ShadeVisualState {
    return {
      alpha: this.shadeAlpha,
      text: this.shadeShowLabel ? this.shadeHold : null,
    };
  }

  public shadeThen(atBlack: () => void, hold: string | null = null): boolean {
    if (this.shadePhase !== "Idle") {
      return false;
    }
    this.shadeAction = atBlack;
    this.shadeHold = hold;
    this.shadeShowLabel = false;
    this.shadeAlpha = 0;
    this.shadePhase = "Out";
    this.shadeTime = 0;
    return true;
  }

  public tickShade(deltaSec: number): void {
    if (this.shadePhase === "Idle") {
      return;
    }
    this.shadeTime += deltaSec;
    const fade = 0.28;

    if (this.shadePhase === "Out") {
      const alpha = Math.min(1, Math.max(0, this.shadeTime / fade));
      this.shadeAlpha = alpha;
      if (alpha < 1) {
        return;
      }
      this.shadeAction?.();
      this.shadeAction = null;
      this.shadeTime = 0;
      if (this.shadeHold !== null && this.shadeHold.length > 0) {
        this.shadeShowLabel = true;
        this.shadePhase = "Hold";
      } else {
        this.shadePhase = "In";
      }
      return;
    }

    if (this.shadePhase === "Hold") {
      if (this.shadeTime < 1.15) {
        return;
      }
      this.shadeShowLabel = false;
      this.shadePhase = "In";
      this.shadeTime = 0;
      return;
    }

    const fadeIn = 1 - Math.min(1, Math.max(0, this.shadeTime / fade));
    this.shadeAlpha = fadeIn;
    if (fadeIn > 0) {
      return;
    }
    this.shadeAlpha = 0;
    this.shadePhase = "Idle";
  }

  public startFish(world: SimWorld, hooks: FishingHooks): void {
    this.fishPhase = "Wait";
    this.fishTime = 0;
    this.splashCooldown = 0;
    this.fishWait = rngRange(this.rng, 1.5, 3.0);
    const hints = hooks.getKeyHints?.() ?? { primary: world.text.prompts.keyUse, cancel: "Esc" };
    hooks.setBanner(world.text.fishing, false, hints.primary, hints.cancel);
    this.bobber.position.copy(fishBobberHome());
    this.bobber.visible = true;
    this.biteAlert.visible = false;
  }

  public tickFish(world: SimWorld, deltaSec: number, hooks: FishingHooks): void {
    if (this.fishPhase === "None") {
      if (!world.isFishing) {
        this.bobber.visible = false;
        this.biteAlert.visible = false;
      }
      return;
    }

    if (!world.isFishing) {
      this.fishPhase = "None";
      hooks.setBanner(null, false, "", "");
      this.bobber.visible = false;
      this.biteAlert.visible = false;
      return;
    }

    const hints = hooks.getKeyHints?.() ?? { primary: world.text.prompts.keyUse, cancel: "Esc" };
    this.fishTime += deltaSec;
    const spot = fishBobberHome();
    if (this.fishPhase === "Wait") {
      hooks.setBanner(world.text.fishing, false, hints.primary, hints.cancel);
      this.bobber.position.set(spot.x, spot.y + Math.sin(this.fishTime * 5.5) * 0.04, spot.z);
      if (this.fishTime >= this.fishWait) {
        this.fishPhase = "Bite";
        this.fishTime = 0;
        hooks.setBanner(world.text.bite, true, hints.primary, "");
        this.biteAlert.visible = true;
        this.spawnBurst(spot, "#FFFFFF", 7);
      }
    } else {
      hooks.setBanner(world.text.bite, true, hints.primary, "");
      this.bobber.position.set(spot.x, spot.y - 0.06 + Math.sin(this.fishTime * 28) * 0.07, spot.z);
      this.biteAlert.position.set(
        spot.x,
        spot.y + Math.abs(Math.sin(this.fishTime * 16)) * 0.08,
        spot.z,
      );
      this.splashCooldown -= deltaSec;
      if (this.splashCooldown <= 0) {
        this.splashCooldown = 0.18;
        this.spawnBurst(spot, "#D8F1F5", 3);
      }
      if (this.fishTime >= 0.85) {
        this.finishFish(world, false, hooks);
      }
    }
  }

  public finishFish(world: SimWorld, hooked: boolean, hooks: FishingHooks): void {
    const spot = fishBobberHome();
    const result = world.resolveFishing(hooked);
    this.fishPhase = "None";
    hooks.setBanner(null, false, "", "");
    this.bobber.visible = false;
    this.biteAlert.visible = false;
    hooks.playAction("fish_pull");

    if (result.ok && hooked) {
      this.spawnBurst(spot.clone().add(new Vector3(0, 0.15, 0)), PALETTE.sea, 9);
    } else if (!result.ok) {
      hooks.showFailure(result.reason);
    }
  }

  public spawnBurst(origin: Vector3, colorHex: string, count: number): void {
    for (let i = 0; i < count; i += 1) {
      const angle = rngRange(this.rng, 0, Math.PI * 2);
      const speed = rngRange(this.rng, 0.7, 1.8);
      const up = rngRange(this.rng, 1.8, 3.2);
      const ball = addClayBall(this.fxRoot, rngRange(this.rng, 0.035, 0.06), colorHex, origin);
      this.particles.push({
        mesh: ball,
        vx: Math.cos(angle) * speed,
        vy: up,
        vz: Math.sin(angle) * speed,
        life: rngRange(this.rng, 0.32, 0.48),
        age: 0,
      });
    }
  }

  public tickParticles(deltaSec: number): void {
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      if (p === undefined) continue;
      p.age += deltaSec;
      if (p.age >= p.life) {
        this.fxRoot.remove(p.mesh);
        p.mesh.geometry.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= 9.5 * deltaSec;
      p.mesh.position.x += p.vx * deltaSec;
      p.mesh.position.y += p.vy * deltaSec;
      p.mesh.position.z += p.vz * deltaSec;
      if (p.mesh.position.y < 0.04) {
        p.mesh.position.y = 0.04;
        p.vx *= 0.5;
        p.vz *= 0.5;
        p.vy = 0;
      }
      const shrink = Math.max(0.01, 1 - p.age / p.life);
      p.mesh.scale.set(shrink, shrink, shrink);
    }
  }
}

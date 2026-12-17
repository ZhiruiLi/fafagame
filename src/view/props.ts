import {
  AnimationMixer,
  BoxGeometry,
  Group,
  LoopOnce,
  LoopRepeat,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  Texture,
  type AnimationAction,
  type AnimationClip,
  type Object3D,
  type ShaderMaterial,
} from "three";
import type { ItemCatalog } from "../sim/index.js";
import { HELD_ITEM_MODEL_MAP, type AssetCache, type ModelKey } from "./asset-cache.js";
import { createClayMaterial } from "./shaders.js";

export class ClipPlayer {
  private readonly mixer: AnimationMixer;
  private readonly actions = new Map<string, AnimationAction>();
  private currentName = "";
  private activeAction: AnimationAction | null = null;

  constructor(root: Object3D, clips: readonly AnimationClip[]) {
    this.mixer = new AnimationMixer(root);
    for (const clip of clips) {
      this.actions.set(clip.name, this.mixer.clipAction(clip));
    }
  }

  public get currentAnimation(): string {
    return this.currentName;
  }

  public isOneShotPlaying(names: readonly string[]): boolean {
    if (!names.includes(this.currentName)) {
      return false;
    }
    return this.activeAction?.isRunning() ?? false;
  }

  public play(name: string, fadeSec = 0, loop = true): void {
    const next = this.actions.get(name);
    if (next === undefined) {
      return;
    }
    if (loop && this.currentName === name && next.isRunning()) {
      return;
    }
    next.setLoop(loop ? LoopRepeat : LoopOnce, loop ? Infinity : 1);
    next.clampWhenFinished = !loop;
    next.reset();
    if (this.activeAction !== null && this.activeAction !== next && fadeSec > 0) {
      next.crossFadeFrom(this.activeAction, fadeSec, true);
    } else if (this.activeAction !== null && this.activeAction !== next) {
      this.activeAction.stop();
    }
    next.play();
    this.activeAction = next;
    this.currentName = name;
  }

  public update(deltaSec: number): void {
    this.mixer.update(deltaSec);
  }
}

export class PropFactory {
  private readonly assets: AssetCache;

  constructor(assets: AssetCache) {
    this.assets = assets;
  }

  public model(key: ModelKey, skinned = false): Object3D {
    return this.assets.cloneModel(key, skinned);
  }

  public tree(salt: number): Object3D {
    if (salt < 0.45) {
      return this.model("envIslandTreeA");
    }
    if (salt < 0.7) {
      return this.model("envIslandTreeB");
    }
    return this.model("envIslandTreeC");
  }

  public bush(fruit: boolean): Object3D {
    return this.model(fruit ? "propBerryBushFull" : "propBerryBushEmpty");
  }

  public crop(id: string, growth: number): Object3D {
    if (id !== "taro") return this.assets.cropStage(id, growth);
    if (growth <= 0) return this.model("cropTaroS0");
    if (growth === 1) return this.model("cropTaroS1");
    if (growth === 2) return this.model("cropTaroS2");
    if (growth === 3) return this.model("cropTaroS3");
    return this.model("cropTaroS4");
  }

  public sprinkler(id: string): Object3D {
    if (id === "sprinkler_iridium") return this.model("sprinklerIridium");
    if (id === "sprinkler_quality") return this.model("sprinklerQuality");
    return this.model("sprinklerBasic");
  }

  public farmSign(icon: "iconCoop" | "iconBarn" | "iconGreenhouse"): Object3D {
    const root = this.model("farmSign");
    const map = new Texture(this.assets.getImage(icon));
    map.colorSpace = SRGBColorSpace;
    map.needsUpdate = true;
    const badge = new Mesh(
      new PlaneGeometry(0.62, 0.62),
      new MeshBasicMaterial({ map, transparent: true, toneMapped: false, depthWrite: false }),
    );
    badge.rotation.x = (-21 * Math.PI) / 180;
    badge.position.set(0, 0.655, 0.106);
    root.add(badge);
    return root;
  }

  public plot(tilled: boolean, watered: boolean): Object3D {
    if (!tilled) {
      return this.model("tileSoilUntilled");
    }
    return this.model(watered ? "tileSoilWet" : "tileSoilDry");
  }

  public boat(): { readonly root: Object3D; readonly merchantClip: ClipPlayer } {
    const boat = this.model("propMerchantBoat");
    const merchant = this.model("npcMerchant", true);
    merchant.position.set(0.435, 0.3, 0.03);
    merchant.rotation.set(0, (-14 * Math.PI) / 180, 0);
    boat.add(merchant);
    const merchantClip = new ClipPlayer(merchant, this.assets.getAnimations("npcMerchant"));
    merchantClip.play("idle");
    return { root: boat, merchantClip };
  }

  public static createSelectionFrame(colorHex: string): {
    readonly node: Group;
    readonly material: ShaderMaterial;
  } {
    const root = new Group();
    root.name = "SelectionFrame";
    const material = createClayMaterial(colorHex, 0.7);
    const span = 0.92;
    const thick = 0.065;
    const height = 0.035;
    const half = 0.43;

    const bars: readonly {
      readonly sx: number;
      readonly sz: number;
      readonly x: number;
      readonly z: number;
    }[] = [
      { sx: span, sz: thick, x: 0, z: -half },
      { sx: span, sz: thick, x: 0, z: half },
      { sx: thick, sz: span, x: -half, z: 0 },
      { sx: thick, sz: span, x: half, z: 0 },
    ];

    for (const bar of bars) {
      const mesh = new Mesh(new BoxGeometry(bar.sx, height, bar.sz), material);
      mesh.position.set(bar.x, 0, bar.z);
      root.add(mesh);
    }

    return { node: root, material };
  }
}

export class FarmerView {
  public readonly root: Object3D;
  private readonly clips: ClipPlayer;
  private readonly items = new Map<string, Object3D>();
  private readonly pack: Object3D;
  private readonly restingFloat: Object3D | null;
  private held: Object3D | null = null;

  constructor(props: PropFactory, assets: AssetCache, catalog: ItemCatalog) {
    this.root = props.model("charFarmer", true);
    this.clips = new ClipPlayer(this.root, assets.getAnimations("charFarmer"));
    this.clips.play("idle");

    const handSocket = this.root.getObjectByName("Socket_HandR");
    if (handSocket === undefined) {
      throw new Error("char-farmer.glb missing Socket_HandR.");
    }
    const backSocket = this.root.getObjectByName("Socket_Back");
    if (backSocket === undefined) {
      throw new Error("char-farmer.glb missing Socket_Back.");
    }

    for (const def of catalog.items) {
      const modelKey = HELD_ITEM_MODEL_MAP.get(def.id);
      if (modelKey === undefined) {
        continue;
      }
      const item = props.model(modelKey);
      item.visible = false;
      handSocket.add(item);
      this.items.set(def.id, item);
    }

    const rod = this.items.get("fishing_rod");
    this.restingFloat = rod?.getObjectByName("RestingFloat") ?? null;

    this.pack = props.model("equipSatchel");
    this.pack.visible = false;
    backSocket.add(this.pack);
  }

  public showHeld(id: string | null, equippedPack: boolean): void {
    const next = id === null ? null : (this.items.get(id) ?? null);
    if (this.held !== next) {
      if (this.held !== null) {
        this.held.visible = false;
      }
      this.held = next;
      if (this.held !== null) {
        this.held.visible = true;
      }
    }
    this.pack.visible = equippedPack;
  }

  public playAction(name: string): void {
    this.clips.play(name, 0.04, false);
  }

  public updateMotion(deltaSec: number, fishing: boolean, moving: boolean): void {
    if (this.restingFloat !== null) {
      this.restingFloat.visible = !fishing;
    }
    if (!this.clips.isOneShotPlaying(["swing", "fish_cast", "fish_pull"])) {
      const loop = fishing ? "fish_wait" : moving ? "walk" : "idle";
      if (this.clips.currentAnimation !== loop) {
        this.clips.play(loop, 0.09, true);
      }
    }
    this.clips.update(deltaSec);
  }
}

import {
  Group,
  Mesh,
  RepeatWrapping,
  SRGBColorSpace,
  type AnimationClip,
  type Object3D,
  type Texture,
} from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { PlatformApi } from "../platform/platform-api.js";
import { createFallbackItemIcon, type OptionalItemIconKey } from "./ui/fallback-icons.js";

const MODEL_FILES = {
  charFarmer: "assets/models/characters/char-farmer.glb",
  npcMerchant: "assets/models/characters/npc-merchant.glb",
  cropTaroS0: "assets/models/crops/crop-taro-s0-sprout.glb",
  cropTaroS1: "assets/models/crops/crop-taro-s1-seedling.glb",
  cropTaroS2: "assets/models/crops/crop-taro-s2-leafy.glb",
  cropTaroS3: "assets/models/crops/crop-taro-s3-budding.glb",
  cropTaroS4: "assets/models/crops/crop-taro-s4-mature.glb",
  envBeachDeco: "assets/models/environment/env-beach-deco.glb",
  envIslandTreeA: "assets/models/environment/env-island-tree-a.glb",
  envIslandTreeB: "assets/models/environment/env-island-tree-b.glb",
  envIslandTreeC: "assets/models/environment/env-island-tree-c.glb",
  tileSoilDry: "assets/models/environment/tile-soil-tilled-dry.glb",
  tileSoilWet: "assets/models/environment/tile-soil-tilled-wet.glb",
  tileSoilUntilled: "assets/models/environment/tile-soil-untilled.glb",
  equipSatchel: "assets/models/held/equip-satchel.glb",
  heldFish: "assets/models/held/held-fish.glb",
  heldFishingRod: "assets/models/held/held-fishing-rod.glb",
  heldFruit: "assets/models/held/held-fruit.glb",
  heldHoe: "assets/models/held/held-hoe.glb",
  heldSatchel: "assets/models/held/held-satchel.glb",
  heldTaro: "assets/models/held/held-taro.glb",
  heldTaroSeed: "assets/models/held/held-taro-seed.glb",
  heldWateringCan: "assets/models/held/held-watering-can.glb",
  heldHoeCopper: "assets/models/held/held-hoe-copper.glb",
  heldHoeSteel: "assets/models/held/held-hoe-steel.glb",
  heldHoeGold: "assets/models/held/held-hoe-gold.glb",
  heldHoeIridium: "assets/models/held/held-hoe-iridium.glb",
  heldWateringCanCopper: "assets/models/held/held-watering-can-copper.glb",
  heldWateringCanSteel: "assets/models/held/held-watering-can-steel.glb",
  heldWateringCanGold: "assets/models/held/held-watering-can-gold.glb",
  heldWateringCanIridium: "assets/models/held/held-watering-can-iridium.glb",
  fxBobber: "assets/models/props/fx-bobber.glb",
  propBerryBushEmpty: "assets/models/props/prop-berry-bush-empty.glb",
  propBerryBushFull: "assets/models/props/prop-berry-bush-full.glb",
  propFishingPier: "assets/models/props/prop-fishing-pier.glb",
  propMerchantBoat: "assets/models/props/prop-merchant-boat.glb",
  propTent: "assets/models/props/prop-tent-tall.glb",
  propCoop: "assets/models/props/prop-coop-tall.glb",
  propBarn: "assets/models/props/prop-barn-tall.glb",
  propGreenhouse: "assets/models/props/prop-greenhouse-tall.glb",
  propSignRope: "assets/models/props/prop-build-sign-rope.glb",
  propBuildSite: "assets/models/props/prop-build-site.glb",
  propGhost: "assets/models/props/prop-ghost-blueprint.glb",
  tentInterior: "assets/models/props/prop-interior-tent.glb",
  interiorCoop: "assets/models/props/prop-interior-coop.glb",
  interiorBarn: "assets/models/props/prop-interior-barn.glb",
  interiorGreenhouse: "assets/models/props/prop-interior-greenhouse.glb",
  animalChicken: "assets/models/characters/animal-chicken.glb",
  animalDuck: "assets/models/characters/animal-duck.glb",
  animalCow: "assets/models/characters/animal-cow.glb",
  animalGoat: "assets/models/characters/animal-goat.glb",
  pond: "assets/models/props/prop-pond.glb",
  shippingBin: "assets/models/props/prop-shipping-bin.glb",
  farmSign: "assets/models/props/prop-farm-sign.glb",
  sprinklerBasic: "assets/models/props/prop-sprinkler-basic.glb",
  sprinklerQuality: "assets/models/props/prop-sprinkler-quality.glb",
  sprinklerIridium: "assets/models/props/prop-sprinkler-iridium.glb",
} as const;

export type ModelKey = keyof typeof MODEL_FILES;

export const HELD_ITEM_MODEL_MAP = new Map<string, ModelKey>([
  ["hoe", "heldHoe"],
  ["watering_can", "heldWateringCan"],
  ["hoe_copper", "heldHoeCopper"],
  ["hoe_steel", "heldHoeSteel"],
  ["hoe_gold", "heldHoeGold"],
  ["hoe_iridium", "heldHoeIridium"],
  ["watering_can_copper", "heldWateringCanCopper"],
  ["watering_can_steel", "heldWateringCanSteel"],
  ["watering_can_gold", "heldWateringCanGold"],
  ["watering_can_iridium", "heldWateringCanIridium"],
  ["fishing_rod", "heldFishingRod"],
  ["taro_seed", "heldTaroSeed"],
  ["fruit", "heldFruit"],
  ["fish", "heldFish"],
  ["taro", "heldTaro"],
  ["satchel", "heldSatchel"],
]);

const UI_IMAGE_FILES = {
  iconHoe: "assets/icons/items/icon-item-hoe.png",
  iconCan: "assets/icons/items/icon-item-watering-can.png",
  iconRod: "assets/icons/items/icon-item-fishing-rod.png",
  iconSeed: "assets/icons/items/icon-item-taro-seed.png",
  iconFruit: "assets/icons/items/icon-item-fruit.png",
  iconFish: "assets/icons/items/icon-item-fish.png",
  iconTaro: "assets/icons/items/icon-item-taro.png",
  iconBag: "assets/icons/items/icon-item-satchel.png",
  iconHand: "assets/icons/ui/icon-ui-empty-hand.png",
  iconLock: "assets/icons/ui/icon-ui-lock.png",
  iconCoin: "assets/icons/ui/icon-ui-coin.png",
  iconStamina: "assets/icons/ui/icon-ui-stamina.png",
  iconSun: "assets/icons/ui/icon-ui-sun.png",
  iconMoon: "assets/icons/ui/icon-ui-moon.png",
  iconMerchant: "assets/icons/ui/icon-ui-merchant.png",
  iconBuild: "assets/icons/ui/icon-ui-build.png",
  iconCoop: "assets/icons/ui/icon-ui-building-coop.png",
  iconBarn: "assets/icons/ui/icon-ui-building-barn.png",
  iconGreenhouse: "assets/icons/ui/icon-ui-building-greenhouse.png",
  iconTent: "assets/icons/ui/icon-ui-tent.png",
  iconAlert: "assets/icons/ui/icon-ui-alert.png",
  portraitMerchant: "assets/ui/portraits/portrait-merchant-default.png",
  panelWoodPaper: "assets/ui/panels/ui-panel-wood-paper.png",
  slotEmpty: "assets/ui/panels/ui-slot-empty.png",
  slotFilled: "assets/ui/panels/ui-slot-filled.png",
  slotSelected: "assets/ui/panels/ui-slot-selected.png",
  btnPrimary: "assets/ui/panels/ui-btn-primary.png",
  btnPrimaryHover: "assets/ui/panels/ui-btn-primary-hover.png",
  btnPrimaryPressed: "assets/ui/panels/ui-btn-primary-pressed.png",
  btnPrimaryDisabled: "assets/ui/panels/ui-btn-primary-disabled.png",
  staminaFrame: "assets/ui/panels/ui-stamina-frame.png",
  thumbDoorC1Entry: "assets/ui/painted-doors/ui-painted-door-thumb-c1-entry.png",
  thumbDoorC1East: "assets/ui/painted-doors/ui-painted-door-thumb-c1-east.png",
  thumbDoorC2Entry: "assets/ui/painted-doors/ui-painted-door-thumb-c2-entry.png",
  thumbDoorC2East: "assets/ui/painted-doors/ui-painted-door-thumb-c2-east.png",
} as const;

const CAVE_DECAL_FILES = {
  doorC1Hidden: "assets/textures/cave/decal-painted-door-c1-hidden.png",
  doorC1Discovered: "assets/textures/cave/decal-painted-door-c1-discovered.png",
  doorC2Hidden: "assets/textures/cave/decal-painted-door-c2-hidden.png",
  doorC2Discovered: "assets/textures/cave/decal-painted-door-c2-discovered.png",
  ghostFingerprintsFaint: "assets/textures/cave/decal-ghost-wall-fingerprints-faint.png",
  ghostFingerprintsClear: "assets/textures/cave/decal-ghost-wall-fingerprints-clear.png",
} as const;

export type CaveDecalKey = keyof typeof CAVE_DECAL_FILES;

const CAVE_SURFACE_FILES = {
  l1Floor1: "assets/textures/cave/tex-cave-l1-floor.png",
  l1Floor2: "assets/textures/cave/tex-cave-l1-floor-v2.png",
  l1Floor3: "assets/textures/cave/tex-cave-l1-floor-v3.png",
  l1WallSide: "assets/textures/cave/tex-cave-l1-wall-side.png",
  l1WallTop: "assets/textures/cave/tex-cave-l1-wall-top.png",
  l2Floor1: "assets/textures/cave/tex-cave-l2-floor.png",
  l2Floor2: "assets/textures/cave/tex-cave-l2-floor-v2.png",
  l2Floor3: "assets/textures/cave/tex-cave-l2-floor-v3.png",
  l2WallSide: "assets/textures/cave/tex-cave-l2-wall-side.png",
  l2WallTop: "assets/textures/cave/tex-cave-l2-wall-top.png",
} as const;

export type CaveSurfaceKey = keyof typeof CAVE_SURFACE_FILES;

const OPTIONAL_ITEM_ICON_FILES: Record<OptionalItemIconKey, string> = {
  iconAxe: "assets/icons/items/icon-item-axe.png",
};

export type ItemImageKey = `item-${string}`;
export type UiImageKey = keyof typeof UI_IMAGE_FILES | OptionalItemIconKey | ItemImageKey;
export type UiImageSource = HTMLImageElement | HTMLCanvasElement;

export function isItemImageKey(name: string): name is ItemImageKey {
  return /^item-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name);
}

function enableShadows(root: Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
}

export class AssetCache {
  private readonly platform: PlatformApi;
  private readonly models: ReadonlyMap<ModelKey, GLTF>;
  private readonly images: Map<UiImageKey, UiImageSource>;
  private readonly caveDecals: ReadonlyMap<CaveDecalKey, Texture>;
  private readonly caveSurfaces: ReadonlyMap<CaveSurfaceKey, Texture>;
  private readonly cropStages = new Map<string, Group | Promise<Group>>();
  public readonly groundTexture: Texture;

  private constructor(
    platform: PlatformApi,
    models: ReadonlyMap<ModelKey, GLTF>,
    images: Map<UiImageKey, UiImageSource>,
    caveDecals: ReadonlyMap<CaveDecalKey, Texture>,
    caveSurfaces: ReadonlyMap<CaveSurfaceKey, Texture>,
    groundTexture: Texture,
  ) {
    this.platform = platform;
    this.models = models;
    this.images = images;
    this.caveDecals = caveDecals;
    this.caveSurfaces = caveSurfaces;
    this.groundTexture = groundTexture;
  }

  public static async preloadAll(platform: PlatformApi): Promise<AssetCache> {
    const modelEntries = await Promise.all(
      (Object.keys(MODEL_FILES) as ModelKey[]).map(async (key) => {
        const gltf = await platform.loadGlb(MODEL_FILES[key]);
        enableShadows(gltf.scene);
        return [key, gltf] as const;
      }),
    );

    const imageEntries = await Promise.all(
      (Object.keys(UI_IMAGE_FILES) as (keyof typeof UI_IMAGE_FILES)[]).map(async (key) => {
        const img = await platform.loadImage(UI_IMAGE_FILES[key]);
        return [key, img] as const;
      }),
    );

    const optionalEntries = await Promise.all(
      (Object.keys(OPTIONAL_ITEM_ICON_FILES) as OptionalItemIconKey[]).map(async (key) => {
        try {
          const img = await platform.loadImage(OPTIONAL_ITEM_ICON_FILES[key]);
          return [key, img] as const;
        } catch {
          return [key, createFallbackItemIcon(platform, key)] as const;
        }
      }),
    );

    const caveDecalEntries = await Promise.all(
      (Object.keys(CAVE_DECAL_FILES) as CaveDecalKey[]).map(async (key) => {
        const tex = await platform.loadTexture(CAVE_DECAL_FILES[key], true);
        return [key, tex] as const;
      }),
    );

    const caveSurfaceEntries = await Promise.all(
      (Object.keys(CAVE_SURFACE_FILES) as CaveSurfaceKey[]).map(async (key) => {
        const tex = await platform.loadTexture(CAVE_SURFACE_FILES[key], true);
        tex.colorSpace = SRGBColorSpace;
        tex.wrapS = RepeatWrapping;
        tex.wrapT = RepeatWrapping;
        tex.anisotropy = 4;
        tex.needsUpdate = true;
        return [key, tex] as const;
      }),
    );

    const groundTexture = await platform.loadTexture(
      "assets/textures/environment/tex-island-ground.png",
      true,
    );

    return new AssetCache(
      platform,
      new Map(modelEntries),
      new Map<UiImageKey, UiImageSource>([...imageEntries, ...optionalEntries]),
      new Map(caveDecalEntries),
      new Map(caveSurfaceEntries),
      groundTexture,
    );
  }

  public getCaveDecal(key: CaveDecalKey): Texture {
    const tex = this.caveDecals.get(key);
    if (tex === undefined) {
      throw new Error(`Missing preloaded cave decal '${key}'.`);
    }
    return tex;
  }

  public getCaveSurface(key: CaveSurfaceKey): Texture {
    const tex = this.caveSurfaces.get(key);
    if (tex === undefined) {
      throw new Error(`Missing preloaded cave surface texture '${key}'.`);
    }
    return tex;
  }

  public cloneModel(key: ModelKey, skinned = false): Object3D {
    const gltf = this.models.get(key);
    if (gltf === undefined) {
      throw new Error(`Missing preloaded model '${key}'.`);
    }
    return skinned ? cloneSkinned(gltf.scene) : gltf.scene.clone(true);
  }

  public getAnimations(key: ModelKey): readonly AnimationClip[] {
    const gltf = this.models.get(key);
    if (gltf === undefined) {
      throw new Error(`Missing preloaded model '${key}'.`);
    }
    return gltf.animations;
  }

  public getImage(key: UiImageKey): UiImageSource {
    const image = this.images.get(key);
    if (image === undefined && isItemImageKey(key)) {
      // The HUD redraws every frame. Only request an item when it first appears.
      const pending = this.getImage(key.endsWith("-seed") ? "iconSeed" : "iconBag");
      this.images.set(key, pending);
      void this.platform.loadImage(`assets/icons/items/icon-${key}.png`).then(
        (loaded) => {
          this.images.set(key, loaded);
        },
        () => {
          this.images.set(key, this.getImage("iconAlert"));
        },
      );
      return pending;
    }
    if (image === undefined) {
      throw new Error(`Missing preloaded UI image '${key}'.`);
    }
    return image;
  }

  public cropStage(cropId: string, stage: number): Object3D {
    // One request per visible crop/day. Each plot owns its target, so a late
    // response cannot overwrite a newer planting after the scene refreshes.
    const path = `assets/models/crops/crop-${cropId.replaceAll("_", "-")}-s${String(stage)}.glb`;
    let source = this.cropStages.get(path);
    if (source instanceof Group) return source.clone(true);
    if (source === undefined) {
      source = this.platform.loadGlb(path).then(({ scene }) => {
        enableShadows(scene);
        this.cropStages.set(path, scene);
        return scene;
      });
      this.cropStages.set(path, source);
    }
    const plot = new Group();
    void source.then(
      (scene) => {
        plot.add(scene.clone(true));
      },
      () => {
        this.cropStages.delete(path);
        plot.add(this.cloneModel("cropTaroS0"));
      },
    );
    return plot;
  }
}

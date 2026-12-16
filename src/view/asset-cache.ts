import { Mesh, type AnimationClip, type Object3D, type Texture } from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { PlatformApi } from "../platform/platform-api.js";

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
  fxBobber: "assets/models/props/fx-bobber.glb",
  propBerryBushEmpty: "assets/models/props/prop-berry-bush-empty.glb",
  propBerryBushFull: "assets/models/props/prop-berry-bush-full.glb",
  propFishingPier: "assets/models/props/prop-fishing-pier.glb",
  propMerchantBoat: "assets/models/props/prop-merchant-boat.glb",
  propTent: "assets/models/props/prop-tent.glb",
} as const;

export type ModelKey = keyof typeof MODEL_FILES;

export const HELD_ITEM_MODEL_MAP = new Map<string, ModelKey>([
  ["hoe", "heldHoe"],
  ["watering_can", "heldWateringCan"],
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
} as const;

export type UiImageKey = keyof typeof UI_IMAGE_FILES;

function enableShadows(root: Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
}

export class AssetCache {
  private readonly models: ReadonlyMap<ModelKey, GLTF>;
  private readonly images: ReadonlyMap<UiImageKey, HTMLImageElement>;
  public readonly groundTexture: Texture;

  private constructor(
    models: ReadonlyMap<ModelKey, GLTF>,
    images: ReadonlyMap<UiImageKey, HTMLImageElement>,
    groundTexture: Texture,
  ) {
    this.models = models;
    this.images = images;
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
      (Object.keys(UI_IMAGE_FILES) as UiImageKey[]).map(async (key) => {
        const img = await platform.loadImage(UI_IMAGE_FILES[key]);
        return [key, img] as const;
      }),
    );

    const groundTexture = await platform.loadTexture(
      "assets/textures/environment/tex-island-ground.png",
      true,
    );

    return new AssetCache(new Map(modelEntries), new Map(imageEntries), groundTexture);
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

  public getImage(key: UiImageKey): HTMLImageElement {
    const image = this.images.get(key);
    if (image === undefined) {
      throw new Error(`Missing preloaded UI image '${key}'.`);
    }
    return image;
  }
}

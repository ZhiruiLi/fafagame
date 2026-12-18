import type { PlatformApi, SmokeMode } from "../platform/platform-api.js";
import { SimWorld, type ContentBundle } from "../sim/index.js";

export interface LoadedWorldResult {
  readonly world: SimWorld;
  readonly loadFailed: boolean;
}

export class AutosaveController {
  private readonly platform: PlatformApi;
  private readonly content: ContentBundle;

  private persistedRevision = -1;
  private persistedMinute = -1;
  private persistedPoseX = 0;
  private persistedPoseZ = 0;
  private persistedPoseYaw = 0;
  private hasPersistedSnapshot = false;
  private lastPosePersistMs = 0;
  private autosaveNoticeShown = false;

  constructor(platform: PlatformApi, content: ContentBundle) {
    this.platform = platform;
    this.content = content;
  }

  public loadForDirectStart(smokeMode: SmokeMode): LoadedWorldResult {
    if (smokeMode === "none" && this.platform.hasSave()) {
      return SimWorld.tryLoad(this.platform.saveStorage, this.content);
    }
    return { world: SimWorld.createNew(this.content), loadFailed: false };
  }

  public loadContinue(): LoadedWorldResult {
    if (this.platform.hasSave()) {
      return SimWorld.tryLoad(this.platform.saveStorage, this.content);
    }
    return { world: SimWorld.createNew(this.content), loadFailed: false };
  }

  public createFreshAfterClear(): SimWorld | null {
    if (!this.platform.clearSave()) {
      return null;
    }
    this.resetSnapshot();
    return SimWorld.createNew(this.content);
  }

  public bindWorld(world: SimWorld, smokeMode: SmokeMode): void {
    world.bindSaveStorage(smokeMode === "none" ? this.platform.saveStorage : null);
  }

  public resetSnapshot(): void {
    this.persistedRevision = -1;
    this.persistedMinute = -1;
    this.persistedPoseX = 0;
    this.persistedPoseZ = 0;
    this.persistedPoseYaw = 0;
    this.hasPersistedSnapshot = false;
    this.lastPosePersistMs = 0;
    this.autosaveNoticeShown = false;
  }

  public persistProgress(
    world: SimWorld | null,
    playing: boolean,
    smokeMode: SmokeMode,
    forcePose: boolean,
    onSaveFailed: (message: string) => void,
  ): void {
    if (!playing || world === null || smokeMode !== "none") {
      return;
    }

    const pose = world.pose;
    const stateDirty =
      !this.hasPersistedSnapshot ||
      world.revision !== this.persistedRevision ||
      world.timeMinutes !== this.persistedMinute;
    const poseDirty =
      this.hasPersistedSnapshot &&
      (Math.abs(pose.x - this.persistedPoseX) > 0.05 ||
        Math.abs(pose.z - this.persistedPoseZ) > 0.05 ||
        Math.abs(pose.yaw - this.persistedPoseYaw) > 0.05);
    if (!stateDirty && !poseDirty) {
      return;
    }
    if (
      !stateDirty &&
      poseDirty &&
      !forcePose &&
      this.platform.nowMs() - this.lastPosePersistMs < 1000
    ) {
      return;
    }

    const saved = world.save();
    if (!saved.ok) {
      if (!this.autosaveNoticeShown) {
        this.autosaveNoticeShown = true;
        onSaveFailed(world.text.saveFailed);
      }
      return;
    }

    this.autosaveNoticeShown = false;
    this.hasPersistedSnapshot = true;
    this.persistedRevision = world.revision;
    this.persistedMinute = world.timeMinutes;
    this.persistedPoseX = pose.x;
    this.persistedPoseZ = pose.z;
    this.persistedPoseYaw = pose.yaw;
    this.lastPosePersistMs = this.platform.nowMs();
  }
}

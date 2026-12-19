import type { AreaKind } from "../sim/index.js";

export type SfxId =
  | "till"
  | "water"
  | "plant"
  | "harvest"
  | "rockHit"
  | "rockBreak"
  | "shellPickup"
  | "coin"
  | "uiClick"
  | "doorOpen"
  | "sleep"
  | "tuantuanHit"
  | "fragmentPickup"
  | "ladderStep"
  | "sealBreak"
  | "toddlerHit"
  | "toddlerStep"
  | "paintedDoorReveal"
  | "paintedDoorPass"
  | "unroundedAbsorb"
  | "unroundedDrop"
  | "wallPatcherSmear"
  | "wallPatcherPush"
  | "queuerStep";

interface SfxSpec {
  readonly file: string;
  readonly pitchJitter: number;
  readonly gain: number;
  readonly cooldownMs: number;
  readonly singleInstance?: boolean;
}

const SFX_SPECS: Readonly<Record<SfxId, SfxSpec>> = {
  till: {
    file: "assets/audio/sfx/sfx-till.ogg",
    pitchJitter: 0.06,
    gain: 0.85,
    cooldownMs: 80,
  },
  water: {
    file: "assets/audio/sfx/sfx-water.ogg",
    pitchJitter: 0.06,
    gain: 0.8,
    cooldownMs: 140,
  },
  plant: {
    file: "assets/audio/sfx/sfx-plant.ogg",
    pitchJitter: 0.08,
    gain: 0.8,
    cooldownMs: 60,
  },
  harvest: {
    file: "assets/audio/sfx/sfx-harvest.ogg",
    pitchJitter: 0.04,
    gain: 0.85,
    cooldownMs: 80,
  },
  rockHit: {
    file: "assets/audio/sfx/sfx-rock-hit.ogg",
    pitchJitter: 0.07,
    gain: 0.85,
    cooldownMs: 90,
  },
  rockBreak: {
    file: "assets/audio/sfx/sfx-rock-break.ogg",
    pitchJitter: 0.05,
    gain: 0.9,
    cooldownMs: 120,
  },
  shellPickup: {
    file: "assets/audio/sfx/sfx-shell-pickup.ogg",
    pitchJitter: 0.05,
    gain: 0.8,
    cooldownMs: 80,
  },
  coin: {
    file: "assets/audio/sfx/sfx-coin.ogg",
    pitchJitter: 0.03,
    gain: 0.85,
    cooldownMs: 100,
  },
  uiClick: {
    file: "assets/audio/sfx/sfx-ui-click.ogg",
    pitchJitter: 0.05,
    gain: 0.6,
    cooldownMs: 40,
  },
  doorOpen: {
    file: "assets/audio/sfx/sfx-door-open.ogg",
    pitchJitter: 0.04,
    gain: 0.75,
    cooldownMs: 200,
  },
  sleep: {
    file: "assets/audio/sfx/sfx-sleep.ogg",
    pitchJitter: 0,
    gain: 0.8,
    cooldownMs: 0,
    singleInstance: true,
  },
  tuantuanHit: {
    file: "assets/audio/sfx/sfx-tuantuan-hit.ogg",
    pitchJitter: 0.06,
    gain: 0.85,
    cooldownMs: 90,
  },
  fragmentPickup: {
    file: "assets/audio/sfx/sfx-fragment-pickup.ogg",
    pitchJitter: 0.02,
    gain: 0.78,
    cooldownMs: 200,
    singleInstance: true,
  },
  ladderStep: {
    file: "assets/audio/sfx/sfx-ladder-step.ogg",
    pitchJitter: 0.04,
    gain: 0.75,
    cooldownMs: 110,
  },
  sealBreak: {
    file: "assets/audio/sfx/sfx-seal-break.ogg",
    pitchJitter: 0,
    gain: 0.9,
    cooldownMs: 150,
  },
  toddlerHit: {
    file: "assets/audio/sfx/sfx-toddler-hit.ogg",
    pitchJitter: 0.04,
    gain: 0.85,
    cooldownMs: 90,
  },
  toddlerStep: {
    file: "assets/audio/sfx/sfx-toddler-step.ogg",
    pitchJitter: 0.05,
    gain: 0.72,
    cooldownMs: 180,
  },
  paintedDoorReveal: {
    file: "assets/audio/sfx/sfx-painted-door-reveal.ogg",
    pitchJitter: 0,
    gain: 0.55,
    cooldownMs: 200,
    singleInstance: true,
  },
  paintedDoorPass: {
    file: "assets/audio/sfx/sfx-painted-door-pass.ogg",
    pitchJitter: 0,
    gain: 0.7,
    cooldownMs: 250,
    singleInstance: true,
  },
  unroundedAbsorb: {
    file: "assets/audio/sfx/sfx-unrounded-absorb.ogg",
    pitchJitter: 0.05,
    gain: 0.7,
    cooldownMs: 150,
  },
  unroundedDrop: {
    file: "assets/audio/sfx/sfx-unrounded-drop.ogg",
    pitchJitter: 0.05,
    gain: 0.75,
    cooldownMs: 150,
  },
  wallPatcherSmear: {
    file: "assets/audio/sfx/sfx-wall-patcher-smear.ogg",
    pitchJitter: 0.03,
    gain: 0.5,
    cooldownMs: 600,
  },
  wallPatcherPush: {
    file: "assets/audio/sfx/sfx-wall-patcher-push.ogg",
    pitchJitter: 0.03,
    gain: 0.75,
    cooldownMs: 150,
  },
  queuerStep: {
    file: "assets/audio/sfx/sfx-queuer-step.ogg",
    pitchJitter: 0.02,
    gain: 0.65,
    cooldownMs: 150,
    singleInstance: true,
  },
};

const AMBIENT_SEA_FILE = "assets/audio/bgm/amb-sea-waves.ogg";
const AMBIENT_CAVE_FILE = "assets/audio/bgm/amb-cave-kiln.ogg";
const AMBIENT_BASE_OUTDOOR_MIN = 0.35;
const AMBIENT_BASE_OUTDOOR_MAX = 0.45;
const AMBIENT_INDOOR_FACTOR = 0.3;
const AMBIENT_CAVE_GAIN = 0.45;
const AMBIENT_FADE_SEC = 0.5;
const HARVEST_CHAIN_WINDOW_MS = 1600;
const HARVEST_CHAIN_STEP = 0.02;
const HARVEST_CHAIN_MAX = 0.08;

function resolveAudioUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL;
  if (base.endsWith("/")) {
    return `${base}${relativePath}`;
  }
  return `${base}/${relativePath}`;
}

export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private ambientSource: AudioBufferSourceNode | null = null;
  private ambientBuffer: AudioBuffer | null = null;
  private caveAmbientGain: GainNode | null = null;
  private caveAmbientSource: AudioBufferSourceNode | null = null;
  private caveAmbientBuffer: AudioBuffer | null = null;

  private readonly buffers = new Map<SfxId, AudioBuffer>();
  private readonly loadingSfx = new Set<SfxId>();
  private readonly lastPlayedMs = new Map<SfxId, number>();
  private readonly activeSingles = new Map<SfxId, AudioBufferSourceNode>();

  private ambientLoading = false;
  private caveAmbientLoading = false;
  private unlocked = false;
  private muted = false;
  private disposed = false;

  private areaKind: AreaKind = "outdoor";
  private southShoreFactor = 0.5;
  private ambientTargetGain = 0.4;
  private caveAmbientTargetGain = 0;

  private harvestChainCount = 0;
  private lastHarvestMs = 0;
  private lastLadderSeqMs = -Infinity;
  private ladderSeqTimer: ReturnType<typeof setTimeout> | null = null;

  public get isMuted(): boolean {
    return this.muted;
  }

  public unlock(): void {
    if (this.disposed) {
      return;
    }
    const audioCtx = this.ensureContext();
    if (audioCtx === null) {
      return;
    }
    if (audioCtx.state === "suspended") {
      void audioCtx.resume().catch(() => undefined);
    }
    if (!this.unlocked) {
      this.unlocked = true;
      this.preloadAll();
    }
    this.ensureAmbientStarted();
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx === null || this.masterGain === null) {
      return;
    }
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
    this.masterGain.gain.linearRampToValueAtTime(muted ? 0 : 1, now + 0.04);
  }

  public toggleMute(): boolean {
    this.unlock();
    this.setMuted(!this.muted);
    if (!this.muted) {
      this.playUiClick();
    }
    return this.muted;
  }

  public updateEnvironment(areaKind: AreaKind, simY: number): void {
    const clampedShore = Math.min(1, Math.max(0, (16 - simY) / 13));
    const outdoorGain =
      AMBIENT_BASE_OUTDOOR_MIN +
      (AMBIENT_BASE_OUTDOOR_MAX - AMBIENT_BASE_OUTDOOR_MIN) * clampedShore;
    const nextSeaGain =
      areaKind === "cave"
        ? 0
        : areaKind === "indoor"
          ? outdoorGain * AMBIENT_INDOOR_FACTOR
          : outdoorGain;
    const nextCaveGain = areaKind === "cave" ? AMBIENT_CAVE_GAIN : 0;
    const environmentChanged = this.areaKind !== areaKind;
    this.areaKind = areaKind;
    this.southShoreFactor = clampedShore;

    const fadeSec = environmentChanged ? AMBIENT_FADE_SEC : 0.2;
    if (
      this.ctx !== null &&
      this.ambientGain !== null &&
      (environmentChanged || Math.abs(nextSeaGain - this.ambientTargetGain) >= 0.006)
    ) {
      const now = this.ctx.currentTime;
      this.ambientGain.gain.cancelScheduledValues(now);
      this.ambientGain.gain.setValueAtTime(this.ambientGain.gain.value, now);
      this.ambientGain.gain.linearRampToValueAtTime(nextSeaGain, now + fadeSec);
    }
    this.ambientTargetGain = nextSeaGain;

    if (
      this.ctx !== null &&
      this.caveAmbientGain !== null &&
      (environmentChanged || Math.abs(nextCaveGain - this.caveAmbientTargetGain) >= 0.006)
    ) {
      const now = this.ctx.currentTime;
      this.caveAmbientGain.gain.cancelScheduledValues(now);
      this.caveAmbientGain.gain.setValueAtTime(this.caveAmbientGain.gain.value, now);
      this.caveAmbientGain.gain.linearRampToValueAtTime(nextCaveGain, now + fadeSec);
    }
    this.caveAmbientTargetGain = nextCaveGain;
  }

  public playLadderSequence(goingUp: boolean): void {
    const nowMs = performance.now();
    if (nowMs - this.lastLadderSeqMs < 450) {
      return;
    }
    this.lastLadderSeqMs = nowMs;
    if (this.ladderSeqTimer !== null) {
      globalThis.clearTimeout(this.ladderSeqTimer);
      this.ladderSeqTimer = null;
    }
    const bias = goingUp ? 0.06 : 0;
    this.playSfx("ladderStep", bias);
    this.ladderSeqTimer = globalThis.setTimeout(() => {
      this.ladderSeqTimer = null;
      if (!this.disposed) this.playSfx("ladderStep", bias);
    }, 140);
  }

  public playSfx(id: SfxId, pitchBias = 0): void {
    if (this.disposed || this.muted) {
      return;
    }
    const audioCtx = this.ensureContext();
    if (audioCtx === null || !this.unlocked || this.sfxGain === null) {
      return;
    }
    if (audioCtx.state === "suspended") {
      void audioCtx.resume().catch(() => undefined);
    }

    const spec = SFX_SPECS[id];
    const nowMs = performance.now();
    if (spec.cooldownMs > 0) {
      const prev = this.lastPlayedMs.get(id) ?? -Infinity;
      if (nowMs - prev < spec.cooldownMs) {
        return;
      }
    }

    const buffer = this.buffers.get(id);
    if (buffer === undefined) {
      this.loadSfx(id);
      return;
    }

    this.lastPlayedMs.set(id, nowMs);

    if (spec.singleInstance === true) {
      const prevSource = this.activeSingles.get(id);
      if (prevSource !== undefined) {
        try {
          prevSource.stop();
        } catch {
          // Ignore already stopped source.
        }
        this.activeSingles.delete(id);
      }
    }

    const source = audioCtx.createBufferSource();
    source.buffer = buffer;

    const jitter = spec.pitchJitter > 0 ? (Math.random() * 2 - 1) * spec.pitchJitter : 0;
    source.playbackRate.value = Math.max(0.5, 1 + jitter + pitchBias);

    const gainNode = audioCtx.createGain();
    gainNode.gain.value = spec.gain;

    source.connect(gainNode);
    gainNode.connect(this.sfxGain);

    if (spec.singleInstance === true) {
      this.activeSingles.set(id, source);
      source.onended = () => {
        if (this.activeSingles.get(id) === source) {
          this.activeSingles.delete(id);
        }
      };
    }

    try {
      source.start();
    } catch {
      // Ignore playback failure in restricted environments.
    }
  }

  public playHarvest(): void {
    const nowMs = performance.now();
    if (nowMs - this.lastHarvestMs <= HARVEST_CHAIN_WINDOW_MS) {
      this.harvestChainCount += 1;
    } else {
      this.harvestChainCount = 0;
    }
    this.lastHarvestMs = nowMs;
    const bonus = Math.min(HARVEST_CHAIN_MAX, this.harvestChainCount * HARVEST_CHAIN_STEP);
    this.playSfx("harvest", bonus);
  }

  public playShellPickup(itemId: string): void {
    this.playSfx("shellPickup", itemId === "shell_pearl" ? 0.06 : 0);
  }

  public playUiClick(): void {
    this.playSfx("uiClick");
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    if (this.ladderSeqTimer !== null) {
      globalThis.clearTimeout(this.ladderSeqTimer);
      this.ladderSeqTimer = null;
    }
    if (this.ambientSource !== null) {
      try {
        this.ambientSource.stop();
      } catch {
        // Ignore stop errors.
      }
      this.ambientSource = null;
    }
    if (this.caveAmbientSource !== null) {
      try {
        this.caveAmbientSource.stop();
      } catch {
        // Ignore stop errors.
      }
      this.caveAmbientSource = null;
    }
    for (const source of this.activeSingles.values()) {
      try {
        source.stop();
      } catch {
        // Ignore stop errors.
      }
    }
    this.activeSingles.clear();
    if (this.ctx !== null) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx !== null) {
      return this.ctx;
    }
    const audioContextCtor = globalThis.AudioContext;
    if (typeof audioContextCtor !== "function") {
      return null;
    }
    try {
      const audioCtx = new audioContextCtor();
      const master = audioCtx.createGain();
      master.gain.value = this.muted ? 0 : 1;
      master.connect(audioCtx.destination);

      const sfx = audioCtx.createGain();
      sfx.gain.value = 1;
      sfx.connect(master);

      const ambient = audioCtx.createGain();
      ambient.gain.value = 0;
      ambient.connect(master);

      const caveAmbient = audioCtx.createGain();
      caveAmbient.gain.value = 0;
      caveAmbient.connect(master);

      this.ctx = audioCtx;
      this.masterGain = master;
      this.sfxGain = sfx;
      this.ambientGain = ambient;
      this.caveAmbientGain = caveAmbient;
      return audioCtx;
    } catch {
      return null;
    }
  }

  private preloadAll(): void {
    const keys = Object.keys(SFX_SPECS) as SfxId[];
    for (const id of keys) {
      this.loadSfx(id);
    }
    this.loadAmbient();
    this.loadCaveAmbient();
  }

  private loadSfx(id: SfxId): void {
    if (this.disposed || this.buffers.has(id) || this.loadingSfx.has(id)) {
      return;
    }
    const audioCtx = this.ctx;
    if (audioCtx === null) {
      return;
    }
    this.loadingSfx.add(id);
    const url = resolveAudioUrl(SFX_SPECS[id].file);
    void fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((raw) => (raw !== null ? audioCtx.decodeAudioData(raw) : null))
      .then((decoded) => {
        if (!this.disposed && decoded !== null) {
          this.buffers.set(id, decoded);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        this.loadingSfx.delete(id);
      });
  }

  private loadAmbient(): void {
    if (this.disposed || this.ambientBuffer !== null || this.ambientLoading) {
      return;
    }
    const audioCtx = this.ctx;
    if (audioCtx === null) {
      return;
    }
    this.ambientLoading = true;
    const url = resolveAudioUrl(AMBIENT_SEA_FILE);
    void fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((raw) => (raw !== null ? audioCtx.decodeAudioData(raw) : null))
      .then((decoded) => {
        if (!this.disposed && decoded !== null) {
          this.ambientBuffer = decoded;
          this.ensureAmbientStarted();
        }
      })
      .catch(() => undefined)
      .finally(() => {
        this.ambientLoading = false;
      });
  }

  private loadCaveAmbient(): void {
    if (this.disposed || this.caveAmbientBuffer !== null || this.caveAmbientLoading) {
      return;
    }
    const audioCtx = this.ctx;
    if (audioCtx === null) {
      return;
    }
    this.caveAmbientLoading = true;
    const url = resolveAudioUrl(AMBIENT_CAVE_FILE);
    void fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((raw) => (raw !== null ? audioCtx.decodeAudioData(raw) : null))
      .then((decoded) => {
        if (!this.disposed && decoded !== null) {
          this.caveAmbientBuffer = decoded;
          this.ensureAmbientStarted();
        }
      })
      .catch(() => undefined)
      .finally(() => {
        this.caveAmbientLoading = false;
      });
  }

  private ensureAmbientStarted(): void {
    if (this.disposed || !this.unlocked || this.ctx === null) {
      return;
    }
    if (this.ambientSource === null && this.ambientBuffer !== null && this.ambientGain !== null) {
      const source = this.ctx.createBufferSource();
      source.buffer = this.ambientBuffer;
      source.loop = true;
      source.connect(this.ambientGain);
      try {
        source.start();
        this.ambientSource = source;
        const outdoorGain =
          AMBIENT_BASE_OUTDOOR_MIN +
          (AMBIENT_BASE_OUTDOOR_MAX - AMBIENT_BASE_OUTDOOR_MIN) * this.southShoreFactor;
        const target =
          this.areaKind === "cave"
            ? 0
            : this.areaKind === "indoor"
              ? outdoorGain * AMBIENT_INDOOR_FACTOR
              : outdoorGain;
        this.ambientTargetGain = target;
        const now = this.ctx.currentTime;
        this.ambientGain.gain.cancelScheduledValues(now);
        this.ambientGain.gain.setValueAtTime(0, now);
        this.ambientGain.gain.linearRampToValueAtTime(target, now + AMBIENT_FADE_SEC);
      } catch {
        // Ignore startup failure.
      }
    }

    if (
      this.caveAmbientSource === null &&
      this.caveAmbientBuffer !== null &&
      this.caveAmbientGain !== null
    ) {
      const source = this.ctx.createBufferSource();
      source.buffer = this.caveAmbientBuffer;
      source.loop = true;
      source.connect(this.caveAmbientGain);
      try {
        source.start();
        this.caveAmbientSource = source;
        const target = this.areaKind === "cave" ? AMBIENT_CAVE_GAIN : 0;
        this.caveAmbientTargetGain = target;
        const now = this.ctx.currentTime;
        this.caveAmbientGain.gain.cancelScheduledValues(now);
        this.caveAmbientGain.gain.setValueAtTime(0, now);
        this.caveAmbientGain.gain.linearRampToValueAtTime(target, now + AMBIENT_FADE_SEC);
      } catch {
        // Ignore startup failure.
      }
    }
  }
}

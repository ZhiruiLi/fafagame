import { pointInRect, type Rect } from "./ui-theme.js";

export interface HitRegion {
  readonly id: string;
  readonly rect: Rect;
  readonly cursor?: "default" | "pointer";
  readonly onLeftClick?: (shiftKey: boolean) => void;
  readonly onRightClick?: () => void;
}

export class HitRegionRegistry {
  private readonly regions: HitRegion[] = [];

  public clear(): void {
    this.regions.length = 0;
  }

  public add(region: HitRegion): void {
    this.regions.push(region);
  }

  public hitTest(x: number, y: number): HitRegion | null {
    for (let i = this.regions.length - 1; i >= 0; i -= 1) {
      const candidate = this.regions[i];
      if (candidate !== undefined && pointInRect(x, y, candidate.rect)) {
        return candidate;
      }
    }
    return null;
  }
}

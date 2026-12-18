export interface BoxCollider2D {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export function boxFromCenter(cx: number, cz: number, width: number, depth: number): BoxCollider2D {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  return {
    minX: cx - hw,
    maxX: cx + hw,
    minZ: cz - hd,
    maxZ: cz + hd,
  };
}

export function resolveCircleMove(
  x: number,
  z: number,
  dx: number,
  dz: number,
  radius: number,
  colliders: readonly BoxCollider2D[],
): { readonly x: number; readonly z: number } {
  let px = x + dx;
  let pz = z + dz;

  for (let pass = 0; pass < 3; pass += 1) {
    for (const box of colliders) {
      const closestX = Math.max(box.minX, Math.min(px, box.maxX));
      const closestZ = Math.max(box.minZ, Math.min(pz, box.maxZ));
      const offX = px - closestX;
      const offZ = pz - closestZ;
      const distSq = offX * offX + offZ * offZ;

      if (distSq >= radius * radius) {
        continue;
      }

      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const push = radius - dist;
        px += (offX / dist) * push;
        pz += (offZ / dist) * push;
      } else {
        const left = px - box.minX;
        const right = box.maxX - px;
        const top = pz - box.minZ;
        const bottom = box.maxZ - pz;
        const minEdge = Math.min(left, right, top, bottom);
        if (minEdge === left) px = box.minX - radius;
        else if (minEdge === right) px = box.maxX + radius;
        else if (minEdge === top) pz = box.minZ - radius;
        else pz = box.maxZ + radius;
      }
    }
  }

  return { x: px, z: pz };
}

export function overlapsAnyCollider(
  x: number,
  z: number,
  radius: number,
  colliders: readonly BoxCollider2D[],
  margin = 0.005,
): boolean {
  const effectiveRadius = radius + margin;
  const radiusSq = effectiveRadius * effectiveRadius;
  for (const box of colliders) {
    const closestX = Math.max(box.minX, Math.min(x, box.maxX));
    const closestZ = Math.max(box.minZ, Math.min(z, box.maxZ));
    const offX = x - closestX;
    const offZ = z - closestZ;
    if (offX * offX + offZ * offZ < radiusSq) {
      return true;
    }
  }
  return false;
}

export interface UnstuckOptions {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly colliders: readonly BoxCollider2D[];
  readonly mapWidth: number;
  readonly mapHeight: number;
  readonly preferredPoints?: readonly { readonly x: number; readonly z: number }[];
  readonly isWalkableCell?: (cellX: number, cellY: number) => boolean;
}

export function findSafeUnstuckPosition(
  options: UnstuckOptions,
): { readonly x: number; readonly z: number } | null {
  const { x, z, radius, colliders, mapWidth, mapHeight, preferredPoints, isWalkableCell } = options;

  if (!overlapsAnyCollider(x, z, radius, colliders)) {
    return null;
  }

  const isLegalPoint = (px: number, pz: number): boolean => {
    const cellX = Math.floor(px);
    const cellY = Math.floor(mapHeight - pz);
    if (cellX < 0 || cellX >= mapWidth || cellY < 0 || cellY >= mapHeight) {
      return false;
    }
    if (isWalkableCell !== undefined && !isWalkableCell(cellX, cellY)) {
      return false;
    }
    return !overlapsAnyCollider(px, pz, radius, colliders);
  };

  if (preferredPoints !== undefined) {
    for (const pt of preferredPoints) {
      if (isLegalPoint(pt.x, pt.z)) {
        return { x: pt.x, z: pt.z };
      }
    }
  }

  const originCellX = Math.floor(x);
  const originCellY = Math.floor(mapHeight - z);
  const maxRing = Math.max(mapWidth, mapHeight);

  for (let ring = 0; ring <= maxRing; ring += 1) {
    let bestX = 0;
    let bestZ = 0;
    let bestDistSq = Number.POSITIVE_INFINITY;
    for (let dx = -ring; dx <= ring; dx += 1) {
      for (let dy = -ring; dy <= ring; dy += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) {
          continue;
        }
        const cx = originCellX + dx;
        const cy = originCellY + dy;
        if (cx < 0 || cx >= mapWidth || cy < 0 || cy >= mapHeight) {
          continue;
        }
        const wx = cx + 0.5;
        const wz = mapHeight - cy - 0.5;
        if (!isLegalPoint(wx, wz)) {
          continue;
        }
        const distSq = (wx - x) * (wx - x) + (wz - z) * (wz - z);
        if (distSq < bestDistSq) {
          bestX = wx;
          bestZ = wz;
          bestDistSq = distSq;
        }
      }
    }
    if (Number.isFinite(bestDistSq)) {
      return { x: bestX, z: bestZ };
    }
  }

  return resolveCircleMove(x, z, 0, 0, radius, colliders);
}

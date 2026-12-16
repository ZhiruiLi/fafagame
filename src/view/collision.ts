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

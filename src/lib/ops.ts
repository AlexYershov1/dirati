import { nanoid } from 'nanoid';
import { CATALOG_BY_KEY } from '../catalog';
import type { Op, Opening, Plan, Room, Wall, Item } from '../types';

export const newId = (prefix: string) => `${prefix}_${nanoid(6)}`;

export const DEFAULT_WALL_COLOR = '#f3f1ec';

export function wallLength(w: Pick<Wall, 'a' | 'b'>) {
  return Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z);
}

const clampNum = (v: unknown, fallback: number, min = -1e6, max = 1e6) => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.min(max, Math.max(min, n));
};

function normWall(w: Partial<Wall> & { a: Wall['a']; b: Wall['b'] }): Wall {
  return {
    id: w.id || newId('w'),
    a: { x: clampNum(w.a.x, 0), z: clampNum(w.a.z, 0) },
    b: { x: clampNum(w.b.x, 0), z: clampNum(w.b.z, 0) },
    thickness: clampNum(w.thickness, w.exterior ? 0.25 : 0.12, 0.05, 1),
    height: clampNum(w.height, 2.7, 0.3, 6),
    color: w.color || DEFAULT_WALL_COLOR,
    exterior: !!w.exterior,
  };
}

function normOpening(o: Partial<Opening> & { wallId: string; type: Opening['type'] }, wall?: Wall): Opening {
  const isDoor = o.type === 'door' || o.type === 'opening';
  const len = wall ? wallLength(wall) : 10;
  const width = clampNum(o.width, isDoor ? 0.9 : 1.2, 0.3, Math.max(0.3, len));
  return {
    id: o.id || newId('o'),
    wallId: o.wallId,
    type: o.type,
    width,
    offset: clampNum(o.offset, len / 2, width / 2, Math.max(width / 2, len - width / 2)),
    height: clampNum(o.height, isDoor ? 2.1 : 1.3, 0.3, 5),
    sill: clampNum(o.sill, isDoor ? 0 : 0.9, 0, 4),
  };
}

function normItem(i: Partial<Item> & { type: string; x: number; z: number }): Item {
  return {
    id: i.id || newId('i'),
    type: i.type,
    x: clampNum(i.x, 0),
    z: clampNum(i.z, 0),
    rotation: clampNum(i.rotation, 0, -3600, 3600),
    ...(i.color ? { color: i.color } : {}),
    ...(i.accent ? { accent: i.accent } : {}),
    ...(i.flip ? { flip: true } : {}),
    ...(i.seatDepth ? { seatDepth: clampNum(i.seatDepth, 0.6, 0.2, 3) } : {}),
    ...(i.elevation != null && Number.isFinite(i.elevation) ? { elevation: clampNum(i.elevation, 0, 0, 3) } : {}),
    ...(i.size ? { size: i.size } : {}),
    ...(i.label ? { label: i.label } : {}),
  };
}

function normRoom(r: Partial<Room> & { name: string; polygon: Room['polygon'] }): Room {
  return {
    id: r.id || newId('r'),
    name: r.name,
    polygon: r.polygon.map((p) => ({ x: clampNum(p.x, 0), z: clampNum(p.z, 0) })),
    floorMaterial: r.floorMaterial || 'wood',
    floorColor: r.floorColor || '#c8a47e',
  };
}

/** The old combined "TV unit + TV" (key tv_unit) became two separate items: a TV unit and a TV standing on it. */
function splitOldTvUnit(i: Item): Item[] {
  if (i?.type !== 'tv_unit') return [i];
  const w = i.size?.w;
  return [
    { ...i, type: 'tv_cabinet', size: w ? { w, d: 0.42, h: 0.5 } : undefined },
    { id: newId('i'), type: 'tv', x: i.x, z: i.z, rotation: i.rotation },
  ];
}

export function normalizePlan(p: Partial<Plan> | null | undefined): Plan {
  const walls = (p?.walls ?? []).filter((w) => w?.a && w?.b).map(normWall);
  const byId = new Map(walls.map((w) => [w.id, w]));
  return {
    version: 1,
    walls,
    openings: (p?.openings ?? []).filter((o) => o && byId.has(o.wallId)).map((o) => normOpening(o, byId.get(o.wallId))),
    rooms: (p?.rooms ?? []).filter((r) => r?.polygon?.length >= 3).map(normRoom),
    items: (p?.items ?? []).flatMap(splitOldTvUnit).filter((i) => i && CATALOG_BY_KEY[i.type]).map(normItem),
  };
}

/** Apply a list of operations. Never throws: bad ops are skipped and reported. */
export function applyOps(plan: Plan, ops: Op[]): { plan: Plan; errors: string[] } {
  let p: Plan = structuredClone(plan);
  const errors: string[] = [];

  for (const op of ops) {
    try {
      switch (op.op) {
        case 'addWall':
          p.walls.push(normWall(op.wall));
          break;
        case 'updateWall': {
          const w = p.walls.find((x) => x.id === op.id);
          if (!w) throw new Error(`wall ${op.id} not found`);
          Object.assign(w, normWall({ ...w, ...op.changes, id: w.id }));
          break;
        }
        case 'removeWall':
          p.walls = p.walls.filter((w) => w.id !== op.id);
          p.openings = p.openings.filter((o) => o.wallId !== op.id);
          break;
        case 'addOpening': {
          const wall = p.walls.find((w) => w.id === op.opening.wallId);
          if (!wall) throw new Error(`wall ${op.opening.wallId} not found`);
          p.openings.push(normOpening(op.opening, wall));
          break;
        }
        case 'updateOpening': {
          const o = p.openings.find((x) => x.id === op.id);
          if (!o) throw new Error(`opening ${op.id} not found`);
          const merged = { ...o, ...op.changes, id: o.id };
          Object.assign(o, normOpening(merged, p.walls.find((w) => w.id === merged.wallId)));
          break;
        }
        case 'removeOpening':
          p.openings = p.openings.filter((o) => o.id !== op.id);
          break;
        case 'addItem':
          if (!CATALOG_BY_KEY[op.item.type]) throw new Error(`unknown item type ${op.item.type}`);
          p.items.push(normItem(op.item));
          break;
        case 'updateItem': {
          const i = p.items.find((x) => x.id === op.id);
          if (!i) throw new Error(`item ${op.id} not found`);
          const next = normItem({ ...i, ...op.changes, id: i.id });
          for (const k of Object.keys(i)) if (!(k in next)) delete (i as unknown as Record<string, unknown>)[k]; // e.g. un-mirroring
          Object.assign(i, next);
          break;
        }
        case 'removeItem':
          p.items = p.items.filter((i) => i.id !== op.id);
          break;
        case 'addRoom':
          p.rooms.push(normRoom(op.room));
          break;
        case 'updateRoom': {
          const r = p.rooms.find((x) => x.id === op.id);
          if (!r) throw new Error(`room ${op.id} not found`);
          Object.assign(r, normRoom({ ...r, ...op.changes, id: r.id }));
          break;
        }
        case 'removeRoom':
          p.rooms = p.rooms.filter((r) => r.id !== op.id);
          break;
        case 'paintWalls':
          for (const w of p.walls) if (op.wallIds === 'all' || op.wallIds.includes(w.id)) w.color = op.color;
          break;
        case 'scalePlan': {
          const f = clampNum(op.factor, 1, 0.05, 20);
          const s = (v: { x: number; z: number }) => ({ x: v.x * f, z: v.z * f });
          p.walls.forEach((w) => { w.a = s(w.a); w.b = s(w.b); });
          p.openings.forEach((o) => { o.offset *= f; });
          p.rooms.forEach((r) => { r.polygon = r.polygon.map(s); });
          p.items.forEach((i) => { i.x *= f; i.z *= f; });
          break;
        }
        case 'replacePlan':
          p = normalizePlan(op.plan);
          break;
        default:
          throw new Error(`unknown op ${(op as { op?: string }).op}`);
      }
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  return { plan: p, errors };
}

/** Bounding box of the plan, used to center the camera. */
export function planBounds(p: Plan) {
  const pts = [
    ...p.walls.flatMap((w) => [w.a, w.b]),
    ...p.rooms.flatMap((r) => r.polygon),
    ...p.items.map((i) => ({ x: i.x, z: i.z })),
  ];
  if (!pts.length) return { minX: -5, maxX: 5, minZ: -5, maxZ: 5, cx: 0, cz: 0, size: 10 };
  const xs = pts.map((v) => v.x), zs = pts.map((v) => v.z);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
  return { minX, maxX, minZ, maxZ, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2, size: Math.max(maxX - minX, maxZ - minZ, 4) };
}

/** A compact text description of the plan for the AI (ids + geometry, rounded). */
function pointInPoly(x: number, z: number, poly: { x: number; z: number }[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

export function roomAt(p: Plan, x: number, z: number): Room | undefined {
  return p.rooms.find((rm) => pointInPoly(x, z, rm.polygon));
}

/** Names of the spaces on each side of a wall, sampled at several points along it ("outside" if none). */
function wallSides(p: Plan, w: Wall): string[] {
  const len = wallLength(w) || 1;
  const nx = -(w.b.z - w.a.z) / len, nz = (w.b.x - w.a.x) / len;
  const d = w.thickness / 2 + 0.2;
  const names = new Set<string>();
  for (const t of [0.25, 0.5, 0.75]) {
    const mx = w.a.x + (w.b.x - w.a.x) * t, mz = w.a.z + (w.b.z - w.a.z) * t;
    for (const s of [1, -1]) names.add(roomAt(p, mx + nx * d * s, mz + nz * d * s)?.name ?? 'outside');
  }
  return [...names];
}

export function planForAI(p: Plan) {
  const r = (n: number) => Math.round(n * 100) / 100;
  const dir = (w: Wall) => (Math.abs(w.b.x - w.a.x) >= Math.abs(w.b.z - w.a.z) ? 'east-west' : 'north-south');
  return {
    walls: p.walls.map((w) => ({
      id: w.id, a: { x: r(w.a.x), z: r(w.a.z) }, b: { x: r(w.b.x), z: r(w.b.z) }, len: r(wallLength(w)), runs: dir(w),
      between: wallSides(p, w), thickness: w.thickness, height: w.height, color: w.color, exterior: w.exterior,
    })),
    openings: p.openings.map((o) => {
      const w = p.walls.find((x) => x.id === o.wallId);
      return { ...o, offset: r(o.offset), between: w ? wallSides(p, w) : undefined };
    }),
    rooms: p.rooms.map((rm) => ({ ...rm, polygon: rm.polygon.map((v) => ({ x: r(v.x), z: r(v.z) })) })),
    items: p.items.map((i) => ({ ...i, x: r(i.x), z: r(i.z), room: roomAt(p, i.x, i.z)?.name })),
  };
}

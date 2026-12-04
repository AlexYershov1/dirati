import type { Plan, Room } from '../types';
import type { DetectResult } from './detectWalls';
import { newId, DEFAULT_WALL_COLOR } from './ops';

const FLOOR: Record<Room['floorMaterial'], string> = { wood: '#c8a47e', tile: '#dfe3e6', marble: '#e9e6e1', concrete: '#a9a9a9', carpet: '#8a8f9a' };

export interface RoomLabel { name: string; floorMaterial?: Room['floorMaterial'] }

/** Detected pixels → meters. Room i gets labels[i] if given. */
export function planFromDetection(d: DetectResult, labels: (RoomLabel | undefined)[] = []): Plan {
  const m = d.metersPerPx;
  const r3 = (v: number) => Math.round(v * m * 1000) / 1000;
  const wallIds = d.walls.map(() => newId('w'));
  const walls = d.walls.map((w, i) => ({
    id: wallIds[i],
    a: { x: r3(w.a.x), z: r3(w.a.y) },
    b: { x: r3(w.b.x), z: r3(w.b.y) },
    thickness: Math.min(0.6, Math.max(0.06, Math.round(w.thickness * m * 100) / 100)),
    height: 2.7,
    color: DEFAULT_WALL_COLOR,
    exterior: w.exterior,
  }));
  const openings = d.openings.map((o) => {
    const window = o.type === 'window';
    return {
      id: newId('o'),
      wallId: wallIds[o.wall],
      type: o.type,
      offset: Math.round(o.offset * m * 100) / 100,
      width: Math.round(o.width * m * 100) / 100,
      height: window ? 1.3 : 2.1,
      sill: window ? 0.9 : 0,
    };
  });
  const rooms = d.rooms.map((rm, i) => {
    const lab = labels[i];
    const mat = lab?.floorMaterial && FLOOR[lab.floorMaterial] ? lab.floorMaterial : 'wood';
    return {
      id: newId('r'),
      name: lab?.name?.trim() || `Room ${i + 1}`,
      polygon: rm.polygon.map((p) => ({ x: r3(p.x), z: r3(p.y) })),
      floorMaterial: mat,
      floorColor: FLOOR[mat],
    };
  });
  return { version: 1, walls, openings, rooms, items: [] };
}

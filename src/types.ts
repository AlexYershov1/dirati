// All units are METERS. The floor is the X/Z plane, Y is up.
// The 2D plan's "x" maps to world X, the plan's "y" (down the page) maps to world Z.

export interface Vec2 {
  x: number;
  z: number;
}

export interface Wall {
  id: string;
  a: Vec2;
  b: Vec2;
  thickness: number; // default 0.15 interior, 0.25 exterior
  height: number; // default 2.7
  color: string; // hex
  exterior?: boolean;
}

export type OpeningType = 'door' | 'window' | 'opening';

export interface Opening {
  id: string;
  wallId: string;
  type: OpeningType;
  offset: number; // distance (m) from wall.a to the CENTER of the opening, along the wall
  width: number;
  height: number;
  sill: number; // bottom height above floor (0 for doors)
}

export type FloorMaterial = 'wood' | 'tile' | 'concrete' | 'carpet' | 'marble';

export interface Room {
  id: string;
  name: string;
  polygon: Vec2[];
  floorMaterial: FloorMaterial;
  floorColor: string;
}

export interface Item {
  id: string;
  type: string; // key in CATALOG
  x: number;
  z: number;
  rotation: number; // degrees around Y
  color?: string;
  /** second color, e.g. a kitchen cabinet's countertop */
  accent?: string;
  /** Mirror the piece left-right (e.g. a corner sofa with the chaise on the other side). */
  flip?: boolean;
  /** Corner sofa: depth of the main seat (m); the item's depth is the length of the L's short side. */
  seatDepth?: number;
  /** Height above the floor (m), overriding the catalog default — e.g. a shelf hung on the wall. */
  elevation?: number;
  // Optional override of catalog size (meters)
  size?: { w: number; d: number; h: number };
  label?: string;
}

export interface Plan {
  version: 1;
  walls: Wall[];
  openings: Opening[];
  rooms: Room[];
  items: Item[];
}

export const emptyPlan = (): Plan => ({ version: 1, walls: [], openings: [], rooms: [], items: [] });

// Operations: the single language both the UI and the AI use to change a plan.
// Every edit goes through applyOps(), which makes undo/redo and AI edits uniform.
export type Op =
  | { op: 'addWall'; wall: Partial<Wall> & { a: Vec2; b: Vec2 } }
  | { op: 'updateWall'; id: string; changes: Partial<Omit<Wall, 'id'>> }
  | { op: 'removeWall'; id: string }
  | { op: 'addOpening'; opening: Partial<Opening> & { wallId: string; type: OpeningType } }
  | { op: 'updateOpening'; id: string; changes: Partial<Omit<Opening, 'id'>> }
  | { op: 'removeOpening'; id: string }
  | { op: 'addItem'; item: Partial<Item> & { type: string; x: number; z: number } }
  | { op: 'updateItem'; id: string; changes: Partial<Omit<Item, 'id'>> }
  | { op: 'removeItem'; id: string }
  | { op: 'addRoom'; room: Partial<Room> & { name: string; polygon: Vec2[] } }
  | { op: 'updateRoom'; id: string; changes: Partial<Omit<Room, 'id'>> }
  | { op: 'removeRoom'; id: string }
  | { op: 'paintWalls'; wallIds: string[] | 'all'; color: string }
  | { op: 'scalePlan'; factor: number }
  | { op: 'replacePlan'; plan: Plan };

export type Selection =
  | { kind: 'wall'; id: string }
  | { kind: 'opening'; id: string }
  | { kind: 'item'; id: string }
  | { kind: 'room'; id: string }
  | null;

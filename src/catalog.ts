// Furniture & decor built from simple primitives, so no 3D model files or Blender are needed.
// Each part is expressed in FRACTIONS of the item's size, so resizing an item just works:
//   p = center position: x,z in [-0.5..0.5] of width/depth, y in [0..1] of height
//   d = dimensions as fractions of [w, h, d]
//   c = 'main' (item color), 'accent', or a fixed hex color

export type Part = {
  s: 'box' | 'cyl' | 'sphere' | 'pill';
  p: [number, number, number];
  d: [number, number, number];
  c?: 'main' | 'accent' | string;
};

export interface CatalogEntry {
  key: string;
  name: string;
  category: 'Living' | 'Bedroom' | 'Kitchen' | 'Dining' | 'Bathroom' | 'Office' | 'Decor' | 'Kids';
  size: { w: number; d: number; h: number }; // meters
  color: string;
  accent?: string;
  parts: Part[];
  emoji: string;
  wallMounted?: boolean; // y offset applied (e.g. wall cabinets)
  elevation?: number; // meters above floor
  surface?: boolean; // other things (a TV, a lamp…) can stand on top of it
  onSurface?: boolean; // stands on top of a surface item when placed over one
  accentLabel?: string; // what the second color is called in the editor (e.g. "Countertop")
  niche?: { at: number; fits: 'oven' | 'fridge' }; // open niche for an appliance; its floor is at this fraction of the height
  inNiche?: 'oven' | 'fridge'; // an appliance that slots into a matching niche cabinet when dropped on one
  /** Parts that depend on per-item settings (e.g. a corner sofa's seat depth); falls back to `parts`. */
  partsFor?: (item: { seatDepth?: number }, size: { w: number; d: number; h: number }) => Part[];
  /** Shows a separate "Seat depth" field: the depth stays the length of the L's short side. */
  hasSeatDepth?: boolean;
}

/** Corner sofa: the seat depth is set apart from the depth, so the L's short side can be made longer or shorter on its own. */
function cornerSofaParts(item: { seatDepth?: number }, s: { w: number; d: number; h: number }): Part[] {
  const f = Math.min(Math.max((item.seatDepth ?? s.d / 2) / s.d, 0.2), 0.95); // seat depth as a fraction of the L's length
  const back = Math.min(0.12 / s.d, f * 0.25);
  return [
    box([0, 0.27, -0.5 + f / 2], [1, 0.3, f]),
    box([0, 0.6, -0.5 + back / 2], [1, 0.6, back]),
    box([0.33, 0.27, f / 2], [0.34, 0.3, 1 - f]),
    box([0.46, 0.6, 0.0], [0.08, 0.6, 1]),
  ];
}

const box = (p: Part['p'], d: Part['d'], c: Part['c'] = 'main'): Part => ({ s: 'box', p, d, c });
const cyl = (p: Part['p'], d: Part['d'], c: Part['c'] = 'main'): Part => ({ s: 'cyl', p, d, c });
/** "Rectangular oval" slab: a rounded rectangle whose corner radius is 40% of the depth, so the ends stay soft when the table is made longer. */
const pill = (p: Part['p'], d: Part['d'], c: Part['c'] = 'main'): Part => ({ s: 'pill', p, d, c });
const sph = (p: Part['p'], d: Part['d'], c: Part['c'] = 'main'): Part => ({ s: 'sphere', p, d, c });

const legs4 = (h: number, t = 0.06, c: Part['c'] = 'accent'): Part[] =>
  [
    [-0.45, -0.45],
    [0.45, -0.45],
    [-0.45, 0.45],
    [0.45, 0.45],
  ].map(([x, z]) => box([x, h / 2, z], [t, h, t], c));

export const CATALOG: CatalogEntry[] = [
  // ---------- Living ----------
  {
    key: 'sofa', name: 'Sofa (3-seat)', category: 'Living', emoji: '🛋️',
    size: { w: 2.2, d: 0.9, h: 0.85 }, color: '#8a9bb0', accent: '#3b3b3b',
    parts: [
      box([0, 0.27, 0.05], [1, 0.3, 0.9]),
      box([0, 0.6, -0.4], [1, 0.6, 0.2]),
      box([-0.46, 0.45, 0.05], [0.08, 0.35, 0.9]),
      box([0.46, 0.45, 0.05], [0.08, 0.35, 0.9]),
      box([0, 0.06, 0], [0.96, 0.12, 0.9], 'accent'),
    ],
  },
  {
    key: 'corner_sofa', name: 'Corner sofa', category: 'Living', emoji: '🛋️',
    size: { w: 2.6, d: 1.8, h: 0.85 }, color: '#b9a690', accent: '#3b3b3b',
    partsFor: cornerSofaParts, hasSeatDepth: true,
    parts: [
      box([0, 0.27, -0.25], [1, 0.3, 0.5]),
      box([0, 0.6, -0.45], [1, 0.6, 0.1]),
      box([0.33, 0.27, 0.25], [0.34, 0.3, 0.5]),
      box([0.46, 0.6, 0.0], [0.08, 0.6, 1]),
    ],
  },
  {
    key: 'armchair', name: 'Armchair', category: 'Living', emoji: '💺',
    size: { w: 0.85, d: 0.85, h: 0.9 }, color: '#c27c5a', accent: '#3b2a1e',
    parts: [
      box([0, 0.3, 0.05], [1, 0.25, 0.9]),
      box([0, 0.62, -0.4], [1, 0.6, 0.2]),
      box([-0.43, 0.5, 0.05], [0.14, 0.3, 0.9]),
      box([0.43, 0.5, 0.05], [0.14, 0.3, 0.9]),
      ...legs4(0.2, 0.06),
    ],
  },
  {
    key: 'coffee_table', name: 'Coffee table', category: 'Living', emoji: '🟫',
    size: { w: 1.1, d: 0.6, h: 0.42 }, color: '#a47551', accent: '#2b2b2b',
    parts: [box([0, 0.94, 0], [1, 0.12, 1]), ...legs4(0.9, 0.05)],
  },
  {
    key: 'tv_cabinet', name: 'TV unit', category: 'Living', emoji: '🗄️',
    size: { w: 1.8, d: 0.42, h: 0.5 }, color: '#f2efe9', accent: '#b9b2a6', surface: true,
    parts: [
      box([0, 0.55, 0], [1, 0.9, 1]),
      box([0, 0.05, 0], [0.96, 0.1, 0.9], 'accent'),
      box([-0.25, 0.55, 0.5], [0.48, 0.8, 0.02], 'main'),
      box([0.25, 0.55, 0.5], [0.48, 0.8, 0.02], 'main'),
      box([0, 0.55, 0.51], [0.004, 0.8, 0.02], 'accent'),
    ],
  },
  {
    key: 'tv', name: 'TV (55")', category: 'Living', emoji: '📺',
    size: { w: 1.23, d: 0.25, h: 0.78 }, color: '#111111', accent: '#2b2b2b', onSurface: true,
    parts: [
      box([0, 0.015, 0], [0.4, 0.03, 1], 'accent'),
      box([0, 0.08, -0.1], [0.08, 0.12, 0.2], 'accent'),
      box([0, 0.56, -0.1], [1, 0.88, 0.24], 'accent'),
      box([0, 0.56, 0.03], [0.97, 0.84, 0.02]),
    ],
  },
  {
    key: 'tv_wall', name: 'Wall-mounted TV (55")', category: 'Living', emoji: '📺',
    size: { w: 1.23, d: 0.06, h: 0.71 }, color: '#111111', accent: '#2b2b2b', elevation: 0.95,
    parts: [
      box([0, 0.5, -0.1], [1, 1, 0.8], 'accent'),
      box([0, 0.5, 0.35], [0.97, 0.94, 0.15]),
    ],
  },
  {
    key: 'bookshelf', name: 'Bookshelf', category: 'Living', emoji: '📚',
    size: { w: 0.9, d: 0.35, h: 2.0 }, color: '#d8c3a5', accent: '#5b6c8f',
    parts: [
      box([-0.48, 0.5, 0], [0.04, 1, 1]), box([0.48, 0.5, 0], [0.04, 1, 1]),
      box([0, 0.5, -0.48], [1, 1, 0.04]),
      ...[0.01, 0.25, 0.5, 0.75, 0.99].map((y) => box([0, y, 0], [1, 0.02, 1])),
      box([-0.1, 0.36, 0.05], [0.6, 0.18, 0.8], 'accent'),
      box([0.15, 0.61, 0.05], [0.5, 0.18, 0.8], '#a14b3b'),
    ],
  },
  {
    key: 'rug', name: 'Rug', category: 'Decor', emoji: '🟪',
    size: { w: 2.0, d: 1.4, h: 0.01 }, color: '#c9b8a6',
    parts: [box([0, 0.5, 0], [1, 1, 1])],
  },
  {
    key: 'plant', name: 'Plant', category: 'Decor', emoji: '🪴',
    size: { w: 0.5, d: 0.5, h: 1.3 }, color: '#4f7d4a', accent: '#d9d4cc',
    parts: [cyl([0, 0.15, 0], [0.6, 0.3, 0.6], 'accent'), sph([0, 0.62, 0], [1, 0.7, 1])],
  },
  {
    key: 'floor_lamp', name: 'Floor lamp', category: 'Decor', emoji: '💡',
    size: { w: 0.4, d: 0.4, h: 1.7 }, color: '#f5e6c8', accent: '#222222',
    parts: [cyl([0, 0.01, 0], [0.8, 0.02, 0.8], 'accent'), cyl([0, 0.45, 0], [0.06, 0.9, 0.06], 'accent'), cyl([0, 0.9, 0], [1, 0.2, 1])],
  },
  {
    key: 'wall_art', name: 'Wall art', category: 'Decor', emoji: '🖼️',
    size: { w: 0.9, d: 0.04, h: 0.6 }, color: '#e3b04b', accent: '#222222', elevation: 1.3,
    parts: [box([0, 0.5, 0], [1, 1, 1], 'accent'), box([0, 0.5, 0.3], [0.9, 0.88, 0.5])],
  },
  {
    key: 'mirror', name: 'Mirror', category: 'Decor', emoji: '🪞',
    size: { w: 0.6, d: 0.03, h: 0.9 }, color: '#cfe3ea', accent: '#b08d57', elevation: 1.0,
    parts: [box([0, 0.5, 0], [1, 1, 1], 'accent'), box([0, 0.5, 0.3], [0.9, 0.93, 0.5])],
  },
  {
    key: 'curtains', name: 'Curtains', category: 'Decor', emoji: '🪟',
    size: { w: 2.0, d: 0.1, h: 2.5 }, color: '#e8dccb',
    parts: [box([-0.38, 0.5, 0], [0.24, 1, 1]), box([0.38, 0.5, 0], [0.24, 1, 1]), box([0, 0.99, 0], [1.05, 0.02, 0.5], '#555555')],
  },

  // ---------- Bedroom ----------
  {
    key: 'bed_double', name: 'Double bed', category: 'Bedroom', emoji: '🛏️',
    size: { w: 1.7, d: 2.1, h: 1.0 }, color: '#f4f1ea', accent: '#8b6f4e',
    parts: [
      box([0, 0.2, 0.02], [1, 0.4, 0.96], 'accent'),
      box([0, 0.48, 0.03], [0.96, 0.16, 0.92]),
      box([0, 0.6, -0.48], [1, 1.2, 0.04], 'accent'),
      box([-0.24, 0.6, -0.36], [0.38, 0.1, 0.12], '#ffffff'),
      box([0.24, 0.6, -0.36], [0.38, 0.1, 0.12], '#ffffff'),
    ],
  },
  {
    key: 'bed_single', name: 'Single bed', category: 'Bedroom', emoji: '🛏️',
    size: { w: 0.95, d: 2.0, h: 0.9 }, color: '#e9eef5', accent: '#8b6f4e',
    parts: [box([0, 0.22, 0.02], [1, 0.44, 0.96], 'accent'), box([0, 0.5, 0.03], [0.96, 0.18, 0.92]), box([0, 0.55, -0.48], [1, 1.1, 0.04], 'accent')],
  },
  {
    key: 'nightstand', name: 'Nightstand', category: 'Bedroom', emoji: '🗄️',
    size: { w: 0.5, d: 0.4, h: 0.55 }, color: '#8b6f4e', accent: '#d6c7b2',
    parts: [box([0, 0.5, 0], [1, 1, 1]), box([0, 0.7, 0.5], [0.8, 0.02, 0.02], 'accent')],
  },
  {
    key: 'wardrobe', name: 'Wardrobe', category: 'Bedroom', emoji: '🚪',
    size: { w: 1.8, d: 0.6, h: 2.4 }, color: '#efe8dc', accent: '#9a8b78',
    parts: [box([0, 0.5, 0], [1, 1, 1]), box([0, 0.5, 0.5], [0.005, 0.98, 0.02], 'accent'), box([-0.04, 0.5, 0.52], [0.01, 0.12, 0.04], 'accent'), box([0.04, 0.5, 0.52], [0.01, 0.12, 0.04], 'accent')],
  },
  {
    key: 'dresser', name: 'Dresser', category: 'Bedroom', emoji: '🗄️',
    size: { w: 1.2, d: 0.5, h: 0.85 }, color: '#b48a62', accent: '#e8d8c0',
    parts: [box([0, 0.5, 0], [1, 1, 1]), ...[0.25, 0.55, 0.85].map((y) => box([0, y, 0.5], [0.9, 0.02, 0.02], 'accent'))],
  },

  // ---------- Kids ----------
  {
    key: 'crib', name: 'Baby crib', category: 'Kids', emoji: '👶',
    size: { w: 0.7, d: 1.3, h: 0.95 }, color: '#ffffff', accent: '#f1f4f8',
    parts: [
      box([0, 0.35, 0], [0.96, 0.1, 0.96], 'accent'),
      ...[-0.48, 0.48].map((x) => box([x, 0.5, 0], [0.04, 1, 1])),
      ...[-0.48, 0.48].map((z) => box([0, 0.5, z], [1, 1, 0.04])),
    ],
  },
  {
    key: 'changing_table', name: 'Changing table', category: 'Kids', emoji: '🧷',
    size: { w: 0.9, d: 0.55, h: 0.95 }, color: '#f3f0eb', accent: '#cbe3e0',
    parts: [box([0, 0.45, 0], [1, 0.9, 1]), box([0, 0.95, 0], [0.95, 0.1, 0.95], 'accent')],
  },

  // ---------- Dining ----------
  {
    key: 'dining_table', name: 'Dining table', category: 'Dining', emoji: '🍽️',
    size: { w: 1.8, d: 0.9, h: 0.75 }, color: '#9c7451', accent: '#2b2b2b',
    parts: [box([0, 0.97, 0], [1, 0.06, 1]), ...legs4(0.94, 0.05)],
  },
  {
    key: 'oval_table', name: 'Oval dining table (extendable)', category: 'Dining', emoji: '🍽️',
    size: { w: 1.8, d: 0.95, h: 0.75 }, color: '#2b2d30', accent: '#1f2022',
    parts: [
      pill([0, 0.97, 0], [1, 0.06, 1]),
      pill([0, 0.91, 0], [0.94, 0.06, 0.9]),
      box([0, 0.46, 0], [0.24, 0.88, 0.34], 'accent'),
    ],
  },
  {
    key: 'round_table', name: 'Round table', category: 'Dining', emoji: '⚪',
    size: { w: 1.1, d: 1.1, h: 0.75 }, color: '#e6dccd', accent: '#2b2b2b',
    parts: [cyl([0, 0.97, 0], [1, 0.06, 1]), cyl([0, 0.5, 0], [0.08, 0.94, 0.08], 'accent'), cyl([0, 0.02, 0], [0.5, 0.04, 0.5], 'accent')],
  },
  {
    key: 'chair', name: 'Chair', category: 'Dining', emoji: '🪑',
    size: { w: 0.45, d: 0.5, h: 0.9 }, color: '#d9c5a6', accent: '#2b2b2b',
    parts: [box([0, 0.5, 0.05], [1, 0.06, 0.9]), box([0, 0.75, -0.45], [1, 0.5, 0.08]), ...legs4(0.48, 0.07)],
  },
  {
    key: 'bar_stool', name: 'Bar stool', category: 'Dining', emoji: '🪑',
    size: { w: 0.4, d: 0.4, h: 0.75 }, color: '#2f2f2f', accent: '#b8865b',
    parts: [cyl([0, 0.96, 0], [1, 0.08, 1], 'accent'), cyl([0, 0.5, 0], [0.12, 0.92, 0.12]), cyl([0, 0.02, 0], [0.8, 0.04, 0.8])],
  },

  // ---------- Kitchen ----------
  {
    key: 'kitchen_base', name: 'Base cabinet + counter', category: 'Kitchen', emoji: '🧱',
    size: { w: 0.6, d: 0.6, h: 0.9 }, color: '#ffffff', accent: '#3a3a3a', accentLabel: 'Countertop', surface: true,
    parts: [box([0, 0.08, 0.02], [1, 0.1, 0.92], '#2a2a2a'), box([0, 0.5, 0], [1, 0.84, 1]), box([0, 0.97, 0.02], [1.0, 0.05, 1.04], 'accent')],
  },
  {
    key: 'kitchen_wall', name: 'Wall cabinet', category: 'Kitchen', emoji: '🗃️',
    size: { w: 0.6, d: 0.35, h: 0.7 }, color: '#ffffff', elevation: 1.45,
    parts: [box([0, 0.5, 0], [1, 1, 1])],
  },
  {
    key: 'sink', name: 'Sink cabinet', category: 'Kitchen', emoji: '🚰',
    size: { w: 0.8, d: 0.6, h: 0.9 }, color: '#ffffff', accent: '#3a3a3a', accentLabel: 'Countertop',
    parts: [box([0, 0.5, 0], [1, 0.84, 1]), box([0, 0.97, 0.02], [1, 0.05, 1.04], 'accent'), box([0, 0.98, 0.05], [0.6, 0.06, 0.6], '#c7ccd1'), cyl([0, 1.1, -0.35], [0.05, 0.25, 0.05], '#c7ccd1')],
  },
  {
    key: 'stove', name: 'Oven + cooktop', category: 'Kitchen', emoji: '🔥',
    size: { w: 0.6, d: 0.6, h: 0.9 }, color: '#d7d9dc', accent: '#111111', accentLabel: 'Cooktop & door',
    parts: [box([0, 0.5, 0], [1, 0.9, 1]), box([0, 0.45, 0.5], [0.8, 0.4, 0.02], 'accent'), box([0, 0.97, 0], [1, 0.05, 1], 'accent')],
  },
  {
    key: 'fridge', name: 'Fridge', category: 'Kitchen', emoji: '🧊',
    size: { w: 0.7, d: 0.7, h: 1.9 }, color: '#d7d9dc', accent: '#8a8d91', inNiche: 'fridge',
    parts: [box([0, 0.5, 0], [1, 1, 1]), box([0, 0.62, 0.5], [1, 0.005, 0.02], 'accent'), box([0.4, 0.75, 0.52], [0.03, 0.15, 0.04], 'accent')],
  },
  {
    key: 'dishwasher', name: 'Dishwasher', category: 'Kitchen', emoji: '🍽️',
    size: { w: 0.6, d: 0.6, h: 0.9 }, color: '#d7d9dc', accent: '#3a3a3a', accentLabel: 'Countertop', surface: true,
    parts: [box([0, 0.5, 0], [1, 0.9, 1]), box([0, 0.97, 0.02], [1, 0.05, 1.04], 'accent')],
  },
  {
    key: 'kitchen_island', name: 'Kitchen island', category: 'Kitchen', emoji: '🏝️',
    size: { w: 2.0, d: 1.0, h: 0.92 }, color: '#5f6f63', accent: '#eae6df', accentLabel: 'Countertop', surface: true,
    parts: [box([0, 0.47, 0], [0.96, 0.92, 0.85]), box([0, 0.97, 0], [1, 0.06, 1], 'accent')],
  },
  {
    key: 'cooktop', name: 'Cooktop (on a counter)', category: 'Kitchen', emoji: '🍳',
    size: { w: 0.6, d: 0.52, h: 0.04 }, color: '#151515', accent: '#5a5a5a', onSurface: true,
    parts: [
      box([0, 0.5, 0], [1, 1, 1]),
      ...[[-0.25, -0.22], [0.25, -0.22], [-0.25, 0.22], [0.25, 0.22]].map(([x, z]) => cyl([x, 1.05, z], [0.32, 0.1, 0.37], 'accent')),
    ],
  },
  {
    key: 'tall_oven', name: 'Tall cabinet – oven niche', category: 'Kitchen', emoji: '🗄️',
    size: { w: 0.6, d: 0.6, h: 2.2 }, color: '#ffffff', niche: { at: 0.8 / 2.2, fits: 'oven' },
    parts: [
      box([0, 0.4 / 2.2, 0], [1, 0.8 / 2.2, 1]), // cabinets below the oven
      box([0, 1.8 / 2.2, 0], [1, 0.8 / 2.2, 1]), // cabinets above
      box([-0.485, 0.5, 0], [0.03, 0.6 / 2.2, 1]), box([0.485, 0.5, 0], [0.03, 0.6 / 2.2, 1]), // niche sides
      box([0, 0.5, -0.48], [0.94, 0.6 / 2.2, 0.04]), // niche back
      box([0, 0.4 / 2.2, 0.505], [0.004, 0.75 / 2.2, 0.01], '#d0d0d0'), box([0, 1.8 / 2.2, 0.505], [0.004, 0.75 / 2.2, 0.01], '#d0d0d0'), // door gaps
    ],
  },
  {
    key: 'tall_fridge', name: 'Tall cabinet – fridge niche', category: 'Kitchen', emoji: '🗄️',
    size: { w: 0.76, d: 0.7, h: 2.3 }, color: '#ffffff', niche: { at: 0, fits: 'fridge' },
    parts: [
      box([0, 2.11 / 2.3, 0], [1, 0.38 / 2.3, 1]), // cabinet above the fridge
      box([-0.487, 0.96 / 2.3, 0], [0.026, 1.92 / 2.3, 1]), box([0.487, 0.96 / 2.3, 0], [0.026, 1.92 / 2.3, 1]), // side panels
    ],
  },
  {
    key: 'built_in_oven', name: 'Built-in oven', category: 'Kitchen', emoji: '♨️',
    size: { w: 0.56, d: 0.55, h: 0.59 }, color: '#2b2b2b', accent: '#c7ccd1', inNiche: 'oven',
    parts: [
      box([0, 0.5, 0], [1, 1, 1]),
      box([0, 0.42, 0.505], [0.8, 0.55, 0.01], '#0d0d0d'), // door glass
      box([0, 0.85, 0.53], [0.7, 0.04, 0.04], 'accent'), // handle
    ],
  },
  {
    key: 'range_hood', name: 'Range hood', category: 'Kitchen', emoji: '💨',
    size: { w: 0.6, d: 0.5, h: 0.6 }, color: '#c7ccd1', elevation: 1.6,
    parts: [box([0, 0.1, 0], [1, 0.2, 1]), box([0, 0.6, -0.2], [0.4, 0.8, 0.4])],
  },

  // ---------- Bathroom ----------
  {
    key: 'toilet', name: 'Toilet', category: 'Bathroom', emoji: '🚽',
    size: { w: 0.4, d: 0.65, h: 0.8 }, color: '#ffffff',
    parts: [cyl([0, 0.25, 0.12], [0.9, 0.5, 0.7]), box([0, 0.7, -0.38], [1, 0.6, 0.25])],
  },
  {
    key: 'vanity', name: 'Vanity + sink', category: 'Bathroom', emoji: '🚰',
    size: { w: 0.8, d: 0.5, h: 0.85 }, color: '#7d8c84', accent: '#ffffff',
    parts: [box([0, 0.45, 0], [1, 0.85, 1]), box([0, 0.95, 0], [1, 0.1, 1], 'accent')],
  },
  {
    key: 'bathtub', name: 'Bathtub', category: 'Bathroom', emoji: '🛁',
    size: { w: 1.7, d: 0.75, h: 0.58 }, color: '#ffffff', accent: '#dfe9ee',
    parts: [box([0, 0.5, 0], [1, 1, 1]), box([0, 0.9, 0], [0.9, 0.22, 0.8], 'accent')],
  },
  {
    key: 'shower', name: 'Walk-in shower', category: 'Bathroom', emoji: '🚿',
    size: { w: 1.0, d: 1.0, h: 2.0 }, color: '#e9eef0', accent: '#a9c7d4',
    parts: [box([0, 0.01, 0], [1, 0.02, 1]), box([0, 0.5, 0.49], [1, 1, 0.02], 'accent'), cyl([0.3, 0.95, -0.35], [0.2, 0.03, 0.2], '#9aa0a6')],
  },
  {
    key: 'washer', name: 'Washing machine', category: 'Bathroom', emoji: '🫧',
    size: { w: 0.6, d: 0.6, h: 0.85 }, color: '#f4f4f4', accent: '#7a8a99',
    parts: [box([0, 0.5, 0], [1, 1, 1]), cyl([0, 0.5, 0.5], [0.6, 0.6, 0.03], 'accent')],
  },

  // ---------- Office ----------
  {
    key: 'desk', name: 'Desk', category: 'Office', emoji: '🖥️',
    size: { w: 1.4, d: 0.7, h: 0.75 }, color: '#e8e2d6', accent: '#2b2b2b',
    parts: [box([0, 0.97, 0], [1, 0.05, 1]), ...legs4(0.94, 0.04), box([0, 1.3, -0.3], [0.4, 0.55, 0.04], '#111111')],
  },
  {
    key: 'office_chair', name: 'Office chair', category: 'Office', emoji: '🪑',
    size: { w: 0.6, d: 0.6, h: 1.1 }, color: '#2f2f2f', accent: '#6b6b6b',
    parts: [box([0, 0.45, 0], [0.85, 0.08, 0.85]), box([0, 0.75, -0.4], [0.8, 0.5, 0.08]), cyl([0, 0.22, 0], [0.08, 0.4, 0.08], 'accent'), cyl([0, 0.03, 0], [1, 0.05, 1], 'accent')],
  },
];

export const CATALOG_BY_KEY: Record<string, CatalogEntry> = Object.fromEntries(CATALOG.map((c) => [c.key, c]));

export const CATEGORIES = Array.from(new Set(CATALOG.map((c) => c.category)));

export function itemSize(item: { type: string; size?: { w: number; d: number; h: number } }) {
  const entry = CATALOG_BY_KEY[item.type];
  return item.size ?? entry?.size ?? { w: 0.5, d: 0.5, h: 0.5 };
}

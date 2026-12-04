/**
 * Finds walls in an architect's floor plan image without AI.
 *
 * Architect plans draw walls as solid gray (or black) filled bands. We:
 *  1. keep mid-gray pixels (the wall fill), drop white paper, thin black lines and light-gray boxes;
 *  2. "open" the mask (erode + dilate) so thin lines, text and hatching disappear;
 *  3. keep the big cluster of wall pieces (drops title blocks, north arrows, site maps);
 *  4. split the mask into horizontal and vertical wall bands and turn each into a segment;
 *  5. turn short gaps between aligned walls into doors / windows;
 *  6. flood-fill the closed wall layout to find rooms.
 * Works on straight (axis-aligned) walls, which is what nearly all apartment plans use.
 */

export interface DetectInput {
  gray: Uint8Array; // luminance 0..255, row-major
  width: number;
  height: number;
  /** For PDFs: real paper size of one pixel in meters (so standard scales like 1:50 can be tried). */
  paperMetersPerPx?: number;
}

export interface DetectedWall { a: { x: number; y: number }; b: { x: number; y: number }; thickness: number; exterior: boolean }
export interface DetectedOpening { wall: number; type: 'door' | 'window'; offset: number; width: number }
export interface DetectedRoom { polygon: { x: number; y: number }[]; area: number; center: { x: number; y: number } }

export interface DetectResult {
  walls: DetectedWall[]; // pixel units
  openings: DetectedOpening[]; // offset/width in pixels, wall = index into walls
  rooms: DetectedRoom[]; // pixel units, area in px²
  metersPerPx: number;
  scaleNote: string;
  wallPixelShare: number;
}

// ---------------------------------------------------------------- tiny image helpers
function erode(src: Uint8Array, w: number, h: number, r: number) { return minMax(src, w, h, r, true); }
function dilate(src: Uint8Array, w: number, h: number, r: number) { return minMax(src, w, h, r, false); }
/** Separable square min/max filter on a 0/1 mask (counts ones in a sliding window). */
function minMax(src: Uint8Array, w: number, h: number, r: number, isMin: boolean) {
  const need = isMin ? 2 * r + 1 : 1;
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let c = 0; const row = y * w;
    for (let x = -r; x < w + r; x++) {
      const add = x + r, rem = x - r - 1;
      if (add < w && add >= 0) c += src[row + add];
      if (rem >= 0 && rem < w) c -= src[row + rem];
      if (x >= 0 && x < w) tmp[row + x] = (isMin ? c >= need && x - r >= 0 && x + r < w : c >= need) ? 1 : 0;
    }
  }
  for (let x = 0; x < w; x++) {
    let c = 0;
    for (let y = -r; y < h + r; y++) {
      const add = y + r, rem = y - r - 1;
      if (add < h && add >= 0) c += tmp[add * w + x];
      if (rem >= 0 && rem < h) c -= tmp[rem * w + x];
      if (y >= 0 && y < h) out[y * w + x] = (isMin ? c >= need && y - r >= 0 && y + r < h : c >= need) ? 1 : 0;
    }
  }
  return out;
}

/** 4-connected components. Returns labels (0 = background) and per-label stats. */
function components(mask: Uint8Array, w: number, h: number) {
  const lab = new Int32Array(w * h);
  const stats: { area: number; x0: number; y0: number; x1: number; y1: number }[] = [{ area: 0, x0: 0, y0: 0, x1: 0, y1: 0 }];
  const stack = new Int32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (!mask[i] || lab[i]) continue;
    const id = stats.length;
    const s = { area: 0, x0: w, y0: h, x1: 0, y1: 0 };
    let sp = 0; stack[sp++] = i; lab[i] = id;
    while (sp) {
      const p = stack[--sp], x = p % w, y = (p / w) | 0;
      s.area++; if (x < s.x0) s.x0 = x; if (x > s.x1) s.x1 = x; if (y < s.y0) s.y0 = y; if (y > s.y1) s.y1 = y;
      if (x > 0 && mask[p - 1] && !lab[p - 1]) { lab[p - 1] = id; stack[sp++] = p - 1; }
      if (x < w - 1 && mask[p + 1] && !lab[p + 1]) { lab[p + 1] = id; stack[sp++] = p + 1; }
      if (y > 0 && mask[p - w] && !lab[p - w]) { lab[p - w] = id; stack[sp++] = p - w; }
      if (y < h - 1 && mask[p + w] && !lab[p + w]) { lab[p + w] = id; stack[sp++] = p + w; }
    }
    stats.push(s);
  }
  return { lab, stats };
}

function median(a: number[]) { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; }
function mode(a: number[]) {
  const m = new Map<number, number>(); let best = 0, bc = 0;
  for (const v of a) { const c = (m.get(v) || 0) + 1; m.set(v, c); if (c > bc) { bc = c; best = v; } }
  return best;
}

// ---------------------------------------------------------------- main
export function detectWalls({ gray, width: w, height: h, paperMetersPerPx }: DetectInput): DetectResult {
  const N = w * h;

  // 1. wall-fill pixels: pick the gray band that dominates. Most plans fill walls mid-gray; some use black.
  const hist = new Uint32Array(256);
  for (let i = 0; i < N; i++) hist[gray[i]]++;
  // strongest mid-gray peak (paper is ~255, light title boxes ~220, ink 0)
  let peak = -1, peakCount = 0;
  for (let v = 90; v <= 210; v++) if (hist[v] > peakCount) { peakCount = hist[v]; peak = v; }
  const useGray = peak >= 0 && peakCount > N * 0.004;
  const lo = useGray ? Math.max(60, peak - 35) : 0;
  const hi = useGray ? Math.min(212, peak + 22) : 90;
  let mask = new Uint8Array(N);
  for (let i = 0; i < N; i++) { const v = gray[i]; mask[i] = v >= lo && v <= hi ? 1 : 0; }

  // 2. opening: thin strokes (< ~5px) vanish, wall bands survive
  const r = Math.max(2, Math.round(Math.max(w, h) / 1200));
  mask = dilate(erode(mask, w, h, r), w, h, r);

  // 3. keep the main cluster of wall pieces
  {
    const { lab, stats } = components(mask, w, h);
    let big = 0; for (let k = 1; k < stats.length; k++) if (stats[k].area > stats[big].area) big = k;
    if (!big) throw new Error("Couldn't find any walls in this image.");
    const B = stats[big];
    const pad = Math.max(B.x1 - B.x0, B.y1 - B.y0) * 0.15;
    // grow the cluster box with pieces that touch it
    let bx0 = B.x0 - pad, by0 = B.y0 - pad, bx1 = B.x1 + pad, by1 = B.y1 + pad;
    const keep = new Uint8Array(stats.length);
    const minArea = Math.max(r * r * 40, B.area * 0.01);
    for (let pass = 0; pass < 3; pass++) {
      for (let k = 1; k < stats.length; k++) {
        const s = stats[k];
        if (keep[k] || s.area < minArea) continue;
        if (s.x1 < bx0 || s.x0 > bx1 || s.y1 < by0 || s.y0 > by1) continue;
        // skip solid blobs (logos, filled title boxes): walls are long and thin
        const fill = s.area / ((s.x1 - s.x0 + 1) * (s.y1 - s.y0 + 1));
        if (fill > 0.85 && Math.min(s.x1 - s.x0, s.y1 - s.y0) > 12 * r) continue;
        keep[k] = 1;
        bx0 = Math.min(bx0, s.x0 - pad * 0.3); by0 = Math.min(by0, s.y0 - pad * 0.3); bx1 = Math.max(bx1, s.x1 + pad * 0.3); by1 = Math.max(by1, s.y1 + pad * 0.3);
      }
    }
    for (let i = 0; i < N; i++) if (!keep[lab[i]]) mask[i] = 0;
  }

  // 4. horizontal vs vertical bands, by comparing run lengths through each wall pixel
  const hRun = new Uint16Array(N), vRun = new Uint16Array(N);
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < w) {
      if (!mask[y * w + x]) { x++; continue; }
      let e = x; while (e < w && mask[y * w + e]) e++;
      for (let k = x; k < e; k++) hRun[y * w + k] = Math.min(65535, e - x);
      x = e;
    }
  }
  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h) {
      if (!mask[y * w + x]) { y++; continue; }
      let e = y; while (e < h && mask[e * w + x]) e++;
      for (let k = y; k < e; k++) vRun[k * w + x] = Math.min(65535, e - y);
      y = e;
    }
  }
  const hMask = new Uint8Array(N), vMask = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (mask[i]) (hRun[i] >= vRun[i] ? hMask : vMask)[i] = 1;

  type Seg = { horiz: boolean; c: number; s0: number; s1: number; t: number };
  const segs: Seg[] = [];
  for (const horiz of [true, false]) {
    const m = horiz ? hMask : vMask;
    const { lab, stats } = components(m, w, h);
    const cross: number[][] = stats.map(() => []);
    const centers: number[][] = stats.map(() => []);
    // sample thickness (run across the band) and centerline position
    for (let i = 0; i < N; i++) {
      const k = lab[i]; if (!k) continue;
      if ((i * 7) % 5 !== 0) continue; // subsample for speed
      cross[k].push(horiz ? vRun[i] : hRun[i]);
      centers[k].push(horiz ? (i / w) | 0 : i % w);
    }
    for (let k = 1; k < stats.length; k++) {
      const s = stats[k];
      const t = Math.max(2 * r, mode(cross[k]) || (horiz ? s.y1 - s.y0 + 1 : s.x1 - s.x0 + 1));
      const len = horiz ? s.x1 - s.x0 + 1 : s.y1 - s.y0 + 1;
      if (len < t * 0.8 || s.area < t * t * 0.6) continue; // specks
      const c = median(centers[k]);
      segs.push({ horiz, c, s0: horiz ? s.x0 : s.y0, s1: (horiz ? s.x1 : s.y1) + 1, t });
    }
  }
  if (!segs.length) throw new Error("Couldn't find any walls in this image.");

  // merge pieces of the same wall that touch end-to-end on the same line
  segs.sort((p, q) => Number(p.horiz) - Number(q.horiz) || p.c - q.c || p.s0 - q.s0);
  const merged: Seg[] = [];
  for (const s of segs) {
    const last = merged.find((m) => m.horiz === s.horiz && Math.abs(m.c - s.c) <= Math.max(m.t, s.t) * 0.35 && s.s0 <= m.s1 + 1 && s.s1 >= m.s0 - 1 && Math.abs(m.t - s.t) <= Math.max(m.t, s.t) * 0.4);
    if (last) {
      const L1 = last.s1 - last.s0, L2 = s.s1 - s.s0;
      last.c = (last.c * L1 + s.c * L2) / (L1 + L2);
      last.s0 = Math.min(last.s0, s.s0); last.s1 = Math.max(last.s1, s.s1);
    } else merged.push({ ...s });
  }

  // scale: the typical wall is ~10-25cm thick; snap to a standard drawing scale when we know the paper size
  // typical wall thickness = length-weighted median (thin window frames / sills are short, so they don't dominate)
  const byT = merged.map((s) => ({ t: s.t, L: s.s1 - s.s0 })).sort((p, q) => p.t - q.t);
  const totalL = byT.reduce((a, b) => a + b.L, 0);
  let acc = 0, thinT = byT[0].t;
  for (const e of byT) { acc += e.L; if (acc >= totalL * 0.4) { thinT = e.t; break; } }
  let mpp = 0.15 / thinT;
  let scaleNote = 'Scale estimated from wall thickness — check it with "Scale model".';
  if (paperMetersPerPx) {
    let best = 0, bestErr = Infinity;
    for (const S of [20, 25, 50, 75, 100, 125, 150, 200]) {
      const err = Math.abs(Math.log((paperMetersPerPx * S * thinT) / 0.15));
      if (err < bestErr) { bestErr = err; best = S; }
    }
    if (bestErr < Math.log(1.7)) { mpp = paperMetersPerPx * best; scaleNote = `Drawing scale looks like 1:${best}.`; }
  }

  // 5. doors and windows: short gaps between two aligned walls of similar thickness
  const openings: { a: Seg; b: Seg; g0: number; g1: number }[] = [];
  const byLine = [...merged].sort((p, q) => Number(p.horiz) - Number(q.horiz) || p.c - q.c || p.s0 - q.s0);
  for (let i = 0; i < byLine.length; i++) {
    const a = byLine[i];
    let best: Seg | null = null;
    for (const b of byLine) {
      if (b === a || b.horiz !== a.horiz || b.s0 < a.s1) continue;
      if (Math.abs(b.c - a.c) > Math.max(a.t, b.t) * 0.5) continue;
      if (!best || b.s0 < best.s0) best = b;
    }
    if (!best) continue;
    const gap = (best.s0 - a.s1) * mpp;
    if (gap >= 0.55 && gap <= 2.6) openings.push({ a, b: best, g0: a.s1, g1: best.s0 });
  }

  // exterior = touches the outside air (checked after room flood fill below); first build the closed layout
  const closed = new Uint8Array(mask);
  const paint = (s: Seg, s0: number, s1: number, pad = 0) => {
    const half = s.t / 2 + pad;
    for (let u = Math.floor(s0); u < Math.ceil(s1); u++) for (let v = Math.floor(s.c - half); v <= Math.ceil(s.c + half); v++) {
      const x = s.horiz ? u : v, y = s.horiz ? v : u;
      if (x >= 0 && y >= 0 && x < w && y < h) closed[y * w + x] = 1;
    }
  };
  for (const o of openings) paint(o.a, o.g0 - 1, o.g1 + 1);

  // doors next to a corner: a wall that stops 0.65-1.05m short of another wall, with nothing in between
  const doorGaps: { s: Seg; g0: number; g1: number }[] = [];
  const wallAt = (u: number, v: number, horiz: boolean) => { const x = Math.round(horiz ? u : v), y = Math.round(horiz ? v : u); return x >= 0 && y >= 0 && x < w && y < h && closed[y * w + x] === 1; };
  for (const s of merged) {
    for (const dir of [-1, 1]) {
      const start = dir > 0 ? s.s1 : s.s0 - 1;
      const maxD = Math.round(1.1 / mpp);
      let d = 1;
      for (; d <= maxD; d++) if (wallAt(start + dir * d, s.c, s.horiz)) break;
      if (d > maxD) continue;
      const gapM = d * mpp;
      if (gapM < 0.65 || gapM > 1.05) continue;
      // the band across the wall's thickness must also be clear (a real doorway, not a wall ending at a pillar)
      let clear = true;
      for (let k = 2; k < d - 1 && clear; k += 2) for (const off of [-s.t / 3, s.t / 3]) if (wallAt(start + dir * k, s.c + off, s.horiz)) { clear = false; break; }
      if (!clear) continue;
      const g0 = dir > 0 ? s.s1 : s.s0 - d, g1 = dir > 0 ? s.s1 + d : s.s0;
      doorGaps.push({ s, g0, g1 });
      paint(s, g0, g1);
    }
  }

  // 6. the apartment's outline: close gaps up to ~3.6m (glass walls, balconies, wide openings), fill holes
  const R = Math.round(1.8 / mpp);
  const envelope = erode(dilate(closed, w, h, R), w, h, R);
  const outside = new Uint8Array(N);
  {
    const st: number[] = [];
    for (let x = 0; x < w; x++) { st.push(x, (h - 1) * w + x); }
    for (let y = 0; y < h; y++) { st.push(y * w, y * w + w - 1); }
    while (st.length) {
      const p = st.pop()!;
      if (outside[p] || envelope[p] || closed[p]) continue;
      outside[p] = 1;
      const x = p % w;
      if (x > 0) st.push(p - 1); if (x < w - 1) st.push(p + 1);
      if (p >= w) st.push(p - w); if (p < N - w) st.push(p + w);
    }
  }
  // seal hairline cracks where wall pieces meet, then find the enclosed spaces
  const seal = Math.max(2, Math.round(0.05 / mpp));
  const barrier = dilate(closed, w, h, seal);
  const inside = new Uint8Array(N);
  for (let i = 0; i < N; i++) inside[i] = !outside[i] && !barrier[i] ? 1 : 0;
  const { lab: rLab, stats: rStats } = components(inside, w, h);
  // grow each space back out to the middle of its walls so floors meet the walls
  {
    const reach = seal + Math.round(0.12 / mpp);
    const dist = new Uint16Array(N);
    let frontier: number[] = [];
    for (let i = 0; i < N; i++) if (rLab[i]) frontier.push(i);
    for (let step = 1; step <= reach && frontier.length; step++) {
      const nxt: number[] = [];
      for (const p of frontier) {
        const x = p % w;
        for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
          if (q < 0 || q >= N || rLab[q] || outside[q]) continue;
          rLab[q] = rLab[p]; dist[q] = step; nxt.push(q);
        }
      }
      frontier = nxt;
    }
    for (let i = 0; i < N; i++) if (rLab[i]) { const s2 = rStats[rLab[i]]; const x = i % w, y = (i / w) | 0; if (x < s2.x0) s2.x0 = x; if (x > s2.x1) s2.x1 = x; if (y < s2.y0) s2.y0 = y; if (y > s2.y1) s2.y1 = y; }
  }
  const minRoomPx = 1.2 / (mpp * mpp);
  const cell = Math.max(2, Math.round(0.1 / mpp)); // trace room outlines on a 10cm grid
  const rooms: DetectedRoom[] = [];
  for (let k = 1; k < rStats.length; k++) {
    const s = rStats[k];
    if (s.area < minRoomPx) continue;
    const poly = traceOutline(rLab, k, w, s, cell);
    if (poly.length < 4) continue;
    rooms.push({ polygon: poly, area: polyAreaPx(poly), center: interiorPoint(rLab, k, w, s) });
  }

  // exterior: something just beyond one face of this stretch of wall is outside air
  const extSpan = (horiz: boolean, c: number, t: number, s0: number, s1: number) => {
    let hits = 0, n = 0;
    for (let f = 0.1; f < 0.95; f += 0.1) {
      const u = Math.round(s0 + (s1 - s0) * f);
      for (const side of [-1, 1]) {
        const v = Math.round(c + side * (t / 2 + seal + 3 * r));
        const x = horiz ? u : v, y = horiz ? v : u;
        if (x >= 0 && y >= 0 && x < w && y < h) { n++; if (outside[y * w + x]) hits++; }
      }
    }
    return n > 0 && hits / n > 0.25;
  };
  const isExterior = (s: Seg) => extSpan(s.horiz, s.c, s.t, s.s0, s.s1);

  const walls: DetectedWall[] = merged.map((s) => ({
    a: s.horiz ? { x: s.s0, y: s.c } : { x: s.c, y: s.s0 },
    b: s.horiz ? { x: s.s1, y: s.c } : { x: s.c, y: s.s1 },
    thickness: s.t,
    exterior: isExterior(s),
  }));
  const outOpenings: DetectedOpening[] = [];
  // a gap becomes a short wall piece carrying a door (inside) or a window (on the outside of the home)
  const addGap = (horiz: boolean, c: number, t: number, g0: number, g1: number) => {
    const ext = extSpan(horiz, c, t, g0, g1);
    const idx = walls.length;
    walls.push({ a: horiz ? { x: g0, y: c } : { x: c, y: g0 }, b: horiz ? { x: g1, y: c } : { x: c, y: g1 }, thickness: t, exterior: ext });
    const width = g1 - g0;
    outOpenings.push({ wall: idx, type: ext ? 'window' : 'door', offset: width / 2, width: width * 0.92 });
  };
  for (const o of openings) addGap(o.a.horiz, (o.a.c + o.b.c) / 2, Math.min(o.a.t, o.b.t), o.g0, o.g1);
  for (const d of doorGaps) addGap(d.s.horiz, d.s.c, d.s.t, d.g0, d.g1);

  // glass façades: a room edge with outside air beyond it and no drawn wall → thin wall with a big window
  {
    const glassT = Math.max(2 * r, Math.round(0.1 / mpp));
    const minLen = 0.8 / mpp;
    for (const room of rooms) {
      const P = room.polygon;
      for (let i = 0; i < P.length; i++) {
        const a = P[i], b = P[(i + 1) % P.length];
        const horiz = a.y === b.y;
        if (!horiz && a.x !== b.x) continue;
        const s0 = horiz ? Math.min(a.x, b.x) : Math.min(a.y, b.y), s1 = horiz ? Math.max(a.x, b.x) : Math.max(a.y, b.y);
        if (s1 - s0 < minLen) continue;
        const c = horiz ? a.y : a.x;
        // which side is outside, and is the edge free of walls?
        let out = 0, wallHits = 0, n = 0;
        for (let f = 0.15; f < 0.9; f += 0.1) {
          const u = Math.round(s0 + (s1 - s0) * f);
          for (const side of [-1, 1]) {
            const v = Math.round(c + side * (glassT + seal));
            const x = horiz ? u : v, y = horiz ? v : u;
            if (x >= 0 && y >= 0 && x < w && y < h && outside[y * w + x]) out++;
          }
          const x0 = horiz ? u : c, y0 = horiz ? c : u;
          if (closed[Math.round(y0) * w + Math.round(x0)]) wallHits++;
          n++;
        }
        if (out < n * 0.6 || wallHits > n * 0.3) continue;
        const idx = walls.length;
        walls.push({ a: horiz ? { x: s0, y: c } : { x: c, y: s0 }, b: horiz ? { x: s1, y: c } : { x: c, y: s1 }, thickness: glassT, exterior: true });
        const width = s1 - s0;
        outOpenings.push({ wall: idx, type: 'window', offset: width / 2, width: Math.max(width - 0.3 / mpp, width * 0.8) });
      }
    }
  }

  let wallPx = 0; for (let i = 0; i < N; i++) wallPx += mask[i];
  return { walls, openings: outOpenings, rooms, metersPerPx: mpp, scaleNote, wallPixelShare: wallPx / N };
}

/** Outline of one labeled region, traced on a coarse grid; returns a simplified rectilinear polygon (pixels). */
function traceOutline(lab: Int32Array, k: number, w: number, s: { x0: number; y0: number; x1: number; y1: number }, cell: number) {
  const gx0 = Math.floor(s.x0 / cell), gy0 = Math.floor(s.y0 / cell);
  const gw = Math.floor(s.x1 / cell) - gx0 + 1, gh = Math.floor(s.y1 / cell) - gy0 + 1;
  const g = new Uint8Array(gw * gh);
  const cnt = new Uint16Array(gw * gh);
  for (let y = s.y0; y <= s.y1; y++) for (let x = s.x0; x <= s.x1; x++) if (lab[y * w + x] === k) cnt[(Math.floor(y / cell) - gy0) * gw + (Math.floor(x / cell) - gx0)]++;
  for (let i = 0; i < g.length; i++) g[i] = cnt[i] * 2 >= cell * cell ? 1 : 0;
  // collect boundary edges (clockwise around filled cells), keyed by start vertex
  const next = new Map<number, number[]>();
  const key = (x: number, y: number) => y * (gw + 2) + x;
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < gw && y < gh ? g[y * gw + x] : 0);
  const add = (x1: number, y1: number, x2: number, y2: number) => { const k1 = key(x1, y1); (next.get(k1) || next.set(k1, []).get(k1)!).push(key(x2, y2)); };
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    if (!at(x, y)) continue;
    if (!at(x, y - 1)) add(x, y, x + 1, y);
    if (!at(x + 1, y)) add(x + 1, y, x + 1, y + 1);
    if (!at(x, y + 1)) add(x + 1, y + 1, x, y + 1);
    if (!at(x - 1, y)) add(x, y + 1, x, y);
  }
  // chain the longest loop
  let best: number[] = [];
  const used = new Set<string>();
  for (const [start, outs] of next) {
    for (const first of outs) {
      if (used.has(`${start}>${first}`)) continue;
      const loop = [start];
      let cur = start, nx = first;
      for (let guard = 0; guard < 200000; guard++) {
        used.add(`${cur}>${nx}`);
        if (nx === start) break;
        loop.push(nx);
        const cand = (next.get(nx) || []).filter((c) => !used.has(`${nx}>${c}`));
        if (!cand.length) break;
        cur = nx; nx = cand[0];
      }
      if (loop.length > best.length) best = loop;
    }
  }
  const W2 = gw + 2;
  let pts = best.map((p) => ({ x: (gx0 + (p % W2)) * cell, y: (gy0 + Math.floor(p / W2)) * cell }));
  // drop collinear points and tiny 1-cell steps
  for (let pass = 0; pass < 3; pass++) {
    pts = pts.filter((p, i) => {
      const a = pts[(i - 1 + pts.length) % pts.length], b = pts[(i + 1) % pts.length];
      return !((a.x === p.x && p.x === b.x) || (a.y === p.y && p.y === b.y));
    });
  }
  return pts;
}

function interiorPoint(lab: Int32Array, k: number, w: number, s: { x0: number; y0: number; x1: number; y1: number }) {
  // centroid if it's inside, else the middle of the longest horizontal run through the middle row
  let sx = 0, sy = 0, n = 0;
  for (let y = s.y0; y <= s.y1; y += 2) for (let x = s.x0; x <= s.x1; x += 2) if (lab[y * w + x] === k) { sx += x; sy += y; n++; }
  const cx = Math.round(sx / n), cy = Math.round(sy / n);
  if (lab[cy * w + cx] === k) return { x: cx, y: cy };
  let bestLen = 0, bx = cx;
  let x = s.x0;
  while (x <= s.x1) {
    if (lab[cy * w + x] !== k) { x++; continue; }
    let e = x; while (e <= s.x1 && lab[cy * w + e] === k) e++;
    if (e - x > bestLen) { bestLen = e - x; bx = (x + e) >> 1; }
    x = e;
  }
  return { x: bx, y: cy };
}

function polyAreaPx(p: { x: number; y: number }[]) {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i].x * q.y - q.x * p[i].y; }
  return Math.abs(a) / 2;
}

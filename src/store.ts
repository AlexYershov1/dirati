import { create } from 'zustand';
import { applyOps } from './lib/ops';
import { emptyPlan, type Op, type Plan, type Selection } from './types';

export type Mode = 'select' | 'wall' | 'door' | 'window';

export interface Underlay {
  dataUrl: string;
  widthPx: number;
  heightPx: number;
  metersPerPixel: number;
  originX: number; // world position of the image's top-left corner
  originZ: number;
  opacity: number;
  visible: boolean;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  error?: boolean;
}

interface State {
  projectId: string | null;
  projectName: string;
  plan: Plan;
  past: Plan[];
  future: Plan[];
  dirty: boolean;
  selection: Selection;
  mode: Mode;
  wallDraft: { x: number; z: number } | null;
  underlay: Underlay | null;
  cutaway: boolean; // low walls so you can see inside
  topView: boolean;
  chat: ChatMessage[];

  dispatch: (ops: Op[], opts?: { history?: boolean }) => string[];
  beginLive: () => void;
  live: (ops: Op[]) => void;
  endLive: () => void;
  undo: () => void;
  redo: () => void;
  select: (s: Selection) => void;
  setMode: (m: Mode) => void;
  setWallDraft: (v: { x: number; z: number } | null) => void;
  setUnderlay: (u: Underlay | null) => void;
  patchUnderlay: (u: Partial<Underlay>) => void;
  toggle: (k: 'cutaway' | 'topView') => void;
  load: (p: { id: string | null; name: string; plan: Plan; underlay: Underlay | null; chat?: ChatMessage[] }) => void;
  markSaved: () => void;
  setName: (n: string) => void;
  pushChat: (m: ChatMessage) => void;
}

const MAX_HISTORY = 100;
let liveSnapshot: Plan | null = null;

export const useStore = create<State>((set, get) => ({
  projectId: null,
  projectName: 'Untitled home',
  plan: emptyPlan(),
  past: [],
  future: [],
  dirty: false,
  selection: null,
  mode: 'select',
  wallDraft: null,
  underlay: null,
  cutaway: false,
  topView: false,
  chat: [],

  dispatch: (ops, opts) => {
    const { plan, errors } = applyOps(get().plan, ops);
    const history = opts?.history ?? true;
    set((s) => ({
      plan,
      past: history ? [...s.past, s.plan].slice(-MAX_HISTORY) : s.past,
      future: history ? [] : s.future,
      dirty: true,
      // drop a selection that no longer exists
      selection: stillExists(plan, s.selection) ? s.selection : null,
    }));
    return errors;
  },
  beginLive: () => {
    liveSnapshot = get().plan;
  },
  live: (ops) => {
    set({ plan: applyOps(get().plan, ops).plan, dirty: true });
  },
  endLive: () => {
    if (liveSnapshot && liveSnapshot !== get().plan) {
      const snap = liveSnapshot;
      set((s) => ({ past: [...s.past, snap].slice(-MAX_HISTORY), future: [] }));
    }
    liveSnapshot = null;
  },
  undo: () => {
    const { past, plan, future } = get();
    if (!past.length) return;
    set({ plan: past[past.length - 1], past: past.slice(0, -1), future: [plan, ...future], dirty: true, selection: null });
  },
  redo: () => {
    const { past, plan, future } = get();
    if (!future.length) return;
    set({ plan: future[0], future: future.slice(1), past: [...past, plan], dirty: true, selection: null });
  },
  select: (selection) => set({ selection }),
  setMode: (mode) => set({ mode, wallDraft: null, selection: mode === 'select' ? get().selection : null }),
  setWallDraft: (wallDraft) => set({ wallDraft }),
  setUnderlay: (underlay) => set({ underlay, dirty: true }),
  patchUnderlay: (u) => {
    const cur = get().underlay;
    if (cur) set({ underlay: { ...cur, ...u }, dirty: true });
  },
  toggle: (k) => set({ [k]: !get()[k] } as Pick<State, typeof k>),
  load: ({ id, name, plan, underlay, chat }) =>
    set({ projectId: id, projectName: name, plan, underlay, past: [], future: [], dirty: false, selection: null, mode: 'select', chat: chat ?? [] }),
  markSaved: () => set({ dirty: false }),
  setName: (projectName) => set({ projectName, dirty: true }),
  pushChat: (m) => set((s) => ({ chat: [...s.chat, m].slice(-60), dirty: true })),
}));

function stillExists(plan: Plan, sel: Selection) {
  if (!sel) return true;
  const list = { wall: plan.walls, opening: plan.openings, item: plan.items, room: plan.rooms }[sel.kind] as { id: string }[];
  return list.some((x) => x.id === sel.id);
}

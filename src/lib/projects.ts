import {
  collection, deleteDoc, doc, getDoc, getDocs, onSnapshot, orderBy, query, runTransaction, serverTimestamp, setDoc, Timestamp,
} from 'firebase/firestore';
import { auth, db, firebaseConfigured } from './firebase';
import { normalizePlan, newId } from './ops';
import type { Plan } from '../types';
import type { ChatMessage, Underlay } from '../store';

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: number;
  updatedBy?: string;
  /** set on a sub design (fork): the design it was forked from */
  parentId?: string;
}

export interface ProjectData {
  id: string;
  name: string;
  plan: Plan;
  underlay: Underlay | null;
  chat: ChatMessage[];
}

// Firestore docs are capped at 1MB, so the floor-plan image lives in its own sub-document.
const LS_KEY = 'dirati.local.projects';

function lsAll(): Record<string, ProjectData & { updatedAt: number; parentId?: string }> {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch { return {}; }
}
function lsWrite(all: Record<string, unknown>) {
  localStorage.setItem(LS_KEY, JSON.stringify(all));
}

export async function listProjects(): Promise<ProjectSummary[]> {
  if (!firebaseConfigured) {
    return Object.values(lsAll()).map((p) => ({ id: p.id, name: p.name, updatedAt: p.updatedAt, parentId: p.parentId })).sort((a, b) => b.updatedAt - a.updatedAt);
  }
  const snap = await getDocs(query(collection(db!, 'projects'), orderBy('updatedAt', 'desc')));
  return snap.docs.map((d) => {
    const v = d.data();
    return { id: d.id, name: v.name, updatedAt: (v.updatedAt as Timestamp)?.toMillis?.() ?? 0, updatedBy: v.updatedBy, parentId: v.parentId ?? undefined };
  });
}

export async function loadProject(id: string): Promise<ProjectData> {
  if (!firebaseConfigured) {
    const p = lsAll()[id];
    if (!p) throw new Error('Project not found');
    return { ...p, plan: normalizePlan(p.plan) };
  }
  const [d, u] = await Promise.all([getDoc(doc(db!, 'projects', id)), getDoc(doc(db!, 'projects', id, 'assets', 'underlay'))]);
  if (!d.exists()) throw new Error('Project not found');
  const v = d.data();
  const underlay = v.underlayMeta && u.exists() ? ({ ...v.underlayMeta, dataUrl: u.data().dataUrl } as Underlay) : null;
  knownRev.set(id, v.rev);
  if (underlay) lastSavedUnderlay.set(id, underlay.dataUrl); // it's already stored — don't upload it again
  return { id, name: v.name, plan: normalizePlan(v.plan), underlay, chat: v.chat ?? [] };
}

let lastSavedUnderlay = new Map<string, string>();

// ---------- keeping several open tabs / devices in step ----------
// Every save writes a new random `rev`. A tab remembers the rev it last loaded or saved; if the stored rev is
// different, someone else saved in between, so this tab must not overwrite it blindly.
const knownRev = new Map<string, string | undefined>();
const myRevs = new Set<string>();
const latestRemote = new Map<string, string | undefined>();

export class ConflictError extends Error {
  constructor(public by?: string) { super('This design was changed somewhere else.'); }
}

/** Calls onRemote when someone else (another person, device or tab) saves this design. Returns unsubscribe. */
export function watchProject(id: string, onRemote: (info: { by?: string; deleted?: boolean }) => void): () => void {
  if (!firebaseConfigured) return () => {};
  return onSnapshot(doc(db!, 'projects', id), (snap) => {
    if (snap.metadata.hasPendingWrites) return;
    if (!snap.exists()) { if (!selfDeleted.has(id)) onRemote({ deleted: true }); return; }
    const v = snap.data();
    latestRemote.set(id, v.rev);
    if (!knownRev.has(id) || v.rev === knownRev.get(id) || (v.rev && myRevs.has(v.rev))) return;
    onRemote({ by: v.updatedBy });
  }, () => {});
}

/** "Keep mine": the next save may overwrite the other version. */
export function overrideRemote(id: string) {
  knownRev.set(id, latestRemote.get(id));
}

export async function saveProject(p: {
  id: string | null; name: string; plan: Plan; underlay: Underlay | null; chat: ChatMessage[];
  /** only used when creating a new design: makes it a sub design of this one */
  parentId?: string;
}): Promise<string> {
  const id = p.id ?? newId('p');
  if (!firebaseConfigured) {
    const all = lsAll();
    const parentId = all[id] ? all[id].parentId : p.parentId;
    all[id] = { id, name: p.name, plan: p.plan, underlay: p.underlay, chat: p.chat, updatedAt: Date.now(), parentId };
    lsWrite(all);
    return id;
  }
  const { dataUrl, ...underlayMeta } = p.underlay ?? ({} as Partial<Underlay>);
  const ref = doc(db!, 'projects', id);
  const rev = newId('v');
  myRevs.add(rev);
  await runTransaction(db!, async (tx) => {
    const cur = await tx.get(ref);
    if (cur.exists() && knownRev.has(id) && cur.data().rev !== knownRev.get(id)) {
      latestRemote.set(id, cur.data().rev);
      throw new ConflictError(cur.data().updatedBy);
    }
    tx.set(ref, {
      parentId: (cur.exists() ? cur.data().parentId : p.parentId) ?? null, // saving never changes where a design sits in the tree
      name: p.name,
      plan: p.plan,
      chat: p.chat.slice(-40),
      underlayMeta: p.underlay ? underlayMeta : null,
      updatedAt: serverTimestamp(),
      updatedBy: auth?.currentUser?.email ?? null,
      rev,
    });
    // only upload the (large) image when it changed; same transaction, so other devices never see a half-saved design
    if (dataUrl && lastSavedUnderlay.get(id) !== dataUrl) tx.set(doc(db!, 'projects', id, 'assets', 'underlay'), { dataUrl });
  });
  knownRev.set(id, rev);
  if (dataUrl) lastSavedUnderlay.set(id, dataUrl);
  return id;
}

// designs this tab deleted itself, so its own watcher doesn't report "deleted on another device"
const selfDeleted = new Set<string>();

export async function deleteProject(id: string) {
  selfDeleted.add(id);
  if (!firebaseConfigured) {
    const all = lsAll();
    delete all[id];
    lsWrite(all);
    return;
  }
  await deleteDoc(doc(db!, 'projects', id, 'assets', 'underlay')).catch(() => {});
  await deleteDoc(doc(db!, 'projects', id));
}

// ---------- Sub designs (forks) ----------
type DesignContent = { name: string; plan: Plan; underlay: Underlay | null; chat: ChatMessage[] };

/** All designs below `id` in the tree (children, grandchildren…), deepest first. */
export function descendantsOf(id: string, list: ProjectSummary[]): ProjectSummary[] {
  const out: ProjectSummary[] = [];
  const walk = (pid: string) => {
    for (const c of list) if (c.parentId === pid && c.id !== id && !out.includes(c)) { walk(c.id); out.push(c); }
  };
  walk(id);
  return out;
}

/** Makes a sub design of `parentId` holding `content` (the parent's current state). Returns the new design's id. */
export async function forkProject(parentId: string, name: string, content: Omit<DesignContent, 'name'>): Promise<string> {
  return saveProject({ id: null, name, plan: content.plan, underlay: content.underlay, chat: content.chat, parentId });
}

/**
 * The chosen sub design replaces its parent (the parent keeps its name and place in the tree),
 * then every sub design under the parent (the chosen one included) is deleted. Returns the parent's id.
 */
export async function mergeIntoParent(childId: string, child: Omit<DesignContent, 'name'>): Promise<string> {
  const list = await listProjects();
  const me = list.find((p) => p.id === childId);
  const parent = me?.parentId ? list.find((p) => p.id === me.parentId) : undefined;
  if (!me || !parent) throw new Error('This design has no parent to merge into.');
  knownRev.delete(parent.id); // merging deliberately replaces whatever the parent holds now
  await saveProject({ id: parent.id, name: parent.name, plan: child.plan, underlay: child.underlay, chat: child.chat });
  for (const d of descendantsOf(parent.id, list)) await deleteProject(d.id);
  return parent.id;
}

/** Deletes a design together with all of its sub designs. */
export async function deleteTree(id: string) {
  const list = await listProjects();
  for (const d of descendantsOf(id, list)) await deleteProject(d.id);
  await deleteProject(id);
}

// ---------- People allowed to use the app ----------
export interface AllowedPerson { email: string; role: 'admin' | 'member'; name?: string }

export const emailKey = (e: string) => e.trim().toLowerCase();

export async function myAccess(email: string): Promise<AllowedPerson | null> {
  const d = await getDoc(doc(db!, 'allowlist', emailKey(email)));
  return d.exists() ? ({ email: d.id, ...(d.data() as Omit<AllowedPerson, 'email'>) }) : null;
}
export async function listPeople(): Promise<AllowedPerson[]> {
  const snap = await getDocs(collection(db!, 'allowlist'));
  return snap.docs.map((d) => ({ email: d.id, ...(d.data() as Omit<AllowedPerson, 'email'>) }));
}
export async function addPerson(email: string, role: 'admin' | 'member', name?: string) {
  await setDoc(doc(db!, 'allowlist', emailKey(email)), { role, name: name || '', addedAt: serverTimestamp() });
}
export async function removePerson(email: string) {
  await deleteDoc(doc(db!, 'allowlist', emailKey(email)));
}

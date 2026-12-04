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

function lsAll(): Record<string, ProjectData & { updatedAt: number }> {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch { return {}; }
}
function lsWrite(all: Record<string, unknown>) {
  localStorage.setItem(LS_KEY, JSON.stringify(all));
}

export async function listProjects(): Promise<ProjectSummary[]> {
  if (!firebaseConfigured) {
    return Object.values(lsAll()).map((p) => ({ id: p.id, name: p.name, updatedAt: p.updatedAt })).sort((a, b) => b.updatedAt - a.updatedAt);
  }
  const snap = await getDocs(query(collection(db!, 'projects'), orderBy('updatedAt', 'desc')));
  return snap.docs.map((d) => {
    const v = d.data();
    return { id: d.id, name: v.name, updatedAt: (v.updatedAt as Timestamp)?.toMillis?.() ?? 0, updatedBy: v.updatedBy };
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
    if (!snap.exists()) { onRemote({ deleted: true }); return; }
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

export async function saveProject(p: { id: string | null; name: string; plan: Plan; underlay: Underlay | null; chat: ChatMessage[] }): Promise<string> {
  const id = p.id ?? newId('p');
  if (!firebaseConfigured) {
    const all = lsAll();
    all[id] = { id, name: p.name, plan: p.plan, underlay: p.underlay, chat: p.chat, updatedAt: Date.now() };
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

export async function deleteProject(id: string) {
  if (!firebaseConfigured) {
    const all = lsAll();
    delete all[id];
    lsWrite(all);
    return;
  }
  await deleteDoc(doc(db!, 'projects', id, 'assets', 'underlay')).catch(() => {});
  await deleteDoc(doc(db!, 'projects', id));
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

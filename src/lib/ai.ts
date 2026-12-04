import { planForAI } from './ops';
import { CATALOG } from '../catalog';
import type { Op, Plan, Selection } from '../types';
import type { ChatMessage } from '../store';

const WORKER = (import.meta.env.VITE_AI_WORKER_URL as string | undefined)?.replace(/\/$/, '');

export const aiConfigured = !!WORKER;

async function call<T>(path: string, body: unknown, token: string | null): Promise<T> {
  if (!WORKER) throw new Error('The AI server is not configured yet (VITE_AI_WORKER_URL). See README → step 4.');
  const res = await fetch(`${WORKER}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({ error: `AI server error ${res.status}` }));
  if (!res.ok) throw new Error(json.error || `AI server error ${res.status}`);
  return json as T;
}

export interface ExtractResult {
  plan: Plan;
  metersPerPixel: number;
  notes?: string;
}

export function extractPlanFromImage(image: { dataUrl: string; width: number; height: number }, hint: string, token: string | null) {
  return call<ExtractResult>('/api/extract', { image: image.dataUrl, width: image.width, height: image.height, hint }, token);
}

export interface EditResult {
  reply: string;
  ops: Op[];
}

export function aiEdit(plan: Plan, message: string, history: ChatMessage[], selection: Selection, token: string | null) {
  return call<EditResult>(
    '/api/edit',
    {
      plan: planForAI(plan),
      message,
      history: history.slice(-10).map((m) => ({ role: m.role, text: m.text })),
      selection,
      catalog: CATALOG.map((c) => `${c.key}: ${c.name}, ${c.size.w}x${c.size.d}x${c.size.h}${c.elevation ? `, mounted at ${c.elevation}m` : ''}${c.onSurface ? ', stands on top of a counter/TV unit/dresser: give it the same x,z as that piece' : ''}${c.inNiche ? ', can slot into a tall niche cabinet: give it the same x,z,rotation as that cabinet' : ''}${c.accentLabel ? `, second color (accent) = ${c.accentLabel.toLowerCase()}` : ''}`),
    },
    token,
  );
}

export interface RoomToName { n: number; x: number; y: number; areaM2: number; widthM: number; depthM: number }
export interface NamedRoom { n: number; name: string; floorMaterial?: 'wood' | 'tile' | 'marble' | 'concrete' | 'carpet' }

/** Ask the vision model only to NAME already-detected rooms (much easier than drawing walls). */
export function nameRooms(image: { dataUrl: string; width: number; height: number }, rooms: RoomToName[], hint: string, token: string | null) {
  return call<{ rooms: NamedRoom[] }>('/api/rooms', { image: image.dataUrl, width: image.width, height: image.height, rooms, hint }, token);
}

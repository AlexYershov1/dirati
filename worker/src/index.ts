/**
 * Dirati AI worker (Cloudflare Workers, free plan).
 *
 * - Holds the AI API key (never shipped to the browser).
 * - Only answers people who are signed in with Google via Firebase AND are on the allowlist.
 * - Two endpoints:
 *     POST /api/extract  { image(dataURL), width, height, hint }   -> { plan, metersPerPixel, notes }
 *     POST /api/edit     { plan, message, history, selection, catalog } -> { reply, ops }
 */

export interface Env {
  AI_PROVIDER?: string; // "anthropic" (default) | "groq" | "xai"
  AI_MODEL?: string; // e.g. "claude-sonnet-5-5"
  ANTHROPIC_API_KEY?: string;
  GROQ_API_KEY?: string;
  XAI_API_KEY?: string;
  FIREBASE_PROJECT_ID: string;
  ALLOWED_ORIGINS: string; // comma separated, e.g. "https://alexyershov1.github.io,http://localhost:5173"
  DEV_NO_AUTH?: string; // "true" only for local testing
}

const DEFAULT_MODELS: Record<string, string> = {
  anthropic: 'claude-sonnet-5-5',
  groq: 'qwen/qwen3.8-27b', // Groq's vision model (Llama 4 Scout was retired July 2026)
  xai: 'grok-4',
};

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const origin = req.headers.get('origin') || '';
    const allowed = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
    const cors: Record<string, string> = {
      'access-control-allow-origin': allowed.includes(origin) ? origin : allowed[0] || '',
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type, authorization',
      'access-control-max-age': '86400',
      vary: 'origin',
    };
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...cors } });

    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const url = new URL(req.url);
    if (req.method === 'GET' && url.pathname === '/') return json({ ok: true, service: 'dirati-ai' });
    if (req.method !== 'POST') return json({ error: 'Not found' }, 404);
    if (!allowed.includes(origin)) return json({ error: 'Origin not allowed' }, 403);

    try {
      if (env.DEV_NO_AUTH !== 'true') {
        const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
        if (!token) return json({ error: 'Please sign in' }, 401);
        const email = await verifyFirebaseToken(token, env.FIREBASE_PROJECT_ID);
        if (!(await isAllowlisted(email, token, env.FIREBASE_PROJECT_ID))) return json({ error: 'You are not on the guest list' }, 403);
      }
      const body = (await req.json()) as Record<string, unknown>;
      if (url.pathname === '/api/extract') return json(await extract(body, env));
      if (url.pathname === '/api/edit') return json(await edit(body, env));
      if (url.pathname === '/api/rooms') return json(await nameRooms(body, env));
      return json({ error: 'Not found' }, 404);
    } catch (e) {
      const err = e as Error & { status?: number };
      console.error(err);
      return json({ error: err.message || 'Server error' }, err.status || 500);
    }
  },
};

// ============================================================ auth

class HttpError extends Error {
  constructor(public status: number, msg: string) { super(msg); }
}

let jwks: { keys: Record<string, CryptoKey>; exp: number } | null = null;

async function googleKeys(): Promise<Record<string, CryptoKey>> {
  if (jwks && jwks.exp > Date.now()) return jwks.keys;
  const res = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
  const data = (await res.json()) as { keys: (JsonWebKey & { kid: string })[] };
  const keys: Record<string, CryptoKey> = {};
  for (const k of data.keys) {
    keys[k.kid] = await crypto.subtle.importKey('jwk', k, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  }
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') || '')?.[1] || 3600);
  jwks = { keys, exp: Date.now() + maxAge * 1000 };
  return keys;
}

const b64urlBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
const b64urlJson = (s: string) => JSON.parse(new TextDecoder().decode(b64urlBytes(s)));

/** Verifies a Firebase Auth ID token (RS256, signed by Google). Returns the user's email. */
async function verifyFirebaseToken(token: string, projectId: string): Promise<string> {
  const [h, p, sig] = token.split('.');
  if (!h || !p || !sig) throw new HttpError(401, 'Bad token');
  let header: any, claims: any;
  try { header = b64urlJson(h); claims = b64urlJson(p); } catch { throw new HttpError(401, 'Bad token'); }
  if (header.alg !== 'RS256') throw new HttpError(401, 'Bad token');
  const key = (await googleKeys())[header.kid];
  if (!key) throw new HttpError(401, 'Unknown token key');
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlBytes(sig), new TextEncoder().encode(`${h}.${p}`));
  const now = Date.now() / 1000;
  if (!ok) throw new HttpError(401, 'Bad token signature');
  if (claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}`) throw new HttpError(401, 'Token for another project');
  if (claims.exp < now - 30 || claims.iat > now + 300) throw new HttpError(401, 'Session expired — reload the page');
  if (!claims.email || claims.email_verified !== true) throw new HttpError(401, 'Email not verified');
  return String(claims.email).toLowerCase();
}

const allowCache = new Map<string, number>();

/** Asks Firestore (as the user) whether allowlist/{email} exists. One source of truth: the same list the app uses. */
async function isAllowlisted(email: string, token: string, projectId: string) {
  const cached = allowCache.get(email);
  if (cached && cached > Date.now()) return true;
  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/allowlist/${encodeURIComponent(email)}`,
    { headers: { authorization: `Bearer ${token}` } },
  );
  if (res.ok) allowCache.set(email, Date.now() + 5 * 60_000);
  return res.ok;
}

// ============================================================ AI calls

interface ToolSpec { name: string; description: string; schema: Record<string, unknown> }

/** Ask the model for a JSON object matching `tool.schema`. Works with Anthropic (tool use) or OpenAI-compatible APIs. */
async function askJSON(env: Env, system: string, userContent: { text: string; imageDataUrl?: string }, tool: ToolSpec, maxTokens: number): Promise<any> {
  const provider = (env.AI_PROVIDER || 'anthropic').toLowerCase();
  const model = env.AI_MODEL || DEFAULT_MODELS[provider];

  if (provider === 'anthropic') {
    if (!env.ANTHROPIC_API_KEY) throw new HttpError(500, 'ANTHROPIC_API_KEY is not set on the worker');
    const content: unknown[] = [];
    if (userContent.imageDataUrl) {
      const m = /^data:(image\/[a-z+]+);base64,(.*)$/.exec(userContent.imageDataUrl);
      if (!m) throw new HttpError(400, 'Bad image');
      content.push({ type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } });
    }
    content.push({ type: 'text', text: userContent.text });
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        system,
        tools: [{ name: tool.name, description: tool.description, input_schema: tool.schema }],
        tool_choice: { type: 'tool', name: tool.name },
        messages: [{ role: 'user', content }],
      }),
    });
    const data = (await res.json()) as any;
    if (!res.ok) throw new HttpError(502, `AI error: ${data?.error?.message || res.status}`);
    const block = data.content?.find((b: any) => b.type === 'tool_use');
    if (!block) throw new HttpError(502, 'The AI did not return a result');
    return block.input;
  }

  // OpenAI-compatible: Groq or xAI
  const endpoint = provider === 'groq' ? 'https://api.groq.com/openai/v1/chat/completions' : 'https://api.x.ai/v1/chat/completions';
  const key = provider === 'groq' ? env.GROQ_API_KEY : env.XAI_API_KEY;
  if (!key) throw new HttpError(500, `${provider.toUpperCase()}_API_KEY is not set on the worker`);
  const parts: unknown[] = [{ type: 'text', text: `${userContent.text}\n\nRespond ONLY with a JSON object matching this JSON schema (no markdown, no comments):\n${JSON.stringify(tool.schema)}` }];
  if (userContent.imageDataUrl) parts.unshift({ type: 'image_url', image_url: { url: userContent.imageDataUrl } });

  // Groq's strict JSON mode sometimes rejects a generation ("Failed to generate JSON").
  // Try strict mode first, then retry once in free-text mode and parse the JSON out ourselves.
  let lastError = '';
  for (const strict of [true, false]) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        max_tokens: provider === 'groq' ? Math.min(maxTokens, 8192) : maxTokens,
        temperature: 0.3,
        ...(strict ? { response_format: { type: 'json_object' } } : {}),
        // Groq reasoning models: keep the thinking out of the answer
        ...(provider === 'groq' ? { reasoning_format: strict ? 'parsed' : 'hidden' } : {}),
        messages: [{ role: 'system', content: system }, { role: 'user', content: parts }],
      }),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      lastError = data?.error?.message || `status ${res.status}`;
      console.log('AI call failed', { strict, status: res.status, lastError });
      if (res.status === 429) throw new HttpError(429, 'The free AI quota is used up for the moment — wait a minute and try again.');
      if (res.status === 400 || res.status >= 500) continue; // bad generation or provider hiccup → retry
      throw new HttpError(502, `AI error: ${lastError}`);
    }
    const parsed = parseLooseJSON(data.choices?.[0]?.message?.content || '');
    if (parsed) return parsed;
    lastError = 'not valid JSON';
  }
  throw new HttpError(502, "The AI got confused by that one — please try again, maybe phrased a bit differently.");
}

function parseLooseJSON(text: string): any | null {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/```(?:json)?/g, '');
  const start = cleaned.indexOf('{'), end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(cleaned.slice(start, end + 1)); } catch { return null; }
}

// ============================================================ /api/extract

const EXTRACT_SYSTEM = `You are an expert architect who converts 2D apartment floor plans into precise vector data.
You read architectural drawings (Israeli/European style plans, Hebrew or English labels, dimensions in cm or m).

Coordinate system: PIXELS of the given image. Origin top-left, x to the right, y down.

Your job:
1. Find the scale. Prefer explicit dimension lines (e.g. "420" = 4.20m, or "4.20"). Compute metersPerPixel = real length / pixel length.
   If there are no dimensions, assume a typical interior door is 0.85m wide, or use the hint from the user.
2. Trace EVERY wall as a straight segment along its CENTER LINE: exterior walls (thick, ~25cm) and interior partitions (~10-15cm).
   Walls must connect at corners: reuse exactly the same endpoint coordinates where walls meet. Split a wall where another wall T-joins it only if needed.
   Do NOT trace furniture, dimension lines, text, hatching, balcony railings or stairs as walls.
3. Doors (arc symbols / gaps) and windows (thin double/triple lines in exterior walls): give the pixel CENTER point on the wall and the width in meters.
   Use type "opening" for wide passages without a door.
4. Rooms: polygon (pixel points, following the inside of the walls) and a name in the language of the plan (e.g. "סלון", "חדר שינה", "Kitchen").
   Pick floorMaterial: bathrooms/toilets/balconies/kitchen -> "tile", other rooms -> "wood" unless the plan says otherwise.
Be precise and complete — a missing wall is worse than a slightly misplaced one.`;

const EXTRACT_TOOL: ToolSpec = {
  name: 'floor_plan',
  description: 'The vectorized floor plan.',
  schema: {
    type: 'object',
    required: ['metersPerPixel', 'walls', 'openings', 'rooms'],
    properties: {
      metersPerPixel: { type: 'number', description: 'Real-world meters per image pixel' },
      scaleReasoning: { type: 'string', description: 'Which dimension you used for the scale' },
      walls: {
        type: 'array',
        items: {
          type: 'object', required: ['x1', 'y1', 'x2', 'y2'],
          properties: { x1: { type: 'number' }, y1: { type: 'number' }, x2: { type: 'number' }, y2: { type: 'number' }, exterior: { type: 'boolean' }, thicknessM: { type: 'number' } },
        },
      },
      openings: {
        type: 'array',
        items: {
          type: 'object', required: ['type', 'x', 'y', 'widthM'],
          properties: { type: { type: 'string', enum: ['door', 'window', 'opening'] }, x: { type: 'number' }, y: { type: 'number' }, widthM: { type: 'number' } },
        },
      },
      rooms: {
        type: 'array',
        items: {
          type: 'object', required: ['name', 'points'],
          properties: {
            name: { type: 'string' },
            floorMaterial: { type: 'string', enum: ['wood', 'tile', 'marble', 'concrete', 'carpet'] },
            points: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 } },
          },
        },
      },
      notes: { type: 'string', description: 'One or two short sentences for the user: what you were unsure about.' },
    },
  },
};

async function extract(body: Record<string, unknown>, env: Env) {
  const image = String(body.image || '');
  const width = Number(body.width), height = Number(body.height);
  if (!image.startsWith('data:image/') || !width || !height) throw new HttpError(400, 'Missing image');
  if (image.length > 5_000_000) throw new HttpError(413, 'Image too large');

  const r = await askJSON(
    env,
    EXTRACT_SYSTEM,
    { imageDataUrl: image, text: `Image size: ${width} x ${height} pixels.${body.hint ? `\nUser hint: ${String(body.hint).slice(0, 500)}` : ''}\nVectorize this floor plan.` },
    EXTRACT_TOOL,
    16000,
  );

  const mpp = Number(r.metersPerPixel) > 0 && Number(r.metersPerPixel) < 1 ? Number(r.metersPerPixel) : 12 / width;
  const P = (x: number, y: number) => ({ x: round(x * mpp), z: round(y * mpp) });

  const walls = (r.walls || [])
    .filter((w: any) => [w.x1, w.y1, w.x2, w.y2].every(Number.isFinite))
    .map((w: any, i: number) => ({
      id: `w${i + 1}`,
      a: P(w.x1, w.y1),
      b: P(w.x2, w.y2),
      exterior: !!w.exterior,
      thickness: clamp(w.thicknessM, w.exterior ? 0.25 : 0.12, 0.05, 0.6),
      height: 2.7,
      color: '#f3f1ec',
    }))
    .filter((w: any) => Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z) > 0.1);

  // attach each opening to the nearest wall, converting its point into an offset along that wall
  const openings: any[] = [];
  for (const [i, o] of (r.openings || []).entries()) {
    if (!Number.isFinite(o.x) || !Number.isFinite(o.y)) continue;
    const p = P(o.x, o.y);
    let best: any = null, bestD = 0.6;
    for (const w of walls) {
      const dx = w.b.x - w.a.x, dz = w.b.z - w.a.z, L = Math.hypot(dx, dz);
      const t = ((p.x - w.a.x) * dx + (p.z - w.a.z) * dz) / (L * L);
      if (t < -0.05 || t > 1.05) continue;
      const d = Math.hypot(p.x - (w.a.x + t * dx), p.z - (w.a.z + t * dz));
      if (d < bestD) { bestD = d; best = { w, offset: t * L, L }; }
    }
    if (!best) continue;
    const isWin = o.type === 'window';
    const width = clamp(o.widthM, isWin ? 1.2 : 0.85, 0.4, best.L);
    openings.push({
      id: `o${i + 1}`, wallId: best.w.id, type: ['door', 'window', 'opening'].includes(o.type) ? o.type : 'door',
      offset: round(clamp(best.offset, best.L / 2, width / 2, best.L - width / 2)), width: round(width),
      height: isWin ? 1.3 : 2.1, sill: isWin ? 0.9 : 0,
    });
  }

  const FLOOR_COLORS: Record<string, string> = { wood: '#c8a47e', tile: '#dcdcd6', marble: '#eeeae4', concrete: '#b9b6b0', carpet: '#b7a99a' };
  const rooms = (r.rooms || [])
    .filter((rm: any) => Array.isArray(rm.points) && rm.points.length >= 3)
    .map((rm: any, i: number) => {
      const mat = FLOOR_COLORS[rm.floorMaterial] ? rm.floorMaterial : 'wood';
      return { id: `r${i + 1}`, name: String(rm.name || `Room ${i + 1}`), polygon: rm.points.map((pt: number[]) => P(pt[0], pt[1])), floorMaterial: mat, floorColor: FLOOR_COLORS[mat] };
    });

  if (!walls.length) throw new HttpError(422, "I couldn't find walls in that image. Try a clearer plan, or trace it yourself.");
  const area = rooms.reduce((s: number, rm: any) => s + polyArea(rm.polygon), 0);
  const notes = `Found ${walls.length} walls, ${openings.length} doors/windows and ${rooms.length} rooms (~${Math.round(area)} m²). ${r.notes || ''}`.trim();
  return { plan: { version: 1, walls, openings, rooms, items: [] }, metersPerPixel: mpp, notes };
}

// ============================================================ /api/rooms
// The walls were already found by code in the browser; the AI only names each space.

const ROOMS_SYSTEM = `You label rooms on an architect's apartment floor plan.
You get the plan image and a numbered list of spaces that were already detected, each with a point (pixel x,y in the image) that lies inside it, plus its size.
For each space, read the label written in it (plans are often in Hebrew; the drawing may be rotated) and look at the drawn fixtures (bed, sofa, toilet, bathtub, shower, sink, stove, stairs, elevator).
Return an English name for each: Living room, Kitchen, Dining area, Bedroom, Master bedroom, Kids room, Safe room (Mamad), Bathroom, Toilet, Shower room, Laundry, Hallway, Entrance, Storage, Balcony, Stairwell, Elevator, Shaft.
Building parts that are not the apartment (stairwell, elevator, shared corridor, shafts) must still be named so the user can delete them.
floorMaterial: "tile" for bathrooms, toilets, showers, laundry, balconies, kitchens, stairwells; "wood" for living rooms and bedrooms; otherwise "tile".
Translations: סלון=Living room, מטבח=Kitchen, פינת אוכל=Dining area, חדר שינה=Bedroom, חדר הורים=Master bedroom, ממ"ד=Safe room (Mamad), אמבטיה/חדר רחצה=Bathroom, שירותים=Toilet, מקלחת=Shower room, מרפסת=Balcony, מבואה/מעבר=Hallway, מחסן=Storage, כביסה=Laundry, חדר מדרגות=Stairwell, מעלית=Elevator.`;

const ROOMS_TOOL: ToolSpec = {
  name: 'name_rooms',
  description: 'Name each detected space.',
  schema: {
    type: 'object',
    required: ['rooms'],
    properties: {
      rooms: { type: 'array', items: { type: 'object', required: ['n', 'name'], properties: { n: { type: 'integer' }, name: { type: 'string' }, floorMaterial: { type: 'string', enum: ['wood', 'tile', 'marble', 'concrete', 'carpet'] } } } },
    },
  },
};

async function nameRooms(body: Record<string, unknown>, env: Env) {
  const image = String(body.image || '');
  if (!image.startsWith('data:image/')) throw new HttpError(400, 'Missing image');
  if (image.length > 5_000_000) throw new HttpError(413, 'Image too large');
  const rooms = Array.isArray(body.rooms) ? (body.rooms as any[]).slice(0, 60) : [];
  if (!rooms.length) return { rooms: [] };
  const list = rooms.map((r) => `#${Number(r.n)}: point (${Math.round(r.x)}, ${Math.round(r.y)}), ${Number(r.areaM2).toFixed(1)} m², ${Number(r.widthM).toFixed(1)} x ${Number(r.depthM).toFixed(1)} m`).join('\n');
  const r = await askJSON(
    env,
    ROOMS_SYSTEM,
    { imageDataUrl: image, text: `Image size: ${Number(body.width)} x ${Number(body.height)} pixels.${body.hint ? `\nUser notes about this apartment: ${String(body.hint).slice(0, 1500)}` : ''}\nSpaces:\n${list}\nName every space.` },
    ROOMS_TOOL,
    4000,
  );
  return { rooms: Array.isArray(r.rooms) ? r.rooms : [] };
}

// ============================================================ /api/edit

const EDIT_SYSTEM = `You are Dirati, a friendly interior designer & architect assistant inside a 3D home design app.
The user describes changes in natural language (English, Hebrew or Russian). You change the design by returning operations.
LANGUAGE: write "reply" in the language of the user's LATEST message (Hebrew → Hebrew, Russian → Russian, English → English). If the latest message is too short to tell (e.g. "ok", "yes"), use the language of the user's previous messages.
Keep "reply" short (1-3 sentences): say what you did.

ACT, DON'T INTERROGATE:
- Prefer doing the most sensible thing over asking. Only ask when you really cannot pick, and then ask a concrete question with the options (e.g. "the wall between the bedroom and the living room, or the one at the bathroom?").
- If the user confirms ("yes", "do it", "ok", "כן", "תעשה", "да") or says "try again", carry out what you proposed / what they asked in the RECENT CONVERSATION.
- If the user has something selected and says "this", "it", "the one I selected/marked" (e.g. "שסימנתי"), act on the selected element.
- Every wall has "between": the spaces on its two sides (room names or "outside"). Use it to find "the wall between X and Y". Openings also have "between".
- Open-plan homes: a kitchen often has no room of its own and sits inside the living room (look at where kitchen items are - every item has "room"). If two spaces are already one room with no wall between them, say so plainly in one sentence and offer a useful alternative (e.g. removing a nearby wall, or adding a kitchen island as a divider).
- Never remove exterior walls (exterior: true) unless the user explicitly asks for that specific outer wall.

COORDINATES: meters. Floor plane is x (east, to the right on the plan) and z (south, DOWN the plan image). North = smaller z = top of the plan.
Wall: segment a->b, thickness, height, color. Opening (door/window/opening) sits on a wall: offset = meters from wall.a to the opening's CENTER.
Item (furniture): x,z = CENTER of the item on the floor. rotation in degrees:
  0   -> back of the item faces north (-z), front faces south (+z)
  90  -> back faces east (+x), front faces west
  180 -> back faces south (+z), front faces north
  270 -> back faces west (-x), front faces east
  So a sofa/bed/cabinet placed against a wall has its BACK toward that wall. Its size is w (along its local x) x d (depth).
  When rotation is 90/270, the footprint along x is d and along z is w.
Place things INSIDE rooms, not overlapping walls (keep half the wall thickness + 2cm clearance), not overlapping each other, leaving ~0.8m walkways.
Rooms have polygons; use them to find where "the bedroom" or "the kitchen" is. Use existing ids exactly when updating/removing.

OPERATIONS (array "ops"), each object has an "op" field:
- {op:"addWall", wall:{a:{x,z}, b:{x,z}, thickness?, height?, color?}}
- {op:"updateWall", id, changes:{...}}          - {op:"removeWall", id}  (removes its doors/windows too)
- {op:"addOpening", opening:{wallId, type:"door"|"window"|"opening", offset?, width?, height?, sill?}}
- {op:"updateOpening", id, changes:{...}}       - {op:"removeOpening", id}
- {op:"addItem", item:{type, x, z, rotation?, color?, size?:{w,d,h}, label?}}   type MUST be one of the catalog keys
- {op:"updateItem", id, changes:{x?, z?, rotation?, color?, size?}}   - {op:"removeItem", id}
- {op:"addRoom", room:{name, polygon:[{x,z}...], floorMaterial?, floorColor?}}
- {op:"updateRoom", id, changes:{name?, floorMaterial?:"wood"|"tile"|"marble"|"concrete"|"carpet", floorColor?}}  - {op:"removeRoom", id}
- {op:"paintWalls", wallIds:[...] | "all", color:"#rrggbb"}
- {op:"scalePlan", factor}
Colors are hex. "Taking down a wall" between two rooms = removeWall (and you may merge the two rooms' floors: removeRoom one and updateRoom/addRoom with the union polygon).
Kitchen: build runs of 0.6m kitchen_base / sink / stove / dishwasher units side by side against a wall (rotation so the back faces the wall), optional kitchen_wall cabinets above, fridge at the end of a run.
If you can't do something (e.g. an item type that doesn't exist), use the closest catalog item and mention it.`;

const EDIT_TOOL: ToolSpec = {
  name: 'apply_changes',
  description: 'Reply to the user and apply operations to the design.',
  schema: {
    type: 'object',
    required: ['reply', 'ops'],
    properties: {
      reply: { type: 'string' },
      ops: { type: 'array', items: { type: 'object', required: ['op'], properties: { op: { type: 'string' } }, additionalProperties: true } },
    },
  },
};

async function edit(body: Record<string, unknown>, env: Env) {
  const message = String(body.message || '').slice(0, 2000);
  if (!message) throw new HttpError(400, 'Empty message');
  const history = Array.isArray(body.history) ? (body.history as { role: string; text: string }[]).slice(-10) : [];
  const text = [
    `CATALOG (type key: name, default size w x d x h meters):\n${JSON.stringify(body.catalog ?? [])}`,
    `CURRENT DESIGN:\n${JSON.stringify(body.plan)}`,
    body.selection ? `The user currently has this selected: ${JSON.stringify(body.selection)} ("this", "it" probably refers to it).` : '',
    history.length ? `RECENT CONVERSATION:\n${history.map((h) => `${h.role}: ${h.text}`).join('\n')}` : '',
    `USER REQUEST:\n${message}`,
  ].filter(Boolean).join('\n\n');
  if (text.length > 400_000) throw new HttpError(413, 'Design too large to send to the AI');

  const r = await askJSON(env, EDIT_SYSTEM, { text }, EDIT_TOOL, 8000);
  return { reply: String(r.reply || ''), ops: Array.isArray(r.ops) ? r.ops : [] };
}

// ============================================================ utils
function clamp(v: unknown, fallback: number, min: number, max: number) {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.min(max, Math.max(min, n));
}
const round = (n: number) => Math.round(n * 1000) / 1000;
function polyArea(pts: { x: number; z: number }[]) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a.x * b.z - b.x * a.z; }
  return Math.abs(s) / 2;
}

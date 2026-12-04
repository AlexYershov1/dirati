import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { aiEdit } from '../lib/ai';
import { useSession } from './AuthGate';

const EXAMPLES = [
  'Take down the wall between the kitchen and the living room',
  'Paint the bedroom walls sage green',
  'Put a double bed with two nightstands in the bedroom',
  'Add an L-shaped kitchen along the north wall with a fridge and a sink under the window',
  'צבע את הסלון בבז׳ חם ותוסיף שטיח',
];

// Browser speech-to-text (Chrome / Edge / Safari). Free, no server needed.
type SR = { lang: string; interimResults: boolean; continuous: boolean; start: () => void; stop: () => void; onresult: ((e: any) => void) | null; onend: (() => void) | null; onerror: ((e: any) => void) | null };
const SpeechRecognition: (new () => SR) | undefined = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

export function ChatPanel() {
  const chat = useStore((s) => s.chat);
  const pushChat = useStore((s) => s.pushChat);
  const { getToken } = useSession();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [lang, setLang] = useState<'he-IL' | 'en-US' | 'ru-RU'>('he-IL');
  const [listening, setListening] = useState(false);
  const recRef = useRef<SR | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [chat.length, busy]);

  const send = async (msg = text) => {
    msg = msg.trim();
    if (!msg || busy) return;
    setText('');
    const st = useStore.getState();
    const history = st.chat.filter((m) => !m.error);
    pushChat({ role: 'user', text: msg });
    setBusy(true);
    try {
      const res = await aiEdit(st.plan, msg, history, st.selection, await getToken());
      const errors = res.ops?.length ? useStore.getState().dispatch(res.ops) : [];
      const note = res.ops?.length ? `\n\n✓ ${res.ops.length - errors.length} change${res.ops.length - errors.length === 1 ? '' : 's'} applied${errors.length ? ` (${errors.length} skipped)` : ''} · Ctrl+Z to undo` : '';
      pushChat({ role: 'assistant', text: (res.reply || 'Done.') + note });
    } catch (e) {
      pushChat({ role: 'assistant', text: (e as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  };

  const toggleMic = () => {
    if (!SpeechRecognition) return alert('Voice input works in Chrome, Edge and Safari.');
    if (listening) { recRef.current?.stop(); return; }
    const rec = new SpeechRecognition();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    const base = text ? text + ' ' : '';
    rec.onresult = (e) => {
      const t = Array.from(e.results as ArrayLike<any>).map((r: any) => r[0].transcript).join('');
      setText(base + t);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  };

  return (
    <div className="chat">
      <div className="chat-log">
        {!chat.length && (
          <div className="muted small">
            Tell me what to change — in English, Hebrew or Russian. For example:
            {EXAMPLES.map((ex) => (
              <button key={ex} className="example" onClick={() => send(ex)}>{ex}</button>
            ))}
          </div>
        )}
        {chat.map((m, i) => (
          <div key={i} className={`msg ${m.role} ${m.error ? 'err' : ''}`} dir="auto">{m.text}</div>
        ))}
        {busy && <div className="msg assistant muted">Thinking…</div>}
        <div ref={endRef} />
      </div>
      <div className="chat-input">
        <textarea
          dir="auto"
          rows={2}
          placeholder="e.g. move the sofa to face the window"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
        />
        <div className="col">
          <button className={`btn icon ${listening ? 'rec' : ''}`} onClick={toggleMic} title="Speak">🎙️</button>
          <select className="tiny-select" value={lang} onChange={(e) => setLang(e.target.value as typeof lang)} title="Speech language">
            <option value="he-IL">עב</option>
            <option value="en-US">EN</option>
            <option value="ru-RU">RU</option>
          </select>
        </div>
        <button className="btn primary" disabled={busy || !text.trim()} onClick={() => send()}>Send</button>
      </div>
    </div>
  );
}

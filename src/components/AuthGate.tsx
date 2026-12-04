import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, firebaseConfigured, googleProvider } from '../lib/firebase';
import { myAccess } from '../lib/projects';

interface Session {
  email: string | null;
  name: string | null;
  isAdmin: boolean;
  localMode: boolean;
  getToken: () => Promise<string | null>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<Session | null>(null);
export const useSession = () => useContext(Ctx)!;

type Status = 'loading' | 'signedOut' | 'denied' | 'allowed' | 'error';

export function AuthGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>(firebaseConfigured ? 'loading' : 'allowed');
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!firebaseConfigured) return;
    return onAuthStateChanged(auth!, async (u) => {
      setUser(u);
      if (!u) return setStatus('signedOut');
      try {
        const access = await myAccess(u.email || '');
        if (!access) return setStatus('denied');
        setIsAdmin(access.role === 'admin');
        setStatus('allowed');
      } catch (e) {
        // permission-denied here also means "not on the list"
        if ((e as { code?: string }).code === 'permission-denied') setStatus('denied');
        else { setErr((e as Error).message); setStatus('error'); }
      }
    });
  }, []);

  const session: Session = {
    email: user?.email ?? null,
    name: user?.displayName ?? null,
    isAdmin,
    localMode: !firebaseConfigured,
    getToken: async () => (auth?.currentUser ? auth.currentUser.getIdToken() : null),
    signOut: async () => { if (auth) await signOut(auth); },
  };

  if (status === 'allowed') return <Ctx.Provider value={session}>{children}</Ctx.Provider>;

  return (
    <div className="gate">
      <div className="gate-card">
        <div className="logo">🏠 Dirati</div>
        <p className="muted">Design our home together — in 3D.</p>
        {status === 'loading' && <p>Loading…</p>}
        {status === 'signedOut' && (
          <button className="btn primary big" onClick={() => signInWithPopup(auth!, googleProvider).catch((e) => setErr(e.message))}>
            Sign in with Google
          </button>
        )}
        {status === 'denied' && (
          <>
            <p>
              <b>{user?.email}</b> isn't on the guest list yet.
              <br />Ask Alex to add you, then reload this page.
            </p>
            <button className="btn" onClick={() => signOut(auth!)}>Use another account</button>
          </>
        )}
        {status === 'error' && <p className="error">Something went wrong: {err}</p>}
        {err && status !== 'error' && <p className="error">{err}</p>}
      </div>
    </div>
  );
}

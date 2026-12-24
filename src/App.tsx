import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Cloud, Compass, History, ShieldCheck } from 'lucide-react';
import type { User } from 'firebase/auth';
import Tracker from './components/Tracker';
import { createLocalStore } from './lib/client-store';
import type { Store } from './lib/client-store';
import { firebaseError, validateConfig } from './lib/firebase-config';
import type { Config } from './lib/firebase-config';
import type { firebaseSession as createSessionFn } from './lib/firebase-store';

const CONFIG_KEY = 'acc-firebase-web-config-v1';
const MODE_KEY = 'acc-storage-choice-v1';

type FirebaseModule = typeof import('./lib/firebase-store');
type FirebaseSession = ReturnType<typeof createSessionFn>;

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function removeStorage(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage removal errors in restricted browser modes.
  }
}

function hasEnvConfig(): boolean {
  return Boolean(import.meta.env.VITE_FIREBASE_API_KEY);
}

function initialConfig(): Config | null {
  try {
    if (hasEnvConfig()) {
      return validateConfig({
        apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
        authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
        projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
        appId: import.meta.env.VITE_FIREBASE_APP_ID,
      });
    }
    const saved = readStorage(CONFIG_KEY);
    return saved ? validateConfig(JSON.parse(saved)) : null;
  } catch {
    return null;
  }
}

function initialMode(hasConfig: boolean): 'local' | 'firebase' | 'choose' {
  const saved = readStorage(MODE_KEY);
  if (saved === 'local' || saved === 'firebase' || saved === 'choose') {
    return saved;
  }
  return hasConfig ? 'firebase' : 'choose';
}

export default function App() {
  const [config, setConfig] = useState<Config | null>(initialConfig);
  const [mode, setMode] = useState<'local' | 'firebase' | 'choose'>(() =>
    initialMode(Boolean(initialConfig())),
  );
  const [screen, setScreen] = useState<'choose' | 'setup'>('choose');
  const [json, setJson] = useState('');
  const [error, setError] = useState('');
  const [firebaseMod, setFirebaseMod] = useState<FirebaseModule | null>(null);
  const [session, setSession] = useState<FirebaseSession | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);

  const local = useMemo(() => createLocalStore(), []);
  const cloud: Store | null = useMemo(
    () => (firebaseMod && session && user ? firebaseMod.createFirebaseStore(session, user.uid) : null),
    [firebaseMod, session, user],
  );

  useEffect(() => {
    if (mode !== 'firebase' || !config) {
      setSession(null);
      setUser(null);
      setChecking(false);
      return;
    }

    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    setChecking(true);

    void import('./lib/firebase-store')
      .then((mod) => {
        if (cancelled) return;
        setFirebaseMod(mod);
        const s = mod.firebaseSession(config);
        setSession(s);
        unsubscribe = s.listen(
          s.auth,
          (nextUser) => {
            if (cancelled) return;
            setUser(nextUser);
            setChecking(false);
          },
          (err) => {
            if (cancelled) return;
            setError(firebaseError(err));
            setChecking(false);
          },
        );
      })
      .catch((err) => {
        if (cancelled) return;
        setError(firebaseError(err));
        setChecking(false);
      });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [mode, config]);

  function choose(next: 'local' | 'firebase' | 'choose') {
    setError('');
    setScreen('choose');
    setMode(next);
    writeStorage(MODE_KEY, next);
  }

  const options = () => {
    setMode('choose');
    setScreen('choose');
    setError('');
    writeStorage(MODE_KEY, 'choose');
  };

  if (mode === 'local') {
    return <Tracker store={local} user={{ name: 'My workspace' }} onStorage={options} />;
  }

  if (mode === 'firebase' && cloud && user && session) {
    return (
      <Tracker
        key={user.uid}
        store={cloud}
        user={{
          name: user.displayName || user.email?.split('@')[0] || 'My workspace',
          email: user.email || undefined,
        }}
        onStorage={options}
        onSignOut={() => {
          void session.logout().catch((e) => setError(firebaseError(e)));
        }}
      />
    );
  }

  return (
    <div className="welcome-page">
      <header className="welcome-brand">
        <span className="brand-mark" aria-hidden="true">
          <Compass size={26} />
        </span>
        RolePilot
      </header>

      {screen === 'setup' ? (
        <main className="connection-card">
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setScreen('choose');
              setError('');
            }}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            Back
          </button>
          <h2 className="setup-heading">Connect your cloud workspace.</h2>
          <p>
            Use your Firebase project for Google sign-in and cross-device syncing. Your applications
            are kept separate from other users’ records.
          </p>
          <ol className="setup-steps">
            <li>Create a Firebase project and register a web app.</li>
            <li>Enable Google in Authentication → Sign-in method.</li>
            <li>Add your hostname (and localhost for development) to Authorized domains.</li>
            <li>
              Create a Firestore database and publish the included <code>firestore.rules</code>.
            </li>
            <li>Paste the web app config as JSON below.</li>
          </ol>
          <label className="form-field">
            <span>Firebase web configuration</span>
            <textarea
              value={json}
              onChange={(e) => setJson(e.target.value)}
              placeholder={
                '{\n  "apiKey": "…",\n  "authDomain": "…",\n  "projectId": "…",\n  "appId": "…"\n}'
              }
            />
          </label>
          <p className="setup-caption">
            This saves the connection settings in this browser. It does not enable Google sign-in or
            deploy security rules for you. Only use the public web config.
          </p>
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <div className="connection-actions">
            <button
              type="button"
              className="primary-button"
              onClick={() => {
                try {
                  const parsed = validateConfig(JSON.parse(json));
                  if (!writeStorage(CONFIG_KEY, JSON.stringify(parsed))) {
                    setError('Browser storage is unavailable; unable to save configuration.');
                    return;
                  }
                  writeStorage(MODE_KEY, 'firebase');
                  setConfig(parsed);
                  setMode('firebase');
                  setScreen('choose');
                  setError('');
                } catch (e) {
                  setError(
                    e instanceof SyntaxError
                      ? 'Paste valid JSON with double-quoted keys and values.'
                      : firebaseError(e),
                  );
                }
              }}
            >
              Save configuration
              <ArrowRight size={16} aria-hidden="true" />
            </button>
            <a
              className="secondary-button"
              href="https://console.firebase.google.com/"
              target="_blank"
              rel="noopener noreferrer"
            >
              Firebase console
            </a>
            {config && !hasEnvConfig() && (
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  removeStorage(CONFIG_KEY);
                  setConfig(null);
                  setJson('');
                  setError('');
                  choose('choose');
                }}
              >
                Clear saved config
              </button>
            )}
          </div>
        </main>
      ) : (
        <main className="welcome-card">
          <div className="eyebrow">YOUR NEXT CHAPTER STARTS HERE</div>
          <h1>
            A home for
            <br />
            every opportunity.
          </h1>
          <p>
            Keep applications, follow-ups, and deadlines together. Turn your job search into a clear
            next step.
          </p>
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          {mode === 'firebase' && config ? (
            <>
              <button
                type="button"
                className="primary-button"
                disabled={checking || busy || !session}
                onClick={async () => {
                  if (!session) return;
                  setBusy(true);
                  setError('');
                  try {
                    await session.login();
                  } catch (e) {
                    setError(firebaseError(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {checking ? 'Checking sign-in…' : busy ? 'Opening Google…' : 'Continue with Google'}
                <ArrowRight size={17} aria-hidden="true" />
              </button>
              <div className="connection-caption">Project: {config.projectId}</div>
              <button type="button" className="text-button" onClick={options}>
                Choose another workspace
                <ArrowRight size={15} aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              <button type="button" className="primary-button" onClick={() => choose('local')}>
                Use this browser
                <ArrowRight size={17} aria-hidden="true" />
              </button>
              <p className="local-explanation">
                No account or API key needed. Data stays on this device.
              </p>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  if (config) choose('firebase');
                  else setScreen('setup');
                }}
              >
                {config ? 'Sign in to cloud workspace' : 'Connect Google & cloud sync'}
                <ArrowRight size={15} aria-hidden="true" />
              </button>
              {config && (
                <div className="change-config-row">
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => {
                      setError('');
                      setScreen('setup');
                    }}
                  >
                    Change Firebase configuration
                  </button>
                </div>
              )}
            </>
          )}
          <div className="welcome-features">
            <span>
              <ShieldCheck size={17} aria-hidden="true" />
              Private workspace
            </span>
            <span>
              <Cloud size={17} aria-hidden="true" />
              Optional cloud sync
            </span>
            <span>
              <History size={17} aria-hidden="true" />
              Progress tracked
            </span>
          </div>
        </main>
      )}
      <footer className="welcome-foot">Built by Jason Edwards</footer>
    </div>
  );
}

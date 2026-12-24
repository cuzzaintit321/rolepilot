import { getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  getFirestore,
  onSnapshot,
  runTransaction,
  setDoc,
} from 'firebase/firestore';
import {
  AppError,
  normalizeWarningDays,
  sanitizeLoadedApplication,
  validateWarningDays,
} from './domain';
import type { Application } from './domain';
import { applyMutation } from './client-store';
import type { Store } from './client-store';
import { firebaseError, validateConfig } from './firebase-config';
import type { Config } from './firebase-config';

export { firebaseError, validateConfig };
export type { Config };

function configHash(config: Config): string {
  const input = `${config.projectId}|${config.appId}|${config.authDomain}|${config.apiKey}`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

export function firebaseSession(config: Config) {
  const name = `acc-${config.projectId}-${configHash(config)}`;
  const app = getApps().find((a) => a.name === name) || initializeApp(config, name);
  const auth = getAuth(app);
  const db = getFirestore(app);
  return {
    auth,
    db,
    listen: onAuthStateChanged,
    login: () => signInWithPopup(auth, new GoogleAuthProvider()),
    logout: () => signOut(auth),
  };
}

export function createFirebaseStore(
  session: ReturnType<typeof firebaseSession>,
  uid: string,
): Store {
  const { db, auth } = session;
  const appsRef = collection(db, 'users', uid, 'applications');
  const prefsRef = doc(db, 'users', uid, 'settings', 'preferences');

  function requireIdentity(): void {
    if (auth.currentUser?.uid !== uid) {
      throw new AppError('Your sign-in changed. Reopen the workspace.', 'UNAUTHORIZED');
    }
  }

  async function records(): Promise<Application[]> {
    const data = await getDocsFromServer(appsRef);
    return data.docs
      .map((d) => sanitizeLoadedApplication({ ...d.data(), id: d.id }))
      .filter((item): item is Application => item !== null);
  }

  return {
    mode: 'cloud',
    load: async () => {
      requireIdentity();
      try {
        const [applications, prefs] = await Promise.all([records(), getDocFromServer(prefsRef)]);
        return {
          applications,
          warningDays: prefs.exists() ? normalizeWarningDays(prefs.data().warningDays, 3) : 3,
        };
      } catch (e) {
        if (e instanceof AppError) throw e;
        throw new AppError(firebaseError(e));
      }
    },
    mutate: async (m) => {
      requireIdentity();
      try {
        const all = await records();
        const result = applyMutation(all, m);
        const id = result.record?.id || m.id;
        if (!id) throw new AppError('Application ID is missing.');
        const target = doc(appsRef, id);
        const previous = all.find((a) => a.id === id);

        return await runTransaction(db, async (tx) => {
          const current = await tx.get(target);
          if (previous) {
            if (!current.exists() || current.data().revision !== previous.revision) {
              throw new AppError(
                'This application changed elsewhere. Reopen it before saving.',
                'CONFLICT',
              );
            }
          } else if (current.exists()) {
            throw new AppError(
              'An application with this ID already exists. Review the import.',
              'CONFLICT',
            );
          }
          if (result.record) tx.set(target, result.record);
          else tx.delete(target);
          return result.record;
        });
      } catch (e) {
        if (e instanceof AppError) throw e;
        throw new AppError(firebaseError(e));
      }
    },
    preferences: async (warningDays) => {
      requireIdentity();
      const validDays = validateWarningDays(warningDays);
      try {
        await setDoc(prefsRef, { warningDays: validDays });
      } catch (e) {
        throw new AppError(firebaseError(e));
      }
    },
    subscribe: (fn) => {
      const unsubApps = onSnapshot(appsRef, () => fn(), () => fn());
      const unsubPrefs = onSnapshot(prefsRef, () => fn(), () => fn());
      return () => {
        unsubApps();
        unsubPrefs();
      };
    },
  };
}

export type Config = {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
};

const REQUIRED_KEYS: (keyof Config)[] = ['apiKey', 'authDomain', 'projectId', 'appId'];

export function validateConfig(value: unknown): Config {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Paste a Firebase web config JSON object.');
  }
  const v = value as Record<string, unknown>;
  if (v.private_key || v.private_key_id || v.client_email || v.type === 'service_account') {
    throw new Error('Use the web app configuration, not a service-account key.');
  }
  const out: Record<string, string> = {};
  for (const key of REQUIRED_KEYS) {
    const raw = v[key];
    if (typeof raw !== 'string' || !raw.trim()) {
      throw new Error(`The config is missing ${key}.`);
    }
    const trimmed = raw.trim();
    if (trimmed.length > 256 || /\s/.test(trimmed)) {
      throw new Error(`The config has an invalid ${key}.`);
    }
    out[key] = trimmed;
  }
  if (!/^[a-z0-9-]+$/i.test(out.projectId)) {
    throw new Error('The config has an invalid projectId.');
  }
  if (!/^[a-z0-9.-]+(?::\d+)?$/i.test(out.authDomain)) {
    throw new Error('The config authDomain must be a hostname without https://.');
  }
  return out as Config;
}

export function firebaseError(e: unknown): string {
  const code = (e as { code?: string })?.code;
  switch (code) {
    case 'auth/unauthorized-domain':
      return 'Add this hostname to Firebase Authentication’s Authorized domains, then try Google sign-in again.';
    case 'unavailable':
    case 'deadline-exceeded':
    case 'auth/network-request-failed':
      return 'Cloud storage could not be reached. Check your connection and try again.';
    case 'auth/invalid-api-key':
      return 'Check the API key in your Firebase web configuration.';
    case 'permission-denied':
      return 'Cloud access was denied. Deploy the included Firestore rules to your Firebase project and sign in again.';
    case 'auth/operation-not-allowed':
      return 'Enable Google as a sign-in provider in Firebase Authentication.';
    case 'auth/popup-blocked':
      return 'Allow this sign-in popup, then click Continue with Google again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'The sign-in window was closed. You can try again.';
    default:
      return e instanceof Error ? e.message : 'Cloud connection failed. Please try again.';
  }
}

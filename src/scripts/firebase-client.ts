import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  browserLocalPersistence,
  setPersistence,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  serverTimestamp
} from 'firebase/firestore';
import { load as parseYaml } from 'js-yaml';

interface FirebaseClientConfig {
  projectId?: string;
  appId?: string;
  apiKey?: string;
  authDomain?: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
}

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};

interface HyperionErrorTrackerApi {
  trackError: (category: string, errorOrMessage: unknown, meta?: Record<string, unknown>) => void;
}

function reportUmamiError(category: string, errorOrMessage: unknown, meta?: Record<string, unknown>): void {
  try {
    const tracker = (window as unknown as { HyperionErrorTracker?: HyperionErrorTrackerApi }).HyperionErrorTracker;
    if (tracker && typeof tracker.trackError === 'function') {
      tracker.trackError(category, errorOrMessage, meta);
    }
  } catch {
    // Ignore analytics errors
  }
}

// Expose js-yaml parser cleanly for browser timeline YAML engine
(window as unknown as Record<string, unknown>).HyperionYamlParser = (raw: string) => parseYaml(raw);

// Expose optional remote API base URL when static frontend is deployed to a CDN
const configuredApiBase = String(env.VITE_API_BASE_URL || '')
  .trim()
  .replace(/\/+$/, '');
if (configuredApiBase && !(window as unknown as Record<string, unknown>).__HYPERION_API_BASE__) {
  (window as unknown as Record<string, unknown>).__HYPERION_API_BASE__ = configuredApiBase;
}

// Load local firebase-applet-config.json when present (excluded in gitignored CDN builds),
// falling back to VITE_FIREBASE_CONFIG or individual VITE_FIREBASE_* environment variables.
const localConfigModules = import.meta.glob('../../firebase-applet-config.json', {
  eager: true
}) as Record<string, { default?: FirebaseClientConfig } | FirebaseClientConfig>;

const firstLocalModule = Object.values(localConfigModules)[0];
const localConfig: FirebaseClientConfig | null = firstLocalModule
  ? ('default' in firstLocalModule && firstLocalModule.default
      ? firstLocalModule.default
      : (firstLocalModule as FirebaseClientConfig))
  : null;

let envJsonConfig: FirebaseClientConfig | null = null;
if (env.VITE_FIREBASE_CONFIG) {
  const rawConfig = env.VITE_FIREBASE_CONFIG.trim();
  if (rawConfig.startsWith('{')) {
    try {
      envJsonConfig = JSON.parse(rawConfig) as FirebaseClientConfig;
    } catch (err) {
      console.error('Failed to parse VITE_FIREBASE_CONFIG:', err);
      reportUmamiError('init_error', err, { stage: 'parse_firebase_config' });
    }
  } else {
    console.warn('VITE_FIREBASE_CONFIG should be raw JSON (not a filename); using firebase-applet-config.json if present.');
  }
}

const envFieldsConfig: FirebaseClientConfig | null = env.VITE_FIREBASE_PROJECT_ID
  ? {
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
      appId: env.VITE_FIREBASE_APP_ID,
      firestoreDatabaseId: env.VITE_FIREBASE_DATABASE_ID,
      storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID
    }
  : null;

const firebaseConfig: FirebaseClientConfig | null = localConfig || envJsonConfig || envFieldsConfig;

const isConfigured = Boolean(
  firebaseConfig &&
  firebaseConfig.projectId &&
  firebaseConfig.projectId !== 'remixed-project-id'
);

const app = isConfigured && firebaseConfig
  ? (getApps().length ? getApp() : initializeApp(firebaseConfig))
  : null;

export const db = app
  ? (firebaseConfig?.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== '(default)'
      ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
      : getFirestore(app))
  : null;

export const auth = app ? getAuth(app) : null;
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
if (auth) {
  setPersistence(auth, browserLocalPersistence).catch(() => {});
}

const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write'
} as const;

type OperationTypeValue = (typeof OperationType)[keyof typeof OperationType];

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationTypeValue;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

function handleFirestoreError(
  error: unknown,
  operationType: OperationTypeValue,
  path: string | null
): never {
  const currentUser = auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid ?? null,
      email: currentUser?.email ?? null,
      emailVerified: currentUser?.emailVerified ?? null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId ?? null,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email
        })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  reportUmamiError('firestore_error', error, {
    operation: operationType,
    path: path ? path.replace(/users\/[^/]+/, 'users/[uid]') : ''
  });
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  testConnection();
}

let activeProfileSync: Promise<void> | null = null;
let lastSyncedUid: string | null = null;

async function syncUserProfile(user: User): Promise<void> {
  if (!db || !user?.uid || !user.emailVerified) return;
  if (activeProfileSync) {
    return activeProfileSync;
  }
  if (lastSyncedUid === user.uid) return;

  activeProfileSync = (async () => {
    const userPath = `users/${user.uid}`;
    const userRef = doc(db, 'users', user.uid);
    const safeName = (user.displayName || 'Studio Editor').trim().slice(0, 120) || 'Studio Editor';
    const safePhoto =
      typeof user.photoURL === 'string' && user.photoURL.trim().length > 0
        ? user.photoURL.trim().slice(0, 512)
        : null;

    let existingSnap;
    try {
      existingSnap = await getDoc(userRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, userPath);
    }

    try {
      if (existingSnap && existingSnap.exists()) {
        const updatePayload: Record<string, unknown> = {
          displayName: safeName,
          updatedAt: serverTimestamp()
        };
        if (safePhoto) {
          updatePayload.photoURL = safePhoto;
        }
        await updateDoc(userRef, updatePayload);
      } else {
        const createPayload: Record<string, unknown> = {
          uid: user.uid,
          displayName: safeName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        };
        if (safePhoto) {
          createPayload.photoURL = safePhoto;
        }
        await setDoc(userRef, createPayload);
      }
      lastSyncedUid = user.uid;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, userPath);
    }
  })().finally(() => {
    activeProfileSync = null;
  });

  return activeProfileSync;
}

let currentAuthUser: User | null = null;
let authReady = false;
const listeners = new Set<(user: User | null, ready: boolean) => void>();

function notifyAuthListeners() {
  for (const cb of listeners) {
    try {
      cb(currentAuthUser, authReady);
    } catch (e) {
      console.error('Auth listener error:', e);
      reportUmamiError('auth_error', e, { stage: 'auth_listener' });
    }
  }
  window.dispatchEvent(
    new CustomEvent('hyperion-auth-changed', {
      detail: {
        ready: authReady,
        user: currentAuthUser
          ? {
              uid: currentAuthUser.uid,
              displayName: currentAuthUser.displayName || 'User',
              email: currentAuthUser.email || '',
              photoURL: currentAuthUser.photoURL || ''
            }
          : null
      }
    })
  );
  updateSettingsAccountUI();
}

function updateSettingsAccountUI() {
  const signedOutEl = document.getElementById('settings-auth-signed-out');
  const signedInEl = document.getElementById('settings-auth-signed-in');
  const avatar = document.getElementById('settings-auth-avatar') as HTMLImageElement | null;
  const avatarFallback = document.getElementById('settings-auth-avatar-fallback');
  const nameEl = document.getElementById('settings-auth-name');
  const emailEl = document.getElementById('settings-auth-email');
  const errorEl = document.getElementById('settings-auth-error');

  if (!signedOutEl || !signedInEl) return;
  if (errorEl) errorEl.classList.add('hidden');

  if (currentAuthUser) {
    signedOutEl.classList.add('hidden');
    signedInEl.classList.remove('hidden');
    if (nameEl) nameEl.textContent = currentAuthUser.displayName || 'Google Account';
    if (emailEl) emailEl.textContent = currentAuthUser.email || '';
    if (avatar && currentAuthUser.photoURL) {
      avatar.src = currentAuthUser.photoURL;
      avatar.classList.remove('hidden');
      if (avatarFallback) avatarFallback.classList.add('hidden');
    } else {
      if (avatar) avatar.classList.add('hidden');
      if (avatarFallback) avatarFallback.classList.remove('hidden');
    }
  } else {
    signedInEl.classList.add('hidden');
    signedOutEl.classList.remove('hidden');
    if (avatar) avatar.classList.add('hidden');
    if (avatarFallback) avatarFallback.classList.remove('hidden');
  }
}

if (auth) {
  onAuthStateChanged(auth, (user) => {
    currentAuthUser = user;
    authReady = true;
    notifyAuthListeners();
    if (user) {
      syncUserProfile(user).catch((err) => {
        console.warn('Profile sync warning:', err);
        reportUmamiError('firestore_error', err, { stage: 'sync_user_profile' });
      });
    }
  });
} else {
  authReady = true;
}

function getSignInErrorMessage(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  switch (code) {
    case 'auth/unauthorized-domain':
      return `Domain "${host}" is not authorized for Google Sign-In. Add it in Firebase Console → Authentication → Settings → Authorized domains.`;
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Please allow popups for this site and try again.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in popup closed before completing. If it closed automatically, ensure this domain is added to Firebase Authorized Domains and popups are allowed.';
    case 'auth/operation-not-allowed':
      return 'Google Sign-In is not enabled for this Firebase project.';
    case 'auth/network-request-failed':
      return 'Network error during sign-in. Please check your connection and try again.';
    case 'auth/not-configured':
      return 'Authentication is not configured for this build. Ensure firebase-applet-config.json or valid VITE_FIREBASE_CONFIG JSON is provided at build time.';
    default:
      return code
        ? `Sign-in could not be completed (${code}). Please try again.`
        : 'Sign-in could not be completed. Please try again.';
  }
}

const HyperionAuth = {
  isReady: () => authReady,
  getUser: () => currentAuthUser,
  getSignInErrorMessage,
  async getIdToken(forceRefresh = false): Promise<string | null> {
    if (!currentAuthUser) return null;
    try {
      return await currentAuthUser.getIdToken(forceRefresh);
    } catch {
      return null;
    }
  },
  async signIn(): Promise<User | null> {
    if (!auth) {
      const cfgErr = new Error('Authentication is not configured.') as Error & { code?: string };
      cfgErr.code = 'auth/not-configured';
      throw cfgErr;
    }
    const cred = await signInWithPopup(auth, googleProvider);
    currentAuthUser = cred.user;
    notifyAuthListeners();
    return cred.user;
  },
  async signOut(): Promise<void> {
    if (!auth) return;
    lastSyncedUid = null;
    await firebaseSignOut(auth);
    currentAuthUser = null;
    notifyAuthListeners();
  },
  onAuthChange(cb: (user: User | null, ready: boolean) => void): () => void {
    listeners.add(cb);
    cb(currentAuthUser, authReady);
    return () => listeners.delete(cb);
  }
};

(window as unknown as Record<string, unknown>).HyperionAuth = HyperionAuth;

document.addEventListener('DOMContentLoaded', () => {
  updateSettingsAccountUI();
  const signInBtn = document.getElementById('settings-auth-signin-btn');
  const signOutBtn = document.getElementById('settings-auth-signout-btn');
  const errorEl = document.getElementById('settings-auth-error');

  signInBtn?.addEventListener('click', async () => {
    if (errorEl) errorEl.classList.add('hidden');
    signInBtn.setAttribute('disabled', 'true');
    try {
      await HyperionAuth.signIn();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      console.warn('Google Sign-In did not complete:', code || err);
      if (code !== 'auth/cancelled-popup-request') {
        reportUmamiError('auth_error', err, {
          stage: 'settings_signin',
          code: code || 'unknown',
          host: window.location.hostname
        });
      }
      if (errorEl) {
        errorEl.textContent = getSignInErrorMessage(err);
        errorEl.classList.remove('hidden');
      }
    } finally {
      signInBtn.removeAttribute('disabled');
    }
  });

  signOutBtn?.addEventListener('click', async () => {
    await HyperionAuth.signOut();
  });
});

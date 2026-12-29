/**
 * Firebase configuration (optional).
 *
 * DocForge is local-first and loginless. Firebase is disabled by default and
 * must never be required for core editing/preview/export/storage flows.
 *
 * Only public Firebase web config values belong here (Vite-exposed). Never put
 * service account keys or admin credentials in client env.
 */
export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
}

export interface FirebaseRuntimeConfig {
  enabled: boolean;
  useEmulators: boolean;
  analyticsEnabled: boolean;
  performanceEnabled: boolean;
  appCheckSiteKey: string;
  remoteConfigFetchMs: number;
  webConfig: FirebaseWebConfig | null;
  missingKeys: string[];
}

function readEnv(value: string | undefined): string {
  return value?.trim() ?? "";
}

function readBool(value: string | undefined, fallback: boolean): boolean {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) return fallback;
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

function readPositiveInt(value: string | undefined, fallback: number): number {
  const raw = value?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.floor(parsed);
}

const REQUIRED_WEB_CONFIG_KEYS = [
  "apiKey",
  "authDomain",
  "projectId",
  "storageBucket",
  "messagingSenderId",
  "appId",
] as const;

export function readFirebaseRuntimeConfig(
  env: Record<string, string | boolean | undefined> = import.meta.env as unknown as Record<string, string | boolean | undefined>
): FirebaseRuntimeConfig {
  const webConfig: FirebaseWebConfig = {
    apiKey: readEnv(typeof env.VITE_FIREBASE_API_KEY === "string" ? env.VITE_FIREBASE_API_KEY : undefined),
    authDomain: readEnv(typeof env.VITE_FIREBASE_AUTH_DOMAIN === "string" ? env.VITE_FIREBASE_AUTH_DOMAIN : undefined),
    projectId: readEnv(typeof env.VITE_FIREBASE_PROJECT_ID === "string" ? env.VITE_FIREBASE_PROJECT_ID : undefined),
    storageBucket: readEnv(typeof env.VITE_FIREBASE_STORAGE_BUCKET === "string" ? env.VITE_FIREBASE_STORAGE_BUCKET : undefined),
    messagingSenderId: readEnv(typeof env.VITE_FIREBASE_MESSAGING_SENDER_ID === "string" ? env.VITE_FIREBASE_MESSAGING_SENDER_ID : undefined),
    appId: readEnv(typeof env.VITE_FIREBASE_APP_ID === "string" ? env.VITE_FIREBASE_APP_ID : undefined),
  };
  const measurementId = readEnv(typeof env.VITE_FIREBASE_MEASUREMENT_ID === "string" ? env.VITE_FIREBASE_MEASUREMENT_ID : undefined);
  if (measurementId) webConfig.measurementId = measurementId;

  const missingKeys = REQUIRED_WEB_CONFIG_KEYS.filter(key => !webConfig[key]);
  const enabled = readBool(typeof env.VITE_FIREBASE_ENABLED === "string" ? env.VITE_FIREBASE_ENABLED : undefined, false);

  return {
    enabled,
    useEmulators: readBool(typeof env.VITE_FIREBASE_USE_EMULATORS === "string" ? env.VITE_FIREBASE_USE_EMULATORS : undefined, false),
    analyticsEnabled: readBool(typeof env.VITE_FIREBASE_ANALYTICS_ENABLED === "string" ? env.VITE_FIREBASE_ANALYTICS_ENABLED : undefined, false),
    performanceEnabled: readBool(typeof env.VITE_FIREBASE_PERFORMANCE_ENABLED === "string" ? env.VITE_FIREBASE_PERFORMANCE_ENABLED : undefined, false),
    appCheckSiteKey: readEnv(typeof env.VITE_FIREBASE_APPCHECK_SITE_KEY === "string" ? env.VITE_FIREBASE_APPCHECK_SITE_KEY : undefined),
    remoteConfigFetchMs: readPositiveInt(typeof env.VITE_FIREBASE_REMOTE_CONFIG_FETCH_MS === "string" ? env.VITE_FIREBASE_REMOTE_CONFIG_FETCH_MS : undefined, 300000),
    webConfig: missingKeys.length === 0 ? webConfig : null,
    missingKeys,
  };
}

export const firebaseRuntimeConfig = readFirebaseRuntimeConfig();

export function isFirebaseRuntimeEnabled(config: FirebaseRuntimeConfig = firebaseRuntimeConfig): boolean {
  return config.enabled && config.webConfig !== null;
}

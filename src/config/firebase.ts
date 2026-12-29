/**
 * Firebase configuration (optional, Spark/free tier only).
 *
 * DocForge is local-first and loginless. Firebase is disabled by default and
 * must never be required for core editing/preview/export/storage flows.
 *
 * Only public Firebase web config values belong here (Vite-exposed). Never put
 * service account keys, admin credentials, or App Check debug tokens in client
 * env. Never hardcode a real project config in source: supply it via
 * `.env.local` or the deployment environment.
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
  /** Master switch: no Firebase runtime work happens unless true + valid config. */
  enabled: boolean;
  /** Deploy-time flag for `npm run deploy:hosting` (never loads a runtime SDK). */
  hostingEnabled: boolean;
  /** Point Firestore at the local Firebase Emulator Suite (127.0.0.1:8080). */
  useEmulators: boolean;
  analyticsEnabled: boolean;
  performanceEnabled: boolean;
  /** Public read-only template catalog backed by Firestore. */
  publicTemplatesEnabled: boolean;
  appCheckSiteKey: string;
  webConfig: FirebaseWebConfig | null;
  missingKeys: string[];
  invalidKeys: string[];
  warnings: string[];
}

export type FirebaseEnv = Record<string, string | boolean | undefined>;

const REQUIRED_WEB_CONFIG_KEYS = [
  "apiKey",
  "authDomain",
  "projectId",
  "storageBucket",
  "messagingSenderId",
  "appId",
] as const;

function readEnv(env: FirebaseEnv, key: string): string {
  const value = env[key];
  return typeof value === "string" ? value.trim() : "";
}

function readBool(env: FirebaseEnv, key: string, fallback: boolean): boolean {
  const value = env[key];
  if (typeof value === "boolean") return value;
  const normalized = value?.trim().toLowerCase();
  if (!normalized) return fallback;
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

function isValidUrlLike(value: string): boolean {
  if (/[\s]/.test(value)) return false;
  if (value.startsWith("http://") || value.startsWith("https://")) {
    try {
      new URL(value);
      return true;
    } catch {
      return false;
    }
  }
  // Firebase authDomain / storageBucket are hostnames such as
  // "proj.firebaseapp.com" or "proj.firebasestorage.app".
  return /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i.test(value);
}

function validateWebConfig(webConfig: FirebaseWebConfig): string[] {
  const invalid: string[] = [];
  if (
    !webConfig.apiKey ||
    webConfig.apiKey.length < 8 ||
    !/^[A-Za-z0-9_-]+$/.test(webConfig.apiKey)
  ) {
    invalid.push("apiKey");
  }
  if (!isValidUrlLike(webConfig.authDomain)) invalid.push("authDomain");
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(webConfig.projectId)) {
    invalid.push("projectId");
  }
  if (!isValidUrlLike(webConfig.storageBucket)) invalid.push("storageBucket");
  if (!/^\d{6,}$/.test(webConfig.messagingSenderId)) {
    invalid.push("messagingSenderId");
  }
  if (!/^1:\d+:(web|android|ios):[A-Za-z0-9]+$/.test(webConfig.appId)) {
    invalid.push("appId");
  }
  if (
    webConfig.measurementId &&
    !/^G-[A-Z0-9]{6,}$/.test(webConfig.measurementId)
  ) {
    invalid.push("measurementId");
  }
  return invalid;
}

/**
 * Pure env reader; accepts any env record so tests and tooling can validate
 * configurations without touching `import.meta.env`.
 */
export function readFirebaseRuntimeConfig(
  env: FirebaseEnv = import.meta.env as unknown as FirebaseEnv
): FirebaseRuntimeConfig {
  const webConfig: FirebaseWebConfig = {
    apiKey: readEnv(env, "VITE_FIREBASE_API_KEY"),
    authDomain: readEnv(env, "VITE_FIREBASE_AUTH_DOMAIN"),
    projectId: readEnv(env, "VITE_FIREBASE_PROJECT_ID"),
    storageBucket: readEnv(env, "VITE_FIREBASE_STORAGE_BUCKET"),
    messagingSenderId: readEnv(env, "VITE_FIREBASE_MESSAGING_SENDER_ID"),
    appId: readEnv(env, "VITE_FIREBASE_APP_ID"),
  };
  const measurementId = readEnv(env, "VITE_FIREBASE_MEASUREMENT_ID");
  if (measurementId) webConfig.measurementId = measurementId;

  const missingKeys: string[] = REQUIRED_WEB_CONFIG_KEYS.filter(
    key => !webConfig[key]
  );
  const invalidKeys =
    missingKeys.length === 0 ? validateWebConfig(webConfig) : [];
  const enabled = readBool(env, "VITE_FIREBASE_ENABLED", false);
  const analyticsEnabled = readBool(
    env,
    "VITE_FIREBASE_ANALYTICS_ENABLED",
    false
  );
  const performanceEnabled = readBool(
    env,
    "VITE_FIREBASE_PERFORMANCE_ENABLED",
    false
  );
  const publicTemplatesEnabled = readBool(
    env,
    "VITE_FIREBASE_TEMPLATES_ENABLED",
    false
  );
  const appCheckSiteKey = readEnv(env, "VITE_FIREBASE_APPCHECK_SITE_KEY");
  const useEmulators = readBool(env, "VITE_FIREBASE_USE_EMULATORS", false);
  const hostingEnabled = readBool(env, "VITE_FIREBASE_HOSTING_ENABLED", false);

  const warnings: string[] = [];
  if (analyticsEnabled && !measurementId) {
    warnings.push(
      "Firebase Analytics is enabled but VITE_FIREBASE_MEASUREMENT_ID is empty; analytics will stay off."
    );
  }
  if (appCheckSiteKey && useEmulators) {
    warnings.push(
      "App Check is skipped while VITE_FIREBASE_USE_EMULATORS=true; the Firestore emulator does not enforce App Check."
    );
  }

  return {
    enabled,
    hostingEnabled,
    useEmulators,
    analyticsEnabled,
    performanceEnabled,
    publicTemplatesEnabled,
    appCheckSiteKey,
    webConfig:
      missingKeys.length === 0 && invalidKeys.length === 0 ? webConfig : null,
    missingKeys,
    invalidKeys,
    warnings,
  };
}

export type FirebaseServiceName =
  "analytics" | "performance" | "appCheck" | "firestore";

/** Runtime services selected by config flags (hosting is deploy-time only). */
export function getSelectedFirebaseServices(
  config: FirebaseRuntimeConfig
): FirebaseServiceName[] {
  if (!isFirebaseRuntimeEnabled(config)) return [];
  const services: FirebaseServiceName[] = [];
  if (config.analyticsEnabled && config.webConfig?.measurementId) {
    services.push("analytics");
  }
  if (config.performanceEnabled) services.push("performance");
  if (config.appCheckSiteKey) services.push("appCheck");
  if (config.publicTemplatesEnabled) services.push("firestore");
  return services;
}

export const firebaseRuntimeConfig = readFirebaseRuntimeConfig();

export function isFirebaseRuntimeEnabled(
  config: FirebaseRuntimeConfig = firebaseRuntimeConfig
): boolean {
  return config.enabled && config.webConfig !== null;
}

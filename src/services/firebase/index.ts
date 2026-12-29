import {
  firebaseRuntimeConfig,
  getSelectedFirebaseServices,
  isFirebaseRuntimeEnabled,
  type FirebaseRuntimeConfig,
  type FirebaseServiceName,
} from "@/config/firebase";
import { logger } from "@/utils/logger";

export type { FirebaseServiceName };

export type FirebaseStatusReason =
  | "disabled"
  | "missing_config"
  | "invalid_config"
  | "no_runtime_services_selected"
  | "ready"
  | "init_failed";

export interface FirebaseStatus {
  enabled: boolean;
  configured: boolean;
  /** True when config is valid and at least one runtime service is selected. */
  active: boolean;
  reason: FirebaseStatusReason;
  missingKeys: string[];
  invalidKeys: string[];
  selectedServices: FirebaseServiceName[];
  warnings: string[];
}

/** Config-only status. Never imports the Firebase SDK. */
export function getFirebaseStatus(
  config: FirebaseRuntimeConfig = firebaseRuntimeConfig
): FirebaseStatus {
  const selectedServices = getSelectedFirebaseServices(config);
  const base = {
    enabled: config.enabled,
    configured: config.webConfig !== null,
    missingKeys: config.missingKeys,
    invalidKeys: config.invalidKeys,
    selectedServices,
    warnings: config.warnings,
  };
  if (!config.enabled) {
    return { ...base, active: false, reason: "disabled" };
  }
  if (config.missingKeys.length > 0) {
    return { ...base, active: false, reason: "missing_config" };
  }
  if (config.invalidKeys.length > 0 || config.webConfig === null) {
    return { ...base, active: false, reason: "invalid_config" };
  }
  if (selectedServices.length === 0) {
    return { ...base, active: false, reason: "no_runtime_services_selected" };
  }
  return { ...base, active: true, reason: "ready" };
}

let appPromise: Promise<import("firebase/app").FirebaseApp | null> | null =
  null;

async function initializeAppCheckIfConfigured(
  app: import("firebase/app").FirebaseApp,
  config: FirebaseRuntimeConfig
): Promise<void> {
  if (!config.appCheckSiteKey || config.useEmulators) return;
  if (typeof window === "undefined") return;
  try {
    const { initializeAppCheck, ReCaptchaV3Provider } =
      await import("firebase/app-check");
    initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(config.appCheckSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  } catch (error) {
    // App Check failures must never block the app. If it was already
    // initialized (e.g. hot reload), treating it as a warning is safe.
    logger.warn("Firebase App Check could not be initialized", error);
  }
}

/**
 * Lazily imports and initializes the Firebase app only when runtime usage is
 * enabled AND the web config is complete/valid. Returns null when disabled.
 * Throws on SDK load/init failure so callers can degrade gracefully.
 */
export async function getFirebaseApp(
  config: FirebaseRuntimeConfig = firebaseRuntimeConfig
): Promise<import("firebase/app").FirebaseApp | null> {
  if (!isFirebaseRuntimeEnabled(config) || config.webConfig === null) {
    return null;
  }
  if (!appPromise) {
    const webConfig = config.webConfig;
    appPromise = (async () => {
      const { getApps, initializeApp } = await import("firebase/app");
      const existing = getApps().find(app => app.name === "[DEFAULT]");
      const app = existing ?? initializeApp(webConfig);
      await initializeAppCheckIfConfigured(app, config);
      return app;
    })().catch(error => {
      appPromise = null;
      throw error;
    });
  }
  return appPromise;
}

/**
 * Initializes the Firebase app (and App Check when configured) for enabled
 * configurations. Never throws: failures are reported in status for graceful
 * degradation. No Firebase SDK is imported for disabled/invalid configs.
 */
export async function initializeFirebaseIfEnabled(
  config: FirebaseRuntimeConfig = firebaseRuntimeConfig
): Promise<FirebaseStatus> {
  const status = getFirebaseStatus(config);
  if (!status.active) return status;
  try {
    const app = await getFirebaseApp(config);
    if (!app) {
      return {
        ...status,
        active: false,
        reason: "no_runtime_services_selected",
      };
    }
    return status;
  } catch (error) {
    logger.warn("Firebase initialization failed; continuing locally", error);
    return {
      ...status,
      active: false,
      reason: "init_failed",
      warnings: [
        ...status.warnings,
        "Firebase could not be initialized; DocForge continues in local-only mode.",
      ],
    };
  }
}

/** Test helper: allows re-initializing against a different config/emulator. */
export function resetFirebaseForTests(): void {
  appPromise = null;
}

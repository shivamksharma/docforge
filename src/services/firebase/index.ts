import { firebaseRuntimeConfig, isFirebaseRuntimeEnabled, type FirebaseRuntimeConfig } from "@/config/firebase";

export type FirebaseServiceName =
  | "app"
  | "analytics"
  | "performance"
  | "remoteConfig"
  | "appCheck"
  | "firestore"
  | "storage"
  | "messaging";

export interface FirebaseStatus {
  enabled: boolean;
  configured: boolean;
  active: boolean;
  reason: "disabled" | "missing_config" | "no_runtime_services_selected" | "not_installed";
  missingKeys: string[];
  selectedServices: FirebaseServiceName[];
}

/**
 * Intentionally no-op.
 *
 * DocForge is local-first/loginless and currently has no genuine Firebase-backed
 * data need. We keep a config/bootstrap boundary so Hosting/optional services can
 * be added later without touching feature code, but we do not load Firebase SDKs
 * or make core features depend on Firebase.
 */
export function getFirebaseStatus(
  config: FirebaseRuntimeConfig = firebaseRuntimeConfig
): FirebaseStatus {
  if (!config.enabled) {
    return { enabled: false, configured: config.webConfig !== null, active: false, reason: "disabled", missingKeys: config.missingKeys, selectedServices: [] };
  }
  if (!isFirebaseRuntimeEnabled(config)) {
    return { enabled: true, configured: false, active: false, reason: "missing_config", missingKeys: config.missingKeys, selectedServices: [] };
  }
  return {
    enabled: true,
    configured: true,
    active: false,
    reason: "no_runtime_services_selected",
    missingKeys: [],
    selectedServices: [],
  };
}

export async function initializeFirebaseIfEnabled(): Promise<FirebaseStatus> {
  // No runtime Firebase SDK/services selected. This remains a safe no-op.
  return getFirebaseStatus();
}

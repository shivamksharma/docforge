import {
  firebaseRuntimeConfig,
  isFirebaseRuntimeEnabled,
  type FirebaseRuntimeConfig,
} from "@/config/firebase";
import { TELEMETRY_CONSENT_KEY_SUFFIX } from "@/config/constants";
import { appConfig } from "@/config/env";
import { logger } from "@/utils/logger";

export type TelemetryConsent = "granted" | "denied";

export type TelemetryEventParams = Record<string, string | number | boolean>;

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

interface TelemetryModule {
  activateFirebaseTelemetry(config: FirebaseRuntimeConfig): Promise<void>;
  deactivateFirebaseTelemetry(): void;
  trackFirebaseEvent(name: string, params?: TelemetryEventParams): void;
  startFirebaseTrace(name: string): () => void;
}

export interface TelemetryOptions {
  config?: FirebaseRuntimeConfig;
  /** Overrides import.meta.env.PROD in tests. */
  isProduction?: boolean;
  storage?: StorageLike | null;
  /** Test seam; production dynamically imports the Firebase telemetry module. */
  loadModule?: () => Promise<TelemetryModule>;
}

const CONSENT_KEY = `${appConfig.storagePrefix}${TELEMETRY_CONSENT_KEY_SUFFIX}`;
let telemetryModule: TelemetryModule | null = null;

function getSafeStorage(options: TelemetryOptions = {}): StorageLike | null {
  if (options.storage !== undefined) return options.storage;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isProduction(options: TelemetryOptions = {}): boolean {
  if (options.isProduction !== undefined) return options.isProduction;
  return Boolean(import.meta.env.PROD);
}

/** True only when at least one telemetry service is configured and enabled. */
export function hasTelemetryServices(
  config: FirebaseRuntimeConfig = firebaseRuntimeConfig
): boolean {
  if (!isFirebaseRuntimeEnabled(config) || config.webConfig === null) {
    return false;
  }
  const analyticsReady = Boolean(
    config.analyticsEnabled && config.webConfig.measurementId
  );
  return analyticsReady || config.performanceEnabled;
}

/**
 * Telemetry is offered only in production builds, when Firebase is configured
 * with at least one telemetry service, and after explicit user opt-in.
 */
export function isTelemetryOfferAvailable(
  options: TelemetryOptions = {}
): boolean {
  const config = options.config ?? firebaseRuntimeConfig;
  return isProduction(options) && hasTelemetryServices(config);
}

export function getStoredTelemetryConsent(
  options: TelemetryOptions = {}
): TelemetryConsent | null {
  const storage = getSafeStorage(options);
  if (!storage) return null;
  try {
    const raw = storage.getItem(CONSENT_KEY);
    return raw === "granted" || raw === "denied" ? raw : null;
  } catch {
    return null;
  }
}

export function setStoredTelemetryConsent(
  consent: TelemetryConsent,
  options: TelemetryOptions = {}
): void {
  const storage = getSafeStorage(options);
  if (!storage) return;
  try {
    storage.setItem(CONSENT_KEY, consent);
  } catch {
    // Storage may be blocked; consent still applies for this page session.
  }
}

function defaultLoadModule(): Promise<TelemetryModule> {
  return import("./firebase/telemetry");
}

/**
 * Activates Firebase telemetry only when production build, configured service,
 * and stored consent ("granted") all agree. Safe to call repeatedly.
 */
export async function activateTelemetry(
  options: TelemetryOptions = {}
): Promise<boolean> {
  const config = options.config ?? firebaseRuntimeConfig;
  if (!isTelemetryOfferAvailable({ ...options, config })) return false;
  if (getStoredTelemetryConsent(options) !== "granted") return false;
  try {
    const loader = options.loadModule ?? defaultLoadModule;
    const module = await loader();
    telemetryModule = module;
    await module.activateFirebaseTelemetry(config);
    return true;
  } catch (error) {
    logger.warn("Telemetry could not be activated", error);
    return false;
  }
}

/** Schedules activation after first paint/idle; never blocks the UI. */
export function scheduleTelemetryActivation(
  options: TelemetryOptions = {}
): void {
  if (typeof window === "undefined") return;
  const run = () => {
    void activateTelemetry(options);
  };
  const idleWindow = window as Window & {
    requestIdleCallback?: (
      callback: () => void,
      options?: { timeout: number }
    ) => number;
  };
  if (typeof idleWindow.requestIdleCallback === "function") {
    idleWindow.requestIdleCallback(run, { timeout: 2000 });
  } else {
    window.setTimeout(run, 0);
  }
}

export function deactivateTelemetry(): void {
  if (!telemetryModule) return;
  try {
    telemetryModule.deactivateFirebaseTelemetry();
  } catch {
    // Telemetry must never break local editing.
  }
}

/** No-op unless the user opted in and telemetry was activated in prod. */
export function trackTelemetryEvent(
  name: string,
  params: TelemetryEventParams = {}
): void {
  if (!telemetryModule) return;
  try {
    telemetryModule.trackFirebaseEvent(name, params);
  } catch {
    // Ignore.
  }
}

/** Returns a safe stop function; no-op unless Performance was activated. */
export function startTelemetryTrace(name: string): () => void {
  if (!telemetryModule) return () => {};
  try {
    return telemetryModule.startFirebaseTrace(name);
  } catch {
    return () => {};
  }
}

/** Test helper. */
export function resetTelemetryForTests(): void {
  telemetryModule = null;
}

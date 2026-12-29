import {
  firebaseRuntimeConfig,
  type FirebaseRuntimeConfig,
} from "@/config/firebase";
import { getFirebaseApp } from "./index";
import { logger } from "@/utils/logger";

type AnalyticsModule = typeof import("firebase/analytics");
type PerformanceModule = typeof import("firebase/performance");
type AnalyticsInstance = ReturnType<AnalyticsModule["getAnalytics"]>;
type PerformanceInstance = ReturnType<
  PerformanceModule["initializePerformance"]
>;

interface TelemetryState {
  analyticsModule: AnalyticsModule | null;
  analytics: AnalyticsInstance | null;
  performanceModule: PerformanceModule | null;
  performance: PerformanceInstance | null;
}

const state: TelemetryState = {
  analyticsModule: null,
  analytics: null,
  performanceModule: null,
  performance: null,
};

let activationPromise: Promise<void> | null = null;

const MAX_EVENT_NAME_LENGTH = 40;
const MAX_TRACE_NAME_LENGTH = 100;

/** GA4 event names: letters/digits/underscores, start with a letter. */
export function sanitizeTelemetryEventName(name: string): string | null {
  const cleaned = name.trim().slice(0, MAX_EVENT_NAME_LENGTH);
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(cleaned)) return null;
  return cleaned;
}

/** Performance trace names: letters/digits/underscores, max 100 chars. */
export function sanitizeTelemetryTraceName(name: string): string | null {
  const cleaned = name.trim().slice(0, MAX_TRACE_NAME_LENGTH);
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(cleaned)) return null;
  return cleaned;
}

function sanitizeEventParams(
  params: Record<string, string | number | boolean>
): Record<string, string | number | boolean> {
  const safe: Record<string, string | number | boolean> = {};
  let count = 0;
  for (const [key, value] of Object.entries(params)) {
    if (count >= 25) break;
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(key)) continue;
    if (typeof value === "string") {
      safe[key] = value.slice(0, 100);
    } else if (typeof value === "number" && Number.isFinite(value)) {
      safe[key] = value;
    } else if (typeof value === "boolean") {
      safe[key] = value;
    }
    count += 1;
  }
  return safe;
}

/**
 * Activates Firebase Analytics and/or Performance Monitoring after explicit
 * consent. Only called from the telemetry service in production builds.
 */
export async function activateFirebaseTelemetry(
  config: FirebaseRuntimeConfig = firebaseRuntimeConfig
): Promise<void> {
  if (activationPromise) return activationPromise;
  activationPromise = (async () => {
    if (
      !config.enabled ||
      !config.webConfig ||
      (!config.analyticsEnabled && !config.performanceEnabled)
    ) {
      return;
    }
    let app: Awaited<ReturnType<typeof getFirebaseApp>>;
    try {
      app = await getFirebaseApp(config);
    } catch (error) {
      logger.warn("Firebase telemetry initialization failed", error);
      return;
    }
    if (!app) return;

    if (config.analyticsEnabled && config.webConfig.measurementId) {
      try {
        const analyticsModule = await import("firebase/analytics");
        const supported = await analyticsModule.isSupported();
        if (supported) {
          const analytics = analyticsModule.getAnalytics(app);
          analyticsModule.setConsent({
            ad_storage: "denied",
            ad_user_data: "denied",
            ad_personalization: "denied",
            analytics_storage: "granted",
          });
          analyticsModule.setAnalyticsCollectionEnabled(analytics, true);
          state.analyticsModule = analyticsModule;
          state.analytics = analytics;
        }
      } catch (error) {
        logger.warn("Firebase Analytics could not be enabled", error);
      }
    }

    if (config.performanceEnabled) {
      try {
        const performanceModule = await import("firebase/performance");
        // getPerformance initializes once and returns the same instance on
        // re-opt-in after consent withdrawal.
        const performance = performanceModule.getPerformance(app);
        performance.dataCollectionEnabled = true;
        performance.instrumentationEnabled = true;
        state.performanceModule = performanceModule;
        state.performance = performance;
      } catch (error) {
        logger.warn("Firebase Performance could not be enabled", error);
      }
    }
  })().catch(error => {
    logger.warn("Firebase telemetry activation failed", error);
  });
  return activationPromise;
}

/** Stops collection immediately when consent is withdrawn (no reload needed). */
export function deactivateFirebaseTelemetry(): void {
  if (state.analytics && state.analyticsModule) {
    try {
      state.analyticsModule.setAnalyticsCollectionEnabled(
        state.analytics,
        false
      );
      state.analyticsModule.setConsent({
        ad_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
        analytics_storage: "denied",
      });
    } catch {
      // Telemetry failures must never affect the app.
    }
  }
  if (state.performance) {
    try {
      state.performance.dataCollectionEnabled = false;
      state.performance.instrumentationEnabled = false;
    } catch {
      // Ignore.
    }
  }
  // Allow a later opt-in to re-enable existing SDK instances.
  activationPromise = null;
}

/** No-op unless Analytics was activated after consent. Never sends PII. */
export function trackFirebaseEvent(
  name: string,
  params: Record<string, string | number | boolean> = {}
): void {
  if (!state.analytics || !state.analyticsModule) return;
  const eventName = sanitizeTelemetryEventName(name);
  if (!eventName) return;
  try {
    state.analyticsModule.logEvent(
      state.analytics,
      eventName,
      sanitizeEventParams(params)
    );
  } catch {
    // Ignore analytics failures.
  }
}

/**
 * Starts a Performance trace if Performance was activated. Returns a stop
 * function that is always safe to call (no-op when disabled/not consented).
 */
export function startFirebaseTrace(name: string): () => void {
  if (!state.performance || !state.performanceModule) return () => {};
  const traceName = sanitizeTelemetryTraceName(name);
  if (!traceName) return () => {};
  try {
    const trace = state.performanceModule.trace(state.performance, traceName);
    trace.start();
    let stopped = false;
    return () => {
      if (stopped) return;
      stopped = true;
      try {
        trace.stop();
      } catch {
        // Ignore trace failures.
      }
    };
  } catch {
    return () => {};
  }
}

/** Test helper. */
export function resetFirebaseTelemetryForTests(): void {
  state.analyticsModule = null;
  state.analytics = null;
  state.performanceModule = null;
  state.performance = null;
  activationPromise = null;
}

import { afterEach, describe, expect, it, vi } from "vitest";
import { readFirebaseRuntimeConfig, type FirebaseEnv } from "@/config/firebase";
import {
  activateTelemetry,
  deactivateTelemetry,
  getStoredTelemetryConsent,
  hasTelemetryServices,
  isTelemetryOfferAvailable,
  resetTelemetryForTests,
  setStoredTelemetryConsent,
  startTelemetryTrace,
  trackTelemetryEvent,
} from "@/services/telemetry";
import {
  sanitizeTelemetryEventName,
  sanitizeTelemetryTraceName,
} from "@/services/firebase/telemetry";

const VALID_ENV: FirebaseEnv = {
  VITE_FIREBASE_ENABLED: "true",
  VITE_FIREBASE_API_KEY: "AIzaSyDemoKey1234567890",
  VITE_FIREBASE_AUTH_DOMAIN: "docforge-demo.firebaseapp.com",
  VITE_FIREBASE_PROJECT_ID: "docforge-demo",
  VITE_FIREBASE_STORAGE_BUCKET: "docforge-demo.firebasestorage.app",
  VITE_FIREBASE_MESSAGING_SENDER_ID: "123456789012",
  VITE_FIREBASE_APP_ID: "1:123456789012:web:abc123def456",
  VITE_FIREBASE_MEASUREMENT_ID: "G-TEST123456",
  VITE_FIREBASE_ANALYTICS_ENABLED: "true",
  VITE_FIREBASE_PERFORMANCE_ENABLED: "true",
};

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

function fakeTelemetryModule() {
  return {
    activateFirebaseTelemetry: vi.fn(async () => {}),
    deactivateFirebaseTelemetry: vi.fn(),
    trackFirebaseEvent: vi.fn(),
    startFirebaseTrace: vi.fn(() => vi.fn()),
  };
}

afterEach(() => {
  resetTelemetryForTests();
});

describe("telemetry config gating", () => {
  it("requires enabled Firebase config plus a telemetry service", () => {
    expect(hasTelemetryServices(readFirebaseRuntimeConfig(VALID_ENV))).toBe(
      true
    );
    expect(hasTelemetryServices(readFirebaseRuntimeConfig({}))).toBe(false);
    expect(
      hasTelemetryServices(
        readFirebaseRuntimeConfig({
          ...VALID_ENV,
          VITE_FIREBASE_ANALYTICS_ENABLED: "false",
          VITE_FIREBASE_PERFORMANCE_ENABLED: "false",
        })
      )
    ).toBe(false);
    // Performance alone is enough; analytics requires measurement id.
    expect(
      hasTelemetryServices(
        readFirebaseRuntimeConfig({
          ...VALID_ENV,
          VITE_FIREBASE_MEASUREMENT_ID: "",
          VITE_FIREBASE_PERFORMANCE_ENABLED: "true",
        })
      )
    ).toBe(true);
    expect(
      hasTelemetryServices(
        readFirebaseRuntimeConfig({
          ...VALID_ENV,
          VITE_FIREBASE_MEASUREMENT_ID: "",
          VITE_FIREBASE_ANALYTICS_ENABLED: "true",
          VITE_FIREBASE_PERFORMANCE_ENABLED: "false",
        })
      )
    ).toBe(false);
  });

  it("is offered only in production builds (never dev/test by default)", () => {
    const config = readFirebaseRuntimeConfig(VALID_ENV);
    expect(isTelemetryOfferAvailable({ config, isProduction: false })).toBe(
      false
    );
    expect(isTelemetryOfferAvailable({ config, isProduction: true })).toBe(
      true
    );
    // import.meta.env.PROD is false under Vitest.
    expect(isTelemetryOfferAvailable({ config })).toBe(false);
  });

  it("stores consent defaulting to null and rejects unknown values", () => {
    const storage = memoryStorage();
    expect(getStoredTelemetryConsent({ storage })).toBeNull();
    setStoredTelemetryConsent("granted", { storage });
    expect(getStoredTelemetryConsent({ storage })).toBe("granted");
    setStoredTelemetryConsent("denied", { storage });
    expect(getStoredTelemetryConsent({ storage })).toBe("denied");
    storage.setItem("docforge:telemetry-consent", "maybe");
    expect(getStoredTelemetryConsent({ storage })).toBeNull();
    // Broken storage must not throw.
    expect(
      getStoredTelemetryConsent({
        storage: {
          getItem: () => {
            throw new Error("blocked");
          },
          setItem: () => {
            throw new Error("blocked");
          },
          removeItem: () => {},
        },
      })
    ).toBeNull();
  });
});

describe("telemetry activation and forwarding", () => {
  const config = readFirebaseRuntimeConfig(VALID_ENV);

  it("does not load the module without consent, in non-prod, or when disabled", async () => {
    const loader = vi.fn(async () => fakeTelemetryModule());
    const storage = memoryStorage();

    expect(
      await activateTelemetry({
        config,
        isProduction: true,
        storage,
        loadModule: loader,
      })
    ).toBe(false);
    expect(loader).not.toHaveBeenCalled();

    setStoredTelemetryConsent("granted", { storage });
    expect(
      await activateTelemetry({
        config,
        isProduction: false,
        storage,
        loadModule: loader,
      })
    ).toBe(false);
    expect(loader).not.toHaveBeenCalled();

    expect(
      await activateTelemetry({
        config: readFirebaseRuntimeConfig({}),
        isProduction: true,
        storage,
        loadModule: loader,
      })
    ).toBe(false);
    expect(loader).not.toHaveBeenCalled();
  });

  it("activates after consent in production and forwards events/traces", async () => {
    const storage = memoryStorage();
    setStoredTelemetryConsent("granted", { storage });
    const module = fakeTelemetryModule();
    const loader = vi.fn(async () => module);

    expect(
      await activateTelemetry({
        config,
        isProduction: true,
        storage,
        loadModule: loader,
      })
    ).toBe(true);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(module.activateFirebaseTelemetry).toHaveBeenCalledWith(config);

    trackTelemetryEvent("docx_export_completed");
    expect(module.trackFirebaseEvent).toHaveBeenCalledWith(
      "docx_export_completed",
      {}
    );
    const stop = startTelemetryTrace("docx_export");
    expect(module.startFirebaseTrace).toHaveBeenCalledWith("docx_export");
    stop();

    deactivateTelemetry();
    expect(module.deactivateFirebaseTelemetry).toHaveBeenCalledTimes(1);

    resetTelemetryForTests();
    trackTelemetryEvent("ignored");
    expect(module.trackFirebaseEvent).toHaveBeenCalledTimes(1);
    expect(startTelemetryTrace("ignored")()).toBeUndefined();
  });

  it("returns false without throwing when the dynamic import fails", async () => {
    const storage = memoryStorage();
    setStoredTelemetryConsent("granted", { storage });
    expect(
      await activateTelemetry({
        config,
        isProduction: true,
        storage,
        loadModule: async () => {
          throw new Error("offline");
        },
      })
    ).toBe(false);
  });
});

describe("telemetry name sanitizers", () => {
  it("accepts safe GA4/performance names and rejects PII-looking/unsafe names", () => {
    expect(sanitizeTelemetryEventName("docx_export_completed")).toBe(
      "docx_export_completed"
    );
    expect(sanitizeTelemetryEventName("bad name")).toBeNull();
    expect(sanitizeTelemetryEventName("email@example.com")).toBeNull();
    expect(sanitizeTelemetryEventName("")).toBeNull();
    expect(sanitizeTelemetryEventName("a".repeat(50))).toHaveLength(40);
    expect(sanitizeTelemetryTraceName("docx_export")).toBe("docx_export");
    expect(sanitizeTelemetryTraceName("has-dash")).toBeNull();
  });
});

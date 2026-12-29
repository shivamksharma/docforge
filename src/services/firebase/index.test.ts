import { afterEach, describe, expect, it } from "vitest";
import {
  isFirebaseRuntimeEnabled,
  readFirebaseRuntimeConfig,
  type FirebaseEnv,
} from "@/config/firebase";
import {
  getFirebaseStatus,
  initializeFirebaseIfEnabled,
  resetFirebaseForTests,
} from "./index";

const VALID_ENV: FirebaseEnv = {
  VITE_FIREBASE_ENABLED: "true",
  VITE_FIREBASE_API_KEY: "AIzaSyDemoKey1234567890",
  VITE_FIREBASE_AUTH_DOMAIN: "docforge-demo.firebaseapp.com",
  VITE_FIREBASE_PROJECT_ID: "docforge-demo",
  VITE_FIREBASE_STORAGE_BUCKET: "docforge-demo.firebasestorage.app",
  VITE_FIREBASE_MESSAGING_SENDER_ID: "123456789012",
  VITE_FIREBASE_APP_ID: "1:123456789012:web:abc123def456",
  VITE_FIREBASE_MEASUREMENT_ID: "G-TEST123456",
};

afterEach(() => {
  resetFirebaseForTests();
});

describe("firebase config validation", () => {
  it("is disabled by default when env is empty", () => {
    const config = readFirebaseRuntimeConfig({});
    expect(config.enabled).toBe(false);
    expect(config.webConfig).toBeNull();
    expect(config.missingKeys).toEqual(
      expect.arrayContaining([
        "apiKey",
        "authDomain",
        "projectId",
        "storageBucket",
        "messagingSenderId",
        "appId",
      ])
    );
    expect(isFirebaseRuntimeEnabled(config)).toBe(false);
    const status = getFirebaseStatus(config);
    expect(status.reason).toBe("disabled");
    expect(status.active).toBe(false);
    expect(status.selectedServices).toEqual([]);
  });

  it("reports missing keys when enabled without full config", () => {
    const config = readFirebaseRuntimeConfig({
      VITE_FIREBASE_ENABLED: "true",
      VITE_FIREBASE_API_KEY: "AIzaSyDemoKey1234567890",
    });
    expect(config.enabled).toBe(true);
    expect(config.webConfig).toBeNull();
    expect(config.missingKeys).toContain("projectId");
    const status = getFirebaseStatus(config);
    expect(status.reason).toBe("missing_config");
    expect(status.active).toBe(false);
  });

  it("rejects malformed config values instead of initializing", () => {
    const config = readFirebaseRuntimeConfig({
      ...VALID_ENV,
      VITE_FIREBASE_PROJECT_ID: "Not A Project!",
      VITE_FIREBASE_APP_ID: "bad-app-id",
      VITE_FIREBASE_MEASUREMENT_ID: "not-a-measurement-id",
    });
    expect(config.webConfig).toBeNull();
    expect(config.invalidKeys).toEqual(
      expect.arrayContaining(["projectId", "appId", "measurementId"])
    );
    expect(isFirebaseRuntimeEnabled(config)).toBe(false);
    const status = getFirebaseStatus(config);
    expect(status.reason).toBe("invalid_config");
    expect(status.active).toBe(false);
  });

  it("accepts a complete config but stays inactive without selected runtime services", () => {
    const config = readFirebaseRuntimeConfig(VALID_ENV);
    expect(config.webConfig).not.toBeNull();
    expect(config.missingKeys).toEqual([]);
    expect(config.invalidKeys).toEqual([]);
    expect(isFirebaseRuntimeEnabled(config)).toBe(true);
    const status = getFirebaseStatus(config);
    expect(status.active).toBe(false);
    expect(status.reason).toBe("no_runtime_services_selected");
  });

  it("selects only explicitly enabled services and warns for analytics without measurement id", () => {
    const config = readFirebaseRuntimeConfig({
      ...VALID_ENV,
      VITE_FIREBASE_ANALYTICS_ENABLED: "true",
      VITE_FIREBASE_PERFORMANCE_ENABLED: "true",
      VITE_FIREBASE_TEMPLATES_ENABLED: "true",
      VITE_FIREBASE_APPCHECK_SITE_KEY: "recaptcha-site-key",
    });
    const status = getFirebaseStatus(config);
    expect(status.reason).toBe("ready");
    expect(status.active).toBe(true);
    expect(status.selectedServices).toEqual([
      "analytics",
      "performance",
      "appCheck",
      "firestore",
    ]);

    const noMeasurement = readFirebaseRuntimeConfig({
      ...VALID_ENV,
      VITE_FIREBASE_MEASUREMENT_ID: "",
      VITE_FIREBASE_ANALYTICS_ENABLED: "true",
    });
    expect(noMeasurement.warnings.join(" ")).toContain("MEASUREMENT_ID");
    expect(getFirebaseStatus(noMeasurement).selectedServices).toEqual([]);
    expect(getFirebaseStatus(noMeasurement).reason).toBe(
      "no_runtime_services_selected"
    );
  });

  it("treats hosting as deploy-time only (never a runtime service)", () => {
    const config = readFirebaseRuntimeConfig({
      ...VALID_ENV,
      VITE_FIREBASE_HOSTING_ENABLED: "true",
    });
    expect(config.hostingEnabled).toBe(true);
    const status = getFirebaseStatus(config);
    expect(status.active).toBe(false);
    expect(status.selectedServices).toEqual([]);
    expect(status.reason).toBe("no_runtime_services_selected");
  });

  it("parses emulator flag and warns that App Check is skipped on emulators", () => {
    const config = readFirebaseRuntimeConfig({
      ...VALID_ENV,
      VITE_FIREBASE_USE_EMULATORS: "true",
      VITE_FIREBASE_APPCHECK_SITE_KEY: "recaptcha-site-key",
      VITE_FIREBASE_TEMPLATES_ENABLED: "true",
    });
    expect(config.useEmulators).toBe(true);
    expect(config.warnings.join(" ")).toContain("App Check is skipped");
  });
});

describe("firebase bootstrap", () => {
  it("never imports the SDK for disabled or unselected configs", async () => {
    const disabled = await initializeFirebaseIfEnabled(
      readFirebaseRuntimeConfig({})
    );
    expect(disabled.reason).toBe("disabled");
    expect(disabled.active).toBe(false);

    const noServices = await initializeFirebaseIfEnabled(
      readFirebaseRuntimeConfig(VALID_ENV)
    );
    expect(noServices.reason).toBe("no_runtime_services_selected");
    expect(noServices.active).toBe(false);
  });

  it("initializes the app when enabled with a selected service", async () => {
    const config = readFirebaseRuntimeConfig({
      ...VALID_ENV,
      VITE_FIREBASE_TEMPLATES_ENABLED: "true",
    });
    const status = await initializeFirebaseIfEnabled(config);
    expect(status.reason).toBe("ready");
    expect(status.active).toBe(true);
    expect(status.selectedServices).toEqual(["firestore"]);
  });
});

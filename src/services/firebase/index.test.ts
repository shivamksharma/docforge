import { describe, expect, it } from "vitest";
import { readFirebaseRuntimeConfig, isFirebaseRuntimeEnabled } from "@/config/firebase";
import { getFirebaseStatus } from "./index";

describe("firebase config", () => {
  it("is disabled by default when env is empty", () => {
    const config = readFirebaseRuntimeConfig({});
    expect(config.enabled).toBe(false);
    expect(config.webConfig).toBeNull();
    expect(isFirebaseRuntimeEnabled(config)).toBe(false);
  });

  it("reports missing keys when enabled without full config", () => {
    const config = readFirebaseRuntimeConfig({
      VITE_FIREBASE_ENABLED: "true",
      VITE_FIREBASE_API_KEY: "abc",
    });
    expect(config.enabled).toBe(true);
    expect(config.webConfig).toBeNull();
    expect(config.missingKeys).toContain("projectId");
    expect(getFirebaseStatus(config).reason).toBe("missing_config");
  });

  it("accepts a complete config but remains no-op without selected runtime services", () => {
    const config = readFirebaseRuntimeConfig({
      VITE_FIREBASE_ENABLED: "true",
      VITE_FIREBASE_API_KEY: "a",
      VITE_FIREBASE_AUTH_DOMAIN: "b.firebaseapp.com",
      VITE_FIREBASE_PROJECT_ID: "proj",
      VITE_FIREBASE_STORAGE_BUCKET: "proj.appspot.com",
      VITE_FIREBASE_MESSAGING_SENDER_ID: "123",
      VITE_FIREBASE_APP_ID: "1:123:web:abc",
    });
    expect(isFirebaseRuntimeEnabled(config)).toBe(true);
    const status = getFirebaseStatus(config);
    expect(status.active).toBe(false);
    expect(status.reason).toBe("no_runtime_services_selected");
  });
});

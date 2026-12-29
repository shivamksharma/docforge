// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  TelemetryConsentBanner,
  TelemetryConsentButton,
} from "@/components/TelemetryConsent";
import { TELEMETRY_CONSENT_KEY_SUFFIX } from "@/config/constants";
import { appConfig } from "@/config/env";
import { TelemetryConsentProvider } from "@/state/TelemetryConsentContext";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const CONSENT_KEY = `${appConfig.storagePrefix}${TELEMETRY_CONSENT_KEY_SUFFIX}`;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  window.localStorage.clear();
});

function buttonByText(label: string): HTMLButtonElement | null {
  return (
    Array.from(container.querySelectorAll("button")).find(candidate =>
      candidate.textContent?.includes(label)
    ) ?? null
  );
}

describe("TelemetryConsent UI", () => {
  it("renders nothing when telemetry is not configured/offered", async () => {
    await act(async () => {
      root.render(
        <TelemetryConsentProvider offerAvailableOverride={false}>
          <TelemetryConsentBanner />
          <TelemetryConsentButton />
        </TelemetryConsentProvider>
      );
    });
    expect(
      container.querySelector('[aria-label="Analytics preferences"]')
    ).toBeNull();
    expect(container.querySelector("button")).toBeNull();
  });

  it("defaults to denied/undecided, persists decline, and allows opting in later", async () => {
    await act(async () => {
      root.render(
        <TelemetryConsentProvider offerAvailableOverride={true}>
          <TelemetryConsentBanner />
          <TelemetryConsentButton />
        </TelemetryConsentProvider>
      );
    });
    const banner = container.querySelector(
      '[aria-label="Analytics preferences"]'
    );
    expect(banner).not.toBeNull();
    expect(banner?.getAttribute("role")).toBe("region");
    expect(buttonByText("Analytics: off")).toBeTruthy();

    await act(async () => {
      buttonByText("Decline")?.click();
    });
    expect(window.localStorage.getItem(CONSENT_KEY)).toBe("denied");
    expect(
      container.querySelector('[aria-label="Analytics preferences"]')
    ).toBeNull();
    expect(buttonByText("Analytics: off")).toBeTruthy();

    await act(async () => {
      buttonByText("Allow analytics")?.click();
    });
    // Banner is gone after the initial decline, so use the footer toggle to opt in.
    expect(window.localStorage.getItem(CONSENT_KEY)).toBe("denied");
    await act(async () => {
      buttonByText("Analytics: off")?.click();
    });
    expect(window.localStorage.getItem(CONSENT_KEY)).toBe("granted");
    expect(buttonByText("Analytics: on")).toBeTruthy();
    expect(
      container.querySelector('[aria-label="Analytics preferences"]')
    ).toBeNull();

    await act(async () => {
      buttonByText("Analytics: on")?.click();
    });
    expect(window.localStorage.getItem(CONSENT_KEY)).toBe("denied");
  });

  it("accepts consent from the banner and hides it immediately", async () => {
    await act(async () => {
      root.render(
        <TelemetryConsentProvider offerAvailableOverride={true}>
          <TelemetryConsentBanner />
        </TelemetryConsentProvider>
      );
    });
    await act(async () => {
      buttonByText("Allow analytics")?.click();
    });
    expect(window.localStorage.getItem(CONSENT_KEY)).toBe("granted");
    expect(
      container.querySelector('[aria-label="Analytics preferences"]')
    ).toBeNull();
  });

  it("respects a previously stored decision on mount", async () => {
    window.localStorage.setItem(CONSENT_KEY, "denied");
    await act(async () => {
      root.render(
        <TelemetryConsentProvider offerAvailableOverride={true}>
          <TelemetryConsentBanner />
          <TelemetryConsentButton />
        </TelemetryConsentProvider>
      );
    });
    expect(
      container.querySelector('[aria-label="Analytics preferences"]')
    ).toBeNull();
    expect(buttonByText("Analytics: off")).toBeTruthy();
  });
});

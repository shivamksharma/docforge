import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  deactivateTelemetry,
  getStoredTelemetryConsent,
  isTelemetryOfferAvailable,
  scheduleTelemetryActivation,
  setStoredTelemetryConsent,
  type TelemetryConsent,
} from "@/services/telemetry";

interface TelemetryConsentContextValue {
  offerAvailable: boolean;
  consent: TelemetryConsent | null;
  grant: () => void;
  deny: () => void;
  toggle: () => void;
}

const FALLBACK_VALUE: TelemetryConsentContextValue = {
  offerAvailable: false,
  consent: null,
  grant: () => {},
  deny: () => {},
  toggle: () => {},
};

const TelemetryConsentContext =
  createContext<TelemetryConsentContextValue | null>(null);

interface TelemetryConsentProviderProps {
  children: ReactNode;
  /** Test seam: force the offer on in a non-production test environment. */
  offerAvailableOverride?: boolean;
}

export function TelemetryConsentProvider({
  children,
  offerAvailableOverride,
}: TelemetryConsentProviderProps) {
  const offerAvailable = useMemo(
    () => offerAvailableOverride ?? isTelemetryOfferAvailable(),
    [offerAvailableOverride]
  );
  const [consent, setConsent] = useState<TelemetryConsent | null>(() =>
    offerAvailable ? getStoredTelemetryConsent() : null
  );

  useEffect(() => {
    if (!offerAvailable) return;
    // Only auto-activate a previously stored opt-in, deferred after first paint.
    if (getStoredTelemetryConsent() === "granted") {
      scheduleTelemetryActivation();
    }
  }, [offerAvailable]);

  const grant = useCallback(() => {
    setStoredTelemetryConsent("granted");
    setConsent("granted");
    scheduleTelemetryActivation();
  }, []);

  const deny = useCallback(() => {
    setStoredTelemetryConsent("denied");
    setConsent("denied");
    deactivateTelemetry();
  }, []);

  const toggle = useCallback(() => {
    if (consent === "granted") deny();
    else grant();
  }, [consent, deny, grant]);

  const value = useMemo<TelemetryConsentContextValue>(
    () => ({ offerAvailable, consent, grant, deny, toggle }),
    [offerAvailable, consent, grant, deny, toggle]
  );

  return (
    <TelemetryConsentContext.Provider value={value}>
      {children}
    </TelemetryConsentContext.Provider>
  );
}

/** Safe outside the provider (returns a disabled fallback). */
export function useTelemetryConsent(): TelemetryConsentContextValue {
  return useContext(TelemetryConsentContext) ?? FALLBACK_VALUE;
}

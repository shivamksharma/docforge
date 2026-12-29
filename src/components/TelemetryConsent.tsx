import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTelemetryConsent } from "@/state/TelemetryConsentContext";

/**
 * Non-blocking, production-only opt-in banner for anonymous analytics and
 * performance measurements. Never shown in dev/test or when Firebase telemetry
 * is not configured. No PII or document content is collected.
 */
export function TelemetryConsentBanner() {
  const { offerAvailable, consent, grant, deny } = useTelemetryConsent();
  if (!offerAvailable || consent !== null) return null;

  return (
    <aside
      className="telemetry-consent"
      role="region"
      aria-label="Analytics preferences"
    >
      <ShieldCheck size={16} aria-hidden="true" />
      <p>
        Help improve DocForge with anonymous usage and performance data. Your
        documents and personal information are never collected.
      </p>
      <div className="telemetry-consent-actions">
        <Button type="button" size="sm" onClick={grant}>
          Allow analytics
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={deny}>
          Decline
        </Button>
      </div>
    </aside>
  );
}

/**
 * Compact opt-in/withdraw control for the workspace footer. Rendered only when
 * telemetry is actually configured for this production deployment.
 */
export function TelemetryConsentButton() {
  const { offerAvailable, consent, toggle } = useTelemetryConsent();
  if (!offerAvailable) return null;
  return (
    <button
      type="button"
      className="telemetry-consent-toggle"
      aria-pressed={consent === "granted"}
      onClick={toggle}
    >
      Analytics: {consent === "granted" ? "on" : "off"}
    </button>
  );
}

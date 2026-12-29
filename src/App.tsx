import { useEffect, useState } from "react";
import ErrorBoundary from "@/components/ErrorBoundary";
import {
  TelemetryConsentBanner,
} from "@/components/TelemetryConsent";
import { Toaster } from "@/components/ui/sonner";
import DocForgePage from "@/features/docforge/DocForgePage";
import type { Repositories } from "@/services/repositories/types";
import { RepositoriesProvider } from "@/state/RepositoriesContext";
import { TelemetryConsentProvider } from "@/state/TelemetryConsentContext";
import { ThemeProvider } from "@/state/ThemeContext";
import { getSeoRoute, normalizePathname } from "@/config/seoRoutes";
import { applySeo } from "@/seo/useSeo";
import { MarketingPage } from "@/features/marketing/MarketingPage";
import { HomeSeoSection } from "@/features/marketing/HomeSeoSection";
import "@/features/marketing/marketing.css";

interface AppProps {
  /** Test seam: inject repositories instead of opening IndexedDB. */
  initialRepositories?: Repositories;
  /** Test seam: initial pathname. */
  initialPathname?: string;
}

function usePathname(initialPathname?: string) {
  const [pathname, setPathname] = useState(() =>
    normalizePathname(
      initialPathname ?? (typeof window !== "undefined" ? window.location.pathname : "/")
    )
  );

  useEffect(() => {
    if (initialPathname) return;
    const onPopState = () => setPathname(normalizePathname(window.location.pathname));
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.origin);
      if (url.origin !== window.location.origin) return;
      if (url.pathname.startsWith("/assets/")) return;
      // Let hash-only changes on same page behave normally.
      if (url.pathname === window.location.pathname && url.hash) return;
      event.preventDefault();
      if (url.pathname !== window.location.pathname || url.search !== window.location.search) {
        window.history.pushState({}, "", `${url.pathname}${url.search}${url.hash}`);
        setPathname(normalizePathname(url.pathname));
        window.scrollTo({ top: 0, left: 0, behavior: "auto" });
      }
    };
    window.addEventListener("popstate", onPopState);
    document.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("popstate", onPopState);
      document.removeEventListener("click", onClick);
    };
  }, [initialPathname]);

  return pathname;
}

export default function App({ initialRepositories, initialPathname }: AppProps = {}) {
  const pathname = usePathname(initialPathname);

  useEffect(() => {
    const route = getSeoRoute(pathname);
    if (route) applySeo(route);
  }, [pathname]);

  return (
    <ErrorBoundary variant="page" area="DocForge">
      <RepositoriesProvider initialRepositories={initialRepositories}>
        <ThemeProvider defaultTheme="light" switchable>
          <TelemetryConsentProvider>
            <Toaster />
            <TelemetryConsentBanner />
            {pathname === "/" ? (
              <>
                <DocForgePage />
                <HomeSeoSection />
              </>
            ) : (
              <MarketingPage pathname={pathname} />
            )}
          </TelemetryConsentProvider>
        </ThemeProvider>
      </RepositoriesProvider>
    </ErrorBoundary>
  );
}

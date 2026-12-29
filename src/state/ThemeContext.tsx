import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { DEFAULT_THEME, THEME_MIRROR_KEY } from "@/config/constants";
import { useDatabaseStatus } from "@/state/RepositoriesContext";
import type { Theme } from "@/types/docforge";
import { getUserErrorMessage } from "@/utils/errors";
import { logger } from "@/utils/logger";

export type { Theme };

interface ThemeContextValue {
  theme: Theme;
  toggleTheme?: () => void;
  switchable: boolean;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

interface ThemeProviderProps {
  children: ReactNode;
  defaultTheme?: Theme;
  switchable?: boolean;
}

function readThemeMirror(): Theme | null {
  try {
    const stored = window.localStorage.getItem(THEME_MIRROR_KEY);
    return stored === "light" || stored === "dark" ? stored : null;
  } catch {
    return null;
  }
}

function writeThemeMirror(theme: Theme): void {
  try {
    window.localStorage.setItem(THEME_MIRROR_KEY, theme);
  } catch {
    // Mirror is a best-effort pre-paint optimization; IndexedDB is the source of truth.
  }
}

function applyThemeToDocument(theme: Theme): void {
  document.documentElement.classList.toggle("dark", theme === "dark");
  document.documentElement.style.colorScheme = theme;
}

export function ThemeProvider({
  children,
  defaultTheme = DEFAULT_THEME,
  switchable = false,
}: ThemeProviderProps) {
  const { repositories, status } = useDatabaseStatus();
  const [theme, setTheme] = useState<Theme>(() => {
    if (!switchable) return defaultTheme;
    return readThemeMirror() ?? defaultTheme;
  });
  const themeRef = useRef(theme);
  themeRef.current = theme;

  // Apply the visual theme synchronously with state changes.
  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  // IndexedDB preference is the source of truth; observe it live
  // (Dexie liveQuery + BroadcastChannel/storage realtime bus).
  useEffect(() => {
    if (!switchable || !repositories || status !== "ready") return;
    let active = true;
    const unsubscribe = repositories.preferences.observePreference("theme", {
      onValue: value => {
        if (!active) return;
        if (value === "light" || value === "dark") {
          writeThemeMirror(value);
          if (themeRef.current !== value) {
            themeRef.current = value;
            setTheme(value);
          }
        } else if (value === null) {
          // First run (or DB reset): persist the current/mirror theme once.
          const initial = themeRef.current;
          writeThemeMirror(initial);
          void repositories.preferences
            .setPreference("theme", initial)
            .catch(error => logger.warn("Could not persist initial theme", error));
        }
      },
      onError: error => logger.warn("Theme preference observation failed", error),
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [repositories, status, switchable]);

  // storage-event fallback: keeps the mirror listener for cross-tab sync even
  // if BroadcastChannel/liveQuery cross-tab delivery is unavailable.
  useEffect(() => {
    if (!switchable) return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== THEME_MIRROR_KEY) return;
      if (event.newValue !== "light" && event.newValue !== "dark") return;
      const next = event.newValue;
      if (themeRef.current !== next) {
        themeRef.current = next;
        setTheme(next);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [switchable]);

  const toggleTheme = useCallback(() => {
    if (!switchable) return;
    const previous = themeRef.current;
    const next: Theme = previous === "light" ? "dark" : "light";
    themeRef.current = next;
    setTheme(next);
    writeThemeMirror(next);

    if (!repositories || status !== "ready") return;
    repositories.preferences.setPreference("theme", next).catch(error => {
      // Optimistic rollback only if the user has not toggled again since.
      if (themeRef.current === next) {
        themeRef.current = previous;
        setTheme(previous);
        writeThemeMirror(previous);
      }
      logger.error("Failed to persist theme preference", error);
      toast.error(getUserErrorMessage(error, "Could not save theme preference."));
    });
  }, [repositories, status, switchable]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      toggleTheme: switchable ? toggleTheme : undefined,
      switchable,
    }),
    [theme, switchable, toggleTheme]
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within ThemeProvider");
  }
  return context;
}

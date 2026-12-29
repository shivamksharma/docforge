import type { CodeTheme } from "@/types/docforge";

/** UI labels and CSS classes for the code-block color themes. */
export const CODE_THEMES: Record<
  CodeTheme,
  { label: string; className: string }
> = {
  paper: { label: "Paper", className: "code-theme-paper" },
  dusk: { label: "Dusk", className: "code-theme-dusk" },
  ink: { label: "Ink", className: "code-theme-ink" },
};

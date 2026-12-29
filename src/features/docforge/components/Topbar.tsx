import { useRef, type RefObject } from "react";
import { setPendingOverlayOpener } from "@/components/ui/dialog";
import {
  ArrowDownToLine,
  BookOpen,
  ChevronDown,
  FileText,
  History,
  LayoutTemplate,
  Moon,
  MoreHorizontal,
  Sun,
  WandSparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MEDIA_QUERIES } from "@/config/breakpoints";
import { appConfig } from "@/config/env";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useTheme } from "@/state/ThemeContext";
import { shortcutLabel } from "../utils/platform";

export interface SaveIndicator {
  label: string;
  tone: "idle" | "pending" | "saved" | "error";
  detail?: string;
}

interface TopbarProps {
  saveIndicator: SaveIndicator;
  onRetrySave: () => void;
  historyOpen: boolean;
  onToggleHistory: () => void;
  canUseDocument: boolean;
  canOpenTemplates: boolean;
  onOpenTemplates: () => void;
  onExportDocx: () => void;
  onExportPdf: () => void;
}

/**
 * Application shell header. It renders immediately on first paint; actions
 * that depend on an open document are disabled only until that document is
 * ready. Below 768px secondary actions collapse into an overflow menu so the
 * header stays a single touch-friendly row.
 */
export function Topbar({
  saveIndicator,
  onRetrySave,
  historyOpen,
  onToggleHistory,
  canUseDocument,
  canOpenTemplates,
  onOpenTemplates,
  onExportDocx,
  onExportPdf,
}: TopbarProps) {
  const { theme, toggleTheme } = useTheme();
  const compactHeader = useMediaQuery(MEDIA_QUERIES.mobileTopbar);
  const nextThemeLabel =
    theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
  const moreActionsRef = useRef<HTMLButtonElement | null>(null);
  const exportTriggerRef = useRef<HTMLButtonElement | null>(null);

  // Menu items unmount when their menu closes. Move focus back to the menu's
  // trigger *before* opening the sheet/dialog so the overlay captures a
  // connected opener and can restore focus there when it closes.
  const runMenuAction =
    (triggerRef: RefObject<HTMLButtonElement | null>, action: () => void) =>
    () => {
      // Menu items unmount when the menu closes; capture the trigger as the
      // overlay opener so focus can be restored after the dialog/sheet closes.
      setPendingOverlayOpener(triggerRef.current);
      triggerRef.current?.focus();
      action();
    };
  const runCompactAction = (action: () => void) =>
    runMenuAction(moreActionsRef, action);
  const runExportAction = (action: () => void) =>
    runMenuAction(exportTriggerRef, action);

  const saveStatus =
    saveIndicator.tone === "error" ? (
      <span
        className="saved saved--error"
        role="status"
        title={saveIndicator.detail}
      >
        <span className="saved-dot" />
        {saveIndicator.label}
        <button type="button" className="saved-retry" onClick={onRetrySave}>
          Retry
        </button>
      </span>
    ) : (
      <span
        className={`saved saved--${saveIndicator.tone}`}
        role="status"
        aria-live="polite"
        title={saveIndicator.detail}
      >
        <span className="saved-dot" />
        {saveIndicator.label}
      </span>
    );

  const themeButton = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={() => toggleTheme?.()}
      aria-label={nextThemeLabel}
      title={nextThemeLabel}
    >
      {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
    </Button>
  );

  return (
    <header
      className="topbar"
      data-header-mode={compactHeader ? "compact" : "full"}
    >
      <div className="brand">
        <div className="brand-mark" aria-hidden="true">
          <WandSparkles size={15} />
        </div>
        <span className="brand-name">{appConfig.name}</span>
        <Badge variant="secondary" className="version">
          BETA
        </Badge>
      </div>
      {compactHeader ? (
        <div className="top-actions top-actions--compact">
          {saveStatus}
          {themeButton}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                ref={moreActionsRef}
                type="button"
                variant="ghost"
                size="icon"
                aria-label="More actions"
                title="More actions"
              >
                <MoreHorizontal size={20} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              collisionPadding={8}
              className="topbar-menu"
            >
              <DropdownMenuItem
                disabled={!canUseDocument}
                onClick={runCompactAction(onToggleHistory)}
              >
                <History size={16} />
                History
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!canOpenTemplates}
                onClick={runCompactAction(onOpenTemplates)}
              >
                <LayoutTemplate size={16} />
                Templates
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={!canUseDocument}
                onClick={runCompactAction(onExportDocx)}
              >
                <FileText size={16} />
                Export DOCX
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!canUseDocument}
                onClick={runCompactAction(onExportPdf)}
              >
                <BookOpen size={16} />
                Export PDF
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ) : (
        <div className="top-actions">
          {saveStatus}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onToggleHistory}
            aria-expanded={historyOpen}
            disabled={!canUseDocument}
          >
            <History size={15} />
            History
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onOpenTemplates}
            disabled={!canOpenTemplates}
          >
            <LayoutTemplate size={15} />
            Templates
          </Button>
          {themeButton}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                ref={exportTriggerRef}
                type="button"
                size="sm"
                disabled={!canUseDocument}
                title={
                  canUseDocument
                    ? "Export the open document"
                    : "Open a document to export"
                }
              >
                <ArrowDownToLine size={15} />
                Export
                <ChevronDown size={14} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" collisionPadding={8}>
              <DropdownMenuItem onClick={runExportAction(onExportDocx)}>
                <FileText size={15} />
                Export DOCX{" "}
                <span className="shortcut">{shortcutLabel("D")}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={runExportAction(onExportPdf)}>
                <BookOpen size={15} />
                Export PDF{" "}
                <span className="shortcut">{shortcutLabel("P")}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </header>
  );
}

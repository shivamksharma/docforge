import { useCallback, useEffect, useRef, useState } from "react";
import {
  LARGE_DOCUMENT_THRESHOLD,
  PREVIEW_DEBOUNCE_MS,
} from "@/config/constants";
import type { CodeTheme } from "@/types/docforge";
import { logger } from "@/utils/logger";
import { renderMarkdownPreview } from "../utils/markdown";

export interface MarkdownPreviewState {
  html: string;
  isRendering: boolean;
  error: string | null;
  retry: () => void;
}

interface PreviewState {
  html: string;
  isRendering: boolean;
  error: string | null;
}

/**
 * Renders the Markdown preview asynchronously (KaTeX is lazy-loaded when math
 * is present). Large documents debounce preview work so typing stays snappy.
 */
export function useMarkdownPreview(
  content: string,
  codeTheme: CodeTheme
): MarkdownPreviewState {
  const [state, setState] = useState<PreviewState>({
    html: "",
    isRendering: false,
    error: null,
  });
  const [attempt, setAttempt] = useState(0);
  const requestIdRef = useRef(0);

  useEffect(() => {
    requestIdRef.current += 1;
    const requestId = requestIdRef.current;
    if (!content) {
      setState({ html: "", isRendering: false, error: null });
      return;
    }

    let cancelled = false;
    setState(previous => ({
      ...previous,
      isRendering: true,
      error: null,
    }));

    const run = () => {
      renderMarkdownPreview(content, codeTheme)
        .then(html => {
          if (cancelled || requestIdRef.current !== requestId) return;
          setState({ html, isRendering: false, error: null });
        })
        .catch((error: unknown) => {
          if (cancelled || requestIdRef.current !== requestId) return;
          logger.error("Preview rendering failed", error);
          setState(previous => ({
            ...previous,
            isRendering: false,
            error:
              "Could not render the preview. Try again, or simplify the document.",
          }));
        });
    };

    if (content.length > LARGE_DOCUMENT_THRESHOLD) {
      const timer = window.setTimeout(run, PREVIEW_DEBOUNCE_MS);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }

    run();
    return () => {
      cancelled = true;
    };
  }, [content, codeTheme, attempt]);

  const retry = useCallback(() => {
    setAttempt(value => value + 1);
  }, []);

  return { ...state, retry };
}

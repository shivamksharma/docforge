import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { XIcon } from "lucide-react";
import { cn } from "@/utils/cn";

let lastFocusedElement: HTMLElement | null = null;
let explicitOpenerElement: HTMLElement | null = null;

/** Set by UI code right before opening an overlay from a transient control (e.g. menu item). */
export function setPendingOverlayOpener(el: HTMLElement | null) {
  explicitOpenerElement = el;
}

function isOverlayElement(el: Element | null): boolean {
  return Boolean(
    el &&
      (el.closest('[role="dialog"]') ||
        el.closest('[data-slot="sheet-content"]') ||
        el.closest('[role="alertdialog"]'))
  );
}

function isTransientMenuElement(el: Element | null): boolean {
  return Boolean(
    el &&
      (el.closest('[role="menu"]') ||
        el.closest('[role="listbox"]') ||
        el.closest('[data-radix-menu-content]') ||
        el.closest('[data-radix-popper-content-wrapper]'))
  );
}

if (typeof document !== "undefined") {
  document.addEventListener("focusin", event => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || target === document.body) return;
    // Ignore focus moving into an overlay or a transient menu. Menu items
    // unmount when the menu closes, so they are never valid restore targets;
    // the menu trigger (which stays mounted) is.
    if (isOverlayElement(target) || isTransientMenuElement(target)) return;
    lastFocusedElement = target;
  });
}

/**
 * Captures the element that was focused before a dialog opened so focus can be
 * returned to it on close. Radix only restores focus automatically when a
 * DialogTrigger is used; DocForge opens several dialogs from external buttons
 * and menus, so the shared content wrapper captures the opener via a ref when
 * the dialog content actually mounts.
 *
 * We also consult a module-level "last focused element" because menu-triggered
 * actions can briefly move focus to <body> while a menu closes, which would
 * otherwise make the mount-time capture lose the real opener.
 */
export function useOpenerFocusRestore() {
  const openerRef = React.useRef<HTMLElement | null>(null);
  const captureRef = React.useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const active = document.activeElement;
    const activeIsOutsideOverlay =
      active instanceof HTMLElement &&
      active !== document.body &&
      !isOverlayElement(active) &&
      !isTransientMenuElement(active);

    // Prefer an explicit opener (set by menu actions), then the current focus
    // if it's already outside overlays, then the last tracked focused element.
    const candidate = explicitOpenerElement ?? (activeIsOutsideOverlay ? active : lastFocusedElement);
    explicitOpenerElement = null;
    openerRef.current =
      candidate instanceof HTMLElement && candidate.isConnected ? candidate : null;
  }, []);
  return { openerRef, captureRef };
}

/** Captures the opener on mount and forwards the node to an optional ref. */
function useDialogContentRef(
  forwardedRef: React.Ref<HTMLDivElement> | undefined,
  captureRef: (node: HTMLElement | null) => void
) {
  return React.useCallback(
    (node: HTMLDivElement | null) => {
      captureRef(node);
      if (typeof forwardedRef === "function") forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    },
    [captureRef, forwardedRef]
  );
}

// Tracks IME composition state across dialog children so pressing Enter to
// confirm a composition does not submit or close the dialog.
const DialogCompositionContext = React.createContext<{
  isComposing: () => boolean;
  setComposing: (composing: boolean) => void;
  justEndedComposing: () => boolean;
  markCompositionEnd: () => void;
}>({
  isComposing: () => false,
  setComposing: () => {},
  justEndedComposing: () => false,
  markCompositionEnd: () => {},
});

export const useDialogComposition = () =>
  React.useContext(DialogCompositionContext);

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  const composingRef = React.useRef(false);
  const justEndedRef = React.useRef(false);
  const endTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const contextValue = React.useMemo(
    () => ({
      isComposing: () => composingRef.current,
      setComposing: (composing: boolean) => {
        composingRef.current = composing;
      },
      justEndedComposing: () => justEndedRef.current,
      markCompositionEnd: () => {
        justEndedRef.current = true;
        if (endTimerRef.current) {
          clearTimeout(endTimerRef.current);
        }
        endTimerRef.current = setTimeout(() => {
          justEndedRef.current = false;
        }, 150);
      },
    }),
    []
  );

  React.useEffect(
    () => () => {
      if (endTimerRef.current) {
        clearTimeout(endTimerRef.current);
      }
    },
    []
  );

  return (
    <DialogCompositionContext.Provider value={contextValue}>
      <DialogPrimitive.Root data-slot="dialog" {...props} />
    </DialogCompositionContext.Provider>
  );
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50",
        className
      )}
      {...props}
    />
  );
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  onEscapeKeyDown,
  onCloseAutoFocus,
  ref,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean;
}) {
  const { isComposing } = useDialogComposition();
  const { openerRef, captureRef } = useOpenerFocusRestore();
  const contentRef = useDialogContentRef(ref, captureRef);

  const handleEscapeKeyDown = React.useCallback(
    (event: KeyboardEvent) => {
      const isCurrentlyComposing = event.isComposing || isComposing();

      if (isCurrentlyComposing) {
        event.preventDefault();
        return;
      }

      onEscapeKeyDown?.(event);
    },
    [isComposing, onEscapeKeyDown]
  );

  const handleCloseAutoFocus = React.useCallback(
    (event: Event) => {
      onCloseAutoFocus?.(event);
      if (event.defaultPrevented) return;
      const opener = openerRef.current;
      if (opener && opener.isConnected) {
        event.preventDefault();
        opener.focus();
      }
    },
    [onCloseAutoFocus, openerRef]
  );

  return (
    <DialogPrimitive.Portal data-slot="dialog-portal">
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={contentRef}
        data-slot="dialog-content"
        aria-modal="true"
        className={cn(
          "app-dialog data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
          className
        )}
        onEscapeKeyDown={handleEscapeKeyDown}
        onCloseAutoFocus={handleCloseAutoFocus}
        {...props}
      >
        <div className="app-dialog-scroll">{children}</div>
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            className="app-dialog-close"
            aria-label="Close"
          >
            <XIcon size={20} aria-hidden="true" />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2 text-left", className)}
      {...props}
    />
  );
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    />
  );
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-lg leading-none font-semibold", className)}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
};

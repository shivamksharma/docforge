import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { getUserErrorMessage } from "@/utils/errors";
import { logger } from "@/utils/logger";

interface PromptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  label: string;
  initialValue: string;
  placeholder?: string;
  confirmLabel: string;
  maxLength?: number;
  emptyMessage?: string;
  onSubmit: (value: string) => Promise<void> | void;
}

/**
 * Single-field dialog that validates non-empty input, shows a pending state,
 * and keeps the dialog open with an inline error when submission fails.
 */
export function PromptDialog({
  open,
  onOpenChange,
  title,
  description,
  label,
  initialValue,
  placeholder,
  confirmLabel,
  maxLength,
  emptyMessage = "Enter a value to continue.",
  onSubmit,
}: PromptDialogProps) {
  const [value, setValue] = useState(initialValue);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setValue(initialValue);
      setError(null);
      setPending(false);
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [open, initialValue]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const trimmed = value.trim();
    if (!trimmed) {
      setError(emptyMessage);
      return;
    }
    setPending(true);
    setError(null);
    try {
      await onSubmit(trimmed);
      onOpenChange(false);
    } catch (caught) {
      logger.error("Dialog submission failed", caught);
      setError(getUserErrorMessage(caught, "That change could not be saved."));
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!pending) onOpenChange(next);
      }}
    >
      <DialogContent className="confirm-dialog">
        <form className="dialog-form" onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description ? (
              <DialogDescription>{description}</DialogDescription>
            ) : (
              <DialogDescription className="sr-only">{label}</DialogDescription>
            )}
          </DialogHeader>
          <div className="form-field">
            <label htmlFor="prompt-dialog-input">{label}</label>
            <Input
              id="prompt-dialog-input"
              ref={inputRef}
              value={value}
              maxLength={maxLength}
              placeholder={placeholder}
              onChange={event => {
                setValue(event.target.value);
                if (error) setError(null);
              }}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "prompt-dialog-error" : undefined}
            />
          </div>
          {error && (
            <p id="prompt-dialog-error" className="form-error" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending} aria-busy={pending || undefined}>
              {pending ? "Saving…" : confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

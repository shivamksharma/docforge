import { useRef } from "react";
import { usePersistFn } from "./usePersistFn";

export interface UseCompositionReturn<
  T extends HTMLInputElement | HTMLTextAreaElement,
> {
  onCompositionStart: React.CompositionEventHandler<T>;
  onCompositionEnd: React.CompositionEventHandler<T>;
  onKeyDown: React.KeyboardEventHandler<T>;
  isComposing: () => boolean;
}

export interface UseCompositionOptions<
  T extends HTMLInputElement | HTMLTextAreaElement,
> {
  onKeyDown?: React.KeyboardEventHandler<T>;
  onCompositionStart?: React.CompositionEventHandler<T>;
  onCompositionEnd?: React.CompositionEventHandler<T>;
}

type TimerResponse = ReturnType<typeof setTimeout>;

export function useComposition<
  T extends HTMLInputElement | HTMLTextAreaElement = HTMLInputElement,
>(options: UseCompositionOptions<T> = {}): UseCompositionReturn<T> {
  const {
    onKeyDown: originalOnKeyDown,
    onCompositionStart: originalOnCompositionStart,
    onCompositionEnd: originalOnCompositionEnd,
  } = options;

  const composingRef = useRef(false);
  const timer = useRef<TimerResponse | null>(null);
  const timer2 = useRef<TimerResponse | null>(null);

  const onCompositionStart = usePersistFn(
    (event: React.CompositionEvent<T>) => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      if (timer2.current) {
        clearTimeout(timer2.current);
        timer2.current = null;
      }
      composingRef.current = true;
      originalOnCompositionStart?.(event);
    }
  );

  const onCompositionEnd = usePersistFn((event: React.CompositionEvent<T>) => {
    // Safari can fire compositionEnd before keydown, so delay resetting the
    // composing flag by two hops to keep IME submissions from leaking through.
    timer.current = setTimeout(() => {
      timer2.current = setTimeout(() => {
        composingRef.current = false;
      });
    });
    originalOnCompositionEnd?.(event);
  });

  const onKeyDown = usePersistFn((event: React.KeyboardEvent<T>) => {
    // While composing, keep Escape and Enter (without Shift) from bubbling.
    if (
      composingRef.current &&
      (event.key === "Escape" || (event.key === "Enter" && !event.shiftKey))
    ) {
      event.stopPropagation();
      return;
    }
    originalOnKeyDown?.(event);
  });

  const isComposing = usePersistFn(() => composingRef.current);

  return {
    onCompositionStart,
    onCompositionEnd,
    onKeyDown,
    isComposing,
  };
}

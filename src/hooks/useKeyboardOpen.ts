import { useEffect, useState } from 'react';

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

function isEditableElement(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA') {
    const textarea = el as HTMLTextAreaElement;
    return !textarea.readOnly && !textarea.disabled;
  }
  if (el.tagName === 'INPUT') {
    const input = el as HTMLInputElement;
    if (input.readOnly || input.disabled) return false;
    return !NON_TEXT_INPUT_TYPES.has((input.type || 'text').toLowerCase());
  }
  return false;
}

/**
 * Detects when a mobile soft keyboard is open and shrinking the viewport.
 * Tracks baseline height per orientation width so both Android `adjustResize`
 * (where window.innerHeight shrinks) and visualViewport resizes are handled.
 */
export function useKeyboardOpen(): boolean {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let baselineWidth = window.innerWidth;
    let baselineHeight = Math.max(
      window.innerHeight,
      window.visualViewport?.height ?? 0
    );
    let isInputFocused = isEditableElement(document.activeElement);
    let blurTimer: number | null = null;
    const settleTimers: number[] = [];

    const clearSettleTimers = () => {
      while (settleTimers.length > 0) {
        const id = settleTimers.pop();
        if (id !== undefined) window.clearTimeout(id);
      }
    };

    const evaluate = () => {
      const currentWidth = window.innerWidth;
      const vvHeight = window.visualViewport?.height ?? window.innerHeight;
      const currentHeight = Math.min(window.innerHeight, vvHeight);

      if (Math.abs(currentWidth - baselineWidth) > 80) {
        baselineWidth = currentWidth;
        baselineHeight = Math.max(window.innerHeight, vvHeight);
      } else {
        const maxObserved = Math.max(window.innerHeight, vvHeight);
        if (!isInputFocused && maxObserved > baselineHeight) {
          baselineHeight = maxObserved;
        }
      }

      const shrunkForKeyboard = baselineHeight - currentHeight > 120;
      setIsOpen(isInputFocused && shrunkForKeyboard);
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
        blurTimer = null;
      }
      if (isEditableElement(e.target as Element | null)) {
        isInputFocused = true;
        evaluate();
        clearSettleTimers();
        settleTimers.push(window.setTimeout(evaluate, 120));
        settleTimers.push(window.setTimeout(evaluate, 320));
      }
    };

    const handleFocusOut = () => {
      clearSettleTimers();
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
      }
      blurTimer = window.setTimeout(() => {
        blurTimer = null;
        isInputFocused = isEditableElement(document.activeElement);
        evaluate();
      }, 100);
    };

    const handleResize = () => {
      evaluate();
    };

    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('focusout', handleFocusOut, true);
    window.addEventListener('resize', handleResize);
    window.visualViewport?.addEventListener('resize', handleResize);

    return () => {
      clearSettleTimers();
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
      }
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', handleFocusOut, true);
      window.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
    };
  }, []);

  return isOpen;
}

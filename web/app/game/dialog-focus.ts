import type { KeyboardEvent } from "react";

/** Scope Tab to the controls of an open player overlay, including readers
 * with a scrollable text area. Re-query after each choice or roster filter. */
export function cycleDialogTab(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) return;
  const controls = event.currentTarget.querySelectorAll<HTMLElement>(
    ":is(button, input, summary, [tabindex='0']):not(:disabled)",
  );
  const first = controls[0], last = controls[controls.length - 1];
  if (!first || !last) return;
  if (event.target === (event.shiftKey ? first : last) ||
      (event.shiftKey && event.target === event.currentTarget)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

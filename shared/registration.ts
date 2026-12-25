/**
 * The supplied Form list contained "Grade 12" twice. The duplicate is removed
 * here so the final option set is unambiguous.
 */
export const FORM_OPTIONS = ["Form 4", "Grade 11", "Grade 12"] as const;
export type FormOption = (typeof FORM_OPTIONS)[number];

export function normalizeForm(value: string): string {
  return value.trim();
}

export function isValidForm(value: string): value is FormOption {
  return (FORM_OPTIONS as readonly string[]).includes(normalizeForm(value));
}
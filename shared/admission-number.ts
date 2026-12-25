/**
 * ManguCodes admission numbers use the form `YY+NNNN`.
 *
 * The two-digit prefix is the final two digits of the student's expected
 * high-school completion year. The four consecutive permitted completion
 * years are derived from the current calendar year: the first permitted year
 * is the next calendar year, and the range spans four years. For example, in
 * 2026 the permitted prefixes are 27, 28, 29 and 30.
 */
export const ADMISSION_NUMBER_PATTERN = /^\d{2}\+\d{4}$/;

export function permittedGraduationYears(now: Date = new Date()): number[] {
  const first = now.getFullYear() + 1;
  return [first, first + 1, first + 2, first + 3];
}

export function normalizeAdmissionNumber(value: string): string {
  return value.trim();
}

export function isValidAdmissionNumber(value: string, now: Date = new Date()): boolean {
  const normalized = normalizeAdmissionNumber(value);
  if (!ADMISSION_NUMBER_PATTERN.test(normalized)) return false;
  const prefix = Number(normalized.slice(0, 2));
  const year = 2000 + prefix;
  return permittedGraduationYears(now).includes(year);
}

export function admissionNumberError(value: string, now: Date = new Date()): string | null {
  const normalized = normalizeAdmissionNumber(value);
  if (!normalized) return "Enter your admission number.";
  if (!ADMISSION_NUMBER_PATTERN.test(normalized)) {
    return "Use the form YY+NNNN, for example 27+1138.";
  }
  const prefix = Number(normalized.slice(0, 2));
  const year = 2000 + prefix;
  const years = permittedGraduationYears(now);
  if (year < years[0]) {
    return `Graduation year ${year} is before the permitted range.`;
  }
  if (year > years[years.length - 1]) {
    return `Graduation year ${year} is after the permitted range.`;
  }
  return null;
}
/**
 * Copy text on web and native. On web the Clipboard API is used; when it is
 * unavailable the call reports false so the caller can show an honest state.
 */

export async function copyText(text: string): Promise<boolean> {
  try {
    const nav = typeof navigator !== "undefined" ? (navigator as Navigator & { clipboard?: { writeText: (t: string) => Promise<void> } }) : null;
    if (nav?.clipboard?.writeText) {
      await nav.clipboard.writeText(text);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

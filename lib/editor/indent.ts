/**
 * Auto-indentation rules for the shared code editor.
 *
 * One place decides the indent size and the block openers for each language,
 * so Tab, Shift+Tab, Enter and a typed closing bracket behave the same in
 * every editor on the site.
 */

const FOUR_SPACES = new Set([
  "python",
  "cpp",
  "c",
  "c++",
  "java",
  "csharp",
  "cs",
  "kotlin",
  "rust",
  "go",
  "swift",
  "php",
]);

/** The indent unit for a language: four spaces for C-family, two for the rest. */
export function indentUnitFor(language?: string): string {
  return FOUR_SPACES.has((language ?? "").toLowerCase()) ? "    " : "  ";
}

const PYTHON_BLOCK =
  /^\s*(?:async\s+)?(?:def|class|if|elif|else|for|while|try|except|finally|with|match|case)\b.*:\s*$/;
const LABEL_BLOCK = /^\s*(?:case\b.*|default)\s*:\s*$/;

/** True when the next line should sit one level deeper than this line. */
export function opensBlock(line: string, language?: string): boolean {
  const trimmed = line.trimEnd();
  if (!trimmed) return false;
  const lang = (language ?? "").toLowerCase();
  if (lang === "markdown" || lang === "text" || lang === "plaintext") return false;
  if (lang === "python") return PYTHON_BLOCK.test(trimmed);
  if (LABEL_BLOCK.test(trimmed)) return true;
  return /[{([]\s*$/.test(trimmed) || /(?:=>|->)\s*$/.test(trimmed);
}

export type EditResult = { next: string; start: number; end: number };

function leading(line: string): string {
  return (line.match(/^[ \t]*/) ?? [""])[0];
}

function dedentText(text: string, unit: string): string {
  if (text.startsWith("\t")) return text.slice(1);
  let cut = 0;
  while (cut < unit.length && text[cut] === " ") cut += 1;
  return text.slice(cut);
}

/**
 * Enter: keep the current indentation, add a level after a block opener, and
 * put a closing bracket that follows the cursor on its own outer line.
 */
export function applyEnter(value: string, start: number, end: number, language?: string): EditResult {
  const unit = indentUnitFor(language);
  const before = value.slice(0, start);
  const after = value.slice(end);
  const lineStart = before.lastIndexOf("\n") + 1;
  const line = before.slice(lineStart);
  const base = leading(line);
  const opens = opensBlock(line, language);
  const closing = after.match(/^([)\]}])(.*)$/);

  if (closing && base.length > 0) {
    const outer = base.slice(0, Math.max(0, base.length - unit.length));
    const middle = base + (opens ? unit : "");
    const insertion = `\n${middle}\n${outer}`;
    return {
      next: before + insertion + after,
      start: start + 1 + middle.length,
      end: start + 1 + middle.length,
    };
  }

  const insertion = `\n${base}${opens ? unit : ""}`;
  const caret = start + insertion.length;
  return { next: before + insertion + after, start: caret, end: caret };
}

/**
 * Tab: insert one indent step, or indent every selected line.
 * Shift+Tab: remove one indent step from every selected line.
 */
export function applyTab(
  value: string,
  start: number,
  end: number,
  language?: string,
  outdent = false,
): EditResult {
  const unit = indentUnitFor(language);

  if (!outdent && start === end) {
    return { next: value.slice(0, start) + unit + value.slice(end), start: start + unit.length, end: start + unit.length };
  }

  const blockStart = value.lastIndexOf("\n", start - 1) + 1;
  const nextBreak = value.indexOf("\n", end);
  const blockEnd = nextBreak === -1 ? value.length : nextBreak;
  const lines = value.slice(blockStart, blockEnd).split("\n");

  let removedFirst = 0;
  let removedTotal = 0;
  const nextLines = lines.map((line, index) => {
    if (!outdent) {
      removedTotal += unit.length;
      return unit + line;
    }
    const stripped = dedentText(line, unit);
    const removed = line.length - stripped.length;
    if (index === 0) removedFirst = removed;
    removedTotal += removed;
    return stripped;
  });

  if (!outdent) removedFirst = unit.length;

  const next =
    value.slice(0, blockStart) + nextLines.join("\n") + value.slice(blockEnd);
  return {
    next,
    start: Math.max(blockStart, start - removedFirst),
    end: end + removedTotal - removedFirst,
  };
}

/**
 * A typed closing bracket on a whitespace-only line moves to the outer level.
 * Returns null when the line has other text, so the normal typing applies.
 */
export function applyClosingBracket(
  value: string,
  start: number,
  language?: string,
  bracket = "",
): EditResult | null {
  const unit = indentUnitFor(language);
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const prefix = value.slice(lineStart, start);
  if (prefix.length === 0 || !/^[ \t]+$/.test(prefix)) return null;
  const text = dedentText(prefix, unit);
  const next = value.slice(0, lineStart) + text + bracket + value.slice(start);
  const caret = lineStart + text.length + bracket.length;
  return { next, start: caret, end: caret };
}

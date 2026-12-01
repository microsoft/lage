import chalk from "chalk";
import { write } from "./write.js";

export const ansiEscape = "\x1b[";

export const colors = new chalk.Instance({ level: chalk.level });

export function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex -- supposed to match a control character
  return text.replace(/\x1b\[[\d;]+(m|[AKB]\b)/g, "");
}

/**
 * Count the number of visible terminal lines a string occupies, accounting for ANSI escape
 * sequences (which have zero width) and line wrapping at the given column width.
 *
 * NOTE: This does not account for tab characters, because they're relatively uncommon in
 * terminal output and not directly used by this reporter. Also doesn't account for wide characters,
 * but the heuristic is probably good enough for most cases.
 */
export function visibleLineCount(text: string, columns: number): number {
  // If the raw length fits in one line and has no newlines, visible length must also fit
  // (ignoring tabs as mentioned above, and assuming no ANSI moves in regular logs)
  if (text.length <= columns && !text.includes("\n")) {
    return 1;
  }

  let totalLines = 0;
  let col = 0;

  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 0x1b && text.charCodeAt(i + 1) === /* [ */ 0x5b) {
      // Skip ANSI escape sequence: \x1b[ + params (digits/semicolons) + terminator
      for (i += 2; i < text.length; i++) {
        const ch = text.charCodeAt(i);
        if ((ch < /* 0 */ 0x30 || ch > /* 9 */ 0x39) && ch !== /* ; */ 0x3b) {
          break;
        }
      }
    } else if (text.charCodeAt(i) === /* \n */ 0x0a) {
      // Newline — finish the current line and start a new one
      totalLines++;
      col = 0;
    } else {
      col++;
      if (col === columns) {
        // Wrap to the next line
        totalLines++;
        col = 0;
      }
    }
  }

  // Count the last line if it has content, if there were no lines at all (empty string),
  // or if the text ended with a newline (cursor moved to a new empty line).
  // Don't count it when the text ended at an exact column boundary (deferred wrap).
  if (col > 0 || totalLines === 0 || text.charCodeAt(text.length - 1) === /* \n */ 0x0a) {
    totalLines++;
  }
  return totalLines;
}

/*
 * Moves the cursor up N lines.
 */
export function moveUpLines(count = 1): void {
  if (colors.level && count) {
    write(`${ansiEscape}${count}A`);
  }
}

/*
 * Moves the cursor down N lines.
 */
export function moveDownLines(count = 1): void {
  if (colors.level && count) {
    write(`${ansiEscape}${count}B`);
  }
}

/**
 * Writes a string with rgb color gradient, defaulting from red to orange.
 */
export function gradient(
  text: string,
  from: readonly [number, number, number] = [255, 0, 0],
  to: readonly [number, number, number] = [255, 165, 0]
): string {
  if (!colors.level || !text) {
    return text;
  }

  // Iterate Unicode code points so per-character ANSI codes don't split UTF-16 surrogate pairs (such as emoji).
  const chars = Array.from(text);
  if (chars.length === 1) {
    // don't divide by 0, just use the start color
    return gradientChar(text, from[0], from[1], from[2]);
  }

  let result = "";

  const stepR = (to[0] - from[0]) / (chars.length - 1);
  const stepG = (to[1] - from[1]) / (chars.length - 1);
  const stepB = (to[2] - from[2]) / (chars.length - 1);

  for (let i = 0; i < chars.length; i++) {
    // Compute the rgb values for the current character where the first color should match "from" and the last should
    // match "to", and values in between should be interpolated.
    const r = Math.floor(from[0] + stepR * i);
    const g = Math.floor(from[1] + stepG * i);
    const b = Math.floor(from[2] + stepB * i);

    result += gradientChar(chars[i], r, g, b);
  }

  return result;
}

function gradientChar(text: string, r: number, g: number, b: number): string {
  // https://en.wikipedia.org/wiki/ANSI_escape_code#24-bit
  return `${ansiEscape}38;2;${r};${g};${b}m${text}${ansiEscape}39m`;
}

/*
 * Clears the current line.
 */
export function clearLine(): void {
  if (colors.level) {
    write(`${ansiEscape}2K`);
  }
}

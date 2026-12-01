import { write, getColumnsCount } from "./write.js";
import { moveDownLines, moveUpLines, clearLine, visibleLineCount } from "./ansiHelpers.js";
import { Sticky } from "./Sticky.js";

/** Update interval in milliseconds. This is throttled for better performance. */
export const stickyUpdateIntervalMs = 250;

export class Writer {
  private _stickies: Sticky[] = [];
  private _lastStickyLineCount: number = 0;
  private _totalLines: number = 0;
  private _reprintTimer: NodeJS.Timeout | undefined;

  /**
   * Set stickies. If there are no stickies, it will clear immediately.
   * Otherwise it will wait until the next throttled reprint to update.
   */
  public setStickies(newStickies: (Sticky | string)[]): void {
    this._stickies = newStickies.map((s) => (typeof s === "string" ? new Sticky(s) : s));

    if (this._stickies.length) {
      if (!this._reprintTimer) {
        // If there was no scheduled write, trigger one now. Otherwise just wait for the schedule.
        this._reprintStickiesNow();
      }
    } else {
      this.cancelPendingReprint();
      this._clearPreviousStickies();
    }
  }

  /**
   * Write the text to the terminal. If there are stickies, will clear them first then re-print.
   */
  public write(text: string): void {
    this._clearPreviousStickies();
    write(`${text}\n`);
    this._totalLines += visibleLineCount(text, getColumnsCount());
    this._printStickies();
  }

  /** Print the stickies and schedule a throttled update */
  private _printStickies(): void {
    this._lastStickyLineCount = 0;

    if (this._stickies.length > 0) {
      const columns = getColumnsCount();
      for (const sticky of this._stickies) {
        // For spinning stickies, the text updates on each access, so save it upfront
        const stickyText = sticky.getText();
        write(`${stickyText}\n`);
        const lineCount = visibleLineCount(stickyText, columns);
        this._totalLines += lineCount;
        this._lastStickyLineCount += lineCount;
      }

      // Only schedule an update if there are any stickies
      this._reprintStickiesThrottled();
    }
  }

  /**
   * Clear any previous stickies from the terminal.
   * Note that to cancel future updates, you must call `cancelPendingReprint()` separately.
   */
  private _clearPreviousStickies(): void {
    if (this._lastStickyLineCount > 0 && this._totalLines > 0) {
      this._clearLines(this._lastStickyLineCount);
      this._lastStickyLineCount = 0;
    }
  }

  private _clearLines(count: number): void {
    // Make sure that the count is not negative and does not exceed the total number of lines.
    count = Math.min(Math.max(0, count), this._totalLines);

    // Clear the screen and move the cursor to the top left corner.
    moveUpLines(count);

    for (let i = 0; i < count; i++) {
      clearLine();
      moveDownLines(1);
    }

    moveUpLines(count);
    this._totalLines -= count;
  }

  /** Schedule a sticky reprint if not already scheduled */
  private _reprintStickiesThrottled(): void {
    if (!this._reprintTimer) {
      this._reprintTimer = setTimeout(() => {
        this._reprintTimer = undefined;
        this._reprintStickiesNow();
      }, stickyUpdateIntervalMs);
    }
  }

  /**
   * Reprint stickies immediately, bypassing any throttling (and reschedule the next throttled update)
   */
  private _reprintStickiesNow(): void {
    this._clearPreviousStickies();
    this._printStickies();
  }

  /** Cancel any pending throttled repaint. */
  public cancelPendingReprint(): void {
    if (this._reprintTimer) {
      clearTimeout(this._reprintTimer);
      this._reprintTimer = undefined;
    }
  }

  /** Remove a sticky and trigger a reprint */
  public removeSticky(sticky: Sticky): void {
    this.setStickies(this._stickies.filter((s) => s !== sticky));
  }

  public dispose(): void {
    this.cancelPendingReprint();
  }
}

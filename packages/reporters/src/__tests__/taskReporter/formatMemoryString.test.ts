import { describe, expect, it } from "@jest/globals";
import { formatMemoryString } from "../../taskReporter/formatMemoryString.js";

describe("formatMemoryString", () => {
  // Math.log(0) is infinity. Try some other weird things too.
  it.each([0, NaN, Infinity, undefined, null, "", "abc"] as unknown as number[])('returns "unknown" for %p', (value) => {
    expect(formatMemoryString(value)).toEqual("unknown");
  });

  it.each([
    ["B", 1023, "1023.00 B"],
    ["KB", 1024 * 1.028, "1.03 KB"], // proper rounding
    ["MB", Math.pow(1024, 2) * 4.5, "4.50 MB"],
    ["GB", Math.pow(1024, 3) * 999.55, "999.55 GB"],
    // hopefully JS never gets this bad...
    ["TB", Math.pow(1024, 4), "1.00 TB"],
    ["PB", Math.pow(1024, 5), "1.00 PB"],
  ] as [string, number, string][])("returns %s value with precision=2", (unit, value, expected) => {
    expect(formatMemoryString(value, 2)).toEqual(expected);
  });

  it("defaults to precision=3", () => {
    expect(formatMemoryString(1234567890123456)).toEqual("1.097 PB");
  });

  it("rounds to the nearest integer when precision=0", () => {
    expect(formatMemoryString(1024 * 55.5678, 0)).toEqual("56 KB");
  });

  it("handles negative values", () => {
    expect(formatMemoryString(-1024 * 5.888, 2)).toEqual("-5.89 KB");
  });
});

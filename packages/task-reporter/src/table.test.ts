import { describe, expect, it } from "@jest/globals";
import { table } from "./table.js";

describe("table", () => {
  it("formats a table without specified columns", () => {
    const tableText = table([
      { name: "foo", num: 20, extra: true },
      { name: "long long long", num: 30 },
    ]);

    expect("\n" + tableText).toMatchInlineSnapshot(`
      "
      | name           | num | extra |
      | -------------- | --- | ----- |
      | foo            | 20  | true  |
      | long long long | 30  |       |"
    `);
    expect(tableText).toContain("extra");

    const tableLines = tableText.split("\n");
    expect(tableLines.every((line) => line.length === tableLines[0].length)).toBe(true);
  });

  it("formats a table with specified columns", () => {
    const tableText = table(
      [
        { name: "foo", num: 20, extra: true },
        { name: "long long long", num: 30 },
      ],
      ["name"]
    );

    expect("\n" + tableText).toMatchInlineSnapshot(`
      "
      | name           |
      | -------------- |
      | foo            |
      | long long long |"
    `);
    expect(tableText).not.toContain("num");
    expect(tableText).not.toContain("extra");
  });

  it("formats a table with custom column names", () => {
    const tableText = table(
      [
        { name: "foo", num: 20, extra: true },
        { name: "long long long", num: 30 },
      ],
      { name: "Name!!!!!!!", extra: "Other" }
    );

    expect("\n" + tableText).toMatchInlineSnapshot(`
      "
      | Name!!!!!!!    | Other |
      | -------------- | ----- |
      | foo            | true  |
      | long long long |       |"
    `);
    expect(tableText).toContain("Name!!!!!!!");
    expect(tableText).toContain("Other");

    const tableLines = tableText.split("\n");
    expect(tableLines.every((line) => line.length === tableLines[0].length)).toBe(true);
  });
});

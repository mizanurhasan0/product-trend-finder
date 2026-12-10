import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { writeXlsx } from "./xlsx.js";

describe("writeXlsx", () => {
  const buf = writeXlsx([
    {
      name: "Data/1",
      widths: [10, 20],
      rows: [
        ["Head", "Value"],
        ["=1+1", 'a<b & "c"'],
        [3, null],
      ],
      header: true,
      wrap: [1],
    },
  ]);
  const files = unzipSync(new Uint8Array(buf));

  it("is a zip with the required OOXML parts", () => {
    expect(buf.subarray(0, 2).toString()).toBe("PK");
    for (const p of [
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/workbook.xml",
      "xl/styles.xml",
      "xl/worksheets/sheet1.xml",
    ])
      expect(files[p], p).toBeDefined();
    // Invalid sheet-name characters are replaced.
    expect(strFromU8(files["xl/workbook.xml"]!)).toContain('name="Data 1"');
  });

  it("writes formulas as inert text, escapes markup, keeps numbers numeric and freezes the header", () => {
    const xml = strFromU8(files["xl/worksheets/sheet1.xml"]!);
    expect(xml).not.toContain("<f>");
    expect(xml).toContain('<c r="A2" t="inlineStr"><is><t xml:space="preserve">=1+1</t></is></c>');
    expect(xml).toContain("a&lt;b &amp; &quot;c&quot;");
    expect(xml).toContain('<c r="A3"><v>3</v></c>');
    expect(xml).toContain('state="frozen"');
    expect(xml).toContain('<c r="A1" s="1"');
  });
});

import { describe, expect, it } from "vitest";
import { type Marker, remarkMarks } from "./remark-marks";

/** Marks every "ab" and every "abc" in a text. */
const marker: Marker = (text) =>
  [...text.matchAll(/abc|ab/g)].map((match) => ({
    index: match.index,
    length: match[0].length,
    href: `#${match[0]}`,
  }));

function run(tree: object, markers: () => Marker[] = () => [marker]) {
  remarkMarks(markers)()(tree as never);
  return tree;
}

describe("marking text in Markdown", () => {
  it("turns the pieces found into links, and leaves links and code alone", () => {
    const tree = run({
      type: "root",
      children: [
        {
          type: "paragraph",
          children: [
            { type: "text", value: "x ab y" },
            { type: "link", url: "#z", children: [{ type: "text", value: "ab" }] },
            { type: "inlineCode", value: "ab" },
          ],
        },
      ],
    });
    expect(tree).toEqual({
      type: "root",
      children: [
        {
          type: "paragraph",
          children: [
            { type: "text", value: "x " },
            { type: "link", url: "#ab", children: [{ type: "text", value: "ab" }] },
            { type: "text", value: " y" },
            { type: "link", url: "#z", children: [{ type: "text", value: "ab" }] },
            { type: "inlineCode", value: "ab" },
          ],
        },
      ],
    });
  });

  it("keeps the first and longest of overlapping marks", () => {
    const short: Marker = (text) =>
      [...text.matchAll(/bc/g)].map((match) => ({ index: match.index, length: 2, href: "#bc" }));
    const tree = run({ type: "root", children: [{ type: "text", value: "abc" }] }, () => [
      short,
      marker,
    ]);
    expect(tree).toEqual({
      type: "root",
      children: [{ type: "link", url: "#abc", children: [{ type: "text", value: "abc" }] }],
    });
  });
});

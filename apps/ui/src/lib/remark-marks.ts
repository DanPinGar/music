/** A piece of a text to turn into a link: where it starts, how long it is, and where it links. */
export interface Mark {
  readonly index: number;
  readonly length: number;
  readonly href: string;
}

/** Finds the pieces of one run of text to mark. It may remember earlier runs of the same text. */
export type Marker = (text: string) => readonly Mark[];

/** The little of Markdown's syntax tree (mdast) the plugin touches. */
interface MdNode {
  type: string;
  value?: string;
  url?: string;
  children?: MdNode[];
}

/** Text left alone: inside links, code and raw HTML. */
const UNTOUCHED = new Set(["link", "linkReference", "inlineCode", "code", "html", "definition"]);

/**
 * A remark plugin that turns the pieces of text `makeMarkers` find into links to their `href`,
 * for the page to draw as it likes (a word with an icon after it). Markers are made anew for
 * each text, so one can mark a word only the first time it appears. Where two marks overlap,
 * the one that starts first (or the longer) wins.
 */
export function remarkMarks(makeMarkers: () => readonly Marker[]) {
  return () => (tree: MdNode) => {
    walk(tree, makeMarkers());
  };
}

function walk(node: MdNode, markers: readonly Marker[]): void {
  if (!node.children || UNTOUCHED.has(node.type)) return;
  const children: MdNode[] = [];
  for (const child of node.children) {
    if (child.type === "text" && child.value) {
      children.push(...split(child.value, markers));
    } else {
      walk(child, markers);
      children.push(child);
    }
  }
  node.children = children;
}

function split(text: string, markers: readonly Marker[]): MdNode[] {
  const marks = markers
    .flatMap((marker) => marker(text))
    .sort((a, b) => a.index - b.index || b.length - a.length);
  const nodes: MdNode[] = [];
  let at = 0;
  for (const mark of marks) {
    if (mark.index < at || mark.length <= 0) continue;
    if (mark.index > at) nodes.push({ type: "text", value: text.slice(at, mark.index) });
    nodes.push({
      type: "link",
      url: mark.href,
      children: [{ type: "text", value: text.slice(mark.index, mark.index + mark.length) }],
    });
    at = mark.index + mark.length;
  }
  if (at < text.length) nodes.push({ type: "text", value: text.slice(at) });
  return nodes;
}

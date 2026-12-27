// The body of a letter or template, stored as the TipTap (ProseMirror) JSON document the
// editor produces. Only the formatting the editor allows can be stored: paragraphs, an H3
// heading, bullet and numbered lists, quotes, line breaks, and bold, italic and underline.
import { z } from 'zod';

export type LetterMark = { type: 'bold' | 'italic' | 'underline' };
export type LetterInline =
  | { type: 'text'; text: string; marks?: LetterMark[] }
  | { type: 'hardBreak' };
export type LetterBlock =
  | { type: 'paragraph'; content?: LetterInline[] }
  | { type: 'heading'; attrs: { level: 3 }; content?: LetterInline[] }
  | { type: 'bulletList'; content: LetterListItem[] }
  | { type: 'orderedList'; attrs?: { start?: number; type?: string | null }; content: LetterListItem[] }
  | { type: 'blockquote'; content: LetterBlock[] };
export type LetterListItem = { type: 'listItem'; content: LetterBlock[] };
export type LetterDoc = { type: 'doc'; content: LetterBlock[] };

/** Longest body accepted, measured as JSON text. */
export const MAX_CONTENT_LENGTH = 200_000;

const mark = z.strictObject({ type: z.enum(['bold', 'italic', 'underline']) });
const inline = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('text'), text: z.string().min(1), marks: z.array(mark).optional() }),
  z.strictObject({ type: z.literal('hardBreak') }),
]);
const inlineContent = z.array(inline).optional();

const block: z.ZodType<LetterBlock> = z.lazy(() => z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('paragraph'), content: inlineContent }),
  z.strictObject({ type: z.literal('heading'), attrs: z.strictObject({ level: z.literal(3) }), content: inlineContent }),
  z.strictObject({ type: z.literal('bulletList'), content: z.array(listItem).min(1) }),
  z.strictObject({
    type: z.literal('orderedList'),
    attrs: z.strictObject({ start: z.number().int().min(1).optional(), type: z.string().max(10).nullish() }).optional(),
    content: z.array(listItem).min(1),
  }),
  z.strictObject({ type: z.literal('blockquote'), content: z.array(block).min(1) }),
]));
// Like the editor's schema, a list item starts with a paragraph.
const listItem: z.ZodType<LetterListItem> = z.lazy(() => z.strictObject({
  type: z.literal('listItem'),
  content: z.array(block).min(1).refine((c) => c[0]!.type === 'paragraph'),
}));

const doc = z.strictObject({ type: z.literal('doc'), content: z.array(block).min(1) });

/**
 * A letter body as the API accepts it. Anything else (HTML text, unknown nodes or marks,
 * extra attributes) fails with one message; `label` names the field in it.
 */
export const letterDoc = (label: string) => z.unknown().transform((value, ctx): LetterDoc => {
  const result = doc.safeParse(value);
  if (!result.success) {
    ctx.addIssue({ code: 'custom', message: `${label} tidak valid` });
    return z.NEVER;
  }
  if (JSON.stringify(result.data).length > MAX_CONTENT_LENGTH) {
    ctx.addIssue({ code: 'custom', message: `${label} terlalu panjang` });
    return z.NEVER;
  }
  return result.data;
});

/** The words of a body without formatting; '' for an empty letter. */
export function letterText(doc: unknown): string {
  const parts: string[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const { type, text, content } = node as { type?: unknown; text?: unknown; content?: unknown };
    if (type === 'text' && typeof text === 'string') parts.push(text);
    else if (type === 'hardBreak') parts.push(' ');
    if (Array.isArray(content)) {
      content.forEach(walk);
      parts.push(' ');
    }
  };
  walk(doc);
  return parts.join('').replace(/\s+/g, ' ').trim();
}

// ---- HTML -> JSON, for bodies saved before content was stored as JSON ----
// The old HTML came from the same editor through a tag allowlist, so a small parser is
// enough: allowed tags map to nodes, other tags are unwrapped, and script-like tags are
// dropped with their contents.

type HtmlNode = string | { tag: string; children: HtmlNode[] };

const DROPPED = new Set(['script', 'style', 'iframe', 'object', 'template']);
const VOID = new Set(['br', 'img', 'hr', 'input', 'meta', 'link', 'wbr', 'col', 'area', 'base', 'embed', 'source']);
const MARKS: Record<string, LetterMark['type']> = { b: 'bold', strong: 'bold', i: 'italic', em: 'italic', u: 'underline' };
const BLOCKS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote']);

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
  if (name[0] === '#') {
    const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  }
  return ENTITIES[name.toLowerCase()] ?? whole;
});

function parseHtml(html: string): HtmlNode[] {
  const root = { tag: '#root', children: [] as HtmlNode[] };
  const stack = [root];
  const token = /<!--[\s\S]*?(?:-->|$)|<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*?(\/?)>|<|[^<]+/g;
  let dropping: string | null = null;
  for (const [whole, closing, rawTag, selfClosing] of html.matchAll(token)) {
    const top = stack.at(-1)!;
    if (whole.startsWith('<!--')) continue;
    if (!rawTag) {
      if (!dropping) top.children.push(decode(whole));
      continue;
    }
    const tag = rawTag.toLowerCase();
    if (dropping) {
      if (closing && tag === dropping) dropping = null;
      continue;
    }
    if (closing) {
      const at = stack.findLastIndex((n) => n.tag === tag);
      if (at > 0) stack.length = at;
    } else if (DROPPED.has(tag)) {
      if (!selfClosing) dropping = tag;
    } else {
      const el = { tag, children: [] as HtmlNode[] };
      top.children.push(el);
      if (!VOID.has(tag) && !selfClosing) stack.push(el);
    }
  }
  return root.children;
}

function inlineNodes(nodes: HtmlNode[], marks: LetterMark[] = []): LetterInline[] {
  const out: LetterInline[] = [];
  for (const node of nodes) {
    if (typeof node === 'string') {
      const text = node.replace(/[ \t\n\r\f]+/g, ' ');
      if (text) out.push(marks.length ? { type: 'text', text, marks } : { type: 'text', text });
    } else if (node.tag === 'br') {
      out.push({ type: 'hardBreak' });
    } else {
      const m = MARKS[node.tag];
      const next = m && !marks.some((x) => x.type === m) ? [...marks, { type: m }] : marks;
      out.push(...inlineNodes(node.children, next));
    }
  }
  return out;
}

/**
 * Joins neighbouring texts with the same marks, trims spaces at the edges and around line
 * breaks, and drops a line break that ends the block (a browser does not show it either).
 */
function tidyInline(nodes: LetterInline[]): LetterInline[] {
  const merged: LetterInline[] = [];
  for (const node of nodes) {
    const last = merged.at(-1);
    if (node.type === 'text' && last?.type === 'text' && JSON.stringify(last.marks) === JSON.stringify(node.marks)) {
      merged[merged.length - 1] = { ...last, text: last.text + node.text };
    } else {
      merged.push(node);
    }
  }
  if (merged.at(-1)?.type === 'hardBreak') merged.pop();
  return merged
    .map((node, i): LetterInline => {
      if (node.type !== 'text') return node;
      let { text } = node;
      if (i === 0 || merged[i - 1]!.type === 'hardBreak') text = text.replace(/^ +/, '');
      if (i === merged.length - 1 || merged[i + 1]!.type === 'hardBreak') text = text.replace(/ +$/, '');
      return { ...node, text };
    })
    .filter((node) => node.type !== 'text' || node.text !== '');
}

const textBlock = <T extends 'paragraph' | 'heading'>(type: T, nodes: HtmlNode[]) => {
  const content = tidyInline(inlineNodes(nodes));
  const base = type === 'heading' ? { type, attrs: { level: 3 as const } } : { type };
  return (content.length ? { ...base, content } : base) as LetterBlock;
};

const isBlock = (node: HtmlNode) => typeof node !== 'string' && BLOCKS.has(node.tag);
const hasBlock = (nodes: HtmlNode[]): boolean =>
  nodes.some((n) => isBlock(n) || (typeof n !== 'string' && !MARKS[n.tag] && n.tag !== 'br' && hasBlock(n.children)));

function blockNodes(nodes: HtmlNode[]): LetterBlock[] {
  const out: LetterBlock[] = [];
  let run: HtmlNode[] = [];
  const flush = () => {
    const block = textBlock('paragraph', run);
    // Whitespace between blocks is not a paragraph.
    if ('content' in block || run.some((n) => typeof n !== 'string')) out.push(block);
    run = [];
  };
  for (const node of nodes) {
    if (typeof node === 'string' || (!isBlock(node) && !hasBlock([node]))) {
      run.push(node);
      continue;
    }
    flush();
    const { tag, children } = node;
    if (tag === 'p' || (tag === 'div' && !hasBlock(children))) out.push(textBlock('paragraph', children));
    else if (/^h[1-6]$/.test(tag)) out.push(textBlock('heading', children));
    else if (tag === 'ul' || tag === 'ol') {
      const items = children
        .filter((c) => typeof c !== 'string' || c.trim())
        .map((c): LetterListItem => {
          const inner = typeof c !== 'string' && c.tag === 'li' ? c.children : [c];
          const content = blockNodes(inner);
          if (content[0]?.type !== 'paragraph') content.unshift({ type: 'paragraph' });
          return { type: 'listItem', content };
        });
      if (items.length) {
        out.push(tag === 'ul'
          ? { type: 'bulletList', content: items }
          : { type: 'orderedList', attrs: { start: 1, type: null }, content: items });
      }
    } else if (tag === 'blockquote') {
      const content = blockNodes(children);
      out.push({ type: 'blockquote', content: content.length ? content : [{ type: 'paragraph' }] });
    } else {
      // A <div> holding blocks, a stray <li>, or an unknown wrapper: keep what is inside.
      out.push(...blockNodes(children));
    }
  }
  flush();
  return out;
}

/** Converts an HTML body from before the JSON format; null stays null. */
export function htmlToLetterDoc(html: string | null): LetterDoc | null {
  if (html === null) return null;
  const content = blockNodes(parseHtml(html));
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}

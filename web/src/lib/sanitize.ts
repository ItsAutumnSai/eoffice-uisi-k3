// Letter content is stored as HTML; only a small tag allowlist is ever rendered or saved.
const ALLOWED_TAGS = new Set(['P', 'DIV', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'H2', 'H3', 'UL', 'OL', 'LI', 'BLOCKQUOTE']);
const DROPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT']);

export function sanitize(html: string | null | undefined): string {
  const doc = new DOMParser().parseFromString(`<body>${html ?? ''}</body>`, 'text/html');
  const clean = (node: Node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) continue;
      if (!(child instanceof Element) || !ALLOWED_TAGS.has(child.tagName)) {
        if (child instanceof Element && !DROPPED_TAGS.has(child.tagName)) {
          clean(child);
          child.replaceWith(...child.childNodes);
        } else {
          child.remove();
        }
        continue;
      }
      for (const attr of [...child.attributes]) child.removeAttribute(attr.name);
      clean(child);
    }
  };
  clean(doc.body);
  return doc.body.innerHTML;
}

/** Letter text without markup ("<p></p>" counts as empty). */
export const plainText = (html: string | null | undefined) =>
  String(html ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;| /g, ' ').trim();

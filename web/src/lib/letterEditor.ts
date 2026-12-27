// The TipTap editor used for letters and templates. The schema only allows the formatting a
// letter needs (paragraphs, bold, italic, underline, an H3 heading, lists, quotes), so pasted
// content cannot bring in anything else. Bodies are saved and loaded as the editor's JSON
// document (the API checks it against the same node types).
import { generateHTML, type JSONContent } from '@tiptap/core';
import { Placeholder } from '@tiptap/extensions';
import StarterKit from '@tiptap/starter-kit';
import { useEditor } from '@tiptap/vue-3';
import { onBeforeUnmount } from 'vue';

export type LetterContent = JSONContent;

/** The node types a letter may contain; shared by the editor and the read-only view. */
const letterExtensions = [
  StarterKit.configure({
    heading: { levels: [3] },
    code: false,
    codeBlock: false,
    strike: false,
    horizontalRule: false,
    link: false,
  }),
];

export function useLetterEditor({ placeholder, onChange }: { placeholder: string; onChange: () => void }) {
  const editor = useEditor({
    extensions: [...letterExtensions, Placeholder.configure({ placeholder })],
    editorProps: {
      attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Isi surat' },
    },
    onUpdate: onChange,
  });
  onBeforeUnmount(() => editor.value?.destroy());
  return editor;
}

/**
 * HTML for showing a stored body. It is built from the schema (text is escaped and only
 * the allowed nodes and marks exist), so it is safe to render with v-html.
 */
export function letterHtml(content: LetterContent | null | undefined): string {
  if (!content) return '';
  try {
    return generateHTML(content, letterExtensions);
  } catch {
    return '';
  }
}

/** The words of a body without formatting; '' for an empty letter. */
export function letterText(content: LetterContent | null | undefined): string {
  const parts: string[] = [];
  const walk = (node: LetterContent) => {
    if (node.type === 'text' && node.text) parts.push(node.text);
    else if (node.type === 'hardBreak') parts.push(' ');
    if (node.content) {
      node.content.forEach(walk);
      parts.push(' ');
    }
  };
  if (content) walk(content);
  return parts.join('').replace(/\s+/g, ' ').trim();
}

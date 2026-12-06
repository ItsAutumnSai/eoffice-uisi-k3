// The TipTap editor used for letters and templates. The schema only allows the formatting a
// letter needs (paragraphs, bold, italic, underline, an H3 heading, lists, quotes), so pasted
// content cannot bring in anything else.
import { Placeholder } from '@tiptap/extensions';
import StarterKit from '@tiptap/starter-kit';
import { useEditor } from '@tiptap/vue-3';
import { onBeforeUnmount } from 'vue';
import { plainText } from './sanitize';

export function useLetterEditor({ placeholder, onChange }: { placeholder: string; onChange: () => void }) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [3] },
        code: false,
        codeBlock: false,
        strike: false,
        horizontalRule: false,
        link: false,
      }),
      Placeholder.configure({ placeholder }),
    ],
    editorProps: {
      attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Isi surat' },
    },
    onUpdate: onChange,
  });
  onBeforeUnmount(() => editor.value?.destroy());
  return editor;
}

export const editorHasText = (html: string | undefined) => !!plainText(html);

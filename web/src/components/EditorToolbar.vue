<script setup lang="ts">
import type { Editor } from '@tiptap/vue-3';
import { computed } from 'vue';
import type { IconName } from '../lib/icons';
import AppIcon from './AppIcon.vue';

const props = defineProps<{ editor: Editor | undefined }>();

interface Tool { icon: IconName; title: string; active: () => boolean; run: () => void }
const tools = computed<(Tool | 'sep')[]>(() => {
  const chain = () => props.editor!.chain().focus();
  const is = (name: string, attrs?: Record<string, unknown>) => () => !!props.editor?.isActive(name, attrs);
  return [
    { icon: 'pilcrow', title: 'Paragraf', active: is('paragraph'), run: () => chain().setParagraph().run() },
    'sep',
    { icon: 'bold', title: 'Tebal', active: is('bold'), run: () => chain().toggleBold().run() },
    { icon: 'italic', title: 'Miring', active: is('italic'), run: () => chain().toggleItalic().run() },
    { icon: 'heading', title: 'Judul', active: is('heading', { level: 3 }), run: () => chain().toggleHeading({ level: 3 }).run() },
    { icon: 'list', title: 'Daftar berpoin', active: is('bulletList'), run: () => chain().toggleBulletList().run() },
    { icon: 'listOrdered', title: 'Daftar bernomor', active: is('orderedList'), run: () => chain().toggleOrderedList().run() },
  ];
});
</script>

<template>
  <div class="toolbar" role="toolbar" aria-label="Format teks">
    <template v-for="(t, i) in tools" :key="i">
      <span v-if="t === 'sep'" class="sep" />
      <button v-else type="button" :title="t.title" :aria-label="t.title" :class="{ on: t.active() }" :aria-pressed="t.active()" @mousedown.prevent="t.run()">
        <AppIcon :name="t.icon" />
      </button>
    </template>
  </div>
</template>

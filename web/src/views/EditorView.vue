<script setup lang="ts">
// FR-09: write a letter on the paper template with the TipTap editor. The schema only
// allows the formatting a letter needs (paragraphs, bold, italic, underline, a heading,
// lists, quotes), so pasted content cannot bring in anything else.
import { Placeholder } from '@tiptap/extensions';
import StarterKit from '@tiptap/starter-kit';
import { EditorContent, useEditor } from '@tiptap/vue-3';
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { api, errorMessage, isUnauthorized } from '../api';
import AppIcon from '../components/AppIcon.vue';
import LetterPaper from '../components/LetterPaper.vue';
import PageHead from '../components/PageHead.vue';
import StatusPill from '../components/StatusPill.vue';
import { EDITABLE } from '../lib/format';
import type { IconName } from '../lib/icons';
import { plainText, sanitize } from '../lib/sanitize';
import type { Category, Division, LetterDocument } from '../lib/types';
import { useSession } from '../stores/session';
import { useUi } from '../stores/ui';

const props = defineProps<{ id?: number }>();
const user = useSession().user!;
const ui = useUi();
const router = useRouter();

const categories = ref<Category[]>([]);
const divisions = ref<Division[]>([]);
const doc = ref<Partial<LetterDocument>>({ status: 'DRAFT' });
const form = reactive({ title: '', categoryId: '' as number | '', recipientId: '' as number | '' });
const loaded = ref(false);
const loadError = ref('');
const saved = ref(false);
const busy = ref(false);
const invalid = reactive({ title: false, category: false, content: false });
const titleInput = ref<HTMLInputElement>();
const categorySelect = ref<HTMLSelectElement>();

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
    Placeholder.configure({ placeholder: 'Tuliskan isi surat Anda di sini…' }),
  ],
  editorProps: {
    attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Isi surat' },
  },
  onUpdate: () => {
    saved.value = false;
    if (invalid.content && hasContent()) invalid.content = false;
  },
});
onBeforeUnmount(() => editor.value?.destroy());

const hasContent = () => !!plainText(editor.value?.getHTML());
const words = computed(() => (editor.value?.getText().trim().match(/\S+/g) ?? []).length);
const categoryName = computed(() => categories.value.find((c) => c.id === form.categoryId)?.name ?? '');
const recipientName = computed(() => divisions.value.find((d) => d.id === form.recipientId)?.name ?? null);

interface Tool { icon: IconName; title: string; active?: () => boolean; run: () => void }
const tools = computed<(Tool | 'sep')[]>(() => {
  const chain = () => editor.value!.chain().focus();
  const is = (name: string, attrs?: Record<string, unknown>) => () => !!editor.value?.isActive(name, attrs);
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

async function load(id: number | undefined) {
  loaded.value = false;
  loadError.value = '';
  try {
    const [cats, divs, existing] = await Promise.all([
      api<{ data: Category[] }>('/api/categories'),
      api<{ data: Division[] }>('/api/divisions'),
      id ? api<{ data: LetterDocument }>(`/api/documents/${id}`) : null,
    ]);
    categories.value = cats.data;
    divisions.value = divs.data;
    doc.value = existing?.data ?? { status: 'DRAFT' };
  } catch (err) {
    if (!isUnauthorized(err)) loadError.value = errorMessage(err);
    return;
  }
  if (id && (doc.value.created_by !== user.id || !EDITABLE.includes(doc.value.status!))) {
    ui.notify('Dokumen ini tidak dapat diedit.', 'error');
    router.replace(`/dokumen/${id}`);
    return;
  }
  form.title = doc.value.title ?? '';
  form.categoryId = doc.value.category_id ?? '';
  form.recipientId = doc.value.recipient_division_id ?? '';
  editor.value?.commands.setContent(sanitize(doc.value.content), { emitUpdate: false });
  Object.assign(invalid, { title: false, category: false, content: false });
  saved.value = !!id;
  ui.crumb = id ? 'Edit Dokumen' : 'Buat Dokumen Baru';
  loaded.value = true;
  await nextTick();
  titleInput.value?.focus();
}

// FR-09: empty Perihal, Kategori or Isi blocks saving and submitting; the fields are highlighted.
function validate(): boolean {
  invalid.title = !form.title.trim();
  invalid.category = !form.categoryId;
  invalid.content = !hasContent();
  const failed = (['title', 'category', 'content'] as const).filter((k) => invalid[k]);
  if (failed.length) {
    const labels = { title: 'Perihal', category: 'Kategori Kode Arsip', content: 'Isi surat' };
    ui.notify(`Lengkapi dulu: ${failed.map((f) => labels[f]).join(', ')}.`, 'error');
    ({ title: () => titleInput.value?.focus(), category: () => categorySelect.value?.focus(), content: () => editor.value?.commands.focus() })[failed[0]!]();
  }
  return !failed.length;
}

async function save(): Promise<boolean> {
  if (!validate()) return false;
  const body = {
    title: form.title.trim(),
    category_id: form.categoryId,
    recipient_division_id: form.recipientId || null,
    content: sanitize(editor.value!.getHTML()),
  };
  const { data } = doc.value.id
    ? await api<{ data: LetterDocument }>(`/api/documents/${doc.value.id}`, { method: 'PATCH', body })
    : await api<{ data: LetterDocument }>('/api/documents', { method: 'POST', body });
  const created = !doc.value.id;
  doc.value = data;
  saved.value = true;
  // A new draft gets its own URL; the editor instance is kept (see AppShell).
  if (created) router.replace(`/dokumen/${data.id}/edit`);
  return true;
}

async function saveDraft() {
  busy.value = true;
  try {
    if (await save()) ui.notify('Draf tersimpan.');
  } catch (err) {
    ui.notify(errorMessage(err), 'error');
  } finally {
    busy.value = false;
  }
}

async function submit() {
  busy.value = true;
  try {
    if (!(await save())) return;
    const { data } = await api<{ data: LetterDocument }>(`/api/documents/${doc.value.id}/submit`, { method: 'POST', body: {} });
    ui.notify(`Dokumen diajukan dengan nomor ${data.archive_number}.`);
    router.push(`/dokumen/${data.id}`);
  } catch (err) {
    ui.notify(errorMessage(err), 'error');
  } finally {
    busy.value = false;
  }
}

// The same editor serves #/buat and #/dokumen/:id/edit. Reload only when the URL points at
// another letter, not when a new draft has just been given its id.
watch(() => props.id, (id) => {
  if (id === undefined || id !== doc.value.id) load(id);
}, { immediate: true });
watch(() => [form.title, form.categoryId, form.recipientId], () => {
  saved.value = false;
  if (invalid.title && form.title.trim()) invalid.title = false;
  if (invalid.category && form.categoryId) invalid.category = false;
});
</script>

<template>
  <PageHead :title="id ? 'Edit Dokumen' : 'Buat Dokumen Baru'" :subtitle="`Susun surat untuk Divisi ${user.division_name}, simpan draf, lalu ajukan.`">
    <span class="pill">{{ saved ? 'Tersimpan' : 'Belum disimpan' }}</span>
  </PageHead>
  <div class="content">
    <div v-if="loadError" class="card">
      <div class="state error">
        <div class="ic"><AppIcon name="x" /></div>
        <h3>Gagal memuat editor</h3>
        <p>{{ loadError }}</p>
        <RouterLink class="btn" to="/"><AppIcon name="arrowLeft" />Kembali</RouterLink>
      </div>
    </div>
    <div v-show="loaded && !loadError" class="split">
      <section class="card">
        <div class="preview-head">
          <div><strong>Editor lembar surat</strong><span class="sub">Isi kolom berlatar kuning langsung pada kertas.</span></div>
          <span class="chip">A4 · Potret</span>
        </div>
        <div class="toolbar" role="toolbar" aria-label="Format teks">
          <template v-for="(t, i) in tools" :key="i">
            <span v-if="t === 'sep'" class="sep" />
            <button v-else type="button" :title="t.title" :aria-label="t.title" :class="{ on: t.active?.() }" :aria-pressed="t.active?.()" @mousedown.prevent="t.run()">
              <AppIcon :name="t.icon" />
            </button>
          </template>
        </div>
        <div class="paper-wrap">
          <LetterPaper
            :title="form.title" :category-name="categoryName" :status="doc.status" :archive-number="doc.archive_number"
            :division-name="user.division_name" :recipient-name="recipientName" :submitted-at="doc.submitted_at" show-recipient
          >
            <template #body>
              <EditorContent :editor="editor" class="letter-body" :class="{ 'is-invalid': invalid.content }" />
            </template>
          </LetterPaper>
        </div>
        <div class="panel-foot"><span>Format mengikuti kop surat UISI · isi dapat memanjang</span><span>{{ words }} kata</span></div>
      </section>
      <aside class="side-stack">
        <div class="panel">
          <h3>Informasi dokumen</h3>
          <div class="body">
            <div class="field">
              <label for="title">Perihal <span class="req">*</span></label>
              <input
                id="title" ref="titleInput" v-model="form.title" class="text-input" :class="{ 'is-invalid': invalid.title }" maxlength="255"
                placeholder="Contoh: Undangan rapat koordinasi" :aria-invalid="invalid.title" aria-describedby="title-error"
              >
              <p v-if="invalid.title" id="title-error" class="field-error">Perihal wajib diisi.</p>
            </div>
            <div class="field">
              <label for="category">Kategori Kode Arsip <span class="req">*</span></label>
              <select
                id="category" ref="categorySelect" v-model="form.categoryId" class="select" :class="{ 'is-invalid': invalid.category }"
                :aria-invalid="invalid.category" aria-describedby="category-error"
              >
                <option value="">Pilih kategori</option>
                <option v-for="c in categories" :key="c.id" :value="c.id">{{ c.name }}{{ c.archive_code ? ` (${c.archive_code})` : ' — kode belum diatur' }}</option>
              </select>
              <p v-if="invalid.category" id="category-error" class="field-error">Pilih kategori kode arsip.</p>
            </div>
            <div class="field">
              <label for="recipient">Divisi/Penerima Tujuan</label>
              <select id="recipient" v-model="form.recipientId" class="select">
                <option value="">Belum ditentukan</option>
                <option v-for="d in divisions" :key="d.id" :value="d.id">{{ d.name }} ({{ d.code }})</option>
              </select>
              <p class="hint">Dicetak sebagai "Kepada" pada surat. Surat dimiliki oleh Divisi {{ user.division_name }}.</p>
            </div>
            <p v-if="invalid.content" class="field-error">Isi surat wajib diisi. Tuliskan isi surat pada lembar di sebelah kiri.</p>
          </div>
        </div>
        <div class="panel">
          <h3>Ringkasan draf</h3>
          <div class="body">
            <div class="kv"><div class="k">Status</div><div class="v"><StatusPill :status="doc.status ?? 'DRAFT'" /></div></div>
            <div class="kv"><div class="k">Pembuat</div><div class="v">{{ user.name }}</div></div>
            <div class="kv"><div class="k">Nomor surat</div><div class="v">{{ doc.archive_number ?? 'Diberikan saat diajukan' }}</div></div>
            <button class="btn btn-block" type="button" :disabled="busy" @click="saveDraft">Simpan Draf</button>
            <button class="btn btn-primary btn-block" type="button" :disabled="busy" @click="submit">
              {{ doc.status === 'REVISION_REQUESTED' ? 'Ajukan ulang' : 'Ajukan persetujuan' }}
            </button>
            <p class="hint">Nomor arsip resmi dibuat otomatis saat surat diajukan ke Kepala Divisi.</p>
          </div>
        </div>
      </aside>
    </div>
    <div v-if="!loaded && !loadError" class="card"><div class="state"><div class="skeleton" style="width:50%" /></div></div>
  </div>
</template>

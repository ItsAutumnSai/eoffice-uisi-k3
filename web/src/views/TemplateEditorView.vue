<script setup lang="ts">
// Make or edit a letter template: its name, the title and form code printed on the letter,
// a suggested category, and the starter body, written on the same paper layout.
import { EditorContent } from '@tiptap/vue-3';
import { nextTick, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { api, errorMessage, isUnauthorized } from '../api';
import AppIcon from '../components/AppIcon.vue';
import EditorToolbar from '../components/EditorToolbar.vue';
import LetterPaper from '../components/LetterPaper.vue';
import PageHead from '../components/PageHead.vue';
import { editorHasText, useLetterEditor } from '../lib/letterEditor';
import { sanitize } from '../lib/sanitize';
import type { Category, LetterTemplate } from '../lib/types';
import { useSession } from '../stores/session';
import { useUi } from '../stores/ui';

const props = defineProps<{ id?: number }>();
const user = useSession().user!;
const ui = useUi();
const router = useRouter();

const categories = ref<Category[]>([]);
const form = reactive({ name: '', letterTitle: '', formCode: '', categoryId: '' as number | '', shared: false });
const sharedTemplate = ref(false);
const loaded = ref(false);
const loadError = ref('');
const busy = ref(false);
const error = ref('');
const nameInput = ref<HTMLInputElement>();

const editor = useLetterEditor({ placeholder: 'Tuliskan isi awal surat untuk template ini…', onChange: () => { error.value = ''; } });

async function load() {
  try {
    const [cats, tpl] = await Promise.all([
      api<{ data: Category[] }>('/api/categories'),
      props.id ? api<{ data: LetterTemplate }>(`/api/templates/${props.id}`) : null,
    ]);
    categories.value = cats.data;
    if (tpl) {
      if (!tpl.data.can_edit) {
        ui.notify('Template ini tidak dapat Anda ubah.', 'error');
        router.replace('/buat');
        return;
      }
      Object.assign(form, {
        name: tpl.data.name, letterTitle: tpl.data.letter_title, formCode: tpl.data.form_code ?? '', categoryId: tpl.data.category_id ?? '',
      });
      sharedTemplate.value = tpl.data.shared;
      editor.value?.commands.setContent(sanitize(tpl.data.content), { emitUpdate: false });
    }
    ui.crumb = props.id ? 'Edit Template' : 'Template Baru';
    loaded.value = true;
    await nextTick();
    nameInput.value?.focus();
  } catch (err) {
    if (!isUnauthorized(err)) loadError.value = errorMessage(err);
  }
}

async function save() {
  if (!form.name.trim() || !form.letterTitle.trim()) {
    error.value = 'Nama template dan judul surat wajib diisi.';
    return;
  }
  if (!editorHasText(editor.value?.getHTML())) {
    error.value = 'Isi template wajib diisi.';
    editor.value?.commands.focus();
    return;
  }
  busy.value = true;
  error.value = '';
  const body: Record<string, unknown> = {
    name: form.name.trim(),
    letter_title: form.letterTitle.trim().toUpperCase(),
    form_code: form.formCode.trim(),
    category_id: form.categoryId || null,
    content: sanitize(editor.value!.getHTML()),
  };
  if (!props.id && form.shared) body.shared = true;
  try {
    if (props.id) await api(`/api/templates/${props.id}`, { method: 'PATCH', body });
    else await api('/api/templates', { method: 'POST', body });
    ui.notify(props.id ? 'Template diperbarui.' : 'Template dibuat.');
    router.push('/buat');
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    busy.value = false;
  }
}

load();
</script>

<template>
  <PageHead :title="id ? 'Edit Template' : 'Template Baru'" :subtitle="sharedTemplate ? 'Template bawaan, dipakai semua divisi.' : `Template untuk Divisi ${user.division_name}.`">
    <RouterLink class="btn" to="/buat"><AppIcon name="arrowLeft" />Kembali</RouterLink>
  </PageHead>
  <div class="content">
    <div v-if="loadError" class="card">
      <div class="state error"><div class="ic"><AppIcon name="x" /></div><h3>Gagal memuat template</h3><p>{{ loadError }}</p></div>
    </div>
    <div v-show="loaded && !loadError" class="split">
      <section class="card">
        <div class="preview-head">
          <div><strong>Isi awal template</strong><span class="sub">Teks ini menjadi isi awal setiap surat yang memakai template.</span></div>
          <span class="chip">Pratinjau</span>
        </div>
        <EditorToolbar :editor="editor" />
        <div class="paper-wrap">
          <LetterPaper
            title="[Perihal surat]" :letter-title="form.letterTitle.toUpperCase() || 'JUDUL SURAT'" :form-code="form.formCode"
            number-placeholder="Diberikan saat surat diajukan" :division-name="user.division_name ?? ''" recipient-name="[Divisi tujuan]"
          >
            <template #body><EditorContent :editor="editor" class="letter-body" /></template>
          </LetterPaper>
        </div>
      </section>
      <aside class="side-stack">
        <div class="panel">
          <h3>Pengaturan template</h3>
          <div class="body">
            <div v-if="error" class="alert" role="alert"><AppIcon name="alert" /><div><span>{{ error }}</span></div></div>
            <div class="field">
              <label for="t-name">Nama template <span class="req">*</span></label>
              <input id="t-name" ref="nameInput" v-model="form.name" class="text-input" maxlength="150" placeholder="Contoh: Undangan Rapat Koordinasi">
            </div>
            <div class="field">
              <label for="t-title">Judul surat <span class="req">*</span></label>
              <input id="t-title" v-model="form.letterTitle" class="text-input" maxlength="150" placeholder="Contoh: KORESPONDENSI INTERN">
              <p class="hint">Dicetak di bawah kop, huruf kapital dan bergaris bawah.</p>
            </div>
            <div class="field">
              <label for="t-code">Kode formulir</label>
              <input id="t-code" v-model="form.formCode" class="text-input mono" maxlength="50" placeholder="Contoh: FR/01-03 Rev. 00">
              <p class="hint">Dicetak di pojok kanan atas. Kosongkan jika tidak ada.</p>
            </div>
            <div class="field">
              <label for="t-category">Kategori kode arsip (saran)</label>
              <select id="t-category" v-model="form.categoryId" class="select">
                <option value="">Dipilih saat menulis surat</option>
                <option v-for="c in categories" :key="c.id" :value="c.id">{{ c.name }}{{ c.archive_code ? ` (${c.archive_code})` : '' }}</option>
              </select>
            </div>
            <label v-if="user.is_admin && !id" class="check"><input v-model="form.shared" type="checkbox"> Bagikan ke semua divisi (template bawaan)</label>
            <button class="btn btn-primary btn-block" type="button" :disabled="busy" @click="save">{{ id ? 'Simpan perubahan' : 'Simpan template' }}</button>
            <p class="hint">Surat yang sudah dibuat tidak ikut berubah saat template diubah atau dihapus.</p>
          </div>
        </div>
      </aside>
    </div>
    <div v-if="!loaded && !loadError" class="card"><div class="state"><div class="skeleton" style="width:50%" /></div></div>
  </div>
</template>

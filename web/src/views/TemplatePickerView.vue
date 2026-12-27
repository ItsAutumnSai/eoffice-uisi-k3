<script setup lang="ts">
// "Buat Dokumen Baru": choose a template (shared ones first, then the division's own), start
// blank, or make a new template.
import { ref } from 'vue';
import { api, errorMessage, isUnauthorized } from '../api';
import AppIcon from '../components/AppIcon.vue';
import PageHead from '../components/PageHead.vue';
import { letterText } from '../lib/letterEditor';
import type { LetterTemplate } from '../lib/types';
import { useSession } from '../stores/session';
import { useUi } from '../stores/ui';

const user = useSession().user!;
const ui = useUi();
const templates = ref<LetterTemplate[]>([]);
const loading = ref(true);
const error = ref('');

async function load() {
  loading.value = true;
  error.value = '';
  try {
    templates.value = (await api<{ data: LetterTemplate[] }>('/api/templates')).data;
  } catch (err) {
    if (!isUnauthorized(err)) error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

async function remove(t: LetterTemplate) {
  if (!confirm(`Hapus template "${t.name}"? Surat yang sudah dibuat dengan template ini tidak berubah.`)) return;
  try {
    await api(`/api/templates/${t.id}`, { method: 'DELETE' });
    ui.notify('Template dihapus.');
    load();
  } catch (err) {
    ui.notify(errorMessage(err), 'error');
  }
}

load();
</script>

<template>
  <PageHead title="Buat Dokumen Baru" :subtitle="`Pilih template surat untuk Divisi ${user.division_name}, atau buat template sendiri.`">
    <RouterLink class="btn" to="/template/baru"><AppIcon name="plus" />Template baru</RouterLink>
  </PageHead>
  <div class="content">
    <div v-if="loading" class="card"><div class="state"><div class="skeleton" style="width:60%" /></div></div>
    <div v-else-if="error" class="card">
      <div class="state error">
        <div class="ic"><AppIcon name="x" /></div>
        <h3>Gagal memuat template</h3>
        <p>{{ error }}</p>
        <button class="btn btn-primary" type="button" @click="load"><AppIcon name="arrow" />Muat ulang</button>
      </div>
    </div>
    <section v-else class="template-grid" aria-label="Template surat">
      <article v-for="t in templates" :key="t.id" class="panel template-card">
        <h3>{{ t.name }}</h3>
        <div class="body">
          <div>
            <span class="pill" :class="{ APPROVED: t.shared }">{{ t.shared ? 'Bawaan · semua divisi' : `Divisi ${t.division_name}` }}</span>
          </div>
          <div class="kv"><div class="k">Judul surat</div><div class="v">{{ t.letter_title }}</div></div>
          <div v-if="t.form_code || t.category_name" class="kv">
            <div class="k">{{ t.form_code ? 'Kode formulir' : 'Kategori' }}</div>
            <div class="v">{{ t.form_code ?? t.category_name }}</div>
          </div>
          <p class="excerpt">{{ letterText(t.content) }}</p>
          <p v-if="!t.shared && t.created_by_name" class="sub">Dibuat oleh {{ t.created_by_name }}</p>
          <div class="actions">
            <RouterLink class="btn btn-primary" :to="`/buat/${t.id}`">Gunakan</RouterLink>
            <template v-if="t.can_edit">
              <RouterLink class="btn btn-sm" :to="`/template/${t.id}`"><AppIcon name="pencil" />Edit</RouterLink>
              <button type="button" class="btn btn-sm btn-outline-danger" @click="remove(t)"><AppIcon name="trash" />Hapus</button>
            </template>
          </div>
        </div>
      </article>
      <article class="panel template-card blank">
        <h3>Surat kosong</h3>
        <div class="body">
          <p class="excerpt">Mulai dari lembar kosong dengan kop surat UISI. Judul surat mengikuti kategori kode arsip.</p>
          <div class="actions"><RouterLink class="btn" to="/buat/kosong">Mulai dari kosong</RouterLink></div>
        </div>
      </article>
    </section>
  </div>
</template>

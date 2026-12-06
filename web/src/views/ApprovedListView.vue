<script setup lang="ts">
// Kepala Kemahasiswaan: approved letters of every division (read-only).
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { api, errorMessage, isUnauthorized } from '../api';
import AppIcon from '../components/AppIcon.vue';
import PageHead from '../components/PageHead.vue';
import { fmtDate, initials, relTime } from '../lib/format';
import type { Division, LetterDocument } from '../lib/types';

type ApprovedDocument = LetterDocument & { approved_at: string; approved_by_name: string };

const router = useRouter();
const rows = ref<ApprovedDocument[]>([]);
const divisions = ref<Division[]>([]);
const division = ref<number | ''>('');
const q = ref('');
const loading = ref(true);
const error = ref('');

const shown = computed(() => {
  const term = q.value.trim().toLowerCase();
  return rows.value.filter((d) => !term
    || [d.title, d.archive_number, d.created_by_name, d.approved_by_name, d.category_name].some((v) => (v ?? '').toLowerCase().includes(term)));
});

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const query = division.value ? `&division_id=${division.value}` : '';
    rows.value = (await api<{ data: ApprovedDocument[] }>(`/api/documents/approved?limit=100${query}`)).data;
  } catch (err) {
    if (!isUnauthorized(err)) error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

api<{ data: Division[] }>('/api/divisions').then((r) => { divisions.value = r.data; }).catch(() => {});
watch(division, load, { immediate: true });
const open = (d: ApprovedDocument) => router.push(`/dokumen/${d.id}`);
</script>

<template>
  <PageHead title="Surat yang disahkan" subtitle="Semua surat yang sudah disetujui Kepala Divisi, dari seluruh divisi." />
  <div class="content">
    <section class="card">
      <div class="card-head">
        <div><h2>Surat disahkan</h2><p>Hanya dapat dibaca. Persetujuan tetap dilakukan oleh Kepala Divisi masing-masing.</p></div>
        <div class="tools">
          <select v-model="division" class="select filter-select" aria-label="Filter divisi">
            <option value="">Semua divisi</option>
            <option v-for="d in divisions" :key="d.id" :value="d.id">{{ d.name }} ({{ d.code }})</option>
          </select>
          <div class="input search"><AppIcon name="search" /><input v-model="q" type="search" placeholder="Cari perihal, nomor, atau nama" aria-label="Cari"></div>
        </div>
      </div>
      <div v-if="loading" class="state"><div class="skeleton" style="width:60%" /><div class="skeleton" style="width:40%" /></div>
      <div v-else-if="error" class="state error">
        <div class="ic"><AppIcon name="x" /></div>
        <h3>Gagal memuat surat</h3>
        <p>{{ error }}</p>
        <button class="btn btn-primary" type="button" @click="load"><AppIcon name="arrow" />Muat ulang</button>
      </div>
      <div v-else-if="!rows.length" class="state">
        <div class="ic"><AppIcon name="inbox" /></div>
        <h3>Belum ada surat yang disahkan</h3>
        <p>Surat yang disetujui Kepala Divisi akan muncul di sini.</p>
      </div>
      <div v-else-if="!shown.length" class="state">
        <div class="ic"><AppIcon name="search" /></div>
        <h3>Tidak ada hasil</h3>
        <p>Tidak ada surat yang cocok dengan pencarian Anda.</p>
      </div>
      <div v-else class="table-wrap">
        <table>
          <thead><tr><th>Nomor Surat</th><th>Perihal</th><th>Divisi</th><th>Pembuat</th><th>Disahkan</th></tr></thead>
          <tbody>
            <tr v-for="d in shown" :key="d.id" tabindex="0" @click="open(d)" @keydown.enter="open(d)">
              <td class="doc-no">{{ d.archive_number }}</td>
              <td class="doc-title"><strong>{{ d.title }}</strong><span>{{ d.category_name }}</span></td>
              <td>{{ d.division_name }}<div class="sub">{{ d.division_code }}</div></td>
              <td><div class="person"><span class="avatar soft">{{ initials(d.created_by_name) }}</span><div>{{ d.created_by_name }}</div></div></td>
              <td>{{ fmtDate(d.approved_at) }}<div class="sub">{{ d.approved_by_name }} · {{ relTime(d.approved_at) }}</div></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="card-foot"><span>{{ loading ? 'Memuat…' : error ? 'Data belum tersedia' : `Menampilkan ${shown.length} dari ${rows.length} surat` }}</span></div>
    </section>
  </div>
</template>

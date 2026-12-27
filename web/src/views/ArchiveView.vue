<script setup lang="ts">
// FR-08: approved letters the division may open, searched on the server by number or subject,
// category and approval date. The filters live in the URL, so going back from a letter keeps them.
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, errorMessage, isUnauthorized } from '../api';
import AppIcon from '../components/AppIcon.vue';
import PageHead from '../components/PageHead.vue';
import { fmtDate, initials } from '../lib/format';
import type { Category, LetterDocument } from '../lib/types';
import { useSession } from '../stores/session';

type ArchivedDocument = LetterDocument & { approved_at: string; approved_by_name: string };

const PAGE = 50;
const user = useSession().user!;
const route = useRoute();
const router = useRouter();

const fromUrl = (key: string) => (typeof route.query[key] === 'string' ? route.query[key] : '');
const filters = reactive({
  q: fromUrl('q'), category_id: fromUrl('category_id'), date_from: fromUrl('date_from'), date_to: fromUrl('date_to'),
});
const active = computed(() => Object.fromEntries(
  Object.entries(filters).map(([k, v]) => [k, String(v).trim()]).filter(([, v]) => v),
) as Record<string, string>);
const filtered = computed(() => Object.keys(active.value).length > 0);

const rows = ref<ArchivedDocument[]>([]);
const total = ref(0);
const categories = ref<Category[]>([]);
const loading = ref(true);
const loadingMore = ref(false);
const error = ref('');
let request = 0; // only the answer to the latest request is shown

async function load(more = false) {
  const current = ++request;
  loading.value = !more;
  loadingMore.value = more;
  error.value = '';
  try {
    const query = new URLSearchParams({ ...active.value, limit: String(PAGE), offset: String(more ? rows.value.length : 0) });
    const res = await api<{ data: ArchivedDocument[]; total: number }>(`/api/documents/archive?${query}`);
    if (current !== request) return;
    rows.value = more ? [...rows.value, ...res.data] : res.data;
    total.value = res.total;
  } catch (err) {
    if (current === request && !isUnauthorized(err)) error.value = errorMessage(err);
  } finally {
    if (current === request) loading.value = loadingMore.value = false;
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
watch(filters, () => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    router.replace({ path: '/arsip', query: active.value });
    load();
  }, 300);
});
onBeforeUnmount(() => clearTimeout(timer));

const reset = () => Object.assign(filters, { q: '', category_id: '', date_from: '', date_to: '' });
const open = (d: ArchivedDocument) => router.push(`/dokumen/${d.id}`);

api<{ data: Category[] }>('/api/categories').then((r) => { categories.value = r.data; }).catch(() => {});
load();
</script>

<template>
  <PageHead title="Arsip surat" :subtitle="`Surat yang sudah selesai disetujui dan dapat diakses Divisi ${user.division_name}.`" />
  <div class="content">
    <section class="card">
      <div class="card-head">
        <div><h2>Surat selesai</h2><p>Surat divisi Anda dan KORIN yang diterima dari divisi lain.</p></div>
        <div class="tools">
          <div class="input search"><AppIcon name="search" /><input v-model="filters.q" type="search" maxlength="255" placeholder="Cari nomor atau perihal" aria-label="Cari nomor atau perihal"></div>
          <select v-model="filters.category_id" class="select filter-select" aria-label="Filter kategori">
            <option value="">Semua kategori</option>
            <option v-for="c in categories" :key="c.id" :value="String(c.id)">{{ c.name }}</option>
          </select>
          <label class="date-filter">Disetujui dari<input v-model="filters.date_from" class="text-input" type="date" :max="filters.date_to || undefined"></label>
          <label class="date-filter">sampai<input v-model="filters.date_to" class="text-input" type="date" :min="filters.date_from || undefined"></label>
          <button v-if="filtered" type="button" class="btn btn-sm" @click="reset"><AppIcon name="x" />Hapus filter</button>
        </div>
      </div>
      <div v-if="loading" class="state"><div class="skeleton" style="width:60%" /><div class="skeleton" style="width:40%" /></div>
      <div v-else-if="error" class="state error">
        <div class="ic"><AppIcon name="x" /></div>
        <h3>Gagal memuat arsip</h3>
        <p>{{ error }}</p>
        <button class="btn btn-primary" type="button" @click="load()"><AppIcon name="arrow" />Muat ulang</button>
      </div>
      <div v-else-if="!rows.length && filtered" class="state">
        <div class="ic"><AppIcon name="search" /></div>
        <h3>Arsip tidak ditemukan sesuai filter pencarian</h3>
      </div>
      <div v-else-if="!rows.length" class="state">
        <div class="ic"><AppIcon name="archive" /></div>
        <h3>Belum ada surat di arsip</h3>
        <p>Surat yang disetujui Kepala Divisi akan tersimpan di sini.</p>
      </div>
      <div v-else class="table-wrap">
        <table>
          <thead><tr><th>Nomor Surat</th><th>Perihal</th><th>Divisi</th><th>Pembuat</th><th>Disetujui</th></tr></thead>
          <tbody>
            <tr v-for="d in rows" :key="d.id" tabindex="0" @click="open(d)" @keydown.enter="open(d)">
              <td class="doc-no">{{ d.archive_number }}</td>
              <td class="doc-title"><strong>{{ d.title }}</strong><span>{{ d.category_name }}</span></td>
              <td>{{ d.division_name }}<div class="sub">{{ d.division_id === user.division_id ? 'Surat divisi Anda' : 'KORIN diterima' }}</div></td>
              <td><div class="person"><span class="avatar soft">{{ initials(d.created_by_name) }}</span><div>{{ d.created_by_name }}</div></div></td>
              <td>{{ fmtDate(d.approved_at) }}<div class="sub">{{ d.approved_by_name }}</div></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="card-foot">
        <span>{{ loading ? 'Memuat…' : error ? 'Data belum tersedia' : `Menampilkan ${rows.length} dari ${total} surat` }}</span>
        <button v-if="!loading && !error && rows.length < total" type="button" class="btn btn-sm" :disabled="loadingMore" @click="load(true)">Muat lebih banyak</button>
      </div>
    </section>
  </div>
</template>

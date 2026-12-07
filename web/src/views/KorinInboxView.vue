<script setup lang="ts">
// FR-11: letters other divisions sent to the user's division.
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { api, errorMessage, isUnauthorized } from '../api';
import AppIcon from '../components/AppIcon.vue';
import PageHead from '../components/PageHead.vue';
import { fmtDate, relTime } from '../lib/format';
import type { KorinInboxItem } from '../lib/types';
import { useSession } from '../stores/session';

const user = useSession().user!;
const router = useRouter();
const rows = ref<KorinInboxItem[]>([]);
const loading = ref(true);
const error = ref('');
const q = ref('');

const shown = computed(() => {
  const term = q.value.trim().toLowerCase();
  return rows.value.filter((r) => !term
    || [r.title, r.archive_number, r.sender_division_name, r.sent_by_name].some((v) => (v ?? '').toLowerCase().includes(term)));
});

async function load() {
  loading.value = true;
  error.value = '';
  try {
    rows.value = (await api<{ data: KorinInboxItem[] }>('/api/korin/inbox?limit=100')).data;
  } catch (err) {
    if (!isUnauthorized(err)) error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

const open = (r: KorinInboxItem) => router.push(`/dokumen/${r.id}`);
load();
</script>

<template>
  <PageHead title="Kotak Masuk KORIN" :subtitle="`Surat dari divisi lain untuk Divisi ${user.division_name}.`" />
  <div class="content">
    <section class="card">
      <div class="card-head">
        <div><h2>Surat masuk</h2><p>Surat yang sudah disetujui dan dikirim ke divisi Anda.</p></div>
        <div class="tools">
          <div class="input search"><AppIcon name="search" /><input v-model="q" type="search" placeholder="Cari perihal, nomor, atau divisi pengirim" aria-label="Cari"></div>
        </div>
      </div>
      <div v-if="loading" class="state"><div class="skeleton" style="width:60%" /><div class="skeleton" style="width:40%" /></div>
      <div v-else-if="error" class="state error">
        <div class="ic"><AppIcon name="x" /></div>
        <h3>Gagal memuat Kotak Masuk KORIN</h3>
        <p>{{ error }}</p>
        <button class="btn btn-primary" type="button" @click="load"><AppIcon name="arrow" />Muat Ulang</button>
      </div>
      <div v-else-if="!rows.length" class="state">
        <div class="ic"><AppIcon name="inbox" /></div>
        <h3>Belum ada KORIN masuk</h3>
        <p>Surat yang dikirim divisi lain ke Divisi {{ user.division_name }} akan muncul di sini.</p>
      </div>
      <div v-else-if="!shown.length" class="state">
        <div class="ic"><AppIcon name="search" /></div>
        <h3>Tidak ada hasil</h3>
        <p>Tidak ada surat yang cocok dengan pencarian Anda.</p>
      </div>
      <div v-else class="table-wrap">
        <table>
          <thead><tr><th>Nomor Surat</th><th>Perihal</th><th>Dari</th><th>Catatan disposisi</th><th>Diterima</th></tr></thead>
          <tbody>
            <tr v-for="r in shown" :key="r.routing_id" tabindex="0" :class="{ unread: !r.read_at }" @click="open(r)" @keydown.enter="open(r)">
              <td class="doc-no">{{ r.archive_number }}</td>
              <td class="doc-title">
                <strong><span v-if="!r.read_at" class="dot-new" aria-label="Belum dibuka" />{{ r.title }}</strong>
                <span>{{ r.category_name }}</span>
              </td>
              <td>Divisi {{ r.sender_division_name }}<div class="sub">{{ r.sent_by_name }}</div></td>
              <td><template v-if="r.note">{{ r.note }}</template><span v-else class="sub">—</span></td>
              <td>{{ fmtDate(r.sent_at) }}<div class="sub">{{ relTime(r.sent_at) }}</div></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="card-foot"><span>{{ loading ? 'Memuat…' : error ? 'Data belum tersedia' : `Menampilkan ${shown.length} dari ${rows.length} surat` }}</span></div>
    </section>
  </div>
</template>

<script setup lang="ts">
// "queue": HEAD's approval queue; "mine": the user's own letters; "division": whole workspace (FR-10).
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { api, errorMessage, isUnauthorized } from '../api';
import AppIcon from '../components/AppIcon.vue';
import PageHead from '../components/PageHead.vue';
import StatusPill from '../components/StatusPill.vue';
import { fmtDate, hoursSince, initials, isToday, parseDate, relTime } from '../lib/format';
import type { LetterDocument } from '../lib/types';
import { useSession } from '../stores/session';

const props = defineProps<{ mode: 'queue' | 'mine' | 'division' }>();
const user = useSession().user!;
const router = useRouter();

const cfg = {
  queue: {
    title: 'Dokumen menunggu tinjauan Anda',
    listTitle: 'Daftar dokumen menunggu tinjauan',
    listSub: `Divisi ${user.division_name} · Hanya dokumen menunggu persetujuan.`,
    emptyTitle: 'Tidak ada antrean surat yang perlu diproses saat ini',
    emptyText: 'Surat dari staf divisi Anda yang diajukan untuk persetujuan akan muncul di sini.',
  },
  mine: {
    title: 'Surat dan draf saya',
    listTitle: 'Pengajuan surat saya',
    listSub: `Hanya surat milik ${user.name} di Divisi ${user.division_name}.`,
    emptyTitle: 'Belum ada surat',
    emptyText: 'Surat dan draf yang Anda buat akan muncul di sini. Mulai dengan membuat dokumen baru.',
  },
  division: {
    title: 'Dokumen divisi',
    listTitle: `Workspace ${user.division_name}`,
    listSub: 'Semua surat divisi Anda. Draf hanya terlihat oleh pembuatnya.',
    emptyTitle: 'Belum ada dokumen di divisi ini',
    emptyText: 'Dokumen yang dibuat oleh anggota divisi akan muncul di sini.',
  },
}[props.mode];

const tabs: [string, string][] = props.mode === 'division'
  ? [['all', 'Semua'], ['SUBMITTED', 'Menunggu'], ['REVISION_REQUESTED', 'Revisi'], ['APPROVED', 'Disetujui'], ['DRAFT', 'Draf']]
  : [['all', 'Semua'], ['today', 'Masuk hari ini'], ['overdue', 'Lewat 24 jam']];

const docs = ref<LetterDocument[]>([]);
const stats = ref<Record<string, number | string | undefined>>({});
const loading = ref(true);
const error = ref('');
const subtitle = ref('Memuat data…');
const tab = ref('all');
const q = ref('');
const sort = ref(props.mode === 'queue' ? 'oldest' : 'newest');

const dateOf = (d: LetterDocument) => d.submitted_at || d.updated_at;
const overdue = (d: LetterDocument) => d.status === 'SUBMITTED' && hoursSince(d.submitted_at) > 24;
function matchTab(d: LetterDocument, key: string) {
  if (key === 'all') return true;
  if (key === 'today') return isToday(dateOf(d));
  if (key === 'overdue') return overdue(d);
  return d.status === key;
}

const counts = computed(() => Object.fromEntries(tabs.map(([k]) => [k, docs.value.filter((d) => matchTab(d, k)).length])));
const rows = computed(() => {
  const term = q.value.trim().toLowerCase();
  return docs.value
    .filter((d) => matchTab(d, tab.value))
    .filter((d) => !term || d.title.toLowerCase().includes(term) || d.created_by_name.toLowerCase().includes(term)
      || (d.archive_number ?? '').toLowerCase().includes(term))
    .sort((a, b) => ((parseDate(dateOf(a))?.getTime() ?? 0) - (parseDate(dateOf(b))?.getTime() ?? 0)) * (sort.value === 'oldest' ? 1 : -1));
});

const cards = computed(() => [
  { k: 'Menunggu persetujuan', v: stats.value.pending, d: props.mode === 'queue' ? `Divisi ${user.division_name}` : 'surat yang sedang ditinjau' },
  { k: 'Lewat 24 jam', v: stats.value.overdue, d: 'menunggu tindak lanjut', warn: true },
  props.mode === 'mine'
    ? { k: 'Perlu revisi', v: stats.value.revision, d: 'dikembalikan oleh kepala divisi' }
    : { k: 'Masuk hari ini', v: stats.value.today, d: 'diajukan hari ini' },
  { k: 'Selesai diproses', v: stats.value.approved, d: 'sudah bernomor dan disetujui' },
]);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    if (props.mode === 'queue') {
      const [pending, approved] = await Promise.all([
        api<{ data: LetterDocument[] }>('/api/documents?status=SUBMITTED&limit=100'),
        api<{ data: LetterDocument[] }>('/api/documents?status=APPROVED&limit=100'),
      ]);
      docs.value = pending.data;
      stats.value = {
        pending: docs.value.length,
        overdue: docs.value.filter((d) => hoursSince(d.submitted_at) > 24).length,
        today: docs.value.filter((d) => isToday(d.submitted_at)).length,
        approved: approved.data.length >= 100 ? '100+' : approved.data.length,
      };
      subtitle.value = `${docs.value.length} dokumen menunggu persetujuan · Divisi ${user.division_name}.`;
    } else {
      const all = (await api<{ data: LetterDocument[] }>('/api/documents?limit=100')).data;
      docs.value = props.mode === 'mine' ? all.filter((d) => d.created_by === user.id) : all;
      const pending = docs.value.filter((d) => d.status === 'SUBMITTED');
      stats.value = {
        pending: pending.length,
        overdue: pending.filter((d) => hoursSince(d.submitted_at) > 24).length,
        today: docs.value.filter((d) => isToday(d.submitted_at)).length,
        revision: docs.value.filter((d) => d.status === 'REVISION_REQUESTED').length,
        approved: docs.value.filter((d) => d.status === 'APPROVED').length,
      };
      subtitle.value = props.mode === 'mine'
        ? `Buat surat di Divisi ${user.division_name}, simpan draf, lalu ajukan ke Kepala Divisi.`
        : `${docs.value.length} dokumen di workspace Divisi ${user.division_name}.`;
    }
  } catch (err) {
    if (isUnauthorized(err)) return;
    error.value = errorMessage(err);
    subtitle.value = 'Data belum dapat ditampilkan. Silakan muat ulang.';
    stats.value = {};
  } finally {
    loading.value = false;
  }
}

const open = (d: LetterDocument) => router.push(`/dokumen/${d.id}`);
load();
</script>

<template>
  <PageHead :title="cfg.title" :subtitle="subtitle">
    <RouterLink class="btn btn-primary" to="/buat"><AppIcon name="plus" />Buat Dokumen Baru</RouterLink>
  </PageHead>
  <div class="content">
    <div v-if="error" class="alert" role="alert">
      <AppIcon name="x" /><div><strong>Terjadi kesalahan saat memuat data dari server</strong><span> {{ error }}</span></div>
    </div>
    <section class="stats">
      <template v-if="loading">
        <div v-for="i in 4" :key="i" class="stat">
          <div class="skeleton" style="width:60%" /><div class="skeleton" style="width:30%;height:28px;margin:10px 0" /><div class="skeleton" style="width:70%" />
        </div>
      </template>
      <div v-for="c in cards" v-else :key="c.k" class="stat">
        <div class="k"><AppIcon v-if="c.warn" name="clock" />{{ c.k }}</div>
        <div class="v" :class="{ 'alert-v': c.warn && c.v }">{{ c.v ?? '—' }}</div>
        <div class="d">{{ c.d }}</div>
      </div>
    </section>
    <section class="card">
      <div class="card-head">
        <div><h2>{{ cfg.listTitle }}</h2><p>{{ cfg.listSub }}</p></div>
        <div class="tools">
          <div class="tabs" role="tablist">
            <button v-for="[k, l] in tabs" :key="k" type="button" role="tab" :class="{ on: tab === k }" :aria-selected="tab === k" @click="tab = k">
              {{ l }} <span>{{ loading || error ? '—' : counts[k] }}</span>
            </button>
          </div>
          <div class="input search"><AppIcon name="search" /><input v-model="q" type="search" placeholder="Cari judul atau pembuat surat" aria-label="Cari"></div>
          <label class="sort">Urutkan
            <select v-model="sort" class="select"><option value="newest">Terbaru</option><option value="oldest">Terlama dulu</option></select>
          </label>
        </div>
      </div>
      <div v-if="loading" class="state"><div class="skeleton" style="width:60%" /><div class="skeleton" style="width:40%" /></div>
      <div v-else-if="error" class="state error">
        <div class="ic"><AppIcon name="x" /></div>
        <h3>Gagal memuat dokumen</h3>
        <p>Kami belum dapat mengambil data dari server. Silakan muat ulang untuk mencoba kembali.</p>
        <button class="btn btn-primary" type="button" @click="load"><AppIcon name="arrow" />Muat ulang</button>
      </div>
      <div v-else-if="!docs.length" class="state">
        <div class="ic"><AppIcon name="inbox" /></div>
        <h3>{{ cfg.emptyTitle }}</h3>
        <p>{{ cfg.emptyText }}</p>
        <span v-if="mode === 'queue'" class="pill ok-chip">Antrean persetujuan kosong</span>
        <RouterLink v-else class="btn btn-primary" to="/buat"><AppIcon name="plus" />Buat Dokumen Baru</RouterLink>
      </div>
      <div v-else-if="!rows.length" class="state">
        <div class="ic"><AppIcon name="search" /></div>
        <h3>Tidak ada hasil</h3>
        <p>Tidak ada dokumen yang cocok dengan filter atau pencarian Anda.</p>
      </div>
      <div v-else class="table-wrap">
        <table>
          <thead><tr><th>Nomor Surat</th><th>Judul/Perihal</th><th>Pembuat</th><th>Tanggal Pengajuan</th><th>Status</th></tr></thead>
          <tbody>
            <tr v-for="d in rows" :key="d.id" tabindex="0" @click="open(d)" @keydown.enter="open(d)">
              <td class="doc-no" :class="{ pending: !d.archive_number }">{{ d.archive_number ?? 'Belum diberikan' }}</td>
              <td class="doc-title"><strong>{{ d.title }}</strong><span>{{ d.category_name }}</span></td>
              <td>
                <div class="person">
                  <span class="avatar soft">{{ initials(d.created_by_name) }}</span>
                  <div>{{ d.created_by_name }}<div class="sub">Divisi {{ d.division_name }}</div></div>
                </div>
              </td>
              <td>
                <template v-if="d.submitted_at">{{ fmtDate(d.submitted_at) }}<div class="sub">{{ relTime(d.submitted_at) }}</div></template>
                <span v-else class="sub">Belum diajukan</span>
              </td>
              <td>
                <StatusPill :status="d.status" />
                <div v-if="overdue(d)" class="overdue"><AppIcon name="clock" />Lewat 24 jam</div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="card-foot">
        <span>{{ loading ? 'Memuat…' : error ? 'Data belum tersedia' : `Menampilkan ${rows.length} dari ${docs.length} dokumen` }}</span>
        <RouterLink v-if="mode !== 'division'" class="link" to="/dokumen">Lihat semua dokumen divisi <AppIcon name="arrowUpRight" /></RouterLink>
      </div>
    </section>
  </div>
</template>

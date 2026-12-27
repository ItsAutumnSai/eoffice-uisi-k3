<script setup lang="ts">
import { computed, ref } from 'vue';
import { api, ApiError, download, errorMessage, isUnauthorized } from '../api';
import AppIcon from '../components/AppIcon.vue';
import KorinPanel from '../components/KorinPanel.vue';
import LetterPaper from '../components/LetterPaper.vue';
import PageHead from '../components/PageHead.vue';
import StatusPill from '../components/StatusPill.vue';
import StatusTimeline from '../components/StatusTimeline.vue';
import { ACTION_LABEL, CANCELLABLE, EDITABLE, STATUS_LABEL, fmtDate, isOversight } from '../lib/format';
import type { DocumentLog, LetterDocument } from '../lib/types';
import { useSession } from '../stores/session';
import { useUi } from '../stores/ui';

const props = defineProps<{ id: number }>();
const user = useSession().user!;
const ui = useUi();

const doc = ref<LetterDocument>();
const loadError = ref<{ status: number; message: string }>();
const logs = ref<DocumentLog[]>();
const historyLoading = ref(false);
const historyError = ref('');
const note = ref('');
const noteInput = ref<HTMLTextAreaElement>();
const busy = ref(false);

const isHead = computed(() => !!doc.value && user.role === 'HEAD' && doc.value.division_id === user.division_id);
const received = computed(() => !!doc.value && doc.value.division_id !== user.division_id); // opened through a KORIN grant
const isAuthor = computed(() => doc.value?.created_by === user.id);
const reviewing = computed(() => isHead.value && doc.value?.status === 'SUBMITTED');
const editable = computed(() => !!doc.value && EDITABLE.includes(doc.value.status));
const cancellable = computed(() => !!doc.value && CANCELLABLE.includes(doc.value.status));
const oversight = isOversight(user);
// The other division that receives the letter as KORIN on approval, if the author chose one.
const destination = computed(() => (doc.value && doc.value.recipient_division_id !== doc.value.division_id ? doc.value.recipient_division_name : null));
// The page before this one, so returning to the archive keeps its filters.
const previous: unknown = window.history.state?.back;
const backTo = computed(() => {
  if (typeof previous === 'string' && previous.startsWith('/arsip')) return previous;
  if (oversight) return doc.value?.processed_at ? '/disahkan/riwayat' : '/disahkan';
  if (received.value) return '/korin';
  return isHead.value ? '/' : '/dokumen';
});

// The latest revision request or rejection, shown above the letter while it applies.
const lastNote = computed(() => {
  if (!doc.value || !['REVISION_REQUESTED', 'REJECTED'].includes(doc.value.status)) return null;
  return [...(logs.value ?? [])].reverse().find((l) => l.note && ['REQUEST_REVISION', 'REJECT'].includes(l.action_type)) ?? null;
});

async function load() {
  try {
    doc.value = (await api<{ data: LetterDocument }>(`/api/documents/${props.id}`)).data;
    document.title = `${doc.value.title} · E-Office UISI`;
    ui.crumb = reviewing.value ? 'Review dan Persetujuan' : 'Detail Dokumen';
    loadHistory();
  } catch (err) {
    if (isUnauthorized(err)) return;
    loadError.value = { status: err instanceof ApiError ? err.status : 0, message: errorMessage(err) };
  }
}

// FR-07: the history loads on its own, so a failure here does not hide the letter.
async function loadHistory() {
  historyLoading.value = true;
  historyError.value = '';
  try {
    logs.value = (await api<{ data: DocumentLog[] }>(`/api/documents/${props.id}/history`)).data;
  } catch (err) {
    if (!isUnauthorized(err)) historyError.value = errorMessage(err);
  } finally {
    historyLoading.value = false;
  }
}

// Kepala Kemahasiswaan: mark the forwarded letter as processed (it moves to the history) or back.
async function setProcessed(processed: boolean) {
  busy.value = true;
  try {
    const { data } = await api<{ data: LetterDocument }>(`/api/documents/${props.id}/processed`, {
      method: processed ? 'POST' : 'DELETE', body: processed ? { note: note.value.trim() || null } : {},
    });
    doc.value = data;
    note.value = '';
    ui.notify(processed ? 'Surat ditandai sudah diproses dan dipindahkan ke riwayat.' : 'Surat dikembalikan ke Surat Masuk.');
    ui.refreshBadges();
    loadHistory();
  } catch (err) {
    ui.notify(errorMessage(err), 'error');
  } finally {
    busy.value = false;
  }
}

// FR-08: the signed official PDF.
async function downloadPdf() {
  busy.value = true;
  try {
    await download(`/api/documents/${props.id}/pdf`);
  } catch (err) {
    if (isUnauthorized(err)) return;
    ui.notify(errorMessage(err), 'error');
    if (err instanceof ApiError && err.status === 404 && doc.value) doc.value.pdf_available = false;
  } finally {
    busy.value = false;
  }
}

type Action = 'approve' | 'request-revision' | 'reject' | 'cancel' | 'submit';

async function act(action: Action) {
  const text = note.value.trim();
  if ((action === 'request-revision' || action === 'reject') && !text) {
    ui.notify('Isi catatan review terlebih dahulu.', 'error');
    noteInput.value?.focus();
    return;
  }
  if (action === 'cancel' && !confirm('Batalkan dokumen ini? Nomor surat (jika ada) akan dikembalikan ke pool.')) return;
  if (action === 'reject' && !confirm('Tolak dokumen ini? Nomor surat akan dikembalikan ke pool.')) return;
  busy.value = true;
  try {
    const body = action === 'request-revision' || action === 'reject' ? { note: text } : {};
    const { data } = await api<{ data: LetterDocument }>(`/api/documents/${props.id}/${action}`, { method: 'POST', body });
    ui.notify({
      approve: `Dokumen disetujui. Nomor ${data.archive_number} telah final.${destination.value ? ` Surat dikirim ke Divisi ${destination.value}.` : ''}`,
      'request-revision': 'Dokumen dikembalikan untuk revisi.',
      reject: 'Dokumen ditolak.',
      cancel: 'Dokumen dibatalkan.',
      submit: `Dokumen diajukan dengan nomor ${data.archive_number}.`,
    }[action]);
    note.value = '';
    doc.value = data;
    ui.crumb = reviewing.value ? 'Review dan Persetujuan' : 'Detail Dokumen';
    ui.refreshBadges();
    loadHistory();
  } catch (err) {
    ui.notify(errorMessage(err), 'error');
  } finally {
    busy.value = false;
  }
}

load();
</script>

<template>
  <div v-if="loadError" class="content">
    <div class="card">
      <div class="state error">
        <div class="ic"><AppIcon name="x" /></div>
        <h3>{{ ({ 403: 'Akses Ditolak', 404: 'Dokumen tidak ditemukan' } as Record<number, string>)[loadError.status] ?? 'Gagal memuat dokumen' }}</h3>
        <p>{{ loadError.status === 404 ? 'Dokumen dengan nomor ID ini tidak ada.' : loadError.message }}</p>
        <RouterLink class="btn" to="/"><AppIcon name="arrowLeft" />Kembali ke beranda</RouterLink>
      </div>
    </div>
  </div>
  <div v-else-if="!doc" class="content"><div class="card"><div class="state"><div class="skeleton" style="width:50%" /></div></div></div>
  <template v-else>
    <PageHead
      :title="reviewing ? 'Review dan Persetujuan' : doc.title"
      :subtitle="reviewing ? 'Tinjau isi surat, lalu setujui atau kembalikan untuk revisi.' : `${STATUS_LABEL[doc.status]} · ${doc.category_name}`"
    />
    <div class="content">
      <div><RouterLink class="btn btn-sm" :to="backTo"><AppIcon name="arrowLeft" />Kembali</RouterLink></div>
      <div v-if="lastNote" class="note-box">
        <strong>{{ ACTION_LABEL[lastNote.action_type] }} oleh {{ lastNote.user_name }}:</strong> {{ lastNote.note }}
      </div>
      <div class="split">
        <section class="card">
          <div class="preview-head">
            <div><strong>Pratinjau dokumen</strong><span class="sub">{{ doc.archive_number ?? 'Belum bernomor' }} · {{ doc.category_name }}</span></div>
            <span class="chip">A4 · {{ doc.category_name }}</span>
          </div>
          <div class="paper-wrap">
            <LetterPaper
              :title="doc.title" :letter-title="doc.letter_title" :form-code="doc.form_code" :category-name="doc.category_name"
              :status="doc.status" :archive-number="doc.archive_number" :division-name="doc.division_name"
              :recipient-name="doc.recipient_division_name" :attachment="doc.attachment" :submitted-at="doc.submitted_at"
              :signer-name="doc.signer_name" :content="doc.content"
            />
          </div>
        </section>
        <aside class="side-stack">
          <div class="panel">
            <h3>Informasi pengajuan</h3>
            <div class="body">
              <div><StatusPill :status="doc.status" /></div>
              <div class="kv"><div class="k">Nomor surat</div><div class="v">{{ doc.archive_number ?? 'Belum diberikan' }}</div></div>
              <div class="kv"><div class="k">Pembuat</div><div class="v">{{ doc.created_by_name }}</div></div>
              <div class="kv"><div class="k">Divisi pemilik</div><div class="v">{{ doc.division_name }}</div></div>
              <div v-if="doc.recipient_division_name" class="kv"><div class="k">Divisi tujuan</div><div class="v">{{ doc.recipient_division_name }}</div></div>
              <div class="kv"><div class="k">Tanggal pengajuan</div><div class="v">{{ fmtDate(doc.submitted_at) }}</div></div>
              <div v-if="doc.status === 'APPROVED' && !oversight" class="kv">
                <div class="k">Kepala Kemahasiswaan</div>
                <div class="v">{{ doc.processed_at ? `Sudah diproses · ${fmtDate(doc.processed_at)}` : 'Diteruskan, belum diproses' }}</div>
              </div>
            </div>
          </div>
          <div v-if="doc.status === 'APPROVED'" class="panel">
            <h3>PDF resmi</h3>
            <div class="body">
              <button class="btn btn-block" :class="{ 'btn-primary': !oversight }" :disabled="busy || !doc.pdf_available" @click="downloadPdf"><AppIcon name="download" />Unduh PDF resmi</button>
              <p class="hint">{{ doc.pdf_available ? 'Berisi nomor surat dan tanda tangan digital. Setiap unduhan dicatat.' : 'File arsip tidak ditemukan, hubungi Administrator' }}</p>
            </div>
          </div>
          <div v-if="oversight && doc.status === 'APPROVED'" class="panel">
            <h3>Tindak lanjut Kemahasiswaan</h3>
            <div class="body">
              <template v-if="doc.processed_at">
                <div class="kv"><div class="k">Status</div><div class="v"><span class="pill APPROVED">Sudah diproses</span></div></div>
                <div class="kv"><div class="k">Diproses</div><div class="v">{{ fmtDate(doc.processed_at) }} · {{ doc.processed_by_name }}</div></div>
                <button class="btn btn-block" :disabled="busy" @click="setProcessed(false)"><AppIcon name="arrowLeft" />Kembalikan ke Surat Masuk</button>
              </template>
              <template v-else>
                <div class="field">
                  <label for="process-note">Catatan tindak lanjut</label>
                  <textarea id="process-note" v-model="note" class="textarea" maxlength="2000" placeholder="Opsional, mis. sudah diteruskan ke BEM" />
                </div>
                <button class="btn btn-primary btn-block" :disabled="busy" @click="setProcessed(true)"><AppIcon name="check" />Tandai sudah diproses</button>
                <p class="hint">Surat pindah ke Riwayat Diproses dan tetap dapat dibuka. Divisi pemilik melihat tanda ini di riwayat surat.</p>
              </template>
            </div>
          </div>
          <div v-if="reviewing" class="panel">
            <h3>Keputusan persetujuan</h3>
            <div class="body">
              <div class="field">
                <label for="note">Catatan review</label>
                <textarea id="note" ref="noteInput" v-model="note" class="textarea" placeholder="Wajib diisi untuk meminta revisi atau menolak" />
              </div>
              <button v-if="!isAuthor" class="btn btn-primary btn-block" :disabled="busy" @click="act('approve')">Setujui Dokumen</button>
              <button class="btn btn-block" :disabled="busy" @click="act('request-revision')">Kembalikan untuk Revisi</button>
              <button class="btn btn-outline-danger btn-block" :disabled="busy" @click="act('reject')">Tolak Dokumen</button>
              <p class="hint">{{ isAuthor ? 'Anda tidak dapat menyetujui surat yang Anda buat sendiri.' : `Persetujuan mengunci nomor ${doc.archive_number} secara permanen${destination ? `, mengirim surat ke Divisi ${destination},` : ''} dan membuat PDF resmi yang ditandatangani.` }}</p>
            </div>
          </div>
          <div v-if="isAuthor && (editable || cancellable)" class="panel">
            <h3>Tindakan</h3>
            <div class="body">
              <template v-if="editable">
                <RouterLink class="btn btn-block" :to="`/dokumen/${doc.id}/edit`">Edit dokumen</RouterLink>
                <button class="btn btn-primary btn-block" :disabled="busy" @click="act('submit')">
                  {{ doc.status === 'REVISION_REQUESTED' ? 'Ajukan ulang' : 'Ajukan persetujuan' }}
                </button>
              </template>
              <button v-if="cancellable" class="btn btn-outline-danger btn-block" :disabled="busy" @click="act('cancel')">Batalkan dokumen</button>
              <p class="hint">{{ doc.status === 'SUBMITTED' ? 'Membatalkan akan mengembalikan nomor surat ke pool.' : 'Nomor surat diberikan saat dokumen diajukan.' }}</p>
            </div>
          </div>
          <KorinPanel v-if="!oversight" :key="doc.status" :doc="doc" :received="received" @sent="loadHistory" />
          <div class="panel">
            <h3>Riwayat perjalanan surat</h3>
            <div class="body">
              <div v-if="historyLoading && !logs" class="tl-loading" role="status" aria-live="polite"><span class="spinner dark" />Memuat riwayat dokumen…</div>
              <template v-else-if="historyError">
                <div class="tl-error" role="alert"><AppIcon name="alert" /><div><strong>Gagal memuat riwayat dokumen</strong><span>{{ historyError }}</span></div></div>
                <button type="button" class="btn btn-sm" @click="loadHistory"><AppIcon name="arrow" />Muat Ulang</button>
              </template>
              <StatusTimeline v-else-if="logs" :logs="logs" />
            </div>
          </div>
        </aside>
      </div>
    </div>
  </template>
</template>

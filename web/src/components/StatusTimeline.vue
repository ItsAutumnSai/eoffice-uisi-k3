<script setup lang="ts">
// FR-07: vertical status history. Node colours: green approved, yellow waiting for
// approval, red rejected, blue revision.
import { ACTION_LABEL, STATUS_LABEL, fmtDate, roleLabel } from '../lib/format';
import type { DocumentLog, DocumentStatus } from '../lib/types';

defineProps<{ logs: DocumentLog[] }>();

const TONE: Record<DocumentStatus, string> = {
  APPROVED: 'ok', SUBMITTED: 'warn', REJECTED: 'danger', REVISION_REQUESTED: 'info', CANCELLED: 'muted', DRAFT: 'muted',
};
const statusOf = (l: DocumentLog) => (l.status_to ?? l.status_from)!;
// Steps that do not change the status get their own headline.
const HEADLINE: Record<string, string> = {
  SEND_KORIN: 'Terkirim KORIN', PROCESS: 'Diproses Kemahasiswaan', UNPROCESS: 'Belum diproses',
};
const released = (l: DocumentLog) => (['REJECT', 'CANCEL'].includes(l.action_type) && l.archive_number
  ? l.archive_number.replace(/\/REV\.\d+$/, '')
  : null);
</script>

<template>
  <p v-if="!logs.length" class="sub">Belum ada riwayat</p>
  <ol v-else class="timeline">
    <li
      v-for="(l, i) in logs" :key="l.id"
      class="tl-item" :class="[`tone-${TONE[statusOf(l)] ?? 'muted'}`, { current: i === logs.length - 1 }]"
      :aria-current="i === logs.length - 1 ? 'step' : undefined"
    >
      <span class="tl-dot" aria-hidden="true" />
      <div class="tl-body">
        <div class="tl-head">
          <strong>{{ HEADLINE[l.action_type] ?? STATUS_LABEL[statusOf(l)] ?? statusOf(l) }}</strong>
          <span v-if="i === logs.length - 1" class="tl-now">Status terakhir</span>
        </div>
        <div>{{ ACTION_LABEL[l.action_type] ?? l.action_type }}</div>
        <div class="sub">{{ fmtDate(l.created_at) }} WIB</div>
        <div class="sub">{{ l.user_name }} · {{ roleLabel({ role: l.user_role, division_name: l.user_division_name }) }}</div>
        <div v-if="l.note" class="tl-note"><strong>{{ l.action_type === 'REJECT' ? 'Alasan penolakan' : 'Catatan' }}:</strong> {{ l.note }}</div>
        <div v-if="released(l)" class="tl-released">
          Nomor surat {{ released(l) }} telah dilepas dan dapat digunakan kembali oleh surat berikutnya.
        </div>
      </div>
    </li>
  </ol>
</template>

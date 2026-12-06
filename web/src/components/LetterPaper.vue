<script setup lang="ts">
// The letter on the UISI paper template. The body is the sanitized HTML, or the editor
// passed in the #body slot.
import { computed } from 'vue';
import { fmtLongDate, parseDate } from '../lib/format';
import { sanitize } from '../lib/sanitize';
import type { DocumentStatus } from '../lib/types';

const props = defineProps<{
  title?: string;
  categoryName?: string | null;
  status?: DocumentStatus;
  archiveNumber?: string | null;
  divisionName: string;
  recipientName?: string | null;
  submittedAt?: string | null;
  content?: string | null;
  /** Always show the "Kepada" line (editor), even before a recipient is chosen. */
  showRecipient?: boolean;
}>();

const category = computed(() => props.categoryName || 'Surat');
const number = computed(() => props.archiveNumber
  ?? (!props.status || props.status === 'DRAFT' ? 'Belum diberikan — Draf' : 'Belum diberikan'));
const html = computed(() => sanitize(props.content));
</script>

<template>
  <article class="paper">
    <header class="kop">
      <img class="logo-mark" src="/img/logo-uisi.svg" alt="Logo UISI">
      <div>YAYASAN SEMEN INDONESIA<small>Universitas Internasional Semen Indonesia</small></div>
    </header>
    <p class="title">{{ category }}</p>
    <p class="number">Nomor: {{ number }}</p>
    <div class="meta">
      <span>Dari</span><span>:</span><span>Divisi {{ divisionName }}</span>
      <template v-if="showRecipient || recipientName">
        <span>Kepada</span><span>:</span><span>{{ recipientName ? `Divisi ${recipientName}` : '—' }}</span>
      </template>
      <span>Perihal</span><span>:</span><span>{{ title || '—' }}</span>
      <span>Tanggal</span><span>:</span><span>{{ fmtLongDate(parseDate(submittedAt) ?? new Date()) }}</span>
    </div>
    <slot name="body">
      <!-- eslint-disable-next-line vue/no-v-html -- sanitized to a tag allowlist -->
      <div class="letter-body" v-html="html" />
    </slot>
    <p class="foot">UISI · {{ category }}</p>
  </article>
</template>

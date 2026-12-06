<script setup lang="ts">
// A letter on the UISI paper layout (after form FR/04-02, Korespondensi Intern): kop with the
// form code, underlined title and number, the Yang terhormat / Dari / Lampiran / Perihal block,
// the body, and the "Gresik, date" signature. The body is the sanitized HTML, or the editor
// passed in the #body slot.
import { computed } from 'vue';
import { LETTER_CITY, fmtLongDate, parseDate } from '../lib/format';
import { sanitize } from '../lib/sanitize';
import type { DocumentStatus } from '../lib/types';

const props = defineProps<{
  /** Perihal. */
  title?: string;
  letterTitle?: string | null;
  formCode?: string | null;
  /** Used as the title of letters written without a template. */
  categoryName?: string | null;
  status?: DocumentStatus;
  archiveNumber?: string | null;
  /** Shown instead of the number, e.g. in the template editor. */
  numberPlaceholder?: string;
  divisionName: string;
  recipientName?: string | null;
  attachment?: string | null;
  submittedAt?: string | null;
  signerName?: string | null;
  content?: string | null;
}>();

const heading = computed(() => props.letterTitle || props.categoryName || 'Surat');
const number = computed(() => props.archiveNumber ?? props.numberPlaceholder
  ?? (!props.status || props.status === 'DRAFT' ? 'Belum diberikan — Draf' : 'Belum diberikan'));
const html = computed(() => sanitize(props.content));
const date = computed(() => fmtLongDate(parseDate(props.submittedAt) ?? new Date()));
</script>

<template>
  <article class="paper">
    <div v-if="formCode" class="form-code">{{ formCode }}</div>
    <header class="kop">
      <img class="logo-mark" src="/img/logo-uisi.svg" alt="Logo UISI">
      <div>
        <small>YAYASAN SEMEN INDONESIA/SEMEN INDONESIA FOUNDATION</small>
        <strong>UNIVERSITAS INTERNASIONAL SEMEN INDONESIA</strong>
      </div>
    </header>
    <p class="title">{{ heading }}</p>
    <p class="number">Nomor: {{ number }}</p>
    <div class="meta">
      <span>Yang terhormat</span><span>:</span><span>{{ recipientName ? `Kepala ${recipientName}` : '—' }}</span>
      <span>Dari</span><span>:</span><span>Kepala {{ divisionName }}</span>
      <span>Lampiran</span><span>:</span><span>{{ attachment || '-' }}</span>
      <span>Perihal</span><span>:</span><span>{{ title || '—' }}</span>
    </div>
    <slot name="body">
      <!-- eslint-disable-next-line vue/no-v-html -- sanitized to a tag allowlist -->
      <div class="letter-body" v-html="html" />
    </slot>
    <div class="sign">
      <p>{{ LETTER_CITY }}, {{ date }}</p>
      <p class="signer">{{ signerName || `Kepala ${divisionName}` }}</p>
    </div>
  </article>
</template>

<script setup lang="ts">
// FR-04: the bell in the top bar. Reminders lead to the approval queue, decisions to the letter.
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, errorMessage, isUnauthorized } from '../api';
import { STATUS_LABEL, relTime } from '../lib/format';
import type { AppNotification } from '../lib/types';
import { useUi } from '../stores/ui';
import AppIcon from './AppIcon.vue';

const POLL_MS = 60_000;
const route = useRoute();
const router = useRouter();
const ui = useUi();
const root = ref<HTMLElement>();
const open = ref(false);
const items = ref<AppNotification[]>([]);
const unread = ref(0);
const loaded = ref(false);
const error = ref('');

async function load() {
  try {
    const res = await api<{ data: AppNotification[]; unread: number }>('/api/notifications?limit=20');
    items.value = res.data;
    unread.value = res.unread;
    loaded.value = true;
    error.value = '';
  } catch (err) {
    if (!isUnauthorized(err)) error.value = errorMessage(err);
  }
}

const headline = (n: AppNotification) => (n.type === 'PENDING_REMINDER'
  ? 'Surat menunggu keputusan Anda'
  : `Surat Anda ${STATUS_LABEL[n.status].toLowerCase()}`);

async function follow(n: AppNotification) {
  open.value = false;
  if (!n.read_at) {
    try {
      await api(`/api/notifications/${n.id}/read`, { method: 'POST', body: {} });
    } catch { /* it stays unread; opening the letter matters more */ }
  }
  await router.push(n.type === 'PENDING_REMINDER' ? '/' : `/dokumen/${n.document_id}`);
  load();
}

async function readAll() {
  try {
    await api('/api/notifications/read-all', { method: 'POST', body: {} });
    await load();
  } catch (err) {
    if (!isUnauthorized(err)) ui.notify(errorMessage(err), 'error');
  }
}

function toggle() {
  open.value = !open.value;
  if (open.value) load();
}
const onOutside = (e: MouseEvent) => {
  if (!root.value?.contains(e.target as Node)) open.value = false;
};

let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  document.addEventListener('click', onOutside);
  timer = setInterval(load, POLL_MS);
});
onBeforeUnmount(() => {
  document.removeEventListener('click', onOutside);
  clearInterval(timer);
});
watch(() => [route.path, ui.badgeVersion], load, { immediate: true });
</script>

<template>
  <div ref="root" class="bell" @keydown.esc="open = false">
    <button
      type="button" class="btn btn-ghost bell-btn" :aria-expanded="open"
      :aria-label="unread ? `Notifikasi, ${unread} belum dibaca` : 'Notifikasi'" @click="toggle"
    >
      <AppIcon name="bell" /><span v-if="unread" class="bell-count">{{ unread > 99 ? '99+' : unread }}</span>
    </button>
    <section v-if="open" class="bell-panel" aria-label="Notifikasi">
      <header>
        <strong>Notifikasi</strong>
        <button v-if="unread" type="button" class="bell-all" @click="readAll">Tandai semua dibaca</button>
      </header>
      <p v-if="error" class="bell-empty" role="alert">{{ error }}</p>
      <p v-else-if="!loaded" class="bell-empty">Memuat…</p>
      <p v-else-if="!items.length" class="bell-empty">Belum ada notifikasi</p>
      <ul v-else>
        <li v-for="n in items" :key="n.id">
          <button type="button" :class="{ unread: !n.read_at }" @click="follow(n)">
            <strong><span v-if="!n.read_at" class="dot-new" />{{ headline(n) }}</strong>
            <span>{{ n.title }}</span>
            <span v-if="n.archive_number" class="sub">{{ n.archive_number }}</span>
            <span class="sub">{{ n.type === 'PENDING_REMINDER' ? `Diajukan ${relTime(n.submitted_at)} · Buka antrean persetujuan` : `${relTime(n.created_at)} · Lihat surat` }}</span>
          </button>
        </li>
      </ul>
    </section>
  </div>
</template>

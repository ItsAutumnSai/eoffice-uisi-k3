<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api';
import { ROLE_LABEL, initials, roleLabel } from '../lib/format';
import type { IconName } from '../lib/icons';
import type { LetterDocument } from '../lib/types';
import { useSession } from '../stores/session';
import { useUi } from '../stores/ui';
import AppIcon from './AppIcon.vue';

const session = useSession();
const ui = useUi();
const route = useRoute();
const router = useRouter();
const user = computed(() => session.user!);
const navOpen = ref(false);
const badge = ref(0);
const korinBadge = ref(0);

interface NavItem { to: string; icon: IconName; label: string; key: string; badge?: () => number }
const oversight = computed(() => user.value.role === 'STUDENT_AFFAIRS_HEAD');
const nav = computed<NavItem[]>(() => [
  { to: '/buat', icon: 'filePlus', label: 'Buat Dokumen Baru', key: 'buat' },
  ...(oversight.value
    ? [
      { to: '/disahkan', icon: 'shield' as const, label: 'Surat Disahkan', key: 'disahkan' },
      { to: '/surat-saya', icon: 'grid' as const, label: 'Surat Saya', key: 'mine', badge: () => badge.value },
    ]
    : [{ to: '/', icon: 'grid' as const, label: user.value.role === 'HEAD' ? 'Beranda' : 'Surat Saya', key: 'home', badge: () => badge.value }]),
  { to: '/dokumen', icon: 'folder', label: 'Dokumen Divisi', key: 'dokumen' },
  { to: '/korin', icon: 'inbox', label: 'Kotak Masuk KORIN', key: 'korin', badge: () => korinBadge.value },
  ...(user.value.is_admin ? [{ to: '/admin', icon: 'shield' as const, label: 'Admin', key: 'admin' }] : []),
]);

const crumb = computed(() => ui.crumb || (user.value.role === 'HEAD' ? 'Beranda' : 'Surat Saya'));
const count = (n: number) => (n >= 100 ? '99+' : String(n));

// HEAD: letters waiting for approval. Staff: own letters sent back for revision.
async function loadBadges() {
  try {
    const status = user.value.role === 'HEAD' ? 'SUBMITTED' : 'REVISION_REQUESTED';
    const { data } = await api<{ data: LetterDocument[] }>(`/api/documents?status=${status}&limit=100`);
    badge.value = user.value.role === 'HEAD' ? data.length : data.filter((d) => d.created_by === user.value.id).length;
  } catch { /* badges are optional */ }
  try {
    // FR-11: unread letters in the division's KORIN inbox.
    korinBadge.value = (await api<{ unread: number }>('/api/korin/inbox?limit=1')).unread;
  } catch { /* badges are optional */ }
}

watch(() => [route.fullPath, ui.badgeVersion], () => {
  navOpen.value = false;
  loadBadges();
}, { immediate: true });

function logout() {
  session.clear();
  router.push('/login');
}
</script>

<template>
  <div class="shell" :class="{ 'nav-open': navOpen }">
    <aside class="sidebar" aria-label="Navigasi">
      <div class="logo">
        <img class="logo-mark" src="/img/logo-uisi.svg" alt="Logo UISI">
        <div class="logo-text"><strong>E-Office UISI</strong><span>Workspace &amp; Workflow</span></div>
      </div>
      <div class="side-block">
        <div class="division-card"><strong>{{ user.division_name }}</strong><span>{{ roleLabel(user) }}</span></div>
        <label class="label" for="active-division">Divisi aktif</label>
        <select id="active-division" class="select" disabled>
          <option>{{ user.division_name }} ({{ user.division_code }})</option>
        </select>
        <p class="hint">Akun ini hanya mengakses workspace divisinya sendiri.</p>
      </div>
      <div class="menu-label">Menu</div>
      <nav class="nav">
        <RouterLink v-for="n in nav" :key="n.key" :to="n.to" :class="{ active: route.meta.nav === n.key }">
          <AppIcon :name="n.icon" /><span>{{ n.label }}</span>
          <span v-if="n.badge && n.badge() > 0" class="badge">{{ count(n.badge()) }}</span>
        </RouterLink>
      </nav>
      <div class="side-foot">
        <button type="button" @click="logout"><AppIcon name="logout" /><span>Keluar</span></button>
      </div>
    </aside>
    <div class="main">
      <header class="topbar">
        <div class="crumbs">
          <button class="btn btn-ghost menu-btn" type="button" aria-label="Buka menu" @click="navOpen = !navOpen"><AppIcon name="menu" /></button>
          <span>Divisi {{ user.division_name }}</span><span>/</span><strong>{{ crumb }}</strong>
        </div>
        <div class="user">
          <span class="avatar">{{ initials(user.name) }}</span>
          <div>
            <strong>{{ user.name }}</strong>
            <span class="user-email">{{ user.email }}</span>
            <span>{{ ROLE_LABEL[user.role] ?? user.role }} · Divisi {{ user.division_name }}</span>
          </div>
        </div>
      </header>
      <RouterView :key="route.meta.editor ? 'editor' : route.fullPath" />
    </div>
  </div>
</template>

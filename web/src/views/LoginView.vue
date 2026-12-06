<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, errorMessage } from '../api';
import AppIcon from '../components/AppIcon.vue';
import { GOOGLE_LOGO } from '../lib/icons';
import type { Session } from '../lib/types';
import { useSession } from '../stores/session';

const session = useSession();
const router = useRouter();
const route = useRoute();

const email = ref('');
const password = ref('');
const remember = ref(true);
const reveal = ref(false);
const busy = ref(false);
const redirecting = ref(false);
// The Google sign-in return page passes its error along in history state.
const error = ref<string>(typeof history.state?.ssoError === 'string' ? history.state.ssoError : '');
const emailInput = ref<HTMLInputElement>();

document.title = 'Masuk · E-Office UISI';
onMounted(() => nextTick(() => emailInput.value?.focus()));

async function submit() {
  if (!email.value.trim() || !password.value) {
    error.value = 'Email dan kata sandi wajib diisi.';
    return;
  }
  busy.value = true;
  try {
    const result = await api<Session>('/api/auth/login', {
      method: 'POST', body: { email: email.value.trim(), password: password.value },
    });
    session.set(result, remember.value);
    router.push(typeof route.query.next === 'string' ? route.query.next : '/');
  } catch (err) {
    error.value = errorMessage(err);
    busy.value = false;
  }
}

// Always ask the server: if Google isn't configured there, it redirects back to #/sso
// with the exact reason, shown in the error box.
function google() {
  redirecting.value = true;
  location.href = '/api/auth/google';
}
</script>

<template>
  <div class="login">
    <aside class="brand-panel">
      <div class="logo">
        <img class="logo-mark" src="/img/logo-uisi.svg" alt="Logo UISI">
        <div class="logo-text"><strong>E-Office UISI</strong><span>Workspace &amp; Workflow</span></div>
      </div>
      <div class="pitch">
        <p class="eyebrow">PERSURATAN DIGITAL UISI</p>
        <h1>Satu tempat untuk menyusun, menyetujui, dan mengarsipkan surat divisi.</h1>
        <ul class="highlights">
          <li><span class="tick"><AppIcon name="check" /></span>Workspace terpisah untuk setiap divisi</li>
          <li><span class="tick"><AppIcon name="check" /></span>Nomor arsip otomatis saat surat diajukan</li>
          <li><span class="tick"><AppIcon name="check" /></span>Persetujuan Kepala Divisi dalam satu antrean</li>
        </ul>
      </div>
      <footer>© {{ new Date().getFullYear() }} Universitas Internasional Semen Indonesia</footer>
    </aside>
    <main class="login-main">
      <section class="login-card" aria-labelledby="login-title">
        <img class="logo-mark" src="/img/logo-uisi.svg" alt="Logo UISI">
        <p class="welcome">Selamat datang di</p>
        <h2 id="login-title">E‑Office UISI</h2>
        <p class="lead">Masuk untuk mengelola persuratan sesuai peran dan divisi Anda.</p>
        <form class="login-form" novalidate @submit.prevent="submit" @input="error = ''">
          <div v-if="error" class="alert" role="alert">
            <AppIcon name="alert" /><div><strong>Gagal masuk</strong><span> {{ error }}</span></div>
          </div>
          <div class="field">
            <label for="email">Email UISI</label>
            <div class="input" :class="{ 'is-invalid': error }">
              <AppIcon name="mail" />
              <input id="email" ref="emailInput" v-model="email" name="email" type="email" autocomplete="username" placeholder="nama@uisi.ac.id" required>
            </div>
          </div>
          <div class="field">
            <label for="password">Kata sandi</label>
            <div class="input" :class="{ 'is-invalid': error }">
              <AppIcon name="lock" />
              <input id="password" v-model="password" name="password" :type="reveal ? 'text' : 'password'" autocomplete="current-password" placeholder="Masukkan kata sandi" required>
              <button type="button" class="reveal" :aria-pressed="reveal" aria-controls="password" @click="reveal = !reveal">
                <AppIcon :name="reveal ? 'eyeOff' : 'eye'" /><span>{{ reveal ? 'Sembunyikan' : 'Tampilkan' }}</span>
              </button>
            </div>
          </div>
          <label class="check"><input v-model="remember" type="checkbox" name="remember"> Ingat saya di perangkat ini</label>
          <button class="btn btn-primary btn-lg btn-block" type="submit" :disabled="busy">
            <template v-if="busy"><span class="spinner" /><span>Memproses…</span></template>
            <template v-else><span>Masuk</span><AppIcon name="arrow" /></template>
          </button>
        </form>
        <div class="divider">atau</div>
        <button type="button" class="btn btn-google" :disabled="redirecting" @click="google">
          <template v-if="redirecting"><span class="spinner dark" />Mengalihkan ke Google…</template>
          <!-- eslint-disable-next-line vue/no-v-html -- static logo -->
          <template v-else><span class="google-logo" v-html="GOOGLE_LOGO" />Masuk dengan Google UISI</template>
        </button>
        <p class="login-help">Belum punya akun atau lupa kata sandi? Hubungi admin divisi Anda.</p>
      </section>
    </main>
  </div>
</template>

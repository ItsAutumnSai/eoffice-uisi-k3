<script setup lang="ts">
// Google sign-in return: /#/sso?token=… or /#/sso?error=…
import { onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, errorMessage } from '../api';
import type { User } from '../lib/types';
import { useSession } from '../stores/session';

const route = useRoute();
const router = useRouter();
const session = useSession();

const fail = (message: string) => {
  session.clear();
  // replace() drops the token from the address bar and history.
  router.replace({ path: '/login', state: { ssoError: message } });
};

onMounted(async () => {
  const token = typeof route.query.token === 'string' ? route.query.token : '';
  if (!token) return fail(typeof route.query.error === 'string' ? route.query.error : 'Gagal masuk dengan Google. Silakan coba lagi.');
  session.setToken(token);
  try {
    const { user } = await api<{ user: User }>('/api/auth/me');
    session.set({ token, user }, true);
    router.replace('/');
  } catch (err) {
    fail(errorMessage(err));
  }
});
</script>

<template>
  <div class="login"><main class="login-main"><p class="lead">Memproses masuk dengan Google…</p></main></div>
</template>

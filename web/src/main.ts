import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import { api, setUnauthorizedHandler } from './api';
import './assets/app.css';
import type { User } from './lib/types';
import { router } from './router';
import { useSession } from './stores/session';

const app = createApp(App).use(createPinia());
const session = useSession();

setUnauthorizedHandler(() => {
  if (router.currentRoute.value.path !== '/login') router.push('/login');
});

// Refresh the cached profile so division and role changes made by an admin apply on reload.
const ready = session.token && session.user
  ? api<{ user: User }>('/api/auth/me').then(({ user }) => session.setUser(user)).catch(() => {})
  : Promise.resolve();

ready.finally(() => app.use(router).mount('#root'));

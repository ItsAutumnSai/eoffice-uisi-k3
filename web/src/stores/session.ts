import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type { Session, User } from '../lib/types';

const KEY = 'eoffice.session';

function read(): Session | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) || sessionStorage.getItem(KEY) || 'null');
  } catch {
    return null;
  }
}

// "Ingat saya" keeps the session in localStorage, otherwise sessionStorage. If storage is
// blocked the session only lives in memory.
export const useSession = defineStore('session', () => {
  const session = ref<Session | null>(read());
  let remember = (() => {
    try { return !!localStorage.getItem(KEY); } catch { return false; }
  })();

  const token = computed(() => session.value?.token ?? null);
  const user = computed(() => session.value?.user ?? null);

  function set(next: Session, keep = remember) {
    remember = keep;
    session.value = next;
    try {
      localStorage.removeItem(KEY);
      sessionStorage.removeItem(KEY);
      (keep ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(next));
    } catch { /* memory only */ }
  }

  /** Used by the Google sign-in return before the profile is known. */
  function setToken(value: string) {
    session.value = { token: value, user: session.value?.user as User };
  }

  function setUser(next: User) {
    if (session.value) set({ ...session.value, user: next });
  }

  function clear() {
    session.value = null;
    try {
      localStorage.removeItem(KEY);
      sessionStorage.removeItem(KEY);
    } catch { /* ignore */ }
  }

  return { token, user, set, setToken, setUser, clear };
});

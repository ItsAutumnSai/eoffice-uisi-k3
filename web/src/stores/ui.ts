import { defineStore } from 'pinia';
import { ref } from 'vue';

export type ToastKind = '' | 'error';

/** Toast messages, the breadcrumb and a signal to reload the sidebar badges. */
export const useUi = defineStore('ui', () => {
  const toast = ref<{ message: string; kind: ToastKind } | null>(null);
  const crumb = ref('');
  const badgeVersion = ref(0);
  let timer: ReturnType<typeof setTimeout> | undefined;

  function notify(message: string, kind: ToastKind = '') {
    toast.value = { message, kind };
    clearTimeout(timer);
    timer = setTimeout(() => { toast.value = null; }, 4000);
  }

  const refreshBadges = () => { badgeVersion.value++; };

  return { toast, crumb, badgeVersion, notify, refreshBadges };
});

<script setup lang="ts">
// A modal form on <dialog>. The parent handles submit; if it fails it passes the message
// back through `error` and the dialog stays open.
import { nextTick, onMounted, ref } from 'vue';
import AppIcon from './AppIcon.vue';

withDefaults(defineProps<{
  title: string;
  submitLabel?: string;
  closeLabel?: string;
  danger?: boolean;
  busy?: boolean;
  error?: string;
  /** Without it the dialog only shows information and a close button. */
  submittable?: boolean;
}>(), { submitLabel: 'Simpan', closeLabel: 'Batal', submittable: true });

const emit = defineEmits<{ submit: []; close: [] }>();
const dialog = ref<HTMLDialogElement>();

onMounted(async () => {
  dialog.value?.showModal();
  await nextTick();
  dialog.value?.querySelector<HTMLElement>('input:not([type=checkbox]), select')?.focus();
});
</script>

<template>
  <dialog ref="dialog" class="modal" @cancel.prevent="emit('close')">
    <form method="dialog" novalidate @submit.prevent="submittable ? emit('submit') : emit('close')">
      <header>
        <h2>{{ title }}</h2>
        <button type="button" class="btn btn-ghost btn-sm" aria-label="Tutup" @click="emit('close')"><AppIcon name="x" /></button>
      </header>
      <div class="modal-body">
        <div v-if="error" class="alert" role="alert"><AppIcon name="alert" /><div><span>{{ error }}</span></div></div>
        <slot />
      </div>
      <footer>
        <button type="button" class="btn" @click="emit('close')">{{ closeLabel }}</button>
        <button v-if="submittable" type="submit" class="btn" :class="danger ? 'btn-danger' : 'btn-primary'" :disabled="busy">{{ submitLabel }}</button>
      </footer>
    </form>
  </dialog>
</template>

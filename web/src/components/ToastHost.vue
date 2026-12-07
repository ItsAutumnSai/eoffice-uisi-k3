<script setup lang="ts">
import { useUi } from '../stores/ui';

const ui = useUi();
</script>

<template>
  <div v-if="ui.toast" class="toast" :class="ui.toast.kind" role="status" aria-live="polite">{{ ui.toast.message }}</div>
</template>

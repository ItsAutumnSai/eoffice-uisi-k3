<script setup lang="ts">
import { STATUS_LABEL } from '../lib/format';
import type { DocumentStatus } from '../lib/types';

defineProps<{ status: DocumentStatus }>();
</script>

<template>
  <span class="pill" :class="status">{{ STATUS_LABEL[status] ?? status }}</span>
</template>

<script setup lang="ts">
// FR-11: approval sends a letter to its destination division automatically; staff of the owning
// division can send it to further divisions here. A receiving division sees who sent it and the
// note. The Kepala Divisi only sees where it went.
import { computed, ref } from 'vue';
import { api, errorMessage, isUnauthorized } from '../api';
import { fmtDate } from '../lib/format';
import type { Division, KorinRouting, LetterDocument } from '../lib/types';
import { useSession } from '../stores/session';
import { useUi } from '../stores/ui';

const props = defineProps<{ doc: LetterDocument; received: boolean }>();
const emit = defineEmits<{ sent: [] }>();
const user = useSession().user!;
const ui = useUi();

const loaded = ref(false);
const loadError = ref('');
const routings = ref<KorinRouting[]>([]);
const divisions = ref<Division[]>([]);
const target = ref<number | ''>('');
const note = ref('');
const sendError = ref('');
const sending = ref(false);

const isStaff = user.role === 'STAFF';
const canSend = computed(() => props.doc.status === 'APPROVED');
// The destination chosen in the letter, which receives it on approval.
const autoTarget = computed(() => (props.doc.recipient_division_id !== props.doc.division_id ? props.doc.recipient_division_name : null));
const mine = computed(() => routings.value.find((r) => r.division_id === user.division_id));
const options = computed(() => {
  const sentTo = new Set(routings.value.map((r) => r.division_id));
  return divisions.value.filter((d) => d.id !== props.doc.division_id && !sentTo.has(d.id));
});

async function load() {
  try {
    const [r, d] = await Promise.all([
      api<{ data: KorinRouting[] }>(`/api/documents/${props.doc.id}/korin`),
      props.received || !isStaff ? { data: [] } : api<{ data: Division[] }>('/api/divisions'),
    ]);
    routings.value = r.data;
    divisions.value = d.data;
    const preset = options.value.find((o) => o.id === props.doc.recipient_division_id);
    target.value = preset ? preset.id : '';
    loaded.value = true;
    if (props.received && mine.value && !mine.value.read_at) {
      api(`/api/documents/${props.doc.id}/korin/read`, { method: 'POST', body: {} }).then(ui.refreshBadges).catch(() => {});
    }
  } catch (err) {
    if (!isUnauthorized(err)) loadError.value = errorMessage(err);
  }
}

async function send() {
  if (!target.value) {
    sendError.value = 'Pilih divisi atau pejabat tujuan pengiriman';
    return;
  }
  sending.value = true;
  try {
    await api(`/api/documents/${props.doc.id}/korin`, {
      method: 'POST', body: { division_id: target.value, note: note.value.trim() || null },
    });
    ui.notify(`KORIN terkirim ke Divisi ${divisions.value.find((d) => d.id === target.value)?.name ?? ''}.`);
    note.value = '';
    await load();
    emit('sent');
  } catch (err) {
    if (!isUnauthorized(err)) sendError.value = errorMessage(err);
  } finally {
    sending.value = false;
  }
}

if (!(props.doc.status === 'CANCELLED' && !props.received)) load();
</script>

<template>
  <div v-if="loadError" class="panel"><h3>KORIN</h3><div class="body"><p class="field-error">{{ loadError }}</p></div></div>
  <template v-else-if="loaded">
    <div v-if="received && mine" class="panel">
      <h3>KORIN diterima</h3>
      <div class="body">
        <div class="kv"><div class="k">Dari</div><div class="v">Divisi {{ mine.sender_division_name }}</div></div>
        <div class="kv"><div class="k">Dikirim oleh</div><div class="v">{{ mine.sent_by_name }} · {{ fmtDate(mine.sent_at) }}</div></div>
        <div class="kv"><div class="k">Catatan</div><div class="v">{{ mine.note || '—' }}</div></div>
      </div>
    </div>
    <div v-else-if="!received && !isStaff && routings.length" class="panel">
      <h3>KORIN terkirim</h3>
      <div class="body">
        <ul class="korin-sent">
          <li v-for="r in routings" :key="r.id">
            <strong>Divisi {{ r.division_name }}</strong>
            <span class="sub">{{ r.sent_by_name }} · {{ fmtDate(r.sent_at) }} · {{ r.read_at ? 'Sudah dibuka' : 'Belum dibuka' }}</span>
            <span v-if="r.note" class="sub">“{{ r.note }}”</span>
          </li>
        </ul>
      </div>
    </div>
    <div v-else-if="!received && isStaff" class="panel">
      <h3>Kirim KORIN</h3>
      <div class="body">
        <p v-if="!canSend" class="hint">
          {{ doc.status === 'REJECTED' ? 'Surat yang ditolak' : 'Surat yang belum disetujui' }} tidak dapat dikirim. KORIN hanya untuk surat berstatus Disetujui.
          <template v-if="autoTarget">Setelah disetujui, surat otomatis dikirim ke Divisi {{ autoTarget }}.</template>
        </p>
        <div class="field">
          <label for="korin-division">Divisi tujuan <span class="req">*</span></label>
          <select id="korin-division" v-model="target" class="select" :class="{ 'is-invalid': sendError }" :disabled="!canSend" @change="sendError = ''">
            <option value="">Pilih divisi tujuan</option>
            <option v-for="d in options" :key="d.id" :value="d.id">{{ d.name }} ({{ d.code }})</option>
          </select>
          <p v-if="sendError" class="field-error">{{ sendError }}</p>
        </div>
        <div class="field">
          <label for="korin-note">Catatan</label>
          <textarea id="korin-note" v-model="note" class="textarea" maxlength="2000" placeholder="Contoh: Mohon ditindaklanjuti sebelum 15 Desember" :disabled="!canSend" />
        </div>
        <button type="button" class="btn btn-primary btn-block" :disabled="!canSend || sending" :aria-disabled="!canSend" @click="send">Kirim KORIN</button>
        <div v-if="routings.length" class="kv">
          <div class="k">Sudah dikirim ke</div>
          <div class="v">
            <ul class="korin-sent">
              <li v-for="r in routings" :key="r.id">
                <strong>Divisi {{ r.division_name }}</strong>
                <span class="sub">{{ r.sent_by_name }} · {{ fmtDate(r.sent_at) }} · {{ r.read_at ? 'Sudah dibuka' : 'Belum dibuka' }}</span>
                <span v-if="r.note" class="sub">“{{ r.note }}”</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  </template>
</template>

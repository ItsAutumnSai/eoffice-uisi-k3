<script setup lang="ts">
// Admin page: users (filter by division and role, search) and divisions. Admin rights
// themselves can only be granted on the server (npm run admin:grant).
import { computed, reactive, ref } from 'vue';
import { api, errorMessage, isUnauthorized } from '../api';
import AppIcon from '../components/AppIcon.vue';
import ModalDialog from '../components/ModalDialog.vue';
import PageHead from '../components/PageHead.vue';
import { ROLE_LABEL, initials } from '../lib/format';
import type { AdminDivision, AdminUser, Role, User } from '../lib/types';
import { useSession } from '../stores/session';
import { useUi } from '../stores/ui';

const props = defineProps<{ tab: 'users' | 'divisions' }>();
const session = useSession();
const me = computed(() => session.user!);
const ui = useUi();
const isUsers = computed(() => props.tab === 'users');
const roles = Object.entries(ROLE_LABEL) as [Role, string][];

const users = ref<AdminUser[]>([]);
const divisions = ref<AdminDivision[]>([]);
const loading = ref(true);
const loadError = ref('');
const q = ref('');
const filter = reactive({ division: '' as number | '', role: '' as Role | '' });

const shownUsers = computed(() => {
  const term = q.value.trim().toLowerCase();
  return users.value
    .filter((u) => !filter.division || u.division_id === filter.division)
    .filter((u) => !filter.role || u.role === filter.role)
    .filter((u) => !term || [u.name, u.email, u.division_name, u.division_code].some((v) => (v ?? '').toLowerCase().includes(term)));
});
const shownDivisions = computed(() => {
  const term = q.value.trim().toLowerCase();
  return divisions.value.filter((d) => !term || d.code.toLowerCase().includes(term) || d.name.toLowerCase().includes(term));
});
const filtered = computed(() => !!(filter.division || filter.role || q.value.trim()));

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    const [d, u] = await Promise.all([
      api<{ data: AdminDivision[] }>('/api/admin/divisions'),
      isUsers.value ? api<{ data: AdminUser[] }>('/api/admin/users') : { data: [] },
    ]);
    divisions.value = d.data;
    users.value = u.data;
    if (filter.division && !divisions.value.some((x) => x.id === filter.division)) filter.division = '';
  } catch (err) {
    if (!isUnauthorized(err)) loadError.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

function clearFilters() {
  Object.assign(filter, { division: '', role: '' });
  q.value = '';
}

// Editing your own account can change the name or division shown in the sidebar.
async function refreshMe() {
  const { user } = await api<{ user: User }>('/api/auth/me');
  session.setUser(user);
}

// ---------- Dialogs ----------
type Dialog =
  | { kind: 'user'; user: AdminUser | null }
  | { kind: 'reset'; user: AdminUser }
  | { kind: 'delete'; user: AdminUser }
  | { kind: 'division'; division: AdminDivision | null }
  | { kind: 'password'; user: Pick<User, 'name' | 'email'>; password: string };

const dialog = ref<Dialog | null>(null);
const dialogError = ref('');
const dialogBusy = ref(false);
const copied = ref(false);
const userForm = reactive({ name: '', email: '', division_id: '' as number | '', role: 'STAFF' as Role, password: '', is_active: true });
const divisionForm = reactive({ code: '', name: '', is_active: true });

function open(next: Dialog) {
  dialogError.value = '';
  copied.value = false;
  if (next.kind === 'user') {
    const u = next.user;
    Object.assign(userForm, {
      name: u?.name ?? '', email: u?.email ?? '', division_id: u?.division_id ?? '', role: u?.role ?? 'STAFF', password: '', is_active: u?.is_active ?? true,
    });
  }
  if (next.kind === 'reset') userForm.password = '';
  if (next.kind === 'division') {
    const d = next.division;
    Object.assign(divisionForm, { code: d?.code ?? '', name: d?.name ?? '', is_active: d?.is_active ?? true });
  }
  dialog.value = next;
}
const close = () => { dialog.value = null; };

const editingSelf = computed(() => dialog.value?.kind === 'user' && dialog.value.user?.id === me.value.id);
const ownDivision = computed(() => dialog.value?.kind === 'division' && dialog.value.division?.id === me.value.division_id);

async function run(fn: () => Promise<void>) {
  dialogBusy.value = true;
  dialogError.value = '';
  try {
    await fn();
  } catch (err) {
    dialogError.value = errorMessage(err);
  } finally {
    dialogBusy.value = false;
  }
}

const showPassword = (user: Pick<User, 'name' | 'email'>, password: string) => open({ kind: 'password', user, password });

// Kepala Kemahasiswaan stands above the divisions, so the account has none.
const noDivision = computed(() => userForm.role === 'STUDENT_AFFAIRS_HEAD');

const submitUser = (editing: AdminUser | null) => run(async () => {
  if (!noDivision.value && !userForm.division_id) throw new Error('Divisi wajib dipilih');
  const body: Record<string, unknown> = {
    name: userForm.name, email: userForm.email, division_id: noDivision.value ? null : userForm.division_id, role: userForm.role,
  };
  if (editing && !editingSelf.value) body.is_active = userForm.is_active;
  if (!editing && userForm.password) body.password = userForm.password;
  const self = editingSelf.value;
  const res = editing
    ? await api<{ data: AdminUser; temporary_password?: string }>(`/api/admin/users/${editing.id}`, { method: 'PATCH', body })
    : await api<{ data: AdminUser; temporary_password?: string }>('/api/admin/users', { method: 'POST', body });
  ui.notify(editing ? 'Pengguna diperbarui.' : 'Pengguna ditambahkan.');
  close();
  if (self) await refreshMe();
  if (res.temporary_password) showPassword(res.data, res.temporary_password);
  load();
});

const submitReset = (user: AdminUser) => run(async () => {
  const body = userForm.password ? { password: userForm.password } : {};
  const res = await api<{ temporary_password?: string }>(`/api/admin/users/${user.id}/reset-password`, { method: 'POST', body });
  ui.notify('Kata sandi berhasil direset.');
  close();
  if (res.temporary_password) showPassword(user, res.temporary_password);
});

const submitDelete = (user: AdminUser) => run(async () => {
  await api(`/api/admin/users/${user.id}`, { method: 'DELETE' });
  ui.notify('Pengguna dihapus.');
  close();
  load();
});

const submitDivision = (editing: AdminDivision | null) => run(async () => {
  const body: Record<string, unknown> = { code: divisionForm.code.trim().toUpperCase(), name: divisionForm.name };
  if (editing && !ownDivision.value) body.is_active = divisionForm.is_active;
  const own = ownDivision.value;
  if (editing) await api(`/api/admin/divisions/${editing.id}`, { method: 'PATCH', body });
  else await api('/api/admin/divisions', { method: 'POST', body });
  ui.notify(editing ? 'Divisi diperbarui.' : 'Divisi ditambahkan.');
  close();
  if (own) await refreshMe();
  load();
});

async function copy(password: string) {
  try {
    await navigator.clipboard.writeText(password);
    copied.value = true;
  } catch {
    ui.notify('Gagal menyalin. Salin kata sandi secara manual.', 'error');
  }
}

load();
</script>

<template>
  <PageHead title="Admin" subtitle="Kelola akun pengguna, kata sandi, dan divisi beserta kodenya.">
    <button class="btn btn-primary" type="button" @click="isUsers ? open({ kind: 'user', user: null }) : open({ kind: 'division', division: null })">
      <AppIcon name="plus" />{{ isUsers ? 'Tambah Pengguna' : 'Tambah Divisi' }}
    </button>
  </PageHead>
  <div class="content">
    <section class="card">
      <div class="card-head">
        <div class="tabs" role="tablist">
          <RouterLink role="tab" to="/admin" :class="{ on: isUsers }">Pengguna</RouterLink>
          <RouterLink role="tab" to="/admin/divisi" :class="{ on: !isUsers }">Divisi</RouterLink>
        </div>
        <div class="tools">
          <template v-if="isUsers">
            <select v-model="filter.division" class="select filter-select" aria-label="Filter divisi">
              <option value="">Semua divisi</option>
              <option v-for="d in divisions" :key="d.id" :value="d.id">{{ d.name }} ({{ d.code }}){{ d.is_active ? '' : ' — nonaktif' }}</option>
            </select>
            <select v-model="filter.role" class="select filter-select" aria-label="Filter peran">
              <option value="">Semua peran</option>
              <option v-for="[value, label] in roles" :key="value" :value="value">{{ label }}</option>
            </select>
          </template>
          <div class="input search">
            <AppIcon name="search" />
            <input v-model="q" type="search" :placeholder="isUsers ? 'Cari nama atau email' : 'Cari kode atau nama divisi'" aria-label="Cari">
          </div>
        </div>
      </div>

      <div v-if="loading" class="state"><div class="skeleton" style="width:60%" /><div class="skeleton" style="width:40%" /></div>
      <div v-else-if="loadError" class="state error">
        <div class="ic"><AppIcon name="x" /></div>
        <h3>Gagal memuat data</h3>
        <p>{{ loadError }}</p>
        <button class="btn btn-primary" type="button" @click="load"><AppIcon name="arrow" />Muat ulang</button>
      </div>

      <template v-else-if="isUsers">
        <div v-if="!shownUsers.length" class="state">
          <div class="ic"><AppIcon name="search" /></div>
          <h3>Tidak ada pengguna</h3>
          <p>Tidak ada pengguna yang cocok dengan filter atau pencarian Anda.</p>
          <button v-if="filtered" type="button" class="btn" @click="clearFilters">Hapus filter</button>
        </div>
        <div v-else class="table-wrap">
          <table>
            <thead><tr><th>Pengguna</th><th>Divisi</th><th>Peran</th><th>Status</th><th class="actions-col">Aksi</th></tr></thead>
            <tbody>
              <tr v-for="u in shownUsers" :key="u.id">
                <td>
                  <div class="person">
                    <span class="avatar soft">{{ initials(u.name) }}</span>
                    <div>{{ u.name }}<span v-if="u.id === me.id" class="sub"> (Anda)</span><div class="sub">{{ u.email }}</div></div>
                  </div>
                </td>
                <td v-if="u.division_id">{{ u.division_name }}<div class="sub">{{ u.division_code }}</div></td>
                <td v-else>—<div class="sub">Lintas divisi</div></td>
                <td>{{ ROLE_LABEL[u.role] ?? u.role }}<div v-if="u.is_admin"><span class="pill REVISION_REQUESTED">Admin</span></div></td>
                <td><span class="pill" :class="{ APPROVED: u.is_active }">{{ u.is_active ? 'Aktif' : 'Nonaktif' }}</span></td>
                <td class="actions-col">
                  <div class="row-actions">
                    <button type="button" class="btn btn-sm" @click="open({ kind: 'user', user: u })"><AppIcon name="pencil" />Edit</button>
                    <button type="button" class="btn btn-sm" @click="open({ kind: 'reset', user: u })"><AppIcon name="key" />Reset sandi</button>
                    <button
                      v-if="u.id !== me.id && !u.is_admin" type="button" class="btn btn-sm btn-outline-danger" :aria-label="`Hapus ${u.name}`"
                      @click="open({ kind: 'delete', user: u })"
                    >
                      <AppIcon name="trash" />Hapus
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>

      <template v-else>
        <div v-if="!shownDivisions.length" class="state">
          <div class="ic"><AppIcon name="search" /></div>
          <h3>Tidak ada divisi</h3>
          <p>Tidak ada divisi yang cocok dengan pencarian Anda.</p>
        </div>
        <div v-else class="table-wrap">
          <table>
            <thead><tr><th>Kode</th><th>Nama divisi</th><th>Pengguna aktif</th><th>Status</th><th class="actions-col">Aksi</th></tr></thead>
            <tbody>
              <tr v-for="d in shownDivisions" :key="d.id">
                <td class="doc-no">{{ d.code }}</td>
                <td><strong>{{ d.name }}</strong><div v-if="d.id === me.division_id" class="sub">Divisi Anda</div></td>
                <td>{{ d.user_count }}</td>
                <td><span class="pill" :class="{ APPROVED: d.is_active }">{{ d.is_active ? 'Aktif' : 'Nonaktif' }}</span></td>
                <td class="actions-col">
                  <div class="row-actions"><button type="button" class="btn btn-sm" @click="open({ kind: 'division', division: d })"><AppIcon name="pencil" />Edit</button></div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>

      <div class="card-foot">
        <span>
          {{ loading ? 'Memuat…' : loadError ? 'Data belum tersedia'
            : isUsers ? `Menampilkan ${shownUsers.length} dari ${users.length} pengguna` : `Menampilkan ${shownDivisions.length} dari ${divisions.length} divisi` }}
        </span>
      </div>
    </section>
  </div>

  <ModalDialog
    v-if="dialog?.kind === 'user'" :title="dialog.user ? 'Edit pengguna' : 'Tambah pengguna'" :submit-label="dialog.user ? 'Simpan perubahan' : 'Tambah pengguna'"
    :busy="dialogBusy" :error="dialogError" @close="close" @submit="submitUser(dialog.user)"
  >
    <div class="field">
      <label for="f-name">Nama lengkap <span class="req">*</span></label>
      <input id="f-name" v-model="userForm.name" class="text-input" maxlength="150" required>
    </div>
    <div class="field">
      <label for="f-email">Email <span class="req">*</span></label>
      <input id="f-email" v-model="userForm.email" class="text-input" type="email" maxlength="190" required placeholder="nama@uisi.ac.id">
      <p class="hint">Untuk masuk dengan Google, gunakan email akun Google UISI pengguna.</p>
    </div>
    <div class="grid-2">
      <div class="field">
        <label for="f-division">Divisi <span v-if="!noDivision" class="req">*</span></label>
        <select id="f-division" v-model="userForm.division_id" class="select" :required="!noDivision" :disabled="noDivision">
          <option value="">{{ noDivision ? 'Tanpa divisi (lintas divisi)' : 'Pilih divisi' }}</option>
          <option v-for="d in divisions" :key="d.id" :value="d.id">{{ d.name }} ({{ d.code }}){{ d.is_active ? '' : ' — nonaktif' }}</option>
        </select>
      </div>
      <div class="field">
        <label for="f-role">Peran <span class="req">*</span></label>
        <select id="f-role" v-model="userForm.role" class="select">
          <option v-for="[value, label] in roles" :key="value" :value="value">{{ label }}</option>
        </select>
      </div>
    </div>
    <div v-if="!dialog.user" class="field">
      <label for="f-password">Kata sandi awal</label>
      <input id="f-password" v-model="userForm.password" class="text-input" type="text" autocomplete="new-password" minlength="8" placeholder="Kosongkan untuk dibuat otomatis">
      <p class="hint">Minimal 8 karakter. Jika dikosongkan, sistem membuat kata sandi sementara.</p>
    </div>
    <template v-else>
      <label class="check"><input v-model="userForm.is_active" type="checkbox" :disabled="editingSelf"> Akun aktif (dapat masuk)</label>
      <p v-if="editingSelf" class="hint">Anda tidak dapat menonaktifkan akun Anda sendiri.</p>
    </template>
  </ModalDialog>

  <ModalDialog
    v-if="dialog?.kind === 'reset'" title="Reset kata sandi" submit-label="Reset kata sandi"
    :busy="dialogBusy" :error="dialogError" @close="close" @submit="submitReset(dialog.user)"
  >
    <p class="hint">Atur kata sandi baru untuk <strong>{{ dialog.user.name }}</strong> ({{ dialog.user.email }}).</p>
    <div class="field">
      <label for="f-password">Kata sandi baru</label>
      <input id="f-password" v-model="userForm.password" class="text-input" type="text" autocomplete="new-password" minlength="8" placeholder="Kosongkan untuk dibuat otomatis">
      <p class="hint">Minimal 8 karakter. Jika dikosongkan, sistem membuat kata sandi sementara.</p>
    </div>
  </ModalDialog>

  <ModalDialog
    v-if="dialog?.kind === 'delete'" title="Hapus pengguna" submit-label="Hapus permanen" danger
    :busy="dialogBusy" :error="dialogError" @close="close" @submit="submitDelete(dialog.user)"
  >
    <p>Hapus akun <strong>{{ dialog.user.name }}</strong> ({{ dialog.user.email }}) secara permanen? Tindakan ini tidak dapat dibatalkan.</p>
    <p class="hint">Akun yang sudah memiliki dokumen atau riwayat tidak dapat dihapus agar jejak audit tetap utuh. Nonaktifkan akun tersebut melalui tombol Edit.</p>
  </ModalDialog>

  <ModalDialog
    v-if="dialog?.kind === 'division'" :title="dialog.division ? 'Edit divisi' : 'Tambah divisi'" :submit-label="dialog.division ? 'Simpan perubahan' : 'Tambah divisi'"
    :busy="dialogBusy" :error="dialogError" @close="close" @submit="submitDivision(dialog.division)"
  >
    <div class="field">
      <label for="f-code">Kode divisi <span class="req">*</span></label>
      <input id="f-code" v-model="divisionForm.code" class="text-input mono" maxlength="10" required placeholder="Contoh: KI">
      <p class="hint">
        Huruf dan angka saja, dipakai di nomor arsip (mis. 005/<strong>KI</strong>/UND/12.26).{{ dialog.division ? ' Mengubah kode hanya berlaku untuk nomor surat berikutnya.' : '' }}
      </p>
    </div>
    <div class="field">
      <label for="f-dname">Nama divisi <span class="req">*</span></label>
      <input id="f-dname" v-model="divisionForm.name" class="text-input" maxlength="150" required placeholder="Contoh: Kantor Internasional">
    </div>
    <template v-if="dialog.division">
      <label class="check"><input v-model="divisionForm.is_active" type="checkbox" :disabled="ownDivision"> Divisi aktif</label>
      <p class="hint">{{ ownDivision ? 'Anda tidak dapat menonaktifkan divisi Anda sendiri.' : 'Pengguna di divisi nonaktif tidak dapat masuk.' }}</p>
    </template>
  </ModalDialog>

  <ModalDialog v-if="dialog?.kind === 'password'" title="Kata sandi sementara" close-label="Selesai" :submittable="false" @close="close">
    <p class="hint">Berikan kata sandi ini kepada <strong>{{ dialog.user.name }}</strong> ({{ dialog.user.email }}). Kata sandi hanya ditampilkan sekali.</p>
    <div class="secret">
      <code>{{ dialog.password }}</code>
      <button type="button" class="btn btn-sm" @click="copy(dialog.password)"><AppIcon :name="copied ? 'check' : 'copy'" />{{ copied ? 'Tersalin' : 'Salin' }}</button>
    </div>
  </ModalDialog>
</template>

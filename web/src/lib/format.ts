import type { DocumentStatus, Role, User } from './types';

export const TZ = 'Asia/Jakarta';
/** Where letters are signed, printed before the date. */
export const LETTER_CITY = 'Gresik';
export const EDITABLE: DocumentStatus[] = ['DRAFT', 'REVISION_REQUESTED', 'REJECTED'];
export const CANCELLABLE: DocumentStatus[] = ['DRAFT', 'SUBMITTED', 'REVISION_REQUESTED', 'REJECTED'];

export const STATUS_LABEL: Record<DocumentStatus, string> = {
  DRAFT: 'Draf',
  SUBMITTED: 'Menunggu Persetujuan',
  REVISION_REQUESTED: 'Perlu Revisi',
  APPROVED: 'Disetujui',
  REJECTED: 'Ditolak',
  CANCELLED: 'Dibatalkan',
};

export const ACTION_LABEL: Record<string, string> = {
  CREATE: 'Draf dibuat',
  UPDATE: 'Draf diperbarui',
  SUBMIT: 'Diajukan untuk persetujuan',
  RESUBMIT: 'Diajukan ulang setelah revisi',
  REQUEST_REVISION: 'Dikembalikan untuk revisi',
  REJECT: 'Ditolak',
  CANCEL: 'Dibatalkan',
  APPROVE: 'Disetujui',
  SEND_KORIN: 'Dikirim sebagai KORIN ke divisi lain',
  PROCESS: 'Ditandai sudah diproses oleh Kepala Kemahasiswaan',
  UNPROCESS: 'Dikembalikan ke daftar belum diproses',
};

export const ROLE_LABEL: Record<Role, string> = {
  STAFF: 'Staf',
  HEAD: 'Kepala Divisi',
  STUDENT_AFFAIRS_HEAD: 'Kepala Kemahasiswaan',
};

/** Kepala Kemahasiswaan has no division: they receive the approved letters of every division. */
export const isOversight = (u: Pick<User, 'role'>) => u.role === 'STUDENT_AFFAIRS_HEAD';

export const roleLabel = (u: Pick<User, 'role' | 'division_name'>) =>
  ({ HEAD: `Kepala ${u.division_name}`, STUDENT_AFFAIRS_HEAD: 'Kepala Kemahasiswaan' } as Partial<Record<Role, string>>)[u.role]
  ?? `Staf ${u.division_name}`;

export const initials = (name = '') =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';

// The API sends UTC DATETIMEs, with or without a zone suffix.
export function parseDate(v: string | null | undefined): Date | null {
  if (!v) return null;
  return new Date(String(v).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? '' : 'Z'));
}

export function fmtDate(v: string | null | undefined): string {
  const d = parseDate(v);
  if (!d) return '—';
  const date = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ }).format(d);
  const time = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ }).format(d);
  return `${date}, ${time.replace(':', '.')}`;
}

export const fmtLongDate = (d: Date = new Date()) =>
  new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'long', year: 'numeric', timeZone: TZ }).format(d);

export function hoursSince(v: string | null | undefined): number {
  const d = parseDate(v);
  return d ? (Date.now() - d.getTime()) / 36e5 : 0;
}

export function relTime(v: string | null | undefined): string {
  if (!v) return '';
  const h = hoursSince(v);
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} menit lalu`;
  if (h < 48) return `${Math.floor(h)} jam lalu`;
  return `${Math.floor(h / 24)} hari lalu`;
}

const dayKey = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
export const isToday = (v: string | null | undefined) => {
  const d = parseDate(v);
  return !!d && dayKey(d) === dayKey(new Date());
};

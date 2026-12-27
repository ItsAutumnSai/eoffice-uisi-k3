// FR-06: role-based access control for approval actions.
// req.user is reloaded from the users table on every request (auth.ts), so a role change
// or deactivation by an admin applies immediately. The document's division is checked
// in the service layer, where the document is locked.
import type { RequestHandler } from 'express';
import { HttpError } from './errors.ts';
import type { Role, SessionUser } from './types.ts';

export const APPROVER_ROLES: readonly Role[] = ['HEAD'];
export const APPROVAL_DENIED = 'Wewenang ditolak: Hanya Kepala Divisi yang dapat menyetujui surat';

/** FR-06: nobody approves their own letter, not even a Kepala Divisi. */
export const OWN_LETTER_DENIED = 'Wewenang ditolak: Anda tidak dapat menyetujui surat yang Anda buat sendiri';

export function isApprover(user: Pick<SessionUser, 'role'> | undefined): boolean {
  return !!user && APPROVER_ROLES.includes(user.role);
}

// Kepala Kemahasiswaan oversees letters across divisions: they may read every approved
// letter of every division, but never change one.
export const OVERSIGHT_ROLES: readonly Role[] = ['STUDENT_AFFAIRS_HEAD'];
export const OVERSIGHT_DENIED = 'Hanya Kepala Kemahasiswaan yang dapat melihat surat yang disahkan dari semua divisi';

export function canReadAllApproved(user: Pick<SessionUser, 'role'> | undefined): boolean {
  return !!user && OVERSIGHT_ROLES.includes(user.role);
}

// Kepala Kemahasiswaan has no division, so no division workspace: no own letters, drafts,
// templates or KORIN inbox.
export const NO_DIVISION = 'Akun Kepala Kemahasiswaan tidak memiliki ruang kerja divisi';

/** The user's division id, or 403 for an account without a division. */
export function requireDivision(user: Pick<SessionUser, 'division_id'>): number {
  if (user.division_id === null) throw new HttpError(403, NO_DIVISION);
  return user.division_id;
}

// FR-11: sending a letter to another division is a staff task. A Kepala Divisi's approval
// already forwards the letter to Kepala Kemahasiswaan.
export const KORIN_SENDER_ROLES: readonly Role[] = ['STAFF'];
export const KORIN_DENIED = 'Hanya staf divisi pemilik surat yang dapat mengirim KORIN';

export function canSendKorin(user: Pick<SessionUser, 'role'> | undefined): boolean {
  return !!user && KORIN_SENDER_ROLES.includes(user.role);
}

/** Route middleware: only approvers (Kepala Divisi) may continue. */
export const requireApprover: RequestHandler = (req, _res, next) => {
  if (!isApprover(req.user)) throw new HttpError(403, APPROVAL_DENIED);
  next();
};

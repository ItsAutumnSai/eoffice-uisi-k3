// FR-06: role-based access control for approval actions.
// req.user is reloaded from the users table on every request (auth.ts), so a role change
// or deactivation by an admin applies immediately. The document's division is checked
// in the service layer, where the document is locked.
import type { RequestHandler } from 'express';
import { HttpError } from './errors.ts';
import type { Role, SessionUser } from './types.ts';

export const APPROVER_ROLES: readonly Role[] = ['HEAD'];
export const APPROVAL_DENIED = 'Wewenang ditolak: Hanya Kepala Divisi yang dapat menyetujui surat';

export function isApprover(user: Pick<SessionUser, 'role'> | undefined): boolean {
  return !!user && APPROVER_ROLES.includes(user.role);
}

/** Route middleware: only approvers (Kepala Divisi) may continue. */
export const requireApprover: RequestHandler = (req, _res, next) => {
  if (!isApprover(req.user)) throw new HttpError(403, APPROVAL_DENIED);
  next();
};

export const ROLES = ['STAFF', 'HEAD', 'STUDENT_AFFAIRS_HEAD'] as const;
export type Role = (typeof ROLES)[number];

export const DOCUMENT_STATUSES = ['DRAFT', 'SUBMITTED', 'REVISION_REQUESTED', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

/** The logged-in user, reloaded from the database on every request. */
export interface SessionUser {
  id: number;
  name: string;
  email: string;
  role: Role;
  is_admin: boolean;
  division_id: number;
  division_code: string;
  division_name: string;
}

import type { LetterContent } from './letterEditor';

export type Role = 'STAFF' | 'HEAD' | 'STUDENT_AFFAIRS_HEAD';
export type DocumentStatus = 'DRAFT' | 'SUBMITTED' | 'REVISION_REQUESTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface User {
  id: number;
  name: string;
  email: string;
  role: Role;
  is_admin: boolean;
  /** null only for Kepala Kemahasiswaan, who stands above the divisions. */
  division_id: number | null;
  division_code: string | null;
  division_name: string | null;
}

export interface Session {
  token: string;
  user: User;
}

export interface Division {
  id: number;
  code: string;
  name: string;
  /** Current Kepala Divisi, printed in the signature block before approval. */
  head_name?: string | null;
}

export interface Category {
  id: number;
  name: string;
  archive_code: string | null;
}

export interface LetterDocument {
  id: number;
  division_id: number;
  division_code: string;
  division_name: string;
  category_id: number;
  category_name: string;
  created_by: number;
  created_by_name: string;
  recipient_division_id: number | null;
  recipient_division_name: string | null;
  template_id: number | null;
  letter_title: string | null;
  form_code: string | null;
  attachment: string | null;
  /** Set once Kepala Kemahasiswaan has processed the (approved) letter. */
  processed_at: string | null;
  processed_by_name: string | null;
  /** Who signs: the approver, otherwise the current head (detail only). */
  signer_name?: string | null;
  /** The signed official PDF is stored and can be downloaded (detail only). */
  pdf_available?: boolean;
  title: string;
  /** TipTap JSON document (detail only). */
  content?: LetterContent | null;
  status: DocumentStatus;
  revision_no: number;
  archive_number: string | null;
  archive_code: string | null;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DocumentLog {
  id: number;
  action_type: string;
  status_from: DocumentStatus | null;
  status_to: DocumentStatus | null;
  archive_number: string | null;
  note: string | null;
  created_at: string;
  user_name: string;
  user_role: Role;
  user_division_name: string | null;
}

export interface AppNotification {
  id: number;
  type: 'PENDING_REMINDER' | 'DECISION';
  document_id: number;
  title: string;
  archive_number: string | null;
  /** Letter status when the notification was sent. */
  status: DocumentStatus;
  /** Reminders only: when the letter was submitted. */
  submitted_at: string | null;
  created_at: string;
  read_at: string | null;
}

export interface KorinRouting {
  id: number;
  division_id: number;
  division_code: string;
  division_name: string;
  sender_division_id: number | null;
  sender_division_name: string | null;
  sent_by: number | null;
  sent_by_name: string | null;
  note: string | null;
  sent_at: string;
  read_at: string | null;
}

export interface KorinInboxItem {
  id: number;
  title: string;
  archive_number: string;
  status: DocumentStatus;
  category_name: string;
  routing_id: number;
  sender_division_name: string;
  sender_division_code: string;
  sent_by_name: string;
  note: string | null;
  sent_at: string;
  read_at: string | null;
}

export interface AdminUser extends User {
  is_active: boolean;
  created_at: string;
}

export interface AdminDivision extends Division {
  is_active: boolean;
  user_count: number;
  created_at: string;
}

export interface LetterTemplate {
  id: number;
  division_id: number | null;
  division_name: string | null;
  name: string;
  letter_title: string;
  form_code: string | null;
  category_id: number | null;
  category_name: string | null;
  /** TipTap JSON document. */
  content: LetterContent;
  created_by: number | null;
  created_by_name: string | null;
  shared: boolean;
  can_edit: boolean;
  updated_at: string;
}

-- Kepala Kemahasiswaan stands above the divisions: the account has no division, and every
-- letter a Kepala Divisi approves is forwarded to them automatically. Staff and heads still
-- always belong to a division.
ALTER TABLE users MODIFY division_id INT UNSIGNED NULL COMMENT 'NULL only for Kepala Kemahasiswaan';
UPDATE users SET division_id = NULL WHERE role = 'STUDENT_AFFAIRS_HEAD';
ALTER TABLE users
  ADD CONSTRAINT chk_users_division CHECK ((role = 'STUDENT_AFFAIRS_HEAD') = (division_id IS NULL));

-- Kepala Kemahasiswaan marks a forwarded letter as processed; it then moves from their
-- inbox to the history. Clearing processed_at puts it back.
ALTER TABLE documents
  ADD COLUMN processed_at DATETIME     NULL COMMENT 'Processed by Kepala Kemahasiswaan' AFTER submitted_at,
  ADD COLUMN processed_by INT UNSIGNED NULL AFTER processed_at,
  ADD KEY ix_documents_processed (status, processed_at),
  ADD CONSTRAINT fk_documents_processed_by FOREIGN KEY (processed_by) REFERENCES users (id);

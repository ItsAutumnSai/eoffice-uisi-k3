-- FR-04: in-app notifications. PENDING_REMINDER tells a Kepala Divisi that a letter has waited
-- too long for a decision; DECISION tells the author that their letter was approved or rejected.
CREATE TABLE notifications (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id         INT UNSIGNED    NOT NULL COMMENT 'Who receives it',
  type            ENUM('PENDING_REMINDER','DECISION') NOT NULL,
  document_id     BIGINT UNSIGNED NOT NULL,
  status          VARCHAR(30)     NOT NULL COMMENT 'Letter status when it was sent',
  archive_number  VARCHAR(60)     NULL COMMENT 'Letter number when it was sent (a rejection releases it)',
  reminder_for    DATETIME        NULL COMMENT 'Reminders: the submission (submitted_at) they are about',
  created_at      DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  read_at         DATETIME        NULL,
  PRIMARY KEY (id),
  -- One reminder per head and submission. Decisions have no reminder_for, so they never collide.
  UNIQUE KEY uq_notifications_reminder (user_id, document_id, reminder_for),
  KEY ix_notifications_user (user_id, read_at, created_at),
  KEY ix_notifications_document (document_id),
  CONSTRAINT fk_notifications_user     FOREIGN KEY (user_id)     REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_notifications_document FOREIGN KEY (document_id) REFERENCES documents (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

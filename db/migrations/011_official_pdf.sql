-- FR-12 / FR-08: the signed PDF made when a letter is approved, and who downloaded it.
-- The file itself is on disk under PDF_STORAGE_DIR. Letters approved before this have none.
ALTER TABLE documents
  ADD COLUMN pdf_path   VARCHAR(255) NULL COMMENT 'Relative to PDF_STORAGE_DIR' AFTER processed_by,
  ADD COLUMN pdf_sha256 CHAR(64)     NULL COMMENT 'Of the signed file, checked on every download' AFTER pdf_path;

CREATE TABLE document_downloads (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  document_id    BIGINT UNSIGNED NOT NULL,
  user_id        INT UNSIGNED    NOT NULL,
  downloaded_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_document_downloads_document (document_id, downloaded_at),
  KEY ix_document_downloads_user (user_id),
  CONSTRAINT fk_document_downloads_document FOREIGN KEY (document_id) REFERENCES documents (id),
  CONSTRAINT fk_document_downloads_user     FOREIGN KEY (user_id)     REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

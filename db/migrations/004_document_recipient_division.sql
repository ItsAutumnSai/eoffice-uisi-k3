-- FR-09: the "Divisi/Penerima Tujuan" chosen while drafting a letter. Optional, and only
-- metadata printed on the letter: delivery to that division happens with KORIN (FR-11).
ALTER TABLE documents
  ADD COLUMN recipient_division_id INT UNSIGNED NULL AFTER category_id,
  ADD CONSTRAINT fk_documents_recipient_division FOREIGN KEY (recipient_division_id) REFERENCES divisions (id);

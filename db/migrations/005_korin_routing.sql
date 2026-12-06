-- FR-11: KORIN (korespondensi internal) routing. A row in document_recipients already lets
-- the receiving division open the letter; these columns record who sent it, from which
-- division, the disposition note, and when the receiving division first opened it.
ALTER TABLE document_recipients
  ADD COLUMN sender_division_id INT UNSIGNED NULL AFTER user_id,
  ADD COLUMN sent_by            INT UNSIGNED NULL AFTER sender_division_id,
  ADD COLUMN note               TEXT         NULL AFTER sent_by,
  ADD COLUMN read_at            DATETIME     NULL AFTER note,
  ADD UNIQUE KEY uq_document_recipients_division (document_id, division_id),
  ADD KEY ix_document_recipients_inbox (division_id, created_at),
  ADD CONSTRAINT fk_document_recipients_sender_division FOREIGN KEY (sender_division_id) REFERENCES divisions (id),
  ADD CONSTRAINT fk_document_recipients_sent_by FOREIGN KEY (sent_by) REFERENCES users (id);

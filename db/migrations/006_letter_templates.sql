-- Letter templates for "Buat Dokumen Baru". Every template prints on the UISI paper layout
-- (kop, form code, title, Yang terhormat / Dari / Lampiran / Perihal, signature block); a
-- template supplies the title, the form code, an optional default category and the starter
-- body. division_id NULL means shared with every division (managed by admins); otherwise
-- the template belongs to that division and its members made it.
CREATE TABLE letter_templates (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  division_id   INT UNSIGNED NULL COMMENT 'NULL = shared with every division',
  name          VARCHAR(150) NOT NULL,
  letter_title  VARCHAR(150) NOT NULL COMMENT 'Printed as the title, e.g. KORESPONDENSI INTERN',
  form_code     VARCHAR(50)  NULL COMMENT 'Form number in the top corner, e.g. FR/04-02 Rev. 01',
  category_id   INT UNSIGNED NULL COMMENT 'Suggested archive-code category',
  content       LONGTEXT     NOT NULL COMMENT 'Starter body (HTML)',
  created_by    INT UNSIGNED NULL,
  is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_letter_templates_division (division_id, is_active),
  CONSTRAINT fk_letter_templates_division FOREIGN KEY (division_id) REFERENCES divisions (id),
  CONSTRAINT fk_letter_templates_category FOREIGN KEY (category_id) REFERENCES document_categories (id),
  CONSTRAINT fk_letter_templates_created_by FOREIGN KEY (created_by) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A document keeps the title and form code it was written with, even if its template
-- changes later. attachment is the "Lampiran" line.
ALTER TABLE documents
  ADD COLUMN template_id  INT UNSIGNED NULL AFTER category_id,
  ADD COLUMN letter_title VARCHAR(150) NULL AFTER template_id,
  ADD COLUMN form_code    VARCHAR(50)  NULL AFTER letter_title,
  ADD COLUMN attachment   VARCHAR(255) NULL AFTER recipient_division_id,
  ADD CONSTRAINT fk_documents_template FOREIGN KEY (template_id) REFERENCES letter_templates (id);

-- Starter template: the UISI internal memo (Korespondensi Intern, form FR/04-02 Rev. 01).
INSERT INTO letter_templates (division_id, name, letter_title, form_code, content) VALUES (
  NULL,
  'Korespondensi Intern (KORIN)',
  'KORESPONDENSI INTERN',
  'FR/04-02 Rev. 01',
  CONCAT(
    '<p>Dengan hormat,</p>',
    '<p>Sehubungan dengan [jelaskan latar belakang], maka melalui Korin ini, kami [sampaikan maksud surat] dengan rincian sebagai berikut:</p>',
    '<ol><li><p>[Rincian pertama]</p></li><li><p>[Rincian kedua]</p></li><li><p>[Rincian ketiga]</p></li></ol>',
    '<p>[Keterangan tambahan, misalnya waktu dan tempat pelaksanaan.]</p>',
    '<p>Demikian [permohonan/pemberitahuan] ini yang dapat kami sampaikan. Atas perhatian dan kerjasamanya kami ucapkan terima kasih.</p>'
  )
);

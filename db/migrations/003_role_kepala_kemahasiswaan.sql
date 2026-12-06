-- New role "Kepala Kemahasiswaan" (head of student affairs). Its permissions are defined
-- in a later functional requirement; until then it has no approval rights (like STAFF).
ALTER TABLE users
  MODIFY role ENUM('STAFF','HEAD','STUDENT_AFFAIRS_HEAD') NOT NULL DEFAULT 'STAFF';

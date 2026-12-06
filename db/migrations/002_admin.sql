-- Admins manage users and divisions (admin page). An admin still belongs to a division
-- and keeps their normal STAFF/HEAD role there.
ALTER TABLE users ADD COLUMN is_admin BOOLEAN NOT NULL DEFAULT FALSE AFTER role;

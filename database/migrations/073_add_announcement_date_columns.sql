-- Announcement.startDate / endDate (league-service) were added to existing databases outside
-- the migrations, so a database built from scratch was missing them and league-service
-- (ddl-auto=validate) refused to start. No-op wherever the columns already exist.
-- Numbered 073 to stay clear of 071/072 in the open multi-league PR.
BEGIN;
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS start_date DATE;
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS end_date DATE;
COMMIT;

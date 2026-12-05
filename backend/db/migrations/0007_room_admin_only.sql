ALTER TABLE resources
  ADD COLUMN admin_booking_only boolean NOT NULL DEFAULT false;

UPDATE resources
SET admin_booking_only = true
WHERE type = 'SEMINAR_HALL' OR capacity > 100;

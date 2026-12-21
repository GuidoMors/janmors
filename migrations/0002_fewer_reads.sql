-- Finds photos that still have to be measured without reading the whole list. Holds only those, so it is nearly always empty.
CREATE INDEX IF NOT EXISTS photos_unmeasured ON photos (id) WHERE width IS NULL;

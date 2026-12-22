-- The list of photos and folders is no longer kept here: the browser reads it from Dropbox itself, and keeps it on the device.
-- What a gallery or a painted room needs of a photo (its version, its shape, its name) is kept with the gallery or the room.
CREATE TABLE IF NOT EXISTS painted (key TEXT PRIMARY KEY, photo TEXT NOT NULL, rev TEXT NOT NULL, show INTEGER NOT NULL DEFAULT 1);
INSERT OR IGNORE INTO painted SELECT r.key, r.photo, p.rev, r.show FROM rooms r JOIN photos p ON p.id = r.photo;

-- each work gets its version, shape and name; a work whose photo is gone is marked so
UPDATE galleries SET works = (
  SELECT json_group_array(json(x)) FROM (
    SELECT CASE
      WHEN p.id IS NULL OR p.width IS NULL OR p.width <= 0 OR p.height <= 0 THEN json_set(j.value, '$.gone', json('true'), '$.rev', '', '$.ar', 1, '$.name', '')
      ELSE json_set(j.value, '$.rev', p.rev, '$.ar', CAST(p.width AS REAL) / p.height, '$.name', COALESCE(p.title, NULLIF(rtrim(rtrim(p.name, replace(p.name, '.', '')), '.'), ''), p.name))
    END AS x
    FROM json_each(galleries.works) j LEFT JOIN photos p ON p.id = j.value ->> 'photo'
    ORDER BY j.key
  )
);
UPDATE galleries SET bg = bg || '~' || (SELECT rev FROM photos WHERE id = substr(galleries.bg, 7))
  WHERE bg LIKE 'photo-%' AND instr(bg, '~') = 0 AND EXISTS (SELECT 1 FROM photos WHERE id = substr(galleries.bg, 7));
UPDATE galleries SET bg = 'drawn' WHERE bg LIKE 'photo-%' AND instr(bg, '~') = 0;

-- titles given on the site become the file names in Dropbox; the timer does that a few at a time (server/photos.ts)
CREATE TABLE IF NOT EXISTS titles_todo (id TEXT PRIMARY KEY, title TEXT NOT NULL);
INSERT OR IGNORE INTO titles_todo SELECT id, title FROM photos
  WHERE title IS NOT NULL AND title <> COALESCE(NULLIF(rtrim(rtrim(name, replace(name, '.', '')), '.'), ''), name);

DROP TABLE IF EXISTS rooms;
DROP INDEX IF EXISTS photos_path;
DROP INDEX IF EXISTS photos_unmeasured;
DROP TABLE IF EXISTS photos;
DROP TABLE IF EXISTS folders;

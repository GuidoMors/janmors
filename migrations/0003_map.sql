-- The map of the loods on the Loodsloper page, as one piece of JSON. There is only ever one row.
CREATE TABLE IF NOT EXISTS loods_map (one INTEGER PRIMARY KEY CHECK (one = 1), data TEXT NOT NULL, version INTEGER NOT NULL);

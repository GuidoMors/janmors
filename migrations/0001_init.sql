-- The site applies these files itself on its first request (server/schema.ts). Keep every statement safe to run twice.
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
  lang TEXT NOT NULL DEFAULT 'nl' CHECK (lang IN ('nl', 'en')),
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS login_failures (who TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS login_failures_who ON login_failures (who, at);

-- One row: the connected Dropbox. The tokens are encrypted.
CREATE TABLE IF NOT EXISTS dropbox (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  account_name TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  access_token TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  cursor TEXT
);
-- What is in Dropbox, kept up to date by server/photos.ts. The files themselves stay in Dropbox.
CREATE TABLE IF NOT EXISTS folders (path_lower TEXT PRIMARY KEY, path TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY,          -- Dropbox file id without "id:"
  path TEXT NOT NULL,
  path_lower TEXT NOT NULL,
  folder TEXT NOT NULL,         -- path_lower of the folder, '' for the top
  name TEXT NOT NULL,
  title TEXT,                   -- NULL: use the file name
  rev TEXT NOT NULL,
  width INTEGER,                -- NULL: not measured yet, -1: Dropbox cannot make a picture of it
  height INTEGER,
  modified TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS photos_path ON photos (path_lower);

CREATE TABLE IF NOT EXISTS galleries (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  look TEXT NOT NULL,
  bg TEXT NOT NULL DEFAULT 'drawn',
  works TEXT NOT NULL,          -- JSON: [{ photo, title, spots: [{ b: [x, y, w, h], to }] }]
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
-- A painted version of a Loodsloper view, such as 'begin-main'
CREATE TABLE IF NOT EXISTS rooms (key TEXT PRIMARY KEY, photo TEXT NOT NULL, show INTEGER NOT NULL DEFAULT 1);
-- Places in a Loodsloper view that open a gallery. x, y, w, h are fractions of the picture.
CREATE TABLE IF NOT EXISTS openings (
  id TEXT PRIMARY KEY,
  room TEXT NOT NULL,
  x REAL NOT NULL, y REAL NOT NULL, w REAL NOT NULL, h REAL NOT NULL,
  gallery TEXT NOT NULL REFERENCES galleries (id) ON DELETE CASCADE
);

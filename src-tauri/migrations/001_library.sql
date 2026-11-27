CREATE TABLE library_folders (
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL UNIQUE
);

CREATE TABLE books (
  id INTEGER PRIMARY KEY,
  -- Hash of the text only, so editing metadata keeps the same book.
  fingerprint TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  -- shortcut: one name per line, move to an authors table when authors can be merged (0.5).
  authors TEXT NOT NULL,
  language TEXT,
  publisher TEXT,
  description TEXT,
  subjects TEXT NOT NULL,
  series TEXT,
  series_index REAL,
  cover TEXT,
  added_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE book_files (
  path TEXT PRIMARY KEY,
  folder_id INTEGER NOT NULL REFERENCES library_folders (id) ON DELETE CASCADE,
  book_id INTEGER REFERENCES books (id),
  size INTEGER NOT NULL,
  mtime INTEGER NOT NULL,
  missing INTEGER NOT NULL DEFAULT 0,
  error TEXT
);

CREATE INDEX book_files_book ON book_files (book_id);

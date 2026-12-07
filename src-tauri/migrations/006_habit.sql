-- Bookmarks and highlights. They hang from the book, which is identified by its text,
-- so they survive moving or renaming the file.
CREATE TABLE annotations (
  id INTEGER PRIMARY KEY,
  book_id INTEGER NOT NULL REFERENCES books (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('bookmark', 'highlight')),
  -- EPUB canonical fragment identifier of the place or the highlighted range.
  cfi TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '',
  quote TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  chapter TEXT NOT NULL DEFAULT '',
  fraction REAL NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE (book_id, kind, cfi)
);

-- Seconds actually spent reading, per book and local day (YYYY-MM-DD).
CREATE TABLE reading_time (
  book_id INTEGER NOT NULL REFERENCES books (id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  seconds INTEGER NOT NULL,
  PRIMARY KEY (book_id, day)
);

ALTER TABLE books ADD COLUMN rating INTEGER NOT NULL DEFAULT 0;
-- When the book was last finished.
ALTER TABLE books ADD COLUMN finished_at INTEGER;
-- A cover the user chose; it wins over the one in the file.
ALTER TABLE books ADD COLUMN custom_cover TEXT;

-- Finishing is noticed wherever the status changes.
CREATE TRIGGER books_finished AFTER UPDATE OF status ON books
WHEN new.status = 'read' AND old.status != 'read'
BEGIN
  UPDATE books SET finished_at = unixepoch() WHERE id = new.id;
END;

UPDATE books SET finished_at =
  (SELECT updated_at FROM progress WHERE progress.book_id = books.id)
WHERE status = 'read';

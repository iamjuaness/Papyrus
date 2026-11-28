CREATE TABLE authors (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  -- How the name sorts, such as "García Márquez, Gabriel"; the user may change it.
  sort_name TEXT NOT NULL
);

CREATE TABLE book_authors (
  book_id INTEGER NOT NULL REFERENCES books (id) ON DELETE CASCADE,
  author_id INTEGER NOT NULL REFERENCES authors (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  PRIMARY KEY (book_id, author_id)
);

CREATE INDEX book_authors_author ON book_authors (author_id);

-- Names merged into another author, so the variant never comes back on a rescan.
CREATE TABLE author_aliases (
  alias TEXT PRIMARY KEY COLLATE NOCASE,
  author_id INTEGER NOT NULL REFERENCES authors (id) ON DELETE CASCADE
);

ALTER TABLE books DROP COLUMN authors;
ALTER TABLE books ADD COLUMN published TEXT;
ALTER TABLE books ADD COLUMN isbn TEXT;

-- The reader's own data about a book: it lives only in Papyrus, never in the file.
ALTER TABLE books ADD COLUMN status TEXT NOT NULL DEFAULT 'unread'
  CHECK (status IN ('unread', 'reading', 'read', 'abandoned'));
ALTER TABLE books ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0;

CREATE TABLE collections (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE
);

CREATE TABLE collection_books (
  collection_id INTEGER NOT NULL REFERENCES collections (id) ON DELETE CASCADE,
  book_id INTEGER NOT NULL REFERENCES books (id) ON DELETE CASCADE,
  PRIMARY KEY (collection_id, book_id)
);

-- The file as it was before Papyrus first changed it.
CREATE TABLE backups (
  book_id INTEGER PRIMARY KEY REFERENCES books (id) ON DELETE CASCADE,
  file TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

UPDATE books SET status = CASE WHEN progress.fraction >= 0.99 THEN 'read' ELSE 'reading' END
FROM progress WHERE progress.book_id = books.id;

-- Read every book again, so authors, dates and ISBNs fill their new places.
UPDATE book_files SET mtime = -1;

-- Reading position of each book, as an EPUB CFI and the fraction already read.
CREATE TABLE progress (
    book_id INTEGER PRIMARY KEY REFERENCES books (id) ON DELETE CASCADE,
    location TEXT NOT NULL,
    fraction REAL NOT NULL,
    updated_at INTEGER NOT NULL
);

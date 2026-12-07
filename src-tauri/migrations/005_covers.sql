-- Read every book again: covers are found in more places and authors and series are
-- cleaned up. Books edited only in Papyrus keep their data (`locked`).
UPDATE book_files SET mtime = -1;

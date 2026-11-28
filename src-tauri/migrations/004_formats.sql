-- Metadata edited in Papyrus for a format that cannot store it in the file; a rescan keeps it.
ALTER TABLE books ADD COLUMN locked INTEGER NOT NULL DEFAULT 0;

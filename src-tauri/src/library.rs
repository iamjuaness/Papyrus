//! Keeps the database in step with the library folders. It never writes inside them.

use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};

use rusqlite::{Connection, params};
use serde::Serialize;
use walkdir::WalkDir;

use crate::epub;

/// How many imports happen between two progress notifications.
const PROGRESS_STEP: usize = 25;

#[derive(Serialize)]
pub struct Folder {
    pub id: i64,
    pub path: String,
    pub available: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Book {
    pub id: i64,
    pub title: String,
    pub authors: Vec<String>,
    pub series: Option<String>,
    pub series_index: Option<f64>,
    pub cover_path: Option<PathBuf>,
    pub available: bool,
    pub copies: usize,
}

#[derive(Serialize)]
pub struct FileError {
    pub path: String,
    pub reason: String,
}

#[derive(Default)]
pub struct ScanReport {
    pub changed: bool,
    /// A file could not be opened and is worth trying again soon.
    pub retry: bool,
}

struct KnownFile {
    size: i64,
    mtime: i64,
    missing: bool,
    error: Option<String>,
}

pub fn folders(conn: &Connection) -> rusqlite::Result<Vec<Folder>> {
    conn.prepare("SELECT id, path FROM library_folders ORDER BY path")?
        .query_map([], |row| {
            let path: String = row.get(1)?;
            Ok(Folder {
                id: row.get(0)?,
                available: Path::new(&path).is_dir(),
                path,
            })
        })?
        .collect()
}

pub fn add_folder(conn: &Connection, path: &Path) -> Result<(), String> {
    let text = path
        .to_str()
        .ok_or("La ruta tiene caracteres no válidos.")?;
    let overlaps = folders(conn)
        .map_err(|e| e.to_string())?
        .iter()
        .any(|f| path.starts_with(&f.path) || Path::new(&f.path).starts_with(path));
    if overlaps {
        return Err(
            "Esa carpeta ya está en la biblioteca, o contiene o está dentro de otra incluida."
                .into(),
        );
    }
    conn.execute("INSERT INTO library_folders (path) VALUES (?1)", [text])
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Forgets a folder. Books keep their data in case the folder is added again.
pub fn remove_folder(conn: &Connection, id: i64) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM library_folders WHERE id = ?1", [id])?;
    Ok(())
}

pub fn books(conn: &Connection, covers: &Path) -> rusqlite::Result<Vec<Book>> {
    let reachable: HashSet<i64> = folders(conn)?
        .into_iter()
        .filter(|f| f.available)
        .map(|f| f.id)
        .collect();
    let mut statement = conn.prepare(
        "SELECT b.id, b.title, b.authors, b.series, b.series_index, b.cover,
                f.folder_id, f.missing
         FROM books b JOIN book_files f ON f.book_id = b.id
         ORDER BY b.id",
    )?;
    let mut rows = statement.query([])?;
    let mut books: Vec<Book> = Vec::new();
    while let Some(row) = rows.next()? {
        let id = row.get(0)?;
        if books.last().is_none_or(|b| b.id != id) {
            let authors: String = row.get(2)?;
            let cover: Option<String> = row.get(5)?;
            books.push(Book {
                id,
                title: row.get(1)?,
                authors: authors.lines().map(str::to_owned).collect(),
                series: row.get(3)?,
                series_index: row.get(4)?,
                cover_path: cover.map(|name| covers.join(name)),
                available: false,
                copies: 0,
            });
        }
        let folder: i64 = row.get(6)?;
        let missing: bool = row.get(7)?;
        if let Some(book) = books.last_mut()
            && !missing
        {
            book.copies += 1;
            book.available |= reachable.contains(&folder);
        }
    }
    Ok(books)
}

pub fn file_errors(conn: &Connection) -> rusqlite::Result<Vec<FileError>> {
    conn.prepare(
        "SELECT path, error FROM book_files
         WHERE error IS NOT NULL AND missing = 0 ORDER BY path",
    )?
    .query_map([], |row| {
        Ok(FileError {
            path: row.get(0)?,
            reason: row.get(1)?,
        })
    })?
    .collect()
}

/// A readable copy of the book, if any of its files is still on disk.
pub fn book_file(conn: &Connection, id: i64) -> rusqlite::Result<Option<PathBuf>> {
    let paths: Vec<String> = conn
        .prepare(
            "SELECT path FROM book_files
             WHERE book_id = ?1 AND missing = 0 AND error IS NULL ORDER BY path",
        )?
        .query_map([id], |row| row.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(paths.into_iter().map(PathBuf::from).find(|p| p.is_file()))
}

#[derive(Serialize)]
pub struct Progress {
    pub location: String,
    pub fraction: f64,
}

pub fn progress(conn: &Connection, id: i64) -> rusqlite::Result<Option<Progress>> {
    let mut statement =
        conn.prepare("SELECT location, fraction FROM progress WHERE book_id = ?1")?;
    let mut rows = statement.query([id])?;
    rows.next()?
        .map(|row| {
            Ok(Progress {
                location: row.get(0)?,
                fraction: row.get(1)?,
            })
        })
        .transpose()
}

pub fn save_progress(conn: &Connection, id: i64, progress: &Progress) -> rusqlite::Result<()> {
    let now = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() as i64);
    conn.execute(
        "INSERT INTO progress (book_id, location, fraction, updated_at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (book_id) DO UPDATE SET
             location = excluded.location,
             fraction = excluded.fraction,
             updated_at = excluded.updated_at",
        params![id, progress.location, progress.fraction, now],
    )?;
    Ok(())
}

pub fn scan(
    conn: &Connection,
    covers: &Path,
    on_progress: &mut dyn FnMut(),
) -> rusqlite::Result<ScanReport> {
    let mut report = ScanReport::default();
    for folder in folders(conn)? {
        // A disconnected drive must not turn every book into a deleted one.
        if folder.available {
            scan_folder(conn, covers, &folder, &mut report, on_progress)?;
        }
    }
    // A missing path is only worth remembering while it is the last trace of a book.
    let removed = conn.execute(
        "DELETE FROM book_files WHERE missing = 1 AND (book_id IS NULL OR EXISTS (
             SELECT 1 FROM book_files other
             WHERE other.book_id = book_files.book_id AND other.missing = 0))",
        [],
    )?;
    report.changed |= removed > 0;
    Ok(report)
}

fn scan_folder(
    conn: &Connection,
    covers: &Path,
    folder: &Folder,
    report: &mut ScanReport,
    on_progress: &mut dyn FnMut(),
) -> rusqlite::Result<()> {
    let known: HashMap<String, KnownFile> = conn
        .prepare("SELECT path, size, mtime, missing, error FROM book_files WHERE folder_id = ?1")?
        .query_map([folder.id], |row| {
            let file = KnownFile {
                size: row.get(1)?,
                mtime: row.get(2)?,
                missing: row.get(3)?,
                error: row.get(4)?,
            };
            Ok((row.get(0)?, file))
        })?
        .collect::<rusqlite::Result<_>>()?;

    let mut seen = HashSet::new();
    let mut skipped: Vec<PathBuf> = Vec::new();
    let mut imported = 0;

    for entry in WalkDir::new(&folder.path) {
        let entry = match entry {
            Ok(entry) => entry,
            Err(error) => {
                // Without a path we cannot tell what was skipped, so nothing is marked missing.
                let path = error.path().unwrap_or(Path::new(&folder.path));
                skipped.push(path.to_path_buf());
                continue;
            }
        };
        let is_epub = entry.file_type().is_file()
            && entry
                .path()
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("epub"));
        let Some(path) = entry.path().to_str().filter(|_| is_epub) else {
            continue;
        };
        seen.insert(path.to_owned());

        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        let size = metadata.len() as i64;
        let mtime = metadata
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_nanos() as i64);
        let previous = known.get(path);

        // Files with errors are read again: a partial copy may be complete by now.
        if let Some(file) = previous
            && file.error.is_none()
            && file.size == size
            && file.mtime == mtime
        {
            if file.missing {
                conn.execute("UPDATE book_files SET missing = 0 WHERE path = ?1", [path])?;
                report.changed = true;
            }
            continue;
        }

        let result = epub::read(entry.path()).and_then(|book| {
            let cover = save_cover(covers, book.cover.as_ref()).map_err(epub::Error::Unreadable)?;
            Ok((book, cover))
        });
        match result {
            Ok((book, cover)) => {
                let book_id = save_book(conn, &book, cover.as_deref())?;
                conn.execute(
                    "INSERT INTO book_files (path, folder_id, book_id, size, mtime)
                     VALUES (?1, ?2, ?3, ?4, ?5)
                     ON CONFLICT (path) DO UPDATE SET folder_id = ?2, book_id = ?3,
                         size = ?4, mtime = ?5, missing = 0, error = NULL",
                    params![path, folder.id, book_id, size, mtime],
                )?;
                report.changed = true;
                imported += 1;
                if imported % PROGRESS_STEP == 0 {
                    on_progress();
                }
            }
            Err(error) => {
                report.retry |= matches!(error, epub::Error::Unreadable(_));
                let reason = error.to_string();
                report.changed |=
                    previous.is_none_or(|f| f.missing || f.error.as_ref() != Some(&reason));
                // `book_id` is left alone so a file that breaks keeps its book.
                conn.execute(
                    "INSERT INTO book_files (path, folder_id, size, mtime, error)
                     VALUES (?1, ?2, ?3, ?4, ?5)
                     ON CONFLICT (path) DO UPDATE SET folder_id = ?2,
                         size = ?3, mtime = ?4, missing = 0, error = ?5",
                    params![path, folder.id, size, mtime, reason],
                )?;
            }
        }
    }

    // The folder may have been disconnected while it was being read.
    if !Path::new(&folder.path).is_dir() {
        return Ok(());
    }
    for (path, file) in &known {
        let unread = skipped.iter().any(|dir| Path::new(path).starts_with(dir));
        if !file.missing && !seen.contains(path) && !unread {
            conn.execute("UPDATE book_files SET missing = 1 WHERE path = ?1", [path])?;
            report.changed = true;
        }
    }
    Ok(())
}

/// Stores the cover under the hash of its content and returns the file name.
fn save_cover(covers: &Path, cover: Option<&epub::Cover>) -> std::io::Result<Option<String>> {
    let Some(cover) = cover else {
        return Ok(None);
    };
    let hash = blake3::hash(&cover.bytes).to_hex();
    let name = format!("{hash}.{}", cover.extension);
    let target = covers.join(&name);
    if !target.exists() {
        fs::write(target, &cover.bytes)?;
    }
    Ok(Some(name))
}

fn save_book(conn: &Connection, book: &epub::Book, cover: Option<&str>) -> rusqlite::Result<i64> {
    conn.query_row(
        "INSERT INTO books (fingerprint, title, authors, language, publisher, description,
             subjects, series, series_index, cover)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
         ON CONFLICT (fingerprint) DO UPDATE SET title = ?2, authors = ?3, language = ?4,
             publisher = ?5, description = ?6, subjects = ?7, series = ?8,
             series_index = ?9, cover = ?10
         RETURNING id",
        params![
            book.fingerprint,
            book.title,
            book.authors.join("\n"),
            book.language,
            book.publisher,
            book.description,
            book.subjects.join("\n"),
            book.series,
            book.series_index,
            cover,
        ],
        |row| row.get(0),
    )
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;
    use crate::{
        db,
        epub::tests::{write_epub, write_zip},
    };

    struct Library {
        conn: Connection,
        data: TempDir,
        root: TempDir,
    }

    impl Library {
        fn new() -> Self {
            let data = tempfile::tempdir().unwrap();
            let root = tempfile::tempdir().unwrap();
            let conn = db::open(&data.path().join("library.db")).unwrap();
            add_folder(&conn, root.path()).unwrap();
            Self { conn, data, root }
        }

        fn path(&self, name: &str) -> PathBuf {
            self.root.path().join(name)
        }

        fn add(&self, name: &str, title: &str, text: &str) {
            let metadata = format!("<dc:title>{title}</dc:title>");
            write_epub(&self.path(name), &metadata, text);
        }

        fn scan(&self) -> ScanReport {
            scan(&self.conn, self.data.path(), &mut || {}).unwrap()
        }

        fn books(&self) -> Vec<Book> {
            books(&self.conn, self.data.path()).unwrap()
        }
    }

    #[test]
    fn a_new_book_appears_and_moving_it_does_not_duplicate_it() {
        let library = Library::new();
        library.add("a.epub", "Uno", "texto");
        assert!(library.scan().changed);
        let id = library.books()[0].id;
        assert!(library.books()[0].cover_path.as_ref().unwrap().is_file());
        assert!(!library.scan().changed);

        fs::create_dir(library.path("Autor")).unwrap();
        fs::rename(library.path("a.epub"), library.path("Autor/b.epub")).unwrap();
        library.scan();

        let books = library.books();
        assert_eq!(books.len(), 1);
        assert_eq!(books[0].id, id);
        assert_eq!(books[0].copies, 1);
        assert!(books[0].available);
    }

    #[test]
    fn editing_metadata_keeps_the_same_book() {
        let library = Library::new();
        library.add("a.epub", "Uno", "texto");
        library.scan();
        let id = library.books()[0].id;

        library.add("a.epub", "Un título mucho más largo", "texto");
        library.scan();

        let books = library.books();
        assert_eq!(books.len(), 1);
        assert_eq!(books[0].id, id);
        assert_eq!(books[0].title, "Un título mucho más largo");
    }

    #[test]
    fn a_deleted_file_is_unavailable_and_comes_back() {
        let library = Library::new();
        library.add("a.epub", "Uno", "texto");
        library.scan();
        let bytes = fs::read(library.path("a.epub")).unwrap();

        fs::remove_file(library.path("a.epub")).unwrap();
        library.scan();
        assert_eq!(library.books().len(), 1);
        assert!(!library.books()[0].available);

        fs::write(library.path("a.epub"), bytes).unwrap();
        library.scan();
        assert!(library.books()[0].available);
        assert_eq!(library.books()[0].copies, 1);
    }

    #[test]
    fn a_disconnected_folder_marks_nothing_as_missing() {
        let library = Library::new();
        library.add("a.epub", "Uno", "texto");
        library.scan();
        let offline = library.root.path().with_extension("offline");
        fs::rename(library.root.path(), &offline).unwrap();

        assert!(!library.scan().changed);
        assert!(!library.books()[0].available);

        fs::rename(&offline, library.root.path()).unwrap();
        assert!(!library.scan().changed);
        assert!(library.books()[0].available);
    }

    #[test]
    fn duplicates_share_one_book() {
        let library = Library::new();
        library.add("a.epub", "Uno", "texto");
        library.add("b.epub", "Uno", "texto");
        library.scan();
        assert_eq!(library.books().len(), 1);
        assert_eq!(library.books()[0].copies, 2);

        fs::remove_file(library.path("a.epub")).unwrap();
        library.scan();
        assert_eq!(library.books()[0].copies, 1);
    }

    #[test]
    fn bad_files_are_listed_without_stopping_the_scan() {
        let library = Library::new();
        library.add("bueno.epub", "Uno", "texto");
        fs::write(library.path("roto.epub"), "a medio copiar").unwrap();
        write_zip(
            &library.path("drm.epub"),
            &[(
                "META-INF/encryption.xml",
                br#"<encryption><EncryptionMethod Algorithm="aes"/></encryption>"#,
            )],
        );
        library.scan();

        assert_eq!(library.books().len(), 1);
        let errors = file_errors(&library.conn).unwrap();
        assert_eq!(errors.len(), 2);
        assert!(errors.iter().any(|e| e.reason.contains("DRM")));
        assert!(!library.scan().changed);

        library.add("roto.epub", "Dos", "otro texto");
        library.scan();
        assert_eq!(library.books().len(), 2);
        assert_eq!(file_errors(&library.conn).unwrap().len(), 1);
    }

    #[test]
    fn overlapping_folders_are_rejected_and_removal_hides_books() {
        let library = Library::new();
        let parent = library.root.path().parent().unwrap();
        assert!(add_folder(&library.conn, &library.path("dentro")).is_err());
        assert!(add_folder(&library.conn, parent).is_err());
        library.add("a.epub", "Uno", "texto");
        library.scan();

        let id = folders(&library.conn).unwrap()[0].id;
        remove_folder(&library.conn, id).unwrap();

        assert!(library.books().is_empty());
        assert!(library.path("a.epub").is_file());
    }

    #[test]
    fn progress_follows_the_book_when_its_file_moves() {
        let library = Library::new();
        library.add("a.epub", "Uno", "texto");
        library.scan();
        let id = library.books()[0].id;
        assert!(progress(&library.conn, id).unwrap().is_none());

        let saved = |location: &str, fraction| Progress {
            location: location.into(),
            fraction,
        };
        save_progress(&library.conn, id, &saved("epubcfi(/6/2!/4/2)", 0.1)).unwrap();
        save_progress(&library.conn, id, &saved("epubcfi(/6/4!/4/2)", 0.4)).unwrap();
        fs::rename(library.path("a.epub"), library.path("b.epub")).unwrap();
        library.scan();

        let found = progress(&library.conn, id).unwrap().unwrap();
        assert_eq!(found.location, "epubcfi(/6/4!/4/2)");
        assert_eq!(found.fraction, 0.4);
        assert_eq!(
            book_file(&library.conn, id).unwrap(),
            Some(library.path("b.epub"))
        );

        fs::remove_file(library.path("b.epub")).unwrap();
        library.scan();
        assert_eq!(book_file(&library.conn, id).unwrap(), None);
    }
}

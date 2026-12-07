//! Keeps the database in step with the library folders. The only writes inside them are
//! metadata edits the user asks for, made through `edit_book` and `restore_original`.

use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};

use rusqlite::{Connection, OptionalExtension, params, types::FromSql};
use serde::Serialize;
use walkdir::WalkDir;

use crate::{
    epub::{self, Creator, Metadata},
    formats::{self, Format},
};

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
    pub subjects: Vec<String>,
    pub series: Option<String>,
    pub series_index: Option<f64>,
    pub cover_path: Option<PathBuf>,
    pub available: bool,
    pub copies: usize,
    pub status: String,
    pub favorite: bool,
    pub collections: Vec<i64>,
    /// Fraction read, from 0 to 1, once the book has been opened.
    pub progress: Option<f64>,
    pub last_read: Option<i64>,
    pub added_at: i64,
    /// File size in bytes, which the shelf turns into the thickness of the spine.
    pub size: i64,
    pub format: &'static str,
    /// Stars from 1 to 5; 0 when unrated.
    pub rating: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Author {
    pub id: i64,
    pub name: String,
    pub sort_name: String,
    pub books: i64,
}

#[derive(Serialize)]
pub struct Collection {
    pub id: i64,
    pub name: String,
    pub books: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Details {
    pub meta: Metadata,
    /// An original to go back to: a copy of the file, or the file's own metadata.
    pub has_backup: bool,
    /// Whether edits go into the file; otherwise they stay in Papyrus only.
    pub writable: bool,
}

pub const STATUSES: [&str; 4] = ["unread", "reading", "read", "abandoned"];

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
    let mut authors = grouped::<String>(
        conn,
        "SELECT ba.book_id, a.name FROM book_authors ba JOIN authors a ON a.id = ba.author_id
         ORDER BY ba.book_id, ba.position",
    )?;
    let mut collections = grouped::<i64>(
        conn,
        "SELECT book_id, collection_id FROM collection_books ORDER BY collection_id",
    )?;
    let mut statement = conn.prepare(
        "SELECT b.id, b.title, b.subjects, b.series, b.series_index,
                COALESCE(b.custom_cover, b.cover), b.status,
                b.favorite, b.added_at, p.fraction, p.updated_at, f.folder_id, f.missing,
                f.size, f.path, b.rating
         FROM books b JOIN book_files f ON f.book_id = b.id
         LEFT JOIN progress p ON p.book_id = b.id
         ORDER BY b.id",
    )?;
    let mut rows = statement.query([])?;
    let mut books: Vec<Book> = Vec::new();
    while let Some(row) = rows.next()? {
        let id = row.get(0)?;
        if books.last().is_none_or(|b| b.id != id) {
            let subjects: String = row.get(2)?;
            let cover: Option<String> = row.get(5)?;
            let path: String = row.get(14)?;
            books.push(Book {
                id,
                title: row.get(1)?,
                authors: authors.remove(&id).unwrap_or_default(),
                subjects: subjects.lines().map(str::to_owned).collect(),
                series: row.get(3)?,
                series_index: row.get(4)?,
                cover_path: cover.map(|name| covers.join(name)),
                available: false,
                copies: 0,
                status: row.get(6)?,
                favorite: row.get(7)?,
                collections: collections.remove(&id).unwrap_or_default(),
                added_at: row.get(8)?,
                progress: row.get(9)?,
                last_read: row.get(10)?,
                size: row.get(13)?,
                format: Format::of(Path::new(&path)).map_or("epub", Format::name),
                rating: row.get(15)?,
            });
        }
        let folder: i64 = row.get(11)?;
        let missing: bool = row.get(12)?;
        if let Some(book) = books.last_mut()
            && !missing
        {
            book.copies += 1;
            book.available |= reachable.contains(&folder);
        }
    }
    Ok(books)
}

/// Rows of `(book id, value)` gathered per book.
fn grouped<T: FromSql>(conn: &Connection, sql: &str) -> rusqlite::Result<HashMap<i64, Vec<T>>> {
    let mut map: HashMap<i64, Vec<T>> = HashMap::new();
    let mut statement = conn.prepare(sql)?;
    let mut rows = statement.query([])?;
    while let Some(row) = rows.next()? {
        map.entry(row.get(0)?).or_default().push(row.get(1)?);
    }
    Ok(map)
}

pub fn authors(conn: &Connection) -> rusqlite::Result<Vec<Author>> {
    conn.prepare(
        "SELECT a.id, a.name, a.sort_name, COUNT(*) FROM authors a
         JOIN book_authors ba ON ba.author_id = a.id
         GROUP BY a.id ORDER BY a.sort_name COLLATE NOCASE",
    )?
    .query_map([], |row| {
        Ok(Author {
            id: row.get(0)?,
            name: row.get(1)?,
            sort_name: row.get(2)?,
            books: row.get(3)?,
        })
    })?
    .collect()
}

pub fn set_author_sort(conn: &Connection, id: i64, sort_name: &str) -> Result<(), String> {
    let sort_name = clean(sort_name, 200, "El nombre ordenable")?.ok_or("Falta el nombre.")?;
    conn.execute(
        "UPDATE authors SET sort_name = ?2 WHERE id = ?1",
        params![id, sort_name],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Folds `from` into `into`. Its name becomes an alias, so books that still carry it in
/// their files keep landing on `into` after every rescan.
pub fn merge_authors(conn: &mut Connection, from: i64, into: i64) -> rusqlite::Result<()> {
    if from == into {
        return Ok(());
    }
    let tx = conn.transaction()?;
    tx.execute(
        "INSERT OR REPLACE INTO author_aliases (alias, author_id)
         SELECT name, ?2 FROM authors WHERE id = ?1 AND EXISTS (SELECT 1 FROM authors WHERE id = ?2)",
        [from, into],
    )?;
    tx.execute(
        "UPDATE author_aliases SET author_id = ?2 WHERE author_id = ?1",
        [from, into],
    )?;
    tx.execute(
        "INSERT OR IGNORE INTO book_authors (book_id, author_id, position)
         SELECT book_id, ?2, position FROM book_authors WHERE author_id = ?1",
        [from, into],
    )?;
    tx.execute("DELETE FROM authors WHERE id = ?1", [from])?;
    tx.commit()
}

/// "Gabriel García Márquez" sorts as "Márquez, Gabriel García" until the user corrects it.
fn default_sort(name: &str) -> String {
    // "Varios autores" is not a person.
    if name.to_lowercase().starts_with("varios ") {
        return name.to_owned();
    }
    match name.rsplit_once(' ') {
        Some((first, last)) if !name.contains(',') => format!("{last}, {first}"),
        _ => name.to_owned(),
    }
}

fn author_id(conn: &Connection, author: &Creator) -> rusqlite::Result<i64> {
    let known = conn
        .query_row(
            "SELECT author_id FROM author_aliases WHERE alias = ?1
             UNION ALL SELECT id FROM authors WHERE name = ?1 LIMIT 1",
            [&author.name],
            |row| row.get(0),
        )
        .optional()?;
    match known {
        Some(id) => Ok(id),
        None => conn.query_row(
            "INSERT INTO authors (name, sort_name) VALUES (?1, ?2) RETURNING id",
            params![
                author.name,
                author
                    .file_as
                    .clone()
                    .unwrap_or_else(|| default_sort(&author.name))
            ],
            |row| row.get(0),
        ),
    }
}

pub fn collections(conn: &Connection) -> rusqlite::Result<Vec<Collection>> {
    conn.prepare(
        "SELECT c.id, c.name, COUNT(cb.book_id) FROM collections c
         LEFT JOIN collection_books cb ON cb.collection_id = c.id
         GROUP BY c.id ORDER BY c.name COLLATE NOCASE",
    )?
    .query_map([], |row| {
        Ok(Collection {
            id: row.get(0)?,
            name: row.get(1)?,
            books: row.get(2)?,
        })
    })?
    .collect()
}

pub fn create_collection(conn: &Connection, name: &str) -> Result<(), String> {
    let name = clean(name, 100, "El nombre")?.ok_or("Falta el nombre.")?;
    conn.execute("INSERT INTO collections (name) VALUES (?1)", [name])
        .map_err(|_| "Ya hay una colección con ese nombre.".to_owned())?;
    Ok(())
}

pub fn delete_collection(conn: &Connection, id: i64) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM collections WHERE id = ?1", [id])?;
    Ok(())
}

pub fn set_in_collection(
    conn: &Connection,
    collection: i64,
    book: i64,
    member: bool,
) -> rusqlite::Result<()> {
    let sql = if member {
        "INSERT OR IGNORE INTO collection_books (collection_id, book_id) VALUES (?1, ?2)"
    } else {
        "DELETE FROM collection_books WHERE collection_id = ?1 AND book_id = ?2"
    };
    conn.execute(sql, [collection, book])?;
    Ok(())
}

pub fn set_status(conn: &Connection, id: i64, status: &str) -> Result<(), String> {
    if !STATUSES.contains(&status) {
        return Err("Estado no válido.".into());
    }
    conn.execute(
        "UPDATE books SET status = ?2 WHERE id = ?1",
        params![id, status],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// A book finished before it reached Papyrus: read, but with no date, so it does not
/// count among the books finished this year.
pub fn mark_read_before(conn: &Connection, id: i64) -> rusqlite::Result<()> {
    let tx = conn.unchecked_transaction()?;
    tx.execute("UPDATE books SET status = 'read' WHERE id = ?1", [id])?;
    // A second statement: the trigger on the status has just dated it.
    tx.execute("UPDATE books SET finished_at = NULL WHERE id = ?1", [id])?;
    tx.commit()
}

pub fn set_favorite(conn: &Connection, id: i64, favorite: bool) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE books SET favorite = ?2 WHERE id = ?1",
        params![id, favorite],
    )?;
    Ok(())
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

/// Every readable copy of the book that is still on disk.
fn book_files(conn: &Connection, id: i64) -> rusqlite::Result<Vec<PathBuf>> {
    let paths: Vec<String> = conn
        .prepare(
            "SELECT path FROM book_files
             WHERE book_id = ?1 AND missing = 0 AND error IS NULL ORDER BY path",
        )?
        .query_map([id], |row| row.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(paths
        .into_iter()
        .map(PathBuf::from)
        .filter(|p| p.is_file())
        .collect())
}

/// A readable copy of the book, if any of its files is still on disk.
pub fn book_file(conn: &Connection, id: i64) -> rusqlite::Result<Option<PathBuf>> {
    Ok(book_files(conn, id)?.into_iter().next())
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
    // Opening a book starts it; reaching its last page finishes it, unless it was dropped.
    conn.execute(
        "UPDATE books SET status = CASE
             WHEN ?2 >= 0.99 AND status != 'abandoned' THEN 'read'
             WHEN status = 'unread' THEN 'reading'
             ELSE status END
         WHERE id = ?1",
        params![id, progress.fraction],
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
        let format = Format::of(entry.path()).filter(|_| entry.file_type().is_file());
        let (Some(format), Some(path)) = (format, entry.path().to_str()) else {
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

        let result = formats::read(entry.path(), format).and_then(|mut book| {
            let cover = save_cover(covers, book.cover.as_ref()).map_err(epub::Error::Unreadable)?;
            formats::tidy(&mut book.meta, entry.path());
            if book.meta.series.is_none()
                && let Some((series, index)) =
                    series_from_place(Path::new(&folder.path), entry.path())
            {
                book.meta.series = Some(series);
                book.meta.series_index = index;
            }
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

/// Largest cover the interface may hand over, for books whose file has none.
const MAX_DRAWN_COVER: usize = 4 * 1024 * 1024;

/// Keeps a cover drawn by the interface (the first page of a PDF). A cover the file
/// itself provides is never replaced.
pub fn set_drawn_cover(
    conn: &Connection,
    covers: &Path,
    id: i64,
    bytes: Vec<u8>,
) -> Result<(), String> {
    if bytes.len() > MAX_DRAWN_COVER {
        return Err("La portada es demasiado grande.".into());
    }
    let extension = epub::image_extension(&bytes).ok_or("La portada no es una imagen.")?;
    let cover = epub::Cover { bytes, extension };
    let name = save_cover(covers, Some(&cover)).map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE books SET cover = ?2 WHERE id = ?1 AND cover IS NULL",
        params![id, name],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Uses an image the user picked as the cover, or goes back to the file's own with
/// `None`. The book file is not touched.
pub fn set_custom_cover(
    conn: &Connection,
    covers: &Path,
    id: i64,
    image: Option<&Path>,
) -> Result<(), String> {
    let name = match image {
        Some(path) => {
            let size = fs::metadata(path).map_err(|e| e.to_string())?.len();
            if size > MAX_PICKED_COVER {
                return Err("La imagen es demasiado grande (máximo 20 MB).".into());
            }
            let bytes = fs::read(path).map_err(|e| e.to_string())?;
            let extension = epub::image_extension(&bytes)
                .ok_or("La portada debe ser JPEG, PNG, GIF o WebP.")?;
            let cover = epub::Cover { bytes, extension };
            save_cover(covers, Some(&cover)).map_err(|e| e.to_string())?
        }
        None => None,
    };
    conn.execute(
        "UPDATE books SET custom_cover = ?2 WHERE id = ?1",
        params![id, name],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

const MAX_PICKED_COVER: u64 = 20 * 1024 * 1024;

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

/// The series a book without one gets from its place on disk: a Calibre `metadata.opf`
/// beside it, or folders laid out as `Author/Series/01 - Title.epub`.
fn series_from_place(root: &Path, file: &Path) -> Option<(String, Option<f64>)> {
    let sidecar = file.with_file_name("metadata.opf");
    if fs::metadata(&sidecar).is_ok_and(|m| m.len() < 1024 * 1024)
        && let Some(series) = fs::read_to_string(&sidecar)
            .ok()
            .and_then(|xml| epub::sidecar_series(&xml))
    {
        return Some(series);
    }
    let relative = file.strip_prefix(root).ok()?;
    if relative.components().count() < 3 {
        return None;
    }
    let series = relative.parent()?.file_name()?.to_str()?;
    let index = leading_number(file.file_stem()?.to_str()?)?;
    Some((series.to_owned(), Some(index)))
}

/// "01 - Título" gives 1 and "2,5. Título" gives 2.5; a bare "1984" is a title, not a number.
fn leading_number(stem: &str) -> Option<f64> {
    let end = stem
        .find(|c: char| !(c.is_ascii_digit() || c == '.' || c == ','))
        .unwrap_or(stem.len());
    let (number, rest) = stem.split_at(end);
    let separated = number.ends_with(['.', ',']) || rest.starts_with([' ', '-', '–', '_']);
    let number = number.trim_end_matches(['.', ',']);
    if number.is_empty() || !separated || rest.trim().is_empty() {
        return None;
    }
    number.replace(',', ".").parse().ok()
}

fn save_book(conn: &Connection, book: &epub::Book, cover: Option<&str>) -> rusqlite::Result<i64> {
    // Metadata edited in Papyrus for a format that cannot hold it wins over the file.
    let locked: Option<i64> = conn
        .query_row(
            "SELECT id FROM books WHERE fingerprint = ?1 AND locked = 1",
            [&book.fingerprint],
            |row| row.get(0),
        )
        .optional()?;
    if let Some(id) = locked {
        return Ok(id);
    }
    let meta = &book.meta;
    let id = conn.query_row(
        "INSERT INTO books (fingerprint, title, language, publisher, description,
             subjects, series, series_index, cover, published, isbn)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
         ON CONFLICT (fingerprint) DO UPDATE SET title = ?2, language = ?3,
             publisher = ?4, description = ?5, subjects = ?6, series = ?7,
             series_index = ?8, cover = COALESCE(?9, cover), published = ?10, isbn = ?11
         RETURNING id",
        params![
            book.fingerprint,
            meta.title,
            meta.language,
            meta.publisher,
            meta.description,
            meta.subjects.join("\n"),
            meta.series,
            meta.series_index,
            cover,
            meta.published,
            meta.isbn,
        ],
        |row| row.get(0),
    )?;
    save_authors(conn, id, &meta.authors)?;
    Ok(id)
}

fn save_authors(conn: &Connection, id: i64, authors: &[Creator]) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM book_authors WHERE book_id = ?1", [id])?;
    for (position, author) in authors.iter().enumerate() {
        conn.execute(
            "INSERT OR IGNORE INTO book_authors (book_id, author_id, position)
             VALUES (?1, ?2, ?3)",
            params![id, author_id(conn, author)?, position as i64],
        )?;
    }
    Ok(())
}

/// The format of the book's first readable copy.
fn format_of(conn: &Connection, id: i64) -> Result<Format, String> {
    book_files(conn, id)
        .map_err(|e| e.to_string())?
        .first()
        .and_then(|p| Format::of(p))
        .ok_or_else(|| "El archivo del libro no está disponible.".into())
}

/// The metadata as Papyrus holds it, ready to edit. Authors carry their sort names.
pub fn details(conn: &Connection, id: i64) -> rusqlite::Result<Details> {
    let authors = conn
        .prepare(
            "SELECT a.name, a.sort_name FROM book_authors ba JOIN authors a ON a.id = ba.author_id
             WHERE ba.book_id = ?1 ORDER BY ba.position",
        )?
        .query_map([id], |row| {
            Ok(Creator {
                name: row.get(0)?,
                file_as: row.get(1)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    let writable = format_of(conn, id).is_ok_and(Format::writable);
    conn.query_row(
        "SELECT title, subjects, series, series_index, description, language, publisher,
                published, isbn, locked OR EXISTS (SELECT 1 FROM backups WHERE book_id = ?1)
         FROM books WHERE id = ?1",
        [id],
        |row| {
            let subjects: String = row.get(1)?;
            Ok(Details {
                meta: Metadata {
                    title: row.get(0)?,
                    authors,
                    subjects: subjects.lines().map(str::to_owned).collect(),
                    series: row.get(2)?,
                    series_index: row.get(3)?,
                    description: row.get(4)?,
                    language: row.get(5)?,
                    publisher: row.get(6)?,
                    published: row.get(7)?,
                    isbn: row.get(8)?,
                },
                has_backup: row.get(9)?,
                writable,
            })
        },
    )
}

/// Trims text from the web view and refuses what is too long. XML cannot hold most
/// control characters, and it turns `\r\n` into `\n`, so both are normalized here.
fn clean(text: &str, max: usize, what: &str) -> Result<Option<String>, String> {
    let text: String = text
        .replace("\r\n", "\n")
        .chars()
        .map(|c| if c == '\r' { '\n' } else { c })
        .filter(|&c| c >= ' ' || c == '\n' || c == '\t')
        .collect();
    let text = text.trim();
    if text.chars().count() > max {
        return Err(format!(
            "{what} es demasiado largo (máximo {max} caracteres)."
        ));
    }
    Ok((!text.is_empty()).then(|| text.to_owned()))
}

fn normalize(conn: &Connection, input: Metadata) -> Result<Metadata, String> {
    let optional = |text: Option<String>, max, what| clean(&text.unwrap_or_default(), max, what);
    let title = clean(&input.title, 500, "El título")?.ok_or("El título no puede quedar vacío.")?;

    let mut authors: Vec<Creator> = Vec::new();
    for author in input.authors.iter().take(20) {
        let Some(name) = clean(&author.name, 200, "El nombre del autor")? else {
            continue;
        };
        if authors.iter().any(|a| a.name.eq_ignore_ascii_case(&name)) {
            continue;
        }
        // The sort name is the one kept for that author, so every book agrees.
        let sort: Option<String> = conn
            .query_row(
                "SELECT a.sort_name FROM authors a WHERE a.name = ?1
                 UNION ALL SELECT a.sort_name FROM author_aliases x
                     JOIN authors a ON a.id = x.author_id WHERE x.alias = ?1 LIMIT 1",
                [&name],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        authors.push(Creator {
            file_as: Some(sort.unwrap_or_else(|| default_sort(&name))),
            name,
        });
    }

    let mut subjects: Vec<String> = Vec::new();
    for subject in input.subjects.iter().take(50) {
        if let Some(subject) = clean(subject, 100, "Un género")?
            && !subjects.iter().any(|s| s.eq_ignore_ascii_case(&subject))
        {
            subjects.push(subject);
        }
    }

    let series = optional(input.series, 200, "La saga")?;
    let series_index = match (&series, input.series_index) {
        (Some(_), Some(i)) if !(0.0..=9999.0).contains(&i) => {
            return Err("El número en la saga debe estar entre 0 y 9999.".into());
        }
        (Some(_), index) => index,
        (None, _) => None,
    };
    let isbn = match optional(input.isbn, 30, "El ISBN")? {
        Some(raw) => {
            let isbn: String = raw
                .chars()
                .filter(|c| c.is_ascii_alphanumeric())
                .collect::<String>()
                .to_uppercase();
            let digits = isbn.trim_end_matches('X');
            if !(isbn.len() == 10 || isbn.len() == 13)
                || !digits.chars().all(|c| c.is_ascii_digit())
                || isbn.len() - digits.len() > 1
            {
                return Err("El ISBN debe tener 10 o 13 cifras.".into());
            }
            Some(isbn)
        }
        None => None,
    };

    Ok(Metadata {
        title,
        authors,
        subjects,
        series,
        series_index,
        description: optional(input.description, 20_000, "La descripción")?,
        language: optional(input.language, 35, "El idioma")?,
        publisher: optional(input.publisher, 200, "La editorial")?,
        published: optional(input.published, 50, "La fecha")?,
        isbn,
    })
}

fn fingerprint(conn: &Connection, id: i64) -> Result<String, String> {
    conn.query_row("SELECT fingerprint FROM books WHERE id = ?1", [id], |row| {
        row.get(0)
    })
    .map_err(|_| "El libro no existe.".to_owned())
}

/// Copies of the book that can be changed, or the reason why they cannot.
fn writable_files(conn: &Connection, id: i64) -> Result<Vec<PathBuf>, String> {
    let files = book_files(conn, id).map_err(|e| e.to_string())?;
    if files.is_empty() {
        return Err("El archivo del libro no está disponible.".into());
    }
    for file in &files {
        let readonly = fs::metadata(file)
            .map_err(|e| e.to_string())?
            .permissions()
            .readonly();
        if readonly {
            return Err(format!("El archivo es de solo lectura: {}", file.display()));
        }
    }
    Ok(files)
}

/// Writes the metadata into every copy of the book, keeping the first original aside.
pub fn edit_book(
    conn: &Connection,
    backups: &Path,
    id: i64,
    input: Metadata,
) -> Result<(), String> {
    let meta = normalize(conn, input)?;
    let format = format_of(conn, id)?;
    if !format.writable() {
        return keep_in_library(conn, id, &meta);
    }
    let files = writable_files(conn, id)?;
    let fingerprint = fingerprint(conn, id)?;

    let has_backup = conn
        .query_row("SELECT 1 FROM backups WHERE book_id = ?1", [id], |_| Ok(()))
        .optional()
        .map_err(|e| e.to_string())?
        .is_some();
    if !has_backup {
        fs::create_dir_all(backups).map_err(|e| e.to_string())?;
        let name = files[0]
            .file_name()
            .map_or_else(|| "libro.epub".into(), |n| n.to_string_lossy().into_owned());
        let backup = backups.join(format!("{id}-{name}"));
        fs::copy(&files[0], &backup)
            .map_err(|e| format!("No se pudo guardar la copia del original: {e}"))?;
        conn.execute(
            "INSERT INTO backups (book_id, file) VALUES (?1, ?2)",
            params![id, backup.to_string_lossy()],
        )
        .map_err(|e| e.to_string())?;
    }

    for file in &files {
        replace_safely(file, format, &fingerprint, Some(&meta), |tmp| {
            formats::write_metadata(file, tmp, format, &meta).map_err(|e| e.to_string())
        })?;
    }
    Ok(())
}

/// For formats that cannot hold metadata: the edit lives in the library, and rescans
/// leave it alone until the user goes back to the file's own data.
fn keep_in_library(conn: &Connection, id: i64, meta: &Metadata) -> Result<(), String> {
    let text = |e: rusqlite::Error| e.to_string();
    conn.execute(
        "UPDATE books SET title = ?2, language = ?3, publisher = ?4, description = ?5,
             subjects = ?6, series = ?7, series_index = ?8, published = ?9, isbn = ?10,
             locked = 1
         WHERE id = ?1",
        params![
            id,
            meta.title,
            meta.language,
            meta.publisher,
            meta.description,
            meta.subjects.join("\n"),
            meta.series,
            meta.series_index,
            meta.published,
            meta.isbn,
        ],
    )
    .map_err(text)?;
    save_authors(conn, id, &meta.authors).map_err(text)
}

/// Puts back the file as it was before Papyrus first changed it, or, for a book edited
/// only in the library, takes the metadata from the file again.
pub fn restore_original(conn: &Connection, id: i64) -> Result<(), String> {
    let backup: Option<String> = conn
        .query_row("SELECT file FROM backups WHERE book_id = ?1", [id], |row| {
            row.get(0)
        })
        .optional()
        .map_err(|e| e.to_string())?;
    let Some(backup) = backup else {
        let unlocked = conn
            .execute(
                "UPDATE books SET locked = 0 WHERE id = ?1 AND locked = 1",
                [id],
            )
            .map_err(|e| e.to_string())?;
        if unlocked == 0 {
            return Err("No hay copia del original de este libro.".into());
        }
        // The next scan reads the file again.
        conn.execute("UPDATE book_files SET mtime = -1 WHERE book_id = ?1", [id])
            .map_err(|e| e.to_string())?;
        return Ok(());
    };
    let format = format_of(conn, id)?;
    let fingerprint = fingerprint(conn, id)?;
    for file in writable_files(conn, id)? {
        replace_safely(&file, format, &fingerprint, None, |tmp| {
            fs::copy(&backup, tmp)
                .map(|_| ())
                .map_err(|e| format!("No se pudo leer la copia del original: {e}"))
        })?;
    }
    Ok(())
}

/// Writes next to `path`, checks the result, then swaps it in with one rename, so the
/// original is either untouched or fully replaced. The temporary name is not a book, so
/// the scanner never picks it up.
fn replace_safely(
    path: &Path,
    format: Format,
    fingerprint: &str,
    expected: Option<&Metadata>,
    write: impl FnOnce(&Path) -> Result<(), String>,
) -> Result<(), String> {
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(".papyrus-tmp");
    let tmp = path.with_file_name(name);
    let _ = fs::remove_file(&tmp);
    let result = write(&tmp).and_then(|()| {
        let check = formats::read(&tmp, format).map_err(|e| e.to_string())?;
        let untouched = "El original no se ha tocado.";
        if check.fingerprint != fingerprint {
            return Err(format!("La comprobación falló: el texto del libro cambiaría. {untouched}"));
        }
        if let Some(expected) = expected {
            let mut wanted = formats::stored(expected, format);
            wanted.language = wanted.language.or(check.meta.language.clone());
            if check.meta != wanted {
                return Err(format!(
                    "La comprobación falló: el libro no guardó los datos como se esperaba. {untouched}"
                ));
            }
        }
        fs::rename(&tmp, path).map_err(|e| match e.raw_os_error() {
            // ERROR_ACCESS_DENIED and ERROR_SHARING_VIOLATION.
            Some(5 | 32) => format!(
                "El archivo está abierto en otro programa: {}. {untouched}",
                path.display()
            ),
            _ => format!("No se pudo reemplazar {}: {e}. {untouched}", path.display()),
        })
    });
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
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

        fn add_by(&self, name: &str, title: &str, author: &str, text: &str) {
            let metadata = format!(
                "<dc:title>{title}</dc:title><dc:creator>{author}</dc:creator><dc:language>es</dc:language>"
            );
            write_epub(&self.path(name), &metadata, text);
        }

        fn book(&self, title: &str) -> Book {
            self.books().into_iter().find(|b| b.title == title).unwrap()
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

    #[test]
    fn reading_moves_the_status_forward() {
        let library = Library::new();
        library.add("a.epub", "Uno", "texto");
        library.scan();
        let id = library.books()[0].id;
        assert_eq!(library.books()[0].status, "unread");
        let at = |fraction| Progress {
            location: "epubcfi(/6/2!/4/2)".into(),
            fraction,
        };

        save_progress(&library.conn, id, &at(0.3)).unwrap();
        assert_eq!(library.books()[0].status, "reading");
        assert_eq!(library.books()[0].progress, Some(0.3));
        save_progress(&library.conn, id, &at(1.0)).unwrap();
        assert_eq!(library.books()[0].status, "read");

        set_status(&library.conn, id, "abandoned").unwrap();
        save_progress(&library.conn, id, &at(1.0)).unwrap();
        assert_eq!(library.books()[0].status, "abandoned");
        assert!(set_status(&library.conn, id, "quemado").is_err());
    }

    #[test]
    fn series_come_from_folders_or_a_calibre_sidecar() {
        let library = Library::new();
        fs::create_dir_all(library.path("Asimov/Fundación")).unwrap();
        library.add(
            "Asimov/Fundación/02 - Fundación e Imperio.epub",
            "FeI",
            "uno",
        );
        library.add("Asimov/Fundación/1984.epub", "Sin número", "dos");
        fs::create_dir_all(library.path("Calibre/Libro (3)")).unwrap();
        library.add("Calibre/Libro (3)/libro.epub", "Calibre", "tres");
        fs::write(
            library.path("Calibre/Libro (3)/metadata.opf"),
            r#"<package><metadata><meta name="calibre:series" content="Robots"/>
               <meta name="calibre:series_index" content="3"/></metadata></package>"#,
        )
        .unwrap();
        library.scan();

        let fei = library.book("FeI");
        assert_eq!(fei.series.as_deref(), Some("Fundación"));
        assert_eq!(fei.series_index, Some(2.0));
        assert_eq!(library.book("Sin número").series, None);
        assert_eq!(library.book("Calibre").series.as_deref(), Some("Robots"));
        assert_eq!(leading_number("2,5. Título"), Some(2.5));
        assert_eq!(leading_number("1984"), None);
    }

    #[test]
    fn merged_authors_stay_merged_after_a_rescan() {
        let library = Library::new();
        library.add_by("a.epub", "Rayuela", "Julio Cortázar", "uno");
        library.add_by("b.epub", "Final del juego", "J. Cortázar", "dos");
        library.scan();
        let all = authors(&library.conn).unwrap();
        assert_eq!(all.len(), 2);
        assert_eq!(all[0].sort_name, "Cortázar, J.");
        let id = |name: &str| all.iter().find(|a| a.name == name).unwrap().id;

        let mut conn = db::open(&library.data.path().join("library.db")).unwrap();
        merge_authors(&mut conn, id("J. Cortázar"), id("Julio Cortázar")).unwrap();
        library.add_by("b.epub", "Final del juego", "J. Cortázar", "dos");
        library.scan();

        let all = authors(&library.conn).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].books, 2);
        assert_eq!(library.book("Final del juego").authors, ["Julio Cortázar"]);
    }

    #[test]
    fn editing_writes_into_the_file_and_the_original_can_come_back() {
        let library = Library::new();
        let backups = library.data.path().join("backups");
        library.add_by("a.epub", "Viejo", "Ana Ruiz", "texto");
        library.scan();
        let id = library.books()[0].id;
        let original = fs::read(library.path("a.epub")).unwrap();

        let mut meta = details(&library.conn, id).unwrap().meta;
        meta.title = "  Nuevo  ".into();
        meta.authors.push(Creator {
            name: "Luis Gil".into(),
            file_as: None,
        });
        meta.subjects = vec!["Ciencia ficción".into()];
        meta.series = Some("Saga".into());
        meta.series_index = Some(3.0);
        edit_book(&library.conn, &backups, id, meta).unwrap();
        library.scan();

        let book = library.book("Nuevo");
        assert_eq!(book.id, id);
        assert_eq!(book.authors, ["Ana Ruiz", "Luis Gil"]);
        assert_eq!(book.subjects, ["Ciencia ficción"]);
        assert_eq!(book.series.as_deref(), Some("Saga"));
        let in_file = epub::read(&library.path("a.epub")).unwrap().meta;
        assert_eq!(in_file.authors[1].file_as.as_deref(), Some("Gil, Luis"));
        assert_eq!(in_file.language.as_deref(), Some("es"));
        assert!(details(&library.conn, id).unwrap().has_backup);
        assert!(!library.path("a.epub.papyrus-tmp").exists());

        restore_original(&library.conn, id).unwrap();
        library.scan();
        assert_eq!(fs::read(library.path("a.epub")).unwrap(), original);
        assert_eq!(library.books()[0].title, "Viejo");
    }

    #[test]
    fn bad_edits_and_read_only_files_leave_the_book_alone() {
        let library = Library::new();
        let backups = library.data.path().join("backups");
        library.add("a.epub", "Uno", "texto");
        library.scan();
        let id = library.books()[0].id;
        let meta = details(&library.conn, id).unwrap().meta;
        let original = fs::read(library.path("a.epub")).unwrap();

        let empty = Metadata {
            title: " ".into(),
            ..meta.clone()
        };
        assert!(edit_book(&library.conn, &backups, id, empty).is_err());
        let bad_isbn = Metadata {
            isbn: Some("12345".into()),
            ..meta.clone()
        };
        assert!(edit_book(&library.conn, &backups, id, bad_isbn).is_err());

        let mut permissions = fs::metadata(library.path("a.epub")).unwrap().permissions();
        permissions.set_readonly(true);
        fs::set_permissions(library.path("a.epub"), permissions.clone()).unwrap();
        let error = edit_book(&library.conn, &backups, id, meta).unwrap_err();
        assert!(error.contains("solo lectura"), "{error}");
        #[allow(clippy::permissions_set_readonly_false)]
        permissions.set_readonly(false);
        fs::set_permissions(library.path("a.epub"), permissions).unwrap();

        assert_eq!(fs::read(library.path("a.epub")).unwrap(), original);
        assert!(!details(&library.conn, id).unwrap().has_backup);
    }

    #[test]
    fn every_format_is_found_and_app_only_edits_survive_a_rescan() {
        let library = Library::new();
        let backups = library.data.path().join("backups");
        library.add("a.epub", "Uno", "texto");
        crate::formats::pdf_tests::write_pdf(&library.path("b.pdf"), "Dos", "hola");
        crate::formats::mobi_tests::write_mobi(&library.path("c.mobi"), "Tres", "Ana", "x");
        fs::write(library.path("d.txt"), "Cuatro\n\nTexto.").unwrap();
        fs::write(library.path("e.md"), "# Cinco\n\nTexto.").unwrap();
        fs::write(library.path("notas.docx"), "no es un libro").unwrap();
        library.scan();

        let mut found: Vec<(String, &str)> = library
            .books()
            .into_iter()
            .map(|b| (b.title, b.format))
            .collect();
        found.sort();
        assert_eq!(
            found,
            [
                ("Cinco".into(), "md"),
                ("Dos".into(), "pdf"),
                ("Tres".into(), "mobi"),
                ("Uno".into(), "epub"),
                ("d".into(), "txt"),
            ]
        );

        // A MOBI cannot hold the edit: it stays in Papyrus, even when the file changes.
        let id = library.book("Tres").id;
        let found = details(&library.conn, id).unwrap();
        assert!(!found.writable);
        let mut meta = found.meta;
        meta.title = "Tres, editado".into();
        edit_book(&library.conn, &backups, id, meta).unwrap();
        fs::write(
            library.path("c.mobi"),
            fs::read(library.path("c.mobi")).unwrap(),
        )
        .unwrap();
        library
            .conn
            .execute("UPDATE book_files SET mtime = -1", [])
            .unwrap();
        library.scan();
        assert_eq!(library.book("Tres, editado").id, id);
        assert!(details(&library.conn, id).unwrap().has_backup);

        restore_original(&library.conn, id).unwrap();
        library.scan();
        assert_eq!(library.book("Tres").id, id);

        // A PDF takes the edit inside the file.
        let id = library.book("Dos").id;
        let mut meta = details(&library.conn, id).unwrap().meta;
        meta.series = Some("Saga".into());
        edit_book(&library.conn, &backups, id, meta).unwrap();
        library.scan();
        assert_eq!(library.book("Dos").series.as_deref(), Some("Saga"));
        assert!(!library.path("b.pdf.papyrus-tmp").exists());
    }

    #[test]
    fn collections_and_favorites_belong_to_the_book() {
        let library = Library::new();
        library.add("a.epub", "Uno", "texto");
        library.scan();
        let id = library.books()[0].id;
        create_collection(&library.conn, " Verano ").unwrap();
        assert!(create_collection(&library.conn, "verano").is_err());
        let collection = collections(&library.conn).unwrap()[0].id;

        set_in_collection(&library.conn, collection, id, true).unwrap();
        set_favorite(&library.conn, id, true).unwrap();
        fs::rename(library.path("a.epub"), library.path("b.epub")).unwrap();
        library.scan();

        let book = &library.books()[0];
        assert_eq!(book.collections, [collection]);
        assert!(book.favorite);
        assert_eq!(collections(&library.conn).unwrap()[0].name, "Verano");
    }
}

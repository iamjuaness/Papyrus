//! Books and data going in and out: files dropped on the window, and backups of the
//! library database.

use std::{
    fs,
    path::{Path, PathBuf},
    time::Duration,
};

use rusqlite::{Connection, OpenFlags};

use crate::{db, formats::Format};

/// Copies dropped books into `folder` without replacing anything; returns how many. The
/// scanner picks them up once the copy is complete.
pub fn import(folder: &Path, files: &[PathBuf]) -> Result<usize, String> {
    let mut copied = 0;
    for file in files {
        if Format::of(file).is_none() || !file.is_file() || file.starts_with(folder) {
            continue;
        }
        let Some(name) = file.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let target = free_name(folder, name)
            .ok_or_else(|| format!("Ya hay demasiados archivos llamados {name}."))?;
        // A temporary name that is not a book, so a half copy is never imported.
        let partial = target.with_file_name(format!("{name}.papyrus-tmp"));
        let result = fs::copy(file, &partial).and_then(|_| fs::rename(&partial, &target));
        if let Err(error) = result {
            let _ = fs::remove_file(&partial);
            return Err(format!("No se pudo copiar {name}: {error}"));
        }
        copied += 1;
    }
    Ok(copied)
}

/// `name` in `folder`, or "name (2)" and so on when it is taken.
fn free_name(folder: &Path, name: &str) -> Option<PathBuf> {
    let first = folder.join(name);
    if !first.exists() {
        return Some(first);
    }
    // `.fb2.zip` keeps both parts of its extension.
    let cut = if name.to_ascii_lowercase().ends_with(".fb2.zip") {
        name.len() - 8
    } else {
        name.rfind('.')?
    };
    let (stem, extension) = name.split_at(cut);
    (2..100)
        .map(|n| folder.join(format!("{stem} ({n}){extension}")))
        .find(|path| !path.exists())
}

/// Writes a compact copy of the library database to `target`.
pub fn back_up(conn: &Connection, target: &Path) -> Result<(), String> {
    let partial = target.with_extension("papyrus-tmp");
    let _ = fs::remove_file(&partial);
    let text = partial
        .to_str()
        .ok_or("La ruta tiene caracteres no válidos.")?;
    conn.execute("VACUUM INTO ?1", [text])
        .map_err(|e| format!("No se pudo crear la copia: {e}"))?;
    fs::rename(&partial, target).map_err(|e| format!("No se pudo guardar la copia: {e}"))
}

/// Replaces the library with a backup. The backup is checked first, and the current
/// library is saved next to the database before anything changes.
pub fn restore(conn: &mut Connection, source: &Path, db_path: &Path) -> Result<(), String> {
    let invalid = || "El archivo no es una copia de la biblioteca de Papyrus.".to_owned();
    let backup = Connection::open_with_flags(source, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|_| invalid())?;
    let version: i64 = backup
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .map_err(|_| invalid())?;
    let sound: String = backup
        .query_row("PRAGMA quick_check", [], |row| row.get(0))
        .map_err(|_| invalid())?;
    backup
        .prepare("SELECT fingerprint, title FROM books")
        .and(backup.prepare("SELECT path FROM library_folders"))
        .map_err(|_| invalid())?;
    if sound != "ok" || version < 1 {
        return Err(invalid());
    }
    if version > db::VERSION {
        return Err("La copia es de una versión más nueva de Papyrus.".into());
    }
    drop(backup);
    back_up(conn, &db_path.with_extension("antes-de-restaurar.db"))?;
    conn.restore("main", source, None::<fn(rusqlite::backup::Progress)>)
        .map_err(|e| format!("No se pudo restaurar: {e}"))?;
    conn.busy_timeout(Duration::from_secs(5))
        .map_err(|e| e.to_string())?;
    // An older backup gets the newer tables.
    db::open(db_path).map_err(|e| e.to_string())?;
    // Files may have changed since the backup was made, and its covers may not be on this
    // computer: read every book again and draw or extract the covers anew.
    forget_missing_covers(conn, &db_path.with_file_name("covers"))
        .and_then(|()| {
            conn.execute_batch(
                "UPDATE books SET cover = NULL WHERE locked = 0;
                 UPDATE book_files SET mtime = -1;",
            )
        })
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Chosen covers whose image is not here give way to the file's own.
fn forget_missing_covers(conn: &Connection, covers: &Path) -> rusqlite::Result<()> {
    let chosen: Vec<String> = conn
        .prepare("SELECT custom_cover FROM books WHERE custom_cover IS NOT NULL")?
        .query_map([], |row| row.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    for name in chosen {
        if !covers.join(&name).is_file() {
            conn.execute(
                "UPDATE books SET custom_cover = NULL WHERE custom_cover = ?1",
                [name],
            )?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dropped_books_are_copied_without_replacing_any() {
        let from = tempfile::tempdir().unwrap();
        let to = tempfile::tempdir().unwrap();
        let book = from.path().join("a.epub");
        let other = from.path().join("foto.jpg");
        fs::write(&book, "uno").unwrap();
        fs::write(&other, "x").unwrap();
        fs::write(to.path().join("a.epub"), "ya estaba").unwrap();

        assert_eq!(import(to.path(), &[book, other]).unwrap(), 1);

        assert_eq!(
            fs::read_to_string(to.path().join("a.epub")).unwrap(),
            "ya estaba"
        );
        assert_eq!(
            fs::read_to_string(to.path().join("a (2).epub")).unwrap(),
            "uno"
        );
    }

    #[test]
    fn a_backup_brings_the_library_back_and_other_files_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("library.db");
        let mut conn = db::open(&path).unwrap();
        conn.execute("INSERT INTO collections (name) VALUES ('Antes')", [])
            .unwrap();
        let copy = dir.path().join("copia.db");
        back_up(&conn, &copy).unwrap();
        conn.execute("DELETE FROM collections", []).unwrap();

        let junk = dir.path().join("nota.db");
        fs::write(&junk, "hola").unwrap();
        assert!(restore(&mut conn, &junk, &path).is_err());
        restore(&mut conn, &copy, &path).unwrap();

        let name: String = db::open(&path)
            .unwrap()
            .query_row("SELECT name FROM collections", [], |row| row.get(0))
            .unwrap();
        assert_eq!(name, "Antes");
    }
}

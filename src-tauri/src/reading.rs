//! What the reader adds to a book: bookmarks, highlights, notes, rating and the time
//! spent reading. All of it lives only in Papyrus, never in the book file.

use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

pub const COLORS: [&str; 4] = ["yellow", "green", "blue", "pink"];

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Annotation {
    /// Zero for one not saved yet.
    #[serde(default)]
    pub id: i64,
    pub book_id: i64,
    /// "bookmark" or "highlight".
    pub kind: String,
    pub cfi: String,
    #[serde(default)]
    pub color: String,
    #[serde(default)]
    pub quote: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub chapter: String,
    #[serde(default)]
    pub fraction: f64,
}

/// Every annotation of a book, in reading order.
pub fn annotations(conn: &Connection, book: i64) -> rusqlite::Result<Vec<Annotation>> {
    conn.prepare(
        "SELECT id, book_id, kind, cfi, color, quote, note, chapter, fraction
         FROM annotations WHERE book_id = ?1 ORDER BY fraction, id",
    )?
    .query_map([book], |row| {
        Ok(Annotation {
            id: row.get(0)?,
            book_id: row.get(1)?,
            kind: row.get(2)?,
            cfi: row.get(3)?,
            color: row.get(4)?,
            quote: row.get(5)?,
            note: row.get(6)?,
            chapter: row.get(7)?,
            fraction: row.get(8)?,
        })
    })?
    .collect()
}

fn cut(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

/// Adds an annotation, or updates the one at the same place; returns its id.
pub fn save_annotation(conn: &Connection, a: &Annotation) -> Result<i64, String> {
    let highlight = a.kind == "highlight";
    if !(highlight || a.kind == "bookmark")
        || !a.cfi.starts_with("epubcfi(")
        || a.cfi.len() > 4096
        || (highlight && !COLORS.contains(&a.color.as_str()))
        || !(0.0..=1.0).contains(&a.fraction)
    {
        return Err("Anotación no válida.".into());
    }
    conn.query_row(
        "INSERT INTO annotations (book_id, kind, cfi, color, quote, note, chapter, fraction)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT (book_id, kind, cfi) DO UPDATE SET color = ?4, note = ?6
         RETURNING id",
        params![
            a.book_id,
            a.kind,
            a.cfi,
            a.color,
            cut(&a.quote, 5000),
            cut(a.note.trim(), 10_000),
            cut(a.chapter.trim(), 300),
            a.fraction,
        ],
        |row| row.get(0),
    )
    .map_err(|e| e.to_string())
}

pub fn delete_annotation(conn: &Connection, id: i64) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM annotations WHERE id = ?1", [id])?;
    Ok(())
}

/// The notes of a book as Markdown that Obsidian and other editors read.
pub fn markdown(title: &str, authors: &[String], annotations: &[Annotation]) -> String {
    let one_line = |text: &str| text.split_whitespace().collect::<Vec<_>>().join(" ");
    let quoted = |text: &str| one_line(text).replace('"', "'");
    let mut out = format!("---\ntitle: \"{}\"\n", quoted(title));
    if !authors.is_empty() {
        out += &format!("author: \"{}\"\n", quoted(&authors.join(", ")));
    }
    out += &format!("---\n\n# {}\n", one_line(title));
    let mut chapter = None;
    for a in annotations {
        if chapter != Some(&a.chapter) {
            chapter = Some(&a.chapter);
            if !a.chapter.is_empty() {
                out += &format!("\n## {}\n", one_line(&a.chapter));
            }
        }
        let place = format!("{:.0} %", a.fraction * 100.0);
        if a.kind == "bookmark" {
            out += &format!("\n- Marcador ({place}) {}\n", one_line(&a.quote));
        } else {
            out += &format!("\n> {}\n>\n> — {place}\n", one_line(&a.quote));
        }
        if !a.note.is_empty() {
            out += &format!("\n{}\n", a.note);
        }
    }
    out
}

pub fn set_rating(conn: &Connection, id: i64, rating: i64) -> Result<(), String> {
    if !(0..=5).contains(&rating) {
        return Err("La valoración va de 0 a 5.".into());
    }
    conn.execute(
        "UPDATE books SET rating = ?2 WHERE id = ?1",
        params![id, rating],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// A day as `YYYY-MM-DD`.
fn is_day(day: &str) -> bool {
    day.len() == 10
        && day.bytes().enumerate().all(|(i, b)| {
            if i == 4 || i == 7 {
                b == b'-'
            } else {
                b.is_ascii_digit()
            }
        })
}

/// Adds time read on a day. A day can never hold more than 24 hours of one book.
pub fn add_reading_time(
    conn: &Connection,
    book: i64,
    day: &str,
    seconds: i64,
) -> Result<(), String> {
    if !is_day(day) || !(1..=3600).contains(&seconds) {
        return Err("Tiempo de lectura no válido.".into());
    }
    conn.execute(
        "INSERT INTO reading_time (book_id, day, seconds) VALUES (?1, ?2, ?3)
         ON CONFLICT (book_id, day) DO UPDATE SET seconds = min(seconds + ?3, 86400)",
        params![book, day, seconds],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Serialize)]
pub struct Day {
    pub day: String,
    pub seconds: i64,
}

#[derive(Serialize)]
pub struct Stats {
    /// Days with any reading, oldest first.
    pub days: Vec<Day>,
    /// Books finished, by year.
    pub finished: Vec<(String, i64)>,
}

pub fn stats(conn: &Connection) -> rusqlite::Result<Stats> {
    let days = conn
        .prepare("SELECT day, SUM(seconds) FROM reading_time GROUP BY day ORDER BY day")?
        .query_map([], |row| {
            Ok(Day {
                day: row.get(0)?,
                seconds: row.get(1)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    let finished = conn
        .prepare(
            "SELECT strftime('%Y', finished_at, 'unixepoch', 'localtime') AS year, COUNT(*)
             FROM books WHERE status = 'read' AND finished_at IS NOT NULL
             GROUP BY year ORDER BY year",
        )?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(Stats { days, finished })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn library() -> (tempfile::TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let conn = db::open(&dir.path().join("library.db")).unwrap();
        conn.execute(
            "INSERT INTO books (id, fingerprint, title, subjects) VALUES (1, 'f', 'Uno', '')",
            [],
        )
        .unwrap();
        (dir, conn)
    }

    fn highlight(note: &str) -> Annotation {
        Annotation {
            id: 0,
            book_id: 1,
            kind: "highlight".into(),
            cfi: "epubcfi(/6/2!/4/2,/1:0,/1:4)".into(),
            color: "yellow".into(),
            quote: "una\ncita".into(),
            note: note.into(),
            chapter: "Capítulo 1".into(),
            fraction: 0.25,
        }
    }

    #[test]
    fn a_highlight_is_saved_once_updated_and_exported() {
        let (_dir, conn) = library();
        let id = save_annotation(&conn, &highlight("")).unwrap();
        assert_eq!(save_annotation(&conn, &highlight("mi nota")).unwrap(), id);
        let saved = annotations(&conn, 1).unwrap();
        assert_eq!((saved.len(), saved[0].note.as_str()), (1, "mi nota"));

        let text = markdown("Uno", &["Ana".into()], &saved);
        assert!(text.contains("## Capítulo 1"));
        assert!(text.contains("> una cita"));
        assert!(text.contains("mi nota"));

        let mut bad = highlight("");
        bad.color = "red".into();
        assert!(save_annotation(&conn, &bad).is_err());
        delete_annotation(&conn, id).unwrap();
        assert!(annotations(&conn, 1).unwrap().is_empty());
    }

    #[test]
    fn reading_time_adds_up_and_finishing_is_dated() {
        let (_dir, conn) = library();
        add_reading_time(&conn, 1, "2026-11-28", 60).unwrap();
        add_reading_time(&conn, 1, "2026-11-28", 30).unwrap();
        assert!(add_reading_time(&conn, 1, "ayer", 60).is_err());
        assert!(add_reading_time(&conn, 1, "2026-11-28", 99_999).is_err());
        conn.execute("UPDATE books SET status = 'read' WHERE id = 1", [])
            .unwrap();
        let stats = stats(&conn).unwrap();
        assert_eq!(stats.days[0].seconds, 90);
        assert_eq!(stats.finished.iter().map(|f| f.1).sum::<i64>(), 1);

        crate::library::mark_read_before(&conn, 1).unwrap();
        assert!(super::stats(&conn).unwrap().finished.is_empty());
        let status: String = conn
            .query_row("SELECT status FROM books WHERE id = 1", [], |r| r.get(0))
            .unwrap();
        assert_eq!(status, "read");
    }
}

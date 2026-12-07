use std::{path::Path, time::Duration};

use rusqlite::Connection;

const MIGRATIONS: &[&str] = &[
    include_str!("../migrations/001_library.sql"),
    include_str!("../migrations/002_progress.sql"),
    include_str!("../migrations/003_organization.sql"),
    include_str!("../migrations/004_formats.sql"),
    include_str!("../migrations/005_covers.sql"),
    include_str!("../migrations/006_habit.sql"),
];

/// Schema version this build writes.
pub const VERSION: i64 = MIGRATIONS.len() as i64;

/// Opens the database and applies pending migrations.
pub fn open(path: &Path) -> rusqlite::Result<Connection> {
    let mut conn = Connection::open(path)?;
    conn.busy_timeout(Duration::from_secs(5))?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "foreign_keys", true)?;

    let applied: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    for (version, sql) in (1_i64..).zip(MIGRATIONS) {
        if version > applied {
            let tx = conn.transaction()?;
            tx.execute_batch(sql)?;
            tx.pragma_update(None, "user_version", version)?;
            tx.commit()?;
        }
    }
    Ok(conn)
}

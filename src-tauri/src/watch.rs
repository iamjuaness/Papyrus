//! One background thread that rescans the library when something changes.

use std::{
    path::PathBuf,
    sync::mpsc::{self, RecvTimeoutError, Sender},
    thread,
    time::Duration,
};

use notify_debouncer_full::{
    DebounceEventResult, Debouncer, RecommendedCache, new_debouncer,
    notify::{RecommendedWatcher, RecursiveMode},
};
use rusqlite::Connection;

use crate::{db, library};

/// Quiet time after a change, so files are not read while they are being copied.
const SETTLE: Duration = Duration::from_secs(2);
/// How often disconnected or reconnected folders are noticed.
const POLL: Duration = Duration::from_secs(15);
const RETRY: Duration = Duration::from_secs(5);
const MAX_RETRIES: u32 = 12;

type Watcher = Debouncer<RecommendedWatcher, RecommendedCache>;

/// Scans once, then again on every file change or message on the returned channel.
pub fn spawn(
    db_path: PathBuf,
    covers: PathBuf,
    mut on_change: impl FnMut() + Send + 'static,
) -> Sender<()> {
    let (sender, receiver) = mpsc::channel();
    let requests = sender.clone();
    thread::spawn(move || {
        let conn = match db::open(&db_path) {
            Ok(conn) => conn,
            Err(error) => return eprintln!("library worker: {error}"),
        };
        let mut watched = Vec::new();
        // Held only to keep the watches alive.
        let mut _watcher: Option<Watcher> = None;
        let mut retries = 0;
        let mut retry = false;
        let _ = requests.send(());

        loop {
            match receiver.recv_timeout(if retry { RETRY } else { POLL }) {
                Ok(()) => {
                    while receiver.try_recv().is_ok() {}
                    retries = 0;
                }
                Err(RecvTimeoutError::Timeout) if retry => retries += 1,
                Err(RecvTimeoutError::Timeout) if reachable(&conn) == watched => continue,
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => break,
            }

            let folders = reachable(&conn);
            if folders != watched {
                // Watch before scanning, so nothing slips in between.
                _watcher = watch(&folders, requests.clone());
                watched = folders;
                on_change();
            }
            match library::scan(&conn, &covers, &mut on_change) {
                Ok(report) => {
                    retry = report.retry && retries < MAX_RETRIES;
                    if report.changed {
                        on_change();
                    }
                }
                Err(error) => {
                    eprintln!("library scan: {error}");
                    retry = retries < MAX_RETRIES;
                }
            }
        }
    });
    sender
}

fn reachable(conn: &Connection) -> Vec<PathBuf> {
    library::folders(conn)
        .unwrap_or_default()
        .into_iter()
        .filter(|f| f.available)
        .map(|f| f.path.into())
        .collect()
}

fn watch(folders: &[PathBuf], requests: Sender<()>) -> Option<Watcher> {
    let handler = move |result: DebounceEventResult| {
        // Reading a book during a scan must not schedule another scan.
        if result.map_or(true, |events| events.iter().any(|e| !e.kind.is_access())) {
            let _ = requests.send(());
        }
    };
    let mut watcher = new_debouncer(SETTLE, None, handler)
        .map_err(|e| eprintln!("folder watcher: {e}"))
        .ok()?;
    for folder in folders {
        if let Err(error) = watcher.watch(folder, RecursiveMode::Recursive) {
            eprintln!("cannot watch {}: {error}", folder.display());
        }
    }
    Some(watcher)
}

#[cfg(test)]
mod tests {
    use std::time::Instant;

    use super::*;
    use crate::epub::tests::write_epub;

    #[test]
    fn a_book_copied_into_the_folder_appears_by_itself() {
        let data = tempfile::tempdir().unwrap();
        let root = tempfile::tempdir().unwrap();
        let db_path = data.path().join("library.db");
        let conn = db::open(&db_path).unwrap();
        library::add_folder(&conn, root.path()).unwrap();

        write_epub(&root.path().join("antes.epub"), "", "primero");
        let wait_for_books = |count: usize| {
            // Shorter than POLL, so after the first scan only the watcher can make this pass.
            let deadline = Instant::now() + Duration::from_secs(10);
            while library::books(&conn, data.path()).unwrap().len() < count {
                assert!(Instant::now() < deadline, "the book never appeared");
                thread::sleep(Duration::from_millis(100));
            }
        };

        let _requests = spawn(db_path, data.path().to_path_buf(), || {});
        wait_for_books(1);
        // Let the first scan finish, so it cannot be the one that finds the new file.
        thread::sleep(Duration::from_millis(500));
        write_epub(&root.path().join("nuevo.epub"), "", "segundo");

        wait_for_books(2);
    }
}

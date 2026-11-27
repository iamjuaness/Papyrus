mod db;
mod epub;
mod library;
mod watch;

use std::{path::PathBuf, sync::mpsc::Sender};

use rusqlite::Connection;
use tauri::{Emitter, Manager, State, WebviewWindow, ipc::Response};
use tauri_plugin_dialog::DialogExt;

struct AppState {
    db_path: PathBuf,
    covers: PathBuf,
    scanner: Sender<()>,
}

impl AppState {
    fn db(&self) -> Result<Connection, String> {
        db::open(&self.db_path).map_err(|e| e.to_string())
    }

    fn request_scan(&self) -> Result<(), String> {
        self.scanner.send(()).map_err(|e| e.to_string())
    }
}

// Commands are `async` so that slow disks never freeze the window.

#[tauri::command(async)]
fn list_books(state: State<AppState>) -> Result<Vec<library::Book>, String> {
    library::books(&state.db()?, &state.covers).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn list_folders(state: State<AppState>) -> Result<Vec<library::Folder>, String> {
    library::folders(&state.db()?).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn list_file_errors(state: State<AppState>) -> Result<Vec<library::FileError>, String> {
    library::file_errors(&state.db()?).map_err(|e| e.to_string())
}

/// The folder is picked here, so the web view can never add an arbitrary path.
#[tauri::command(async)]
fn add_folder(window: WebviewWindow, state: State<AppState>) -> Result<(), String> {
    // With a parent the dialog is modal, so it cannot be opened twice.
    let dialog = window.dialog().file().set_parent(&window);
    let Some(folder) = dialog.blocking_pick_folder() else {
        return Ok(());
    };
    let path = folder.into_path().map_err(|e| e.to_string())?;
    library::add_folder(&state.db()?, &path)?;
    state.request_scan()
}

#[tauri::command(async)]
fn remove_folder(id: i64, state: State<AppState>) -> Result<(), String> {
    library::remove_folder(&state.db()?, id).map_err(|e| e.to_string())?;
    state.request_scan()
}

/// Books larger than this are refused instead of being loaded into memory.
const MAX_BOOK_BYTES: u64 = 512 * 1024 * 1024;

/// The web view names a book, never a path, so it can only read library files.
#[tauri::command(async)]
fn open_book(id: i64, state: State<AppState>) -> Result<Response, String> {
    let path = library::book_file(&state.db()?, id)
        .map_err(|e| e.to_string())?
        .ok_or("El archivo del libro no está disponible.")?;
    let size = std::fs::metadata(&path).map_err(|e| e.to_string())?.len();
    if size > MAX_BOOK_BYTES {
        return Err("El libro es demasiado grande para abrirlo.".into());
    }
    std::fs::read(&path)
        .map(Response::new)
        .map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn get_progress(id: i64, state: State<AppState>) -> Result<Option<library::Progress>, String> {
    library::progress(&state.db()?, id).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn save_progress(
    id: i64,
    location: String,
    fraction: f64,
    state: State<AppState>,
) -> Result<(), String> {
    if !location.starts_with("epubcfi(")
        || location.len() > 4096
        || !(0.0..=1.0).contains(&fraction)
    {
        return Err("Posición de lectura no válida.".into());
    }
    let progress = library::Progress { location, fraction };
    library::save_progress(&state.db()?, id, &progress).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn rescan(state: State<AppState>) -> Result<(), String> {
    state.request_scan()
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data = app.path().app_data_dir()?;
            let covers = data.join("covers");
            std::fs::create_dir_all(&covers)?;
            // Granted once the folder exists: a scope listed in the config does not match
            // on the first run, when there is nothing yet to resolve it against.
            app.asset_protocol_scope().allow_directory(&covers, false)?;
            let db_path = data.join("library.db");
            // Migrate before anything else touches the database.
            db::open(&db_path)?;

            let handle = app.handle().clone();
            let scanner = watch::spawn(db_path.clone(), covers.clone(), move || {
                let _ = handle.emit("library-changed", ());
            });
            app.manage(AppState {
                db_path,
                covers,
                scanner,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_books,
            list_folders,
            list_file_errors,
            add_folder,
            remove_folder,
            rescan,
            open_book,
            get_progress,
            save_progress
        ])
        .run(tauri::generate_context!())
        .expect("error while running Papyrus");
}

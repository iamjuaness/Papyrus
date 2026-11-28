mod db;
mod epub;
mod formats;
mod library;
mod watch;

use std::{path::PathBuf, sync::mpsc::Sender};

use rusqlite::Connection;
use tauri::{Emitter, Manager, State, WebviewWindow, ipc::Response};
use tauri_plugin_dialog::DialogExt;

struct AppState {
    db_path: PathBuf,
    covers: PathBuf,
    backups: PathBuf,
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
    let format = formats::Format::of(&path).ok_or("Formato de libro desconocido.")?;
    formats::open(&path, format).map(Response::new)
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

fn text<T>(result: rusqlite::Result<T>) -> Result<T, String> {
    result.map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn list_authors(state: State<AppState>) -> Result<Vec<library::Author>, String> {
    text(library::authors(&state.db()?))
}

#[tauri::command(async)]
fn set_author_sort(id: i64, sort_name: String, state: State<AppState>) -> Result<(), String> {
    library::set_author_sort(&state.db()?, id, &sort_name)
}

#[tauri::command(async)]
fn merge_authors(from: i64, into: i64, state: State<AppState>) -> Result<(), String> {
    text(library::merge_authors(&mut state.db()?, from, into))
}

#[tauri::command(async)]
fn list_collections(state: State<AppState>) -> Result<Vec<library::Collection>, String> {
    text(library::collections(&state.db()?))
}

#[tauri::command(async)]
fn create_collection(name: String, state: State<AppState>) -> Result<(), String> {
    library::create_collection(&state.db()?, &name)
}

#[tauri::command(async)]
fn delete_collection(id: i64, state: State<AppState>) -> Result<(), String> {
    text(library::delete_collection(&state.db()?, id))
}

#[tauri::command(async)]
fn set_in_collection(
    collection: i64,
    book: i64,
    member: bool,
    state: State<AppState>,
) -> Result<(), String> {
    text(library::set_in_collection(
        &state.db()?,
        collection,
        book,
        member,
    ))
}

#[tauri::command(async)]
fn set_status(id: i64, status: String, state: State<AppState>) -> Result<(), String> {
    library::set_status(&state.db()?, id, &status)
}

#[tauri::command(async)]
fn set_favorite(id: i64, favorite: bool, state: State<AppState>) -> Result<(), String> {
    text(library::set_favorite(&state.db()?, id, favorite))
}

#[tauri::command(async)]
fn book_details(id: i64, state: State<AppState>) -> Result<library::Details, String> {
    text(library::details(&state.db()?, id))
}

/// Writes into the book file; the rescan that follows brings the database up to date.
#[tauri::command(async)]
fn edit_book(id: i64, meta: epub::Metadata, state: State<AppState>) -> Result<(), String> {
    library::edit_book(&state.db()?, &state.backups, id, meta)?;
    state.request_scan()
}

#[tauri::command(async)]
fn restore_original(id: i64, state: State<AppState>) -> Result<(), String> {
    library::restore_original(&state.db()?, id)?;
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
                backups: data.join("backups"),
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
            save_progress,
            list_authors,
            set_author_sort,
            merge_authors,
            list_collections,
            create_collection,
            delete_collection,
            set_in_collection,
            set_status,
            set_favorite,
            book_details,
            edit_book,
            restore_original
        ])
        .run(tauri::generate_context!())
        .expect("error while running Papyrus");
}

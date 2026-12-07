mod db;
mod epub;
mod formats;
mod library;
mod piper;
mod reading;
mod transfer;
mod watch;

use std::{path::PathBuf, sync::mpsc::Sender};

use rusqlite::Connection;
use tauri::{DragDropEvent, Emitter, Manager, State, WebviewWindow, WindowEvent, ipc::Response};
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

/// The cover the interface drew for a book whose file has none. The image is the raw
/// body of the call and the book id travels in a header.
#[tauri::command(async)]
fn set_cover(request: tauri::ipc::Request, state: State<AppState>) -> Result<(), String> {
    let id = request
        .headers()
        .get("book")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse().ok())
        .ok_or("Falta el libro.")?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Falta la imagen.".into());
    };
    library::set_drawn_cover(&state.db()?, &state.covers, id, bytes.clone())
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
fn mark_read_before(id: i64, state: State<AppState>) -> Result<(), String> {
    text(library::mark_read_before(&state.db()?, id))
}

/// Only web pages: never a file, a program or another protocol.
fn is_web_address(url: &str) -> bool {
    (url.starts_with("https://") || url.starts_with("http://"))
        && url.len() <= 2048
        && !url.chars().any(|c| c.is_whitespace() || c.is_control())
}

/// Opens a download site in the user's browser.
#[tauri::command(async)]
fn open_site(url: String) -> Result<(), String> {
    if !is_web_address(&url) {
        return Err("Dirección web no válida.".into());
    }
    tauri_plugin_opener::open_url(url, None::<&str>).map_err(|e| e.to_string())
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

#[tauri::command(async)]
fn list_annotations(book: i64, state: State<AppState>) -> Result<Vec<reading::Annotation>, String> {
    text(reading::annotations(&state.db()?, book))
}

#[tauri::command(async)]
fn save_annotation(annotation: reading::Annotation, state: State<AppState>) -> Result<i64, String> {
    reading::save_annotation(&state.db()?, &annotation)
}

#[tauri::command(async)]
fn delete_annotation(id: i64, state: State<AppState>) -> Result<(), String> {
    text(reading::delete_annotation(&state.db()?, id))
}

/// Asks where to save and writes the notes there; `false` when the user cancels.
#[tauri::command(async)]
fn export_notes(id: i64, window: WebviewWindow, state: State<AppState>) -> Result<bool, String> {
    let conn = state.db()?;
    let book = text(library::books(&conn, &state.covers))?
        .into_iter()
        .find(|b| b.id == id)
        .ok_or("El libro no existe.")?;
    let notes = text(reading::annotations(&conn, id))?;
    let name: String = book
        .title
        .chars()
        .map(|c| {
            if r#"<>:"/\|?*"#.contains(c) || c < ' ' {
                ' '
            } else {
                c
            }
        })
        .take(100)
        .collect();
    let Some(file) = window
        .dialog()
        .file()
        .set_parent(&window)
        .add_filter("Markdown", &["md"])
        .set_file_name(format!("{}.md", name.trim()))
        .blocking_save_file()
    else {
        return Ok(false);
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    let markdown = reading::markdown(&book.title, &book.authors, &notes);
    std::fs::write(path, markdown).map_err(|e| format!("No se pudo guardar: {e}"))?;
    Ok(true)
}

#[tauri::command(async)]
fn set_rating(id: i64, rating: i64, state: State<AppState>) -> Result<(), String> {
    reading::set_rating(&state.db()?, id, rating)
}

#[tauri::command(async)]
fn add_reading_time(
    book: i64,
    day: String,
    seconds: i64,
    state: State<AppState>,
) -> Result<(), String> {
    reading::add_reading_time(&state.db()?, book, &day, seconds)
}

#[tauri::command(async)]
fn reading_stats(state: State<AppState>) -> Result<reading::Stats, String> {
    text(reading::stats(&state.db()?))
}

/// The image is picked here, so the web view can never read an arbitrary file.
#[tauri::command(async)]
fn choose_cover(id: i64, window: WebviewWindow, state: State<AppState>) -> Result<(), String> {
    let Some(file) = window
        .dialog()
        .file()
        .set_parent(&window)
        .add_filter("Imágenes", &["jpg", "jpeg", "png", "webp", "gif"])
        .blocking_pick_file()
    else {
        return Ok(());
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    library::set_custom_cover(&state.db()?, &state.covers, id, Some(&path))
}

#[tauri::command(async)]
fn reset_cover(id: i64, state: State<AppState>) -> Result<(), String> {
    library::set_custom_cover(&state.db()?, &state.covers, id, None)
}

#[tauri::command(async)]
fn back_up_library(window: WebviewWindow, state: State<AppState>) -> Result<bool, String> {
    let Some(file) = window
        .dialog()
        .file()
        .set_parent(&window)
        .add_filter("Copia de Papyrus", &["db"])
        .set_file_name("papyrus-copia.db")
        .blocking_save_file()
    else {
        return Ok(false);
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    transfer::back_up(&state.db()?, &path)?;
    Ok(true)
}

#[tauri::command(async)]
fn restore_library(window: WebviewWindow, state: State<AppState>) -> Result<bool, String> {
    let Some(file) = window
        .dialog()
        .file()
        .set_parent(&window)
        .add_filter("Copia de Papyrus", &["db"])
        .blocking_pick_file()
    else {
        return Ok(false);
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    transfer::restore(&mut state.db()?, &path, &state.db_path)?;
    state.request_scan()?;
    Ok(true)
}

#[tauri::command]
fn voice_installed(voice: State<piper::Piper>) -> bool {
    voice.installed()
}

#[tauri::command(async)]
fn install_voice(voice: State<piper::Piper>) -> Result<(), String> {
    voice.install()
}

#[tauri::command(async)]
fn synthesize(text: String, voice: State<piper::Piper>) -> Result<Response, String> {
    voice.say(&text).map(Response::new)
}

/// Copies books dropped on the window into the first folder that is connected, and tells
/// the interface what happened.
fn import_dropped(app: &tauri::AppHandle, paths: Vec<PathBuf>) {
    let state = app.state::<AppState>();
    let result = state.db().and_then(|conn| {
        let folder = text(library::folders(&conn))?
            .into_iter()
            .find(|f| f.available)
            .ok_or("Elige primero una carpeta de libros.")?;
        transfer::import(folder.path.as_ref(), &paths)
    });
    let message = match result {
        Ok(0) => "No había libros nuevos que copiar.".to_owned(),
        Ok(1) => "Se copió 1 libro a tu biblioteca.".to_owned(),
        Ok(n) => format!("Se copiaron {n} libros a tu biblioteca."),
        Err(error) => error,
    };
    let _ = state.request_scan();
    let _ = app.emit("imported", message);
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        // Dropped files are handled here, so the web view never sends paths to copy.
        .on_window_event(|window, event| {
            if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
                let (app, paths) = (window.app_handle().clone(), paths.clone());
                std::thread::spawn(move || import_dropped(&app, paths));
            }
        })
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
            let local = app.path().app_local_data_dir()?;
            app.manage(piper::Piper::new(local.join("piper")));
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
            set_cover,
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
            mark_read_before,
            open_site,
            book_details,
            edit_book,
            restore_original,
            list_annotations,
            save_annotation,
            delete_annotation,
            export_notes,
            set_rating,
            add_reading_time,
            reading_stats,
            choose_cover,
            reset_cover,
            back_up_library,
            restore_library,
            voice_installed,
            install_voice,
            synthesize
        ])
        .run(tauri::generate_context!())
        .expect("error while running Papyrus");
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_web_addresses_are_opened() {
        assert!(super::is_web_address("https://www.gutenberg.org/"));
        for bad in [
            "file:///C:/x.exe",
            "calc.exe",
            "javascript:alert(1)",
            "https://a b",
        ] {
            assert!(!super::is_web_address(bad), "{bad}");
        }
    }
}

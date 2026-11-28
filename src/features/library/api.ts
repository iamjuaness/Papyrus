import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type Status = "unread" | "reading" | "read" | "abandoned";

export const STATUSES: Record<Status, string> = {
  unread: "Por leer",
  reading: "Leyendo",
  read: "Leído",
  abandoned: "Abandonado",
};

export type Book = {
  id: number;
  title: string;
  authors: string[];
  /** Genres and tags, as `dc:subject` in the file. */
  subjects: string[];
  series: string | null;
  seriesIndex: number | null;
  coverPath: string | null;
  available: boolean;
  copies: number;
  status: Status;
  favorite: boolean;
  collections: number[];
  progress: number | null;
  lastRead: number | null;
  addedAt: number;
  /** File size in bytes. */
  size: number;
  /** File type, from its extension: epub, pdf, mobi, azw3, fb2, fbz, cbz, txt or md. */
  format: string;
};

export type Folder = { id: number; path: string; available: boolean };

export type FileError = { path: string; reason: string };

export type Author = { id: number; name: string; sortName: string; books: number };

export type Collection = { id: number; name: string; books: number };

export type Library = {
  books: Book[];
  folders: Folder[];
  errors: FileError[];
  authors: Author[];
  collections: Collection[];
};

export type Metadata = {
  title: string;
  authors: { name: string; fileAs: string | null }[];
  subjects: string[];
  series: string | null;
  seriesIndex: number | null;
  description: string | null;
  language: string | null;
  publisher: string | null;
  published: string | null;
  isbn: string | null;
};

/** `writable`: edits go into the file; otherwise they stay in Papyrus only. */
export type Details = { meta: Metadata; hasBackup: boolean; writable: boolean };

export async function loadLibrary(): Promise<Library> {
  const [books, folders, errors, authors, collections] = await Promise.all([
    invoke<Book[]>("list_books"),
    invoke<Folder[]>("list_folders"),
    invoke<FileError[]>("list_file_errors"),
    invoke<Author[]>("list_authors"),
    invoke<Collection[]>("list_collections"),
  ]);
  return { books, folders, errors, authors, collections };
}

export const addFolder = () => invoke<void>("add_folder");
export const removeFolder = (id: number) => invoke<void>("remove_folder", { id });
export const rescan = () => invoke<void>("rescan");

export const onLibraryChanged = (handler: () => void) =>
  listen("library-changed", handler);

export const coverUrl = (path: string) => convertFileSrc(path);

export type Progress = { location: string; fraction: number };

export const openBook = (id: number) => invoke<ArrayBuffer>("open_book", { id });
export const getProgress = (id: number) =>
  invoke<Progress | null>("get_progress", { id });
export const saveProgress = (id: number, progress: Progress) =>
  invoke<void>("save_progress", { id, ...progress });

export const setStatus = (id: number, status: Status) =>
  invoke<void>("set_status", { id, status });
export const setFavorite = (id: number, favorite: boolean) =>
  invoke<void>("set_favorite", { id, favorite });

export const setAuthorSort = (id: number, sortName: string) =>
  invoke<void>("set_author_sort", { id, sortName });
export const mergeAuthors = (from: number, into: number) =>
  invoke<void>("merge_authors", { from, into });

export const createCollection = (name: string) =>
  invoke<void>("create_collection", { name });
export const deleteCollection = (id: number) => invoke<void>("delete_collection", { id });
export const setInCollection = (collection: number, book: number, member: boolean) =>
  invoke<void>("set_in_collection", { collection, book, member });

export const bookDetails = (id: number) => invoke<Details>("book_details", { id });
/** Writes into the book file; the library reloads when the rescan that follows ends. */
export const editBook = (id: number, meta: Metadata) =>
  invoke<void>("edit_book", { id, meta });
export const restoreOriginal = (id: number) => invoke<void>("restore_original", { id });

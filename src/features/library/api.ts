import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type Book = {
  id: number;
  title: string;
  authors: string[];
  series: string | null;
  seriesIndex: number | null;
  coverPath: string | null;
  available: boolean;
  copies: number;
};

export type Folder = { id: number; path: string; available: boolean };

export type FileError = { path: string; reason: string };

export type Library = { books: Book[]; folders: Folder[]; errors: FileError[] };

export async function loadLibrary(): Promise<Library> {
  const [books, folders, errors] = await Promise.all([
    invoke<Book[]>("list_books"),
    invoke<Folder[]>("list_folders"),
    invoke<FileError[]>("list_file_errors"),
  ]);
  return { books, folders, errors };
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

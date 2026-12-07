//! Every book format Papyrus reads. Each one gives the same metadata, cover and text
//! fingerprint as an EPUB; some can also take edited metadata back into the file.

mod cbz;
mod fb2;
mod mobi;
mod pdf;
mod text;
mod tidy;

pub use tidy::tidy;

#[cfg(test)]
pub use mobi::tests as mobi_tests;
#[cfg(test)]
pub use pdf::tests as pdf_tests;

use std::path::Path;

use crate::epub::{self, Book, Error, Metadata};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Format {
    Epub,
    Pdf,
    Mobi,
    Azw3,
    Fb2,
    /// FB2 inside a ZIP archive, as `.fbz` or `.fb2.zip`.
    Fbz,
    Cbz,
    Txt,
    Markdown,
}

impl Format {
    /// The format of a file, from its name; `None` for files that are not books.
    pub fn of(path: &Path) -> Option<Format> {
        let name = path.file_name()?.to_str()?.to_ascii_lowercase();
        if name.ends_with(".fb2.zip") {
            return Some(Format::Fbz);
        }
        Some(match name.rsplit_once('.')?.1 {
            "epub" => Format::Epub,
            "pdf" => Format::Pdf,
            "mobi" | "prc" => Format::Mobi,
            "azw" | "azw3" | "kf8" => Format::Azw3,
            "fb2" => Format::Fb2,
            "fbz" => Format::Fbz,
            "cbz" => Format::Cbz,
            "txt" => Format::Txt,
            "md" | "markdown" => Format::Markdown,
            _ => return None,
        })
    }

    /// The short name the interface shows and hands to the reader.
    pub fn name(self) -> &'static str {
        match self {
            Format::Epub => "epub",
            Format::Pdf => "pdf",
            Format::Mobi => "mobi",
            Format::Azw3 => "azw3",
            Format::Fb2 => "fb2",
            Format::Fbz => "fbz",
            Format::Cbz => "cbz",
            Format::Txt => "txt",
            Format::Markdown => "md",
        }
    }

    /// Whether edited metadata can be written into the file itself.
    pub fn writable(self) -> bool {
        matches!(
            self,
            Format::Epub | Format::Pdf | Format::Fb2 | Format::Fbz | Format::Cbz
        )
    }
}

pub fn read(path: &Path, format: Format) -> Result<Book, Error> {
    match format {
        Format::Epub => epub::read(path),
        Format::Pdf => pdf::read(path),
        Format::Mobi | Format::Azw3 => mobi::read(path),
        Format::Fb2 => fb2::read(path),
        Format::Fbz => fb2::read_zipped(path),
        Format::Cbz => cbz::read(path),
        Format::Txt | Format::Markdown => text::read(path, format == Format::Markdown),
    }
}

/// Writes a copy of `source` to `target` with new metadata.
pub fn write_metadata(
    source: &Path,
    target: &Path,
    format: Format,
    meta: &Metadata,
) -> Result<(), Error> {
    match format {
        Format::Epub => epub::write_metadata(source, target, meta),
        Format::Pdf => pdf::write_metadata(source, target, meta),
        Format::Fb2 => fb2::write_metadata(source, target, meta),
        Format::Fbz => fb2::write_zipped(source, target, meta),
        Format::Cbz => cbz::write_metadata(source, target, meta),
        _ => Err(Error::Invalid(
            "este formato no guarda metadatos en el archivo".into(),
        )),
    }
}

/// The bytes the reader opens. Text and Markdown become FB2, which foliate-js lays out.
pub fn open(path: &Path, format: Format) -> Result<Vec<u8>, String> {
    match format {
        Format::Txt | Format::Markdown => text::to_fb2(path, format == Format::Markdown)
            .map(String::into_bytes)
            .map_err(|e| e.to_string()),
        _ => std::fs::read(path).map_err(|e| e.to_string()),
    }
}

/// The metadata as the format can hold it, to compare with what a written file reads back.
pub fn stored(meta: &Metadata, format: Format) -> Metadata {
    let mut meta = meta.clone();
    if format != Format::Epub {
        for author in &mut meta.authors {
            author.file_as = None;
        }
    }
    match format {
        Format::Fb2 | Format::Fbz => {
            meta.description = meta.description.as_deref().and_then(paragraphs);
        }
        Format::Cbz => {
            meta.description = meta.description.map(|d| d.trim().to_owned());
            meta.published = meta.published.as_deref().and_then(cbz::date);
        }
        Format::Pdf => {
            meta.description = meta.description.map(|d| d.trim().to_owned());
        }
        _ => {}
    }
    meta
}

/// Non-empty lines, trimmed: how paragraph-based formats keep a description.
fn paragraphs(text: &str) -> Option<String> {
    let lines: Vec<&str> = text
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect();
    (!lines.is_empty()).then(|| lines.join("\n"))
}

/// A volume number as people write it: "2", or "2.5".
fn number(index: f64) -> String {
    if index.fract() == 0.0 {
        format!("{index:.0}")
    } else {
        index.to_string()
    }
}

/// The file name without its extension, as a last resort for the title.
fn stem(path: &Path) -> String {
    let name = path
        .file_name()
        .map_or_else(String::new, |s| s.to_string_lossy().into_owned());
    let lower = name.to_ascii_lowercase();
    let cut = if lower.ends_with(".fb2.zip") {
        name.len() - 8
    } else {
        name.rfind('.').unwrap_or(name.len())
    };
    name[..cut].to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_come_from_the_file_name() {
        let of = |name: &str| Format::of(Path::new(name));
        assert_eq!(of("a.EPUB"), Some(Format::Epub));
        assert_eq!(of("a.fb2.zip"), Some(Format::Fbz));
        assert_eq!(of("a.azw3"), Some(Format::Azw3));
        assert_eq!(of("notas.md"), Some(Format::Markdown));
        assert_eq!(of("a.zip"), None);
        assert_eq!(of("sin extensión"), None);
        assert_eq!(stem(Path::new("x/Libro uno.fb2.zip")), "Libro uno");
        assert_eq!(number(2.0), "2");
        assert_eq!(number(2.5), "2.5");
    }
}

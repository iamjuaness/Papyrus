//! Reads the metadata, cover and text fingerprint of an EPUB.
//! Books are untrusted input: nothing is extracted to disk and every read is capped.

use std::{
    collections::HashMap,
    fmt,
    fs::File,
    io::{self, Read, Seek},
    path::Path,
};

use percent_encoding::percent_decode_str;
use roxmltree::{Document, Node, ParsingOptions};
use zip::ZipArchive;

const MB: u64 = 1024 * 1024;
const MAX_XML: u64 = 10 * MB;
const MAX_CHAPTER: u64 = 50 * MB;
const MAX_TEXT: u64 = 500 * MB;
const MAX_COVER: u64 = 20 * MB;

/// Font obfuscation is listed in `encryption.xml` but is not DRM.
const FONT_OBFUSCATION: [&str; 2] = [
    "http://www.idpf.org/2008/embedding",
    "http://ns.adobe.com/pdf/enc#RC",
];

pub struct Book {
    pub fingerprint: String,
    pub title: String,
    pub authors: Vec<String>,
    pub language: Option<String>,
    pub publisher: Option<String>,
    pub description: Option<String>,
    pub subjects: Vec<String>,
    pub series: Option<String>,
    pub series_index: Option<f64>,
    pub cover: Option<Cover>,
}

pub struct Cover {
    pub bytes: Vec<u8>,
    pub extension: &'static str,
}

#[derive(Debug)]
pub enum Error {
    /// The file could not be opened, for example while another program holds it.
    Unreadable(io::Error),
    Invalid(String),
    Protected,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Unreadable(error) => write!(f, "No se pudo abrir el archivo: {error}"),
            Error::Invalid(reason) => write!(f, "EPUB dañado o incompleto: {reason}"),
            Error::Protected => write!(f, "Libro protegido con DRM"),
        }
    }
}

struct Item {
    path: String,
    media_type: String,
    properties: String,
}

pub fn read(path: &Path) -> Result<Book, Error> {
    let file = File::open(path).map_err(Error::Unreadable)?;
    let mut zip = ZipArchive::new(file).map_err(|e| Error::Invalid(e.to_string()))?;

    if zip.index_for_name("META-INF/encryption.xml").is_some() {
        let xml = read_text(&mut zip, "META-INF/encryption.xml")?;
        let protected = parse(&xml)?
            .descendants()
            .filter(|n| n.tag_name().name() == "EncryptionMethod")
            .any(|n| {
                !n.attribute("Algorithm")
                    .is_some_and(|a| FONT_OBFUSCATION.contains(&a))
            });
        if protected {
            return Err(Error::Protected);
        }
    }

    let container = read_text(&mut zip, "META-INF/container.xml")?;
    let opf_path = parse(&container)?
        .descendants()
        .find(|n| n.tag_name().name() == "rootfile")
        .and_then(|n| n.attribute("full-path"))
        .ok_or_else(|| Error::Invalid("container.xml sin rootfile".into()))?
        .to_owned();

    let opf_text = read_text(&mut zip, &opf_path)?;
    let opf = parse(&opf_text)?;
    let section = |name: &str| {
        opf.root_element()
            .children()
            .find(|n| n.tag_name().name() == name)
            .ok_or_else(|| Error::Invalid(format!("el OPF no tiene <{name}>")))
    };
    let metadata: Vec<Node> = section("metadata")?
        .descendants()
        .filter(Node::is_element)
        .collect();

    let base = opf_path.rsplit_once('/').map_or("", |(dir, _)| dir);
    let items: HashMap<&str, Item> = section("manifest")?
        .children()
        .filter_map(|n| {
            let item = Item {
                path: resolve(base, n.attribute("href")?)?,
                media_type: n.attribute("media-type").unwrap_or_default().to_owned(),
                properties: n.attribute("properties").unwrap_or_default().to_owned(),
            };
            Some((n.attribute("id")?, item))
        })
        .collect();

    let mut hasher = blake3::Hasher::new();
    let mut total = 0;
    for idref in section("spine")?
        .children()
        .filter_map(|n| n.attribute("idref"))
    {
        let item = items
            .get(idref)
            .ok_or_else(|| Error::Invalid(format!("falta el capítulo {idref}")))?;
        let chapter = read_entry(&mut zip, &item.path, MAX_CHAPTER)?;
        total += chapter.len() as u64;
        if total > MAX_TEXT {
            return Err(Error::Invalid("el texto es demasiado grande".into()));
        }
        hasher.update(&(chapter.len() as u64).to_le_bytes());
        hasher.update(&chapter);
    }
    if total == 0 {
        return Err(Error::Invalid("no tiene contenido".into()));
    }

    let texts = |name: &str| -> Vec<String> {
        metadata
            .iter()
            .filter(|n| n.tag_name().name() == name)
            .filter_map(text_of)
            .collect()
    };
    let first = |name: &str| texts(name).into_iter().next();

    let creators: Vec<&Node> = metadata
        .iter()
        .filter(|n| n.tag_name().name() == "creator")
        .collect();
    // Translators and illustrators are creators too; skip them when roles say so.
    let mut authors: Vec<String> = creators
        .iter()
        .filter(|n| {
            n.attributes()
                .find(|a| a.name() == "role")
                .is_none_or(|a| a.value() == "aut")
        })
        .filter_map(|n| text_of(n))
        .collect();
    if authors.is_empty() {
        authors = creators.iter().filter_map(|n| text_of(n)).collect();
    }

    let (series, series_index) = series(&metadata);

    let cover_item = items
        .values()
        .find(|i| i.properties.split_whitespace().any(|p| p == "cover-image"))
        .or_else(|| meta_content(&metadata, "cover").and_then(|id| items.get(id)));
    // A broken cover must not hide the book.
    let cover = cover_item
        .filter(|i| i.media_type.starts_with("image/"))
        .and_then(|i| read_entry(&mut zip, &i.path, MAX_COVER).ok())
        .and_then(|bytes| image_extension(&bytes).map(|extension| Cover { bytes, extension }));

    let file_name = || {
        path.file_stem()
            .map_or_else(String::new, |s| s.to_string_lossy().into_owned())
    };

    Ok(Book {
        fingerprint: hasher.finalize().to_hex().to_string(),
        title: first("title").unwrap_or_else(file_name),
        authors,
        language: first("language"),
        publisher: first("publisher"),
        description: first("description"),
        subjects: texts("subject"),
        series,
        series_index,
        cover,
    })
}

fn read_entry<R: Read + Seek>(
    zip: &mut ZipArchive<R>,
    name: &str,
    max: u64,
) -> Result<Vec<u8>, Error> {
    let entry = zip
        .by_name(name)
        .map_err(|e| Error::Invalid(format!("{name}: {e}")))?;
    let mut bytes = Vec::new();
    entry
        .take(max + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| Error::Invalid(format!("{name}: {e}")))?;
    if bytes.len() as u64 > max {
        return Err(Error::Invalid(format!("{name} es demasiado grande")));
    }
    Ok(bytes)
}

// shortcut: UTF-8 only; add UTF-16 decoding if a real book needs it.
fn read_text<R: Read + Seek>(zip: &mut ZipArchive<R>, name: &str) -> Result<String, Error> {
    let bytes = read_entry(zip, name, MAX_XML)?;
    let text =
        String::from_utf8(bytes).map_err(|_| Error::Invalid(format!("{name} no está en UTF-8")))?;
    Ok(text.trim_start_matches('\u{feff}').to_owned())
}

fn parse(xml: &str) -> Result<Document<'_>, Error> {
    let options = ParsingOptions {
        allow_dtd: true,
        ..ParsingOptions::default()
    };
    Document::parse_with_options(xml, options).map_err(|e| Error::Invalid(e.to_string()))
}

fn text_of(node: &Node) -> Option<String> {
    let text = node.text()?.trim();
    (!text.is_empty()).then(|| text.to_owned())
}

/// `<meta name="..." content="...">`, the EPUB 2 and Calibre form.
fn meta_content<'a>(metadata: &[Node<'a, '_>], name: &str) -> Option<&'a str> {
    metadata
        .iter()
        .find(|n| n.tag_name().name() == "meta" && n.attribute("name") == Some(name))
        .and_then(|n| n.attribute("content"))
}

fn series(metadata: &[Node]) -> (Option<String>, Option<f64>) {
    if let Some(name) = meta_content(metadata, "calibre:series") {
        let index = meta_content(metadata, "calibre:series_index").and_then(|i| i.parse().ok());
        return (Some(name.to_owned()), index);
    }
    let has = |n: &Node, property: &str| n.attribute("property") == Some(property);
    let Some(collection) = metadata.iter().find(|n| has(n, "belongs-to-collection")) else {
        return (None, None);
    };
    let index = collection.attribute("id").and_then(|id| {
        metadata
            .iter()
            .find(|n| {
                has(n, "group-position")
                    && n.attribute("refines").and_then(|r| r.strip_prefix('#')) == Some(id)
            })
            .and_then(text_of)
            .and_then(|i| i.parse().ok())
    });
    (text_of(collection), index)
}

/// Turns a manifest href into a path inside the archive; `None` if it escapes it.
fn resolve(base: &str, href: &str) -> Option<String> {
    let href = href.split('#').next()?;
    let href = percent_decode_str(href).decode_utf8().ok()?;
    let base = if href.starts_with('/') { "" } else { base };
    let mut parts = Vec::new();
    for part in base.split('/').chain(href.split('/')) {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            _ => parts.push(part),
        }
    }
    Some(parts.join("/"))
}

/// Only raster images, recognized by content rather than by the declared type.
fn image_extension(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0xFF, 0xD8, 0xFF, ..] => Some("jpg"),
        [0x89, b'P', b'N', b'G', ..] => Some("png"),
        [b'G', b'I', b'F', b'8', ..] => Some("gif"),
        [
            b'R',
            b'I',
            b'F',
            b'F',
            _,
            _,
            _,
            _,
            b'W',
            b'E',
            b'B',
            b'P',
            ..,
        ] => Some("webp"),
        _ => None,
    }
}

#[cfg(test)]
pub mod tests {
    use std::io::Write;

    use zip::{ZipWriter, write::SimpleFileOptions};

    use super::*;

    pub fn write_zip(path: &Path, entries: &[(&str, &[u8])]) {
        let mut zip = ZipWriter::new(File::create(path).unwrap());
        for (name, bytes) in entries {
            zip.start_file(*name, SimpleFileOptions::default()).unwrap();
            zip.write_all(bytes).unwrap();
        }
        zip.finish().unwrap();
    }

    /// A minimal EPUB; `metadata` is raw OPF metadata and `text` is its only chapter.
    pub fn write_epub(path: &Path, metadata: &str, text: &str) {
        let opf = format!(
            r#"<package xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
<metadata>{metadata}</metadata>
<manifest>
<item id="c1" href="text/cap%C3%ADtulo%201.xhtml" media-type="application/xhtml+xml"/>
<item id="img" href="../cover.png" media-type="image/png" properties="cover-image"/>
</manifest>
<spine><itemref idref="c1"/></spine>
</package>"#
        );
        write_zip(
            path,
            &[
                (
                    "META-INF/container.xml",
                    br#"<container><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>"#,
                ),
                ("OPS/book.opf", opf.as_bytes()),
                ("OPS/text/capítulo 1.xhtml", text.as_bytes()),
                ("cover.png", b"\x89PNG fake"),
            ],
        );
    }

    #[test]
    fn reads_metadata_series_and_cover() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.epub");
        write_epub(
            &path,
            r#"<dc:title> Rayuela </dc:title>
<dc:creator opf:role="trl">Traductora</dc:creator>
<dc:creator opf:role="aut">Julio Cortázar</dc:creator>
<dc:subject>Novela</dc:subject>
<meta name="calibre:series" content="Obras"/>
<meta name="calibre:series_index" content="2.5"/>"#,
            "texto",
        );

        let book = read(&path).unwrap();

        assert_eq!(book.title, "Rayuela");
        assert_eq!(book.authors, ["Julio Cortázar"]);
        assert_eq!(book.subjects, ["Novela"]);
        assert_eq!(book.series.as_deref(), Some("Obras"));
        assert_eq!(book.series_index, Some(2.5));
        assert_eq!(book.cover.unwrap().extension, "png");
    }

    #[test]
    fn reads_epub3_series_and_falls_back_to_the_file_name() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Sin título.epub");
        write_epub(
            &path,
            r##"<meta property="belongs-to-collection" id="s">Saga</meta>
<meta refines="#s" property="group-position">3</meta>"##,
            "texto",
        );

        let book = read(&path).unwrap();

        assert_eq!(book.title, "Sin título");
        assert_eq!(book.series.as_deref(), Some("Saga"));
        assert_eq!(book.series_index, Some(3.0));
    }

    #[test]
    fn manifest_paths_cannot_leave_the_archive() {
        assert_eq!(resolve("OPS", "../cover.png").as_deref(), Some("cover.png"));
        assert_eq!(
            resolve("OPS", "a%20b.xhtml#x").as_deref(),
            Some("OPS/a b.xhtml")
        );
        assert_eq!(resolve("OPS", "../../secret"), None);
        assert_eq!(resolve("", "%2e%2e/secret"), None);
    }
}

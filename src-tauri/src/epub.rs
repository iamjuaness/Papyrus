//! Reads the metadata, cover and text fingerprint of an EPUB, and rewrites its metadata.
//! Books are untrusted input: nothing is extracted to disk and every read is capped.

use std::{
    collections::{HashMap, HashSet},
    fmt,
    fs::File,
    io::{self, Read, Seek, Write},
    path::Path,
};

use percent_encoding::percent_decode_str;
use roxmltree::{Document, Node, ParsingOptions};
use serde::{Deserialize, Serialize};
use zip::{ZipArchive, ZipWriter, write::SimpleFileOptions};

const DC: &str = "http://purl.org/dc/elements/1.1/";
const OPF: &str = "http://www.idpf.org/2007/opf";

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
    pub meta: Metadata,
    pub cover: Option<Cover>,
}

/// The metadata Papyrus reads and writes; other entries in the OPF are left as they are.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Metadata {
    pub title: String,
    pub authors: Vec<Creator>,
    /// Genres and tags: Calibre and most readers keep both as `dc:subject`.
    pub subjects: Vec<String>,
    pub series: Option<String>,
    pub series_index: Option<f64>,
    pub description: Option<String>,
    pub language: Option<String>,
    pub publisher: Option<String>,
    pub published: Option<String>,
    pub isbn: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Creator {
    pub name: String,
    /// How the name sorts, such as "Cortázar, Julio".
    pub file_as: Option<String>,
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
    /// Changing a signed book would break its signature.
    Signed,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Unreadable(error) => write!(f, "No se pudo abrir el archivo: {error}"),
            Error::Invalid(reason) => write!(f, "Archivo dañado o incompleto: {reason}"),
            Error::Protected => write!(f, "Libro protegido con DRM"),
            Error::Signed => write!(
                f,
                "El libro está firmado digitalmente; cambiarlo rompería la firma"
            ),
        }
    }
}

pub(crate) fn zip_error(e: zip::result::ZipError) -> Error {
    Error::Invalid(e.to_string())
}

struct Item {
    path: String,
    media_type: String,
    properties: String,
}

fn opf_path<R: Read + Seek>(zip: &mut ZipArchive<R>) -> Result<String, Error> {
    let container = read_text(zip, "META-INF/container.xml")?;
    parse(&container)?
        .descendants()
        .find(|n| n.tag_name().name() == "rootfile")
        .and_then(|n| n.attribute("full-path"))
        .map(str::to_owned)
        .ok_or_else(|| Error::Invalid("container.xml sin rootfile".into()))
}

pub fn read(path: &Path) -> Result<Book, Error> {
    let file = File::open(path).map_err(Error::Unreadable)?;
    let mut zip = ZipArchive::new(file).map_err(zip_error)?;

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

    let opf_path = opf_path(&mut zip)?;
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
    let creator = |n: &Node| {
        Some(Creator {
            name: text_of(n)?,
            file_as: property(&metadata, n, "file-as"),
        })
    };
    // Translators and illustrators are creators too; skip them when roles say so.
    let mut authors: Vec<Creator> = creators
        .iter()
        .filter(|n| is_author(&metadata, n))
        .filter_map(|n| creator(n))
        .collect();
    if authors.is_empty() {
        authors = creators.iter().filter_map(|n| creator(n)).collect();
    }

    let (series, series_index) = series(&metadata);
    let isbn = metadata
        .iter()
        .filter(|n| n.tag_name().name() == "identifier")
        .find_map(isbn_of);

    // A broken cover must not hide the book.
    let guide = section("guide").ok().and_then(|guide| {
        let reference = guide
            .children()
            .find(|n| n.attribute("type") == Some("cover"))?;
        resolve(base, reference.attribute("href")?)
    });
    let first_page = section("spine")?
        .children()
        .find_map(|n| items.get(n.attribute("idref")?))
        .map(|i| i.path.clone());
    let cover = find_cover(
        &mut zip,
        &items,
        meta_content(&metadata, "cover"),
        [guide, first_page],
    );

    let file_name = || {
        path.file_stem()
            .map_or_else(String::new, |s| s.to_string_lossy().into_owned())
    };

    Ok(Book {
        fingerprint: hasher.finalize().to_hex().to_string(),
        meta: Metadata {
            title: first("title").unwrap_or_else(file_name),
            authors,
            subjects: texts("subject"),
            series,
            series_index,
            description: first("description"),
            language: first("language"),
            publisher: first("publisher"),
            published: first("date"),
            isbn,
        },
        cover,
    })
}

/// The cover, from the most explicit declaration to the least: books made by hand often
/// declare none, and only name an image "cover" or show it on their first page.
fn find_cover<R: Read + Seek>(
    zip: &mut ZipArchive<R>,
    items: &HashMap<&str, Item>,
    declared_id: Option<&str>,
    pages: [Option<String>; 2],
) -> Option<Cover> {
    let images = || {
        items
            .values()
            .filter(|i| i.media_type.starts_with("image/"))
    };
    let mut candidates: Vec<String> = Vec::new();
    candidates.extend(
        images()
            .find(|i| i.properties.split_whitespace().any(|p| p == "cover-image"))
            .map(|i| i.path.clone()),
    );
    // `content` should be the id of an image, but some books give its name or a page.
    let declared = declared_id.and_then(|id| {
        items
            .get(id)
            .or_else(|| items.values().find(|i| i.path.ends_with(id)))
    });
    let mut pages: Vec<String> = pages.into_iter().flatten().collect();
    match declared {
        Some(i) if i.media_type.starts_with("image/") => candidates.push(i.path.clone()),
        Some(i) => pages.insert(0, i.path.clone()),
        None => {}
    }
    let mut named: Vec<String> = images()
        .map(|i| i.path.clone())
        .filter(|path| {
            let file = path.rsplit('/').next().unwrap_or(path).to_lowercase();
            ["cover", "cubierta", "portada"]
                .iter()
                .any(|word| file.contains(word))
        })
        .collect();
    // The shortest name is "cover.jpg" rather than "back_cover_small.jpg".
    named.sort_by_key(|path| (path.len(), path.clone()));
    candidates.extend(named);
    for page in pages {
        if image_type(items, &page) {
            candidates.push(page);
        } else {
            candidates.extend(first_image(zip, &page));
        }
    }
    candidates.into_iter().find_map(|path| {
        let bytes = read_entry(zip, &path, MAX_COVER).ok()?;
        image_extension(&bytes).map(|extension| Cover { bytes, extension })
    })
}

fn image_type(items: &HashMap<&str, Item>, path: &str) -> bool {
    items
        .values()
        .any(|i| i.path == path && i.media_type.starts_with("image/"))
}

/// The first picture a page shows, as `<img src>` or as an SVG `<image href>`.
fn first_image<R: Read + Seek>(zip: &mut ZipArchive<R>, page: &str) -> Option<String> {
    let text = read_text(zip, page).ok()?;
    let doc = parse(&text).ok()?;
    let source = doc.descendants().find_map(|n| match n.tag_name().name() {
        "img" => n.attribute("src"),
        "image" => n
            .attributes()
            .find(|a| a.name() == "href")
            .map(|a| a.value()),
        _ => None,
    })?;
    let base = page.rsplit_once('/').map_or("", |(dir, _)| dir);
    resolve(base, source)
}

/// The series in a Calibre `metadata.opf` kept next to the book.
pub fn sidecar_series(xml: &str) -> Option<(String, Option<f64>)> {
    let doc = parse(xml).ok()?;
    let metadata: Vec<Node> = doc
        .descendants()
        .find(|n| n.tag_name().name() == "metadata")?
        .descendants()
        .filter(Node::is_element)
        .collect();
    match series(&metadata) {
        (Some(name), index) => Some((name, index)),
        _ => None,
    }
}

/// An attribute in any namespace (`opf:role`), or an EPUB 3 `<meta refines>` for the node.
fn property(metadata: &[Node], node: &Node, name: &str) -> Option<String> {
    if let Some(a) = node.attributes().find(|a| a.name() == name) {
        return Some(a.value().trim().to_owned()).filter(|v| !v.is_empty());
    }
    let id = node.attribute("id")?;
    metadata
        .iter()
        .find(|m| {
            m.attribute("property") == Some(name)
                && m.attribute("refines").and_then(|r| r.strip_prefix('#')) == Some(id)
        })
        .and_then(text_of)
}

fn is_author(metadata: &[Node], node: &Node) -> bool {
    property(metadata, node, "role").is_none_or(|role| role == "aut")
}

fn isbn_of(node: &Node) -> Option<String> {
    let text = text_of(node)?;
    let lower = text.to_ascii_lowercase();
    if let Some(isbn) = lower
        .strip_prefix("urn:isbn:")
        .or(lower.strip_prefix("isbn:"))
    {
        return Some(isbn.to_uppercase());
    }
    let scheme = node.attributes().find(|a| a.name() == "scheme")?;
    scheme.value().eq_ignore_ascii_case("isbn").then_some(text)
}

/// Writes a copy of `source` to `target` with new metadata. Every other entry of the
/// archive is copied byte for byte, in the same order, so the text cannot change.
pub fn write_metadata(source: &Path, target: &Path, meta: &Metadata) -> Result<(), Error> {
    let mut zip =
        ZipArchive::new(File::open(source).map_err(Error::Unreadable)?).map_err(zip_error)?;
    if zip.index_for_name("META-INF/signatures.xml").is_some() {
        return Err(Error::Signed);
    }
    let opf_path = opf_path(&mut zip)?;
    let opf = rewrite_opf(&read_text(&mut zip, &opf_path)?, meta)?;

    let file = File::create_new(target).map_err(Error::Unreadable)?;
    let mut out = ZipWriter::new(file);
    for index in 0..zip.len() {
        let entry = zip.by_index_raw(index).map_err(zip_error)?;
        let is_opf = entry.name().map_err(zip_error)? == opf_path;
        if is_opf {
            drop(entry);
            out.start_file(opf_path.as_str(), SimpleFileOptions::default())
                .map_err(zip_error)?;
            out.write_all(opf.as_bytes()).map_err(Error::Unreadable)?;
        } else {
            out.raw_copy_file(entry).map_err(zip_error)?;
        }
    }
    out.finish().map_err(zip_error)?;
    Ok(())
}

pub(crate) fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// Replaces the managed entries of `<metadata>` and keeps everything else as written.
fn rewrite_opf(opf: &str, meta: &Metadata) -> Result<String, Error> {
    let doc = parse(opf)?;
    let package = doc.root_element();
    let epub3 = package
        .attribute("version")
        .is_some_and(|v| v.starts_with('3'));
    let unique_id = package.attribute("unique-identifier");
    let metadata = package
        .children()
        .find(|n| n.tag_name().name() == "metadata")
        .ok_or_else(|| Error::Invalid("el OPF no tiene <metadata>".into()))?;
    let elements: Vec<Node> = metadata.children().filter(Node::is_element).collect();
    let (Some(first), Some(last)) = (metadata.first_child(), metadata.last_child()) else {
        return Err(Error::Invalid("<metadata> está vacío".into()));
    };

    let is = |n: &Node, ns: &str, name: &str| {
        n.tag_name().namespace() == Some(ns) && n.tag_name().name() == name
    };
    let managed = |n: &Node| {
        if n.tag_name().namespace() == Some(DC) {
            return match n.tag_name().name() {
                "title" | "subject" | "description" | "publisher" | "date" => true,
                "language" => meta.language.is_some(),
                "creator" => is_author(&elements, n),
                "identifier" => n.attribute("id") != unique_id && isbn_of(n).is_some(),
                _ => false,
            };
        }
        is(n, OPF, "meta")
            && (n.attribute("name").is_some_and(|name| {
                [
                    "calibre:series",
                    "calibre:series_index",
                    "calibre:author_sort",
                ]
                .contains(&name)
            }) || n.attribute("property") == Some("belongs-to-collection"))
    };
    let dropped: HashSet<&str> = elements
        .iter()
        .filter(|n| managed(n))
        .filter_map(|n| n.attribute("id"))
        .collect();
    let refines_dropped = |n: &Node| {
        n.attribute("refines")
            .and_then(|r| r.strip_prefix('#'))
            .is_some_and(|id| dropped.contains(id))
    };

    let mut kept = String::new();
    for node in metadata.children() {
        if !(node.is_element() && (managed(&node) || refines_dropped(&node))) {
            kept.push_str(&opf[node.range()]);
        }
    }

    // Use the prefixes the book already declares; otherwise declare them on each element.
    let prefix_of = |ns: &str| metadata.lookup_prefix(ns).filter(|p| !p.is_empty());
    let dc = |tag: &str, attributes: &str, text: &str| match prefix_of(DC) {
        Some(p) => format!("\n    <{p}:{tag}{attributes}>{}</{p}:{tag}>", escape(text)),
        None => format!(
            "\n    <dc:{tag} xmlns:dc=\"{DC}\"{attributes}>{}</dc:{tag}>",
            escape(text)
        ),
    };
    let tag = &opf[metadata.range()];
    let meta_tag = match tag[1..].split([' ', '>', '\n', '\r', '\t', '/']).next() {
        Some(name) if name.contains(':') => {
            format!("{}:meta", name.split(':').next().unwrap_or(""))
        }
        _ => "meta".to_owned(),
    };
    let opf_attr = |name: &str, value: &str| match prefix_of(OPF) {
        Some(p) => format!(" {p}:{name}=\"{}\"", escape(value)),
        None => format!(" xmlns:opf=\"{OPF}\" opf:{name}=\"{}\"", escape(value)),
    };

    let mut added = String::new();
    added += &dc("title", "", &meta.title);
    for (i, author) in meta.authors.iter().enumerate() {
        if epub3 {
            let id = format!("papyrus-author-{}", i + 1);
            added += &dc("creator", &format!(" id=\"{id}\""), &author.name);
            added += &format!(
                "\n    <{meta_tag} refines=\"#{id}\" property=\"role\" scheme=\"marc:relators\">aut</{meta_tag}>"
            );
            if let Some(sort) = &author.file_as {
                added += &format!(
                    "\n    <{meta_tag} refines=\"#{id}\" property=\"file-as\">{}</{meta_tag}>",
                    escape(sort)
                );
            }
        } else {
            let mut attributes = opf_attr("role", "aut");
            if let Some(sort) = &author.file_as {
                // Both attributes share one inline declaration when the book has no prefix.
                attributes +=
                    &opf_attr("file-as", sort).replace(&format!(" xmlns:opf=\"{OPF}\""), "");
            }
            added += &dc("creator", &attributes, &author.name);
        }
    }
    let sorts: Vec<&str> = meta
        .authors
        .iter()
        .filter_map(|a| a.file_as.as_deref())
        .collect();
    if !sorts.is_empty() {
        added += &format!(
            "\n    <{meta_tag} name=\"calibre:author_sort\" content=\"{}\"/>",
            escape(&sorts.join(" & "))
        );
    }
    for subject in &meta.subjects {
        added += &dc("subject", "", subject);
    }
    let optional = [
        ("description", &meta.description),
        ("language", &meta.language),
        ("publisher", &meta.publisher),
        ("date", &meta.published),
    ];
    for (name, value) in optional {
        if let Some(value) = value {
            added += &dc(name, "", value);
        }
    }
    if let Some(isbn) = &meta.isbn {
        added += &dc("identifier", "", &format!("urn:isbn:{isbn}"));
    }
    if let Some(series) = &meta.series {
        added += &format!(
            "\n    <{meta_tag} name=\"calibre:series\" content=\"{}\"/>",
            escape(series)
        );
        let index = meta.series_index.map(|i| i.to_string());
        if let Some(index) = &index {
            added +=
                &format!("\n    <{meta_tag} name=\"calibre:series_index\" content=\"{index}\"/>");
        }
        if epub3 {
            added += &format!(
                "\n    <{meta_tag} property=\"belongs-to-collection\" id=\"papyrus-series\">{}</{meta_tag}>\n    <{meta_tag} refines=\"#papyrus-series\" property=\"collection-type\">series</{meta_tag}>",
                escape(series)
            );
            if let Some(index) = &index {
                added += &format!(
                    "\n    <{meta_tag} refines=\"#papyrus-series\" property=\"group-position\">{index}</{meta_tag}>"
                );
            }
        }
    }

    let start = first.range().start;
    let end = last.range().end;
    Ok(format!(
        "{}{}{added}\n  {}",
        &opf[..start],
        kept.trim_end(),
        &opf[end..]
    ))
}

pub(crate) fn read_entry<R: Read + Seek>(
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

pub(crate) fn parse(xml: &str) -> Result<Document<'_>, Error> {
    let options = ParsingOptions {
        allow_dtd: true,
        ..ParsingOptions::default()
    };
    Document::parse_with_options(xml, options).map_err(|e| Error::Invalid(e.to_string()))
}

pub(crate) fn text_of(node: &Node) -> Option<String> {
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
pub(crate) fn image_extension(bytes: &[u8]) -> Option<&'static str> {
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

    /// A minimal EPUB 2; `metadata` is raw OPF metadata and `text` is its only chapter.
    pub fn write_epub(path: &Path, metadata: &str, text: &str) {
        write_package(
            path,
            r#"<package xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf" unique-identifier="uid">
<metadata>"#,
            metadata,
            text,
        );
    }

    /// The same as an EPUB 3 whose prefixes are declared on `<metadata>`, as Calibre does.
    pub fn write_epub3(path: &Path, metadata: &str, text: &str) {
        write_package(
            path,
            r#"<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">"#,
            metadata,
            text,
        );
    }

    fn write_package(path: &Path, open: &str, metadata: &str, text: &str) {
        let opf = format!(
            r#"{open}{metadata}</metadata>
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
        let meta = &book.meta;

        assert_eq!(meta.title, "Rayuela");
        assert_eq!(meta.authors.len(), 1);
        assert_eq!(meta.authors[0].name, "Julio Cortázar");
        assert_eq!(meta.subjects, ["Novela"]);
        assert_eq!(meta.series.as_deref(), Some("Obras"));
        assert_eq!(meta.series_index, Some(2.5));
        assert_eq!(book.cover.unwrap().extension, "png");
    }

    #[test]
    fn finds_a_cover_nobody_declared() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.epub");
        let book = |manifest: &str| {
            let opf = format!(
                r#"<package xmlns="http://www.idpf.org/2007/opf"><metadata/><manifest>
<item id="c" href="Text/cubierta.xhtml" media-type="application/xhtml+xml"/>{manifest}</manifest>
<spine><itemref idref="c"/></spine></package>"#
            );
            write_zip(
                &path,
                &[
                    (
                        "META-INF/container.xml",
                        br#"<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>"#,
                    ),
                    ("book.opf", opf.as_bytes()),
                    (
                        "Text/cubierta.xhtml",
                        br#"<html><body><img src="../Images/uno.png"/></body></html>"#,
                    ),
                    ("Images/uno.png", b"\x89PNG first page"),
                    ("Images/cover.jpg", b"\xFF\xD8\xFF named"),
                ],
            );
            read(&path).unwrap().cover.map(|c| c.extension)
        };
        let page = r#"<item id="a" href="Images/uno.png" media-type="image/png"/>"#;
        let named = r#"<item id="b" href="Images/cover.jpg" media-type="image/jpeg"/>"#;

        assert_eq!(book(&format!("{page}{named}")), Some("jpg"));
        assert_eq!(book(page), Some("png"));
        assert_eq!(book(""), Some("png"));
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

        assert_eq!(book.meta.title, "Sin título");
        assert_eq!(book.meta.series.as_deref(), Some("Saga"));
        assert_eq!(book.meta.series_index, Some(3.0));
    }

    fn edited() -> Metadata {
        Metadata {
            title: "Rayuela & otros".into(),
            authors: vec![
                Creator {
                    name: "Julio Cortázar".into(),
                    file_as: Some("Cortázar, Julio".into()),
                },
                Creator {
                    name: "Ana Ruiz".into(),
                    file_as: None,
                },
            ],
            subjects: vec!["Novela".into(), "Clásicos".into()],
            series: Some("Obras <completas>".into()),
            series_index: Some(2.5),
            description: Some("Una <b>novela</b>".into()),
            language: Some("es".into()),
            publisher: Some("Sudamericana".into()),
            published: Some("1963".into()),
            isbn: Some("9788437604572".into()),
        }
    }

    const OLD: &str = r##"<dc:identifier id="uid">urn:uuid:1234</dc:identifier>
<dc:title>Viejo</dc:title>
<dc:creator id="t" opf:role="trl">Traductora</dc:creator>
<dc:creator id="a">Autor viejo</dc:creator>
<meta refines="#a" property="file-as">Viejo, Autor</meta>
<dc:subject>Borrar</dc:subject>
<dc:identifier>urn:isbn:111</dc:identifier>
<meta name="calibre:series" content="Vieja"/>
<meta name="cover" content="img"/>"##;

    fn round_trip(write: fn(&Path, &str, &str)) -> (Book, Book, String) {
        let dir = tempfile::tempdir().unwrap();
        let (source, target) = (dir.path().join("a.epub"), dir.path().join("b.epub"));
        write(&source, OLD, "texto");
        write_metadata(&source, &target, &edited()).unwrap();
        let mut zip = ZipArchive::new(File::open(&target).unwrap()).unwrap();
        let opf = read_text(&mut zip, "OPS/book.opf").unwrap();
        (read(&source).unwrap(), read(&target).unwrap(), opf)
    }

    #[test]
    fn writing_metadata_keeps_the_text_and_everything_unmanaged() {
        for write in [write_epub as fn(&Path, &str, &str), write_epub3] {
            let (before, after, opf) = round_trip(write);
            assert_eq!(after.fingerprint, before.fingerprint);
            assert_eq!(after.meta, edited());
            assert!(after.cover.is_some());
            assert!(opf.contains("urn:uuid:1234"), "{opf}");
            assert!(opf.contains("Traductora"), "{opf}");
            assert!(!opf.contains("Viejo") && !opf.contains("111") && !opf.contains("Borrar"));
            assert!(opf.contains(r#"name="calibre:author_sort" content="Cortázar, Julio""#));
        }
    }

    #[test]
    fn epub3_series_is_written_in_both_forms() {
        let (_, _, opf) = round_trip(write_epub3);
        assert!(opf.contains(r#"<meta name="calibre:series" content="Obras &lt;completas&gt;"/>"#));
        assert!(opf.contains(r#"property="belongs-to-collection" id="papyrus-series""#));
        assert!(opf.contains(r#"property="group-position">2.5<"#));
    }

    #[test]
    fn signed_books_are_not_rewritten() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("a.epub");
        write_zip(&source, &[("META-INF/signatures.xml", b"<signatures/>")]);
        let result = write_metadata(&source, &dir.path().join("b.epub"), &edited());
        assert!(matches!(result, Err(Error::Signed)));
        assert!(!dir.path().join("b.epub").exists());
    }

    #[test]
    fn a_calibre_sidecar_gives_the_series() {
        let xml = r#"<package xmlns="http://www.idpf.org/2007/opf"><metadata>
<meta name="calibre:series" content="Fundación"/><meta name="calibre:series_index" content="4.0"/>
</metadata></package>"#;
        assert_eq!(sidecar_series(xml), Some(("Fundación".into(), Some(4.0))));
        assert_eq!(sidecar_series("<package/>"), None);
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

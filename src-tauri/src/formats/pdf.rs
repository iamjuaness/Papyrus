//! PDF: metadata in the Info dictionary and the XMP packet, which most readers prefer.
//! Changes are appended as an incremental update, so the original bytes stay as they were.

use std::{fs, path::Path};

use lopdf::{Dictionary, Document, IncrementalDocument, Object, ObjectId, Stream, StringFormat};
use roxmltree::Node;

use super::{number, stem};
use crate::epub::{Book, Creator, Error, Metadata, escape, parse};

const MAX_BYTES: u64 = 512 * 1024 * 1024;
const DC: &str = "http://purl.org/dc/elements/1.1/";
const PDF: &str = "http://ns.adobe.com/pdf/1.3/";
const CALIBRE: &str = "http://calibre-ebook.com/xmp-namespace";
const CALIBRE_SI: &str = "http://calibre-ebook.com/xmp-namespace-series-index";
const RDF: &str = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const XMP: &str = "http://ns.adobe.com/xap/1.0/";
const XMPIDQ: &str = "http://ns.adobe.com/xmp/Identifier/qual/1.0/";

fn load(path: &Path) -> Result<(Vec<u8>, Document), Error> {
    let size = fs::metadata(path).map_err(Error::Unreadable)?.len();
    if size > MAX_BYTES {
        return Err(Error::Invalid("el PDF es demasiado grande".into()));
    }
    let bytes = fs::read(path).map_err(Error::Unreadable)?;
    let doc = Document::load_mem(&bytes).map_err(|e| match e {
        lopdf::Error::InvalidPassword | lopdf::Error::Decryption(_) => Error::Protected,
        other => Error::Invalid(other.to_string()),
    })?;
    Ok((bytes, doc))
}

/// Text strings are UTF-16 with a byte order mark, UTF-8 with one, or PDFDocEncoding,
/// which matches Latin-1 for letters.
fn decode(bytes: &[u8]) -> String {
    if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        let units: Vec<u16> = rest
            .as_chunks::<2>()
            .0
            .iter()
            .map(|&c| u16::from_be_bytes(c))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    if let Some(rest) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        return String::from_utf8_lossy(rest).into_owned();
    }
    bytes.iter().map(|&b| b as char).collect()
}

fn encode(text: &str) -> Object {
    if text.is_ascii() {
        return Object::String(text.as_bytes().to_vec(), StringFormat::Literal);
    }
    let mut bytes = vec![0xFE, 0xFF];
    for unit in text.encode_utf16() {
        bytes.extend(unit.to_be_bytes());
    }
    Object::String(bytes, StringFormat::Hexadecimal)
}

fn info_id(doc: &Document) -> Option<ObjectId> {
    doc.trailer.get(b"Info").ok()?.as_reference().ok()
}

fn info(doc: &Document) -> Dictionary {
    match doc.trailer.get(b"Info") {
        Ok(Object::Reference(id)) => doc.get_dictionary(*id).cloned().unwrap_or_default(),
        Ok(Object::Dictionary(dict)) => dict.clone(),
        _ => Dictionary::new(),
    }
}

fn info_text(info: &Dictionary, key: &[u8]) -> Option<String> {
    match info.get(key).ok()? {
        Object::String(bytes, _) => Some(decode(bytes).trim().to_owned()).filter(|t| !t.is_empty()),
        _ => None,
    }
}

fn root_id(doc: &Document) -> Result<ObjectId, Error> {
    doc.trailer
        .get(b"Root")
        .and_then(Object::as_reference)
        .map_err(|_| Error::Invalid("el PDF no tiene catálogo".into()))
}

fn xmp(doc: &Document) -> Option<String> {
    let catalog = doc.catalog().ok()?;
    let id = catalog.get(b"Metadata").ok()?.as_reference().ok()?;
    let stream = doc.get_object(id).ok()?.as_stream().ok()?;
    let bytes = stream.get_plain_content_with_limit(16 * 1024 * 1024).ok()?;
    Some(
        String::from_utf8_lossy(&bytes)
            .trim_start_matches('\u{feff}')
            .to_owned(),
    )
}

/// Values of an XMP property: the items of its list, or its own text.
fn property(doc: &roxmltree::Document, ns: &str, name: &str) -> Vec<String> {
    let Some(node) = doc
        .descendants()
        .find(|n| n.tag_name().namespace() == Some(ns) && n.tag_name().name() == name)
    else {
        return Vec::new();
    };
    let items: Vec<String> = node
        .descendants()
        .filter(|n| n.tag_name().namespace() == Some(RDF) && n.tag_name().name() == "li")
        .filter_map(|n| deep_text(&n))
        .collect();
    if items.is_empty() {
        deep_text(&node).into_iter().collect()
    } else {
        items
    }
}

fn deep_text(node: &Node) -> Option<String> {
    let text: String = node
        .descendants()
        .filter(Node::is_text)
        .filter_map(|n| n.text())
        .collect();
    let text = text.trim();
    (!text.is_empty()).then(|| text.to_owned())
}

/// The text of every page and of every image, but no metadata stream: what the book is.
fn fingerprint(doc: &Document) -> Result<String, Error> {
    let mut hasher = blake3::Hasher::new();
    let mut streams = 0;
    for object in doc.objects.values() {
        if let Object::Stream(stream) = object {
            let kind = stream.dict.get(b"Type").and_then(Object::as_name).ok();
            if matches!(kind, Some(b"Metadata" | b"XRef" | b"ObjStm")) {
                continue;
            }
            hasher.update(&(stream.content.len() as u64).to_le_bytes());
            hasher.update(&stream.content);
            streams += 1;
        }
    }
    if streams == 0 || doc.get_pages().is_empty() {
        return Err(Error::Invalid("no tiene páginas".into()));
    }
    hasher.update(&(doc.get_pages().len() as u64).to_le_bytes());
    Ok(hasher.finalize().to_hex().to_string())
}

pub fn read(path: &Path) -> Result<Book, Error> {
    let (_, doc) = load(path)?;
    let fingerprint = fingerprint(&doc)?;
    let info = info(&doc);
    let packet = xmp(&doc);
    let xml = packet.as_deref().and_then(|x| parse(x).ok());
    let get = |ns: &str, name: &str| {
        xml.as_ref()
            .map_or_else(Vec::new, |d| property(d, ns, name))
    };
    let first = |ns: &str, name: &str| get(ns, name).into_iter().next();

    let mut authors: Vec<String> = get(DC, "creator");
    if authors.is_empty() {
        authors = info_text(&info, b"Author")
            .map(|a| {
                a.split([';', '&'])
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_owned)
                    .collect()
            })
            .unwrap_or_default();
    }
    let mut subjects = get(DC, "subject");
    if subjects.is_empty() {
        subjects = info_text(&info, b"Keywords")
            .map(|k| {
                k.split([',', ';'])
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_owned)
                    .collect()
            })
            .unwrap_or_default();
    }
    let series = xml.as_ref().and_then(|d| {
        let node = d.descendants().find(|n| {
            n.tag_name().namespace() == Some(CALIBRE) && n.tag_name().name() == "series"
        })?;
        let name = node
            .descendants()
            .find(|n| n.tag_name().name() == "value")
            .and_then(|n| deep_text(&n))
            .or_else(|| deep_text(&node))?;
        let index = d
            .descendants()
            .find(|n| {
                n.tag_name().namespace() == Some(CALIBRE_SI)
                    && n.tag_name().name() == "series_index"
            })
            .and_then(|n| deep_text(&n))
            .and_then(|i| i.parse().ok());
        Some((name, index))
    });
    let isbn = first(DC, "identifier").and_then(|i| {
        let lower = i.to_ascii_lowercase();
        lower
            .strip_prefix("urn:isbn:")
            .or(lower.strip_prefix("isbn:"))
            .map(str::to_uppercase)
    });

    Ok(Book {
        fingerprint,
        meta: Metadata {
            title: first(DC, "title")
                .or_else(|| info_text(&info, b"Title"))
                .unwrap_or_else(|| stem(path)),
            authors: authors
                .into_iter()
                .map(|name| Creator {
                    name,
                    file_as: None,
                })
                .collect(),
            subjects,
            series_index: series.as_ref().and_then(|s| s.1),
            series: series.map(|s| s.0),
            description: first(DC, "description").or_else(|| info_text(&info, b"Subject")),
            language: first(DC, "language"),
            publisher: first(DC, "publisher"),
            published: first(DC, "date"),
            isbn,
        },
        // The interface draws the first page when there is no cover.
        cover: None,
    })
}

/// The properties Papyrus writes, as XMP elements that carry their own namespaces.
fn managed_xmp(meta: &Metadata) -> String {
    let list = |name: &str, kind: &str, items: &[String]| {
        if items.is_empty() {
            return String::new();
        }
        let lis: String = items
            .iter()
            .map(|i| format!("<rdf:li>{}</rdf:li>", escape(i)))
            .collect();
        format!(r#"<dc:{name} xmlns:dc="{DC}"><rdf:{kind}>{lis}</rdf:{kind}></dc:{name}>"#)
    };
    let alt = |name: &str, value: &Option<String>| {
        value.as_ref().map_or_else(String::new, |v| {
            format!(
                r#"<dc:{name} xmlns:dc="{DC}"><rdf:Alt><rdf:li xml:lang="x-default">{}</rdf:li></rdf:Alt></dc:{name}>"#,
                escape(v)
            )
        })
    };
    let one = |v: &Option<String>| v.iter().cloned().collect::<Vec<_>>();
    let authors: Vec<String> = meta.authors.iter().map(|a| a.name.clone()).collect();
    let mut out = alt("title", &Some(meta.title.clone()));
    out += &list("creator", "Seq", &authors);
    out += &alt("description", &meta.description);
    out += &list("subject", "Bag", &meta.subjects);
    out += &list("language", "Bag", &one(&meta.language));
    out += &list("publisher", "Bag", &one(&meta.publisher));
    out += &list("date", "Seq", &one(&meta.published));
    if let Some(isbn) = &meta.isbn {
        out += &format!(r#"<dc:identifier xmlns:dc="{DC}">urn:isbn:{isbn}</dc:identifier>"#);
        // The qualified form Calibre reads as an ISBN.
        out += &format!(
            r#"<xmp:Identifier xmlns:xmp="{XMP}" xmlns:xmpidq="{XMPIDQ}"><rdf:Bag><rdf:li rdf:parseType="Resource"><xmpidq:Scheme>isbn</xmpidq:Scheme><rdf:value>{}</rdf:value></rdf:li></rdf:Bag></xmp:Identifier>"#,
            escape(isbn)
        );
    }
    if !meta.subjects.is_empty() {
        out += &format!(
            r#"<pdf:Keywords xmlns:pdf="{PDF}">{}</pdf:Keywords>"#,
            escape(&meta.subjects.join(", "))
        );
    }
    if let Some(series) = &meta.series {
        let index = meta.series_index.map_or_else(String::new, |i| {
            format!(
                "<calibreSI:series_index>{}</calibreSI:series_index>",
                number(i)
            )
        });
        out += &format!(
            r#"<calibre:series xmlns:calibre="{CALIBRE}" xmlns:calibreSI="{CALIBRE_SI}" rdf:parseType="Resource"><rdf:value>{}</rdf:value>{index}</calibre:series>"#,
            escape(series)
        );
    }
    out
}

/// The XMP packet with the managed properties replaced and every other one kept.
fn rewrite_xmp(old: Option<&str>, meta: &Metadata) -> Result<String, Error> {
    let managed = managed_xmp(meta);
    let fresh = || {
        format!(
            r#"<?xpacket begin="{bom}" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="{RDF}"><rdf:Description rdf:about="">{managed}</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>"#,
            bom = '\u{feff}'
        )
    };
    let Some(old) = old else {
        return Ok(fresh());
    };
    let Ok(doc) = parse(old) else {
        return Ok(fresh());
    };
    let is_managed = |n: &Node| {
        let (ns, name) = (n.tag_name().namespace(), n.tag_name().name());
        (ns == Some(DC)
            && matches!(
                name,
                "title"
                    | "creator"
                    | "description"
                    | "subject"
                    | "language"
                    | "publisher"
                    | "date"
                    | "identifier"
            ))
            || (ns == Some(PDF) && name == "Keywords")
            || (ns == Some(XMP) && name == "Identifier")
            || (ns == Some(CALIBRE) && name == "series")
    };
    let descriptions: Vec<Node> = doc
        .descendants()
        .filter(|n| n.tag_name().namespace() == Some(RDF) && n.tag_name().name() == "Description")
        .collect();
    let Some(target) = descriptions.first() else {
        return Ok(fresh());
    };
    // Edits from the end, so earlier offsets stay valid.
    let mut edits: Vec<(std::ops::Range<usize>, String)> = descriptions
        .iter()
        .flat_map(|d| d.children().filter(|c| c.is_element() && is_managed(c)))
        .map(|n| (n.range(), String::new()))
        .collect();
    let range = target.range();
    let source = &old[range.clone()];
    if source.ends_with("/>") {
        let qname: String = source[1..]
            .chars()
            .take_while(|c| !c.is_whitespace() && *c != '/' && *c != '>')
            .collect();
        edits.push((range.end - 2..range.end, format!(">{managed}</{qname}>")));
    } else {
        let close = source
            .rfind("</")
            .ok_or_else(|| Error::Invalid("XMP mal formado".into()))?;
        edits.push((range.start + close..range.start + close, managed));
    }
    edits.sort_by_key(|(r, _)| std::cmp::Reverse(r.start));
    let mut out = old.to_owned();
    for (r, text) in edits {
        out.replace_range(r, &text);
    }
    Ok(out)
}

pub fn write_metadata(source: &Path, target: &Path, meta: &Metadata) -> Result<(), Error> {
    let (bytes, doc) = load(source)?;
    if doc.trailer.has(b"Encrypt") {
        return Err(Error::Invalid(
            "el PDF está cifrado y no se puede modificar".into(),
        ));
    }
    let catalog = doc
        .catalog()
        .map_err(|_| Error::Invalid("el PDF no tiene catálogo".into()))?;
    let signed = catalog
        .get(b"AcroForm")
        .ok()
        .and_then(|f| match f {
            Object::Reference(id) => doc.get_dictionary(*id).ok(),
            Object::Dictionary(d) => Some(d),
            _ => None,
        })
        .and_then(|f| f.get(b"SigFlags").ok()?.as_i64().ok())
        .is_some_and(|flags| flags != 0);
    if signed {
        return Err(Error::Signed);
    }

    let mut info = info(&doc);
    let set = |info: &mut Dictionary, key: &str, value: Option<String>| match value {
        Some(v) => info.set(key, encode(&v)),
        None => {
            info.remove(key.as_bytes());
        }
    };
    let authors: Vec<&str> = meta.authors.iter().map(|a| a.name.as_str()).collect();
    set(&mut info, "Title", Some(meta.title.clone()));
    set(
        &mut info,
        "Author",
        (!authors.is_empty()).then(|| authors.join(" & ")),
    );
    set(&mut info, "Subject", meta.description.clone());
    set(
        &mut info,
        "Keywords",
        (!meta.subjects.is_empty()).then(|| meta.subjects.join(", ")),
    );
    let packet = rewrite_xmp(xmp(&doc).as_deref(), meta)?;
    let root = root_id(&doc)?;
    let old_info = info_id(&doc);

    let mut update = IncrementalDocument::create_from(bytes, doc);
    let stream = Stream::new(
        lopdf::dictionary! { "Type" => "Metadata", "Subtype" => "XML" },
        packet.into_bytes(),
    )
    .with_compression(false);
    let new = &mut update.new_document;
    let xmp_id = new.add_object(stream);
    match old_info {
        Some(id) => new.set_object(id, info),
        None => {
            let id = new.add_object(info);
            new.trailer.set("Info", Object::Reference(id));
        }
    }
    update
        .opt_clone_object_to_new_document(root)
        .map_err(|e| Error::Invalid(e.to_string()))?;
    if let Ok(Object::Dictionary(catalog)) = update.new_document.get_object_mut(root) {
        catalog.set("Metadata", Object::Reference(xmp_id));
    }
    let mut out = Vec::new();
    update
        .save_to(&mut out)
        .map_err(|e| Error::Invalid(e.to_string()))?;
    let mut file = fs::File::create_new(target).map_err(Error::Unreadable)?;
    std::io::Write::write_all(&mut file, &out).map_err(Error::Unreadable)
}

#[cfg(test)]
pub mod tests {
    use lopdf::{content::Content, content::Operation, dictionary};

    use super::*;

    /// A one-page PDF with `text` on it and an Info title.
    pub fn write_pdf(path: &Path, title: &str, text: &str) {
        let mut doc = Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        let content = Content {
            operations: vec![
                Operation::new("BT", vec![]),
                Operation::new("Tj", vec![Object::string_literal(text)]),
                Operation::new("ET", vec![]),
            ],
        };
        let content_id = doc.add_object(Stream::new(dictionary! {}, content.encode().unwrap()));
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "Contents" => content_id,
            "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()],
        });
        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {
                "Type" => "Pages",
                "Kids" => vec![page_id.into()],
                "Count" => 1,
            }),
        );
        let catalog_id = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
        doc.trailer.set("Root", catalog_id);
        let info_id = doc.add_object(dictionary! { "Title" => Object::string_literal(title) });
        doc.trailer.set("Info", info_id);
        doc.save(path).unwrap();
    }

    #[test]
    fn metadata_goes_into_info_and_xmp_and_the_pages_stay() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("libro.pdf");
        write_pdf(&path, "Viejo", "Hola");
        let before = read(&path).unwrap();
        assert_eq!(before.meta.title, "Viejo");

        let meta = Metadata {
            title: "Cien años".into(),
            authors: vec![
                Creator {
                    name: "Gabriel García Márquez".into(),
                    file_as: None,
                },
                Creator {
                    name: "Ana Ruiz".into(),
                    file_as: None,
                },
            ],
            subjects: vec!["Novela".into(), "Realismo".into()],
            series: Some("Macondo".into()),
            series_index: Some(2.0),
            description: Some("Una saga".into()),
            language: Some("es".into()),
            publisher: Some("Sudamericana".into()),
            published: Some("1967".into()),
            isbn: Some("9780307474728".into()),
        };
        let target = dir.path().join("nuevo.pdf");
        write_metadata(&path, &target, &meta).unwrap();
        let after = read(&target).unwrap();
        assert_eq!(after.fingerprint, before.fingerprint);
        assert_eq!(after.meta, meta);
        // The original bytes come first, untouched.
        let (old, new) = (fs::read(&path).unwrap(), fs::read(&target).unwrap());
        assert_eq!(&new[..old.len()], &old[..]);
        let info = info(&Document::load(&target).unwrap());
        assert_eq!(info_text(&info, b"Title").as_deref(), Some("Cien años"));

        // A second edit keeps the XMP well formed.
        let again = dir.path().join("otra.pdf");
        let edited = Metadata {
            series: None,
            series_index: None,
            ..meta.clone()
        };
        write_metadata(&target, &again, &edited).unwrap();
        assert_eq!(read(&again).unwrap().meta, edited);
    }
}

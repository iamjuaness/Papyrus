//! FictionBook 2: one XML file, alone or in a ZIP, with the metadata in `<description>`.

use std::{
    fs::{self, File},
    io::Write,
    ops::Range,
    path::Path,
};

use base64::Engine;
use roxmltree::Node;
use zip::ZipArchive;

use super::{cbz::rewrite_zip, number, paragraphs, stem};
use crate::epub::{
    Book, Cover, Creator, Error, Metadata, escape, image_extension, parse, read_entry, zip_error,
};

const MAX_BYTES: u64 = 200 * 1024 * 1024;

/// FB2 files are often in a legacy encoding named in the XML declaration.
pub fn decode(bytes: &[u8]) -> String {
    if let Some((encoding, bom)) = encoding_rs::Encoding::for_bom(bytes) {
        return encoding
            .decode_without_bom_handling(&bytes[bom..])
            .0
            .into_owned();
    }
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(200)]);
    let label = head
        .split_once("encoding=")
        .and_then(|(_, rest)| {
            let quote = rest.chars().next()?;
            rest[1..].split(quote).next()
        })
        .and_then(|l| encoding_rs::Encoding::for_label(l.trim().as_bytes()))
        .unwrap_or(encoding_rs::UTF_8);
    label.decode_without_bom_handling(bytes).0.into_owned()
}

/// The document without its XML declaration, which may name an encoding it no longer has.
fn body(xml: &str) -> &str {
    let xml = xml.trim_start();
    match xml.strip_prefix("<?xml") {
        Some(rest) => rest.split_once("?>").map_or(xml, |(_, after)| after),
        None => xml,
    }
}

fn child<'a, 'i>(node: Node<'a, 'i>, name: &str) -> Option<Node<'a, 'i>> {
    node.children()
        .find(|c| c.is_element() && c.tag_name().name() == name)
}

fn all<'a, 'i: 'a>(node: Node<'a, 'i>, name: &'a str) -> impl Iterator<Item = Node<'a, 'i>> {
    node.children()
        .filter(move |c| c.is_element() && c.tag_name().name() == name)
}

fn deep_text(node: &Node) -> Option<String> {
    let text: String = node
        .descendants()
        .filter(Node::is_text)
        .filter_map(|n| n.text())
        .collect();
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    (!text.is_empty()).then_some(text)
}

fn read_xml(xml: &str, path: &Path) -> Result<Book, Error> {
    let doc = parse(body(xml))?;
    let root = doc.root_element();
    let missing = || Error::Invalid("FB2 sin <title-info>".into());
    let description = child(root, "description").ok_or_else(missing)?;
    let info = child(description, "title-info").ok_or_else(missing)?;
    let publish = child(description, "publish-info");

    let mut hasher = blake3::Hasher::new();
    let mut letters = 0;
    for body in all(root, "body") {
        for text in body
            .descendants()
            .filter_map(|n| n.text().filter(|_| n.is_text()))
        {
            hasher.update(text.as_bytes());
            letters += text.trim().len();
        }
    }
    if letters == 0 {
        return Err(Error::Invalid("no tiene texto".into()));
    }

    let authors = all(info, "author")
        .filter_map(|a| {
            let parts: Vec<String> = ["first-name", "middle-name", "last-name"]
                .iter()
                .filter_map(|n| child(a, n).as_ref().and_then(deep_text))
                .collect();
            let name = if parts.is_empty() {
                child(a, "nickname").as_ref().and_then(deep_text)?
            } else {
                parts.join(" ")
            };
            Some(Creator {
                name,
                file_as: None,
            })
        })
        .collect();
    let sequence = child(info, "sequence");
    let text = |node: Option<Node>, name: &str| {
        node.and_then(|n| child(n, name))
            .as_ref()
            .and_then(deep_text)
    };
    let annotation = child(info, "annotation").and_then(|a| {
        let lines: Vec<String> = a
            .children()
            .filter(Node::is_element)
            .filter_map(|p| deep_text(&p))
            .collect();
        paragraphs(&lines.join("\n"))
    });

    let cover = child(info, "coverpage")
        .and_then(|c| child(c, "image"))
        .and_then(|i| {
            i.attributes()
                .find(|a| a.name() == "href")
                .map(|a| a.value().to_owned())
        })
        .and_then(|href| {
            let id = href.trim_start_matches('#').to_owned();
            all(root, "binary").find(|b| b.attribute("id") == Some(id.as_str()))
        })
        .and_then(|b| {
            let data: String = b.text()?.split_whitespace().collect();
            base64::engine::general_purpose::STANDARD.decode(data).ok()
        })
        .and_then(|bytes| image_extension(&bytes).map(|extension| Cover { bytes, extension }));

    Ok(Book {
        fingerprint: hasher.finalize().to_hex().to_string(),
        meta: Metadata {
            title: text(Some(info), "book-title").unwrap_or_else(|| stem(path)),
            authors,
            subjects: all(info, "genre").filter_map(|g| deep_text(&g)).collect(),
            series: sequence
                .and_then(|s| s.attribute("name"))
                .map(str::to_owned),
            series_index: sequence
                .and_then(|s| s.attribute("number"))
                .and_then(|n| n.trim().parse().ok()),
            description: annotation,
            language: text(Some(info), "lang"),
            publisher: text(publish, "publisher"),
            published: text(publish, "year"),
            isbn: text(publish, "isbn"),
        },
        cover,
    })
}

fn read_capped(path: &Path) -> Result<Vec<u8>, Error> {
    if fs::metadata(path).map_err(Error::Unreadable)?.len() > MAX_BYTES {
        return Err(Error::Invalid("el archivo es demasiado grande".into()));
    }
    fs::read(path).map_err(Error::Unreadable)
}

pub fn read(path: &Path) -> Result<Book, Error> {
    read_xml(&decode(&read_capped(path)?), path)
}

fn inner_name(path: &Path) -> Result<(ZipArchive<File>, String), Error> {
    let mut zip =
        ZipArchive::new(File::open(path).map_err(Error::Unreadable)?).map_err(zip_error)?;
    for i in 0..zip.len() {
        let name = zip
            .by_index_raw(i)
            .map_err(zip_error)?
            .name()
            .map_err(zip_error)?
            .into_owned();
        if name.to_ascii_lowercase().ends_with(".fb2") {
            return Ok((zip, name));
        }
    }
    Err(Error::Invalid("el ZIP no contiene un FB2".into()))
}

pub fn read_zipped(path: &Path) -> Result<Book, Error> {
    let (mut zip, name) = inner_name(path)?;
    read_xml(&decode(&read_entry(&mut zip, &name, MAX_BYTES)?), path)
}

/// Replaces the managed parts of `<title-info>` and `<publish-info>`, keeping the rest as
/// written, and saves the result as UTF-8.
fn rewrite(xml: &str, meta: &Metadata) -> Result<String, Error> {
    let source = body(xml);
    let doc = parse(source)?;
    let root = doc.root_element();
    let missing = || Error::Invalid("FB2 sin <title-info>".into());
    let description = child(root, "description").ok_or_else(missing)?;
    let info = child(description, "title-info").ok_or_else(missing)?;
    if !source[info.range()].starts_with("<title-info") {
        return Err(Error::Invalid(
            "FB2 con prefijos de espacio de nombres".into(),
        ));
    }
    let copy = |node: Node, names: &[&str]| -> String {
        node.children()
            .filter(|c| c.is_element() && names.contains(&c.tag_name().name()))
            .map(|c| &source[c.range()])
            .collect()
    };
    let tag = |name: &str, value: &Option<String>| {
        value
            .as_ref()
            .map_or_else(String::new, |v| format!("<{name}>{}</{name}>", escape(v)))
    };

    let mut title = String::from("<title-info>");
    for genre in &meta.subjects {
        title += &format!("<genre>{}</genre>", escape(genre));
    }
    for author in &meta.authors {
        title += &match author.name.rsplit_once(' ') {
            Some((first, last)) => format!(
                "<author><first-name>{}</first-name><last-name>{}</last-name></author>",
                escape(first),
                escape(last)
            ),
            None => format!(
                "<author><nickname>{}</nickname></author>",
                escape(&author.name)
            ),
        };
    }
    title += &tag("book-title", &Some(meta.title.clone()));
    if let Some(text) = meta.description.as_deref().and_then(paragraphs) {
        title += "<annotation>";
        for line in text.lines() {
            title += &format!("<p>{}</p>", escape(line));
        }
        title += "</annotation>";
    }
    title += &copy(info, &["keywords", "date", "coverpage"]);
    title += &match &meta.language {
        Some(_) => tag("lang", &meta.language),
        None => copy(info, &["lang"]),
    };
    title += &copy(info, &["src-lang", "translator"]);
    if let Some(series) = &meta.series {
        let number = meta
            .series_index
            .map_or_else(String::new, |i| format!(" number=\"{}\"", number(i)));
        title += &format!("<sequence name=\"{}\"{number}/>", escape(series));
    }
    let known = [
        "genre",
        "author",
        "book-title",
        "annotation",
        "keywords",
        "date",
        "coverpage",
        "lang",
        "src-lang",
        "translator",
        "sequence",
    ];
    title += &info
        .children()
        .filter(|c| c.is_element() && !known.contains(&c.tag_name().name()))
        .map(|c| &source[c.range()])
        .collect::<String>();
    title += "</title-info>";

    let mut edits: Vec<(Range<usize>, String)> = vec![(info.range(), title)];
    let publish = child(description, "publish-info");
    let wanted = meta.publisher.is_some() || meta.published.is_some() || meta.isbn.is_some();
    if publish.is_some() || wanted {
        let mut block = String::from("<publish-info>");
        if let Some(p) = publish {
            block += &copy(p, &["book-name"]);
        }
        block += &tag("publisher", &meta.publisher);
        if let Some(p) = publish {
            block += &copy(p, &["city"]);
        }
        block += &tag("year", &meta.published);
        block += &tag("isbn", &meta.isbn);
        if let Some(p) = publish {
            block += &p
                .children()
                .filter(|c| {
                    c.is_element()
                        && !["book-name", "publisher", "city", "year", "isbn"]
                            .contains(&c.tag_name().name())
                })
                .map(|c| &source[c.range()])
                .collect::<String>();
        }
        block += "</publish-info>";
        match publish {
            Some(p) => edits.push((p.range(), block)),
            None => {
                let end = description.range().end;
                let close = source[..end]
                    .rfind("</description>")
                    .filter(|&at| at + "</description>".len() == end)
                    .ok_or_else(|| Error::Invalid("FB2 con <description> extraña".into()))?;
                edits.push((close..close, block));
            }
        }
    }
    edits.sort_by_key(|(r, _)| std::cmp::Reverse(r.start));
    let mut out = source.to_owned();
    for (range, text) in edits {
        out.replace_range(range, &text);
    }
    Ok(format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n{}",
        out.trim_start()
    ))
}

pub fn write_metadata(source: &Path, target: &Path, meta: &Metadata) -> Result<(), Error> {
    let xml = rewrite(&decode(&read_capped(source)?), meta)?;
    let mut file = File::create_new(target).map_err(Error::Unreadable)?;
    file.write_all(xml.as_bytes()).map_err(Error::Unreadable)
}

pub fn write_zipped(source: &Path, target: &Path, meta: &Metadata) -> Result<(), Error> {
    let (mut zip, name) = inner_name(source)?;
    let xml = rewrite(&decode(&read_entry(&mut zip, &name, MAX_BYTES)?), meta)?;
    drop(zip);
    rewrite_zip(source, target, &name, xml.as_bytes(), None)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::formats::{Format, stored};

    pub const SAMPLE: &str = r##"<?xml version="1.0" encoding="windows-1251"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
<description><title-info><genre>sf</genre><author><first-name>Isaac</first-name><last-name>Asimov</last-name></author>
<book-title>Fundación</book-title><coverpage><image l:href="#c.png"/></coverpage><lang>es</lang>
<sequence name="Fundación" number="1"/></title-info><document-info><id>x</id></document-info></description>
<body><section><p>Érase una vez</p></section></body>
<binary id="c.png" content-type="image/png">iVBORw==</binary>
</FictionBook>"##;

    #[test]
    fn reads_legacy_encodings_and_writes_back_utf8() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("f.fb2");
        let (bytes, _, _) = encoding_rs::WINDOWS_1251.encode(SAMPLE);
        fs::write(&path, &bytes).unwrap();
        let before = read(&path).unwrap();
        assert_eq!(before.meta.title, "Fundación");
        assert_eq!(before.meta.authors[0].name, "Isaac Asimov");
        assert_eq!(before.meta.series_index, Some(1.0));
        assert_eq!(before.cover.unwrap().extension, "png");

        let meta = Metadata {
            title: "Fundación e Imperio".into(),
            authors: vec![Creator {
                name: "Isaac Asimov".into(),
                file_as: Some("Asimov, Isaac".into()),
            }],
            subjects: vec!["Ciencia ficción".into()],
            series: Some("Fundación".into()),
            series_index: Some(2.0),
            description: Some("Primera línea\n\nSegunda".into()),
            language: Some("es".into()),
            publisher: Some("Debolsillo".into()),
            published: Some("1952".into()),
            isbn: Some("9788497599245".into()),
        };
        let target = dir.path().join("g.fb2");
        write_metadata(&path, &target, &meta).unwrap();
        let after = read(&target).unwrap();
        assert_eq!(after.fingerprint, before.fingerprint);
        assert_eq!(after.meta, stored(&meta, Format::Fb2));
        assert!(after.cover.is_some(), "the cover is kept");
        assert!(
            fs::read_to_string(&target)
                .unwrap()
                .contains("<document-info>")
        );
    }
}

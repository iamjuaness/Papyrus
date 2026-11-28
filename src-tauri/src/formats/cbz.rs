//! Comic archives: images in a ZIP, with metadata in `ComicInfo.xml` (ComicRack's format).

use std::{
    cmp::Ordering,
    fs::File,
    io::{Read, Seek, Write},
    path::Path,
};

use roxmltree::Node;
use zip::{ZipArchive, ZipWriter, write::SimpleFileOptions};

use super::{number, stem};
use crate::epub::{
    Book, Cover, Creator, Error, Metadata, escape, image_extension, parse, read_entry, text_of,
    zip_error,
};

const IMAGES: [&str; 6] = [".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif"];
const MAX_XML: u64 = 1024 * 1024;
const MAX_COVER: u64 = 30 * 1024 * 1024;
const MANAGED: [&str; 12] = [
    "Title",
    "Series",
    "Number",
    "Summary",
    "Year",
    "Month",
    "Day",
    "Writer",
    "Publisher",
    "Genre",
    "LanguageISO",
    "GTIN",
];

/// "page2" before "page10", as people number pages.
fn natural(a: &str, b: &str) -> Ordering {
    let (mut a, mut b) = (a.chars().peekable(), b.chars().peekable());
    loop {
        match (a.peek().copied(), b.peek().copied()) {
            (None, None) => return Ordering::Equal,
            (None, _) => return Ordering::Less,
            (_, None) => return Ordering::Greater,
            (Some(x), Some(y)) if x.is_ascii_digit() && y.is_ascii_digit() => {
                let digits = |it: &mut std::iter::Peekable<std::str::Chars>| {
                    let mut n = String::new();
                    while let Some(c) = it.peek().filter(|c| c.is_ascii_digit()) {
                        n.push(*c);
                        it.next();
                    }
                    n.trim_start_matches('0').to_owned()
                };
                let (m, n) = (digits(&mut a), digits(&mut b));
                match m.len().cmp(&n.len()).then_with(|| m.cmp(&n)) {
                    Ordering::Equal => {}
                    other => return other,
                }
            }
            (Some(x), Some(y)) => {
                let (x, y) = (x.to_ascii_lowercase(), y.to_ascii_lowercase());
                if x != y {
                    return x.cmp(&y);
                }
                a.next();
                b.next();
            }
        }
    }
}

/// "2001", "2001-05" or "2001-05-02" from a date written in any of those forms.
pub fn date(text: &str) -> Option<String> {
    let mut parts = text.trim().split(['-', '/']);
    let year: u32 = parts.next()?.get(..4)?.parse().ok()?;
    let mut out = format!("{year:04}");
    for _ in 0..2 {
        match parts.next().and_then(|p| p.parse::<u32>().ok()) {
            Some(n) if (1..=31).contains(&n) => out += &format!("-{n:02}"),
            _ => break,
        }
    }
    Some(out)
}

fn info_name<R: Read + Seek>(zip: &mut ZipArchive<R>) -> Result<Option<String>, Error> {
    for i in 0..zip.len() {
        let entry = zip.by_index_raw(i).map_err(zip_error)?;
        let name = entry.name().map_err(zip_error)?;
        if name
            .rsplit('/')
            .next()
            .is_some_and(|n| n.eq_ignore_ascii_case("ComicInfo.xml"))
        {
            return Ok(Some(name.into_owned()));
        }
    }
    Ok(None)
}

pub fn read(path: &Path) -> Result<Book, Error> {
    let mut zip =
        ZipArchive::new(File::open(path).map_err(Error::Unreadable)?).map_err(zip_error)?;
    let mut pages: Vec<(String, u32, u64)> = Vec::new();
    for i in 0..zip.len() {
        let entry = zip.by_index_raw(i).map_err(zip_error)?;
        let name = entry.name().map_err(zip_error)?.into_owned();
        let lower = name.to_ascii_lowercase();
        if !entry.is_dir() && IMAGES.iter().any(|x| lower.ends_with(x)) {
            pages.push((name, entry.crc32(), entry.size()));
        }
    }
    if pages.is_empty() {
        return Err(Error::Invalid("no tiene páginas".into()));
    }
    pages.sort_by(|a, b| natural(&a.0, &b.0));
    // Page contents, by checksum and size, in reading order.
    let mut hasher = blake3::Hasher::new();
    for (_, crc, size) in &pages {
        hasher.update(&crc.to_le_bytes());
        hasher.update(&size.to_le_bytes());
    }
    let cover = read_entry(&mut zip, &pages[0].0, MAX_COVER)
        .ok()
        .and_then(|bytes| image_extension(&bytes).map(|extension| Cover { bytes, extension }));

    let mut meta = Metadata {
        title: stem(path),
        ..Metadata::default()
    };
    if let Some(name) = info_name(&mut zip)? {
        let bytes = read_entry(&mut zip, &name, MAX_XML)?;
        let xml = String::from_utf8_lossy(&bytes);
        let doc = parse(xml.trim_start_matches('\u{feff}'))?;
        let get = |name: &str| {
            doc.root_element()
                .children()
                .find(|n| n.tag_name().name() == name)
                .as_ref()
                .and_then(text_of)
        };
        let split = |name: &str| -> Vec<String> {
            get(name)
                .map(|v| {
                    v.split(',')
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(str::to_owned)
                        .collect()
                })
                .unwrap_or_default()
        };
        meta = Metadata {
            title: get("Title").unwrap_or(meta.title),
            authors: split("Writer")
                .into_iter()
                .map(|name| Creator {
                    name,
                    file_as: None,
                })
                .collect(),
            subjects: split("Genre"),
            series_index: get("Series")
                .and(get("Number"))
                .and_then(|n| n.parse().ok()),
            series: get("Series"),
            description: get("Summary"),
            language: get("LanguageISO"),
            publisher: get("Publisher"),
            published: get("Year").and_then(|y| {
                let parts = [Some(y), get("Month"), get("Day")];
                date(&parts.into_iter().flatten().collect::<Vec<_>>().join("-"))
            }),
            isbn: get("GTIN"),
        };
    }
    Ok(Book {
        fingerprint: hasher.finalize().to_hex().to_string(),
        meta,
        cover,
    })
}

fn comic_info(old: Option<&str>, meta: &Metadata) -> Result<String, Error> {
    let mut out = String::from(
        "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<ComicInfo xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\" xmlns:xsd=\"http://www.w3.org/2001/XMLSchema\">\n",
    );
    let mut add = |name: &str, value: Option<String>| {
        if let Some(v) = value {
            out += &format!("  <{name}>{}</{name}>\n", escape(&v));
        }
    };
    let authors: Vec<&str> = meta.authors.iter().map(|a| a.name.as_str()).collect();
    let mut date = meta
        .published
        .as_deref()
        .and_then(date)
        .into_iter()
        .flat_map(|d| {
            d.split('-')
                .map(|p| p.trim_start_matches('0').to_owned())
                .collect::<Vec<_>>()
        });
    add("Title", Some(meta.title.clone()));
    add("Series", meta.series.clone());
    add(
        "Number",
        meta.series.as_ref().and(meta.series_index).map(number),
    );
    add("Summary", meta.description.clone());
    add("Year", date.next());
    add("Month", date.next());
    add("Day", date.next());
    add("Writer", (!authors.is_empty()).then(|| authors.join(", ")));
    add("Publisher", meta.publisher.clone());
    add(
        "Genre",
        (!meta.subjects.is_empty()).then(|| meta.subjects.join(", ")),
    );
    add("LanguageISO", meta.language.clone());
    add("GTIN", meta.isbn.clone());
    if let Some(old) = old {
        let doc = parse(old.trim_start_matches('\u{feff}'))?;
        let source = old.trim_start_matches('\u{feff}');
        for child in doc
            .root_element()
            .children()
            .filter(Node::is_element)
            .filter(|n| !MANAGED.contains(&n.tag_name().name()))
        {
            out += "  ";
            out += &source[child.range()];
            out += "\n";
        }
    }
    out += "</ComicInfo>\n";
    Ok(out)
}

/// Copies the archive entry by entry, with `name` replaced by `contents` (or added). The
/// archive comment is kept unless `comment` replaces it.
pub fn rewrite_zip(
    source: &Path,
    target: &Path,
    name: &str,
    contents: &[u8],
    comment: Option<String>,
) -> Result<(), Error> {
    let mut zip =
        ZipArchive::new(File::open(source).map_err(Error::Unreadable)?).map_err(zip_error)?;
    let file = File::create_new(target).map_err(Error::Unreadable)?;
    let mut out = ZipWriter::new(file);
    out.set_raw_comment(match comment {
        Some(c) => c.into_bytes().into(),
        None => zip.comment().to_vec().into(),
    })
    .map_err(zip_error)?;
    let mut written = false;
    for index in 0..zip.len() {
        let entry = zip.by_index_raw(index).map_err(zip_error)?;
        if entry.name().map_err(zip_error)? == name {
            drop(entry);
            out.start_file(name, SimpleFileOptions::default())
                .map_err(zip_error)?;
            out.write_all(contents).map_err(Error::Unreadable)?;
            written = true;
        } else {
            out.raw_copy_file(entry).map_err(zip_error)?;
        }
    }
    if !written {
        out.start_file(name, SimpleFileOptions::default())
            .map_err(zip_error)?;
        out.write_all(contents).map_err(Error::Unreadable)?;
    }
    out.finish().map_err(zip_error)?;
    Ok(())
}

fn json(text: &str) -> String {
    let mut out = String::from("\"");
    for c in text.chars() {
        match c {
            '"' => out += "\\\"",
            '\\' => out += "\\\\",
            c if (c as u32) < 0x20 => out += &format!("\\u{:04x}", c as u32),
            c => out.push(c),
        }
    }
    out + "\""
}

/// The same metadata as ComicBookInfo, in the archive comment, which Calibre reads.
fn comic_book_info(meta: &Metadata) -> String {
    let mut fields = vec![format!("\"title\":{}", json(&meta.title))];
    let mut add = |key: &str, value: &Option<String>| {
        if let Some(v) = value {
            fields.push(format!("\"{key}\":{}", json(v)));
        }
    };
    add("series", &meta.series);
    add("publisher", &meta.publisher);
    add("language", &meta.language);
    add("comments", &meta.description);
    if let (Some(_), Some(index)) = (&meta.series, meta.series_index) {
        fields.push(format!("\"issue\":{}", json(&number(index))));
    }
    if let Some(year) = meta
        .published
        .as_deref()
        .and_then(date)
        .and_then(|d| d.get(..4).map(str::to_owned))
    {
        fields.push(format!("\"publicationYear\":{year}"));
    }
    let credits: Vec<String> = meta
        .authors
        .iter()
        .map(|a| {
            format!(
                "{{\"person\":{},\"role\":\"Writer\",\"primary\":true}}",
                json(&a.name)
            )
        })
        .collect();
    fields.push(format!("\"credits\":[{}]", credits.join(",")));
    let tags: Vec<String> = meta.subjects.iter().map(|s| json(s)).collect();
    fields.push(format!("\"tags\":[{}]", tags.join(",")));
    format!(
        "{{\"appID\":\"Papyrus\",\"ComicBookInfo/1.0\":{{{}}}}}",
        fields.join(",")
    )
}

pub fn write_metadata(source: &Path, target: &Path, meta: &Metadata) -> Result<(), Error> {
    let mut zip =
        ZipArchive::new(File::open(source).map_err(Error::Unreadable)?).map_err(zip_error)?;
    let name = info_name(&mut zip)?;
    let old = match &name {
        Some(n) => Some(String::from_utf8_lossy(&read_entry(&mut zip, n, MAX_XML)?).into_owned()),
        None => None,
    };
    drop(zip);
    let xml = comic_info(old.as_deref(), meta)?;
    rewrite_zip(
        source,
        target,
        name.as_deref().unwrap_or("ComicInfo.xml"),
        xml.as_bytes(),
        Some(comic_book_info(meta)),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{epub::tests::write_zip, formats::stored};

    #[test]
    fn pages_go_in_natural_order_and_comic_info_round_trips() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Mortadelo 3.cbz");
        write_zip(
            &path,
            &[
                ("p10.png", b"\x89PNG diez"),
                ("p2.png", b"\x89PNG dos"),
                (
                    "ComicInfo.xml",
                    b"<ComicInfo><Title>Uno</Title><Penciller>Ibanez</Penciller></ComicInfo>",
                ),
            ],
        );
        let before = read(&path).unwrap();
        assert_eq!(before.meta.title, "Uno");
        assert_eq!(before.cover.unwrap().bytes, b"\x89PNG dos");

        let meta = Metadata {
            title: "El sulfato".into(),
            authors: vec![Creator {
                name: "F. Ibáñez".into(),
                file_as: Some("Ibáñez, F.".into()),
            }],
            subjects: vec!["Humor".into()],
            series: Some("Mortadelo".into()),
            series_index: Some(3.0),
            description: Some(" Un clásico ".into()),
            language: Some("es".into()),
            publisher: Some("Bruguera".into()),
            published: Some("1969-5-1".into()),
            isbn: None,
        };
        let target = dir.path().join("nuevo.cbz");
        write_metadata(&path, &target, &meta).unwrap();
        let after = read(&target).unwrap();
        assert_eq!(after.fingerprint, before.fingerprint);
        assert_eq!(after.meta, stored(&meta, crate::formats::Format::Cbz));
        assert_eq!(after.meta.published.as_deref(), Some("1969-05-01"));
        let mut zip = ZipArchive::new(File::open(&target).unwrap()).unwrap();
        let info = read_entry(&mut zip, "ComicInfo.xml", MAX_XML).unwrap();
        assert!(
            String::from_utf8(info)
                .unwrap()
                .contains("<Penciller>Ibanez</Penciller>")
        );
        assert!(natural("p2", "p10").is_lt());
    }
}

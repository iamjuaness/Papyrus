//! MOBI and AZW3 (KF8): a Palm database whose first record holds the MOBI header and the
//! EXTH metadata. Papyrus only reads them; edits stay in the library.

use std::{fs, path::Path};

use super::stem;
use crate::epub::{Book, Cover, Creator, Error, Metadata, image_extension};

const MAX_BYTES: u64 = 512 * 1024 * 1024;

fn u16_at(bytes: &[u8], at: usize) -> Option<usize> {
    Some(u16::from_be_bytes(bytes.get(at..at + 2)?.try_into().ok()?) as usize)
}

fn u32_at(bytes: &[u8], at: usize) -> Option<usize> {
    Some(u32::from_be_bytes(bytes.get(at..at + 4)?.try_into().ok()?) as usize)
}

/// The byte ranges of every record of the Palm database.
fn records(bytes: &[u8]) -> Option<Vec<std::ops::Range<usize>>> {
    if bytes.get(60..68)? != b"BOOKMOBI" {
        return None;
    }
    let count = u16_at(bytes, 76)?;
    let starts: Vec<usize> = (0..count)
        .map(|i| u32_at(bytes, 78 + i * 8))
        .collect::<Option<_>>()?;
    starts
        .iter()
        .enumerate()
        .map(|(i, &start)| {
            let end = starts.get(i + 1).copied().unwrap_or(bytes.len());
            (start <= end && end <= bytes.len()).then_some(start..end)
        })
        .collect()
}

pub fn read(path: &Path) -> Result<Book, Error> {
    if fs::metadata(path).map_err(Error::Unreadable)?.len() > MAX_BYTES {
        return Err(Error::Invalid("el archivo es demasiado grande".into()));
    }
    let bytes = fs::read(path).map_err(Error::Unreadable)?;
    let bad = || Error::Invalid("no es un MOBI válido".into());
    let records = records(&bytes).ok_or_else(bad)?;
    let header = &bytes[records.first().ok_or_else(bad)?.clone()];
    if header.get(16..20) != Some(b"MOBI") {
        return Err(bad());
    }
    if u16_at(header, 12).ok_or_else(bad)? != 0 {
        return Err(Error::Protected);
    }
    let text_records = u16_at(header, 8).ok_or_else(bad)?;
    let utf8 = u32_at(header, 28) == Some(65001);
    let decode = |raw: &[u8]| {
        let text = if utf8 {
            String::from_utf8_lossy(raw).into_owned()
        } else {
            encoding_rs::WINDOWS_1252
                .decode_without_bom_handling(raw)
                .0
                .into_owned()
        };
        Some(text.trim().to_owned()).filter(|t| !t.is_empty())
    };

    // The text records, as stored: they change only when the text does.
    let mut hasher = blake3::Hasher::new();
    for range in records.iter().skip(1).take(text_records) {
        hasher.update(&bytes[range.clone()]);
    }
    if text_records == 0 {
        return Err(Error::Invalid("no tiene texto".into()));
    }

    let mut exth: Vec<(usize, &[u8])> = Vec::new();
    let header_length = u32_at(header, 20).ok_or_else(bad)?;
    let has_exth = u32_at(header, 128).is_some_and(|flags| flags & 0x40 != 0);
    let start = 16 + header_length;
    if has_exth && header.get(start..start + 4) == Some(b"EXTH") {
        let count = u32_at(header, start + 8).unwrap_or(0);
        let mut at = start + 12;
        for _ in 0..count {
            let (Some(kind), Some(length)) = (u32_at(header, at), u32_at(header, at + 4)) else {
                break;
            };
            let Some(data) = header.get(at + 8..at + length.max(8)) else {
                break;
            };
            exth.push((kind, data));
            at += length.max(8);
        }
    }
    let texts = |kind: usize| -> Vec<String> {
        exth.iter()
            .filter(|(k, _)| *k == kind)
            .filter_map(|(_, data)| decode(data))
            .collect()
    };
    let first = |kind: usize| texts(kind).into_iter().next();

    let full_name = u32_at(header, 84)
        .zip(u32_at(header, 88))
        .and_then(|(offset, length)| header.get(offset..offset + length).and_then(decode));
    let cover = exth
        .iter()
        .find(|(k, _)| *k == 201)
        .and_then(|(_, data)| u32_at(data, 0))
        .zip(u32_at(header, 108))
        .and_then(|(offset, first_image)| records.get(first_image + offset))
        .map(|range| bytes[range.clone()].to_vec())
        .and_then(|bytes| image_extension(&bytes).map(|extension| Cover { bytes, extension }));

    Ok(Book {
        fingerprint: hasher.finalize().to_hex().to_string(),
        meta: Metadata {
            title: first(503).or(full_name).unwrap_or_else(|| stem(path)),
            authors: texts(100)
                .into_iter()
                .map(|name| Creator {
                    name,
                    file_as: None,
                })
                .collect(),
            subjects: texts(105),
            series: None,
            series_index: None,
            description: first(103),
            language: first(524),
            publisher: first(101),
            published: first(106),
            isbn: first(104),
        },
        cover,
    })
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// A tiny MOBI: one text record, one image record and EXTH with author, title and cover.
    pub fn write_mobi(path: &Path, title: &str, author: &str, text: &str) {
        let mut exth = Vec::new();
        let mut entries = 0u32;
        for (kind, data) in [
            (100u32, author.as_bytes().to_vec()),
            (503, title.as_bytes().to_vec()),
            (201, 0u32.to_be_bytes().to_vec()),
        ] {
            exth.extend(kind.to_be_bytes());
            exth.extend((data.len() as u32 + 8).to_be_bytes());
            exth.extend(data);
            entries += 1;
        }
        let mut header = vec![0u8; 16 + 232];
        header[8..10].copy_from_slice(&1u16.to_be_bytes());
        header[16..20].copy_from_slice(b"MOBI");
        header[20..24].copy_from_slice(&232u32.to_be_bytes());
        header[28..32].copy_from_slice(&65001u32.to_be_bytes());
        header[108..112].copy_from_slice(&2u32.to_be_bytes());
        header[128..132].copy_from_slice(&0x40u32.to_be_bytes());
        header.extend(b"EXTH");
        header.extend((exth.len() as u32 + 12).to_be_bytes());
        header.extend(entries.to_be_bytes());
        header.extend(exth);

        let records: [&[u8]; 3] = [&header, text.as_bytes(), b"\x89PNG portada"];
        let mut out = vec![0u8; 78 + records.len() * 8];
        out[60..68].copy_from_slice(b"BOOKMOBI");
        out[76..78].copy_from_slice(&(records.len() as u16).to_be_bytes());
        let mut offset = out.len();
        for (i, record) in records.iter().enumerate() {
            out[78 + i * 8..82 + i * 8].copy_from_slice(&(offset as u32).to_be_bytes());
            offset += record.len();
        }
        for record in records {
            out.extend_from_slice(record);
        }
        fs::write(path, out).unwrap();
    }

    #[test]
    fn reads_exth_metadata_and_the_cover() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("libro.azw3");
        write_mobi(&path, "Dune", "Frank Herbert", "texto");
        let book = read(&path).unwrap();
        assert_eq!(book.meta.title, "Dune");
        assert_eq!(book.meta.authors[0].name, "Frank Herbert");
        assert_eq!(book.cover.unwrap().bytes, b"\x89PNG portada");
        fs::write(&path, b"no es un libro").unwrap();
        assert!(read(&path).is_err());
    }
}

//! Cleans the metadata real files carry: empty series, "Rowling, J.K." next to
//! "J. K. Rowling", two authors in one field and titles that are only a file name.

use std::path::Path;

use super::stem;
use crate::epub::{Creator, Metadata};

/// Name endings that follow a comma without being a first name.
const SUFFIXES: [&str; 6] = ["jr", "jr.", "sr", "sr.", "iii", "phd"];

pub fn tidy(meta: &mut Metadata, path: &Path) {
    meta.series = meta.series.take().and_then(|s| squeeze(&s));
    if meta.series.is_none() {
        meta.series_index = None;
    }
    let mut authors: Vec<Creator> = Vec::new();
    for author in meta.authors.drain(..) {
        for creator in split(author) {
            if !authors
                .iter()
                .any(|a| a.name.to_lowercase() == creator.name.to_lowercase())
            {
                authors.push(creator);
            }
        }
    }
    meta.authors = authors;

    let mut title = squeeze(&meta.title).unwrap_or_default();
    for noise in ["(Spanish Edition)", "(Edición en español)", "(c.1)"] {
        title = title.replace(noise, "").trim().to_owned();
    }
    let file = stem(path);
    if is_junk(&title) || title == file {
        // "Title -- Author" and "Title - Author" are how people name their files.
        let parts = file
            .split_once(" -- ")
            .or_else(|| meta.authors.is_empty().then(|| file.split_once(" - "))?);
        match parts {
            Some((name, author)) if meta.authors.is_empty() => {
                title = name.trim().to_owned();
                meta.authors = split(Creator {
                    name: author.to_owned(),
                    file_as: None,
                });
            }
            Some((name, _)) => title = name.trim().to_owned(),
            None => title = file.clone(),
        }
    }
    meta.title = if title.is_empty() { file } else { title };
}

/// Trims and collapses runs of spaces; `None` when nothing is left.
fn squeeze(text: &str) -> Option<String> {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    (!text.is_empty()).then_some(text)
}

fn is_junk(title: &str) -> bool {
    let lower = title.to_lowercase();
    lower.is_empty()
        || lower.starts_with("microsoft word")
        || lower == "untitled"
        || [".pdf", ".doc", ".docx", ".indd", ".qxd", ".rtf", ".odt"]
            .iter()
            .any(|end| lower.ends_with(end))
}

/// One field may name several authors, or one as "Last, First".
fn split(author: Creator) -> Vec<Creator> {
    let parts: Vec<&str> = author
        .name
        .split(" & ")
        .flat_map(|p| p.split(';'))
        .collect();
    if parts.len() > 1 {
        return parts
            .into_iter()
            .flat_map(|name| {
                split(Creator {
                    name: name.to_owned(),
                    file_as: None,
                })
            })
            .collect();
    }
    let Some(name) = squeeze(&spaced(&author.name)) else {
        return Vec::new();
    };
    let one = |name: String, file_as: Option<String>| vec![Creator { name, file_as }];
    // A sort name that repeats the name sorts by first name: leave it to the library.
    let file_as = author
        .file_as
        .and_then(|f| squeeze(&f))
        .filter(|f| *f != name);
    match name.split_once(", ") {
        Some((last, first))
            if !first.contains(',') && !SUFFIXES.contains(&first.to_lowercase().as_str()) =>
        {
            let words = |s: &str| s.split(' ').count();
            // "Stephen King, Richard Chizmar" is two people; "King, Stephen" is one.
            if words(last) > 1 && words(first) > 1 && !first.contains('.') {
                one(last.to_owned(), None)
                    .into_iter()
                    .chain(one(first.to_owned(), None))
                    .collect()
            } else {
                one(format!("{first} {last}"), Some(name.clone()))
            }
        }
        _ => one(name, file_as),
    }
}

/// "J.K. Rowling" gains the space after each initial; the period that glues two words,
/// as in "Eugenio.Merino", becomes one.
fn spaced(name: &str) -> String {
    let mut out = String::with_capacity(name.len());
    let mut chars = name.chars().peekable();
    // Letters since the last space or period.
    let mut word = 0;
    while let Some(c) = chars.next() {
        if c == '.' && chars.peek().is_some_and(|n| n.is_alphabetic()) {
            if word < 3 {
                out.push('.');
            }
            out.push(' ');
        } else {
            out.push(c);
        }
        word = if c.is_alphabetic() { word + 1 } else { 0 };
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cleaned(title: &str, authors: &[&str], file: &str) -> (String, Vec<String>) {
        let mut meta = Metadata {
            title: title.into(),
            authors: authors
                .iter()
                .map(|a| Creator {
                    name: (*a).into(),
                    file_as: None,
                })
                .collect(),
            series: Some("  ".into()),
            series_index: Some(1.0),
            ..Metadata::default()
        };
        tidy(&mut meta, Path::new(file));
        assert_eq!((meta.series, meta.series_index), (None, None));
        (
            meta.title,
            meta.authors.into_iter().map(|a| a.name).collect(),
        )
    }

    #[test]
    fn authors_read_the_same_however_the_file_writes_them() {
        let authors = |input: &str| cleaned("t", &[input], "t.epub").1;
        assert_eq!(authors("King, Stephen"), ["Stephen King"]);
        assert_eq!(
            authors("García Márquez, Gabriel"),
            ["Gabriel García Márquez"]
        );
        assert_eq!(authors("J.K. Rowling"), ["J. K. Rowling"]);
        assert_eq!(authors("Thorne, Kip S."), ["Kip S. Thorne"]);
        assert_eq!(authors("Eugenio.Merino"), ["Eugenio Merino"]);
        assert_eq!(
            authors("Stephen King & Owen King"),
            ["Stephen King", "Owen King"]
        );
        assert_eq!(
            authors("Stephen King, Richard Chizmar"),
            ["Stephen King", "Richard Chizmar"]
        );
        assert_eq!(
            authors("Martin Luther King, Jr."),
            ["Martin Luther King, Jr."]
        );
    }

    #[test]
    fn a_file_name_posing_as_title_is_taken_apart() {
        assert_eq!(
            cleaned("Enciclopedia-de-asesinos.pdf", &["A"], "Enciclopedia.pdf").0,
            "Enciclopedia"
        );
        assert_eq!(
            cleaned("Maria - Jorge Isaacs", &[], "Maria - Jorge Isaacs.pdf"),
            ("Maria".to_owned(), vec!["Jorge Isaacs".to_owned()])
        );
        assert_eq!(
            cleaned("Desde mi cielo (Spanish Edition)", &[], "x.epub").0,
            "Desde mi cielo"
        );
        assert_eq!(cleaned("1984", &["George Orwell"], "1984.epub").0, "1984");
    }
}

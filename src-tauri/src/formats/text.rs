//! Plain text and Markdown. They have no metadata but a title, and the reader opens them
//! converted to FB2, which foliate-js lays out like any other book.

use std::{fs, path::Path};

use pulldown_cmark::{Event, HeadingLevel, Parser, Tag, TagEnd};

use super::stem;
use crate::epub::{Book, Error, Metadata, escape};

const MAX_BYTES: u64 = 50 * 1024 * 1024;
/// A long stretch without headings is cut into sections of this many paragraphs.
const SECTION: usize = 300;

/// UTF-8 or UTF-16 with a byte order mark, UTF-8, and Windows-1252 when nothing else fits.
fn load(path: &Path) -> Result<String, Error> {
    if fs::metadata(path).map_err(Error::Unreadable)?.len() > MAX_BYTES {
        return Err(Error::Invalid("el archivo es demasiado grande".into()));
    }
    let bytes = fs::read(path).map_err(Error::Unreadable)?;
    let text = if let Some((encoding, bom)) = encoding_rs::Encoding::for_bom(&bytes) {
        encoding
            .decode_without_bom_handling(&bytes[bom..])
            .0
            .into_owned()
    } else {
        match String::from_utf8(bytes) {
            Ok(text) => text,
            Err(e) => encoding_rs::WINDOWS_1252
                .decode_without_bom_handling(e.as_bytes())
                .0
                .into_owned(),
        }
    };
    Ok(text.replace("\r\n", "\n"))
}

/// The first level-one heading of a Markdown file.
fn heading(text: &str) -> Option<String> {
    text.lines()
        .find_map(|l| l.strip_prefix("# "))
        .map(|t| t.trim().to_owned())
        .filter(|t| !t.is_empty())
}

pub fn read(path: &Path, markdown: bool) -> Result<Book, Error> {
    let text = load(path)?;
    if text.trim().is_empty() {
        return Err(Error::Invalid("no tiene texto".into()));
    }
    let title = markdown
        .then(|| heading(&text))
        .flatten()
        .unwrap_or_else(|| stem(path));
    Ok(Book {
        fingerprint: blake3::hash(text.as_bytes()).to_hex().to_string(),
        meta: Metadata {
            title,
            ..Metadata::default()
        },
        cover: None,
    })
}

/// Builds FB2 sections: one per heading, and one every few hundred paragraphs.
#[derive(Default)]
struct Sections {
    out: String,
    open: bool,
    paragraphs: usize,
}

impl Sections {
    fn start(&mut self, title: Option<&str>) {
        if self.open {
            self.out += "</section>";
        }
        self.out += "<section>";
        if let Some(t) = title {
            self.out += &format!("<title><p>{}</p></title>", escape(t));
        }
        self.open = true;
        self.paragraphs = 0;
    }

    fn paragraph(&mut self, inner: &str) {
        if !self.open || self.paragraphs >= SECTION {
            self.start(None);
        }
        self.out += &format!("<p>{inner}</p>");
        self.paragraphs += 1;
    }

    fn finish(mut self) -> String {
        if !self.open {
            self.start(None);
            self.out += "<empty-line/>";
        }
        self.out + "</section>"
    }
}

/// "CAPÍTULO 3", "Chapter IV" or "Parte segunda" on a short line of its own.
fn is_chapter(line: &str) -> bool {
    let lower = line.trim().to_lowercase();
    lower.chars().count() < 60
        && [
            "capítulo",
            "capitulo",
            "chapter",
            "parte ",
            "part ",
            "libro ",
            "prólogo",
            "epílogo",
        ]
        .iter()
        .any(|p| lower.starts_with(p))
}

fn plain(text: &str) -> String {
    let mut sections = Sections::default();
    let blank_lines = text.lines().filter(|l| l.trim().is_empty()).count();
    let lines = text.lines().count();
    // Few blank lines means one paragraph per line.
    let by_line = blank_lines * 10 < lines;
    let mut paragraph: Vec<&str> = Vec::new();
    let flush = |paragraph: &mut Vec<&str>, sections: &mut Sections| {
        if !paragraph.is_empty() {
            sections.paragraph(&escape(&paragraph.join(" ")));
            paragraph.clear();
        }
    };
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            flush(&mut paragraph, &mut sections);
        } else if is_chapter(trimmed) {
            flush(&mut paragraph, &mut sections);
            sections.start(Some(trimmed));
        } else {
            paragraph.push(trimmed);
            if by_line {
                flush(&mut paragraph, &mut sections);
            }
        }
    }
    flush(&mut paragraph, &mut sections);
    sections.finish()
}

fn markdown(text: &str) -> String {
    let mut sections = Sections::default();
    let mut inline = String::new();
    let mut title: Option<String> = None;
    let mut code = false;
    let mut items: Vec<Option<u64>> = Vec::new();
    for event in Parser::new(text) {
        match event {
            Event::Start(Tag::Heading { level, .. }) if level <= HeadingLevel::H2 => {
                title = Some(String::new());
            }
            Event::End(TagEnd::Heading(level)) if level <= HeadingLevel::H2 => {
                sections.start(title.take().as_deref());
            }
            Event::Start(Tag::Heading { .. }) => inline += "<strong>",
            Event::End(TagEnd::Heading(_)) => {
                inline += "</strong>";
                sections.paragraph(&std::mem::take(&mut inline));
            }
            Event::Start(Tag::Emphasis) => inline += "<emphasis>",
            Event::End(TagEnd::Emphasis) => inline += "</emphasis>",
            Event::Start(Tag::Strong) => inline += "<strong>",
            Event::End(TagEnd::Strong) => inline += "</strong>",
            Event::Start(Tag::Strikethrough) => inline += "<strikethrough>",
            Event::End(TagEnd::Strikethrough) => inline += "</strikethrough>",
            Event::Start(Tag::List(start)) => items.push(start),
            Event::End(TagEnd::List(_)) => {
                items.pop();
            }
            Event::Start(Tag::Item) => {
                inline += &match items.last_mut() {
                    Some(Some(n)) => {
                        *n += 1;
                        format!("{}. ", *n - 1)
                    }
                    _ => "• ".into(),
                };
            }
            Event::End(TagEnd::Paragraph | TagEnd::Item) if !inline.trim().is_empty() => {
                sections.paragraph(&std::mem::take(&mut inline));
            }
            Event::Start(Tag::CodeBlock(_)) => code = true,
            Event::End(TagEnd::CodeBlock) => code = false,
            Event::Text(t) => match (&mut title, code) {
                (Some(title), _) => *title += &t,
                (None, true) => {
                    for line in t.lines() {
                        sections.paragraph(&format!("<code>{}</code>", escape(line)));
                    }
                }
                (None, false) => inline += &escape(&t),
            },
            Event::Code(t) => match &mut title {
                Some(title) => *title += &t,
                None => inline += &format!("<code>{}</code>", escape(&t)),
            },
            Event::SoftBreak | Event::HardBreak => inline += " ",
            Event::Rule => sections.out += "<empty-line/>",
            _ => {}
        }
    }
    if !inline.trim().is_empty() {
        sections.paragraph(&inline);
    }
    sections.finish()
}

/// The book as FB2, the document the reader opens.
pub fn to_fb2(path: &Path, is_markdown: bool) -> Result<String, Error> {
    let book = read(path, is_markdown)?;
    let text = load(path)?;
    let body = if is_markdown {
        markdown(&text)
    } else {
        plain(&text)
    };
    Ok(format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><book-title>{}</book-title><lang>und</lang></title-info></description><body>{body}</body></FictionBook>"#,
        escape(&book.meta.title)
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::epub::parse;

    #[test]
    fn text_and_markdown_become_valid_fb2_with_chapters() {
        let dir = tempfile::tempdir().unwrap();
        let txt = dir.path().join("Viaje.txt");
        let (latin, _, _) = encoding_rs::WINDOWS_1252
            .encode("CAPÍTULO 1\n\nEra un día <claro>.\nSeguía.\n\nOtro párrafo.");
        fs::write(&txt, &latin).unwrap();
        assert_eq!(read(&txt, false).unwrap().meta.title, "Viaje");
        let fb2 = to_fb2(&txt, false).unwrap();
        parse(fb2.split_once("?>").unwrap().1).unwrap();
        assert!(fb2.contains("<title><p>CAPÍTULO 1</p></title>"));
        assert!(fb2.contains("<p>Era un día &lt;claro&gt;. Seguía.</p>"));

        let md = dir.path().join("notas.md");
        fs::write(
            &md,
            "# Mi libro\n\nTexto con *énfasis*.\n\n## Dos\n\n- uno\n- dos\n\n```\nfn x() {}\n```\n",
        )
        .unwrap();
        assert_eq!(read(&md, true).unwrap().meta.title, "Mi libro");
        let fb2 = to_fb2(&md, true).unwrap();
        parse(fb2.split_once("?>").unwrap().1).unwrap();
        assert!(fb2.contains("<emphasis>énfasis</emphasis>"));
        assert!(fb2.contains("<title><p>Dos</p></title>"));
        assert!(fb2.contains("<p>• uno</p>"));
        assert!(fb2.contains("<code>fn x() {}</code>"));
    }
}

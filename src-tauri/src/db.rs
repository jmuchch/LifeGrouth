use rusqlite::{params, Connection};
use serde::Serialize;

#[derive(Serialize)]
pub struct ChapterMeta {
    pub chapter: i32,
    pub num: String,
    pub title: String,
}

#[derive(Serialize)]
pub struct Book {
    pub index: i32,
    pub name: String,
    pub abbr: String,
    pub chapters: Vec<ChapterMeta>,
}

#[derive(Serialize)]
pub struct Library {
    pub books: Vec<Book>,
    pub messages: usize,
}

#[derive(Serialize)]
pub struct OutlineRow {
    pub s: i32,
    pub f: i32,
    pub t: String,
}

#[derive(Serialize)]
pub struct ContentRow {
    pub s: i32,
    pub f: String,
    pub x: String,
}

#[derive(Serialize)]
pub struct Chapter {
    pub outline: Vec<OutlineRow>,
    pub content: Vec<ContentRow>,
}

#[derive(Serialize)]
pub struct SearchHit {
    pub bi: i32,
    pub b: String,
    pub ch: i32,
    pub s: i32,
    pub title: String,
    pub snip: String,
    pub embedded: bool,
}

#[derive(Serialize)]
pub struct SearchResult {
    pub total: i64,
    pub results: Vec<SearchHit>,
}

pub fn open(path: &std::path::Path) -> Result<Connection, String> {
    Connection::open_with_flags(
        path,
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|e| format!("打开内容数据库失败: {e}"))
}

pub fn parse_title(full: &str) -> (String, String) {
    let t = full.trim();
    if let Some(rest) = t.strip_prefix('第') {
        if let Some(pos) = rest.find('篇') {
            let num = rest[..pos].to_string();
            let title = rest[pos + '篇'.len_utf8()..]
                .trim_start_matches(|c: char| c.is_whitespace() || c == '\u{3000}')
                .to_string();
            return (num, title);
        }
    }
    (String::new(), t.to_string())
}

pub fn get_library(conn: &Connection, lang: &str) -> Result<Library, String> {
    let mut stmt = conn
        .prepare("select book_index, name, acronym_name from book_name where language=?1 order by book_index")
        .map_err(|e| e.to_string())?;
    let mut books: Vec<Book> = stmt
        .query_map(params![lang], |row| {
            Ok(Book {
                index: row.get(0)?,
                name: row.get(1)?,
                abbr: row.get(2)?,
                chapters: Vec::new(),
            })
        })
        .map_err(|e| e.to_string())?
        .filter_map(|r| r.ok())
        .collect();
    let pos_of = |bi: i32, books: &Vec<Book>| books.iter().position(|b| b.index == bi);
    let mut tstmt = conn
        .prepare("select book_index, chapter, outline from outline where language=?1 and flag=0 order by book_index, chapter")
        .map_err(|e| e.to_string())?;
    let mut messages = 0usize;
    let rows = tstmt
        .query_map(params![lang], |row| {
            Ok((row.get::<_, i32>(0)?, row.get::<_, i32>(1)?, row.get::<_, String>(2)?))
        })
        .map_err(|e| e.to_string())?;
    for r in rows.flatten() {
        let (bi, ch, full) = r;
        let (num, title) = parse_title(&full);
        messages += 1;
        if let Some(p) = pos_of(bi, &books) {
            books[p].chapters.push(ChapterMeta { chapter: ch, num, title });
        }
    }
    Ok(Library { books, messages })
}

pub fn get_chapter(conn: &Connection, lang: &str, bi: i32, ch: i32) -> Result<Chapter, String> {
    let mut outline = Vec::new();
    let mut stmt = conn
        .prepare("select section, flag, outline from outline where language=?1 and book_index=?2 and chapter=?3 order by section, _id")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![lang, bi, ch], |row| {
            Ok(OutlineRow { s: row.get(0)?, f: row.get(1)?, t: row.get(2)? })
        })
        .map_err(|e| e.to_string())?;
    for r in rows.flatten() {
        outline.push(r);
    }
    let mut content = Vec::new();
    let mut cstmt = conn
        .prepare("select section, flag, content from content where language=?1 and book_index=?2 and chapter=?3 order by section, _id")
        .map_err(|e| e.to_string())?;
    let crows = cstmt
        .query_map(params![lang, bi, ch], |row| {
            let s: i32 = row.get(0)?;
            let f: String = row.get(1)?;
            let x: String = row.get(2)?;
            let nf = match f.as_str() {
                "h" | "h1" | "h2" | "h3" => "poem",
                "t" => "reading",
                "p" => "map",
                _ => "c",
            };
            Ok(ContentRow { s, f: nf.to_string(), x })
        })
        .map_err(|e| e.to_string())?;
    for r in crows.flatten() {
        content.push(r);
    }
    Ok(Chapter { outline, content })
}

fn make_snippet(text: &str, q: &str) -> String {
    let Some(idx) = text.find(q) else {
        return text.chars().take(90).collect();
    };
    let chars: Vec<(usize, char)> = text.char_indices().collect();
    let byte_to_ci = |b: usize| chars.iter().position(|(bi, _)| *bi >= b).unwrap_or(chars.len());
    let m_start = byte_to_ci(idx);
    let m_end = byte_to_ci(idx + q.len());
    let before = 36usize;
    let after = 58usize;
    let s = m_start.saturating_sub(before);
    let e = (m_end + after).min(chars.len());
    let mut out = String::new();
    if s > 0 {
        out.push('…');
    }
    for (_, c) in &chars[s..e] {
        out.push(*c);
    }
    if e < chars.len() {
        out.push('…');
    }
    out
}

fn search_lang(conn: &Connection, lang: &str, q: &str, limit: i64) -> Result<SearchResult, String> {
    let total: i64 = conn
        .query_row(
            "select count(*) from content where language=?1 and instr(content, ?2) > 0",
            params![lang, q],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    let mut results = Vec::new();
    if total > 0 {
        let mut stmt = conn
            .prepare(
                "select c.book_index, b.name, c.chapter, c.section, c.content,
                        (select o.outline from outline o where o.language=c.language and o.book_index=c.book_index and o.chapter=c.chapter and o.flag=0 limit 1) as title
                 from content c
                 join book_name b on b.language=c.language and b.book_index=c.book_index
                 where c.language=?1 and instr(c.content, ?2) > 0
                 order by c.book_index, c.chapter, c.section, c._id
                 limit ?3",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![lang, q, limit], |row| {
                let content: String = row.get(4)?;
                let title: Option<String> = row.get(5)?;
                Ok(SearchHit {
                    bi: row.get(0)?,
                    b: row.get(1)?,
                    ch: row.get(2)?,
                    s: row.get(3)?,
                    snip: make_snippet(&content, q),
                    title: title.unwrap_or_default(),
                    embedded: true,
                })
            })
            .map_err(|e| e.to_string())?;
        for r in rows.flatten() {
            results.push(r);
        }
    }
    Ok(SearchResult { total, results })
}

pub fn search(conn: &Connection, lang: &str, q: &str, sync: bool) -> Result<SearchResult, String> {
    let q = q.trim();
    if q.is_empty() {
        return Ok(SearchResult { total: 0, results: Vec::new() });
    }
    let primary = search_lang(conn, lang, q, 60)?;
    if primary.total > 0 || !sync {
        return Ok(primary);
    }
    // 简繁互通：当前文字没有命中时，用另一种文字再找一次
    let other = if lang == "gb" { "big5" } else { "gb" };
    search_lang(conn, other, q, 60)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn conn() -> Connection {
        let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/lifestudy.db");
        open(&p).expect("open test db")
    }

    #[test]
    fn library_simplified_and_traditional() {
        let c = conn();
        let gb = get_library(&c, "gb").unwrap();
        assert_eq!(gb.books.len(), 63);
        assert_eq!(gb.messages, 1984);
        let big5 = get_library(&c, "big5").unwrap();
        assert_eq!(big5.books.len(), 63);
        assert_eq!(big5.messages, 1984);
        assert_eq!(gb.books[0].name, "创世记");
        assert_eq!(big5.books[0].name, "創世記");
        let ch1 = &gb.books[0].chapters[1];
        assert_eq!(ch1.chapter, 2);
        assert_eq!(ch1.num, "二");
        assert_eq!(ch1.title, "撒但的背叛与败坏");
    }

    #[test]
    fn chapter_content_types() {
        let c = conn();
        let ch = get_chapter(&c, "gb", 1, 2).unwrap();
        assert!(ch.outline.len() > 5);
        assert!(ch.content.iter().any(|r| r.f == "c"));
        let ch20 = get_chapter(&c, "gb", 1, 20).unwrap();
        assert!(ch20.content.iter().any(|r| r.f == "poem"));
        let ch23 = get_chapter(&c, "gb", 2, 23).unwrap();
        assert!(ch23.content.iter().any(|r| r.f == "reading"));
        let ch38 = get_chapter(&c, "gb", 1, 38).unwrap();
        assert!(ch38.content.iter().any(|r| r.f == "map"));
        let big5 = get_chapter(&c, "big5", 1, 2).unwrap();
        assert!(big5.content[0].x.contains('我'));
    }

    #[test]
    fn search_simplified_and_sync() {
        let c = conn();
        let t0 = std::time::Instant::now();
        let r = search(&c, "gb", "撒但", true).unwrap();
        eprintln!("search 撒但: total={} took {:?}", r.total, t0.elapsed());
        assert!(r.total > 1000);
        assert!(!r.results.is_empty());
        assert!(r.results[0].snip.contains("撒但"));
        assert_eq!(r.results[0].bi, 1);
        // 简繁互通：简体模式下搜繁体字，简体库无结果，自动落到繁体库
        let r2 = search(&c, "gb", "禱告", true).unwrap();
        assert!(r2.total > 0);
        let r3 = search(&c, "gb", "禱告", false).unwrap();
        assert_eq!(r3.total, 0);
        // 繁简互通：繁体模式下搜简体字
        let r4 = search(&c, "big5", "祷告", true).unwrap();
        assert!(r4.total > 0);
    }
}

#![forbid(unsafe_code)]

//! Pure-Rust MHTML (`multipart/related`) to standalone HTML conversion and browser-safe
//! document wrapping for the hosted `WKWebView` viewer.

use std::collections::HashMap;

const BASE64_ALPHABET: &[u8; 64] =
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const VIEWER_HEAD_STYLE: &str =
    "<style>html,body{overflow-y:auto!important;}</style>";

/// Returns `true` for document formats rendered through the HTML/MHTML viewer.
pub fn is_html_document_format(format: &str) -> bool {
    matches!(
        format.trim().to_ascii_lowercase().as_str(),
        "html" | "htm" | "mhtml" | "mht"
    )
}

/// Converts raw document content into standalone HTML ready for `WKWebView`.
///
/// `mhtml`/`mht` documents are parsed and rewritten so embedded resources become `data:` URIs;
/// other formats pass through as-is before the viewer head is injected.
pub fn render_document_html(
    raw: &str,
    format: &str,
    allow_scripts: bool,
) -> Result<String, String> {
    let html = match format.trim().to_ascii_lowercase().as_str() {
        "mhtml" | "mht" => mhtml_to_html(raw)?,
        _ => raw.to_owned(),
    };
    Ok(inject_viewer_head(&html, allow_scripts))
}

/// Injects the viewport meta tag, a strict network-blocking CSP, and a small scroll fix into
/// the `<head>` of `html`.
pub fn inject_viewer_head(html: &str, allow_scripts: bool) -> String {
    let snippet = viewer_head_snippet(allow_scripts);
    if let Some(pos) = find_tag_start(html, "head")
        && let Some(gt) = find_tag_end(html, pos)
    {
        let mut out = String::with_capacity(html.len() + snippet.len());
        out.push_str(&html[..=gt]);
        out.push_str(&snippet);
        out.push_str(&html[gt + 1..]);
        return out;
    }
    if let Some(pos) = find_tag_start(html, "html")
        && let Some(gt) = find_tag_end(html, pos)
    {
        let mut out = String::with_capacity(html.len() + snippet.len() + 13);
        out.push_str(&html[..=gt]);
        out.push_str("<head>");
        out.push_str(&snippet);
        out.push_str("</head>");
        out.push_str(&html[gt + 1..]);
        return out;
    }
    if let Some(pos) = find_tag_start(html, "body") {
        let mut out = String::with_capacity(html.len() + snippet.len() + 13);
        out.push_str("<head>");
        out.push_str(&snippet);
        out.push_str("</head>");
        out.push_str(&html[pos..]);
        return out;
    }
    format!("<head>{snippet}</head>{html}")
}

fn viewer_head_snippet(allow_scripts: bool) -> String {
    let mut csp = String::from(
        "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline' data: blob:; font-src data: blob:; media-src data: blob:;",
    );
    if allow_scripts {
        csp.push_str(" script-src 'unsafe-inline' 'unsafe-eval';");
    }
    format!(
        "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><meta http-equiv=\"Content-Security-Policy\" content=\"{csp}\">{VIEWER_HEAD_STYLE}"
    )
}

fn find_tag_start(html: &str, tag: &str) -> Option<usize> {
    let lower = html.to_ascii_lowercase();
    let needle = format!("<{tag}");
    let bytes = lower.as_bytes();
    let needle_bytes = needle.as_bytes();
    let mut search = 0;
    while let Some(rel) = lower[search..].find(&needle) {
        let pos = search + rel;
        let after = pos + needle_bytes.len();
        if after >= bytes.len() {
            return None;
        }
        let ch = bytes[after];
        if ch == b'>' || ch == b'/' || ch.is_ascii_whitespace() {
            return Some(pos);
        }
        search = pos + needle_bytes.len();
    }
    None
}

fn find_tag_end(html: &str, start: usize) -> Option<usize> {
    html[start..].find('>').map(|rel| start + rel)
}

/// Parses a `multipart/related` MHTML document into a standalone HTML string with embedded
/// `Content-Location` / `Content-ID` resources rewritten to `data:` URIs.
pub fn mhtml_to_html(raw: &str) -> Result<String, String> {
    let normalized = raw.replace("\r\n", "\n").replace('\r', "\n");
    let (headers_block, body_block) = normalized
        .split_once("\n\n")
        .ok_or_else(|| "Invalid MHTML: missing top-level header/body separator".to_owned())?;
    let top_headers = parse_headers(headers_block);
    let content_type = top_headers
        .get("content-type")
        .map(String::as_str)
        .unwrap_or("");
    let (mime, params) = parse_content_type(content_type);
    if !mime.starts_with("multipart/") {
        return Err(format!(
            "Invalid MHTML: expected multipart/* content type, got {mime:?}"
        ));
    }
    let boundary = params
        .get("boundary")
        .cloned()
        .filter(|b| !b.is_empty())
        .ok_or_else(|| "Invalid MHTML: multipart boundary is missing".to_owned())?;
    let start = params.get("start").cloned();

    let raw_parts = split_multipart(body_block, &boundary);
    if raw_parts.is_empty() {
        return Err("Invalid MHTML: no multipart parts found".to_owned());
    }

    let mut parts = Vec::with_capacity(raw_parts.len());
    for block in &raw_parts {
        parts.push(parse_part(block)?);
    }

    let main_idx = if let Some(start_id) = start.as_deref() {
        let want = strip_angles(start_id);
        parts
            .iter()
            .position(|part| part.content_id.as_deref() == Some(want))
            .or_else(|| parts.iter().position(|part| part.mime == "text/html"))
    } else {
        parts.iter().position(|part| part.mime == "text/html")
    }
    .ok_or_else(|| "Invalid MHTML: no HTML main part found".to_owned())?;

    let base_location = parts[main_idx].location.clone();
    let mut by_location: HashMap<String, String> = HashMap::new();
    let mut by_id: HashMap<String, String> = HashMap::new();
    for (idx, part) in parts.iter().enumerate() {
        if idx == main_idx {
            continue;
        }
        let data_uri = to_data_uri(&part.mime, &part.body);
        if let Some(location) = &part.location {
            insert_location_keys(&mut by_location, location, &data_uri);
        }
        if let Some(id) = &part.content_id {
            by_id.insert(id.clone(), data_uri);
        }
    }

    let html = String::from_utf8_lossy(&parts[main_idx].body).into_owned();
    let resolve = |url: &str| -> Option<String> {
        resolve_resource_url(url, &by_location, &by_id, base_location.as_deref())
    };
    let rewritten = rewrite_attribute_urls(&html, &resolve);
    Ok(rewrite_css_urls(&rewritten, &resolve))
}

struct Part {
    mime: String,
    location: Option<String>,
    content_id: Option<String>,
    body: Vec<u8>,
}

fn parse_part(block: &str) -> Result<Part, String> {
    let (header_block, body_block) = block
        .split_once("\n\n")
        .ok_or_else(|| "Invalid MHTML part: missing header/body separator".to_owned())?;
    let headers = parse_headers(header_block);
    let content_type = headers
        .get("content-type")
        .map(String::as_str)
        .unwrap_or("text/plain");
    let (mime, _params) = parse_content_type(content_type);
    let mime = if mime.is_empty() {
        "application/octet-stream".to_owned()
    } else {
        mime
    };
    let transfer = headers
        .get("content-transfer-encoding")
        .map(|value| value.trim().to_ascii_lowercase());
    let body = match transfer.as_deref() {
        Some("base64") => base64_decode(body_block)
            .unwrap_or_else(|_| body_block.as_bytes().to_vec()),
        Some("quoted-printable") => decode_quoted_printable(body_block.as_bytes()),
        _ => body_block.as_bytes().to_vec(),
    };
    let location = headers
        .get("content-location")
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty());
    let content_id = headers
        .get("content-id")
        .map(|value| strip_angles(value).to_owned())
        .filter(|value| !value.is_empty());
    Ok(Part {
        mime,
        location,
        content_id,
        body,
    })
}

fn strip_angles(value: &str) -> &str {
    value.trim().trim_matches(|ch| ch == '<' || ch == '>')
}

fn parse_headers(block: &str) -> HashMap<String, String> {
    let mut headers = HashMap::new();
    let mut current: Option<(String, String)> = None;
    for line in block.split('\n') {
        if line.starts_with(' ') || line.starts_with('\t') {
            if let Some((_, value)) = current.as_mut() {
                value.push(' ');
                value.push_str(line.trim());
            }
            continue;
        }
        if let Some((name, value)) = current.take() {
            headers.insert(name, value.trim().to_owned());
        }
        if let Some((name, value)) = line.split_once(':') {
            current = Some((name.trim().to_ascii_lowercase(), value.trim().to_owned()));
        }
    }
    if let Some((name, value)) = current {
        headers.insert(name, value.trim().to_owned());
    }
    headers
}

fn parse_content_type(value: &str) -> (String, HashMap<String, String>) {
    let mut params = HashMap::new();
    let mut segments = split_semicolon(value);
    let mime = segments
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    for segment in segments {
        if let Some((key, val)) = segment.split_once('=') {
            let key = key.trim().to_ascii_lowercase();
            let val = val.trim().trim_matches('"').to_owned();
            if !key.is_empty() {
                params.insert(key, val);
            }
        }
    }
    (mime, params)
}

fn split_semicolon(value: &str) -> impl Iterator<Item = &str> {
    let mut parts = Vec::new();
    let mut start = 0;
    let mut in_quotes = false;
    for (idx, ch) in value.char_indices() {
        match ch {
            '"' => in_quotes = !in_quotes,
            ';' if !in_quotes => {
                parts.push(&value[start..idx]);
                start = idx + 1;
            }
            _ => {}
        }
    }
    parts.push(&value[start..]);
    parts.into_iter()
}

fn split_multipart(body: &str, boundary: &str) -> Vec<String> {
    let delimiter = format!("--{boundary}");
    let closing = format!("--{boundary}--");
    let mut parts = Vec::new();
    let mut current: Option<Vec<&str>> = None;
    for line in body.split('\n') {
        let trimmed = line.trim_end();
        let is_open = trimmed == delimiter;
        let is_close = trimmed == closing;
        if is_open || is_close {
            if let Some(lines) = current.take() {
                parts.push(lines.join("\n"));
            }
            if is_close {
                break;
            }
            current = Some(Vec::new());
        } else if let Some(lines) = current.as_mut() {
            lines.push(line);
        }
    }
    if let Some(lines) = current {
        let tail = lines.join("\n");
        if !tail.trim().is_empty() {
            parts.push(tail);
        }
    }
    parts
}

fn to_data_uri(mime: &str, body: &[u8]) -> String {
    let mime = if mime.trim().is_empty() {
        "application/octet-stream"
    } else {
        mime.trim()
    };
    format!("data:{mime};base64,{}", base64_encode(body))
}

fn insert_location_keys(map: &mut HashMap<String, String>, location: &str, uri: &str) {
    let loc = location.trim();
    if loc.is_empty() {
        return;
    }
    map.entry(loc.to_owned()).or_insert_with(|| uri.to_owned());
    let no_fragment = loc.split('#').next().unwrap_or(loc);
    map.entry(no_fragment.to_owned())
        .or_insert_with(|| uri.to_owned());
    let no_query = no_fragment.split('?').next().unwrap_or(no_fragment);
    map.entry(no_query.to_owned())
        .or_insert_with(|| uri.to_owned());
    if let Some(base) = no_query.rsplit('/').next()
        && !base.is_empty()
    {
        map.entry(base.to_owned()).or_insert_with(|| uri.to_owned());
    }
}

fn lookup_location(map: &HashMap<String, String>, key: &str) -> Option<String> {
    let key = key.trim();
    if key.is_empty() {
        return None;
    }
    if let Some(value) = map.get(key) {
        return Some(value.clone());
    }
    let no_fragment = key.split('#').next().unwrap_or(key);
    if let Some(value) = map.get(no_fragment) {
        return Some(value.clone());
    }
    let no_query = no_fragment.split('?').next().unwrap_or(no_fragment);
    if let Some(value) = map.get(no_query) {
        return Some(value.clone());
    }
    if let Some(base) = no_query.rsplit('/').next()
        && !base.is_empty()
        && let Some(value) = map.get(base)
    {
        return Some(value.clone());
    }
    None
}

fn resolve_resource_url(
    url: &str,
    by_location: &HashMap<String, String>,
    by_id: &HashMap<String, String>,
    base_location: Option<&str>,
) -> Option<String> {
    let trimmed = url.trim();
    if trimmed.is_empty()
        || trimmed.starts_with("data:")
        || trimmed.starts_with('#')
        || trimmed.starts_with("javascript:")
    {
        return None;
    }
    if let Some(rest) = strip_prefix_ci(trimmed, "cid:") {
        let id = strip_angles(rest);
        if let Some(value) = by_id.get(id) {
            return Some(value.clone());
        }
        let decoded = percent_decode(id);
        if let Some(value) = by_id.get(&decoded) {
            return Some(value.clone());
        }
        return None;
    }
    if let Some(value) = lookup_location(by_location, trimmed) {
        return Some(value.clone());
    }
    if let Some(base) = base_location
        && let Some(full) = resolve_relative(base, trimmed)
        && let Some(value) = lookup_location(by_location, &full)
    {
        return Some(value.clone());
    }
    if let Some(base) = trimmed.rsplit('/').next()
        && let Some(value) = lookup_location(by_location, base)
    {
        return Some(value.clone());
    }
    None
}

fn strip_prefix_ci<'a>(value: &'a str, prefix: &str) -> Option<&'a str> {
    if value.len() >= prefix.len() && value[..prefix.len()].eq_ignore_ascii_case(prefix) {
        Some(&value[prefix.len()..])
    } else {
        None
    }
}

fn resolve_relative(base: &str, rel: &str) -> Option<String> {
    if rel.starts_with("http://")
        || rel.starts_with("https://")
        || rel.starts_with("//")
        || rel.starts_with('/')
    {
        return Some(rel.to_owned());
    }
    let base_no_query = base.split('?').next().unwrap_or(base);
    let base_no_fragment = base_no_query.split('#').next().unwrap_or(base_no_query);
    let dir = match base_no_fragment.rfind('/') {
        Some(idx) => &base_no_fragment[..=idx],
        None => "",
    };
    Some(format!("{dir}{rel}"))
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let (Some(hi), Some(lo)) = (hex_value(bytes[i + 1]), hex_value(bytes[i + 2]))
        {
            out.push((hi << 4) | lo);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn is_attr_char(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b':' | b'.')
}

fn rewrite_attribute_urls(
    html: &str,
    resolve: &impl Fn(&str) -> Option<String>,
) -> String {
    let bytes = html.as_bytes();
    let mut out = String::with_capacity(html.len());
    let mut i = 0;
    let mut in_tag = false;
    while i < bytes.len() {
        let byte = bytes[i];
        if !in_tag {
            if byte == b'<'
                && i + 1 < bytes.len()
                && (bytes[i + 1].is_ascii_alphabetic()
                    || bytes[i + 1] == b'/'
                    || bytes[i + 1] == b'!')
            {
                in_tag = true;
            }
            let ch = html[i..].chars().next().unwrap_or('\u{fffd}');
            out.push(ch);
            i += ch.len_utf8();
            continue;
        }
        if byte == b'>' {
            in_tag = false;
            out.push('>');
            i += 1;
            continue;
        }
        if byte == b'"' || byte == b'\'' {
            let quote = byte;
            let start = i;
            i += 1;
            while i < bytes.len() && bytes[i] != quote {
                i += 1;
            }
            if i < bytes.len() {
                i += 1;
            }
            out.push_str(&html[start..i]);
            continue;
        }
        if byte.is_ascii_whitespace() {
            out.push(byte as char);
            i += 1;
            while i < bytes.len() && bytes[i].is_ascii_whitespace() {
                out.push(bytes[i] as char);
                i += 1;
            }
            let name_start = i;
            while i < bytes.len() && is_attr_char(bytes[i]) {
                i += 1;
            }
            if i == name_start {
                continue;
            }
            let name = &html[name_start..i];
            out.push_str(name);
            let lower_name = name.to_ascii_lowercase();
            let ws_start = i;
            while i < bytes.len() && bytes[i].is_ascii_whitespace() {
                i += 1;
            }
            out.push_str(&html[ws_start..i]);
            if i < bytes.len() && bytes[i] == b'=' {
                out.push('=');
                i += 1;
                let ws2_start = i;
                while i < bytes.len() && bytes[i].is_ascii_whitespace() {
                    i += 1;
                }
                out.push_str(&html[ws2_start..i]);
                if i < bytes.len() && (bytes[i] == b'"' || bytes[i] == b'\'') {
                    let quote = bytes[i];
                    out.push(quote as char);
                    i += 1;
                    let value_start = i;
                    while i < bytes.len() && bytes[i] != quote {
                        i += 1;
                    }
                    let value = &html[value_start..i];
                    if is_url_attribute(&lower_name)
                        && let Some(new_value) = rewrite_url_value(value, &lower_name, resolve)
                    {
                        out.push_str(&new_value);
                    } else {
                        out.push_str(value);
                    }
                    if i < bytes.len() {
                        out.push(quote as char);
                        i += 1;
                    }
                } else {
                    let value_start = i;
                    while i < bytes.len()
                        && !bytes[i].is_ascii_whitespace()
                        && bytes[i] != b'>'
                    {
                        i += 1;
                    }
                    let value = &html[value_start..i];
                    if is_url_attribute(&lower_name)
                        && let Some(new_value) = rewrite_url_value(value, &lower_name, resolve)
                    {
                        out.push_str(&new_value);
                    } else {
                        out.push_str(value);
                    }
                }
            }
            continue;
        }
        let ch = html[i..].chars().next().unwrap_or('\u{fffd}');
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn is_url_attribute(name: &str) -> bool {
    matches!(
        name,
        "src" | "href" | "poster" | "background" | "data" | "action" | "srcset"
    )
}

fn rewrite_url_value(
    value: &str,
    attr_name: &str,
    resolve: &impl Fn(&str) -> Option<String>,
) -> Option<String> {
    if attr_name == "srcset" {
        let mut changed = false;
        let mut parts = Vec::new();
        for candidate in value.split(',') {
            let trimmed = candidate.trim();
            if trimmed.is_empty() {
                continue;
            }
            let mut tokens = trimmed.split_whitespace();
            let url = tokens.next().unwrap_or("");
            let descriptor: Vec<&str> = tokens.collect();
            if let Some(new_url) = resolve(url) {
                changed = true;
                if descriptor.is_empty() {
                    parts.push(new_url);
                } else {
                    parts.push(format!("{new_url} {}", descriptor.join(" ")));
                }
            } else {
                parts.push(trimmed.to_owned());
            }
        }
        return changed.then(|| parts.join(", "));
    }
    let trimmed = value.trim();
    resolve(trimmed)
}

fn rewrite_css_urls(html: &str, resolve: &impl Fn(&str) -> Option<String>) -> String {
    let lower = html.to_ascii_lowercase();
    let mut out = String::with_capacity(html.len());
    let mut last = 0;
    let mut search = 0;
    while let Some(rel) = lower[search..].find("url(") {
        let start = search + rel;
        let bytes = html.as_bytes();
        let mut i = start + 4;
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        let quote = if i < bytes.len() && (bytes[i] == b'"' || bytes[i] == b'\'') {
            let q = bytes[i];
            i += 1;
            Some(q)
        } else {
            None
        };
        let value_start = i;
        if let Some(q) = quote {
            while i < bytes.len() && bytes[i] != q {
                i += 1;
            }
        } else {
            while i < bytes.len() && bytes[i] != b')' {
                i += 1;
            }
        }
        let value_end = i;
        if let Some(q) = quote {
            if i < bytes.len() && bytes[i] == q {
                i += 1;
            }
            while i < bytes.len() && bytes[i].is_ascii_whitespace() {
                i += 1;
            }
        }
        if i >= bytes.len() || bytes[i] != b')' {
            search = start + 4;
            continue;
        }
        let raw_value = &html[value_start..value_end];
        let replacement = resolve(raw_value.trim());
        out.push_str(&html[last..start]);
        if let Some(uri) = replacement {
            out.push_str("url(\"");
            out.push_str(&uri);
            out.push_str("\")");
        } else {
            out.push_str(&html[start..=i]);
        }
        last = i + 1;
        search = i + 1;
    }
    out.push_str(&html[last..]);
    out
}

fn base64_encode(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
        let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(BASE64_ALPHABET[((triple >> 18) & 0x3f) as usize] as char);
        out.push(BASE64_ALPHABET[((triple >> 12) & 0x3f) as usize] as char);
        if chunk.len() > 1 {
            out.push(BASE64_ALPHABET[((triple >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(BASE64_ALPHABET[(triple & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn base64_decode(input: &str) -> Result<Vec<u8>, String> {
    let mut values = Vec::with_capacity(input.len());
    for byte in input.bytes() {
        if byte.is_ascii_whitespace() || byte == b'=' {
            continue;
        }
        let value = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            _ => return Err(format!("Invalid base64 byte: {byte}")),
        };
        values.push(value);
    }
    let mut out = Vec::with_capacity(values.len() * 3 / 4);
    let mut idx = 0;
    while idx + 4 <= values.len() {
        let triple = ((values[idx] as u32) << 18)
            | ((values[idx + 1] as u32) << 12)
            | ((values[idx + 2] as u32) << 6)
            | (values[idx + 3] as u32);
        out.push((triple >> 16) as u8);
        out.push((triple >> 8) as u8);
        out.push(triple as u8);
        idx += 4;
    }
    match values.len() - idx {
        0 => {}
        2 => {
            let triple = ((values[idx] as u32) << 18) | ((values[idx + 1] as u32) << 12);
            out.push((triple >> 16) as u8);
        }
        3 => {
            let triple = ((values[idx] as u32) << 18)
                | ((values[idx + 1] as u32) << 12)
                | ((values[idx + 2] as u32) << 6);
            out.push((triple >> 16) as u8);
            out.push((triple >> 8) as u8);
        }
        _ => return Err("Invalid base64 length".to_owned()),
    }
    Ok(out)
}

fn decode_quoted_printable(input: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(input.len());
    let mut i = 0;
    while i < input.len() {
        if input[i] == b'=' {
            if i + 1 < input.len() && input[i + 1] == b'\n' {
                i += 2;
                continue;
            }
            if i + 2 < input.len() && input[i + 1] == b'\r' && input[i + 2] == b'\n' {
                i += 3;
                continue;
            }
            if i + 2 < input.len()
                && let (Some(hi), Some(lo)) = (hex_value(input[i + 1]), hex_value(input[i + 2]))
            {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
            out.push(b'=');
            i += 1;
        } else {
            out.push(input[i]);
            i += 1;
        }
    }
    out
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_mhtml() -> String {
        let boundary = "----=_Part_42";
        let body = [
            format!("Content-Type: multipart/related; boundary=\"{boundary}\"; type=\"text/html\""),
            String::new(),
            format!("--{boundary}"),
            "Content-Type: text/html; charset=utf-8".to_owned(),
            "Content-Transfer-Encoding: quoted-printable".to_owned(),
            "Content-Location: https://example.test/dir/page.html".to_owned(),
            String::new(),
            "<html><head><title>Snap</title></head><body>".to_owned(),
            "<img src=3D\"https://example.test/dir/pic.png\">".to_owned(),
            "<img src=3D\"cid:inline@test\">".to_owned(),
            "<div style=3D\"background:url('pic.png')\"></div>".to_owned(),
            "</body></html>".to_owned(),
            format!("--{boundary}"),
            "Content-Type: image/png".to_owned(),
            "Content-Transfer-Encoding: base64".to_owned(),
            "Content-Location: https://example.test/dir/pic.png".to_owned(),
            String::new(),
            "iVBORw0KGgo=".to_owned(),
            format!("--{boundary}"),
            "Content-Type: image/gif".to_owned(),
            "Content-Transfer-Encoding: base64".to_owned(),
            "Content-ID: <inline@test>".to_owned(),
            String::new(),
            "R0lGODlhAQABAAAAACw=".to_owned(),
            format!("--{boundary}--"),
        ]
        .join("\r\n");
        body
    }

    #[test]
    fn mhtml_converts_parts_to_data_uris() {
        let html = mhtml_to_html(&sample_mhtml()).expect("mhtml conversion");
        assert!(html.contains("<title>Snap</title>"), "html main part preserved: {html}");
        assert!(
            html.contains("src=\"data:image/png;base64,"),
            "content-location rewritten to png data uri: {html}"
        );
        assert!(
            html.contains("src=\"data:image/gif;base64,"),
            "content-id rewritten to gif data uri: {html}"
        );
        assert!(
            html.contains("background:url(\"data:image/png;base64,"),
            "relative css url rewritten: {html}"
        );
        assert!(!html.contains("cid:inline@test"), "cid reference removed: {html}");
    }

    #[test]
    fn viewer_head_injects_viewport_and_strict_csp() {
        let raw = "<html><head><title>T</title></head><body><script>1</script></body></html>";
        let safe = render_document_html(raw, "html", false).expect("render");
        assert!(safe.contains("name=\"viewport\" content=\"width=device-width, initial-scale=1\""));
        assert!(safe.contains(
            "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline' data: blob:; font-src data: blob:; media-src data: blob:;"
        ));
        assert!(safe.contains("<style>html,body{overflow-y:auto!important;}</style>"));
        assert!(!safe.contains("script-src"), "scripts stay blocked by default: {safe}");

        let sandboxed = render_document_html(raw, "html", true).expect("render");
        assert!(sandboxed.contains("script-src 'unsafe-inline' 'unsafe-eval';"));
    }

    #[test]
    fn viewer_head_handles_missing_head_or_html() {
        let with_html = inject_viewer_head("<html><body>hi</body></html>", false);
        assert!(with_html.contains("<head><meta name=\"viewport\""));
        let bare = inject_viewer_head("<p>hi</p>", false);
        assert!(bare.starts_with("<head>"));
        assert!(bare.ends_with("<p>hi</p>"));
    }

    #[test]
    fn mhtml_rejects_non_multipart_input() {
        assert!(mhtml_to_html("<html><body>plain</body></html>").is_err());
    }

    #[test]
    fn base64_roundtrip_and_quoted_printable_decode() {
        let samples: [&[u8]; 4] = [b"", b"a", b"ab", b"abcxyz0123456789"];
        for sample in samples {
            let encoded = base64_encode(sample);
            let decoded = base64_decode(&encoded).expect("decode");
            assert_eq!(decoded, sample);
        }
        let qp = decode_quoted_printable(b"a=3Db=\nline=20end");
        assert_eq!(qp, b"a=bline end");
    }

    #[test]
    fn format_detection_matches_supported_types() {
        assert!(is_html_document_format("HTML"));
        assert!(is_html_document_format("htm"));
        assert!(is_html_document_format("mhtml"));
        assert!(is_html_document_format("MHT"));
        assert!(!is_html_document_format("markdown"));
    }
}

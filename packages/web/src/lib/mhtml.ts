interface MhtmlPart {
  readonly contentType: string;
  readonly mimeType: string;
  readonly charset: string;
  readonly transferEncoding: string;
  readonly contentLocation: string | null;
  readonly contentId: string | null;
  readonly rawBody: string;
}

interface ResolvedResource {
  readonly mimeType: string;
  readonly dataUri: string;
  readonly textContent: string | null;
  readonly baseUrl: string | null;
}

function unfoldHeaders(headerBlock: string): Map<string, string> {
  const headers = new Map<string, string>();
  const lines = headerBlock.split(/\r?\n/u);
  let currentKey: string | null = null;

  for (const line of lines) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && currentKey !== null) {
      const previous = headers.get(currentKey) ?? "";
      headers.set(currentKey, `${previous} ${line.trim()}`);
      continue;
    }

    const colonIndex = line.indexOf(":");

    if (colonIndex <= 0) continue;

    const key = line.slice(0, colonIndex).trim().toLowerCase();
    const value = line.slice(colonIndex + 1).trim();

    headers.set(key, value);
    currentKey = key;
  }

  return headers;
}

interface SplitMessage {
  readonly headerBlock: string;
  readonly body: string;
}

interface DecodedPart {
  readonly text: string | null;
  readonly dataUri: string;
}

function splitHeaderAndBody(raw: string): SplitMessage {
  const crlfIndex = raw.indexOf("\r\n\r\n");
  const lfIndex = raw.indexOf("\n\n");

  if (crlfIndex !== -1 && (lfIndex === -1 || crlfIndex < lfIndex)) {
    return {
      headerBlock: raw.slice(0, crlfIndex),
      body: raw.slice(crlfIndex + 4),
    };
  }

  if (lfIndex !== -1) {
    return {
      headerBlock: raw.slice(0, lfIndex),
      body: raw.slice(lfIndex + 2),
    };
  }

  return { headerBlock: "", body: raw };
}

function extractHeaderParam(headerValue: string, paramName: string): string | null {
  const escaped = paramName.replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const quotedMatch = new RegExp(`(?:^|;)\\s*${escaped}\\s*=\\s*"([^"]*)"`, "iu").exec(headerValue);

  if (quotedMatch?.[1] !== undefined) return quotedMatch[1];

  const unquotedMatch = new RegExp(`(?:^|;)\\s*${escaped}\\s*=\\s*([^;\\s]+)`, "iu").exec(
    headerValue,
  );

  return unquotedMatch?.[1] ?? null;
}

function parseMimeType(contentType: string): string {
  const semi = contentType.indexOf(";");
  const raw = semi === -1 ? contentType : contentType.slice(0, semi);
  const trimmed = raw.trim().toLowerCase();

  return trimmed.length > 0 ? trimmed : "application/octet-stream";
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, offset + chunkSize);
    let binary = "";

    for (const byte of slice) {
      binary += String.fromCharCode(byte);
    }

    parts.push(binary);
  }

  return btoa(parts.join(""));
}

function base64ToBytes(cleanedBase64: string): Uint8Array {
  const binary = atob(cleanedBase64);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

function decodeQuotedPrintableBytes(input: string): Uint8Array {
  const unwrapped = input.replaceAll(/=\r?\n/gu, "");
  const bytes: number[] = [];

  for (let index = 0; index < unwrapped.length; index += 1) {
    const char = unwrapped[index];

    if (char === "=" && index + 2 < unwrapped.length) {
      const hex = unwrapped.slice(index + 1, index + 3);

      if (/^[0-9a-fA-F]{2}$/u.test(hex)) {
        bytes.push(Number.parseInt(hex, 16));
        index += 2;
        continue;
      }
    }

    bytes.push(unwrapped.charCodeAt(index) & 0xff);
  }

  return new Uint8Array(bytes);
}

function decodeTextBytes(bytes: Uint8Array, charset: string): string {
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

function isTextMime(mimeType: string): boolean {
  return (
    mimeType.startsWith("text/") ||
    mimeType === "application/javascript" ||
    mimeType === "application/x-javascript" ||
    mimeType === "application/json" ||
    mimeType === "image/svg+xml"
  );
}

function decodePart(part: MhtmlPart): DecodedPart {
  const encoding = part.transferEncoding.toLowerCase();

  if (encoding === "base64") {
    const cleaned = part.rawBody.replaceAll(/\s+/gu, "");
    const dataUri = `data:${part.mimeType};base64,${cleaned}`;

    if (isTextMime(part.mimeType)) {
      try {
        const bytes = base64ToBytes(cleaned);

        return { text: decodeTextBytes(bytes, part.charset), dataUri };
      } catch {
        return { text: "", dataUri };
      }
    }

    return { text: null, dataUri };
  }

  if (encoding === "quoted-printable") {
    const bytes = decodeQuotedPrintableBytes(part.rawBody);
    const dataUri = `data:${part.mimeType};base64,${bytesToBase64(bytes)}`;
    const text = isTextMime(part.mimeType) ? decodeTextBytes(bytes, part.charset) : null;

    return { text, dataUri };
  }

  const encoder = new TextEncoder();
  const bytes = encoder.encode(part.rawBody);
  const dataUri = `data:${part.mimeType};base64,${bytesToBase64(bytes)}`;
  const text = isTextMime(part.mimeType) ? part.rawBody : null;

  return { text, dataUri };
}

function stripFragment(url: string): string {
  const hashIndex = url.indexOf("#");

  return hashIndex === -1 ? url : url.slice(0, hashIndex);
}

function resolveRelativeUrl(reference: string, baseUrl: string | null): string | null {
  if (baseUrl === null) return null;

  try {
    return new URL(reference, baseUrl).href;
  } catch {
    return null;
  }
}

function lookupResource(
  reference: string,
  resources: Map<string, ResolvedResource>,
  baseUrl: string | null,
): ResolvedResource | null {
  const trimmed = reference.trim();

  if (trimmed.length === 0 || trimmed.startsWith("data:") || trimmed.startsWith("#")) {
    return null;
  }

  const direct = resources.get(trimmed) ?? resources.get(stripFragment(trimmed));

  if (direct !== undefined) return direct;

  const resolved = resolveRelativeUrl(trimmed, baseUrl);

  if (resolved !== null) {
    const found = resources.get(resolved) ?? resources.get(stripFragment(resolved));

    if (found !== undefined) return found;
  }

  return null;
}

function rewriteCssUrls(
  css: string,
  resources: Map<string, ResolvedResource>,
  baseUrl: string | null,
): string {
  return css.replaceAll(
    /url\(\s*(['"]?)([^)'"]+)\1\s*\)/giu,
    (match, quote: string, url: string) => {
      const resource = lookupResource(url, resources, baseUrl);

      if (resource === null) return match;

      const q = quote.length > 0 ? quote : '"';

      return `url(${q}${resource.dataUri}${q})`;
    },
  );
}

function rewriteSrcset(
  srcset: string,
  resources: Map<string, ResolvedResource>,
  baseUrl: string | null,
): string {
  const candidates = srcset.split(",");
  const rewritten: string[] = [];

  for (const candidate of candidates) {
    const trimmed = candidate.trim();

    if (trimmed.length === 0) continue;

    const spaceIndex = trimmed.search(/\s/u);

    if (spaceIndex === -1) {
      const resource = lookupResource(trimmed, resources, baseUrl);
      rewritten.push(resource !== null ? resource.dataUri : trimmed);
    } else {
      const url = trimmed.slice(0, spaceIndex);
      const descriptor = trimmed.slice(spaceIndex);
      const resource = lookupResource(url, resources, baseUrl);
      rewritten.push(resource !== null ? `${resource.dataUri}${descriptor}` : trimmed);
    }
  }

  return rewritten.join(", ");
}

function parseParts(raw: string, boundary: string): MhtmlPart[] {
  const delimiter = `--${boundary}`;
  const chunks = raw.split(delimiter);
  const parts: MhtmlPart[] = [];

  for (let index = 1; index < chunks.length; index += 1) {
    const chunk = chunks[index];

    if (chunk === undefined || chunk.startsWith("--")) continue;

    const trimmedStart = chunk.replace(/^\r?\n/u, "");
    const trimmedEnd = trimmedStart.replace(/\r?\n$/u, "");
    const { headerBlock, body } = splitHeaderAndBody(trimmedEnd);

    if (headerBlock.trim().length === 0) continue;

    const headers = unfoldHeaders(headerBlock);
    const contentType = headers.get("content-type") ?? "text/plain";
    const mimeType = parseMimeType(contentType);
    const charset = extractHeaderParam(contentType, "charset") ?? "utf-8";
    const transferEncoding = (headers.get("content-transfer-encoding") ?? "8bit").trim();
    const contentLocation = headers.get("content-location")?.trim() ?? null;
    const rawContentId = headers.get("content-id")?.trim() ?? null;

    const contentId =
      rawContentId !== null ? rawContentId.replace(/^</u, "").replace(/>$/u, "") : null;

    parts.push({
      contentType,
      mimeType,
      charset,
      transferEncoding,
      contentLocation,
      contentId,
      rawBody: body,
    });
  }

  return parts;
}

function indexResource(
  resources: Map<string, ResolvedResource>,
  part: MhtmlPart,
  entry: ResolvedResource,
): void {
  if (part.contentLocation !== null && part.contentLocation.length > 0) {
    resources.set(part.contentLocation, entry);
    resources.set(stripFragment(part.contentLocation), entry);
  }

  if (part.contentId !== null && part.contentId.length > 0) {
    resources.set(`cid:${part.contentId}`, entry);
  }
}

export function parseMhtmlToHtml(raw: string): string {
  const { headerBlock, body } = splitHeaderAndBody(raw);
  const topHeaders = unfoldHeaders(headerBlock);
  const contentType = topHeaders.get("content-type") ?? "";
  const boundary = extractHeaderParam(contentType, "boundary");

  if (boundary === null || boundary.length === 0) {
    return raw;
  }

  const startParam = extractHeaderParam(contentType, "start");
  const startId = startParam !== null ? startParam.replace(/^</u, "").replace(/>$/u, "") : null;
  const parts = parseParts(body, boundary);

  if (parts.length === 0) {
    return raw;
  }

  let rootPart: MhtmlPart | null = null;

  if (startId !== null) {
    for (const part of parts) {
      if (part.contentId === startId) {
        rootPart = part;
        break;
      }
    }
  }

  if (rootPart === null) {
    for (const part of parts) {
      if (part.mimeType === "text/html" || part.mimeType === "application/xhtml+xml") {
        rootPart = part;
        break;
      }
    }
  }

  if (rootPart === null) {
    rootPart = parts[0] ?? null;
  }

  if (rootPart === null) {
    return raw;
  }

  const resources = new Map<string, ResolvedResource>();

  for (const part of parts) {
    if (part === rootPart) continue;

    const decoded = decodePart(part);

    indexResource(resources, part, {
      mimeType: part.mimeType,
      dataUri: decoded.dataUri,
      textContent: decoded.text,
      baseUrl: part.contentLocation,
    });
  }

  const rootDecoded = decodePart(rootPart);
  let html = rootDecoded.text ?? rootPart.rawBody;
  const rootBaseUrl = rootPart.contentLocation;

  // Inline linked stylesheets directly into <style> tags so they work under strict srcdoc CSP.
  html = html.replaceAll(/<link\b[^>]*>/giu, (tag) => {
    if (
      !/\brel\s*=\s*(?:"[^"]*\bstylesheet\b[^"]*"|'[^']*\bstylesheet\b[^']*'|stylesheet\b)/iu.test(
        tag,
      )
    ) {
      return tag;
    }

    const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/iu.exec(tag);
    const href = hrefMatch?.[1] ?? hrefMatch?.[2];

    if (href === undefined) return tag;

    const resource = lookupResource(href, resources, rootBaseUrl);

    if (resource === null || resource.textContent === null) return tag;

    const rewrittenCss = rewriteCssUrls(
      resource.textContent,
      resources,
      resource.baseUrl ?? rootBaseUrl,
    );

    return `<style data-mhtml-inlined="true">\n${rewrittenCss}\n</style>`;
  });

  // Inline external scripts referenced inside the MHTML archive.
  html = html.replaceAll(
    /<script\b([^>]*)\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')([^>]*)>\s*<\/script>/giu,
    (
      match,
      before: string,
      dqSrc: string | undefined,
      sqSrc: string | undefined,
      after: string,
    ) => {
      const src = dqSrc ?? sqSrc ?? "";
      const resource = lookupResource(src, resources, rootBaseUrl);

      if (resource === null || resource.textContent === null) return match;

      const safeScript = resource.textContent.replaceAll(/<\/script/giu, "<\\/script");

      return `<script${before}${after}>${safeScript}</script>`;
    },
  );

  // Rewrite url(...) inside existing <style> blocks.
  html = html.replaceAll(
    /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/giu,
    (_match, open: string, css: string, close: string) =>
      `${open}${rewriteCssUrls(css, resources, rootBaseUrl)}${close}`,
  );

  // Rewrite src, poster, and xlink:href attributes referencing embedded resources.
  html = html.replaceAll(
    /\b(src|poster|xlink:href)\s*=\s*("([^"]*)"|'([^']*)')/giu,
    (
      match,
      attr: string,
      _quoted: string,
      dqVal: string | undefined,
      sqVal: string | undefined,
    ) => {
      const url = dqVal ?? sqVal ?? "";
      const resource = lookupResource(url, resources, rootBaseUrl);

      if (resource === null) return match;

      return `${attr}="${resource.dataUri}"`;
    },
  );

  // Rewrite srcset attributes referencing embedded images.
  html = html.replaceAll(
    /\bsrcset\s*=\s*("([^"]*)"|'([^']*)')/giu,
    (match, _quoted: string, dqVal: string | undefined, sqVal: string | undefined) => {
      const value = dqVal ?? sqVal ?? "";
      const next = rewriteSrcset(value, resources, rootBaseUrl);

      if (next === value) return match;

      return `srcset="${next}"`;
    },
  );

  // Rewrite inline style="...url(...)..." attributes.
  html = html.replaceAll(
    /\bstyle\s*=\s*("([^"]*)"|'([^']*)')/giu,
    (match, _quoted: string, dqVal: string | undefined, sqVal: string | undefined) => {
      const value = dqVal ?? sqVal ?? "";

      if (!value.includes("url(")) return match;

      const next = rewriteCssUrls(value, resources, rootBaseUrl);

      if (next === value) return match;

      const quote = dqVal !== undefined ? '"' : "'";

      return `style=${quote}${next}${quote}`;
    },
  );

  return html;
}

export function prepareSandboxedHtml(html: string, allowScripts: boolean): string {
  const csp = allowScripts
    ? "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' data:; img-src data:; font-src data:; media-src data:;"
    : "default-src 'none'; style-src 'unsafe-inline' data:; img-src data:; font-src data:; media-src data:;";

  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="${csp}"><style>html,body{overflow-y:auto!important;}</style>`;

  const withoutExistingCsp = html.replaceAll(
    /<meta\b[^>]*http-equiv\s*=\s*(?:"content-security-policy"|'content-security-policy'|content-security-policy)[^>]*>/giu,
    "",
  );

  if (/<head\b[^>]*>/iu.test(withoutExistingCsp)) {
    return withoutExistingCsp.replace(/<head\b[^>]*>/iu, (headTag) => `${headTag}\n${cspMeta}`);
  }

  if (/<html\b[^>]*>/iu.test(withoutExistingCsp)) {
    return withoutExistingCsp.replace(
      /<html\b[^>]*>/iu,
      (htmlTag) => `${htmlTag}\n<head>${cspMeta}</head>`,
    );
  }

  return `<!doctype html><html><head><meta charset="utf-8">${cspMeta}</head><body>${withoutExistingCsp}</body></html>`;
}

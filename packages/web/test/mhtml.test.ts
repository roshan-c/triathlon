import { describe, expect, it } from "vitest";

import { parseMhtmlToHtml, prepareSandboxedHtml } from "../src/lib/mhtml.ts";

describe("parseMhtmlToHtml", () => {
  it("extracts quoted-printable HTML and inlines CSS and base64 images", () => {
    const sampleMhtml = [
      "From: <Saved by Blink>",
      "Subject: Canvas Page",
      "Content-Type: multipart/related;",
      ' type="text/html";',
      ' boundary="----MultipartBoundary--abc123----"',
      "",
      "------MultipartBoundary--abc123----",
      "Content-Type: text/html; charset=utf-8",
      "Content-Transfer-Encoding: quoted-printable",
      "Content-Location: https://canvas.example.edu/courses/101/pages/week-1",
      "",
      "<!doctype html><html><head>",
      '<link rel=3D"stylesheet" href=3D"cid:css-1@mhtml.blink">',
      "</head><body>",
      "<h1>Week 1 =E2=80=94 Intro</h1>",
      '<img src=3D"https://canvas.example.edu/images/hero.png" alt=3D"hero">',
      "</body></html>",
      "------MultipartBoundary--abc123----",
      "Content-Type: text/css",
      "Content-Transfer-Encoding: quoted-printable",
      "Content-ID: <css-1@mhtml.blink>",
      "Content-Location: cid:css-1@mhtml.blink",
      "",
      "h1 { color: rebeccapurple; }",
      "------MultipartBoundary--abc123----",
      "Content-Type: image/png",
      "Content-Transfer-Encoding: base64",
      "Content-Location: https://canvas.example.edu/images/hero.png",
      "",
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "------MultipartBoundary--abc123------",
    ].join("\r\n");

    const html = parseMhtmlToHtml(sampleMhtml);

    expect(html).toContain("Week 1 — Intro");
    expect(html).toContain('<style data-mhtml-inlined="true">');
    expect(html).toContain("h1 { color: rebeccapurple; }");
    expect(html).toContain(
      'src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="',
    );
  });

  it("returns raw HTML unchanged when there is no multipart boundary", () => {
    const raw = "<!doctype html><html><body><p>Hello</p></body></html>";

    expect(parseMhtmlToHtml(raw)).toBe(raw);
  });
});

describe("prepareSandboxedHtml", () => {
  it("injects a script-blocking CSP when allowScripts is false", () => {
    const result = prepareSandboxedHtml(
      "<html><head><title>Doc</title></head><body>Hi</body></html>",
      false,
    );

    expect(result).toContain("default-src 'none'");
    expect(result).not.toContain("script-src");
  });

  it("allows inline scripts while blocking network requests when allowScripts is true", () => {
    const result = prepareSandboxedHtml(
      '<html><head><meta http-equiv="Content-Security-Policy" content="default-src *"></head><body><script>1+1</script></body></html>',
      true,
    );

    expect(result).toContain("script-src 'unsafe-inline'");
    expect(result).not.toContain("default-src *");
  });
});

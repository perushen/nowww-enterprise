import assert from "node:assert/strict";
import test from "node:test";

/**
 * The rules that are the whole security surface of document upload.
 *
 * Onboarding collected booleans, so there was nothing to attack. A real upload
 * introduces two things worth attacking: a path, and a file an operator will
 * open. The path must be impossible for a client to choose, and the file must be
 * impossible to make into script that runs in an operator's browser.
 */
const d = await import("../lib/onboarding-documents.js");

test("a client cannot choose where its document lands", () => {
  // The path is derived from the authenticated owner. If a caller could supply
  // it, the obvious target is an approved driver's own prefix.
  const path = d.storagePathFor("cmua4gega0000l442ak7ioc0n", "license", "image/jpeg");
  assert.match(path, /^cmua4gega0000l442ak7ioc0n\/license\/[0-9a-f-]{36}\.jpg$/);
});

test("the owner prefix comes first, so storage can express 'your own only'", () => {
  const path = d.storagePathFor("owner123", "id", "application/pdf");
  assert.ok(path.startsWith("owner123/"), path);
});

test("the extension comes from the content type, never the filename", () => {
  // "passport.pdf.exe" must not become an executable extension.
  assert.ok(d.storagePathFor("owner123", "id", "image/png").endsWith(".png"));
  assert.ok(d.storagePathFor("owner123", "id", "application/pdf").endsWith(".pdf"));
});

test("two uploads of the same kind do not overwrite each other", () => {
  const a = d.storagePathFor("owner123", "id", "image/jpeg");
  const b = d.storagePathFor("owner123", "id", "image/jpeg");
  assert.notEqual(a, b, "a re-upload replaced the original");
});

test("an owner id that is not an owner id cannot shape a path", () => {
  for (const owner of ["../../etc", "owner/../other", "a".repeat(100), "", "own er", "owner;drop"]) {
    assert.throws(() => d.storagePathFor(owner, "id", "image/jpeg"), /cannot upload/i, `accepted ${JSON.stringify(owner)}`);
  }
});

test("SVG is refused, although it is an image", () => {
  // An operator opening a signed URL would be running the applicant's script.
  assert.throws(() => d.assertContentType("image/svg+xml"), /photo or a PDF/);
  assert.throws(() => d.assertContentType("text/html"), /photo or a PDF/);
  assert.throws(() => d.assertContentType("application/javascript"), /photo or a PDF/);
});

test("what a phone actually produces is accepted", () => {
  // Refusing HEIC would refuse most iPhone applicants.
  for (const type of ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"]) {
    assert.equal(d.assertContentType(type), type);
  }
});

test("a document must be one of the ones this application asks for", () => {
  assert.equal(d.assertKind("DRIVER", "license"), "license");
  assert.equal(d.assertKind("VENDOR", "cipc"), "cipc");
  // A driver's checklist is not a merchant's.
  assert.throws(() => d.assertKind("DRIVER", "cipc"), /not a document/);
  assert.throws(() => d.assertKind("VENDOR", "license"), /not a document/);
  for (const kind of ["", "../id", "id/../license", 42, null, {}]) {
    assert.throws(() => d.assertKind("DRIVER", kind), /not a document/, `accepted ${JSON.stringify(kind)}`);
  }
});

test("a file has to have a size, and not an absurd one", () => {
  assert.equal(d.assertSize(1024), 1024);
  for (const size of [0, -1, 1.5, "1024", null, d.MAX_DOCUMENT_BYTES + 1]) {
    assert.throws(() => d.assertSize(size), /could not be read|larger than/, `accepted ${JSON.stringify(size)}`);
  }
  assert.equal(d.assertSize(d.MAX_DOCUMENT_BYTES), d.MAX_DOCUMENT_BYTES, "the boundary itself was refused");
});

test("one owner's id being a prefix of another's does not give them the documents", () => {
  // "abc" is a prefix of "abcd". Prefix matching alone would hand abc's owner
  // every document belonging to abcd.
  assert.equal(d.pathBelongsTo("abc", "abc/id/x.jpg"), true);
  assert.equal(d.pathBelongsTo("abc", "abcd/id/x.jpg"), false);
  assert.equal(d.pathBelongsTo("abcd", "abc/id/x.jpg"), false);
});

test("a reported path cannot traverse out of its own prefix", () => {
  for (const path of ["owner/../other/id.jpg", "/owner/id.jpg", "..", "", null, 42, "other/id.jpg"]) {
    assert.equal(d.pathBelongsTo("owner", path), false, `accepted ${JSON.stringify(path)}`);
  }
});

test("a filename is shown to an operator but never becomes a path", () => {
  assert.equal(d.displayName("  my licence.pdf  "), "my licence.pdf");
  // Separators and control characters are removed, so what is rendered cannot
  // read as a path and cannot carry an escape sequence into a log.
  assert.equal(d.displayName("../../etc/passwd"), ".. .. etc passwd");
  assert.equal(d.displayName("a\u0000b\u001bc"), "abc");
  assert.equal(d.displayName(""), null);
  assert.equal(d.displayName(42), null);
  assert.ok((d.displayName("x".repeat(500)) ?? "").length <= 120);
});

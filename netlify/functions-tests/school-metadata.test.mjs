import test from "node:test";
import assert from "node:assert/strict";
import { applySchoolMetadata } from "../../functions/_middleware.js";

test("school metadata replaces generic social descriptions with the configured school name", () => {
  const html = '<meta name="description" content="Default"><meta property="og:description" content="Default"><meta name="twitter:description" content="Default">';
  assert.equal(
    applySchoolMetadata(html, "SD Harapan & Tunas"),
    '<meta name="description" content="Buku Induk Digital SD Harapan &amp; Tunas"><meta property="og:description" content="Buku Induk Digital SD Harapan &amp; Tunas"><meta name="twitter:description" content="Buku Induk Digital SD Harapan &amp; Tunas">',
  );
});

test("school metadata leaves the HTML unchanged when no school name is configured", () => {
  const html = '<meta name="description" content="Default">';
  assert.equal(applySchoolMetadata(html, " "), html);
});

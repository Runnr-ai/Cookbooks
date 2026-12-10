import assert from "node:assert/strict";
import { test } from "node:test";

import { splitLinks } from "../public/linkify.js";

test("text without a URL is one plain part", () => {
  assert.deepEqual(splitLinks("Breakfast is from 7:00 to 10:30."), [{ text: "Breakfast is from 7:00 to 10:30." }]);
});

test("a URL becomes a link, and the full stop after it stays text", () => {
  assert.deepEqual(splitLinks("Read more at https://example.com/s/4UZxjp."), [
    { text: "Read more at " },
    { text: "https://example.com/s/4UZxjp", href: "https://example.com/s/4UZxjp" },
    { text: "." },
  ]);
});

test("a URL without a scheme links to https", () => {
  assert.deepEqual(splitLinks("www.example.com/menu"), [
    { text: "www.example.com/menu", href: "https://www.example.com/menu" },
  ]);
});

test("line breaks stay in the text", () => {
  assert.deepEqual(splitLinks("Menu:\nhttps://example.com/a?b=1&c=2\nEnjoy!"), [
    { text: "Menu:\n" },
    { text: "https://example.com/a?b=1&c=2", href: "https://example.com/a?b=1&c=2" },
    { text: "\nEnjoy!" },
  ]);
});

test("a bracket around a URL is not part of it, a bracket inside it is", () => {
  assert.deepEqual(splitLinks("(see https://example.com/a)."), [
    { text: "(see " },
    { text: "https://example.com/a", href: "https://example.com/a" },
    { text: ")." },
  ]);
  assert.equal(splitLinks("https://example.com/wiki/Amsterdam_(city)")[0].href, "https://example.com/wiki/Amsterdam_(city)");
});

test("only web addresses become links", () => {
  assert.deepEqual(splitLinks("javascript:alert(1) <b>bold</b>"), [{ text: "javascript:alert(1) <b>bold</b>" }]);
});

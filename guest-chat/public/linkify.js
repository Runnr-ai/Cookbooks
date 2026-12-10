// Message text is plain text: not HTML and not Markdown. A link is a URL somewhere in that text. This splits the
// text into parts that are plain and parts that are a URL, so the chat can show the URLs as links the way the
// Runnr.ai guest portal does.

const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi;
// Punctuation that ends the sentence a URL stands in, not the URL: "See https://example.com/menu."
const TRAILING_PUNCTUATION = /[.,;:!?'"’”]+$/;

// "See www.example.com." → [{ text: "See " }, { text: "www.example.com", href: "https://www.example.com" }, { text: "." }]
export function splitLinks(text) {
  const parts = [];
  let end = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const url = withoutTrailingPunctuation(match[0]);
    if (match.index > end) parts.push({ text: text.slice(end, match.index) });
    parts.push({ text: url, href: /^https?:\/\//i.test(url) ? url : `https://${url}` });
    end = match.index + url.length;
  }
  if (end < text.length) parts.push({ text: text.slice(end) });
  return parts;
}

function withoutTrailingPunctuation(url) {
  for (;;) {
    let shorter = url.replace(TRAILING_PUNCTUATION, "");
    // A closing bracket belongs to the URL only when it was opened inside it: "(see https://example.com/a)".
    if (shorter.endsWith(")") && shorter.split(")").length > shorter.split("(").length) shorter = shorter.slice(0, -1);
    if (shorter === url) return url;
    url = shorter;
  }
}

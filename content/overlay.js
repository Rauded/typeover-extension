/**
 * overlay.js
 * Extracts article HTML via Readability, builds the typing overlay DOM.
 * Text nodes are span-ified; <img> elements are cloned and preserved inline.
 */

// Characters the keyboard cannot produce — auto-advance through these.
const NON_TYPEABLE = new Set([
  "\u2014", "\u2013",           // em dash, en dash
  "\u2018", "\u2019",           // curly single quotes
  "\u201C", "\u201D",           // curly double quotes
  "\u2026",                     // ellipsis
  "\u00A0",                     // non-breaking space
  "\u2022",                     // bullet
  "\u00AB", "\u00BB",           // guillemets
]);

const SKIP_TAGS = new Set([
  "script", "style", "noscript", "nav", "aside",
  "button", "form", "input", "select", "textarea",
  "iframe", "svg", "canvas",
]);

const BLOCK_TAGS = new Set([
  "p", "h1", "h2", "h3", "h4", "h5", "h6",
  "blockquote", "li", "ul", "ol",
  "figure", "figcaption",
  "div", "section", "article", "header", "footer", "main",
  "table", "thead", "tbody", "tr", "td", "th",
  "br",
]);

// Block tags that get a typeable ↵ injected at their end
const PARA_TAGS = new Set([
  "p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "li",
]);

// ── Public API ──────────────────────────────────────────────────────────

function extractArticle() {
  const docClone = document.cloneNode(true);
  try {
    const reader  = new Readability(docClone);
    const article = reader.parse();
    if (!article || !article.textContent || article.textContent.trim().length < 100) {
      return null;
    }
    return { title: article.title || "", content: article.content || "" };
  } catch (e) {
    return null;
  }
}

function buildFullModeOverlay(htmlContent, title) {
  const overlay = createBaseOverlay(title);
  const dest    = overlay.querySelector(".to-content");
  const chars   = [];

  const src = parseHTML(htmlContent);
  walkFull(src, dest, chars);

  return { overlay, chars };
}

function buildWordModeOverlay(htmlContent, title, keyCount) {
  const overlay = createBaseOverlay(title);
  const dest    = overlay.querySelector(".to-content");
  const words   = [];

  const src = parseHTML(htmlContent);
  walkWords(src, dest, words, keyCount);

  return { overlay, words };
}

// ── DOM walking — Full mode ─────────────────────────────────────────────

function walkFull(srcNode, destContainer, chars) {
  for (const child of Array.from(srcNode.childNodes)) {
    const tag = child.nodeName.toLowerCase();

    if (SKIP_TAGS.has(tag)) continue;

    if (child.nodeType === Node.TEXT_NODE) {
      // Skip whitespace-only text nodes — those are just HTML formatting
      // between block elements, not actual content spaces.
      if (!/\S/.test(child.textContent)) continue;
      appendFullChars(child.textContent, destContainer, chars);

    } else if (tag === "img") {
      const img = cloneImage(child);
      if (img) destContainer.appendChild(img);

    } else if (tag === "br") {
      // <br> = typeable Enter
      appendEnterChar(destContainer, chars);

    } else if (BLOCK_TAGS.has(tag)) {
      const wrapper = makeBlockWrapper(tag);
      destContainer.appendChild(wrapper);
      walkFull(child, wrapper, chars);
      // Inject a typeable ↵ at the end of paragraph-like blocks
      if (PARA_TAGS.has(tag) && chars.length > 0 && chars[chars.length - 1].dataset.char !== "\n") {
        appendEnterChar(wrapper, chars);
      }

    } else {
      // Inline elements (strong, em, a, span, …) — recurse into same container
      walkFull(child, destContainer, chars);
    }
  }
}

function appendFullChars(rawText, container, chars) {
  // Normalize HTML-formatting whitespace: newlines/tabs inside text nodes
  // collapse to a single space. We inject paragraph-break Enters explicitly.
  const text = rawText.replace(/[\n\r\t\f]+/g, " ").replace(/ {2,}/g, " ");

  for (const ch of text) {
    // Suppress a leading space if we're right after a newline or at the start
    if (ch === " ") {
      const last = chars.length > 0 ? chars[chars.length - 1].dataset.char : "\n";
      if (last === "\n" || last === " ") continue;
    }

    const span        = document.createElement("span");
    span.className    = "to-char";
    span.dataset.char = ch;
    span.textContent  = ch;
    // Only truly un-typeable characters auto-advance; space and Enter do not
    if (NON_TYPEABLE.has(ch)) {
      span.classList.add("to-auto");
    }
    container.appendChild(span);
    chars.push(span);
  }
}

function appendEnterChar(container, chars) {
  const span        = document.createElement("span");
  span.className    = "to-char to-enter-char";
  span.dataset.char = "\n";
  span.textContent  = "\u21b5"; // ↵
  container.appendChild(span);
  chars.push(span);
}

// ── DOM walking — Word mode ─────────────────────────────────────────────

function walkWords(srcNode, destContainer, words, keyCount) {
  for (const child of Array.from(srcNode.childNodes)) {
    const tag = child.nodeName.toLowerCase();

    if (SKIP_TAGS.has(tag)) continue;

    if (child.nodeType === Node.TEXT_NODE) {
      appendWordTokens(child.textContent, destContainer, words, keyCount);

    } else if (tag === "img") {
      const img = cloneImage(child);
      if (img) destContainer.appendChild(img);

    } else if (tag === "br") {
      const sp = document.createElement("span");
      sp.className = "to-space";
      sp.textContent = "\n";
      destContainer.appendChild(sp);

    } else if (BLOCK_TAGS.has(tag)) {
      const wrapper = makeBlockWrapper(tag);
      destContainer.appendChild(wrapper);
      walkWords(child, wrapper, words, keyCount);

    } else {
      walkWords(child, destContainer, words, keyCount);
    }
  }
}

function appendWordTokens(text, container, words, keyCount) {
  const re = /(\S+|\s+)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const token = m[1];
    if (/\S/.test(token)) {
      const { wordSpan, keySpans, nKeys } = buildWordSpan(token, keyCount);
      container.appendChild(wordSpan);
      words.push({ span: wordSpan, keySpans, keyCount: nKeys });
    } else {
      const sp = document.createElement("span");
      sp.className   = "to-space";
      sp.textContent = token;
      container.appendChild(sp);
    }
  }
}

function buildWordSpan(token, keyCount) {
  const wordSpan = document.createElement("span");
  wordSpan.className = "to-word";

  const nKeys    = Math.min(keyCount, token.length);
  const keyPart  = token.slice(0, nKeys);
  const restPart = token.slice(nKeys);

  const keySpans = [];
  for (let i = 0; i < keyPart.length; i++) {
    const ks        = document.createElement("span");
    ks.className    = "to-key";
    ks.dataset.char = keyPart[i];
    ks.textContent  = keyPart[i];
    wordSpan.appendChild(ks);
    keySpans.push(ks);
  }

  if (restPart) {
    const rest       = document.createElement("span");
    rest.className   = "to-rest";
    rest.textContent = restPart;
    wordSpan.appendChild(rest);
  }

  return { wordSpan, keySpans, nKeys };
}

// ── Image cloning ───────────────────────────────────────────────────────

function cloneImage(imgEl) {
  // Resolve src — handle lazy-loaded images
  const rawSrc =
    imgEl.getAttribute("src") ||
    imgEl.getAttribute("data-src") ||
    imgEl.getAttribute("data-lazy-src") ||
    imgEl.getAttribute("data-original") ||
    imgEl.getAttribute("data-actualsrc") || "";

  if (!rawSrc) return null;

  // Skip tracking pixels: 1×1 data URIs or tiny explicit dimensions
  if (rawSrc.startsWith("data:image/gif;") && rawSrc.length < 120) return null;
  const w = parseInt(imgEl.getAttribute("width")  || "0", 10);
  const h = parseInt(imgEl.getAttribute("height") || "0", 10);
  if ((w > 0 && w < 60) || (h > 0 && h < 60)) return null;

  const img     = document.createElement("img");
  img.className = "to-image";
  img.loading   = "lazy";
  img.alt       = imgEl.getAttribute("alt") || "";

  try {
    img.src = new URL(rawSrc, document.baseURI).href;
  } catch {
    img.src = rawSrc;
  }

  // Carry over srcset with resolved URLs
  const srcset = imgEl.getAttribute("srcset") || imgEl.getAttribute("data-srcset");
  if (srcset) {
    try {
      img.srcset = srcset.split(",").map(entry => {
        const parts = entry.trim().split(/\s+/);
        try { parts[0] = new URL(parts[0], document.baseURI).href; } catch {}
        return parts.join(" ");
      }).join(", ");
    } catch {}
  }

  return img;
}

// ── Page theme detection ─────────────────────────────────────────────────

/**
 * Read the page's background, text color, and font from computed styles so the
 * overlay looks like a natural extension of the page rather than a dark modal.
 */
function detectPageTheme() {
  // Look for the article container first — it usually has the right font/color
  const articleEl = (
    document.querySelector("article") ||
    document.querySelector("[role='main']") ||
    document.querySelector("main") ||
    document.querySelector(".post-content, .article-content, .entry-content, .story-body, .article-body") ||
    document.body
  );

  const bodyStyle    = getComputedStyle(document.body);
  const htmlStyle    = getComputedStyle(document.documentElement);
  const articleStyle = getComputedStyle(articleEl);

  // Background: walk up until we find a non-transparent color
  let bg = bodyStyle.backgroundColor;
  if (!bg || bg === "transparent" || bg.startsWith("rgba(0, 0, 0, 0)")) {
    bg = htmlStyle.backgroundColor;
  }
  if (!bg || bg === "transparent" || bg.startsWith("rgba(0, 0, 0, 0)")) {
    bg = "#ffffff";
  }

  const textColor  = articleStyle.color  || bodyStyle.color  || "#111111";
  const fontFamily = articleStyle.fontFamily || bodyStyle.fontFamily || "Georgia, serif";

  // Parse font-size to clamp it to a readable range
  const rawSize = parseFloat(articleStyle.fontSize || bodyStyle.fontSize) || 16;
  const fontSize = Math.min(Math.max(rawSize, 15), 22) + "px";

  return { bg, textColor, fontFamily, fontSize };
}

// ── Helpers ─────────────────────────────────────────────────────────────

function parseHTML(html) {
  const div       = document.createElement("div");
  div.innerHTML   = html;
  return div;
}

function makeBlockWrapper(tag) {
  // Preserve semantic block tags that are harmless; genericise the rest
  const KEEP = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6",
                         "blockquote", "ul", "ol", "li",
                         "figure", "figcaption", "table",
                         "thead", "tbody", "tr", "td", "th"]);
  const el        = document.createElement(KEEP.has(tag) ? tag : "div");
  el.className    = "to-block";
  return el;
}

function createBaseOverlay(title) {
  const overlay = document.createElement("div");
  overlay.id    = "typeover-overlay";
  overlay.setAttribute("role", "main");

  const inner       = document.createElement("div");
  inner.className   = "to-inner";

  if (title) {
    const h         = document.createElement("h1");
    h.className     = "to-title";
    h.textContent   = title;
    inner.appendChild(h);
  }

  const content     = document.createElement("div");
  content.className = "to-content";
  inner.appendChild(content);

  overlay.appendChild(inner);
  return overlay;
}

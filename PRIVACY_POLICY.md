# Privacy Policy — TypeOver

**Last updated: April 14, 2026**

TypeOver ("the Extension") is a Chrome extension that turns any webpage into a typing exercise. This privacy policy explains what data the Extension accesses, what it stores, and what it never does.

---

## What TypeOver Does

TypeOver reads the text content of the active tab to build a typing overlay. All processing happens locally inside your browser — no content is ever sent anywhere.

---

## Data We Collect

**We collect no personal data.** TypeOver does not:

- Transmit any webpage content to external servers
- Track your browsing history
- Identify you or your device
- Use analytics, telemetry, or crash reporting
- Share any information with third parties

---

## Data Stored Locally

TypeOver stores a small set of preferences in `chrome.storage.local` on your own device:

| Key | What it stores |
|---|---|
| `mode` | Your selected typing mode (Full, First 3, etc.) |
| `strict` | Whether strict error mode is on |
| `flowKeyCount` | Keys-per-word setting for Flow mode |
| `cursorColor` | Your chosen cursor color (e.g. `#E2B714`) |

This data never leaves your device and can be cleared at any time by removing the extension.

---

## Permissions Explained

| Permission | Why it's needed |
|---|---|
| `activeTab` | Read the current page's content to build the typing overlay |
| `scripting` | Inject the typing overlay into the page |
| `storage` | Save your preferences locally |

TypeOver does not request access to all tabs, browsing history, cookies, or any other sensitive APIs.

---

## Third-Party Services

TypeOver does not integrate with any third-party services. The optional "Buy Me a Coffee" link in the popup opens an external page in a new tab — no data is passed to it automatically.

---

## Changes to This Policy

If this policy changes materially, the updated version will be published at this URL with a new "Last updated" date.

---

## Contact

Questions? Open an issue at [github.com/Rauded/typeover-extension](https://github.com/Rauded/typeover-extension) or email **rafajel999@gmail.com**.

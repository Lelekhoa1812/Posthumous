# Malicious parser fixtures

These files are small on purpose. The total committed size stays under 200 KB.

- `not-a-photo.png` — the name says PNG. The bytes start with `%PDF`. The extension is a lie.
- `truncated.pdf` — a PDF header with no trailer and no `%%EOF`.
- `scripted-note.html` — HTML with script tags. The scripts do nothing. A parser must not run them.
- `nested-attachment.eml` — a message with a nested `message/rfc822` part and a base64 attachment.
- Zip bomb — not committed. `buildZipBomb()` in `src/malicious.ts` builds a small high-ratio zip in memory during tests.
- Oversized text — not committed. `oversizedText()` returns a long string in memory during tests.

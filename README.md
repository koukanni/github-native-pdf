# github-native-pdf

A userscript that opens GitHub PDFs in your browser's native PDF viewer instead of GitHub's slow preview. Works with private repos and Git LFS.

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/). On Chrome/Edge, also turn on **Allow User Scripts** in the extension's details page.
2. **[Click here to install](https://raw.githubusercontent.com/koukanni/github-native-pdf/main/github-native-pdf.user.js)**, then confirm in Tampermonkey. Updates are installed automatically.

## Usage

- **Click** a `.pdf` link → opens in a new tab.
- **Alt + click** → GitHub's original preview.
- On a PDF page, use the **📄 Open PDF in browser** button (bottom-right).

Hovering a link prefetches it, and the last 5 PDFs are cached. Adjust `HOVER_PREFETCH_DELAY_MS` and `CACHE_MAX_ENTRIES` at the top of the script.

## Limitations

- The whole file downloads before it appears, so very large PDFs are slow.
- The PDF tab depends on the GitHub tab that opened it: after that tab is closed, reloading the PDF fails.

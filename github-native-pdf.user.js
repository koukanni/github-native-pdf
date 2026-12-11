// ==UserScript==
// @name         GitHub Native PDF
// @namespace    https://github.com/koukanni/github-native-pdf
// @homepageURL  https://github.com/koukanni/github-native-pdf
// @supportURL   https://github.com/koukanni/github-native-pdf/issues
// @downloadURL  https://raw.githubusercontent.com/koukanni/github-native-pdf/main/github-native-pdf.user.js
// @updateURL    https://raw.githubusercontent.com/koukanni/github-native-pdf/main/github-native-pdf.user.js
// @version      1.2.0
// @license      MIT
// @description  Open GitHub PDFs in the browser's built-in PDF viewer in a new tab (Alt+click keeps GitHub's default behavior)
// @match        https://github.com/*
// @grant        GM_xmlhttpRequest
// @connect      github.com
// @connect      raw.githubusercontent.com
// @connect      media.githubusercontent.com
// @run-at       document-start
// ==/UserScript==

(function () {
  'use strict';

  const HOVER_PREFETCH_DELAY_MS = 200;
  const CACHE_MAX_ENTRIES = 5;

  // /owner/repo/blob/<ref>/<path>.pdf
  const BLOB_PDF_RE = /^\/([^/]+)\/([^/]+)\/blob\/(.+\.pdf)$/i;

  function toRawUrl(pathname) {
    const m = pathname.match(BLOB_PDF_RE);
    if (!m) return null;
    // Redirects with session cookies to raw/media (supports private repos & LFS)
    return `https://github.com/${m[1]}/${m[2]}/raw/${m[3]}`;
  }

  function rawUrlFromLink(el) {
    const a = el instanceof Element ? el.closest('a[href]') : null;
    if (!a) return null;
    try {
      const u = new URL(a.href, location.href);
      return u.origin === location.origin ? toRawUrl(u.pathname) : null;
    } catch {
      return null;
    }
  }

  function fileNameOf(rawUrl) {
    try {
      return decodeURIComponent(rawUrl.split('/').pop());
    } catch {
      return 'document.pdf';
    }
  }

  function formatMB(bytes) {
    return (bytes / 1048576).toFixed(1) + ' MB';
  }

  // LRU cache: rawUrl -> { promise, loaded, total, listeners }
  const cache = new Map();

  function fetchPdf(rawUrl) {
    const hit = cache.get(rawUrl);
    if (hit) {
      cache.delete(rawUrl);
      cache.set(rawUrl, hit);
      return hit;
    }

    const entry = { loaded: 0, total: 0, listeners: new Set() };
    entry.promise = new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url: rawUrl,
        responseType: 'blob',
        onprogress(e) {
          entry.loaded = e.loaded;
          entry.total = e.lengthComputable ? e.total : 0;
          entry.listeners.forEach((fn) => fn(entry));
        },
        onload(res) {
          if (res.status < 200 || res.status >= 300) {
            reject(new Error(`Download failed (HTTP ${res.status})`));
            return;
          }
          resolve(new File([res.response], fileNameOf(rawUrl), { type: 'application/pdf' }));
        },
        onerror() {
          reject(new Error('Download failed (network error)'));
        },
      });
    });
    entry.promise.catch(() => cache.delete(rawUrl));

    cache.set(rawUrl, entry);
    while (cache.size > CACHE_MAX_ENTRIES) {
      cache.delete(cache.keys().next().value);
    }
    return entry;
  }

  const VIEWER_HTML = (name) => `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>${name.replace(/</g, '<')}</title>
<style>
  html, body { margin: 0; height: 100%; background: #525659; }
  #status { position: fixed; inset: 0; display: grid; place-items: center;
            font: 14px system-ui; color: #ccc; }
  iframe { position: fixed; inset: 0; width: 100%; height: 100%; border: 0; }
</style></head>
<body><div id="status">Loading…</div></body></html>`;

  function openPdf(rawUrl) {
    // Open synchronously in user gesture to avoid popup blocker
    const tab = window.open('', '_blank');
    const name = fileNameOf(rawUrl);

    if (!tab) {
      location.href = rawUrl;
      return;
    }

    tab.document.open();
    tab.document.write(VIEWER_HTML(name));
    tab.document.close();
    const status = tab.document.getElementById('status');

    const entry = fetchPdf(rawUrl);
    const showProgress = (e) => {
      status.textContent = e.total
        ? `Loading ${name}… ${Math.floor((e.loaded / e.total) * 100)}% (${formatMB(e.loaded)} / ${formatMB(e.total)})`
        : `Loading ${name}… ${formatMB(e.loaded)}`;
    };
    showProgress(entry);
    entry.listeners.add(showProgress);

    entry.promise
      .then((file) => {
        entry.listeners.delete(showProgress);
        if (tab.closed) return;
        // Navigate directly; about:blank inherits GitHub's CSP which blocks blob: iframes
        tab.location.href = URL.createObjectURL(file);
      })
      .catch((err) => {
        entry.listeners.delete(showProgress);
        if (tab.closed) return;
        status.textContent = `${err.message}, falling back to the GitHub raw link…`;
        tab.location.href = rawUrl;
      });
  }

  window.addEventListener(
    'click',
    (e) => {
      if (e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const raw = rawUrlFromLink(e.target);
      if (!raw) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      openPdf(raw);
    },
    true
  );

  let hoverTimer = null;
  let hoverRaw = null;

  window.addEventListener(
    'mouseover',
    (e) => {
      const raw = rawUrlFromLink(e.target);
      if (raw === hoverRaw) return;
      clearTimeout(hoverTimer);
      hoverRaw = raw;
      if (raw) hoverTimer = setTimeout(() => fetchPdf(raw), HOVER_PREFETCH_DELAY_MS);
    },
    true
  );

  const BTN_ID = 'gh-pdf-viewer-btn';

  function syncButton() {
    const raw = toRawUrl(location.pathname);
    let btn = document.getElementById(BTN_ID);
    if (!raw) {
      if (btn) btn.remove();
      return;
    }
    if (!document.body) return;
    fetchPdf(raw);
    if (!btn) {
      btn = document.createElement('button');
      btn.id = BTN_ID;
      btn.textContent = '📄 Open PDF in browser';
      Object.assign(btn.style, {
        position: 'fixed',
        right: '20px',
        bottom: '20px',
        zIndex: 9999,
        padding: '10px 16px',
        border: 'none',
        borderRadius: '8px',
        background: '#1f6feb',
        color: '#fff',
        font: '600 14px system-ui',
        cursor: 'pointer',
        boxShadow: '0 4px 12px rgba(0,0,0,.25)',
      });
      document.body.appendChild(btn);
    }
    btn.onclick = () => openPdf(toRawUrl(location.pathname));
  }

  // SPA navigation: react to Turbo, popstate, and React router <title> updates
  let lastPath = null;
  function onNavigate() {
    if (location.pathname === lastPath && document.getElementById(BTN_ID)) return;
    lastPath = location.pathname;
    syncButton();
  }

  document.addEventListener('turbo:load', onNavigate);
  window.addEventListener('popstate', onNavigate);

  function watchTitle() {
    new MutationObserver(onNavigate).observe(document.head, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    onNavigate();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', watchTitle, { once: true });
  } else {
    watchTitle();
  }
})();

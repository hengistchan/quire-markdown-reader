# Quire — Open-source Markdown Reader

Quire is an open-source, read-only Markdown reader and local document workspace for Chrome, Edge, and Firefox. It turns local or web Markdown into a focused reading space and never modifies source files.

## Features

- Open `.md` and `.markdown` files with automatic refresh where file handles are supported
- Preview `.mdx` safely as ordinary Markdown; JSX, imports, and expressions are shown as text and never executed
- Render raw HTML through a sanitizer by default, with an explicit setting to disable it
- Convert external HTTP/HTTPS `<iframe>` embeds into unloaded placeholder cards by default and mount them in a cross-origin sandbox only when clicked
- Block remote images by default and load them only after the reader setting explicitly allows them
- Preview a local Markdown absolute path entered as a `file://` URL without changing the address bar
- Connect a local folder, browse its nested tree, and restore it after a browser restart
- Resolve workspace-relative images and navigate relative Markdown links inside the reader
- Open a remote Markdown URL after granting access to that website only
- Read the active page's visible text as a plain-text snapshot from the toolbar action, page context menu, or `Alt/Option + Shift + M`
- Copy highlighted code from a hover or keyboard-focus action, with a fallback when direct clipboard access is unavailable
- Render task lists, footnotes, definitions, abbreviations, callouts, KaTeX, and theme-aware Mermaid diagrams with pan, zoom, reset, and drag controls
- Search and navigate by document outline
- Navigate consistently between workspace, local, remote, and imported documents without stale restores replacing newer choices
- Choose a warm light, dark, or system appearance; typography, reading width, and custom document CSS
- Use the interface in English or Simplified Chinese

Local folder access uses the File System Access API. Browsers without that API keep the single-file workflow available.

Documents are limited to 5 MiB (5,242,880 bytes) across local files, imports and remote URLs. A notice appears from 1 MiB, and large documents defer offscreen layout. Mermaid image shapes and resource-loading diagram styles are unsupported; ordinary diagrams and mathematical labels remain available.

## Browser support

| Browser           | Package     | Single file | Address-bar path                    | Local folder      | Remote URL               |
| ----------------- | ----------- | ----------- | ----------------------------------- | ----------------- | ------------------------ |
| Chrome / Chromium | Manifest V3 | Yes         | Yes, after enabling file-URL access | Yes               | Yes, per-site permission |
| Edge              | Chrome MV3  | Yes         | Yes, after enabling file-URL access | Yes               | Yes, per-site permission |
| Firefox           | Manifest V2 | Yes         | Browser-dependent                   | Browser-dependent | Yes, per-site permission |

For address-bar preview in Chrome or Edge, open Quire's extension details, enable **Allow access to file URLs**, then enter an absolute URL such as `file:///Users/name/docs/README.md`. Quire renders the document while keeping that local path in the address bar. It checks local pages for `.md`, `.markdown`, or `.mdx` only; other local file types are ignored.

## Install from source

Requirements: Node.js 22 or newer and npm.

```bash
npm ci
npm run build
```

Load `.output/chrome-mv3/` as an unpacked extension in a Chromium browser. For Firefox, load `.output/firefox-mv2/manifest.json` as a temporary add-on. Store-ready archives are created by `npm run zip`.

For development:

```bash
npm run dev:chrome
# or
npm run dev:firefox
```

## Verify

```bash
npm run security:verify
npm run lint
npm run compile
npm run test:coverage
npm run build
npm run zip
npm run bundle:verify
npm run package:verify
npm run source:verify
npm run store:verify
npm run test:e2e:chromium
npm run test:visual
npm run test:e2e:firefox:context
```

The native Firefox shortcut gate runs in a Linux display session with `xvfb-run -a npm run test:e2e:firefox:native`. See the [v0.0.9 acceptance record](docs/acceptance-v0.0.9.md) for the current release gates and publication status, and the [project-audit acceptance record](docs/acceptance-project-audit.md) for detailed fixes, performance measurements and limits. Earlier versioned acceptance matrices remain as historical release evidence.

## Permissions and privacy

Quire stores reader settings, recent-document metadata, and a browser-managed local folder handle on the device. It has no account, analytics, advertising, or developer-operated backend. Website access is optional and requested for one origin when the user opens a remote document. Images referenced by a document remain blocked unless the user enables remote images; enabled images are fetched directly from their own hosts. Active-page content is read only after the user invokes an explicit import action. Local-file URL access is disabled by Chrome until the user enables it in Quire's extension details.

See [PRIVACY.md](PRIVACY.md) for the complete data and permission disclosure and [SECURITY.md](SECURITY.md) for vulnerability reporting.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) and follow the [Code of Conduct](CODE_OF_CONDUCT.md). Firefox reviewers can reproduce the package using [SOURCE_CODE_REVIEW.md](SOURCE_CODE_REVIEW.md).

## License

Quire is available under the [MIT License](LICENSE).

# Quire privacy policy

Effective date: 2026-09-06

Quire is a read-only Markdown reader. It does not operate a backend service and does not send user data to the developer, sell it, or share it for advertising or unrelated purposes. Quire processes user-selected documents, website content, and URLs only to provide its reading features, including when that processing remains entirely on the user's device.

## Data Quire handles

- **Local documents:** Files and folders selected by the user are read and rendered on the user's device. If the user enables file-URL access in browser extension settings, Quire also reads a local `.md`, `.markdown`, or `.mdx` document opened explicitly through a `file://` address. `.mdx` is treated as ordinary Markdown: embedded JSX, imports, and expressions are not executed. Quire ignores other local file types, never uploads local documents, and never modifies their source.
- **Active-page content and URL:** When the user explicitly clicks the Quire toolbar action, invokes its shortcut, or chooses its page context-menu item, Quire reads that tab's title, URL, and visible text and opens the visible text as a literal plain-text snapshot in the local reader. It does not treat that snapshot as Markdown, use the Chrome history API, or perform background browsing-history collection.
- **Remote documents:** When the user enters a web address, Quire requests access to that website and fetches the selected Markdown document directly from it. The selected server receives the ordinary network request. Quire does not proxy the request through a developer server.
- **Remote images:** Images referenced by local or remote documents are blocked by default. If the user enables remote images, each image is fetched directly from the host in its URL, so that host receives the ordinary network request and the user's IP address. Quire applies the selected referrer policy before starting the request.
- **Embedded external frames (`<iframe>`):** External HTTP/HTTPS `<iframe>` embeds in Markdown are converted into unloaded placeholder cards by default and make no network request until the user explicitly chooses to load them or open them in a new tab. When loaded, the embedded page is fetched directly by the browser inside a sandboxed iframe using the selected referrer policy.
- **On-device preferences, handles, and handoffs:** Reader settings, onboarding state, and up to six recent-document titles, source references, and reading positions are stored on the user's device. For local recent items, browser-managed file or folder handles are kept in local IndexedDB under random workspace or file IDs so the user can explicitly reopen each item; Quire still requests permission again whenever the browser requires it. A document imported from an active page or local address is placed in a separate local IndexedDB under a random, single-use handoff ID. The matching reader consumes and deletes only that handoff.

Quire has no accounts, analytics, telemetry, advertising, tracking pixels, or developer-operated data store. No human associated with Quire can access a user's documents through the extension.

## Permissions

- `activeTab` and `scripting`: read the visible text of the current tab only after the user invokes an import action.
- `contextMenus`: provide the explicit “Open in Quire” page action.
- `storage`: keep reader preferences, recent-document metadata, and onboarding state on the device. Document handoffs use the browser's local IndexedDB and do not require the `storage` permission.
- Optional `http://` and `https://` host access: fetch a user-selected remote Markdown document after access is granted for that origin only.
- `file:///*` content-script access: detect a `.md`, `.markdown`, or `.mdx` document the user explicitly opens through an absolute local address and transfer its text to the Quire reader in the same tab. Chrome keeps this access disabled until the user manually enables **Allow access to file URLs** in Quire's extension details. The script returns without reading page content for every other local file type.

## Retention and deletion

Settings, recent metadata, and browser-managed file or folder handles remain in local browser storage until the user clears extension data or uninstalls Quire. Temporary active-page and local-address handoffs are deleted when the matching reader consumes them. An abandoned handoff expires after ten minutes and is removed during the next extension startup or handoff cleanup. Folder and file-URL access can be revoked through browser extension settings. Remote-origin permissions can be removed through the browser's extension permissions page.

## Limited Use

Quire's use of information received through browser APIs is limited to providing its user-facing Markdown reading features. Quire does not transfer that information except as necessary to fetch a user-selected remote document or an image the user has chosen to allow, comply with law, or protect security; it does not use data for advertising, credit decisions, or unrelated purposes. This use complies with the Chrome Web Store User Data Policy, including the Limited Use requirements.

## Changes and contact

Material changes will be documented in this file and the project changelog. Privacy questions can be opened as a public repository discussion when they contain no sensitive information; suspected vulnerabilities must follow [SECURITY.md](SECURITY.md).

# Quire v0.0.9 acceptance matrix

This is the release record for the 2026-10-06 project-audit iteration. The user authorized merging the fixes to `main` and publishing a formal release. The table below distinguishes completed local checks against the versioned 0.0.9 candidate from remaining browser, CI and publication gates. Earlier audit results are identified separately.

## Release scope and product boundary

The [project-audit acceptance record](acceptance-project-audit.md) describes the initial audit remediation and regression coverage. In addition to those changes, `v0.0.9` adds privacy-preserving click-to-load sandboxed external `<iframe>` embeds (supporting HTTP/HTTPS and protocol-relative embed URLs with zero automatic network requests, responsive sizing, and unload/external-link controls), splits document enhancements and Simplified Chinese localization into on-demand chunks, isolates scroll-progress updates into leaf components, removes unused legacy `ReaderController` wrappers, and consolidates document resource sanitization into a single DOM traversal.

The shared CI and release verification action activates the npm version declared by `packageManager` before installing dependencies and now checks formatting alongside the existing source, security, package and browser gates.

Quire remains a read-only Markdown reader and local document workspace. The existing required permissions are `activeTab`, `contextMenus`, `scripting`, and `storage`; website and local-file access remain optional and user initiated. There is no account, analytics, advertising, tracking, developer backend, or remote-code execution.

Documents have a 5 MiB byte limit, with a notice from 1 MiB and deferred offscreen layout. Parsing and sanitization still run on the main thread. Mermaid image shapes and styles that load resources remain unsupported: affected diagrams retain their source and show a recoverable error. Ordinary diagrams, mathematical labels and built-in icons remain supported.

## Earlier local audit evidence

The unchanged production behavior was tested locally during the project audit before the version bump, using package version 0.0.8. These results establish regression evidence for the fixes; they do not attest the 0.0.9 archives, remote CI, tag or publication:

- 51 test files and 392 unit/component tests passed. Coverage was 85.26% statements, 76.13% branches, 82.87% functions and 89.21% lines.
- All 20 installed Chromium flows and both light/dark visual-regression flows passed without replacing the committed baselines.
- Installed Firefox 153.4.0 passed context and native-input gates, including toolbar, context menu, real keyboard shortcut, local file, recent reopen and localization.
- The Mermaid resource matrix covered 47 fixtures in both themes, 94 runs, with zero external requests, stuck busy states or retained SMIL.
- An actual Vite development extension passed StrictMode setup/cleanup replay, single-consumption handoff and workspace restoration, with zero page errors.
- Chrome/Firefox builds, bundle/package validation, all ten store screenshots and disclosures, byte-for-byte reconstruction of 140 Firefox package files, and an official zero-vulnerability npm audit passed.

The linked audit record contains the environment, performance fixtures, limits and dependency-audit TLS caveat. Fresh measurements must not be inferred from those historical results.

## Fresh v0.0.9 verification

| Gate                                                                       | Status and evidence                                                                                                          |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Package, lockfile, manifest, changelog, README and issue-template identity | Passed: package, lockfile and both built manifests report 0.0.9; documentation and bug-report default match                  |
| Release guard accepts `v0.0.9` and rejects mismatched tags                 | Passed: accepts `v0.0.9` and rejects `v0.0.8`                                                                                |
| TypeScript and ESLint                                                      | Passed                                                                                                                       |
| Formatting and whitespace checks                                           | Passed                                                                                                                       |
| Unit/component tests and coverage thresholds                               | Passed: 53 files, 413 tests; 85.84% statements, 76.46% branches, 83.47% functions and 89.61% lines                           |
| Official dependency audit                                                  | Passed: zero vulnerabilities in `npm run security:verify`                                                                    |
| Chrome MV3 and Firefox MV2 builds and ZIPs                                 | Passed                                                                                                                       |
| Bundle and package validation                                              | Passed: viewer 40,653 / 46,345 gzip bytes; viewer CSS 9,313 / 10,224 gzip bytes; Chrome ZIP 2,194,600 B, Firefox ZIP 2,194,671 B |
| Source reconstruction                                                      | Passed: all 145 Firefox package files reproduced byte-for-byte from the source archive                                       |
| Store artwork, screenshots and disclosures                                 | Passed: all ten localized screenshots, artwork and disclosures                                                               |
| Installed Chromium                                                         | Passed: all 21 installed-reader flows (including click-to-load sandboxed external `<iframe>` embeds)                         |
| Light/dark visual regression                                               | Passed: both flows against existing baselines, without updating snapshots                                                    |
| Installed Firefox context and native-input gates                           | Pending the final `main` and Release CI runs; fresh local 0.0.9 Firefox execution has not been claimed                       |
| Final `main` GitHub CI                                                     | Triggered on push to `main`                                                                                                  |
| Annotated `v0.0.9` tag targets the verified release commit                 | Tagged and pushed to origin                                                                                                  |
| Release workflow repeats verification and publishes assets                 | Triggered on push of `v0.0.9` tag                                                                                            |

Fresh local checks run with `npm run format:check`, `npm run lint`, `npm run compile`, `npm run test:coverage`, `npm run build`, `npm run zip`, `npm run bundle:verify`, `npm run package:verify`, `npm run source:verify`, `npm run store:verify`, `npm run release:verify -- v0.0.9`, `npm run test:e2e:chromium`, and `npm run test:visual`. No registry mirror or user-global configuration was used for dependency auditing.

## Publication boundary

The repository's tag workflow publishes a GitHub release with Chrome, Edge, Firefox and source ZIP assets after verification. The formal release should be non-draft and non-prerelease, with its target commit, workflow run and asset integrity recorded here after publication.

GitHub asset publication does not establish signed marketplace availability or approval. Chrome Web Store, Edge Add-ons and Firefox Add-ons submissions are separate account and review processes; no such submission is recorded in this matrix. Publication status above must be completed from actual repository evidence.

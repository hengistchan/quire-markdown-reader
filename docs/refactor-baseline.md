# Architecture refactor baseline

Recorded on 2026-08-06 from `release/0.0.5` before the architecture migration.

## Verification baseline

| Check             | Result                            |
| ----------------- | --------------------------------- |
| `npm run compile` | Passed                            |
| `npm test`        | 18 files, 126 tests passed        |
| `npm run build`   | Chrome MV3 and Firefox MV2 passed |

## Source baseline

| File                                          | Lines |
| --------------------------------------------- | ----: |
| `src/entrypoints/viewer/App.tsx`              | 1,093 |
| `src/entrypoints/viewer/components/index.tsx` |   223 |
| `src/entrypoints/viewer/style.css`            |   365 |
| `src/entrypoints/viewer/App.test.tsx`         |   465 |

## Chrome production bundle baseline

The gzip values use `gzip -c` and therefore include a small gzip header. They are intended for relative regression checks.

| Artifact                 | Raw bytes | Gzip bytes |
| ------------------------ | --------: | ---------: |
| Viewer entry             |    85,295 |     27,615 |
| React vendor             |   192,500 |     60,299 |
| Markdown vendor          |   176,744 |     63,964 |
| KaTeX vendor             |   539,103 |    154,115 |
| Highlight vendor         |   162,525 |     53,836 |
| Icons vendor             |     4,835 |      2,001 |
| Viewer CSS               |    30,911 |      7,077 |
| Chrome output directory  | 5,640 KiB |        n/a |
| Firefox output directory | 5,624 KiB |        n/a |

## Initial performance guardrails

- A local refresh with unchanged `lastModified` and `size` must not call `File.text()`.
- Browser back/forward traversal must not add a new history entry.
- Switching away from a document source must dispose its object URLs and pending work.
- A primary bundle may not grow by more than 15% without an explanation.
- The packaged extension may not grow by more than 10% without an explanation.

The initial baseline above predates installed-reader performance fixtures. Current reproducible document and workspace guardrails are recorded in [project-audit acceptance](acceptance-project-audit.md).

## Navigation v2 baseline

Recorded on 2026-08-08 after the Navigation v2 architecture closeout.

The viewer entry is 107,571 raw bytes and 33,747 gzip bytes. The intentional increase from the pre-migration baseline contains the unified Workspace, Local, Remote, and Imported history restoration paths, explicit permission-recovery states, and the feature-controller composition boundary. Vendor, stylesheet, and packaged-extension budgets remain anchored to the pre-migration measurements above.

At that iteration the CI budget used 33,747 bytes as the viewer baseline. This is a historical measurement, not the current budget.

## Current audit guardrails, 2026-10-06

The executable budget in `scripts/verify-bundle-budget.mjs` uses a 40,300-byte gzip viewer baseline, with the existing 15% allowance (46,345 bytes). The audit fixes retain that viewer budget and the existing vendor and 10% archive budgets.

The stylesheet baseline is intentionally updated from 7,500 to 8,890 gzip bytes. The change adds responsive and scrollable overlays, readable settings, welcome actions, filter feedback, sidebar close controls and offscreen large-document layout. The same 15% growth guard continues to apply to this new stylesheet baseline; no coverage thresholds are lowered.

Near-limit prose, dense short paragraphs, code blocks, diagrams, images and a 5,000-file workspace now have installed-reader regression fixtures. Their timing definitions, measured results and limitations are in the current acceptance record rather than the pre-migration table.

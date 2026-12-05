# Side Panel / Control Center (`src/ui/sidepanel/`)

> **Status (`2026-12-05`, commit `63071b85`):** Compact Chrome Extension Side Panel (`sidepanel.html`) docked beside Google Flow (`flow.google.com` / `labs.google/fx/*`) in `flowgraph-extension` (`v0.1.4`).

The Side Panel is intentionally a lightweight **connection health, account/credit status, and project launcher** — the full React Flow node canvas does **not** live here and launches in a dedicated Studio window (`studio.html`).

---

## Responsibilities & UI Screens ([`Sidepanel.tsx`](Sidepanel.tsx))

1. **Connecting (`data-screen="connecting"`)**: Initial Flow tab and Google session discovery state.
2. **Welcome (`data-screen="welcome"`)**: Disconnected / signed-out state featuring the **Cinematic Poster Fade** hero artwork (`./sidepanel-hero.jpg` / `./sidepanel-hero-light.jpg`), pipeline badges (`Keyframe → Veo 3.1 → Master`), dismissible connection/runtime alerts, and **Mở Google Flow** CTA.
3. **Projects (`data-screen="projects"`)**:
   - **Ambient Cover Header**: Softly renders the active project's thumbnail behind the header scrim when connected, paired with an LRU-bounded object URL cache (`MAX_THUMBNAIL_BLOBS = 40`, revoked automatically on `pagehide`).
   - **Account & Credits Pill**: Shows connected account email/status, live credit balance formatted in `vi-VN`, and credit reset tooltip (`formatCreditsResetLabel`).
   - **Project Management**: Search by title or UUID, sort (`Mới nhất` / `Cũ nhất` / `Tên A–Z`), active project Ambient Cover Card (`Đang chọn` + `Mở Studio`), instant one-click **Tạo mới** (`handleInstantCreateAndOpen`), `CreateProjectDialog` modal, and project UUID copy button (`CopyButton`).
   - **Quick Utilities**: Theme switcher (`toggleSidepanelTheme`, synced bidirectionally with Studio via `THEME_SETTINGS_STORAGE_KEY`), manual refresh, **Mở Studio**, **Trang Flow**, and **Tệp đã tải** (`chrome.downloads.showDefaultFolder`).

---

## Module Breakdown

| File | Responsibility |
|---|---|
| [`main.tsx`](main.tsx) | React entrypoint mounting `<Sidepanel />` and loading `sidepanel.css` + `workspace-polish.css`. |
| [`Sidepanel.tsx`](Sidepanel.tsx) | `Sidepanel`, `SidepanelView`, `CreateProjectDialog`, `CopyButton`, theme sync, and LRU thumbnail blob cache. |
| [`controller.ts`](controller.ts) | `createSidepanelController` managing `healthCheck`, `listProjects`, `selectProject` (bounded 8 × 250 ms confirmation poll against the live Flow tab), `createProject`, `addCustomProject` (`extractProjectId` for raw UUID or `flow.google.com` / `labs.google/fx/...` URLs), account-switch cache invalidation, and runtime event ingestion. |
| [`lifecycle.ts`](lifecycle.ts) | `bindSidepanel` wiring `chrome.runtime.onMessage` (`FLOWGRAPH_EVENT` flow-state & runtime events), `window` `storage` sync for run history, and a `60,000` ms fallback health poll. |
| [`navigation.ts`](navigation.ts) | Deduplicated `openStudio(projectId, title)` (focuses existing Studio popup/tab or opens a `1440×920` popup window and syncs `flowgraph.activeProject`), `studioIsOpen()`, and `openFlow()`. |
| [`state.ts`](state.ts) | `creditsView()`, `runStatusText()`, and project-scoped `readLastRun()` over `flowgraph.runHistory.v1` / legacy `flowgraph.runHistory`. |
| [`runtimeEventLog.ts`](runtimeEventLog.ts) | Formats `node:status`, `node:result`, `run:state`, and `run:error` bridge events into concise Vietnamese status lines (rolling 20-entry buffer) and triggers history refresh on terminal states (`shouldRefreshLastRun`). |
| [`sidepanel.css`](sidepanel.css), [`workspace-polish.css`](workspace-polish.css) | Sidepanel layout, Cinematic Poster Fade, Ambient Cover Card, soft borders, and light/dark themes. |

---

## Safety & Fail-Closed Guarantees

- **Active-run project lock**: Project selection and creation stay disabled while `state.running` is true (`projectLocked = state.running || state.selecting || opening || creating`).
- **Account isolation**: Switching or signing out of a Google account increments `revision` / `accountRevision`, clears stale project lists immediately, and never unions projects across accounts. Provider list failures fail closed rather than substituting unscoped cached data.
- **No secret exposure**: Raw OAuth tokens, cookies, and reCAPTCHA payloads never enter sidepanel state; `toggleSidepanelTheme()` explicitly deletes any stray `aiApiKey` field before writing shared UI theme settings.

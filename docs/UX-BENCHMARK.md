# Global UX Benchmark vs. Timesheets (strict)

Date: 2026-12-22. App version: commit 245c545 (0.1.0).
Method: (1) external standards and market research, (2) measured audit of our running app, (3) item-by-item comparison. Nothing here is softened: where we fail, it says FAIL.

## 0. Method and honesty limits
**Measured (reproducible):** the app was run on a throwaway profile with ~100 realistic entries (then 1,100 for performance) at 1200x800, 100% DPI. A script drove the real UI through the Chrome DevTools protocol and computed, for all 8 pages in both themes: text contrast (WCAG alpha-blended), placeholder contrast, control-boundary contrast, click-target sizes, accessible names, ARIA structure, tab order and focus indicators, modal focus behaviour, reflow at 1200/900/640/400/320 px, render timings and memory. Raw data: `audit.json` (scratch).

**Not done, and it matters:** no screen-reader session (NVDA/Narrator), no usability test with real people, no competitor app installed and used by me. Competitor facts come from the vendors' own pages and help centres as surfaced by web search, so they are marketing-grade evidence and may be outdated. Contrast ratios are my own computation, within rounding of the W3C formula.

**Sources**
- Nielsen Norman Group, [10 Usability Heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/)
- W3C, [WCAG 2.2](https://www.w3.org/TR/WCAG22/) and [What's new in WCAG 2.2](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/)
- Microsoft, [Windows app design](https://learn.microsoft.com/windows/apps/design) and [accessibility](https://learn.microsoft.com/windows/apps/accessibility)
- Toggl Track: [desktop app](https://toggl.com/track/toggl-desktop/), [Windows](https://toggl.com/track/time-tracking-windows/), [timesheet view](https://docs.toggl.com/using-the-timesheet-view), [calendar view](https://toggl.com/blog/calendar-view-feature)
- Clockify: [idle detection and reminders](https://clockify.me/help/time-tracking/idle-detection-reminders), [auto tracker](https://clockify.me/features/auto-tracker), [Windows app](https://clockify.me/help/apps/windows-desktop-app)
- Harvest: [time tracking](https://www.getharvest.com/features/time-tracking-software), [calendar timesheets](https://www.getharvest.com/features/calendar-timesheets), [desktop](https://www.getharvest.com/time-tracking/time-tracking-app-for-desktop)

## 1. Accessibility: WCAG 2.2 audit (measured)
| Criterion | Level | Result | Evidence |
|---|---|---|---|
| 3.1.1 Language of page | A | **FAIL** | `<html>` has no `lang` attribute |
| 2.4.1 Bypass blocks | A | **FAIL** | No skip link; 10 navigation buttons precede `<main>` in tab order |
| 4.1.2 Name, role, value | A | **FAIL** | 78 list rows are `role="button"` containing real `<button>`s (nested interactive). Assistive tech treats a button's children as presentational, so the Star/Edit/Delete actions are likely unreachable by screen reader |
| 1.3.1 / 2.4.6 Headings | A/AA | **FAIL (minor)** | 0 `<h1>` on every page; page titles are `<h2>` |
| 1.4.3 Contrast (text) | AA | **PARTIAL** | All normal text passes except weekend column headers on Week: 3.12:1 dark, 2.40:1 light (needs 4.5) |
| 1.4.3 Contrast (placeholders) | AA | **FAIL** | Placeholder text 4.35:1 dark, 3.30:1 light |
| 1.4.11 Non-text contrast | AA | **FAIL** | 32 control types fail in each theme: input/select/button/chip borders are 1.34-1.46:1 (dark) and 1.26-1.37:1 (light); needs 3:1 |
| 1.4.10 Reflow (320 px) | AA | **FAIL** | At 320 px: Today +56 px, Insights +67 px, Settings +27 px, Entries +2 px horizontal overflow. Passes at 400 px and above |
| 2.4.3 Focus order (dialogs) | A | **FAIL** | Modals have `aria-modal` but no focus trap: Tab leaves the dialog into the page behind (observed in the first-run dialog); focus is not restored to the trigger on close |
| 2.4.7 Focus visible | AA | **PASS (1 unverified)** | 38 of 40 tab stops show a computed indicator; the 2 without are sub-segments of native time inputs, not visually verified |
| 2.5.8 Target size (24 px) | AA | **PASS with caveat** | All buttons >= 30 px high. Native checkboxes are 16x16 (the adjacent label extends the click area, which I count as acceptable, but strictly the control itself is below 24) |
| 4.1.2 Names for icon buttons | A | **PASS (weak)** | Star/Edit/Delete/Close have `title`/`aria-label`; Star uses `title` only (works as fallback, not best practice) |
| 3.3.1 Error identification | A | **PARTIAL** | Errors render as `role="alert"` text, but inputs lack `aria-invalid`/`aria-describedby` |
| 1.1.1 Non-text content | A | **PASS** | Decorative icons `aria-hidden`; chart/timeline have `role="img"` + label |
| 4.1.3 Status messages | AA | **PASS** | Toasts use `aria-live="polite"` |
| 2.3.3 / motion | AAA | **PASS** | `prefers-reduced-motion` disables animations |
| Min text size | (guidance) | **WEAK** | Sizes 11px, 11.5px, 11.67px used for hints and timestamps |

Net: **not WCAG 2.2 AA conformant today** (4 Level-A failures, 4 Level-AA failures). Most are cheap to fix; none is architectural.

## 2. Nielsen's 10 heuristics (my assessment, evidence-based, 1 = poor, 5 = excellent)
| # | Heuristic | Score | Evidence for | Evidence against |
|---|---|---|---|---|
| 1 | Visibility of system status | 4 | Toasts on every write; live timer dot; present time refreshes every 30 s; tray menu state; progress bar; coverage tile | Tray icon is static (no running/checked-in state); nothing confirms a reminder was actually delivered; no saving/loading indicator |
| 2 | Match with real world | 3.5 | "Check in / Log it / Impact / Break" are plain | "Coverage", "Present vs Logged" and "Tracked in" are our jargon and are unexplained in the UI |
| 3 | User control and freedom | 3.5 | Undo on delete, Esc closes dialogs, Trash with restore, Reopen day, close-forgotten-day | No undo for check-out or archiving a project; closing an edit dialog discards typed text with no warning |
| 4 | Consistency and standards | 3 | One component set, consistent patterns, Ctrl+K palette is a known convention | Custom-styled controls instead of Windows/Fluent controls; nested-interactive rows and no dialog focus trap break platform conventions; date pickers follow OS locale while text is hard-coded English |
| 5 | Error prevention | 3.5 | Duration parsing with hints; PIN rules; check-out time must follow check-in; delete is undoable | Future dates and absurd durations (e.g. 40h) are accepted; no duplicate-title hint |
| 6 | Recognition over recall | 4 | Project/category/tool autocomplete; last project remembered; keyboard hints under the quick bar; palette lists commands | Shortcuts (`N`, `/`, `Shift+Enter`) are only discoverable from the palette/quick bar, no cheat sheet |
| 7 | Flexibility and efficiency | 3.5 | Log an entry in 3 inputs + Enter; Shift+Enter timer; global Ctrl+Alt+L; tray actions; palette | Global hotkey is fixed (Toggl and Clockify allow custom shortcuts); no "continue last entry"; no inline editing in the Week grid; no bulk edit |
| 8 | Aesthetic and minimalist | 3.5 | Clean, restrained palette, consistent spacing | Today stacks 6-7 blocks (banners, stats, plan, timer, form, timeline, list) before the list; competitors keep the timer screen sparser |
| 9 | Error recovery | 3 | Inline plain-language errors; clear validation text | Many `call(...).then(...)` UI actions have no `.catch`, so failures (e.g. LOCKED, DB error) fail silently with only a console message |
| 10 | Help and documentation | 2.5 | Onboarding dialog, empty-state hints, README | No in-app help, no shortcut reference, no explanation of the hours model |
**Mean: 3.4 / 5.** Strongest: status feedback and recognition. Weakest: help, consistency/standards, error recovery.

## 3. Feature and pattern comparison with market leaders
Legend: Yes / Partial / No. "Unverified" = not found in the sources I read.
| Capability | Toggl Track | Clockify | Harvest | **Ours** | Gap |
|---|---|---|---|---|---|
| One-click / hotkey timer | Yes, global hotkeys | Yes, customisable shortcuts | Yes, hotkey | Yes (button, Shift+Enter, tray, Ctrl+Alt+L opens quick-add, not a start/stop toggle) | Partial: no global start/stop toggle |
| Idle detection | Yes (discard/adjust prompt) | Yes (default 15 min, data stays local) | Yes (desktop app) | **No** | **Major** |
| Reminders | Yes (off by default, set hours/days, only while app runs) | Yes ("working without a timer") | Yes (submit-timesheet) | Yes (5 rule types, weekday-aware, catch-up after sleep) | Parity; we lack Snooze actions |
| Day/week timesheet grid | Yes (task x day, inline) | Yes (list weekly) | Yes (day/week) | Partial (project x day grid, edit via dialog, not inline) | Partial |
| Calendar (time-positioned) view | Yes (drag/resize) | Unverified | Yes | Partial (read-only strip, no drag/resize) | Partial |
| Manual retroactive entry | Yes | Yes | Yes | Yes, plus start-time and past dates | Parity |
| Pomodoro / countdown | Yes | Yes | No | No | Not in scope |
| Auto tracker / activity capture | Listed | Yes | Partial (widget-based) | No (by your decision) | Intentional |
| Integrations (Jira, Slack, calendars...) | 100+ | Yes | Yes | None (by your decision) | Intentional |
| Mobile / multi-device / team | Yes | Yes | Yes | No | Out of scope |
| Offline / local-only data | Not the model | Idle data local only | Cloud | Yes, fully local + PIN | **Advantage** |
| Impact/achievement capture, review reports | Not found | Not found | Not found | Yes (impact field, achievements page, review report) | **Advantage** (unique purpose) |
| Check-in/out day envelope with present vs logged vs coverage | Not found | Not found | Not found | Yes | **Advantage** |
| Dark and light theme | Yes | Yes | Unverified | Yes | Parity |

## 4. Windows platform fit (Microsoft guidance)
Microsoft recommends standard controls because they bring established accessibility semantics and keyboard behaviour, and names keyboard operability as a pillar: every part of an app should be operable by keyboard, with planned tab order.
- Ours: fully custom HTML controls, so each semantic must be hand-built, and several are wrong (section 1).
- Keyboard-only: logging an entry works end to end by keyboard (Tab to field, type, Enter); the Week grid cells are focusable, dialogs close on Esc. Gaps: no dialog trap, nested-interactive rows, native time inputs add 3 tab stops each.
- Notifications: toast delivery needs a Start-menu shortcut with an AppUserModelID; our packaged app sets it and Windows accepted a test toast, but visibility cannot be confirmed programmatically and Focus Assist can hide it.

## 5. Performance and footprint (measured)
| Metric | Result | Verdict |
|---|---|---|
| Cold load of the UI | ~0.96 s (DOMContentLoaded = load) | Good |
| Week page ready | 62 ms | Good |
| Entries page with 1,000 rows (All time) | 560 ms, 20,944 DOM nodes (no virtualisation) | Acceptable up to the 1,000-row cap; would not scale past it |
| JS heap | 12 MB | Good |
| Whole app, 4 Electron processes, working set | ~466 MB (counts shared pages more than once, so an overestimate) | Heavy for a tray utility; my design doc said ~100 MB, which was optimistic |
| Disk: installer / unpacked | 122 MB / 367 MB | Heavy; Tauri would be ~10-20x smaller, at the cost of installing Rust |
| Renderer bundle | 670 KB (single chunk) | Fine locally |

## 6. Ranked defect list and recommendation
**P1: standards failures (small, mostly <1 day total):**
1. Add `lang="en"`; promote page titles to `<h1>`; add a "Skip to content" link.
2. Restructure list rows: remove `role="button"` from the row; make the title the single button/link and keep Star/Edit/Delete as sibling buttons.
3. Dialog focus trap, initial focus, and restore focus to the trigger (Modal component, one place).
4. Contrast: introduce a control-border token >= 3:1 against its surface in both themes; raise placeholder colour to >= 4.5:1; fix weekend headers (don't use opacity for text).
5. Reflow: fix the four overflows at 320 px (fixed-width inputs in the quick bar/settings, chart min-widths).
6. Errors: `aria-invalid` + `aria-describedby`, and a catch-all that turns silent failures into toasts.

**P2: feature parity with the leaders (the real functional gaps):**
7. **Idle detection** (every competitor has it): prompt on return to discard, keep, or log the gap; reuse the existing gap-logging flow.
8. Snooze/"Log now" actions on reminder toasts; tray icon reflecting running/checked-in state.
9. "Continue last entry" and recent-title autocomplete; start/stop toggle hotkey; customisable shortcuts.
10. Inline-editable Week cells; discard-confirm on closing a dirty dialog; undo for check-out and archive.

**P3: polish:** in-app help and shortcut cheat sheet with an explanation of present/logged/coverage; list virtualisation or paging; localisation of strings; reconsider Tauri if footprint matters.

**Verdict.** On the core job (private manual log, check-in/out, impact capture, review reports) we are at or ahead of the market. On accessibility we are not compliant, and on the one functional feature every leader ships, idle detection, we are missing. Neither is hard to close, but until P1 and item 7 are done the honest claim is "good, not yet at global standard".

---

## 7. Remediation of the P1 standards failures (2026-12-22, same day)
Re-ran the identical automated audit on the rebuilt app (8 pages x 2 themes) plus targeted keyboard tests.

| Failure found in section 1 | Before | After | How |
|---|---|---|---|
| 3.1.1 page language | none | `lang="en"` | `index.html` |
| 2.4.1 bypass blocks | no skip link | "Skip to content" link, focuses `<main>` (verified); page `<title>` follows the page | `App.tsx` |
| Headings | 0 `<h1>` | 1 `<h1>` per page | page titles are now `<h1>` |
| 4.1.2 nested interactive rows | 78 | 0 | rows are plain; the title is the single edit `<button>`, Star/Edit/Delete are sibling buttons with names; star keeps `aria-pressed` |
| 2.4.3 dialog focus | Tab escaped, focus not restored | focus moves in, trapped both directions (40x Tab and 40x Shift+Tab never leave), Esc closes, focus returns to the row title button, dialog labelled by its heading | `Modal` in `ui.tsx` |
| 1.4.11 control boundaries | 68 failing (1.3-1.5:1) | 0 | new `--ctl` token (dark #6a7285, light #7f889b), 3.3-3.9:1 |
| 1.4.3 placeholders | 8 failing | 0 | placeholder opacity removed (>= 4.5:1) |
| 1.4.3 weekend headers | 3.12 / 2.40:1 | pass | tint instead of opacity |
| 1.4.10 reflow at 320 px | 4 pages overflow | 0 of 5 tested pages overflow | grids use `min(Npx,100%)`, labels `min-width:0`, quick-log stacks <= 480 px |
| 2.5.8 target size | 16 px checkboxes | all targets >= 24 px (checkbox 24 px, row title 28 px) | CSS |
| Text under 12 px | 11, 11.5, 11.67 px | none | CSS incl. `<small>` |
| 3.3.1 errors | text only | `aria-invalid` + `aria-describedby`, focus moves to the invalid field | `EntryForm` |
| Silent failures (heuristic 9) | console only | an unhandled backend error now raises a toast (verified) | `hooks.ts`, `ToastProvider` |

Automated tally of failing items (text / placeholder / control-boundary / small-target / name / nested): 4 / 8 / 68 / 2 / 2 / 78 before, 0 / 0 / 0 / 0 / 0 / 0 after. Tests: 55 pass, type-check clean.

**Still open / not claimed:**
- No screen-reader session was run; conformance is assessed by automated measurement and keyboard tests only.
- Reflow was tested on Today, Week, Entries, Insights and Settings, not on Achievements, Reviews and Reports.
- Native `<input type="time">` segments (3 tab stops each) were not visually checked for focus indication.
- Search-box/Today auto-focus on load means the skip link is not the very first Tab stop on Today (by design, the quick-log field is focused).
- Performance after the change is within noise of before (Entries 1,000 rows: 637-1,282 ms over 3 runs vs 560 ms; Week page 25-95 ms).
- P2 (idle detection, snooze, continue-last-entry, inline Week cells) is not started.

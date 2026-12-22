# UI / UX Research and Improvement Plan

Date: 2026-12-22. Status: proposal, nothing changed yet.
Method: screenshot audit of all 7 pages (sample data, 1100px and 760px wide) plus a look at how Toggl Track, Harvest and Clockify structure time entry, plus WCAG 2.2.

## 1. What the research says
**Time-tracker patterns (Toggl, Harvest, Clockify)**
- Starting a timer is one action; manual/retroactive entry sits next to it. Daily entry beats reconstructing from memory.
- Two complementary views are standard: a **grid** (rows = project/task, columns = days) for fast hour entry, and a **calendar** (entries placed at clock time, drag/resize) for reviewing and fixing the day. Harvest has day and week views; Toggl has Timesheet grid + Calendar.
- Entries are colour-coded by project everywhere.
- Keep the timer screen uncluttered; extra fields are secondary.
- Caveat: most sources are vendor marketing. I used them for patterns only, not for performance claims.

**Accessibility (WCAG 2.2)**: pointer targets at least 24x24 px (AA); text contrast 4.5:1 and UI-component contrast 3:1; a clearly visible keyboard focus ring (not hidden); never use colour alone for status; dark mode must be designed and checked, not just inverted.

Sources: [Eleken: time tracking app design](https://www.eleken.co/blog-posts/time-tracking-app-design-how-to-make-an-app-that-increases-productivity), [Harvest calendar timesheets](https://www.getharvest.com/features/calendar-timesheets), [Harvest day vs week view](https://getharvest.com/blog/a-different-view-tracking-time-in-the-day-view-or-in-the-week-view-of-the-timesheet), [Toggl timesheet view](https://docs.toggl.com/using-the-timesheet-view), [Toggl calendar view](https://toggl.com/blog/calendar-view-feature), [What's new in WCAG 2.2](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/), [Designing custom focus indicators](https://www.craftcms.com/blog/designing-custom-focus-indicators).

## 2. Audit of the current app (what I saw)
**Functional gaps that hurt UX most**
1. **Insights is empty unless days are checked out.** Entries alone give no averages, so someone who logs but forgets to check out sees dashes everywhere. Charts fall back to nothing (weekday chart was blank in the audit).
2. **Today buries the main action.** The full 7-field form sits above the entry list, taking ~40% of the screen. Logging a quick item needs title + duration, but the form looks heavy.
3. **No quick feedback**: no toast on save/delete/check-in, delete has no undo (soft delete exists but no UI to undo), no loading/empty/error states.
4. **No time-of-day or week view**: no way to see the day as blocks or the week at a glance, or to spot gaps visually. Missing-days banner is text only.
5. **No keyboard flow** beyond Enter-to-save: no shortcuts, no command palette, no focus return after save.

**Visual / layout problems**
6. Native controls break the dark theme: light-style checkboxes, default date pickers with locale format (`22-11-2026`), select arrows.
7. Entries filter bar: the search box is squashed to a few pixels; filter labels are lowercase placeholder words (`project`, `category`).
8. Rows always show Edit and a red X; delete sits right next to Edit (mis-click risk) and the star looks like a decoration, not a button.
9. The 4-tile stat row wraps awkwardly at 760px (Coverage drops to its own row); a sidebar fixed at 190px wastes space on narrow windows.
10. Colour is not used to carry meaning: projects/categories are all the same grey pills; the schema has `color` columns that the UI ignores.
11. Insights charts: plain bars with no values on the weekday chart when empty; no trend over time; no "this week vs last week".
12. Settings is a long flat page: reminders are 5 big cards with raw "ISO weekday" text for workdays; PIN and backup are mixed with preferences.
13. Accessibility: no visible custom focus ring; tiny hit targets (star, pill close "x"); mute text (#8b93a5 on #171a21) is borderline contrast; no reduced-motion handling for the pulsing dot; emoji used as icons.
14. Only dark theme; no light theme or system-follow.

**What already works (keep)**: tight dark palette, clear page set, tile summary, impact field placement, tray + quick-add popup, clean tables.

## 3. Proposed improvements, in priority order
**A. Fix the foundations (small, high impact)**
- Design tokens in CSS variables (colour, spacing, radius, type scale); add a **light theme** and "follow system".
- Style native controls (`color-scheme`, custom checkbox/select/date inputs, consistent 36px control height).
- Visible focus ring (2px accent + offset) on everything; minimum 28px hit targets; contrast pass; `prefers-reduced-motion`.
- Replace emoji with one small inline SVG icon set.
- Toasts (saved / deleted with **Undo** / checked in) and proper empty, loading and error states.

**B. Rework Today around the daily loop**
- Slim **quick-log bar** (title, duration, project, Enter) always on top; Start timer next to it. "More details" expands category, source, impact, tags, date.
- Header becomes a **status strip**: big clock-in time, live present time, target ring/bar, coverage; one primary button that changes with state (Check in / Check out).
- Today's entries as a **timeline of blocks** (time-positioned bar with project colour) plus the list below; unlogged gaps shown as dashed "Log this gap" blocks.
- Inline edit (click a row to edit in place), hover-reveal actions, star as a real toggle with tooltip, delete moved behind a menu with Undo.

**C. Add Week view (new page "Week")**
- Grid: rows = projects, columns = Mon-Sun, cells = hours (editable), totals per row and column, target marker per day. Modelled on Toggl's Timesheet view.
- Click a cell to add or edit time for that project/day.

**D. Make Insights useful without check-out**
- If a day has no check-out, estimate presence from first/last entry (marked "estimated") and show averages anyway; keep exact numbers when check-in/out exist.
- Add trend line (hours per day/week), this-week vs last-week delta, project colour in charts, tooltips with exact values.

**E. Entries and Settings polish**
- Entries: filter bar as chips + full-width search, saved date presets (Today / 7d / 30d / Quarter), sortable columns, group totals per day.
- Colours per project/category (use the existing `color` columns) shown as dots in rows and charts.
- Settings split into tabs: General, Reminders, Security, Data (backup/import), Lookups; weekdays as a segmented Mon..Sun control; reminder times shown as human text ("Every weekday at 09:30").
- Responsive: collapsible sidebar (icons only under ~900px), tiles with fixed breakpoints.

**F. Keyboard and flow**
- `Ctrl+K` command palette (go to page, check in/out, start timer, add entry), `N` new entry, `T` toggle timer, `/` focus search, `Esc` close/cancel; focus returns to the quick-log bar after saving.
- Smart defaults: remember last project/category (already), suggest titles from recent entries, duplicate-last-entry button.
- First-run onboarding: 3 steps (set target hours, pick reminder times, optional PIN).

## 4. Suggested order and effort
| Step | Content | Effort |
|---|---|---|
| 1 | A: tokens, light/dark theme, controls, focus, toasts+undo, empty states | 0.5-1 day |
| 2 | B: new Today layout with quick bar, status strip, timeline | 1 day |
| 3 | D: Insights without check-out + trends | 0.5 day |
| 4 | C: Week grid page | 1 day |
| 5 | E: Entries/Settings polish, colours, responsive sidebar | 1 day |
| 6 | F: command palette, shortcuts, onboarding | 0.5-1 day |

Tech choices: stay with React and plain CSS variables (no UI framework needed at this size); add a tiny icon set and a small toast/command-palette component by hand; keep the main process untouched except for one new `weekGrid` query and the "estimated presence" calculation. Add Playwright-style CDP smoke checks for each page plus unit tests for the new calculations.

## 5. Open choices (defaults if you don't care)
- Default theme: follow system (default), or always dark?
- Week view as a separate page (default) or a tab inside Entries?
- Project colours auto-assigned from a palette (default) or picked by you?

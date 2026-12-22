# Adaptive Layout (item 21) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The same app is usable and looks intended on a laptop (viewport 900 px or wider), with no change to how it works on a phone.

**Architecture:** One breakpoint, `wide` = `min-width: 900px`, known to CSS as a media query and to React through one hook. The shell swaps the bottom tab bar for a side navigation; pages lose their 640 px cap; Animals and Crops become list-and-detail through a layout route that keeps the list mounted; a sheet becomes a centred dialog. No route, data or calculation changes.

**Tech Stack:** React 19, react-router-dom 7, plain CSS (`src/styles.css`, tokens in `src/styles.tokens.css`), i18next (typed keys, `src/i18n/en.ts` and `ta.ts`), Vitest + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-22-products-and-desktop-design.md`, Part A. Mockup: https://claude.ai/artifact/2aG2X1Rv1RqawxDRrtcFWw (Desktop · Home shows the intended shell and Home grid; its Products item belongs to item 22, not this plan).

## Global Constraints

- Wide is a viewport of **900 px or more**. One breakpoint. Below it nothing changes.
- At 360 x 740 every existing browser test passes unchanged, except the tab assertion in `e2e/crops.spec.ts` (Task 2).
- Routes do not change. Nothing new is reachable from the side navigation that is not reachable today.
- A worker never sees a money screen: the side navigation lists only what More lists for that role.
- Every new string exists in `src/i18n/en.ts` and `src/i18n/ta.ts`; Tamil strings added here are marked for native review the way the redesign's are. A misspelt key fails `npm run typecheck`.
- Light and dark both work: use tokens, never a literal colour.
- The one-line rule (item 12) holds on wide: no label wraps or clips without an ellipsis.
- No new dependency.
- Content area on wide is at most **1200 px**; a full-screen form keeps its **640 px** column; a dialog is at most **560 px**.
- Work on branch `item-21-adaptive-layout`. Before every commit: `npm run typecheck && npm run lint && npm run format:check && npm test`.

## Review Focus

1. **A worker on a laptop.** The side navigation must not list Expenses, Reports or any owner-only screen. Test in Task 3.
2. **The window is resized across 900 px with a sheet or form open.** Typed values must survive and the sheet must stay open. Test in Task 5.
3. **A farm with no animals, on wide.** The list shows its empty card, the right side shows nothing broken, and nothing redirects in a loop. Test in Task 4.
4. **A detail address that no longer exists** (`/animals/<deleted id>`) on wide: the list still shows and the right side says it is gone, as the phone does. Test in Task 4.
5. **No farm on this device yet, on wide.** Language choice, Welcome and Setup show centred with no side navigation. Test in Task 3.

---

## File Structure

| File                                                           | Responsibility                                                                                    |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `src/lib/wide.ts` (new)                                        | The breakpoint constant and `useIsWide()`                                                         |
| `src/components/SideNav.tsx` (new)                             | The side navigation and `sideNavFor()`                                                            |
| `src/components/SplitRoute.tsx` (new)                          | The list-and-detail layout route                                                                  |
| `src/components/ReportTable.tsx` (new)                         | A plain table for Reports on wide                                                                 |
| `src/components/ui.tsx`                                        | `tabsFor` gains the Farm tab; `Sheet` skips keyboard geometry on wide and handles Enter           |
| `src/App.tsx`                                                  | Shell chooses tab bar or side navigation; Animals and Crops routes nest under `SplitRoute`        |
| `src/pages/More.tsx`                                           | Exports the item list the side navigation reuses                                                  |
| `src/pages/Animals.tsx`, `src/pages/Crops.tsx`                 | The Farm switch; first-item selection on wide                                                     |
| `src/pages/Home.tsx`, `src/pages/Reports.tsx`                  | Wide arrangement; tables                                                                          |
| `src/styles.wide.css` (new, imported last by `src/styles.css`) | Every `@media (min-width: 900px)` and `(hover: hover)` rule, so the phone stylesheet is untouched |
| `e2e/desktop.spec.ts` (new), `playwright.config.ts`            | The 1440 x 900 project                                                                            |

---

### Task 1: The breakpoint

**Files:**

- Create: `src/lib/wide.ts`, `src/lib/wide.test.ts`, `src/styles.wide.css`
- Modify: `src/styles.css` (last line: `@import './styles.wide.css';` placed where the existing token import convention requires)

**Interfaces:**

- Produces: `export const WIDE_MIN = 900`; `export const WIDE_QUERY = '(min-width: 900px)'`; `export function isWide(width: number): boolean`; `export function useIsWide(): boolean` (subscribes to `matchMedia(WIDE_QUERY)` with `useSyncExternalStore`; false where `matchMedia` is missing).

- [ ] **Step 1: Write the failing test** in `src/lib/wide.test.ts`

```ts
test('wide starts at 900', () => {
  expect(isWide(899)).toBe(false)
  expect(isWide(900)).toBe(true)
  expect(WIDE_QUERY).toBe(`(min-width: ${WIDE_MIN}px)`)
})
test('useIsWide follows the media query', () => {
  // stub window.matchMedia with a controllable MediaQueryList; render a probe component
  // expect false, flip matches + fire 'change', expect true
})
```

- [ ] **Step 2:** Run `npx vitest run src/lib/wide.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement `src/lib/wide.ts`. Create `src/styles.wide.css` holding one comment that names the breakpoint and says every wide rule lives here.
- [ ] **Step 4:** Run the test. Expected: PASS. Run `npm run build`. Expected: succeeds.
- [ ] **Step 5:** Commit: `Item 21: the wide breakpoint, in one place`

### Task 2: The Farm tab

**Files:**

- Modify: `src/components/ui.tsx` (`tabsFor`, `icons`), `src/i18n/en.ts`, `src/i18n/ta.ts`, `src/pages/Animals.tsx`, `src/pages/Crops.tsx`, `e2e/crops.spec.ts:204`
- Create: `src/lib/farmTab.ts`, `src/lib/farmTab.test.ts`
- Test: `src/components/ui.test.tsx` (create if absent)

**Interfaces:**

- Produces: `tabsFor('both')` returns keys `['home', 'farm', 'log', 'feed', 'more']`; the `farm` tab's `to` is `farmTabPath()`. `tabsFor` for `'animals'`, `'crops'` and `undefined` is unchanged.
- Produces: `src/lib/farmTab.ts`: `rememberFarmTab(which: 'animals' | 'crops'): void` and `farmTabPath(): '/animals' | '/crops'` (localStorage key `fc.farmTab`, default `/animals`).
- Produces: `export function FarmSwitch({ on }: { on: 'animals' | 'crops' })` in `src/components/ui.tsx`: the existing `Seg` control with two choices that navigates between `/animals` and `/crops` and calls `rememberFarmTab`. Rendered at the top of Animals and Crops only when `s.farm.keeps === 'both'`.
- Strings: `tabs.farm` = `Farm` / `பண்ணை`.

- [ ] **Step 1: Write the failing tests**

```ts
test('a farm that keeps both gets Farm, and Feed back', () => {
  expect(tabsFor('both').map((x) => x.key)).toEqual(['home', 'farm', 'log', 'feed', 'more'])
})
test('a farm of one kind is as it was', () => {
  expect(tabsFor('animals').map((x) => x.key)).toEqual(['home', 'animals', 'log', 'feed', 'more'])
  expect(tabsFor('crops').map((x) => x.key)).toEqual(['home', 'crops', 'log', 'inputs', 'more'])
})
test('the Farm tab opens where the farmer last was', () => {
  expect(farmTabPath()).toBe('/animals')
  rememberFarmTab('crops')
  expect(farmTabPath()).toBe('/crops')
})
```

- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. The Farm tab reads as active on any path starting `/animals`, `/batches`, `/crops` or `/palms` (the `NavLink` class callback checks the location, not only `isActive`).
- [ ] **Step 4:** Update `e2e/crops.spec.ts:204` to expect `['Home', 'Farm', 'Log', 'Feed', 'More']`, and replace the two lines after it that look for Feed under More with: the Farm tab opens Animals, the switch shows Animals and Crops, tapping Crops shows the Crops screen.
- [ ] **Step 5:** Run `npm test` and `npm run build && npx playwright test crops.spec.ts no-wrap.spec.ts`. Expected: PASS.
- [ ] **Step 6:** Commit: `Item 21: a farm that keeps both gets one Farm tab, and Feed back`

### Task 3: The shell on wide

**Files:**

- Create: `src/components/SideNav.tsx`, `src/components/SideNav.test.tsx`
- Modify: `src/App.tsx` (the two `<div className="shell">` returns), `src/pages/More.tsx` (export its item list), `src/styles.wide.css`, `src/i18n/en.ts`, `src/i18n/ta.ts`

**Interfaces:**

- Consumes: `useIsWide()` (Task 1), `tabsFor()` and `farmTabPath()` (Task 2).
- Produces: `More.tsx` exports `moreItems(s: WindowedSnapshot, isOwner: boolean): { to: string; key: string; label: string; icon: ReactNode }[]`, the list it already renders, with the owner-only filtering it already applies. More renders from it; behaviour unchanged.
- Produces: `sideNavFor(keeps: Keeps | undefined, more: ReturnType<typeof moreItems>): { to: string; label: string; icon: ReactNode; match?: RegExp }[]`: Home, then the farm entry of `tabsFor(keeps)` (Animals, Crops or Farm), then Feed (or Inputs), then every `moreItems` entry not already listed. Log is not in the list: it is the button above it.
- Produces: `<SideNav s={s} />`: `<aside className="sidenav">` holding the farm name, the role, a primary Log link to `/log`, and `<nav aria-label={t('nav.main')}>` with the items.
- Strings: `nav.main` = `Main` / the Tamil for it.
- Shell rule in `App.tsx`: when `useIsWide()` is true and a farm exists, render `<SideNav>` before `<main>` and never `<TabBar>` (the `hideTabs` test applies to the phone only). With no farm (language choice, Welcome, Setup, the invite path) render neither.

- [ ] **Step 1: Write the failing tests** in `src/components/SideNav.test.tsx`

```tsx
test('an owner sees every screen once', () => {
  // render <SideNav> for an owner on a farm that keeps animals
  // expect links: Home, Animals, Feed, then More's items (Pens, Expenses, Settings, Backup, Reports, Cloud, Privacy as More lists them)
  // expect no link to appear twice, and a Log link with class "primary"
})
test('a worker sees no money screen', () => {
  // render for a worker: no link to /more/expenses or /more/reports
})
test('a farm of crops reads Crops and Inputs', () => {
  /* keeps: 'crops' */
})
```

- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement `moreItems`, `sideNavFor`, `SideNav`, and the shell rule.
- [ ] **Step 4:** In `src/styles.wide.css` under `@media (min-width: 900px)`: `.shell` lays out as a row; `.sidenav` is about 220 px on `--hero` with `--on-hero` text, scrolls on its own, labels on one line with ellipsis; `.shell-main` takes the rest; `.page` max-width 1200 px; a page marked `.page.narrow` keeps 640 px. Add `narrow` to the page element of every full-screen form (the routes `hideTabs` matches in `App.tsx`). With no side navigation (no farm), the content stays a centred 640 px column.
- [ ] **Step 5:** Run `npm test`. Expected: PASS.
- [ ] **Step 6:** Commit: `Item 21: on a wide screen the tab bar becomes a side navigation`

### Task 4: List and detail

**Files:**

- Create: `src/components/SplitRoute.tsx`, `src/components/SplitRoute.test.tsx`
- Modify: `src/App.tsx` (nest the Animals and Crops routes), `src/pages/Animals.tsx`, `src/pages/Crops.tsx`, `src/styles.wide.css`

**Interfaces:**

- Consumes: `useIsWide()`.
- Produces: `export function SplitRoute({ list, isIndex }: { list: ReactElement; isIndex: boolean })`. On a phone: renders `list` when `isIndex`, otherwise `<Outlet />`; exactly what each address shows today. On wide: `<div className="split">` with `list` in `.split-list` and `<Outlet />` in `.split-detail`, so the list stays mounted while the detail changes.
- Route nesting in `App.tsx`: `/animals` (index), `/animals/:id` and `/batches/:id` under one `SplitRoute` whose list is `<Animals />`; `/crops` (index), `/crops/:id` and `/palms/:id` under one whose list is `<Crops />`. The form routes (`/new`, `/edit`) stay outside, full page.
- First item: on wide, when the address is the index and the list has rows, the list navigates with `replace` to its first visible row's detail. With no rows it does nothing.
- The chosen row is marked `aria-current="true"`.
- Feed is not split: its only item address is an edit form, and opening an edit form unasked is wrong. Feed gets the wide page width and a card grid only. (This narrows the spec's "Animals, Crops and Feed"; say so in the plan entry of Task 8.)

- [ ] **Step 1: Write the failing tests** in `src/components/SplitRoute.test.tsx` (memory router, `matchMedia` stubbed)

```tsx
test('on a phone the list and the detail are two screens', () => {
  /* '/animals' shows list only; '/animals/a1' shows detail only */
})
test('on wide both show, and the list is not remounted when the detail changes', () => {
  // a list probe counts its mounts; navigate '/animals/a1' -> '/animals/a2'; expect mounts === 1
})
test('on wide the index opens the first row', () => {
  /* '/animals' ends at '/animals/<first id>' via replace */
})
test('on wide an empty farm stays on the index and shows the empty card', () => {
  /* no redirect */
})
test('on wide a detail that no longer exists leaves the list showing', () => {
  /* '/animals/gone' */
})
```

- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement `SplitRoute`, the nesting, and first-item selection in Animals (both its Animals and Batches modes) and Crops.
- [ ] **Step 4:** CSS: `.split` is two columns, list about 380 px, each scrolling on its own; the detail's back control is hidden on wide.
- [ ] **Step 5:** Run `npm test` and `npx playwright test` (phone project). Expected: PASS, phone unchanged.
- [ ] **Step 6:** Commit: `Item 21: Animals and Crops show the list beside the page on a wide screen`

### Task 5: Sheets as dialogs, pointer and keyboard

**Files:**

- Modify: `src/components/ui.tsx` (`Sheet`), `src/components/sheets.tsx` (`SheetActions`), the sticky Save bar component the full-screen forms share, `src/styles.wide.css`
- Test: `src/components/sheets.test.tsx`

**Interfaces:**

- Consumes: `useIsWide()`.
- `Sheet` on wide: does not run `sheetGeometry` (no inline geometry styles); CSS centres `.sheet` at max 560 px with all four corners rounded and hides `.handle`. Escape and backdrop click close it, as today.
- Enter: the primary button rendered by `SheetActions` and by the forms' sticky Save bar carries `data-enter`. On wide only, Enter pressed in an `input` (not a `textarea`, `select` or button) inside a sheet or a full-screen form clicks the nearest enabled `[data-enter]`. On a phone Enter does what it does today.

- [ ] **Step 1: Write the failing tests** in `src/components/sheets.test.tsx`

```tsx
test('on wide a sheet carries no keyboard geometry', () => {
  /* .sheet-back and .sheet have no inline style */
})
test('on wide Enter in a field saves', () => {
  /* onSave called once */
})
test('on wide Enter in a textarea does not save', () => {})
test('on a phone Enter in a field does not save', () => {})
test('a sheet survives the window crossing 900 px', () => {
  // open, type '12' in a field, flip matchMedia and fire 'change': sheet still open, field still '12'
})
```

- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** In `src/styles.wide.css`: the dialog rules; under `@media (hover: hover)` a hover state for rows, buttons, tabs and side navigation links using existing tokens; a `:focus-visible` outline on every interactive element that lacks one.
- [ ] **Step 5:** Run `npm test`. Expected: PASS.
- [ ] **Step 6:** Commit: `Item 21: a sheet is a dialog on a wide screen; Enter saves, hover and focus show`

### Task 6: Home and Reports on wide

**Files:**

- Create: `src/components/ReportTable.tsx`, `src/components/ReportTable.test.tsx`
- Modify: `src/pages/Home.tsx`, `src/pages/Reports.tsx`, `src/styles.wide.css`, `src/i18n/en.ts`, `src/i18n/ta.ts`

**Interfaces:**

- Produces: `export function ReportTable({ caption, columns, rows, foot }: { caption: string; columns: { key: string; label: string; numeric?: boolean }[]; rows: Record<string, ReactNode>[]; foot?: Record<string, ReactNode> })`: a real `<table>` with `<caption>`, `<th scope="col">`, the first cell of each row a `<th scope="row">`, numeric cells right-aligned, inside a box that scrolls sideways.
- Reports, on wide only, shows beside each chart: cash flow as columns Month, Money in, Money out, Net (one row per month of `monthlyCashFlow`, a total row); the profit ranking as Name, Revenue, Cost, Profit (the rows the ranking card lists). The numbers are the ones the cards already compute; no new calculation.
- Home on wide follows the mockup's Desktop · Home: the header's figures as a row of tiles across the top, the round (to do, done) in a left column about three fifths wide, feed stock and the remaining cards in a right column. Same components, arranged by CSS grid; nothing added or removed.

- [ ] **Step 1: Write the failing test** in `src/components/ReportTable.test.tsx`

```tsx
test('a report table is a real table', () => {
  // render with 2 columns, 2 rows, a foot
  // expect getByRole('table', { name: caption }), 2 columnheaders, 2 rowheaders in the body, numeric cell has class 'num'
})
```

- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement `ReportTable`, use it in Reports under `useIsWide()`, and add the Home and Reports grid rules.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: `Item 21: Home in columns and Reports with tables on a wide screen`

### Task 7: The desktop browser tests

**Files:**

- Create: `e2e/desktop.spec.ts`
- Modify: `playwright.config.ts`, `e2e/helpers.ts` (only if a helper assumes a phone), `e2e/README.md`

**Interfaces:**

- `playwright.config.ts`: a project `desktop-chromium` with `viewport: { width: 1440, height: 900 }`, `isMobile: false`, `hasTouch: false`, `testMatch: /desktop\.spec\.ts/`; `mobile-chromium` adds `desktop\.spec\.ts` to its `testIgnore`.

- [ ] **Step 1: Write `e2e/desktop.spec.ts`.** For each of English and Tamil, in light and dark, on the demo farm:

```ts
// the done line, one assertion each
await expect(page.locator('.sidenav')).toBeVisible()
await expect(page.locator('.tabbar')).toHaveCount(0)
// routes: '/', '/animals', '/log', '/feed', '/more/reports', '/animals/new'
await noHorizontalOverflow(page, 1440)
// '/' : the .page is wider than 640
// '/animals' : ends on '/animals/<id>'; .split-list and .split-detail both visible
// '/animals/new' : the form column is 640 wide and .sidenav is still visible
// '/more/reports' : getByRole('table') count >= 2
// open the output sheet from '/log?mode=output': it is centred (its left edge > 300), Escape closes it
// the one-line check of no-wrap.spec.ts, run over .sidenav a
```

Plus: with no farm, `/` shows the language choice or Welcome and `.sidenav` has count 0; resized to 360 x 740, `.tabbar` is visible and `.sidenav` has count 0.

- [ ] **Step 2:** Run `npm run build && npx playwright test --project desktop-chromium`. Expected: PASS. Run `npx playwright test --project mobile-chromium`. Expected: PASS with the one changed assertion of Task 2.
- [ ] **Step 3:** Commit: `Item 21: browser tests at 1440 by 900`

### Task 8: Record it

**Files:**

- Modify: `docs/PRODUCT_PLAN.md` (new "### 21. The adaptive layout" with the reason, the done line from the spec, what was built, and the one narrowing: Feed is not split), `docs/SCREENS.md`, `README.md` (the first line no longer says mobile only; the Checks section names the desktop project), `CHANGELOG.md` (Unreleased)

- [ ] **Step 1:** Write the four edits.
- [ ] **Step 2:** Run `npm run format:check && npm run typecheck && npm run lint && npm test && npm run build && npx playwright test`. Expected: all PASS.
- [ ] **Step 3:** Commit: `Item 21: the adaptive layout, recorded`

# Design patterns

[← Back to the README](../README.md)

How the Printer Guild's screens should look and behave. Read it before adding or
changing anything in `frontend/` or `public/styles.css`.

**This is the target, not a description of today's screens.** Many don't follow it
yet, so don't copy a pattern from a nearby screen without checking it here. New
screens follow it from the start. When you change part of an old screen, bring that
part in line; move the rest in a change of its own.

## The short version

1. One page frame, so titles and tabs never move between pages.
2. Use the shared component. If it lacks something, extend it instead of writing
   a second one or a CSS override for one screen.
3. No native `<select>`, `title` tooltips, `confirm()` or validation bubbles.
4. In a sorted column, **↓ is A to Z and 0 to 9; ↑ is Z to A and 9 to 0.**
5. A row shows its main action. Delete is always in the **⋯** menu.
6. Never throw away what someone typed without asking.
7. On a phone, show less. Don't squeeze in the desktop screen.

## Page frame

- Every page uses the same frame: up to 1392 px of content, centered, with 24 px at
  the sides (16 px on a phone).
- Title, description, tabs and main action always start at the same place.
- Tables, grids and lists use the full width. Pages made of forms (Account,
  Settings, one request) are `page narrow`: a centered column of 812 px, title and
  tabs included. These are the only two widths; don't stop content short inside a
  full-width page.
- Don't stretch what is short. Give a row's facts columns that line up
  (`PrintFacts`), put small groups two by two, and give a number field `short`.
- Save is `primary`, at the bottom right of its form, as in the dialogs.

Every page starts with the same header, in this order:

1. A title, the same words as its menu item. Don't repeat it in the first panel.
2. One sentence of description, only if it helps.
3. The main action, on the right. One `primary` button per page.
4. Tabs, if it has them. On a phone they scroll sideways: fade the cut edge and
   scroll the current tab into view.

## Spacing and density

People choose **Comfortable** (the default) or **Compact** in
**Account → Preferences**. It's kept in that browser only, like the theme, so a phone
and a computer can differ. Use tokens, never fixed values, so both work:

| Token | For | Comfortable | Compact |
| --- | --- | --- | --- |
| `--space-label` | Label to its control, control to its help | 8 px | 3 px |
| `--space-inline` | Buttons or icons side by side | 10 px | 5 px |
| `--space-field` | Between fields | 20 px | 10 px |
| `--space-panel` | Inside a panel or dialog | 24 px | 12 px |
| `--space-section` | Between sections | 40 px | 20 px |
| `--row-pad` | Above and below the text in a table row | 15 px | 4 px |
| `--s-4` to `--s-32` | Anything else, by its size halfway between the two | 5 to 40 px | 3 to 20 px |

Fixed values are only for what density must not move: the page frame, the status bar,
what lies over the camera or the 3D view, room kept for an icon, and gaps under 4 px.

- Help text must sit closer to its own field than to the next label.
- Separate sections with space and a heading. Add a line only if that isn't enough,
  and don't put a bordered box inside another.
- Density changes spacing and, a little, text size: never wording or what is shown. Use
  `--t-12` to `--t-22` for text, named after the comfortable size. Compact is 1 to 2 px
  smaller, titles 2 to 4 px. Text of 11 px or less stays the same, and fields on touch
  screens stay 16 px.
- On touch screens, targets are at least 44 px in both densities.

Text sizes, in comfortable: 20 px page title, 17 px dialog title, 14 px body, 13 px secondary, 12 px
labels and column titles. Use the theme's colors and radii (`--accent`, `--r`), never
fixed ones: there are nine themes.

Breakpoints: 600 px (phone) and 960 px (tablet). For a panel that can be narrow on a
wide screen, use a container query, not another breakpoint.

## Tables

**Sorting**

- Every column of a data table sorts by clicking its title, unless its values have
  no order, such as actions.
- Only the arrow characters **↓** and **↑**, never ▼ or ▲:

  | Arrow | Text | Numbers | Dates | `aria-sort` |
  | --- | --- | --- | --- | --- |
  | ↓ | A to Z | 0 to 9 | Oldest first | `ascending` |
  | ↑ | Z to A | 9 to 0 | Newest first | `descending` |

- The current column always shows its arrow. The others show theirs on hover and
  focus. Clicking the current one reverses it.
- Text starts with ↓. Dates and sizes may start with ↑, when the newest or largest
  matters most.
- Sort the whole list, not only the page on screen. Remember the choice in the
  browser with `useStored`.

**Content**

- Text on the left, numbers on the right with `.num`. Show `—` for no value.
- Text that doesn't fit is cut with an ellipsis and shown whole in a tooltip.
- Don't show internal IDs. Name the print, spool or person; keep the ID in details.

## Filters

- One bar above the list: search first, then a `Select` per filter, then the other
  actions. No funnels in column titles.
- Each active filter appears below the bar as a chip with a remove button, followed
  by **Clear filters**. Show how many results there are.
- On a phone, search stays visible and the rest opens from a **Filters** button that
  shows how many are active.
- A list with a single `Select` that names its choice, such as the request review
  and maintenance, needs no bar (`single-filter`): no chip, no **Clear filters**, no **Filters** button on a phone.
- Tabs switch between views of a page. They aren't filters.

## Actions in a row

| Action | Where |
| --- | --- |
| Main: what people usually came to do | Visible, with text |
| Secondary: at most two, used often | Icon buttons with a tooltip |
| Everything else | The **⋯** menu |
| Delete | Always in **⋯**, last, in red, on every screen size |

- On a phone, or in any tight section, secondary actions move into **⋯**. Only the main
  action and **⋯** stay.
- Cards of a print (request review, print queue) are the exception. Both are built
  from `PrintCard`: a first line with the title, who asked and up to three
  buttons spelled out, the main one outlined and the one that turns it down in red;
  then the picture, the file, version and date, what it takes; then the comment. A
  phone moves all the buttons into **⋯**. The status goes before the title only where
  the list mixes several, so not in the queue.
- **⋯** is always the last item, in the same place on every row, even when a row has
  fewer actions.
- The same action has the same name and icon everywhere.
- Approve and reject carry text. They matter too much for an icon alone.
- When a row is selected, a bar replaces the filters with the actions for all of them.

## Dialogs

| Size | Width | For |
| --- | --- | --- |
| Small | 460 px | Confirming, or one or two fields |
| Medium | 620 px | Forms and wizards |
| Large | 860 px | Browsing and choosing files |

The 3D preview and videos may be wider. On a phone, small dialogs are a sheet at the
bottom and the others fill the screen.

**Header and footer**

- **✕** is always in the top right corner, with the label "Close". The title is 17 px
  in sentence case.
- The footer has **Cancel** only when there's something to save or confirm, then the
  main button, on the right. A dialog that only shows something has no footer button
  to close it.
- The main button says what it does: "Record payment", not "OK".
- Header and footer stay in view while the content scrolls.
- One dialog, one task. If it needs several save buttons, use steps or a page.

**Closing**

- If nothing changed, ✕, Escape and Cancel close it at once.
- If something changed, all three ask **Discard changes?**, with **Keep editing** and
  **Discard**. The same goes for leaving the page.
- While it's saving, it can't be closed.

**Confirming**

- Use `askConfirm`. The title names the action and the item: "Delete benchy?", not
  "Delete". The button repeats the verb.
- Say what is lost and whether it can be undone. Red is only for destructive actions.

## Forms

- A field is a label, its control, its help and its error, in that order.
- Never use a placeholder instead of a label.
- Show an error in text below its field, and focus the first one. Set `noValidate`
  on the form so the browser's bubble doesn't appear.
- Don't choose for people when a wrong guess costs something. "Paid to" starts empty.
- Never ask for an internal ID. Start from the item: **Reverse** belongs in the menu
  of the entry it reverses.
- For settings that repeat per printer, show a printer `Select` and one form at a
  time, as in **Power and automations**. Don't list every printer's form. Changing
  printer never loses unsaved changes: keep them and say which printers have some, or
  ask first.

## Selects

- One component everywhere, on phones too. Never a native `<select>`.
- From 8 options, it has a search field. With fewer, typing jumps to a match.
- Show what helps to tell options apart: a filament's color and weight left, a
  person's photo, a file's thumbnail.
- For two to four short options that switch a view, use `SegmentedControl`.
- When people may add what is missing, use `create`: the menu offers what was typed in
  the search as a new option.
- It must work with a keyboard, and support `name`, `required`, `disabled` and errors.

## Tooltips

- Always the hub's own: `Hint`, `IconButton` or `useTooltip`. Never the `title`
  attribute.
- Every icon button has one, with its name. Use it also for text that is cut and for
  why a button is disabled.
- Add a **?** next to a label **only when the option needs a long explanation**. If a
  short sentence is enough, write it as help below the field.
- **?** opens on hover, focus and tap, and stays open while the pointer is on it.
- Touch screens have no hover, so anything needed to finish the task must be on
  the screen.

## Status

- One badge for every state: a colored background, and the text in sentence case.
  Never rely on the color alone.
- Green is ready or done, blue is in progress, yellow needs attention, red is a
  failure or late, and gray is off or cancelled.
- A badge is never a control. Changing a result is an action of the row.
- Red doesn't mean "on". A power button is neutral or green while the power is on;
  only turning it off asks in red.
- Show translated words, not values from the API such as `external`.

## Dates, numbers and money

- Up to 7 days away, dates are relative: "2 hours ago", "in 3 days". After that they
  are short: "Dec 3, 4:19 PM", with the year only when it isn't this one.
- The full date and time are in the tooltip. Use a `<time>` element.
- Sort by the real date, never by its text. Exports always use full dates.
- Everything follows the person's language, `i18n.language`, never a fixed locale or
  the browser's.
- The hub has one currency, chosen in Settings. Prices, tariffs, forecasts and
  balances all use it. Never write a symbol such as `R$` in a label.
- Changing the currency changes only the symbol. Nothing is converted, including
  forecasts that were already approved. Say so next to the setting.
- People type amounts as money ("12.50"), never in cents.
- If two totals on a screen can differ, say what each one includes.

## Phones

Decide what each screen is for on a phone, then remove the rest:

| Keep | Move to details or ⋯ | Hide |
| --- | --- | --- |
| Name, status, the value people compare, the main action | Secondary actions, dates, people, notes | Columns that repeat a filter, long descriptions, decoration |

- A table becomes a list with at most two lines per row. Tapping it opens everything
  that was left out: hidden must never mean unreachable.
- Hide a control only if it's reachable somewhere else on the phone.
- Load long lists in parts. Pictures load when they get near the screen.
- No sideways scrolling of the page.

## Empty, loading and no access

- **Empty:** say what will appear here, with the button that adds the first one. If
  filters caused it, offer **Clear filters** instead.
- **Loading:** keep the layout in place. After an error, say what failed and offer to
  try again.
- **An action that failed**, outside a dialog, shows in the status bar: send `hub:notice`
  with `bad: true`. The bar keeps it under **Errors and alerts**. In a dialog or a field
  the error stays there.
- **No access:** people normally never see this page, because menus, links and buttons
  leave out what they can't open. It's for those who open an address directly.
  - It has a picture and a light joke about 3D printing, such as "This page is stuck
    to someone else's bed."
  - Below that, in plain words: "You don't have access to this page. Ask an admin if
    you need it." Then a button to a page they can open.
  - Every page uses the same one, including a printer the person can't use. Never
    leave the screen blank.
  - It doesn't say whether the item exists.
  - The joke is translated for each language, not word by word.

## Components

All in `frontend/components/`, unless noted.

| Need | Use |
| --- | --- |
| Button, icon button | `Button`; `IconButton`, `HintButton` in `Tooltip.tsx` |
| Tooltip, **?** button | `Hint`, `useTooltip`; `HelpTip`, or `help` in `Field` |
| Dialog | `Modal` with `Modal.Body`, `Modal.Actions` and `Modal.Cancel`; `Wizard` for steps |
| Confirmation | `askConfirm` |
| Unsaved changes | Built into `Modal`; `useLeaveGuard` for a form on a page |
| Select | `Select`; `SearchPicker`, `SpoolSelect`, `PersonSelect`, `PersonPicker` |
| A print in a list, with its actions | `CardHead`, `CardActions`, `CardText` in `PrintCard.tsx` |
| What a print takes | `PrintFacts`, `shortTime` |
| Long text and how it's shown | `RichText`, used like a `<textarea>`; `Markdown`, or `plainText` where it has to fit in a line |
| Text field with suggestions | `SuggestInput`: any text is fine, earlier ones are offered |
| Field and its errors | `Field`, `checkFields`; `Checkbox` |
| Page header, views | `PageHeader`, `SectionTabs`, `SegmentedControl` |
| Filters | `FilterBar` |
| The arrow of what opens and closes | `Chevron`: **>** closed and **v** open, never ▸ or ▾. A `<summary>` has it already |
| Putting in order by hand | `useReorder` in `Reorder.tsx`: a handle to drag, which also works by keyboard |
| Sorting | `SortHeader`, `compareValues`; `SortPicker` where a phone hides the column titles |
| Row actions, menu | `RowActions`, `RowMenu` |
| Status | `Badge` |
| Panel | `Panel` |
| No access | `NoAccess` |
| Dates | `DateTime`; `frontend/dates.ts` |
| Money | `formatMoney`, `parseMoney` in `frontend/currency.ts` |
| Density | `Density` in `public/theme.js`, set before the first paint |

For a column title with two values, such as **Consumer / Reserve owner**, use
`SortButton` for each, with `paired`.

## Before you finish

- [ ] No new native `<select>`, `title` tooltip, page width, dialog width or breakpoint.
- [ ] Checked at 390, 768 and 1440 px, in both densities once they exist.
- [ ] Checked as an admin and as a member, including an address the member can't open.
- [ ] Works with only a keyboard: focus is visible, and closing a dialog returns to
      the button that opened it.
- [ ] Escape on a changed form asks before discarding.
- [ ] Texts are in both `locales/en.json` and `locales/pt-BR.json`, and fit in both.
- [ ] Looked at in a light and a dark theme.

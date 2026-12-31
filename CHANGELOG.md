# Changelog

What changed in each version. The running version is shown in the
status bar, with a link to its release.

Printer Guild is a fork of [Printer Hub](https://github.com/Shawman511/printer-hub).
Versions up to 0.26.0 are Printer Hub's. Printer Guild starts at 0.30.0, which builds on 0.26.0.

## 0.33.0 — 2026-12-31

### Added
- **Projects in the library.** A project keeps a model, its print files and its tests together,
  and can be in any folder. Folders now only organize projects.
- **To organize:** a private list of your files that have no project yet.
- **Print files sliced elsewhere are linked to their model** when their name starts with the
  model's, in the same project. The link can be changed or undone.
- **Tests.** Files and prints can be marked as tests, one or several at a time, with a flask label and
  a filter in the library and the job log. Printing a test file marks the print.
- **Select several projects and folders** in the library, with files or not, to move or delete them
  together. **Move…** is also in the menu of each one.
- **Join files as versions.** Select files of a project and choose **Join versions…** to make them
  versions of one, in the order and with the name you want. **Split version…** undoes it. An upload
  named like a file of the project can be added as its new version.
- **Errors in the status bar.** What goes wrong in the library shows in the bar at the bottom.
  Click it, or the triangle that is always there, for a history of the errors and alerts.
- **Right click in the library's sidebar.** Folders, projects and places there have the same menu
  as in the list, with new folders and uploads going where you clicked.
- **Collaborators can add files and slice in a shared project.** What they add stays theirs and
  uses their space.
- **Failure detection.** The hub can watch a printer's camera for spaghetti and loose parts, and
  notify you or pause the print. It's off until you turn it on for each printer, in **Settings →
  Printers**. The alert shows the picture with the failure marked, and lets you keep watching or
  silence that print. It uses [Obico](https://www.obico.io)'s detector, which runs on your machine.
- **A new container, `printer-guild-detector`.** Updating downloads about 350 MB, and it takes about
  400 MB of memory, also when no printer is watched. The installer leaves it out on machines with
  less than 2 GB. With your own compose file, see
  [Failure detection](docs/installation.md#failure-detection).
- **Bed-clear check when starting a print.** On a printer that still shows **Done**, the review
  asks you to confirm that the bed is clear. The hub then clears the printer and starts, so you
  don't have to press **Clear** first.
- **Limits and retention in Settings → General:** how long replaced versions and old notifications
  are kept (`0` for good), how long people stay signed in, and the largest file in the library and
  in a print request. Each can also be
  [fixed with a variable](docs/installation.md#limits-and-retention) on the container.
- **`PUSH_PROMPT=false`** stops the hub from offering push notifications on the first visit.

### Changed
- **Uploads need a project.** Outside one, the hub asks you to choose or create it. A file sent
  by a slicer goes to the project its name matches, or to **To organize**.
- **Only projects and folders are shared.** Files shared one by one no longer are: the library
  lists yours, with who could open them.
- **Existing libraries are converted on the first start.** In each branch, the first folder with
  files becomes a project, and those inside it become its folders. Loose models get a
  project each, with their print files, and other loose files go to **To organize**. The lists from before are
  kept in `data/library/` as `*.before-projects`.
- **Files sent straight to a printer no longer go in the library.** The hub keeps a copy for 30
  days, for the preview and to print again.

### Fixed
- **An Adventurer 5M refused a print sent while it still showed the last one.** The hub now
  dismisses its "clear the platform" prompt and waits for the printer to be ready.
- **The simulator's camera showed prints with several filaments in one color,** and sloped parts
  looked see-through. Prints in vase mode looked solid.

## 0.32.0 — 2026-12-29

### Added
- **Guild theme:** a craftsman's workshop, light only. Walnut and brass frames,
  stitched leather buttons and fields drawn in ink, on parchment with studies of 3D printing
  and coffee stains that change each time the page loads.
- **Who used a free spool.** Its details show how much each person printed with it and what is
  left. People who see only their own costs get everyone else's as one amount.
- **The hub asks about push notifications** the first time you open it in a browser. Before,
  they could only be turned on with a button on the settings page.

### Changed
- **Printing goes in three steps:** the filament in the printer, the slot of each color, and a
  review with the picture, time and filament. The first one starts from what the printer reports,
  or from the last saved rolls if it doesn't answer, and says when the two disagree. It
  follows the printer while the dialog is open. The review
  replaces the box to tick and the second confirmation.
- **Each color of the spool shares chart has its own amount.** Click one to see what is behind
  it, such as the prints, instead of clicking the whole column.
- **The G-code preview is smoother on phones.** Turning, zooming and going through the layers
  draw a lighter print, and the details come back when you stop.
- **The statement says who filament is owed to.** A print that used the shares of several
  people has an entry for each, and they looked the same.

### Fixed
- **The job log showed a canceled print that never happened** when a printer reported "printing"
  for a moment around the start or the end of another one. A print started outside the hub is
  now logged once it moves on or has lasted 30 seconds.
- **Push stopped after signing in again** until the notification settings were opened. It now
  comes back by itself, only for the account that turned it on in that browser.
- **Push could be lost right after turning it on** when the browser's push service took a few
  seconds to recognize it. The hub now tries again.
- **Tabs in a spool's details on a phone.** Their names no longer run into each other.
- **Push notifications had no icon.** They now show the Printer Guild logo, also in Android's
  status bar.

## 0.31.2 — 2026-12-28

Back up first: permissions and spools are upgraded the first time this version starts.

### Added
- **Spools are public or private.** Whoever registers one chooses. Everyone who opens the
  Spools page sees the public ones, without their price or place of purchase. A private one is
  only for its buyer, those with a share of it and people who manage spool ownership. Loaded in
  a printer, others see its material, color and what is left, but can't print with it, except
  to print a request of someone it belongs to. Spools you already have are public.
- **Free spools.** With a price of 0, a spool has no shares and nobody owes anything for its
  filament. It keeps its prints and details like any other.
- **A new price changes what earlier prints cost.** The hub first says how many prints and
  people are affected, and by how much. Charges stay as they were, and the difference enters
  the statement as a **Price adjustment**. Amounts someone typed when closing a print don't change.
- **New manufacturers and materials.** A custom filament now has a manufacturer. Search for one
  or type a new name, there or in the filament's details, and the hub registers it in Spoolman.
  Materials and spool locations are chosen the same way.
- **Print temperatures of a filament.** Set the extruder and the bed when registering it or in its
  details. They are kept in Spoolman, and slicers connected to the hub receive them.

### Changed
- **Registering a spool takes a price.** With partners, it is the sum of what they paid. A
  checkbox makes the spool free to use instead.
- **Register filaments and spools** is a permission of its own, enough for the Spools page and
  for a printer slot. Whoever could manage the inventory has it.
- **Manage ownership** is now two permissions, one for printers and one for spools. Whoever had
  it has both.
- The buyer of a spool can change its price until the first print, and who sees it at any time.

## 0.31.1 — 2026-12-27

### Added
- **The version in the status bar opens its release** on GitHub, with what changed.

### Changed
- **Compact and comfortable differ more.** Compact is tighter, comfortable is roomier, and
  both now apply to nearly every space in the app instead of a few. Compact also has
  smaller text.
- **The control page has the movement controls beside the camera**, where the upload panel
  was. The printer picker and **Browse printer files…** are with the status, and files are
  uploaded from there. On a phone, the **Files** tab is gone.
- **Notes of spools and maintenance are edited by clicking them**, like the other fields.
  Links in them still open.
- The version and its date are no longer under the name in the top bar.

### Fixed
- A printer whose plug is reported off is offline at once, instead of staying ready to print
  with its last temperatures. Without a plug, an Anycubic that loses power is noticed in about
  20 seconds instead of 90.
- A printer on its own has a card the size it would have beside others, in the middle.
- The settlement balance is as tall as the card beside it, and there is room above **Add
  expense** and below **Ownership share / Amount** in a spool's contributions.

## 0.31.0 — 2026-12-27

Files of print requests move out of the database the first time this version starts, which
can take a few minutes and needs free disk space for them. Back up first: earlier versions
can't open the data afterwards. If a reverse proxy limits uploads, see the
[installation guide](docs/installation.md#https-and-remote-access).

If you use a reverse proxy with `TRUST_PROXY=true`, check that it adds the client's
address to `X-Forwarded-For`. With more than one proxy, set how many there are instead.

### Added
- **Icons and order for automation buttons.** Under **Settings → Home Assistant**, pick an icon
  for each one from a library you can search in English or Portuguese, and move them up or down.
- **Show me how** in **Settings → Home Assistant** gives the steps to set up a printer's power
  button and power state, for a webhook or MQTT, with the automation ready to paste.
- **Reopen** a request you cancelled after it was approved. The same file needs no new review.
- **Files of print requests** have their own line under **Settings → Storage**.
- **What differs from the base profile is marked** in **Settings → Users → Permissions**: each
  group shows how many permissions changed, added ones are in bold, and the
  others say whether they were removed or have another reach.

### Changed
- **Automation buttons share the line of the printer's other buttons,** so cards line up. They
  show their names if there is room, and otherwise icons, with the rest under **⋯**.
  Messages on a card are above its temperatures.
- **The Docker demo has a simulated Home Assistant,** so its power and automation buttons work.
  The simulated printers' own light is now a lamp over the plate, with its shadows, apart from the room's.
  The sample data's **Workshop lights** and **Desk** switch lights in the simulated cameras.
- **New Home Assistant webhooks need an ID of at least 16 characters.** Those already saved
  keep working. The field shows the start of the saved address.
- **Webhook** under **Power state** is now called **printer-guild webhook**.
- **Printing without a request needs its own permission.** **Print without a request**
  covers printing any file and reprinting. Only admins have it by default: operators, and
  accounts with customized permissions, now print approved requests from the queue unless
  you give it to them under **Settings → Users**.
- **Saving customized permissions moves the account to the closest profile,** the one with
  the fewest differences. What the person can do stays as you set it.
- **Deleting other people's comments is a permission of its own,** which only
  administrators have at first. Accounts with customized permissions need to be given it.
- **Taking a share or filament for yourself needs the owner's yes.** That goes for transfers
  to yourself, and for contributions of your own that make others' reserves of a spool
  smaller. They wait under **Statement → Ownership transfers**.
- **Saying that your own finished print wasn't completed** sends its request back to review.
- **Someone else reviews your own requests,** whatever your permissions.
- **Someone else closes the cost of your own print,** gives it to another person or
  deletes its record, if anyone else has the permission. Whoever closes it sees whether
  the person who pays changed the outcome or the weight.
- **Choosing the slicer the hub uses is a permission of its own,** which only
  administrators have at first. **Change hub settings** no longer includes it.
- A person with open debts, or prints whose cost wasn't closed, can't be deleted or stop
  being a partner. Deleting someone cancels their open requests.
- Changing the address of a printer asks for its password or key again.
- The OrcaSlicer container uses at most 8 GB of memory. Change it with `SLICER_MEMORY`.
- **A print request's file is kept once,** in `data/request-files/`, also when the same file is
  sent again. It was in the database twice.
- **Files of print requests count towards the library limit** while the request is open, and
  for 30 days after they're sent.
- **The hub's container uses at most 2 GB of memory** with the compose files. Change it with
  `HUB_MEMORY`.
- **The power button follows the plug.** When Home Assistant reports its state, the button
  is ready as soon as the plug switches instead of waiting for the printer to connect. The
  camera box says, not too seriously, whether the printer is asleep, waking up or online.
- The API takes a request's file as a form (`multipart/form-data`) instead of base64 in JSON.

### Fixed
- **The one-line installer shows the setup code on systems with a newer `dash`.** It could
  end early without it. A download cut short no longer runs in part.
- **Sending a file for a print request no longer fills the memory.** It goes straight to the
  disk, up to 100 MB, and so does downloading it. The browser refuses a larger one before
  sending it. Until now there was no limit for files from the computer.
- A printer that can't be reached says so, instead of "fetch failed", and says nothing
  while its plug is off or it is still starting.
- The page no longer keeps asking for the camera of a printer that is offline.
- Anything else that is too large gets an answer that says so, instead of a closed connection.
- **A print started on an Anycubic's screen is one entry in the job log.** For files in a folder
  the printer reports the name with and without it, and each change started another entry.
- The simulated printers' cameras no longer keep the hub so busy.

### Security
- The hub only takes the G-code a slicer made. Its answer could name any file of the hub.
- Sign-in attempts sent at the same time, or with made-up addresses, count towards the
  limit. So do wrong passwords when changing your own. Signing in to one account no longer
  clears the mistakes made with another, and an IPv6 network counts as one address.
- A made-up sign-in name can't add lines to the hub's log.
- A request left open while someone's access was removed no longer goes through.
- Changing or resetting a password, and **Sign out other devices**, end the keys of
  desktop slicers too.
- With two files of the same name, the hub checks which one is on the printer before
  starting.
- Expenses, payments and transfers have a maximum amount. A huge one made balances fail.
- A Spoolman debit can't be more than what the roll's owners have left.
- Reading a specially made G-code file no longer blocks the hub.
- Settings sent as broken JSON are refused instead of being read as empty.
- Pages only run the hub's own scripts, and what printers and cameras send is never
  shown as a page.
- The containers run without special rights, and the slicer can't read the hub's
  private files.

## 0.30.0 — 2026-12-26

**Printer Hub is now Printer Guild.** The containers, images and data volume have new
names. To keep your data, follow
[Moving from Printer Hub](docs/installation.md#moving-from-printer-hub): without
`HUB_VOLUME` the hub starts empty. The installer stops instead of adding a second hub
next to Printer Hub. Home Assistant devices, MQTT topics and who bought each spool stay
as they are.

### Added
- **Print requests.** People send a file and say what they need. Someone reviews it and
  approves or rejects it, and a new version of the file goes back to review.
- **Print queue.** Approved requests wait in one shared queue, reordered by dragging.
- **Permissions for each person.** Start from a profile and adjust any of 47 permissions,
  some of them limited to the person's own records, and choose which printers they cover.
  **Member** is a new profile, for those who ask for prints but don't start them. See
  [Users and security](docs/users-and-security.md).
- **Partners and shared costs.** Mark who is a partner and what share of each printer
  they own. Parts, maintenance and other expenses are split by those shares, with
  categories of your own.
- **Statement.** Who owes whom and why, with suggested payments after offsetting balances.
  Record payments, and reverse an entry that was wrong.
- **Ownership transfers.** Pass on a share of a printer or filament from a spool, for free
  or as a sale, also in monthly installments.
- **Spools from Spoolman.** Set `SPOOLMAN_URL` to see what is left on each spool, grouped
  by filament, and to register and edit filaments and spools from the hub. See
  [Spoolman](docs/installation.md#spoolman).
- **Spools with several owners.** Record what each partner paid. Each has a reserve in the
  spool, and whoever prints with someone else's filament is charged for it.
- **Print usage goes to Spoolman.** Completed prints are subtracted from their spools by
  themselves when the hub knows which ones they used, and the others with one click in
  the job log. Set `SPOOLMAN_AUTO_RECORD=false` if something else already does it.
- **Filament used by stopped prints.** For a failed or cancelled print, the hub works out
  from the G-code what each color used up to the layer it reached, for you to confirm.
- **Maintenance.** Plans for each printer by date, by printing hours or both, with
  reminders, an hour meter and a record of what was done, with parts, costs, photos and
  receipts. See [Using the hub](docs/using.md#maintenance).
- **Notifications.** A bell shows what happened with prints, printers, requests, filament,
  costs, files and your account, and what needs you stays on top. Snooze or archive them,
  choose each event under **Account**, and get them as push in the browser, which needs
  HTTPS. See [Using the hub](docs/using.md#notifications).
- **A library for each person.** Your files are private until you share them, with one
  person or everyone, to **View and use** or **Collaborate**.
- **File versions in the library.** Upload a new version of a file, see its history, and
  restore or pin an older one. Replaced versions are kept for 30 days, pinned ones for good.
- **Several library files at once.** Select files to move, tag, share or delete them together.
- **English and Brazilian Portuguese.** The hub follows the browser's language, and each
  person can choose another.
- **Names and photos.** Accounts can have a full name and a photo, or colored initials,
  shown on rows and cards about that person.
- **Lock on the control page.** During a print, pause, cancel and the other sensitive
  controls work only after you turn on **Enable sensitive controls**. They lock again after
  a minute without use.
- **Comments and photos.** On a library file, for whoever printed it; on a filament or
  a spool; and
  from your own printed request, which saves the file to your library if it isn't there.
  You choose who sees a comment on a file, and its owner can let everyone who opens it
  comment. Up to 10 photos each, made smaller and without their location before they are
  sent. You can change or delete a comment for 2 hours; admins can always delete those
  they see.
- **Formatted text in comments and notes.** Bold, lists, links and more, written as they will
  look, in comments, reviews, request and maintenance notes, and a spool's notes. It is saved
  as markdown, in Spoolman too.
- **Photos in request reviews**, when rejecting, approving or sending a new version.
- **Prints with a filament**, in its details, with a search by file, person or outcome.
- **Where it was bought**, on each spool: a link or an address, kept in Spoolman in a
  field of its own.
- **Permissions to comment on filaments and spools, and to send photos.** Admins, operators and
  members have them; accounts with customized permissions need them given.
- **Catppuccin is the default theme.** **Match device** uses Latte when the device is in
  light mode and Mocha in dark. Both can also be picked on the **Account** page, next
  to the earlier themes, which are all still there.
- **Pancake theme.** The grays and yellow of PancakeSlicer, to match it when both are open.
- **Slice with PancakeSlicer.** Choose it instead of OrcaSlicer, and its address, under
  **Settings → Slicer connection**. It runs in the browser, also on ARM machines, and can
  be on another computer. Slice from the hub with its presets, or open a model in it in a
  new tab. Presets imported in the hub are sent to it, and any imported preset can be
  downloaded. The compose file has it as an optional service. With an access token,
  PancakeSlicer asks each person for it when they open a model there; the hub never sends
  it to browsers. In your own compose file,
  replace `SLICER_URL` with `SLICER_DEFAULT_URL` to choose the slicer in the app.
- **Connect a slicer.** OrcaSlicer can read which filament is in each printer slot, and
  the preset you choose for it, from the hub. OrcaSlicer and PancakeSlicer can send
  G-code to your library. Create a key under **Settings → Slicer connection** and add
  the hub as a Moonraker printer. Prints still start in the hub.
- **Browse files.** The window with a printer's files is now a file explorer, on the
  printer or in the library, with folders, search, sorting and a list or grid. Pick
  a file to send it, print it or see its preview. Files can be dropped anywhere on
  the window and go to the open folder, also on Klipper, OctoPrint and PrusaLink
  printers. It replaces **Print after upload**: what you upload is picked, ready to
  print.
- **The library works like a file explorer.** Folders are listed with the files
  right inside the open one; a search still looks in all of them. One click shows
  the details beside the list and two open a folder or a file's preview. A right
  click has the actions for a file, folder, selection or the open folder. **New**
  uploads files, and its arrow uploads a whole folder or makes one. Files dragged in
  can be dropped anywhere on the list or on a folder, which replaces the drop area.
  The search forgives typos, accents and abbreviations, and marks what it found.
  A cube before the name marks a model, and a nozzle a file ready to print; the type
  filter shows them too.
  Click a column title to sort by it, and again to reverse the order. When the list
  is narrow, the less important columns hide to leave room for the names.
  **Slice** and **Print** show on the row you point at, and are in the menu and the
  details too.
- **Status bar.** A line at the bottom of every page shows how many printers are
  connected, the hub's version, each print's progress and time left, and the slicer.
  Point at an item for more. A hub run from a branch shows that and its checkout
  instead of the version. The header no longer repeats the connection and printers.
  It also shows the print queue, and when there are any: requests to review, overdue
  maintenance, uploads and slicing under way, little disk space and Spoolman offline.
  The connection and version are on the left, and warnings, prints, the queue and the
  slicer on the right. How a command on the control page went fills the space
  between them with its color for a few seconds, and nothing else moves; a long one
  hides what matters less while it shows.
- **Slice in the background.** Close the slicing window while it works and carry on;
  a message says when the file is ready.
- **Pin or lock the library's details.** They close when you go to another folder. A
  pin keeps them open and follows along, and a padlock keeps them on one item.
- **Move folders by dragging.** Drop one on another folder, in the list or the
  sidebar, or on **My files**. The hub asks first if that changes who can open its
  files or joins two folders of the same name.
- **Storage in the library's sidebar.** A bar shows what your files and their older
  versions take, and what is free.
- **Library activity.** The details of your files and folders list who added,
  renamed, moved, tagged, shared, sent, sliced or printed what, and when. Renames,
  moves, tags, sharing, sends and deletions, and when folders were made, are recorded
  from this version on.
- **More to see in the G-code preview.** Colors by line type or filament, with a
  panel that shows how much filament each type uses and hides the ones you click.
  Pick the first and last layer on one slider, follow a layer line by line or play
  the print with a cone at the nozzle's place, turn the print with a cube, show travel moves, wipes
  and retractions, and save a picture. Big files keep their shading instead of
  turning into flat lines, and take much less memory. They're read while they
  download, open faster the second time, and play and turn smoothly.
- **Pictures along the whole progress bar right away.** The library makes a tiny
  picture for each percent of a print file's time, so the camera's progress bar has
  something to show from the start of a print and while the full pictures load.
  Both have the soft light of the G-code preview.
- **A little boat while a preview loads,** with a line of printing humor under it.
- **A virtual camera for the simulator.** Its camera now shows a 3D printer at
  work: the bed and toolhead move, and the part grows with the print's progress.
  Multi-color simulators are an open printer, with the camera on the beam as on a
  Kobra X, so it goes up with the nozzle; the others are an enclosed one. Its
  timelapses show the same scene. Moving or homing the axes on the control page
  moves it too, until the next print.
- **Print attempts in job history.** Review which request and version a print
  belongs to, resolve ambiguous matches, and reconcile filament by roll.
- **Cost closing per print.** People who manage ownership close a finished print
  from **Details** in the job log: shared rolls are charged at what their owners paid, and
  energy and other material at the approved prices. Each print is charged once.
  Failed and cancelled prints, and any other amount, need a decision with a
  reason. The request shows what was charged next to the forecast.
- **Stop your own print.** **Cancel prints** can now be limited to **Own only**,
  and members have that by default. It covers only prints confirmed as made for
  them.
- **My requests.** Your own requests in one place, from review to print. **New
  request** opens the form over it, on the whole screen on tablets and phones.
  A printed request can't go to the queue again: **Request again** makes a new one
  with the same file or another. **Request review** is now only for those who can
  see everyone's requests.
- **Filter requests by status.** **Request review** and **My requests** have a
  button for each status, with how many there are, and show ten requests per page.
- **Find a filament charge.** **Original charges by owner** names the spool and
  the print and links to both, and to the request. Sort by any column, search,
  filter by spool, consumer, owner or period, and see the total of what's shown.
- **Consumption by person or spool.** Adds up prints, weight, cost and charges
  under the same filters, shows whose filament it was and which prints weren't
  charged. Pick a row to filter the charges, or open the statement.
- **Follow a print from the start.** Confirming a print opens the control page of
  the printer it was sent to.
- **Request timeline.** Reviews, queue changes, starts and prints of a request, in
  order, with who did each.
- **Home Assistant in Settings.** Settings → Home Assistant connects to the
  broker, tests it and shows the connection, without restarting the hub. It has
  its own permission, **Manage Home Assistant**. Variables on the container still
  work and take priority.
- **Power and automation buttons.** Turn a printer's smart plug on and off, or
  run an automation, from its card or control page. The hub calls a Home
  Assistant webhook or publishes to an MQTT topic, and Home Assistant can report
  back whether the plug is on, by webhook or MQTT. Turning off can wait until the
  print ends and the nozzle cools. New permissions: turn on, turn off idle, turn
  off during a print (admins only by default) and run automations. See
  [Home Assistant](docs/home-assistant.md#power-and-automation-buttons).
- **Printer buttons that stay in place.** Power, light and controls are now square
  icon buttons at the start of the printer card's buttons, in the same order
  whatever the print is doing. The light is disabled while the printer is off or offline.
- **Print timeline on the fullscreen camera.** Move the mouse to the bottom edge
  for a progress bar: hovering over it shows the part as it is at that layer,
  with the material used by then and when the layer was, or will be, printed. The
  right edge shows the current layer, times, temperatures and filament. The
  pictures are made from the G-code when a print starts and deleted when it ends.
  On phones it has a layout of its own, upright and on its side, and works by
  touch. The progress bar is also on the control page's camera without going
  fullscreen, even when there is no picture. See
  [Using the hub](docs/using.md#fullscreen-camera).
- **Mute from the bell.** The **⋯** menu of a notification turns off that kind of
  event, on the bell and in push, and archives the ones already there.
- **Reload camera.** A button below **No camera** connects to the camera again.
- **Add to the home screen.** The hub has an icon and opens as an app of its own
  on phones and tablets. Browsers offer to install it only over HTTPS.
- **Move up and Move down in the print queue**, besides dragging.
- **Share library folders.** Choose **Share folder…** to open everything in a
  folder and its subfolders, now and later, with **View and use** or
  **Collaborate**. Others find it under **Shared with me**. The hub warns you when
  moving a file changes who can open it.
- **Library limit per user.** Set how many MB each person's library can take under
  **Settings → Users**. Older versions and sliced G-code count. A full library
  refuses new files and deletes nothing. The Library and Storage pages show the
  space used and left.
- **Cost forecast when approving a request.** Approving a print-ready file shows
  what it should cost: a suggested roll for each color with its price from
  Spoolman, and optional energy in kWh. Without a price in BRL, enter one or
  approve with the cost pending. The forecast is kept as approved, even if prices
  change later, and the requester sees it in their request. Set the usual energy
  tariff under **Settings → Printers**. Nothing is charged. See
  [Using the hub](docs/using.md#cost-forecast).
- **Print from the queue.** **Print…** on an approved request sends exactly the
  file that was approved to the printer you choose and opens the print dialog.
  The request leaves the queue when the printer accepts the print, and keeps its
  place if the start fails.
- **One start at a time.** Two people, or a double click, can no longer start two
  prints on the same printer. If the printer doesn't answer, the hub doesn't try
  again: it waits until the print shows up or someone checks the printer. The
  print dialog also shows when each roll's balance was read.
- **Remove from queue.** Take your own request out of the print queue without
  cancelling it: it stays approved and can be added again. Admins can remove
  anyone's, with the new permission **Remove any request from the queue**.
- **More detail in the print queue.** Everyone sees who asked for each print and
  its time, material, estimated filament and filament preset. The title, file and
  notes of other people's requests stay hidden from members. The page now follows
  changes by itself.

### Fixed
- The simulator's camera, print timeline and layer pictures show the same part at
  the same layer. The camera shows the 3D model, cut at the height the G-code gives
  the layer being printed. For files from the library it uses the STL they were
  sliced from, or else a rough solid model made once from the G-code.
- Cameras no longer freeze or disappear until the page is refreshed. The hub and
  the browser notice a stream that ended, broke or went quiet and reconnect by
  themselves, with still pictures in the meantime, and go back to live video
  when it returns.
- The picture no longer disappears when a timelapse starts or stops recording,
  or after cropping.
- Klipper and OctoPrint: a camera that couldn't be found when the hub started is
  looked for again.
- Settings, Account, the slice dialog and the menus no longer run off the side
  of a phone, nor the settings tabs off a tablet.
- `SPOOLMAN_URL` and `SPOOLMAN_AUTO_RECORD` in `.env` now work with the installer and the
  published compose file. See [Spoolman](docs/installation.md#spoolman).

### Changed
- **Files already in the library belong to nobody.** After moving from Printer Hub, only
  people who can view everyone's files see them: admins, unless you change it.
- **New interface, rewritten in React.** Pages are grouped into menus in the header.
- **Questions before deleting or stopping something** come in the hub's own dialog
  instead of the browser's.
- **A request's timeline is grouped by version** and always open, with who approved or
  rejected each one and why. Queue and printing steps are folded.
- **Filament and spool details come in parts**: general information, prints or consumption
  and shares, and comments, instead of one long page.
- **Approving always opens a window**, for an optional comment and photos.
- **One look and one way of working on most pages.** Tables sort from their column
  titles, filters sit in one bar, and each row shows its main action with the rest
  under **⋯**, where Delete always is. Dates read the same everywhere, and dialogs
  share their sizes and buttons.
- **Nothing you typed is lost by accident.** Closing a dialog or leaving a page with
  something unsaved asks first. Missing or wrong fields say so below each one.
- **Comfortable or compact.** Choose how close together things are under **Account →
  Preferences**. It is saved in the browser.
- **Spools.** Search the filaments and filter them by material and location. Usage
  waiting for a name takes one line each, and consumption, charges and what each
  partner spent sort from their column titles.
- **Statement.** Payments take an amount in money instead of cents, and an entry is
  reversed from its own menu. The two balances say what each one counts, and every
  column sorts the whole list, not only the page on screen.
- **Settings.** Currency and the energy tariff moved to the new **General** tab, and
  **Power and automations** shows one printer at a time.
- **Pages fit wide screens better.** The print queue and the requests line up time,
  material and weight in columns. Account, Settings and a request's own page are one
  centered column. Filaments and ownership transfers go two by two, and signed-in
  devices show the last five until you ask for all.
- **The print queue and the request review look alike.** Each print has its title,
  who asked for it and its buttons on top, and what the person wrote stands out. A phone keeps the buttons under ⋯. In the queue on touch screens, the arrows
  sit above and below the handle.
- **More of the hub in your language.** File sizes and grams use its decimal
  separator, and theme names and why a file doesn't fit a printer are translated.
- **The hub's currency is used everywhere**, with no conversion: changing it only
  changes the symbol of amounts already recorded.
- A page you have no permission for now says so instead of staying blank.
- **Choosing who bought a spool.** Click the name under **Who bought it** to search
  the partners, shown with their photos. Picking one saves it.
- **A layout for phones and tablets.** The header is a single row, and phones get
  a navigation bar at the bottom, where Management opens as a full screen of
  buttons. On both, a line at the bottom shows the printers, the account, the
  version and the slicer. The job log, requests, statement, spools,
  maintenance, users and library show compact cards instead of wide tables. The
  control page has tabs, with Pause and Cancel always in reach. Dialogs fill the
  screen or open from the bottom, and keep their buttons in view. Buttons and
  fields are larger on touch screens.
- **Account** groups its settings into profile, preferences, notifications and
  security.
- On phones and tablets the job log keeps its totals in view, and its filters and
  sorting open with **Filters**.
- Profile pictures no longer appear inside sentences, only where a row or card is
  about that person.
- Changing tabs in Settings no longer draws them again. In every tab bar and
  switch between options, the highlight slides to the one chosen, as it does in
  the notifications.
- The print dialog warns when a library file doesn't say which printer it is for.
- Models added to a shared plate must be ones the user can open in the library.
- Turning Home Assistant's buttons off removes them from Home Assistant.

### Security
- **Imported presets and sliced projects can't fill the memory.** Unpacking stops
  at 8 MB per preset and 64 MB per file, whatever sizes the file states. The
  models in a project are no longer unpacked to read its settings or G-code.
- **The job log's CSV export can't carry spreadsheet formulas.** Text starting
  with `=`, `+`, `-` or `@` gets a leading apostrophe. Numbers stay as they are.
- **Printer check codes, API keys, passwords and push keys** are saved readable
  by the hub's own user only. Files from older versions are tightened when the
  hub starts.
- **GitHub Actions are pinned to exact commits,** with Dependabot proposing
  updates.
- **`ws` updated to 8.23.4,** which fixes a way to use up the hub's memory
  (GHSA-37g9-w4hg-h9qr).

## 0.26.0 — 2026-12-22

### Added
- **Printer cameras in Home Assistant.** Set `HA_CAMERA_TOKEN` (and
  `HA_HUB_URL`) and each printer gets a live MJPEG stream and a still picture
  at `/api/ha/camera/<id>/stream` and `/snapshot`, opened with `?token=`
  instead of a sign-in. The token opens only these two. FLV and RTSP cameras,
  such as the Kobra X's, are converted to MJPEG with FFmpeg, one per printer
  however many are watching. The addresses are sent to Home Assistant as
  `stream_url` and `snapshot_url` on each printer's Status entity, ready for
  the MJPEG IP Camera integration. See [Home Assistant](docs/home-assistant.md#cameras).

### Fixed
- A Home Assistant test that could fail when the broker was slow to store the
  hub's `online` status.

## 0.25.0 — 2026-12-21

### Added
- **Home Assistant.** Set `HA_MQTT_URL` (and the broker's username and
  password) and each printer appears in Home Assistant as a device through MQTT
  discovery: online, status, progress, current file, time remaining, and nozzle
  and bed temperatures and targets, plus chamber temperature and layers where
  the printer reports them. It publishes from the dashboard's own updates, only
  when something changes, and the entities go unavailable when the hub stops.
  Pause, resume and cancel buttons are a separate opt-in
  (`HA_MQTT_CONTROLS=true`). See [Home Assistant](docs/home-assistant.md).

## 0.24.0 — 2026-12-19

### Added
- **Several models on one plate.** The slice dialog has **Also on this plate**:
  add other models from the library, each with its own copies, and they're
  arranged and sliced together into one file. Up to 16 models and 64 objects.
  A one-color slicer project can share the plate; multi-color projects and
  vase mode still print one model at a time.

## 0.23.0 — 2026-12-10

### Added
- **Imported slicer profiles.** Settings → Slicer profiles takes print and
  filament settings people share, or your own from OrcaSlicer: a preset
  `.json`, an Orca preset bundle (`.orca_printer`, `.orca_filament`, `.zip`) or
  a `.3mf` project. They show first in the Slice dialog, under **Imported**.
  Each one builds on the printer's stock preset and keeps only what it
  changes. Settings for another printer, printer presets and post-processing
  scripts are left out, and the import says why. Admins import and remove them.
  The page also links to profiles people share for each printer, such as
  tuned Adventurer 5M packs, to download and import.
- Files sliced with a preset whose name has no layer height are named with the
  layer height they were sliced at, instead of `custom`.

## 0.22.3 — 2026-12-09

### Fixed
- **Cameras on phones.**
  - **Kobra X camera on iPhone:** it showed "No camera". iPhones on iOS 17.1
    or later now play the live video (mpegts.js 1.8.2), and browsers that can't
    play it show still pictures instead.
  - **Fullscreen and Crop buttons on touch screens:** they appeared only on
    mouse hover, so phones couldn't see them. They now stay visible.
  - **Fullscreen on iPhone:** the button did nothing. Where the browser can't
    go fullscreen, the camera now fills the window. Tap ✕ or press Esc to close it.
  - **Frozen pictures after switching apps:** cameras now stop while the page
    is in the background and start again when you come back.

## 0.22.2 — 2026-11-09

### Fixed
- **Two requests that stopped the hub.** A malformed cookie or a path of `//`
  made the hub exit, without signing in. A request that goes wrong now gets an
  error reply instead.
- **Printer settings stay admin-only.** A path written as `/api//printer-setup`
  let operators change printers and viewers read their settings.
- **Kobra X: pause, resume and cancel are confirmed.** The hub waits for the
  printer's status to show the change and says so if it doesn't, instead of
  reporting success straight away.
- **Kobra X: requests of one kind no longer take each other's answers,** and a
  printer edited or tested while connecting doesn't leave a connection behind.
- **Downloading a file missing from disk** gives an error instead of stopping the hub.
- **Settings → Storage no longer holds everything up** while it adds up the disk.
- **Sign-in lockouts are per address.** Wrong passwords could lock a known
  account out for everyone.
- **Uploads that break off** no longer leave a file open.

## 0.22.1 — 2026-11-03

### Added
- **Settings → Storage shows the whole disk:** space in use, free space and disk
  size, with how much of it is the hub's. The Library and Timelapses pages show
  the free space too.

## 0.22.0 — 2026-11-03

### Added
- **Timelapse settings per printer,** in Settings → Printers: take a frame every
  layer, every 2, 5 or 10 layers, or on a timer, and choose the video's length.
- **Size on disk:** the Library and Timelapses pages show their totals, and a new
  **Settings → Storage** page breaks down what the hub keeps and the free space.

### Changed
- **Longer prints get longer timelapses.** The automatic length is 10 seconds plus
  5 per hour printed, up to a minute, instead of about 10 seconds for everything.
  Finished videos don't change.
- A very long recording now thins out its frames and carries on, where it used to
  stop taking frames at 3000 and miss the end of the print.

## 0.21.0 — 2026-11-03

### Fixed
- **Slicer project .3mf files slice again.** They failed with
  `basic_ios::clear: iostream error` because of a temp folder the slicer couldn't
  write to.
- **Multicolor prints tell the printer every color used.** Before, a sliced file
  always reported one color, however many it printed with.

### Added
- **Project colors carry through slicing,** with each part keeping its color.
- **Color check when printing:** files with two or more colors list each color
  and its slot, warn about likely mismatches, and need a tick before starting.
- **Filament is charged per color** for files the hub sliced.
- **Clicking a file:** the picture opens a preview, and the name starts Print or Slice.

### Known limits
- Project files that keep their models in sub-files have no 3D preview, so their
  picture opens the saved plate image instead.

## 0.20.0 — 2026-11-02

### Added
- **Themes,** on the Account page: Graphite, Paper, Blueprint, Terminal and
  Original, or match your device. Saved per browser.
- **Update alerts in Dockhand,** using the published images. The installation
  guide has the steps. The published compose file can reuse an existing volume
  with `HUB_VOLUME`.
- **Requirements in the README:** what to install, what to set up on each printer
  and which ports it uses, and what the images contain. No drivers are needed.

### Changed
- **New default look and logo.** Plainer, with squarer corners and no orange. The
  old look is the Original theme.

## 0.19.0 — 2026-11-02

### Added
- **A picture for every file in the library.** Files without a preview now get
  one: G-code is drawn from its toolpaths, sliced .3mf files use the picture
  inside them, and models are drawn with the 3D preview. Existing files fill in
  by themselves after updating.
- **Browse printer files** shows the picture when the library has that file.

## 0.18.1 — 2026-11-02

### Fixed
- **Slicing a model again with different settings gets its own file name,**
  ending in `_v2`, `_v3` and so on. Before, both files had the same name and
  sending the second overwrote the first on the printer. Hover a file in the
  library to see what it was sliced with.

## 0.18.0 — 2026-11-02

### Added
- **More slicer settings,** on tabs in the Slice dialog. Anything left blank uses
  the Quality preset.
  - **Strength:** infill pattern, top and bottom layers.
  - **Surface:** seam position, ironing, fuzzy skin and vase mode.
  - **Support:** overhang angle, supports from the build plate only, brim width
    and skirt loops.

## 0.17.1 — 2026-11-01

### Changed
- **Filament rolls count down live** as a print runs, by its progress. Hover a
  roll to see how much is from the print running now.

### Fixed
- **Adjust** during a print no longer charges the roll again for what the print
  had already used.

## 0.17.0 — 2026-11-01

### Added
- **Rename library files.** The extension stays, and prints that use the old name
  keep working. The next send uploads the new name to the printer.
- **Folders in the library,** with subfolders. Drag a file onto a folder to move
  it, and uploads go into the folder you're viewing. Removing a folder keeps its
  files.
- **Tags on library files.** Click tags to filter, and search finds them too.
- Files sliced from a model start in its folder with its tags.

## 0.16.1 — 2026-11-01

### Fixed
- **Filament rolls now go down after prints the hub sliced.** The Kobra X reports
  0 g for these files, so the job log showed the weight but charged it to no
  slot. It now goes to the slot the print used. Prints that finished before this
  update aren't charged: use **Adjust** to correct a roll once.

## 0.16.0 — 2026-11-01

### Changed
- **Job log and Totals are one page.** The job log has two tabs, **All prints**
  and **By item**, with the same filters and tiles. By item now shows which
  printers made each item, and clicking an item shows its prints.
- **New logo**, in the top bar, the browser tab and the sign-in page.

### Install
- **[AGENTS.md](AGENTS.md):** exact steps for an AI coding agent to deploy the
  hub and add printers, including what it must ask first.
- New **build from source** route in the installation guide.
- The published compose file names its volume `printer-hub-data`, so the backup
  and uninstall commands work whatever folder it's in.
- The setup code command shows only the newest code; a Windows version is added.
- Backup commands work on every install route, and restoring is now spelled out.
- A new `deploy-check` workflow runs the documented routes on clean machines.

## 0.15.1 — 2026-11-01

### Fixed
- **Finished prints logged as failed or cancelled.** If a printer reported an
  error or idle for a moment mid-print and then carried on, the job log closed
  the job and started a second one. It now reopens the same job when the
  printer resumes the same file at the same progress (within 30 minutes).
- Printers that report whole percents and go idle at 99% count as finished.
- A blip like that no longer ends a timelapse recording either.

### Added
- The job log shows **why** a print ended without finishing, e.g. "Printer
  reported an error (at 43%)", and writes it to the hub's log.

## 0.15.0 — 2026-10-31

### Added
- **Timelapses.** The hub records every print on printers with a camera: a
  frame per layer, turned into a short MP4 when the print ends, cropped like
  the camera. A new **Timelapses** page plays, downloads and deletes them, and
  a **● REC** badge shows while recording. On by default; turn it off per
  printer in Settings.
- Timelapses made by Klipper (moonraker-timelapse) and OctoPrint printers are
  listed on the same page and streamed through the hub.
- The Docker image now includes FFmpeg.

## 0.14.0 — 2026-10-31

### Added
- **Camera crop.** Admins can crop each printer's camera to the part that
  matters, such as the build plate: hover over the camera in the control
  panel, click **Crop**, drag a box and save. Every card and view shows the
  crop; **Full frame** removes it. Saving a crop doesn't reconnect the
  printer.

## 0.13.0 — 2026-10-31

### Added
- **Clear** button for printers that show a finished print: marks the plate
  as clear and the printer ready. On the Adventurer 5M it also dismisses the
  printer's own "clear the platform" prompt; Klipper printers get
  `SDCARD_RESET_FILE`. The job log keeps the finished print.

## 0.12.0 — 2026-10-31

### Added
- **Print previews on the printer's screen.** Files the hub slices now include
  preview images in the sizes and formats each printer's profile asks for
  (e.g. 140×110 on the Adventurer 5M, 230×110 on the Kobra X, QOI images on
  Prusa printers, 32×32 and 300×300 for Klipper). They're drawn from the
  sliced toolpaths, so they show exactly what will print: every copy on the
  plate, as arranged.
- Previews in the hub: next to each file in the library, and next to the job
  on printer cards and the control panel. Files sliced elsewhere show their
  own embedded previews.

### Fixed
- Library and totals tables: the action buttons' column no longer breaks the
  row lines.

## 0.11.0 — 2026-10-31

The first public release.

### Added
- **Any printer, set up in the browser.** Admins add, edit, test and remove
  printers under **Settings → Printers**. Each type shows its own fields, and
  **Test connection** says exactly what's wrong (wrong key, unreachable, …).
- **New printer types:** Klipper (Moonraker), OctoPrint and Prusa (PrusaLink).
- **Slice for any printer:** pick one of OrcaSlicer's ~1,000 printer profiles
  (64 brands), or a generic Klipper/Marlin profile.
- **One-line installer** (`install.sh`) and a ready-to-use
  `deploy/docker-compose.yml` with published images
  (`ghcr.io/shawman511/printer-hub`, `printer-hub-slicer`). The hub image also
  runs on ARM (Raspberry Pi), without slicing.
- `TRUST_PROXY` environment variable for running behind a reverse proxy.
- Documentation in `docs/`, issue forms, and automated tests (drivers against
  simulated printers, the setup API) on every push.

### Changed
- **Users** moved into **Settings**, next to **Printers**.
- Brands without filament profiles of their own (Voron, Custom, …) use
  OrcaSlicer's shared filament library instead of an empty list.
- Printers without a default build plate get the plate the filament has
  temperatures for, so the bed heats properly (e.g. 60 °C instead of 45 °C on
  a Prusa MK4).

### Fixed
- Removing or editing a printer while it was being polled left a background
  connection running.

### Upgrading from 0.10
Printers configured through `AD5M_HOST` / `KOBRAX_HOST` environment variables
are imported into Settings on the first start, keeping their job history and
filament rolls. After that the variables can be removed.

## 0.10.0 — 2026-10-31

### Added
- Printers getting ready to print (file check, leveling, heating) show
  **Preparing *file*** with the stage and the estimated print time, instead of
  looking idle.
- The light is an on/off **switch** that shows the light's actual state.
- MIT license, security policy, screenshots and a public README.

## 0.9.x — 2026-10-31

### Added
- **STEP files** can be sliced: they're converted to a mesh with OpenCASCADE
  first, since OrcaSlicer's command-line slicer can't read STEP.
- The running **version** is shown in the top bar.

## Before 0.9

Dashboard and cameras for FlashForge Adventurer 5M and Anycubic Kobra X,
control panel, file library, OrcaSlicer slicing with 3D preview, job log and
totals, filament roll tracking, blocking files sliced for another printer,
and sign-in with admin, operator and viewer accounts.

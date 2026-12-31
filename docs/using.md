# Using Printer Guild

[← Back to the README](../README.md)

A tour of each part of the app: [themes](#themes), the [control panel](#control-panel), [filament rolls](#filament-rolls), the [library and starting prints](#files-library-uploads-and-starting-prints), [slicing](#models-and-slicing), [connecting a slicer](#connecting-a-slicer), [timelapses](#timelapses) the [job log](#job-log), [maintenance](#maintenance) and [notifications](#notifications).

## Themes

Pick one under your name in the top right, on the **Account** page. The default,
**Match device**, follows your light or dark setting with the
[Catppuccin](https://catppuccin.com) colors: Latte when it's light, Mocha when
it's dark. You can also keep one of the two, or pick Pancake (the
colors of PancakeSlicer), Graphite, Paper, Blueprint,
Terminal, Guild (parchment, walnut and brass) or Original. It's saved in that browser, so each device can have its own.

## Fullscreen camera

During a print, the fullscreen camera (⤢ on a card or in the control panel) shows
more at its edges. On a phone or tablet, see [below](#on-a-phone).

- **Bottom edge:** a progress bar along the print's time. Hover over it to see the
  part up to that layer, the percentage, the material used by then out of the
  total, and when the layer is expected. Layers already printed show when they
  started; **≈** marks a time the hub worked out because it didn't see that layer
  start. The bar only shows the print: clicking it does nothing.
- **Right edge:** the same for the current layer, plus height, layer time, elapsed
  time and finish, temperatures, fans, speed, and whether the roll has enough
  filament to finish.

The pictures come from the G-code, up to 300 per print, and are made in the
background when a print starts. They are deleted when it finishes, fails or is
cancelled. Until each one is there, a smaller picture of the same moment stands in:
the hub makes a hundred of them, one for each percent of the print's time, for the
current version of every print file in the library, as a single small image. The hub
uses its library copy of the file. If it doesn't have one, it
downloads the file from the printer (Klipper, OctoPrint and PrusaLink). Without
G-code it can read (FlashForge and Anycubic files that aren't in the library, and
binary `.bgcode`), there are no pictures and the amounts are estimates.

### On a phone

- **Upright:** the camera is at the top, with the current layer, the progress bar
  and the details below it. Tap the picture to hide them and center the camera.
- **On its side, and on tablets:** tap the picture to show the progress bar, and
  **Details** for the rest. The bar hides after 4 seconds unless the details are open.
  On a phone, the details take the whole right side and only the bar's line stays
  next to them; tap the camera or ✕ to close them.
- Drag along the bar to look through the layers. The preview stays for 3 seconds
  after you let go.

## Control panel

**Controls** on a printer card opens `#control/<printer>`, a full-page view of
that printer:

- **Move:** jog and home the axes, beside the camera. It's locked during a print.
- **Browse printer files…:** what is on the printer and in the library, to send, print or
  upload.
- **Camera** at full size, with a fullscreen button. During a print, move the mouse
  to its bottom edge (or tap it) for the same progress bar as in
  [fullscreen](#fullscreen-camera). It works without a camera too.
- **Crop** (admins; hover over the camera): show only part of the camera
  image, e.g. just the build plate. Drag a box over the full frame and
  **Save**; **Full frame** removes the crop. The crop is applied in the
  browser, on every card and view, and saved with the printer's settings.
- **Status:** progress, layer, time remaining, and the clock time it will
  finish. Pause, resume, cancel, light, and motors off.
- **Clear:** after a print finishes, the printer shows **Done** until you take
  the part off. **Clear** (on the card or here) marks the plate as clear and
  the printer as ready. The Adventurer 5M also dismisses its own "clear the
  platform" prompt (needs the serial number and check code), and Klipper
  printers reset like Mainsail's clear button. Other printers are shown as
  ready by the hub until they start something new.
  You don't have to press **Clear** first: starting a print on a printer that
  shows **Done** asks you to confirm that the bed is clear, then clears it and
  starts.
- **Move:** XY jog pad, Z up/down, step size 0.1 / 1 / 10 / 50 mm, and home XY,
  Z or all.
- **Temperatures:** nozzle and bed targets (slider or number), plus PLA, PETG
  and ABS preheat presets and Cool down. Max 280/110 °C on the AD5M and
  300/120 °C on the Kobra X.
- **Fans & speed:** part fan %. During a print: AD5M speed 50–150%, or the
  Kobra X's Silent / Standard / Sport modes.
- **Filament:** each Kobra X ACE slot, or the AD5M's single spool, shows a
  hub-tracked roll. See below.

### Filament rolls

The printers don't really measure what's left (the Kobra X reports 100% for
every slot), so the hub tracks rolls itself:

- **New roll** on a slot records a roll's size (1 kg by default), material and
  color. For a part-used roll, enter how many grams are left.
- Each print's filament is charged to the slot(s) it used:
  - Kobra X prints started from the hub: the file's per-color grams and the
    slot mapping you chose.
  - Kobra X prints started elsewhere: the file's per-color grams, with the
    slots guessed the same way the print dialog suggests them.
  - AD5M: the file's weight from the library, or the printer's own estimate.

  Cancelled or failed prints are charged by how far they got.
- Remaining = the roll's starting weight minus the filament charged since. It's
  recalculated from the job log, so fixing a job's outcome corrects the roll. A
  running print counts live, by its progress, so the number is an estimate until
  the print ends. **Adjust** during a print counts only what it uses from then on.
- **Adjust** sets the remaining grams after weighing a roll (subtract the empty
  spool, usually 200–250 g). Rolls are stored in `data/spools.json`.
- The job log gains a Filament column, and the CSV gets `filament_g`.

Safety: jog, home and motors off are refused while a print is running. The
server enforces every limit, not just the UI.

Protocols: the AD5M takes G-code over its TCP API (`G91`/`G1` jog, `G28`,
`M104`/`M140`, `M106`, `M18`) and `printerCtl_cmd` for speed. The Kobra X takes
MQTT `axis/move`, `axis/turnOff`, `tempature/set`, `fan/setSpeed` and
`print/update`.

### Filament details

Under **Management → Spools**, the details of a filament or a spool come in parts:
**General information**, then **Prints** for a filament or **Consumption and shares** for a
spool, and **Comments**, with how many there are.

**Prints** lists what was made with any roll of the filament, with a search by file, person or outcome. You only see prints your job
log shows. A roll nobody confirmed yet is marked **Not confirmed**, and older prints with
no roll recorded aren't listed.

**Consumption and shares** of a spool shows a column per owner. Each color has its own amount:
what is left, what the owner used from it and what others used from it. Click a color for
its details, such as the prints behind it. For an owner that is everything they printed with
the spool, also from the shares of others. A spool that is free to use has no shares, so its bar
shows how much each person printed, then what is left as **Free**. People who see only their own
costs get everyone else's as one amount, **Other people**.

**Who can see a spool** is chosen when it's registered:

- **Public:** everyone who opens the page sees it, and whoever can print can use it. Its price,
  place of purchase and notes are only for its owners and people with **Manage ownership (spools)**.
- **Private:** only its buyer, those with a share of it and people with **Manage ownership
  (spools)** see it. In a printer slot, others see its material, color and what is left, marked
  **Private**, and can't print with it. A request of someone it belongs to can be printed with
  it by whoever starts the print.

Its buyer can change this at any time. People with access to Spoolman itself see every spool there.

**Price:** the sum of what the partners paid, entered as their contributions. Without partners,
it's a field of its own. Mark **Free to use** below the contributions, or enter 0 as the price: the spool has no shares and its filament is never charged. The buyer can change the price until the first print; after that it takes **Manage
ownership (spools)**. A new price also changes the cost of prints already charged, so the hub
shows how many and by how much before saving. The original charges stay, and the difference
appears in the statement as a **Price adjustment**. What each owner paid changes in the same
proportion. Amounts typed by hand when closing a print stay, and so do approved forecasts of
requests not printed yet. Changing a price to 0 ends the spool's shares for good. Change prices here, not in Spoolman, or earlier prints won't follow.

Open a spool to write **Where it was bought**: a link or an address, kept in Spoolman.
Its comments are about that spool only, and are read by those who can open it. **Notes** is
Spoolman's own comment.

## Files: library, uploads and starting prints

- **Projects:** files go in a project, which keeps a model, its print files and its
  tests together. Folders only organize projects: a project can be at the top or in
  any folder, but not in another project, and can have folders of its own. Outside a
  project, an upload asks you to choose or create one, in a list of your folders and
  projects with a search.
- **To organize:** your files that have no project yet, such as those a slicer sent and
  the hub couldn't place. Nobody else sees them. Move each one to a project with
  **Move…**, or drag it there.
- **Library tab:** click **New**, or drag `.gcode`, `.gx`, `.3mf` or `.bgcode`
  files (up to 512 MB, unless an admin changed it) onto the list, to store them on the hub, in `data/library/` (the `printer-guild-data` volume in
  Docker). The hub reads the slicer header to show which printer and material
  each file was sliced for, and suggests a matching printer. **Send** copies the
  file to a printer. **Print…** sends it if needed, then opens the print dialog.
- **Pictures:** each file shows a small picture, in the library and under
  **Browse printer files** when the library has that file. It's the preview the
  slicer put in the file, or else the hub draws one: from the toolpaths for G-code
  up to 150 MB, and with the 3D preview in your browser for STL, OBJ and 3MF models
  up to 100 MB. A STEP model uses the picture of its latest slice. Anything else
  shows its file type.
- **Models and print files:** a cube before the name marks a model to slice, and a
  nozzle a file ready to print. A print file sliced elsewhere is listed below the model of
  its project whose name it starts with: `Hook_0.2mm_PLA.gcode` goes below `hook.stl`.
  Case, spaces, `_` and `-` don't matter, and the longest name wins. If two models match
  equally, nothing is linked. **Link to a model…** changes or undoes it.
- **Tests:** **Mark as test** sets test files apart, at the end of their project, with a
  flask label. It also works with several files selected. The print files of a test model count too. Printing one marks the print as a
  test, which you can change in the print dialog or in the job log.
- **Several at once:** tick files, projects and folders to move or delete them together, or
  drag them. Projects go in folders, and files in projects. Tags and tests are for files only.
- **Files that are versions of the same thing:** select them and choose **Join versions…**.
  Set the order, the last being the current version, and a name for all. Older ones are
  pinned, so their files are never cleaned up, and prints, requests and comments follow. They have to
  be of the same project, person and type, and not printing. What the hub sliced can't be
  joined: it follows its model. **Split version…**, under **Versions…**, makes a version a file
  again.
- **Uploading a newer one:** if your project has a file with the same name apart from plate,
  material, layer height, print time or a number like `(1)`, the hub asks if it's a new
  version. Files a slicer sends are always kept apart.
- **Clicking a file:** one click shows its details beside the list, and two open a
  preview. **Print…** or **Slice…** shows on the row you point at. A right click, or
  **⋯**, has everything you can do with it, also on the folders and projects in the sidebar.
  On a phone, one tap shows a file's
  details, with those buttons, or opens a folder.
- **When something fails,** the bar at the bottom says so. Click the message, or the
  triangle that is always there, for the history of errors and alerts such as a
  printer's error or little disk space. It's kept until you close the browser tab.
- **Sort:** click a column title, and again to reverse the order. Folders stay on
  top.
- **Details:** what the slicer and the hub know about a file, or what a folder
  holds. **Activity** lists what happened to it: versions, slices, prints, sends,
  renames, moves, tags and sharing. It's there for your own files and folders and
  for files you collaborate on. The ⓘ button shows or hides the details.
  They close when you go to another folder. The pin keeps them open and follows what
  you open; the padlock keeps them on the file or folder they show.
- **Rename, move and tag:** **Rename…**, **Move…** and **Tag…** in a file's menu each
  open their own window. The extension stays. A printer keeps any copy it already has under the
  old name, and the next **Send** or **Print…** uploads the new name. Prints
  already running or logged keep working, and past job log entries keep the old
  name, so **By item** lists the new name separately.
- **Folders:** listed before the files, and beside the table. The arrow next to
  **New** makes a project or a folder where you are, or uploads a folder from your
  computer with its subfolders. Drag a file, a project or a folder onto another, in the
  list or beside it, to move it; holding it over a closed one beside the list opens that.
  Searching or filtering by tag looks in subfolders too. Removing a folder never deletes
  files: what is in it moves up a level. Files sliced from a model start beside it with
  its tags. Folders and projects go 5 levels deep.
- **Delete a project:** **Delete project…** asks whether its files move to another project
  or are deleted with it. Files that others added go back to them, under **To organize**.
- **Share a project or folder:** choose **Share project…** or **Share folder…** in its menu
  and pick who gets **View and use** or **Collaborate**. It opens everything in it, now and
  later. Files aren't shared one by one. Others find it under **Shared with me**.
  - **View and use** opens the current version of each file. Who slices a model picks a
    project of their own for the result.
  - **Collaborate** also adds files, versions and slices to the project. A file added
    belongs to whoever added it and uses their space. The project's owner can organize it
    or take it out, not delete it.
  - Someone who loses access to a project leaves the files they added there, and those
    become its owner's, even if the owner has no space left.
  - Moving a file in opens it to those people, and moving it out closes it. The
    hub warns you when a move changes who can open the file.
  - A renamed or moved folder stays shared. If it joins a folder that already
    exists, that folder's sharing counts. Removing a folder ends its sharing.
- **Space:** **Storage**, below the folders, shows what your library takes up: files,
  their older versions, and what is free of your limit or, without one, of the disk. An admin can set a
  **Library limit** per user under **Settings → Users**. It counts all files the
  person owns, with older versions and sliced G-code, including versions added by
  others. Files of print requests count too while the request is open, and for 30 days
  after they're sent. Timelapses don't count. When the
  library is full, new files are refused and nothing is deleted. Deleting files
  frees space, as does the cleanup of replaced versions.
- **Tags:** click a tag to show only files that have it, and click more to narrow
  it down. Search also finds tags and folder names.
- **Search:** ignores accents, forgives a typo or two (`braket`) and takes
  abbreviations (`brkt`) in words of four letters or more. What it found is marked,
  and files with the words as you typed them come first.
- **Browse files:** opened from a printer, it looks **On the printer** or **In the
  library**, with folders, search and a list or grid. Pick a file for **Only send**
  or **Send and print…**; one that is already on the printer only has **Print…**, and
  a model has **Slice…**. Two clicks open a folder or a file's preview; on a phone,
  one tap opens a folder. Files sliced for another printer can't be picked, nor can
  models while the slicer is off.
  After **Only send**, the file is picked on the printer, ready to print.
  - Drag files onto the window, or use **Upload files**, to add them to the open
    project. Sent to a printer, print files don't go in the library: the hub only keeps a
    copy for 30 days, for the preview and to print again. It doesn't use your space.
  - Klipper, OctoPrint and PrusaLink printers take files in the open folder. Others
    keep everything in one place. A model dropped on a printer goes to the library, in the project you
    choose.
- **Print dialog:** on the Kobra X, each color in the file is mapped to an ACE
  slot. The default is the loaded slot with the same material and the closest
  color, and you can change it. Both printers have an auto-level option.
- **Without a request:** printing a file straight from a printer or the library, and
  **Reprint**, need the permission **Print without a request**. Only admins have it by
  default. Without it, files can still be sent to a printer, and approved requests
  printed from the queue.
- **Reprint** in the job log opens the same dialog. If the file is gone from
  the printer but still in the library, it offers to send it again.
- **Once the print is confirmed,** the hub opens that printer's control page. If the
  start fails, the dialog stays open with the reason.
- **Print from the queue:** **Print…** on an approved request sends the exact file
  that was approved to the printer you choose, then opens the print dialog. The
  file is sent once more as the print starts. The request leaves the queue when
  the printer accepts the print. If the start fails, it keeps its place.
- **One start at a time:** while a print is being started on a printer, nobody
  else can start one there. If the printer doesn't answer, the hub doesn't try
  again: it waits until the print shows up, or until someone looks at the printer
  and answers **Yes, it started** or **No, it didn't start** in the print dialog.

Kobra X uploads and starts follow the format validated on firmware 2.0.2.2
by [kobra-lan-cli](https://github.com/eduardobittencourt/kobra-lan-cli). The
printer must be idle to receive files.

### Formatted text

Comments, review texts, request and maintenance notes, and a spool's notes can have bold,
italic, strikethrough, titles, lists, quotes, code and links. Use the buttons above the text,
or type or paste [markdown](https://commonmark.org/help/), such as `**bold**` or `- ` for a list.
From the keyboard, <kbd>Shift</kbd>+<kbd>Tab</kbd> goes to the buttons and the arrows move between them.

They are saved as markdown, also in Spoolman, whose own page shows the symbols. The symbols
count toward the length limit. Links must start with `http://` or `https://`, and images in the
text aren't loaded: attach photos instead.

### Comments and photos

A file's details have a **Comments** tab. Whoever printed the file can comment there:
the person confirmed in the job log, or who started the print. A comment is seen by its
author and the file's owner, unless you tick **Share with everyone who can open the
file**. The owner can also let everyone who can open the file comment.

If you printed it from a request, you can comment from the request too. If its file
isn't in your library, the hub saves it there, under **To organize**, where it uses your space.

A comment can have up to 10 photos. They are made smaller in the browser, without their
location, and stored in the hub's data folder. You can change or delete your comment for
2 hours. Whoever can manage permissions can always delete the comments they see.

Two permissions apply: **Comment on filaments and spools**, and **Send photos**, which covers
files, filaments, spools and requests.

## Models and slicing

- **Library → Models:** upload `.stl`, `.obj`, `.step`/`.stp`, `.amf` or a
  `.3mf` project. A `.3mf` that already contains sliced plates goes to Print
  files instead. STL, OBJ and 3MF models get a 3D **Preview** with dimensions.
- **G-code preview:** the buttons above it color the lines by type or by filament.
  The upright slider has two handles, for the first and the last layer shown. The
  bar at the bottom goes along the last layer, or plays the print at the speed you
  pick; the time in it is worked out from the slicer's total, so it's approximate
  until the end. The see-through cone shows where the nozzle would be. Press the
  selected color button again to open or close its details: the print's time and
  filament, and how much each type of line uses; click a type to hide it. Travel
  moves, wipes and retractions are off until you tick them. Click a face of the cube
  to see the print from that side. Your browser keeps the last four big files it
  read, up to 800 MB in all, so they open faster the next time. The hub still checks
  that you may see them, and signing out removes them.
  Lines are drawn with one width, not the exact width of each. While you turn a big
  file the picture gets coarser, and sharp again when you stop.
- **Slice…** runs [OrcaSlicer](https://github.com/SoftFever/OrcaSlicer)
  (2.4.2 by default) in the `slicer` container, with the printer's profile from
  Settings (FlashForge and Anycubic printers have one preset):
  - Quality and filament lists are Orca's presets for that printer. Brands
    without their own filaments (Voron, Custom, …) get Orca's generic filament
    library.
  - The build plate defaults to the printer's own, or else the plate the
    filament has temperatures for (e.g. smooth PEI on Prusa), so beds heat
    properly.
  - STEP files are meshed to STL first with OpenCASCADE (`slicer/step2stl.cpp`,
    same tolerances as Orca's desktop app), since Orca's CLI can't read STEP.

  Slicing can take minutes: **Continue in the background** closes the window, and
  a message says when the file is in the library.

  **Basics** has copies on the plate (they're auto-arranged), infill, walls,
  supports (off, normal or tree), brim and auto-orient. **Also on this plate**
  adds other models from the library, each with its own copies: a pegboard and
  its clips, say. Everything is arranged together and sliced into one file,
  named after the models (`pegboard+clip_…`), up to 16 models and 64 objects.
  The settings apply to the whole plate. You can add any model you can open,
  including ones shared with you, but someone who only gets the print file just
  sees the names of the others. More settings are on
  their own tabs, and a number on a tab shows how many you've changed. Anything
  left blank uses what the Quality preset says, and **Reset to preset** clears
  them all:
  - **Strength:** infill pattern, top and bottom layers.
  - **Surface:** seam position, ironing, fuzzy skin and vase mode. Vase mode
    needs one solid part and one copy, and it's off again next time.
  - **Support:** the overhang angle that gets supports, whether supports can
    start on the model or only from the build plate, brim width and skirt loops.

  The dialog remembers your last choices, except vase mode.
- **Imported slicer profiles** (Settings → Slicer profiles, admins): add print
  and filament settings someone shared, or your own from OrcaSlicer, for one
  printer. They appear first in the Slice dialog's Quality and Filament lists,
  under **Imported**, for everyone. Upload any of:
  - a preset `.json` from OrcaSlicer's user folder (`user/default/process` or
    `user/default/filament`);
  - a bundle from OrcaSlicer's **File → Export → Export Preset Bundle**
    (`.orca_printer`, `.orca_filament`, or a `.zip` of presets);
  - a `.3mf` project: the print and filament settings it changed from the
    stock presets become presets of their own.

  Each imported preset builds on the stock preset it was made from and keeps
  only what it changes, so it always slices with a complete set of settings.
  Presets saved by Anycubic Slicer Next or ElegooSlicer find Orca's stock preset
  by its ID. The import says what it added and what it left out, and why:
  settings made for a different printer, printer presets (the printer's own
  settings stay stock), and presets that only use a stock one. Post-processing
  scripts are never imported. A preset with the same name as a stock one gets
  `(imported)` added; importing a preset again replaces it. Imported presets
  live on the data volume (`slicer-profiles/`), so they stay through updates.

  **Where to find profiles** on the same page links to profiles people share
  for the chosen printer, such as tuned Adventurer 5M packs. The hub links to
  them rather than shipping copies, as each stays under its author's terms:
  download one, check its temperatures and speeds suit your filament, and
  import it.
- The result lands in Print files, linked to its model. Slicing a model again with
  different settings adds a new file ending in `_v2`, `_v3` and so on, and the
  earlier ones stay. Hover a file to see what it was sliced with. All versions
  count as one item in the job log. The copy count becomes
  the job's **items per plate**, so 4 copies counts as 4 items.
  **Send & print…** goes straight to the print dialog.
- **Previews:** sliced files include preview pictures in the sizes and formats
  the printer's profile asks for, so the printer's own screen shows what's
  printing (instead of a generic file icon). OrcaSlicer's command-line slicer
  doesn't make them, so the hub draws them from the sliced toolpaths: every
  copy on the plate, in the filament colour. The same preview appears in the
  library and next to the job on printer cards; files sliced elsewhere show the
  previews they already contain. Files sliced before v0.12 have none: slice
  them again to get one.
- Kobra X slices get a `; paint_info` header line (Anycubic Slicer Next writes
  one; Orca doesn't), so the printer can report the file's color for slot mapping.
- The slicer flattens Orca's `inherits` chains into standalone presets and fixes
  one Kobra X profile value the command-line tool rejects (cut retraction 0,
  while that feature is off). When building from source, set a different Orca
  version with the `ORCA_VERSION` build argument.
- **Slicer projects:** a `.3mf` saved by Anycubic Slicer Next, Bambu Studio or
  Orca keeps its colors and which part uses which. The dialog shows them instead
  of a filament choice, and each uses the same material's profile for this printer.
  Copies stay at 1, as the plate prints as it was saved. A one-color project
  can share a plate with other models, and then uses the filament you pick; a
  multi-color one prints on its own.
- **Checking colors:** when a file uses two or more colors, the print dialog lists
  each with the slot it'll print from, warns if a slot looks wrong, and needs a
  tick before printing. Filament is charged to the slots you choose.
- Painting colors onto a model and placing parts by hand still need a desktop slicer.

## Choosing the slicer

The hub slices with OrcaSlicer in its own container, or with
[PancakeSlicer](https://github.com/zimengxiong/pancakeslicer), a slicer based on
OrcaSlicer that runs in the browser. Pick one under **Settings → Slicer connection**
(needs **Manage settings**). `SLICER_URL` on the hub container takes priority.

- **Address:** where the hub finds it. PancakeSlicer can be on any machine. The hub's
  OrcaSlicer container has to share the hub's data folder, so another address only
  works for one that does. Neither is the desktop OrcaSlicer app.
- **Address for browsers:** where people open PancakeSlicer, if it isn't the same. In
  Docker the hub may use `http://pancakeslicer:6868` and browsers
  `http://192.168.1.20:6868`.
- **Slicing** works from the same Slice dialog, with the presets saved in PancakeSlicer
  first. Automatic orientation works with one object at a time, and a `.3mf` project
  can't share a plate or have copies; open those in PancakeSlicer instead.
- **Open in PancakeSlicer**, in a model's **⋯** menu, opens it in a new tab. Each person
  gets their own project, and opens it again until the model has a new version. Add your
  printer in PancakeSlicer first: the model then opens on its plate, with its filaments.
  Without one, it stays hidden until you pick a printer there. The
  colors of a `.3mf` project aren't carried over there.
- **G-code sliced in that tab** comes back through [a key](#connecting-a-slicer), to the
  library of the person who made the key.
- **Presets:** those imported in the hub are sent to PancakeSlicer when you choose it,
  and later imports go straight there. If it has one with other values, the hub asks
  before replacing it. **Download** under Settings → Slicer profiles gives a `.json` to
  import in the desktop app.

**Access token.** If PancakeSlicer asks for a token, use one with the `admin` scope;
changing presets needs it. The hub keeps it and uses it only for slicing and presets.
**Each person who opens a model there signs in on their own:** the first time,
PancakeSlicer asks for a token, and after saving it they open the model again. Give the
token only to people you trust with all of PancakeSlicer, including its projects and
printers. Blocking someone in the hub doesn't take it away from them: change the token.

This was made for PancakeSlicer 0.6.0. A later version may change how projects are
stored, and opening models with it.

## Connecting a slicer

OrcaSlicer and PancakeSlicer can use the hub as if it were a Klipper printer. Under
**Settings → Slicer connection**, press **Create key** next to the printer. In the
slicer, choose **Moonraker** (or Klipper) as the connection type and enter the hub's
address, such as `http://192.168.1.20:3000`, with that key as the API key.

- **One key per printer:** the address is the same for all of them; the key says which
  one it is. A key works as the person who made it, only for this, and is shown once.
- **Filament in each slot:** OrcaSlicer reads the material, color and temperatures when
  you sync filaments. A roll assigned in the hub counts before what the printer says.
  PancakeSlicer only sends files; it doesn't read slots.
- **PancakeSlicer's first setup has no place for the key** with Klipper. Press **Skip**
  there, then enter it in the printer's **Connection** tab in PancakeSlicer's library.
- **Presets:** without one, OrcaSlicer picks a generic preset for the material. **Set
  preset** ties a brand and material to a preset by its filament ID: pick one of the
  slicer container's presets, read it from a preset exported as `.json`, or type it.
  OrcaSlicer needs a preset with that ID that fits the printer. A preset based on
  another shares its ID, so OrcaSlicer may pick either of them.
- **Sending files:** they go to your library. Nothing is printed, even with **Send and
  print**: start the print in the hub, where you confirm the slots.
- The slicer's own live view, camera and printer controls don't work through the hub.

## Timelapses

The hub records a timelapse of every print on printers with a camera, and the
**Timelapses** page lists them.

- **How:** camera frames during the print, plus one at the end. When the print
  finishes they become an MP4, cropped like the printer's camera (see **Crop**
  in the control panel). A **● REC** badge on the camera shows a recording in
  progress.
- **Settings,** per printer in Settings → Printers:
  - **Take a frame:** every layer (the default), every 2, 5 or 10 layers, or on
    a timer. More frames make a smoother, longer video. Printers that don't
    report layers use the timer, or every 20 seconds if you chose layers.
  - **Video length:** Automatic is 10 seconds plus 5 per hour printed, up to a
    minute, so a 4-hour print gets about 30 seconds. Or pick a set length.
  - A video can only be as long as its frames allow, as it never plays slower
    than 4 frames a second. A flat part with 15 layers has 16 frames, or about
    5 seconds, so use a timer for those: every minute on a 3-hour print gives
    about 180 frames.
  - Changes apply from the next frame, and to the video when the print ends.
    Finished videos stay as they are.
- **Size on disk:** the Timelapses page shows the total, the free space and each
  video's size. **Settings → Storage** shows the disk's space in use and free, and
  breaks down what the hub keeps, with each person's library and limit.
- **Watch, download or delete** them on the Timelapses page. Cancelled prints
  get a video too, marked as such.
- **Turn it off** with the same setting (Record a timelapse of every print).
- **Printers' own timelapses:** Klipper printers with moonraker-timelapse and
  OctoPrint printers list their videos under **On your printers**, played and
  downloaded through the hub.
- The Kobra X and Adventurer 5M Pro keep their own timelapses on the printer
  (USB export) or in the maker's cloud app, with no local way to fetch them, so
  the hub records its own.
- Frames are taken from the camera's snapshot address, or else grabbed from
  the live stream with FFmpeg (included in the Docker image). Running without
  Docker needs FFmpeg installed for the videos.

## Failure detection

The hub can watch the camera during a print for signs that it's failing: spaghetti, blobs or a
part that came loose. It's **off until an admin turns it on** for each printer, in **Settings →
Printers → Edit → Failure detection**:

- **If the print is probably failing:** *Only notify* (the default) or *Notify and pause*.
- **Sensitivity:** *High* notices failures sooner, with more false alarms.

It takes a picture every 10 seconds and goes by the trend, never by a single one. A badge on the
camera says **Watching**, **Possible failure** or **Not watching** and why.

- **The first 5 minutes** of a print never raise an alert.
- **It alerts twice at most:** when a failure looks possible, and when it's probable. Only then
  does it pause, if you chose that. It never cancels, resumes, moves or heats anything by itself.
- **Open the printer's page** to see the picture with the failure marked. If it's a false alarm,
  **Keep watching** gives it another 5 minutes without alerts, and **Silence for this print**
  leaves it alone until the end. After a pause both also resume the print, and say so. This needs
  **Pause and resume**. Resuming anywhere else keeps watching.
- **If a pause doesn't work**, you are told that the printer is still printing.
- **The pictures of alerts** stay in the print's details in the job log and are deleted with its
  record. The others aren't kept.

It can be wrong both ways, so try *Only notify* for a few prints first, and don't leave a printer
alone because of it. It learns what each camera normally shows as you print: a failure in the first
minutes of the first print with a new camera, or after changing its crop, can go unnoticed. Parts
of the picture outside the [crop](#control-panel) don't count, so cropping to the plate helps.

If the detector or the camera stops answering, the print goes on. See
[Installation](installation.md#failure-detection) for what it needs.

## My requests

**Management → My requests** lists everything you asked to print and where it is: in
review, approved, in the queue, printing or printed. **New request** opens the form.
The file can have up to 100 MB, unless an admin changed it.
The buttons above the list filter it by status, and each page shows ten requests.

- **Add to print queue** is there for approved requests that weren't printed, with a
  G-code or GX file that says its material, time and weight. If the print failed or
  was cancelled, you can add the request again.
- **Reopen** takes back cancelling a request that was already approved. The same file
  needs no new review, and you can add it to the queue again.
- **A printed request is closed.** **Request again** makes a new one with the same
  details and file, or another file, and it needs a new approval.
- A print counts once it's confirmed as made for the request. One started at the
  printer may first need confirming in the [job log](#job-log).

Open a request for its **Timeline**, by version: who sent it, who approved or rejected
it and why, with any photos. What happened in the queue and on the printer is folded.

**Request review** shows everyone's requests, to those who may see them, with
the same filters and pages. Nobody can approve or reject their own request, whatever
their permissions.

## Print queue

Everyone sees the order, who asked for each print, and its time, material, estimated
filament and filament preset. For other people's requests, members don't see the
title, file or notes.

**Remove from queue** takes your own request out; admins can take out anyone's. It
stays approved, so its owner can add it again with **Add to print queue**, at the
end. To let someone else remove any request, give them the permission **Remove any
request from the queue**. Reordering doesn't include it.

### Cost forecast

Approving a print-ready file shows what it should cost before you confirm. The hub
suggests a roll for each color, with the same material and a similar color; pick
another if needed.

- **Material:** grams × price per gram. The price is the roll's over its initial net
  weight, or else the filament's over its net weight, both from Spoolman. A price of
  zero stays zero.
- **No usable price**, or Spoolman uses another currency than the hub: enter the price
  per kg, or choose **Approve with the cost pending**.
- **Energy** is optional: enter the kWh you expect. Set the usual tariff under
  **Settings → General**. Without it, the forecast says energy isn't included.

The forecast is kept as approved: a later change of price or roll in Spoolman doesn't
affect it. A new version of the file needs a new approval and forecast. The requester
sees it in their request; other people's needs access to all costs. It doesn't charge
anyone.

## Job log

While the hub is running, it logs every print by itself: start, finish and
outcome (completed, cancelled or failed), the file name, and print time. Jobs
are saved in `data/jobs.json`.

- **Items per plate:** type how many items a plate makes into any of its jobs
  (e.g. `4`). That number becomes the default for the model, so every
  later reprint counts 4. Earlier jobs of that model that never got a
  count are filled in too.
- **Grouping:** re-slices of the same model count together. The slicer's date
  prefix, filament, layer height and time suffix are stripped, so
  `1024-1448-Bracket_plate(01)_PLA_0.2_11h0m.gcode` and
  `1021-0900-Bracket_plate(01)_PLA_0.2_11h2m.gcode` both count as **Bracket**.
- **All prints** lists every job. **By item** adds them up per model: which
  printers made it, items, plates, print hours and failures. Click an item to
  see its prints. Both follow the filters for period (today, 7 days, 30 days,
  month, year), printer, and the search box. On phones and tablets these, and
  the two buttons below, open from the side with **Filters**.
- **Reprint** starts the same file on the same printer. The button is
  enabled when that printer is idle.
- **Add past prints…** back-fills prints made before the hub was logging
  (plates × items per plate, hours per plate, date).
- **Export CSV** downloads the whole log.
- Prints made while the hub isn't running aren't seen. If the hub restarts
  mid-print, the job is still logged when the print finishes; if the print
  ended while the hub was down, the job shows as **Unknown** and you can set
  its outcome by hand.

## Maintenance

**Management → Maintenance** keeps what each printer needs: what is late, what
comes next and what was done. A plan comes due on dates (an RRULE), after a
number of printing hours, or whichever comes first. The next date follows a fixed
calendar or counts from the day it was done. Completing one can record parts,
costs, photos and receipts, and share the cost between the printer's owners.

The hour meter adds up the prints the hub watched, also failed and cancelled ones.
Set the hours the printer already had, or correct them later, under **Entries**.
Reminders follow the hub's time zone, so set `TZ`.

Click a value in the details of a record to correct it. That needs the **Edit
maintenance records** permission, except for whoever recorded it, for 2 hours.
Every change is kept in the hub's database.

## Notifications

Choosing a notification opens its page and highlights the item it is about.
The bell covers prints, printers, requests and the queue, filament, costs, the
library and your account. Opening and closing it marks the ones that only inform as
seen. One that needs action stays unseen on top until you act on it, snooze it or
archive it, and is listed under **Action needed** until that is done. Once dealt with, it moves to **Archived**. The others
move there a day after you see them.

**⋯ → Mute ones like this** turns off that kind of event, on the bell and in push, and
archives the ones you already have. Turn it back on in the settings below.

Choose the events under **Account → Notifications and events**, each for the bell
and for push. They are grouped by
subject: open a group to see an example of each. Only the ones your permissions allow are listed, and until you change
one it follows your role: operators hear about the printers and filament, members
about their own requests and costs, and admins also about changed printers and disk
space. You aren't told about what you did yourself in the hub, except when a print ends
or your password changes. A notification about something that lasts, such as a paused
print or a printer offline, is archived once that is over.

Some wait a little, so a short hiccup isn't news:

| Event | After |
| --- | --- |
| Printer offline during a print | 2 minutes |
| Print possibly stuck | 30 minutes without progress, longer on very long prints |
| Heaters left on with nothing printing | 15 minutes |
| Printer back online | 5 minutes or more offline |
| Installment due | From 3 days before |
| Little disk space left | Below both 10% and 20 GB |

A print started from the queue is for that request. Any other counts as being for a
request when the request is in the queue and the file is the same one, or has the same name if it isn't in the library. Otherwise the
requester is told when the print is assigned to the request under **Spools**.

The first time you open the hub in a browser, it asks whether you want them there as push
too. Choose **Yes**, then **Allow** when the browser asks. **Configure** opens the settings
page, where you can also turn push on or off later. It is per browser and account, stops when you sign out and comes back
when you sign in there again. Push needs the hub [over HTTPS](installation.md#https-and-remote-access)
with a trusted certificate, and the hub needs to reach the browser's push service
on the internet. On an iPhone or iPad, add the hub to the Home Screen first.

### Reviewing a print attempt

In the job log, open **Details** to see the outcome, responsible user and filament usage by roll. A possible match requires confirmation. Choose the approved request version, a user, or **External print**, enter the reason and confirm the assignment. Members with inventory reconciliation permission can review a finished print, enter the grams for each roll and explain adjustments. Leave unused rolls blank. A recorded zero means the roll used zero grams.

### Closing the cost of a print

After the filament is reconciled, people with **Manage ownership (spools)** see **Cost closing** in the same window. Nothing is charged until they confirm it.

- **Shared rolls** are charged at what their owners paid, using the confirmed debit in Spoolman. Resolve missing or uncertain debits first.
- **Energy and other material** use the prices approved with the request. Choose who paid for them. A different amount needs a reason.
- **Failed and cancelled prints** always need a reason. **Close without charging** still takes the filament off the owners' reserves, without debts.

**Your own print** is closed by someone else, who sees whether you changed its outcome or weight. Someone else also has to assign it to another person, or delete its record. If nobody else has the permission, you can do it.

If you say that a finished print of your own request wasn't completed, the request goes back to review with the same file, and can be printed again once someone else approves it.

Each print closes once. To correct the amount for energy and other material, reverse it in the statement.

### Transferring ownership

Under **Statement → Ownership transfers**, people with **Manage ownership (printers)** record who a printer share passes to, and those with **Manage ownership (spools)** who part of a spool passes to. A transfer to yourself only takes effect when the current owner accepts it, on the same page. You can't raise your own share of a printer at someone else's expense in the ownership table either.

The same goes for adding your own contribution to a spool that others already own a part of: it waits under **Ownership transfers** until everyone whose reserve gets smaller accepts it. If the spool is used or changes hands before that, record the contribution again.

### Stopping your own print

Members can cancel a print that is confirmed as made for them. The **Cancel** button appears once the print is linked to their request or assigned to them. To let someone stop any print, set **Cancel prints** to **All** under **Settings → Users**.

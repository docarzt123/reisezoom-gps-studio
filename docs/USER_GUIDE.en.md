# GPS Studio by reisezoom.com — User Guide

<p align="center"><img src="../logo-originale-mit-text/gps-studio-lockup-color.png" alt="GPS Studio by reisezoom.com" width="420"></p>

Cross-platform suite for GPS workflows (macOS · Windows · Linux). **v0.9.628**

> **🚀 New here?** Every module has its own **quick start** — via **Help → Quick Start** (or the help window) you get 3 steps with a screenshot for exactly the module you are in.

The eight modules, roughly in the order you use them:

**Collect**
- **Library** 📚 — all your tours in one place: scan folders, search, filter, build collections, statistics across all years. **This is where the app starts.**

**Repair**
- **GPX Inspector** 🔍 — repair a track: heal outliers, fill gaps, correct the elevation, move points, trim the start/end, cut out middle sections, join several recordings
  Since 08.09.2026 **Auto-heal** first smooths the data: seconds with several points (e.g. ten points per second from action cams) are spread across the second, time jumps backwards are smoothed, missing times and elevations are filled in, duplicate points and points without coordinates are removed. Before that, an analysis box shows what was found, with a tick per point. The same in the web tool "Heal GPX".
  **Since 25.09.2026 🩹 Heal shows a preview first** ("Preview — nothing changed yet": orange outliers, magenta gaps, the planned track-check steps); only **✓ Apply** changes the track, *Cancel* discards. A gap follows a path only if the path really touches both ends of the gap — otherwise it is filled in a straight line instead of letting the track jump to the nearest road.

**Enrich**
- **Geotagger** 📷 — write GPS coordinates from the track into JPG / RAW / video EXIF

**Show**
- **Animator** 🎬 — the track as an animated 3D map video (MP4, up to 4K, also with an alpha channel for editing)
- **Tour Map** 🗺 — the track as a static PNG (e.g. for YouTube thumbnails)
- **Web Map** 🌐 — interactive map as HTML to embed in your blog
- **Data Animator** 📊 — elevation, heart rate, speed or power as an animated chart video
- **Travel Route** 🛣️ — the journey there as a video: start/destination → calculated route animated, with the loaded GPX shown as a ghost

The **Overlay** tab is a placeholder for a feature that has not been built yet (see chapter 12). Above everything sits the **project** — your workbook for a tour, holding the state of all modules, earlier versions and the history.

---

## 1 · Installation

> **Mac, in short (since v0.9.688):** open the DMG and simply double-click the app. If that runs it from the download window, it shows a button **“Install into Applications and start”**. One click: it copies itself to Applications, removes older copies, ejects the download image and restarts. Dragging to Applications is no longer needed. If a download image or a second copy is still around later, the app asks once whether to tidy up.

### Download
Grab the right version for your operating system:

| Platform | File | Link |
|-----------|-------|------|
| macOS (Apple Silicon, M1 or newer) | `ReisezoomGPSStudio-macos.dmg` | https://s.reisezoom.com/gps-studio-mac |
| Windows (x64) | `ReisezoomGPSStudio-windows-setup.exe` | https://s.reisezoom.com/gps-studio-win |
| Linux (x64) | from source | see the **Linux** section below |

> **⚠️ macOS requires Apple Silicon (M1/M2/M3/…).** Older **Intel Macs are not supported** — the app won't launch on them. To check whether you have an Apple Silicon Mac, look under  → **About This Mac**: if it says "Chip: Apple M…", you're good; if it says "Processor: Intel", unfortunately not.

**On macOS & Windows you don't need to install anything extra** — `ffmpeg` and `exiftool` are bundled with the app. **Linux** runs directly from source (system packages + `python app.py`, see below).

### macOS (.dmg)
1. Double-click the `.dmg`
2. Drag & drop the app into the **Applications** folder
3. On the **first launch** macOS briefly asks once ("… is an app downloaded from the Internet. Are you sure you want to open it?" — with a note that Apple has checked it and found **no malware**) → click **"Open"**.
4. From the second launch on, a normal double-click is enough.

> The app is **signed and notarized by Apple** — the old "unverified developer" block is gone. macOS shows the one-time "Really open?" prompt for **every** app downloaded from the web (even signed ones), and only the first time.

If macOS unexpectedly says "damaged and can't be opened" (e.g. after an incomplete download):
```bash
xattr -dr com.apple.quarantine "/Applications/Reisezoom GPS Studio.app"
```

**Uninstalling (macOS):** quit the app (⌘Q) and move `Reisezoom GPS Studio.app` from **Applications** to the Trash. To also remove settings and caches, delete (Finder → ⌘⇧G → paste the path): `~/Library/Application Support/Reisezoom GPS Studio/`, `~/Library/Caches/com.reisezoom.gpsstudio/`, `~/Library/WebKit/com.reisezoom.gpsstudio/` and `~/Library/Preferences/com.reisezoom.gpsstudio.plist`. With a cloud archive: delete the entries "Reisezoom GPS Studio (Cloud-Archiv)" in **Keychain Access**. **Your library** (tours, projects) lives in the folder you chose on first start — it is deliberately left alone.

### Windows
1. Double-click `ReisezoomGPSStudio-windows-setup.exe`
2. SmartScreen dialog: **"More info"** → **"Run anyway"**
3. Click through the setup wizard (choose language → confirm path → optional desktop shortcut)
4. Done — the app launches automatically and adds a Start-menu entry
5. On the first render the app still downloads Chromium (~150 MB, one-time, takes 1-2 min)

> **Want to be extra safe?** The Windows version is not (yet) signed. If you like, you can check the downloaded `.exe` beforehand with a service like [VirusTotal](https://www.virustotal.com) — the builds come from an automated GitHub pipeline with no manual intermediate steps.

Uninstall like any other Windows app: **Control Panel → Apps & Features → Reisezoom GPS Studio → Uninstall**.

Settings and caches live in `%APPDATA%\Reisezoom GPS Studio\` — to remove everything, delete that folder by hand after uninstalling. The library stays where you created it.

### Linux (from source)

There is **no ready-made download** for Linux — the app needs the system's WebKit/GTK components there, which cannot be packed reliably into a single file. So it runs straight from the (open) source code. **Walked through on 13.10.2026 on Ubuntu 24.04 (x86_64):** start, creating the library and a finished video.

**1. System packages** (once):

```bash
# Ubuntu / Debian (tested: Ubuntu 24.04)
sudo apt install git python3 python3-venv python3-gi python3-gi-cairo \
                 gir1.2-webkit2-4.1 libwebkit2gtk-4.1-0 libimage-exiftool-perl

# Fedora (not tested)
sudo dnf install git python3 python3-gobject gobject-introspection \
                 webkit2gtk4.1 python3-cairo perl-Image-ExifTool

# Arch (works — confirmed by users, October 2026)
sudo pacman -S git python python-gobject webkit2gtk-4.1 perl-image-exiftool
```

You don't need ffmpeg separately — it comes with step 2.

**2. Download and set up:**

```bash
git clone https://github.com/docarzt123/reisezoom-gps-studio.git
cd reisezoom-gps-studio
python3 -m venv --system-site-packages .venv   # --system-site-packages → the venv sees the system GTK (gi)
source .venv/bin/activate
pip install -r requirements.txt
```

**3. Install the render browser once.** On **Ubuntu / Debian** in one step (asks for your `sudo` password, because Chromium needs a few system libraries):

```bash
python -m playwright install --with-deps chromium-headless-shell
```

On **Arch** and **Fedora**, `--with-deps` does not work — it calls `apt-get` internally. Get the libraries with your own package manager there and install the browser without `--with-deps`:

```bash
# Arch
sudo pacman -S --needed nss at-spi2-core libcups libdrm libxkbcommon libxcomposite libxdamage libxrandr mesa pango alsa-lib
# Fedora
sudo dnf install nss atk at-spi2-atk cups-libs libdrm libxkbcommon libXcomposite libXdamage libXrandr mesa-libgbm pango alsa-lib

python -m playwright install chromium-headless-shell
```

**4. Start:**

```bash
python app.py
```

On the first start the app asks where the library should live (suggestion: the folder `reisezoom-gps-studio/Bibliothek`). After that, every time: `cd reisezoom-gps-studio && source .venv/bin/activate && python app.py`.

**Updating:** in the folder run `git pull` and `pip install -r requirements.txt` — your library and settings stay untouched.

**Good to know:**
- **Not the Windows version under Wine** — it needs WebView2 and .NET and does not run there. The way above is the right one.
- **Crash right at start** with `has invalid format` in the terminal: that was a menu bug under GTK, fixed since 13.10.2026 — just update (`git pull`).
- Without ExifTool, JPEG, TIFF and HEIC photos still work (built in); only RAW files (CR3, NEF, ARW, RAF, RW2, ORF, DNG, PEF, RWL, SRW), video metadata and writing GPS into HEIC need exiftool.

---
---

## 1a · Your library 📚 (since v0.9.640) ⭐

**Where GPS Studio keeps your tours — and why it matters.**

On the very first start, GPS Studio asks in three steps where your
**library** should live. That is one folder holding everything: your tours,
your projects, your collections. The default suits most people; if you need
space, put it on an external drive or a NAS. You can move it later at any
time (Settings → Library → *Move to another location*) — the app really
moves it, it does not start over.

**Only its own files (since v0.9.718).** If you choose a folder that already contains other files (e.g. the top folder of an external SSD with videos), GPS Studio creates its own subfolder *GPS Studio Bibliothek* inside it. When moving, only GPS Studio's own files are taken along and removed from the old location — your other files stay where they are.

**GPS Studio's trash (since v0.9.718).** Whatever GPS Studio deletes or overwrites — a tour version, a project state, a replaced file — first goes to the `_papierkorb` folder in the app folder (macOS: `~/Library/Application Support/Reisezoom GPS Studio`, Windows: `%APPDATA%\Reisezoom GPS Studio`). It stays there for 14 days; `HERKUNFT.txt` next to it says where it came from.

**Cloud folders will not work.** Dropbox, iCloud Drive, OneDrive and Google
Drive swap files out mid-write, which corrupts the database. GPS Studio
refuses such locations and says why. External drives and network shares are
fine.

### What this means for your folders

Your watched folders stay as they are — from now on they are the **source**
new tours come from. Once a tour is in the archive, GPS Studio holds its own
copy. Two consequences:

* **Tidying up out there loses you nothing.** The tour stays in the archive,
  just marked as having no source file any more. The *source missing* filter
  finds those when you want to clean up.
* **GPS Studio never writes to your files.** Healing a tour in the inspector
  creates a new **version** in your library — your original file stays
  untouched. If you need the healed file outside the app, use *Export
  version …*.

### Several libraries — keeping work and testing apart (since v0.9.690) ⭐

You can keep more than one library and switch between them.

* **Give it a name:** Settings → *Library & Cloud* → **Name of this library**
  (say "Work" or "Test"). The name lives inside the library itself and travels
  with the folder.
* **Seeing which one you are in:** the name of the open library sits at the top
  of the archive. Clicking it opens the management.
* **Switching:** the list **Known libraries** holds every library GPS Studio has
  opened. *Open* switches (the app restarts for it), *Remove from list* only
  forgets it — **nothing on disk is ever deleted**.
* **Backup as ZIP:** *Create backup …* packs the whole library into a ZIP whose
  name carries a timestamp, so an existing backup is never overwritten. Without
  the tick, thumbnails and the rolling database copies stay out: both are
  rebuilt by themselves and the file gets much smaller. With *Include
  everything* you get a complete image.

### When the library is not there

If it lives on an external drive that is not connected, GPS Studio says so on
start and offers *Search again* or *Choose another location*. It **never**
silently creates an empty new library — your data is not gone, it is just
out of reach.

**"Library is already open"** means a lock file says another GPS Studio has it
open. If the app was not closed cleanly last time (crash, computer off,
network drive gone), that is just a leftover — choose **Open anyway …**. The
app asks once, because two instances open at the same time would overwrite
each other's data.

**Choose another location** opens a library that already lives there. If
there is none, GPS Studio asks whether to create a new, empty one — and tells
you where the current one stays. If you picked the wrong folder, go back via
**Settings → Library**: **Open another library …** or one click on
**Recently used libraries**. None of this moves or deletes anything.

### Versions of a tour

A tour can have several versions: as recorded, healed, trimmed. In the
archive the card shows „V3" when there are three; the list is in the detail
column. What matters for your videos:

* **A project stays on its version.** Healing the tour later does not shift
  anything in a finished video — signs and keyframes stay where you put them.
* The project then offers *⬆ newer version* and you decide whether to move.
  You can also switch **back** to an older version.
* Versions no project uses can be deleted individually. The newest cannot —
  it is the tour.

Each version in the list carries up to four small buttons:

| Button | What it does |
| --- | --- |
| ↩︎ | Bring this version back — it is placed at the end of the chain as the **newest** state, nothing is lost. |
| 🎬 | Set a project to this version. A list opens with the projects attached to this tour and the version each one currently uses. |
| ⬇ | Export this version as a GPX file — the way out, now that GPS Studio no longer writes into your files. |
| 🗑 | Delete this version. If a project depends on it, nothing happens and the app tells you which one. |

Even if you only **correct the elevation** (e.g. “Load elevation profile from map”) or **repair times**, **Replace in archive** creates a new version (since v0.9.798). The list then says “Elevation corrected”, “Times repaired” or “Elevation and times corrected”. From then on the archive and the Track-Check show this state; your original file stays untouched. ↩︎ brings back the previous version at any time; if nothing changed, GPS Studio creates no new version.

Clicking the row itself shows the figures of **that** version above —
otherwise two versions of the same tour look identical.

---

## 1b · Beginner's guide: from download to your first video 🚀

This chapter is for your very first day. It runs straight through — install, load a track,
first picture, first video. Everything else in this manual is reference material; here is only
what you actually need.

It grew out of real questions from beginners. If you get stuck, remember the **step number** —
that is the fastest way to get help.

### Step 1 — Install and open

The download lives at [reisezoom.com/downloads/gps-studio/latest](https://reisezoom.com/downloads/gps-studio/latest/);
the detailed instructions are in chapter 1.

- **macOS:** open the DMG, drag the app into Applications, double-click it. On first launch
  macOS asks once “Are you sure you want to open it?” → **Open**. That happens with every app
  downloaded from the internet, and only the first time.
- **Windows:** run the setup, confirm SmartScreen with **“More info” → “Run anyway”**, click
  through.

On first launch you are asked whether you want to work with or without a Mapbox token.

### Step 2 — The question about the Mapbox token

This is the only hurdle at the start, and it decides what you can do:

| | without token | with token (free) |
|---|---|---|
| View, repair and join tracks | ✅ | ✅ |
| Geotag photos | ✅ | ✅ |
| Tour map as a picture | ✅ (standard map) | ✅ (satellite & 3D too) |
| **Video with the Animator** | ❌ | ✅ |

**If you want a video, you need the token.** It is free, takes two minutes, and chapter 2 walks
you through it. Without it the Animator later says “Render needs a Mapbox token” — that is not
a malfunction, it is exactly this missing detail.

You can add it any time: **⚙ top right** (on macOS also via menu → Settings).

### Step 3 — Load a track

The track bar sits at the top. Two ways:

1. Click **“📁 Choose track file …”** and pick your file, **or**
2. simply drag the file onto the window.

They do not have to be GPX files — FIT (Garmin, Wahoo), TCX, KML/KMZ, GeoJSON, NMEA, IGC (flight recorders) and the
`.srt` files of DJI drones and the `.dat` GPS files of dashcams (e.g. Vantrue) are read as well and converted in the background.

After that the tour name appears at the top with distance, duration and ascent. **The loaded
track applies to every module** — load it once, then switch between the tools freely.

> **Many files instead of one?** If your trip exists as one file per day, do step 7 first — it
> turns them into a single tour.

### Step 4 — Which module do you need?

The tools sit in the top bar. What you are after decides:

| You want … | Module |
|---|---|
| a **picture** of the tour for a blog, photo book or print | **Tour map** |
| a **video** that draws the route | **Animator** |
| **photos** stamped with the coordinates of the tour | **Geotagger** |
| to **repair** a track or **join** several | **GPX Inspector** |
| an overview of **all** your tours | **Library** |
| heart rate, elevation or speed as a **chart video** | **Data Animator** |

Start with the **tour map**. It is done in two minutes and shows you straight away whether your
track is complete.

### Step 5 — First result: the tour map

1. Click **“Tour map”** at the top.
2. Wait a moment for the map to build — your route is on it.
3. On the left under **“🗺️ Map”** → **“Style”**: satellite looks great in the mountains, the
   standard map is easier to read in cities.
4. Bottom left, click **“🗺 Render map as PNG”**, choose a location and a name.
5. A few seconds later the PNG is ready — **“Show in Finder”** takes you to it.

Are all the days of your trip on the picture? Then the track is right and you can move on to
the video.

### Step 6 — Your first video with the Animator

Four steps, no more than that the first time round.

1. Click **“Animator”** at the top and wait for the map.
2. On the left under **“🎬 Video settings”**, set **“Animation (s)”** — how long the video
   should be. Twenty seconds is plenty for a day trip; for a two-week journey take **40 to 60**,
   otherwise the line races across the screen. Or switch to
   **“Real time ÷ factor”** below it: the animation gets a real time reference —
   a 6-hour tour ÷ 100 runs 3:39 minutes, the math is shown live. Needs
   timestamps in the track; without them the mode stays grey.
3. Leave **“Resolution”** at **1920 × 1080**. That is enough for YouTube, television and photo
   books; 4K barely looks better and takes several times as long to compute.
4. Below the map, hit **“▶ Preview run”**. The program flies the route once, exactly as the video
   will look — **without** computing anything. If the pace is off, change the number from step 2
   and run it again. It costs nothing.
5. Only when you like it: **“▶ Render video”** (at the bottom of the same section), then choose
   a location and a name.
6. Now it computes, with the progress shown as it goes. This takes **a few minutes** — you can
   keep using the computer, just leave the app open.
7. At the end **“▶ Play”** and **“Show in Finder”** appear.

Everything else — map style, tilt, track colour, the on-screen numbers, signs, keyframes — is
fine-tuning for later. Chapter 3 explains it at leisure.

> **Rule of thumb:** preview run first, render second. The preview run shows in seconds what the
> render produces in minutes.

### The speed lane — holding and slowing down

Below the map lies a narrow lane labelled **⏱ Speed**. The idea behind it is simple:
**your video is a sped-up version of your tour.** A base speed-up says how much — "140
times real time", or for tours without timestamps "so many kilometres per second of
video". The length of the video follows from it. The line right under the lane keeps
telling you: the speed-up, the total length, and how much of it is track and how much
standing still.

The lane sits **above** the keyframe lanes and is **tiled without gaps** — like the
retime editor in Final Cut above a clip. Each tile says what applies there and for how
long: "1.0× 6.0 s" for the base speed-up, "⏸ 4.0 s" for a hold. So you see at a glance
what lies where.

You put two things into the lane:

- **Hold** — **double-click on free space** (or right-click → "Hold here"). The track
  stays at this spot while the video runs on. A hold **lengthens** the video by its
  seconds. In the editor (double-click the hold) you set how long it holds and what the
  camera does meanwhile: stand still (then your keyframes apply) or slowly orbit the spot.
- **Section** — drag from left to right. This part of the track runs at its own factor
  against the base. **0.5× means half as fast** — and therefore needs twice the video time.

A **single click** creates nothing, it only moves the scrubber — so no holds appear by
accident. Drag a hold at its **edges** to make it longer or shorter; the tile grows with
you right away, and the line under the lane shows the seconds as you go. **Right-click**
opens a small menu: on an entry **Open** and **Delete**, on free space **Hold here** or
**Slower section here**.

**Every entry is drawn as wide as it lasts in the video.** A five-second hold in a
22-second video is nearly a quarter of the bar — so you see directly how much time it
costs. Hatched, dashed bands come from other settings and cannot be touched here:
**lead-in** and **hold** from the video settings, and for a journey the **transitions**
between the stages.

If you instead type a wanted length into **"Animation (s)"**, the program recomputes the
base speed-up to match — holds included. "Make it 20 seconds" really gives 20 seconds.

> **With several stages** (arrangement "in sequence") the lane is locked and only
> displays: there the **stage lengths and transitions** make the schedule, see the next
> section.

### Several stages: order, duration and transitions

When several tours come into the project together ("in sequence"), they are listed on the left
under **"Tracks"** (right below the map) as numbered entries — the first track too, even if it
is the only one. Each entry shows its colour (that is also where you change it), its name and
its controls below:

- **Duration** — empty (**auto**) means this stage gets its share of the animation length by
  size. Enter a number and it gets exactly those seconds; the others share what is left.
- **Name** — click, type, Enter: the stage is called that from now on. The file on disk
  stays untouched; the name belongs to the project.
- **↑ ↓ ✕** — change the order or remove the stage. Faster with many stages: the buttons
  **"by date"**, **"by name"** and **"⇅"** above the list.
- **▸ Look** — opens the look of **this** track below the entry (see "The look of each
  track" below).
- Between two stages sits the **transition**: **Cinematic flight** (zooms out, flies across,
  zooms back in), **Straight line** (travels straight), **Pause** (nothing moves: the picture
  and the running dot stay at the end of the stage, the hold stays in the timeline, the picture
  only jumps with the next stage) or **Cut** (jumps without anything in between). The seconds
  next to it apply to this one transition only; empty means "the shared cinematic flight
  length at the very bottom".

In the **speed lane** above the timeline every stage gets its own tile with its name and its
colour — there you see which stage runs at which point of the video and how long it lasts.

**The transitions are added to the animation length.** That is why the list shows below it how
long the video really gets — split into stages and transitions. The line turns orange when the
flights outweigh the stages or when fixed stage durations leave the other stages almost no time;
then it also says how much each remaining stage gets. Every stage keeps at least three tenths of
a second — better a slightly longer video than a stage that rushes by invisibly.

### Adding tours to an open project

More tours join an open project in two ways: at the bottom of the **"Tracks"** section (right below the map; every track is an entry there, colour included, the first one too) in the sidebar via **"Add tour"**, which opens a picker from the
**archive** (thumbnail, date and kilometres per tour; search and filters as in the archive:
collection, year, activity, length, sort, favourites; tick several, tours already loaded are greyed out), or by
selecting tours in the archive and handing them to the animator while the project
is open. If a tour is not in the archive yet, **"Import file …"** in the picker
adds it to the archive first and ticks it right away (FIT, KML and the like
included). The section
is there even with a single tour since v0.9.682. Every tour becomes a
group at the end of the chain; drag it in the timeline to place it elsewhere.

### The look of each track (since v0.9.683)

Every entry under **"Tracks"** has a **✎** (since v0.9.783 it opens on the right, before it was a **▸** unfolding in the
list) that opens the editor of **this** track: colour, width,
line style (solid, dashed, dotted, dash-dot, tube) with spacing, shadow, glow, the point
reduction in percent and the **running dot** (show, ball, arrow in travel direction or a
vehicle, size; "arrow smoothing" applies to all arrows). You pick the shape as a picture tile; below it,
  **Pick the moving dot in three steps (since v0.9.886):** at the top you choose the area — dot, car & rail, two wheels, on foot,
  winter, water or air. Below it you see what is available there, and in the 3D tab the **models** open right under the tile you
  picked. There are more than 80 in total: tourer, sport bike, adventure bike, cross, chopper, scooter and sidecar for the
  motorcycle; road bike, e-bike, touring bike, cargo bike, recumbent, tandem and mountain bike for the bicycle; snowboard, cross-country,
  skating, biathlon, ski touring and ice skates for winter sports; new are **skates & scooters** (inline skates, skateboard,
  e-scooter), plus hikers with or without a pole, with a dog or a pram, kitesurfer and wing surfer (under “SUP & surfing”), canoe, rowing boat, rafting, steam engine, tram, glider and more. The small number
  on a tile tells you how many models it has; your current choice is shown at the very top. Below the picker you see your moving dot large: 3D models turn and move as in
  the video, and you can turn them with the mouse. While the map preview is playing, the model stands still. The stage editor
  has the same picker.
**Two tabs, 2D and 3D (since 2026-11-08):** above the tiles you choose **2D** (ball, glowing dot, arrow, the vehicles as picture
or symbol, your own picture — with the vehicle look below) or **3D** (the 25 vehicles as 3D models; with the 3D tube also comet
arrow, comet, 3D arrow and 3D puck first; car shape, drone type and motion speed in the track editor). Clicking a tab only shows its tiles;
a tile makes the choice.
**"Vehicle look (all vehicles)"** offers twelve tiles (2D tab only): badge (the drawn symbol), **symbol** (since v0.9.792, see below) or photorealistic, pencil &
watercolour, comic, pictogram, engraving, neon, pixel art, blueprint, paper, clay. These pictures are drawn
from above, lie flat on the map and turn with the direction of travel — on planned stages too. **Symbols for every way of
travelling (since v0.9.792):** 25 simple top-down symbols — car, motorbike, camper van, expedition truck (since v0.9.884), bus, bike, mountain bike, hiker,
runner, skates (since v0.9.886), wheelchair (since v0.9.884), horse rider, ski, reindeer sleigh (since v0.9.883), train, boat, sailboat, ferry, kayak, SUP, plane, helicopter, drone, paraglider, hot-air balloon. They
lie flat on the map and turn with the route. **3D model (new, 3D tab):** the same 25 kinds as real 3D vehicles that stand on the
map, turn with the camera and tilt on slopes; hikers, runners, cyclists, riders, paddlers and wheels move with the ride
(along the distance covered; when the dot stops — photo stop, end — the figures settle into a resting pose: the hiker
stands upright, pedals level, paddle still; the helicopter rotor, the drone's rotors and the balloon's burner keep going). **Motion speed (3D models)** in the track editor (0.25–3×) sets
the base pace. Two colours of your own come from **"Vehicle colours" → Fixed colours** (body and accent), the size from
**Size**. For the car, **"Car shape"** offers nine: estate, small car, saloon, SUV, sports car, convertible (with driver),
pick-up, minibus, off-roader. For the **drone** (since 2026-11-10) the same row is called **"Drone type"** with six
shapes: travel drone (folding arms), mini with prop guards, FPV with ducted props, FPV racer, 360° drone (one lens on top,
one below) and pro camera drone. For the **camper** (since v0.9.872) it is **"Camper shape"**: coachbuilt (over-cab), high-roof camper van or (since v0.9.875) a boxy T3-style camper bus with pop-up roof. For Christmas (since v0.9.883) there are two new ones: the **reindeer sleigh** as a moving-dot shape of its own (a tile in 2D as a symbol and in 3D as a model: a walking reindeer, Santa at the reins, sack and presents in the back), and **Santa Claus** on foot (3D tab, area "Winter"; red coat, sack over the shoulder). The coat stays red; your colours go into the sleigh, the runners and the presents. The **wheelchair** (since v0.9.884) is an active wheelchair: the person pushes the hand rims in time with the ride and rests the hands on the thighs when standing still; colour 1 is the frame, colour 2 the clothes. The **expedition truck** (since v0.9.884) is a high all-terrain truck with a living cabin, spare wheel, sand boards and solar panels; colour 1 is the cab and cabin, colour 2 the stripe, sand boards and jerrycans. **On slopes (since v0.9.884)** all moving dots lie on the terrain, lengthways and sideways, instead of cutting into the map: vehicles up to 45°, people on foot only half as much, boats and aircraft stay level. The flat symbols and pictures that turn with the route tilt too. **When the camera zooms out (since v0.9.884)** to the whole tour, the moving dot gets smaller, like the track line: to roughly two thirds with **"Scale with zoom"** at 50 % (look panel of the main tour). While travelling it always has exactly the size you set; at 0 it stays the same size everywhere. They are coloured like the symbols (line colour or fixed colours). Also in
the air and on the 3D tube (head “Like the moving dot”). Needs the free maps — with Mapbox and for further tours the
symbol is shown. Below you choose the **symbol colours** (for all of them): **Line colour**
uses the tour's colour with a matching accent, **Fixed colours** two colours of your choice (body and accent, “Default”
= slate and mint). The new ones from camper van on exist only as symbols — with another look they still show their
symbol. **Own picture (since
v0.9.790):** the last tile uses a picture of yours as the running dot — your camper, your motorbike, an avatar. A click
opens the picture choice (PNG, JPG, WebP, HEIC); **Badge** shows it round in the line colour like the vehicles, **Free**
the picture itself (a cut-out PNG keeps its shape). "Turns with the direction of travel" lays it flat on the route,
otherwise it stands upright. Size via the slider; preview and video look the same. Applies to the main tour; a project export takes the
picture along. If it is still missing, the ball runs instead. The separate "Line" section is gone, so
are the global "Running dot" block and the "main tour's dot shape for all" checkbox; a
new track copies track 1's look when added. This holds on every row: a tour running in
parallel on its own row carries its shadow, glow, pattern and its own dot too. **"Apply
look to all tracks …"** below the list copies from a chosen track to all others, only the
ticked fields (width, style + spacing, shadow, glow, points, running dot; colour is
unticked by default). Pace mode and pauses are time, not look, and live in the video
settings. *(Multiple track colours, the gradient by elevation or speed, still applies to
track 1 only; with 3D terrain, styled side tracks are draped like the main line.)*

### Groups in the timeline — in sequence, in parallel, or both (since v0.9.679)
**Adjusting the timeline (2026-11-08):** drag the **label column on the left** wider at its right edge so long names can
be read (double-click: default). Drag the **height** at the handle on top: the timeline grows up to 60 % of the preview and
stays there. Every row, **“Media”** too, collapses with **▾**. **Since v0.9.865 the timeline never closes anything you opened**: when space runs out, signs, overlays or sound scroll inside (the header stays). Only the detailed camera lanes close for lack of space, as long as you have not opened them yourself — the cluster above still shows every keyframe. **Overlay bars** show what they display (text, value names,
“Logo” …) before their time.


As soon as two or more tours are in the project, the speed lane above the timeline becomes
the **tour row**: every tour is a **group** and gets a tile there with its name, factor and
seconds. The gap between two tiles is the transition (✈ cinematic flight, ↗ straight line, ⏸ pause,
✂ cut), hatched bands are holds — before the content, or at the end when a group finishes
earlier than the video. A group that runs at the same time as another gets its own row
**„parallel"** below. The rule behind it: all tours of a project are the same length — the
length of the video; the arrangement lies only in where their holds sit.

Everything is done with the mouse:

- **Drag a tile** — the group moves in time. Dropped over another one, both run at the same
  time (own row). It then stays where you put it.
- **Grab a transition** — the band between two groups can be **dragged** (transition length)
  and **clicked**: pick cinematic flight, straight line, pause (nothing moves: picture and dot stay at the end of the stage, the hold stays, the picture jumps with the next stage) or cut right in the timeline. The hold
  before the first group can be dragged too.
- **Drag the edges** — the group gets longer or shorter; what is stored is the **factor**
  (0.5× = half as fast, twice the time). The following groups move along.
- **Drag up or down** — like tracks in an editing program: the row you release over lights up
  and the group slides into it. Row 1 is the **sequence**: there it runs after the group that
  starts before it, with a transition. Any other row: it stays at its time and runs in parallel;
  if something is in the way there, it slides behind it. Beyond the top or bottom row: an **own
  row**. "Into the row" and "Own row" are in the tile's right-click menu too.
- **Camera:** The **topmost** group leads the camera (🎥 on the tile). Right-click → "Camera
  follows this group" brings another one to the top; inside the row, dragging up or down does
  the same.
- **Double-click** (or right-click) opens the group: name, length or factor (type one, the other
  follows), transition, „run in sequence", the tours in the group with **„detach"**, which tour
  the camera follows, and **„merge with another group"** — the tours then run at the same time
  in one group, as a swarm.
- **◼ Show whole** (right-click or double-click → Display): the group does not draw itself but
  is visible whole for as long as its tile lasts — with fade in/out at the white dots. More in
  the next section.
- **Arrange** above the list computes everything once: **⏭ in sequence**, **∥ all from 0**,
  **🏁 finish together** (every group gets the factor that makes it arrive with the others) and
  **🕐 real time** (length and start as recorded). After that it is an ordinary arrangement you
  can keep shifting.

A project you only open and look at stays untouched; only a change writes the groups into it.
Old stage and swarm projects look as before after opening — the swarm is simply a group with
several tours now.

**Keyframes** hang on the track: set one at a bridge, insert a hold before it later or make an
earlier group longer, and the keyframe is still at the bridge. A hold can carry several
keyframes — the camera may move while the marker stands.

### ◼ Tours "Show whole" — instead of ghost tracks (since v0.9.734)

Sometimes a tour only makes sense in context: the official trail, your plan, yesterday's
loop — and on top, what you walked today. That used to be the ghost tracks. Since v0.9.734
such a line is simply a **tour set to "Show whole"**: it does not draw itself, it is **there
all at once** — for as long as its bar in the timeline lasts.

**How to add one:**

- In the animator, **＋ Add tour** and click **◼** on the tour in the Tracks list. If the tour
  shares a group with others, it becomes its own group — the others keep animating. Click ◼
  again to make it animated.
- In the **archive**, every tour offers **◼ As whole tour** (also in the map popup and the
  right-click menu, several with ⌘/Ctrl-click). The tour goes into the animator without
  replacing the main track.
- In the timeline, right-click the tile → **◼ Show whole** / **▶ Animated**, or double-click →
  **Display**.

**When and how long:** dragging the tile sets **from when** the route is visible; the right edge
sets **how long**. All the way right = until the end of the video (it then grows with the
video). The two white dots on the tile are **fade in** and **fade out** — drag them to change
the duration. In the group window (double-click) you pick the kind: **Cut**, **Fade**
(opacity), **Pop in** (the line grows with a small overshoot, like the overlay boxes) or **Both**.

**What a whole tour does not do** — it is a backdrop:

- It does **not make the video longer**; the length comes only from the animated tours.
- It is **not** counted in the stats boxes and is **not a stage**.
- It has **no moving dot** and lies **below** the animated tours.
- The **main tour** always draws itself — to show it whole, load another tour as the main tour.

**Example** (Marc's wish): Teide pops in, a second and a half later Vilaflor, and from 3 s on
Pico Viejo starts drawing. Teide from 0 s with "Pop in", Vilaflor from 1.5 s with "Pop in",
drag the main tour to 3 s in the timeline.

**Look:** as for any tour, in the **▸** panel below the entry — colour, width, line style
(dashed etc.), shadow, glow and, new, **opacity** (for all tours).

**Old projects:** ghost tracks turn into tours set to "Show whole" over the whole video when the
project is opened — with their colour, opacity, width and dashes, hard without fades, as they
looked before. If a ghost track was a tour already in the project, that tour gets **"Show the
whole route faintly"** switched on. A file that can no longer be loaded stays as a background
line (the section "👻 Old ghost tracks" is then still shown).

### Show the whole route faintly — for every tour (since v0.9.734)

The former "ghost track" (the whole route faint in the background, the line draws on top) now
belongs to **every tour**. In a tour's **▸** panel: **Show the whole route faintly**, plus
**opacity** (5–80 %, default 30 %) and **colour** (default: the tour's colour). For the main
tour these are the same settings as before.

**Dashed (since v0.9.782):** for the main tour there is also **Dashed** — the way still to come then lies as a dashed
line under the drawn line. **New projects** start with the faint route, dashed; older projects stay as they were. If
the line itself has a pattern (dashed, dotted …), the faint route takes that pattern.

### Step 7 — Joining daily files into one tour

The most common case on a trip: one recording per day, but you want the whole journey.

1. Open the **“GPX Inspector”** module.
2. Load the **first** daily file at the top.
3. Scroll down the left column to **“Join tracks”**.
4. Under **“Insert”** choose **“by time of day”**. Then the order does not matter — the program sorts
   the days by their timestamps itself.
5. Leave **“Pause in between”** at 0.
6. Click **“Append another track …”** and pick the second daily file. Repeat for every further
   day; the tour grows on the map with each one.
7. At the bottom click **“Save healed track …”** and store the whole tour as a new file, e.g.
   `sweden-2026-complete.gpx`.

Then load that file in the bar at the top — and carry on with step 4.

> **About the gaps between days:** you were not recording overnight, so a piece is missing. The
> program deliberately draws **no line** there and does not count the gap as distance travelled.
> Your total kilometres are therefore correct and there are no false straight lines across the
> map. In the video the camera jumps at those points — that looks like a scene change and is
> intended.

### Step 8 — When something gets stuck

- **“Render needs a Mapbox token”** → step 2, the token is missing.
- **Map stays black or empty** → wait a moment; on Windows the app downloads Chromium once
  (~150 MB) before the first render.
- **Video is too fast** → increase “Animation (s)”, run the trial again.
- **A day is missing from the whole tour** → in step 7 one file was not appended; the point list
  in the GPX Inspector shows where the tour ends.
- **Otherwise:** **Help → Report a problem** in the app. There you can drop the log onto your
  desktop with one click and send it along — that saves a lot of guesswork.


## 2 · Getting Started

### Choosing a map provider — free, MapTiler or Mapbox (since v0.9.651) ⭐

**In short:** you no longer need a key. The app ships with free satellite
imagery and maps, and videos made with them may be published.

**Why.** Mapbox only permits publishing videos that contain its map content if
you have purchased video rights (Mapbox Product Terms §1.7 "Print or Video
Use"). So the old default style was unsuitable for YouTube, Instagram etc.
Since v0.9.651 you choose the provider — the same list on every map in the app.

**The list (Animator, Tour Map, Inspector, Geotagger, Archive, Web Map):**

| Group | Styles | Rights |
|---|---|---|
| **Free · video allowed** | **Satellite (free, country picks itself)**, Map Liberty/Bright/Positron (OpenFreeMap), the eight looks | no key, videos allowed, attribution is placed in the picture automatically (Italy, Baden-Württemberg, New South Wales and Alaska are left out: there is no documented permission for videos for their aerial imagery — Sentinel-2 is used there) |
| **Free · mind the server rules** | OpenStreetMap, OpenTopoMap | the licence allows videos (OpenTopoMap: CC BY-SA, the map counts as adapted); the servers only allow frame-by-frame rendering by arrangement — or with your own tile server |
| **Free · not for videos** | CyclOSM, Humanitarian | the OpenStreetMap France server only serves non-commercial sites — fine for viewing, not for published videos |
| **MapTiler · your own key** | Satellite, Satellite + labels, Outdoor, Topo, Streets | free key at cloud.maptiler.com; videos allowed for channels up to 100,000 subscribers; the free plan is non-commercial only |
| **Mapbox · video only with purchased rights** | Satellite (3D), Satellite + streets, Outdoors, Streets, Light, Dark | token required; publishing videos only with purchased video rights |

Every service in detail — licence, permission for videos, on-screen credit, date checked — is listed in the **source register** in the settings under **Maps**. This is our reading, not legal advice.

**Satellite (free)** uses the official aerial imagery of the national mapping
agencies — usually sharper than Mapbox (20–50 cm): 15 German states (Baden-Württemberg is
currently missing, Hamburg included since v0.9.887), Austria, Switzerland, Luxembourg, the Netherlands, France,
Spain incl. the Canaries, Portugal, Czechia, Poland, Estonia, Japan and
the USA. Which source is active is shown below the style field ("Aerial
imagery: Brandenburg"). Outside the coverage the app quietly falls back to the
OpenFreeMap map with 3D terrain — and tells you so in the same place.
The **"Show on map"** switches (places, roads, POIs, transit, borders) work here too: OpenFreeMap label layers (OpenStreetMap data, free, no key) sit on top of the imagery, the same in preview and video. Not in the web-map exports. If the imagery looks dull, use the **"Imagery look"** group: saturation, contrast, brightness and hue (default 25/8/0/0, "Default" resets) — imagery only, same in preview, video and web map. Since 17 Sept 2026 there is also **Relief** (light and shadow from the terrain data over the imagery, default 0 — the looks switch it on), **Remove haze** (takes the blue veil out of satellite imagery, default 0) and a **Look** selector at the top: "Natural", "Vivid" or "Cinematic" set all sliders to a tuned set; move a slider afterwards and it reads "Custom" again. Relief and haze apply to preview and video, not to the web map.

**3D terrain** now works with every source: Mapbox styles use Mapbox terrain,
MapTiler styles MapTiler's, all free styles the AWS terrain model (Mapzen). The
terrain is tied to the style — a video without Mapbox contains no Mapbox data.

**Settings → Map providers:** default style for new projects (factory setting
"Satellite (free)"; existing projects keep their style), Mapbox token, MapTiler
key and the **tile cache** (default 2 GB; "Clear" button). Downloaded tiles stay
on disk, so the second render of the same area is faster.

**Before a video render with a Mapbox style** the app reminds you of the rights
situation once per session. It blocks nothing: if you own the rights or only
watch privately, just render on.

**Important for publishing:** the source attribution at the bottom right of the
picture is part of the video. Please don't crop it away — Mapbox, MapTiler and
the mapping agencies all require it.

### Map sources & keys — where the maps come from, what they cost, what you may publish 🗺️

**In short:** without any key you get satellite imagery, maps and 3D terrain — and you may publish the videos. You only need keys for **MapTiler** (free) and **Mapbox** (free, but videos only with purchased rights).

| Source | Key? | Cost | Publish videos? | Attribution in the picture |
|---|---|---|---|---|
| **Satellite (free)** — official aerial imagery | no | free | yes | automatic (e.g. "Aerial imagery: PNOA © IGN España") |
| **OpenFreeMap** (Liberty, Bright, Positron) | no | free, no limit | yes | automatic (© OpenMapTiles, © OpenStreetMap) |
| **OpenStreetMap, OpenTopoMap, CyclOSM, Humanitarian** | no | free (community tile servers, please no bulk use) | yes | automatic |
| **3D terrain** (AWS Terrain Tiles / Mapzen) | no | free | yes | automatic ("Terrain: Mapzen/AWS Terrain Tiles") |
| **MapTiler** (Satellite, Hybrid, Outdoor, Topo, Streets + its own terrain) | **yes** | free plan (100,000 tile requests/month, **non-commercial only**); Flex from about $30/month | **yes, up to 100,000 subscribers** (Cloud Terms §5) | automatic (© MapTiler © OpenStreetMap contributors) |
| **Mapbox** (Satellite 3D, Satellite + streets, Outdoors, Streets, Light, Dark) | **yes** (token `pk.…`) | free tier 50,000 map loads/month, credit card at signup | **only with purchased video rights** (Product Terms §1.7) | automatic (© Mapbox © OpenStreetMap) |

> ⚠️ **The attribution at the bottom right of the picture is part of the video.** Please don't crop it away — every source requires it, Mapbox and MapTiler explicitly.

> ⚠️ **My understanding, not legal advice.** Everything in this chapter — table, recommendations, hints in the app — is my reading of the providers' terms as of September 2026. Terms change, and I may be wrong. Read them yourself before publishing and decide for yourself:
- [Mapbox Product Terms (§1.7 Print or Video Use)](https://www.mapbox.com/legal/product-terms)
- [Mapbox Terms of Service](https://www.mapbox.com/legal/tos)
- [MapTiler Cloud Terms of Service (§4 Free plan, §5 Limited Videos)](https://www.maptiler.com/terms/)
- [MapTiler Cloud — Tarife](https://www.maptiler.com/cloud/pricing/)
- [OpenStreetMap — Urheberrecht und Lizenz (ODbL)](https://www.openstreetmap.org/copyright)
- [OpenStreetMap Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/)
- [OpenFreeMap — Nutzung und Lizenz](https://openfreemap.org/)
- [OpenMapTiles-Lizenz (BSD-3 / CC BY 4.0)](https://github.com/openmaptiles/openmaptiles/blob/master/LICENSE.md)
- [AWS Terrain Tiles (Mapzen/Tilezen) — Nennung](https://registry.opendata.aws/terrain-tiles/)
- [NASA GIBS — Nutzung (gemeinfrei)](https://www.earthdata.nasa.gov/engage/open-data-services-software-policies)
- [Datenlizenz Deutschland – Namensnennung 2.0 (dl-de/by-2-0)](https://www.govdata.de/dl-de/by-2-0)
- [Datenlizenz Deutschland – Zero 2.0 (dl-de/zero-2-0)](https://www.govdata.de/dl-de/zero-2-0)
- [Creative Commons BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- [IGN España — Nutzungsbedingungen PNOA](https://www.ign.es/web/ign/portal/politica-datos)
- [IGN France — Géoplateforme, Lizenz (Etalab)](https://geoservices.ign.fr/cgu-licences)
- [swisstopo — Nutzungsbedingungen](https://www.swisstopo.admin.ch/de/nutzungsbedingungen-kostenlose-geodaten-und-geodienste)
- [basemap.at — Nutzungsbedingungen (CC BY 4.0)](https://basemap.at/nutzungsbedingungen/)
- [PDOK Luchtfoto — Lizenz](https://www.pdok.nl/introductie/-/article/luchtfoto-pdok)
- [GSI Japan — Nutzungsbedingungen (地理院タイル)](https://maps.gsi.go.jp/development/ichiran.html)
- [USGS The National Map — gemeinfrei](https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map)
- [Zum Vergleich: Google Geo Guidelines (Earth/Earth Studio)](https://about.google/brand-resource-center/products-and-services/geo-guidelines/)

#### Which official aerial imagery is behind "Satellite (free)"?
The app picks the source from the track's location; the style field shows which one is active. As of 3 Sept 2026:

- **Germany (state by state):** Bavaria (CC BY 4.0), Berlin (TrueDOP), Brandenburg, Bremen (CC BY 4.0), Hamburg (LGV, since v0.9.887), Hesse, Mecklenburg-Vorpommern, Lower Saxony (CC BY 4.0), North Rhine-Westphalia, Rhineland-Palatinate, Saarland, Saxony, Saxony-Anhalt, Schleswig-Holstein (CC BY 4.0), Thuringia — mostly under "Datenlizenz Deutschland – Namensnennung 2.0". **Baden-Württemberg is missing** (licence for videos not clarified). Near a state border the app stacks the neighbouring states.
- **Italy left out (since 12 Oct 2026):** there is no documented permission to use the Italian aerial imagery (Geoportale Nazionale, AGEA 2012) in published videos. The app therefore leaves it out; in Italy „Satellite (free)“ shows Sentinel-2 and the note on the map gives the reason. Once the licence is clarified, it comes back.
- **Europe:** Austria (basemap.at, CC BY 4.0), Switzerland (swisstopo), Luxembourg (CC0), Netherlands (PDOK, CC BY 4.0), France (IGN Géoplateforme), Spain incl. the Canaries (PNOA © IGN, CC BY 4.0), Portugal (DGT, CC BY 4.0), Czechia (ČÚZK), Poland (GUGiK), Estonia (Maa-amet, CC BY 4.0), since 17 Sept 2026 Belgium (Flanders: Digitaal Vlaanderen; Wallonia: SPW, CC BY 4.0) and Slovakia (ÚGKK SR/GKÚ, CC BY 4.0); since 18 Sept 2026 Slovenia (GURS, CC BY 4.0). With your own free key (Settings → Maps → **Country keys**): Denmark (Dataforsyningen), Finland (Maanmittauslaitos), New Zealand (LINZ) — without a key Sentinel-2 stays there and the style note tells you. Outside Europe: USA and Japan.
- **World:** Japan (GSI), USA incl. Hawaii (USGS, public domain).
- **Left out since 29 Oct 2026:** Baden-Württemberg (the service's usage agreement contradicts its open data release), New South Wales, Australia (licence of the tile service unclear, contains third-party imagery) and Alaska (there the USGS service delivers SPOT imagery under a commercial licence, not public domain). There „Satellite (free)“ shows Sentinel-2 and the note at the style names the reason.
- **No free source yet** for Scandinavia, the UK, Ireland and Canada — there the app falls back to the OpenFreeMap map with terrain; for satellite use MapTiler.

#### Getting a MapTiler key (free, 3 minutes)
1. Create an account at [cloud.maptiler.com](https://cloud.maptiler.com/) — e-mail + password or Google/GitHub, **no credit card**.
2. Click the confirmation e-mail.
3. In the left menu open **API Keys** (direct: [cloud.maptiler.com/account/keys](https://cloud.maptiler.com/account/keys/)). A key is already there — copy it (20 characters, letters and digits).
4. In the app: **Settings → Map providers → MapTiler key**, paste → Save. The app reloads and the MapTiler styles appear in the list.

> ⚠️ **Leave "Allowed HTTP origins" empty on the key.** If you enter a website there, MapTiler locks out the render (it runs without a browser address) — the preview would work, the video would stay black.
>
> 💡 **Free plan:** 100,000 tile requests per month, enough for many renders. It is limited to **non-commercial use** — a monetised channel needs the Flex plan (about $30/month). Videos for channels up to 100,000 subscribers are allowed under MapTiler Cloud Terms §5; above that, ask MapTiler first.

> ⚠️ **What MapTiler also requires (built into the app since v0.9.845):** On the free plan the credit **and the MapTiler logo** must stay visible the whole time. You may not share **stills or screenshots** with a MapTiler map (videos only). The map must not be altered — **sharpening, haze and dimming are therefore off with MapTiler**. **Commissioned videos for others** (organisers, companies) aren't covered by Flex either; that needs a separate contract with MapTiler. A one-minute video needs roughly 400–500 tile requests; the preview while editing usually more.

#### Getting a Mapbox token (free — but read the note first)
Mapbox permits **publishing videos** containing its map content **only with purchased video rights** (Product Terms §1.7 "Print or Video Use"). For YouTube, Instagram etc. pick a free style or MapTiler. The token still makes sense if you use the Mapbox styles privately or have bought rights.

1. Create an account at [account.mapbox.com](https://account.mapbox.com/auth/signup) — since mid-2026 Mapbox requires a **credit card** at signup; nothing is charged within the free tier.
2. Click the confirmation e-mail.
3. In the dashboard open [Access tokens](https://account.mapbox.com/access-tokens/).
4. Copy the "Default public token" — it starts with `pk.eyJ…`
5. In the app: **Settings → Map providers → Mapbox token**, paste → Save.

> 💡 Free tier: 50,000 map loads per month. Before a video render with a Mapbox style the app reminds you of the rights once per session — it blocks nothing.

**Change keys later**: macOS menu → **Reisezoom** → **Settings…** (or Cmd+,) — Windows/Linux: ⚙ button top right → **Map providers**.

### Ask GPS Studio — search the manual and the buttons (⌘K)
Looking for a switch, or not sure what something is called? Press **⌘K** (Windows/Linux: **Ctrl+K**) or click **Ask GPS Studio …** at the top right (also under **Help → Ask GPS Studio …** and in the **Quick Start** window). Type your question the way you would ask it — “how do I change the date of many photos”, “camera follows the track”, “video in 9:16”. GPS Studio searches this manual and the labels of all buttons and shows the matching places, with the found words highlighted. It runs on your computer, without internet and without an AI service.

- **Show me** jumps right there: GPS Studio switches to the right module, opens the section (or “More”) and briefly highlights the control. Fields in the track editor (moving dot, line, tube …) are opened for you (since 2026-11-11); if a moving-dot field is hidden right now — say “Drone type” while the dot isn't a drone — the moving-dot shape lights up, where you bring it back. If the place first needs a loaded tour or selected photos, the result tells you — for example “Change capture time …”, which only appears once photos are selected.
- A **manual hit** (click it or press **↵**) opens the manual at exactly that section.
- **↑ ↓** pick a result, **Esc** closes the search.

### Change the language 🌍
The app starts automatically in the **system language** (German, English or Spanish — fallback English). Switch it in the **⚙ Settings modal** → language dropdown. Active immediately, no restart needed.

### ⤓ Export video — the export dialog (since v0.9.782) ⭐

![The export dialog: presets, resolution, frame rate, quality and where to save.](img/handbuch/export-dialog-en.jpg)


At the top right of the Animator sits the coral button **⤓ Export video** (in Tour-Map **⤓ Export image**). A click
opens a window in the middle with everything that only concerns the output file:

- **Presets** as tiles: *YouTube 4K*, *YouTube 1080p*, *Instagram Reel 9:16*, *Instagram 4:5*, *Quick look 720p* —
  plus your own. A click sets resolution, frame rate, colour space, quality **and the aspect ratio** (one ⌘Z step).
  The tile that matches your settings is highlighted.
- **Resolution** matching the aspect ratio (4K, 1440p, 1080p, 720p), **frame rate**, **colour space** (SDR, HDR
  HLG/PQ) and **quality** (H.264, H.265, ProRes). Under **More**: free width × height and “Map smoothing”.
- **Image in print resolution** (Tour-Map, since 0.9.861): for images there is an extra **Print** level with about
  **20 megapixels** in every aspect ratio — in **3:2** (the format of most camera photos) exactly 5472 × 3648. Pick
  3:2 or 2:3 in the sidebar under “Format” → “More …”. Under **More**, images go up to 8192 pixels per side.
  Lines, text and signs are drawn at full resolution; how fine an **aerial image** gets depends on the provider's tiles.
- **Save as preset …** stores the current setting under a name. Rename your own presets with ✎, delete them with ✕
  (click twice). The **★** makes a preset the default for new projects.
- **Save to** shows the folder you used last and a name with a time stamp (`Project_20261006-1130.mp4`).
  **Export** starts right away, **Change …** opens the system dialog. An existing file is never overwritten — the
  new one is then called `…-2.mp4`.

The small arrow **▾** next to the button offers **Export current frame** (the picture currently in the preview, as
PNG) and **Open as Tour-Map**. Export settings are stored per project; Esc closes the window.

**While rendering**, GPS Studio shows the progress as a little hike: the path fills up, the walking dot follows it, and the speech bubble has a saying for the moment. If the dot pulses, the map is still loading tiles (since v0.9.846). The sayings suit the tour: hiking, cycling, driving, flying or on the water — recognised from a flight, the transport mode of the stages or the average moving speed (above 11 km/h cycling, above 32 driving, above 120 flying).

![While rendering: the little hike with sayings for the moment.](img/handbuch/render-wanderung-en.mp4)


**Origin in the video (since v0.9.845).** Every exported video carries “GPS Studio by Reisezoom.com” in its metadata, with version, system, size and frame rate, plus your tour's title if you set one. Nothing personal is stored. If you send me a video that won't play somewhere, I can see straight away what it was made with.

### 🖼 Media of the tour (since v0.9.782)

If you have read in folders in the Archive under **Media**, the Animator knows the photos and videos taken **during
the tour** (placed by GPS, otherwise by capture time):

- **In the timeline** a row **📷 Media** shows a fine tick per photo (videos in coral) where it was taken.
  **Hover** to see the picture large, **click** to make it a photo sign. Photos that already are signs show as a
  small dot.
- **Signs → 🖼 Media of the tour** opens them as a grid on the right: **click** = as a sign, **double-click** = jump
  to that spot. Those already placed are marked. Without folders read in, it tells you where to add them.

Videos become clip stops via **🎞 Add clips**.

### Info card (since v0.9.782)

Under **Overlays → + Info card** there is a ready-made card in the app's look: the tour name as title, below it
distance, ascent and moving time — dark background, teal edge. It is a normal overlay: change values, position,
colours and timing in the editor.

### Format & timing — the first card of the sidebar (since v0.9.782)

![“Format & timing”: aspect ratio, length and timing of the video.](img/handbuch/animator-format-en.jpg)


At the very top of the sidebar (below “Apply preset” and **🎬 Quick video**) sits **Format & timing**: the **aspect
ratio** as buttons (16:9 and 9:16; the short side stays, 4K stays 4K) and the **duration**. **More …** shows all formats
(1:1 square, 4:5 Instagram, 4:3, 21:9 cinema) with a short description and fields for a **custom ratio** (e.g. 3 : 2);
**Less** goes back. If another one than 16:9/9:16 is selected, it shows as a third button.
Under **More**: intro and hold at the end, duration as “real time ÷ factor”, the **distribution along the track**
and the **pauses**. The former “Video settings” card is gone — resolution, frame rate and colour space are set in
the export dialog.

### Set render quality & export (since v0.9.245) ⭐
In the **⚙ Settings modal** there's a **"Quality & Export"** block — it applies globally to the Animator video export:
- **Frame capture:** **Fast (JPEG)** is the default and makes the render **~10× faster** (grabbing the individual frames was the real bottleneck). Since the video is lossily encoded anyway, the quality is visually identical. **Maximum (PNG, lossless)** is only needed if you genuinely require lossless individual frames — significantly slower.
- **JPEG quality** (JPEG only): default 92, perfectly sufficient.
- **Video codec:** H.264 (compatible, smallest file) · H.265/HEVC (better compression) · ProRes 4444 (master quality, large file).
- **Video quality (CRF)** and **encoder speed** (speed ↔ file size).

The **alpha mode** ("Without map" in the Animator) automatically uses lossless PNG frames and ProRes 4444 — you don't need to set that up separately here.

### What the app remembers
- The last module selection
- All render settings per module (style, pitch, resolution, color, codec, FPS, etc.)
- The last save folder (per module)
- The Mapbox token and the other map keys — hidden in the settings, **“👁 Show”** reveals them (since v0.9.724)
- The language selection
- The last opened tour and module, even if no project has been saved yet (since v0.9.724) — reload photos in the Geotagger afterwards

Settings file:
- macOS: `~/Library/Application Support/Reisezoom GPS Studio/settings.json`
- Windows: `%APPDATA%\Reisezoom GPS Studio\settings.json`
- Linux: `~/.local/share/Reisezoom GPS Studio/settings.json`

### Projects — how it all works ⭐ (as of v0.9.617)

![Your projects in the library.](img/handbuch/archiv-projekte-en.jpg)


A **project** is your working folder for one video: the tours involved (none,
one — or many for trip/swarm), plus everything you build: keyframes, signs,
photos, overlays, map style, render settings. A **tour** is the recording in
the archive. The same tour can sit in any number of projects; a project also
remembers which module you last worked in.

#### The project manager

The app **starts in the project list** (inside the archive). The orange
switch **"🗂 Projects | 📚 Tour archive"** at the top of the filter row only
swaps the view below it and is always there. In the projects view:

- **Left:** the areas **All / active / idea / done / created automatically**
  with counters, plus **"+ New project"**.
- **Top:** the search box filters by project and tour names.
- **Right:** the project cards, sorted active before ideas before done,
  most recently edited first within each group.

#### The project card

- **Map preview:** solo projects show their tour's map image; trip/swarm a
  drawn picture of ALL lines; empty projects 🗂.
- **Status selector** (active / idea / done) right on the card — "done"
  sinks to the end of the list.
- **Module icons** (🎬 🗺 📷 📈) show where work already exists — and are
  clickable: opens the project straight in that module.
- **Open** loads the tour(s) and jumps to the last used module.
- **✎ rename · ⎘ duplicate · 🗑 delete** (delete only removes the working
  state — the tours stay in the archive).
- **🕘 earlier working states:** while you work, a state is saved at most
  every 10 minutes (last 20 kept). Restoring saves the current state first.
- **"⬆ newer version"** appears when the tour was healed/replaced in the
  meantime → see "Versions" below.
- **➕** (empty projects only): add tours from the archive.

#### The project detail column (since v0.9.623)

Clicking a project card opens the **detail column on the right** — just like
for single tours: big map image, all actions (open, module jumps, rename,
duplicate, delete, status), the **member tours** with a star for the main
tour and a jump into the archive, the **earlier working states** (🕘) and
the version hints (⬆).

#### How projects come to be

1. **Automatically:** every opened tour instantly gets a working state —
   the card carries the **tour name** (since v0.9.629) — nothing is ever
   lost. **Self-cleaning** (since v0.9.630): auto-created projects that were
   never renamed, never got a status and carry no real work in any module
   remove themselves after 30 days — reopening the tour creates a fresh one
   any time. Untouched states sit collapsed under
   **"created automatically"** and move up to "your projects" as soon as you
   work in them or rename them. If a tour has more than one project, none of
   them is hidden.
2. **Empty, by hand:** "+ New project" in the project list — or via the
   topbar switcher, which is visible even without a loaded track
   ("🗂 Projects ▾ → New empty project"). You can open an empty project right
   away (empty map — ideal for the route planner or a pure camera flight;
   the work then lives on the project) or fill it via ➕: one tour makes it a
   solo project, two or more ask for trip or swarm — your working state
   survives.
3. **As a composition:** a swarm or trip handover from the archive creates a
   project that contains EVERYTHING: the set of tours, the flow (trip/swarm)
   and the speed mode. Reopening is one click; all stages load automatically.

#### The switcher at the top of every module

The topbar shows (in orange) **"🗂 tour · project ▾"** as soon as a track is
loaded. Use it to switch between the projects of the same tour and to create
new ones: 🆕 new project · ⎘ duplicate · ✎ rename · 🗑 delete ·
🗂 all projects … (jumps into the project manager). That is how you make a
landscape AND a portrait video from one tour without overwriting anything.

#### From tour to project and back

Every tour's detail column in the tour archive shows "part of N projects" —
one click filters the project list to exactly those.

#### Versions (tour healed? projects stay stable)

Every tour has a fixed identity that survives healing and replacing. If you
heal a tour in the inspector and choose "replace in archive", a new
**version** is created — your existing projects stay "pinned" to their old
version: keyframes and signs remain exactly where you built them. Such
projects show **"⬆ newer version"**; only YOUR click lifts that one project
onto the new geometry. The tour detail column shows the whole version chain
(when, by what, how long) — **↩︎** brings any version back byte-for-byte,
keeping the current one in the chain. Whenever our tools write a GPX, an
invisible tag (`rz:id`) travels inside so another machine recognizes the
tour. With the cloud set up, version chains travel along — rollback works on
your second machine too.

#### Where things are stored

`…/Reisezoom GPS Studio/projekte.json` (working folders), `touren.json`
(tour facts + versions), `projekt_staende/` (🕘 states), version GPX
snapshots under `…/sessions/`.

---

### 🕒 Date and time in the stats overlays (since v0.9.689)

The stats editor of the Animator (and the Tour Map) has four new fields: in the **totals box**
“Date” (one day, or a range for multi-day tours) and “Time” (from – to), in the **live box**
“Date & time” and “Time” at the current point. Shown in the **tour's local time**: the time zone
comes from the tour's country in the archive (Canary Islands, Azores and multi-zone countries by
longitude), otherwise from the tour's location. The format follows the app language.

### 🧭 Video assistant — your video ready right away, then refine it (since v0.9.787; since v0.9.851 with everything from the quick video) ⭐

![The video assistant asks step by step — here the style.](img/handbuch/videoassistent-en.jpg)


**Since v0.9.851 there is only the video assistant** — the quick video has merged into it. You find it at the top of
the Animator (**„🧭 Video assistant …“**), in the archive in the tour column and in a tour's right-click menu, on the tour
page under **🎬 Video ▾** and at the end of the import assistant. As soon as it is open, **your video is already done**:
camera flight, title, photos, highlights and end card are preset. If you like, refine it in **five tabs** (since
v0.9.864; before nine) — laid out like the web version of GPS Studio, with a few more options on the desktop. Every tab can
be clicked at any time; it starts at **Format**. The assistant remembers your last choices (length, camera, flight style,
height, photo style, music …). **Each tab shows only the essentials at the top** — if you just want a quick video, simply
click through; below, **„More settings“** opens the rest (the app remembers per tab whether it was open). If you always
want to see everything, switch on **„All settings“** at the top right: every „More“ section is then open, next time too.

- **1 Format** — **format** 16:9 landscape · 9:16 vertical · 1:1 and **length** Short 20 s · Normal 40 s · Long 60 s · Custom (in seconds) and, in an existing project, **„As in the Animator“** (the length currently set there). Under „More“: **distribution over the track** Even · Real pace (only for tours with timestamps; as in the Animator), **resolution** 1080p · 1440p · 4K and **frame rate** 25 · 30 · 60 fps (above it what comes out, e.g. „2560 × 1440 · 60 fps“; the export dialog shows it preset afterwards), **units** Metric (km · m · km/h) · Imperial (mi · ft · mph) · Nautical (nm · m · kn) — applies to the whole project like the units in the Animator —, **Intro** (overview with the title before the ride begins) and **Ending** (the camera pulls back, the end card stays), each **None · Short · Normal · Long · Custom** (intro 0 · 1.5 · 3 · 6 s, ending 0 · 2 · 4 · 7 s, custom up to 30 s; with no intro the video starts with the ride, with no ending it stops at the finish) — both count towards the total length, the ride in between gets shorter accordingly.
- **2 Style** — the **ten video templates** as cards with a type sample (Wanderlust preselected; the same as in the Animator under „Apply video template“, see overlays) and **Classic** (the previous look: numbers in a box, pill signs, arrow), followed by your **★ video templates** saved in the Animator and, below, **„Your templates“** (saved in the assistant, see below). A template sets map, line, moving marker, overlays for start, on the way and finish, fonts, signs, mountain names and gradients at once; afterwards you can change everything individually. Below that **„Save as template“**, **Export style … / Import style …** (`.rzstyle`) and the **music** (app only; **off by default** — picking a track switches it on, **▶** plays a preview, **„Your own music“** takes a file). **„Adjust yourself“** opens map and line (collapsed it shows what applies, e.g. „Topo · Comet arrow“):
  **Map** — the eight map styles, **3D terrain**, **Mountain names** (names and heights of the peaks in view), **Labels** (one switch; under „more“ Places, Street names, Points of interest, Bus and rail, Borders one by one — without your own choice the map style decides: no names on satellite) and **3D buildings in towns**. **Line and moving marker** — the **moving marker** (Comet arrow, Comet, 3D arrow, 3D puck, Arrow, Dot, Glow dot, Vehicle — hiker, bike, car … —, Off), the **look** Flat · 3D tube, **Afterglow**; under **„More line options“** gloss, glow colour, the **line** (eight colours or a custom one, solid · dashed · dotted · dash-dot, width, under „Effects“ outline, drop shadow, glow; **„↺ Like the map“** restores the map style's line) and **„Show route ahead“**.
- **3 Camera** — **Fly along** (from the overview behind the moving marker, closing shot at the end) · **Follow (north up)** (above the moving marker, north stays up) · **Whole tour** (the whole route in the picture); when flying along, the **flight style** — six cards, each with a short clip (on hover) and bullet points on what the camera does: **Companion** (behind you, angled view ahead), **Close behind** (low behind you, looking to the horizon with sky — with the sliders **Camera distance**, **Viewing angle** and **Height of the dot in the picture**, since v0.9.886; “Height” is not needed there), **Albatross** (glides very calmly and follows only loosely; your dot wanders through the picture but never leaves it — with the slider **How calm?** from “Close” to “Very calm”, since v0.9.886), **Falcon** (high, almost straight down, circles slowly), **Orbit** (very high, straight down, turns very slowly), **Carousel** (close up, circles around your dot); under „More“ **Height Close · Medium · High** (Close = one step closer; High = Cruising Altitude with Companion, otherwise one step further away), **Start** — Overview · From the globe (the whole Earth, then calmly down; intro at least 6 s) · From the side (angled approach) — and **Ending** — Back to the overview · Take off upwards · Circle the finish once · Stay at the finish —, each with a short clip on hover.
- **4 Photos** — chosen for sharpness, variety and spread (deselect or add your own; **Few · Balanced · Many**; on trips the best photo of each day first; **what you pick yourself** — switched on in the list, taken from „All media of the tour“ or your own photos — **always goes into the video**; if it doesn't fit the length, the video gets longer and the assistant says by how much, also under „Length“; Few · Balanced · Many only applies to the suggestions, yours come on top; a click on a suggestion without a tick brings it in, a click on a photo with a tick takes it out, since v0.9.872); under „More“ **„Photos as“** Instant photo · Large with pause · Picture in picture, **„Below the photos“** Nothing · Place and time · With camera data (since v0.9.864; before part of „How much text“), **„Stop at every photo sign“** (on by default with large photos, off with instant photos, with picture in picture the video always drives on) with length short/normal/long (at least half the time stays for the ride, otherwise the video gets longer, since v0.9.887), moving in and „Circle once around the photo“, and **„Click with every photo“**.
  **Several photos at one spot (like the iPhone app):** photos that lie close together (up to 1.5 % of the route) belong to **one spot** — at most 4, in the order they were taken. With **„Large with pause“** they come **one after another** in the same large card (first photo 3 s, each further one 2.5 s); the video gets **longer** by that time, and the assistant tells you by how much. With instant photo and picture in picture the switch **„Show as collage“** appears: the photos of the spot then stand together in one picture (2 side by side, 3 = one large + two small, 4 in a grid). In the timeline this is a photo sign with its further photos — change it there like any sign.
- **5 Texts** — **everything that appears on screen, in one place** (since v0.9.864; before the Title and Info tabs). A switch **turns the title off completely**; title and subtitle with suggestions (no subtitle: clear the field). **„More texts in the video“** lists the template's other texts — such as „THE START“, „ON THE WAY“, „MADE IT“ or the line above the title — as input fields; before, they could only be changed by double-clicking in the preview. What you change here counts as your own change and stays (see below). On trips over several days there is **„Chapter per day“** („Day 3 · 7 July“, as densely as the video length allows). Below that the **overlays**: **Distance & elevation** and **Elevation profile**, **Highlights and moments** (the moments from the logbook to tick — breaks, overnight stays, your notes — and the special spots of the route: highest point, steepest section, top speed, halfway point; as many preselected as fit the length, grouped by day on trips; anything right at a highlight, at the start or at the finish is greyed out). Under „More“: **distance grid in the elevation profile**, the **overview map in the corner** (the whole tour small at the top right, top left when the logo is on the right), **Places along the way** (towns, villages and passes the tour goes through, as small pin signs — about one per 8 s of video, passes first, not at the start or finish and not where a highlight already is; the same search as in the highlights window, it needs the internet and takes a moment), **Summit title** (only when the highest point lies within 50 m of a named summit: about 2.5 s large „Teide“ with „3715 m“ below as you pass; can be switched off), the **End card** with its values and the **„GPS Studio by reisezoom“ logo** (on/off, left · centre · right). The chosen moments also shape the camera flight.

At the end of each tab, **„Next: …“** leads to the next one; since v0.9.864 there is no overview page at the end any more. At the bottom, **every** tab has **„Keep as project“** and
**„Create video …“** (opens the export dialog with quality and destination right away) — so you can be done after „Camera“. Explanations are not written out in the window but sit behind a **„?“** — hover it for the text; where there are **short clips**, a click on the „?“ shows how it looks in the video (camera, height, format, map style, terrain, labels, moving marker, photos,
title, numbers, elevation profile, highlights, end card); another click closes it.

The assistant is a **floating window on the left, over the tools** — the map moves aside and stays fully visible; drag it
by its header (⠿), collapse it with ⌃, it remembers where it was. **Every choice takes effect right away**: behind the window you see the change in the Animator, and the matching
area of the sidebar lights up briefly („You'll find this here later“). You may keep working in the Animator meanwhile.
**„Keep as project“** keeps everything: it is **editable** in the project — signs in the timeline, camera under „Camera“,
overlays under „Overlays“ —, **„What the assistant did“** appears on the right, and **one ⌘Z** takes the whole assistant
back. **„Cancel“** at the bottom or the **✕** at the top right close the assistant and put your project back the way it was
before (since v0.9.846; before, the ✕ asked first).

**Tour from the archive (since v0.9.851).** If the tour had no project yet, the assistant creates a **provisional** one — it
is listed under „Created automatically“. **„Keep as project“** turns it into a normal project (named like the tour),
**„Cancel“** deletes it again — the tour is open as before, nothing is saved. **„Create video …“** without keeping leaves it
under „Created automatically“, just like the quick video used to; rename it and it becomes a normal project. If the tour
was already open in a project, the assistant works in that project.

**The project remembers your choices (since v0.9.862).** If you open the assistant again in a project where you already
clicked “Keep as project” or “Create video …”, it starts with exactly those choices — title and subtitle, style, map,
line, camera, overlays, photos and music — instead of the suggestions. Before, everything was back at the start, and a
second “Keep” wrote the suggestions over your settings. Whatever you changed yourself in the Animator afterwards stays
until you change the same thing in the assistant.

**Your changes to the overlays stay (since v0.9.864).** The assistant writes every choice into the project right away.
Until now it rebuilt all overlays from the template each time — if you had changed a text in the preview, moved a box,
added an overlay of your own or deleted one, the next click in the assistant undid it. Now the **latest change** wins for
every setting: what you changed by hand stays, unless you change exactly that again in the assistant (for example a new
title on the “Texts” tab, another format or another style). Overlays of your own always stay, deleted ones don't come
back by themselves.

**Only one at a time (since 26.10.2026).** While the assistant or the quick video is open, no second one starts — a click
on the other button only shows a note. Before, two quick clicks could create two videos at the same time.

The assistant belongs to the Animator: in other modules it is hidden, back in the Animator it is on the same tab again (if another project is open there by then, it closes — what it already entered stays in the previous project). With „Reduce motion“ switched on, clips only play on hover or with their play button.

**Own templates (since 11.10.2026).** In the *Style* tab (since v0.9.864; before in the *Video* tab) you can keep your style under a name — **„Save as
template“** (enter a name, **Save**). Only the style is kept: format, length, camera and height, map, labels, terrain, moving marker and line, overlays, stops, texts, music and ending — no title
and no tour. Next time it appears as **„★ Name“** in the *Style* tab under **„Your templates“**; one click sets everything. The same name replaces the old version, **right-click** on the template
deletes it.

**Look at photos large and pick them yourself (since 11.10.2026).** In the *Photos* tab, **⤢** (top right on a photo, on hover) shows it large — browse with the arrows. **“All media of the tour (N) …”** opens every photo and video of the tour, not only the suggestions: what is in the video has a tick; a click puts an image in or takes it out, **⤢** shows it large. Your own picks get priority (“chosen by you”) as long as the video length allows; a chosen video comes in as a clip stop. **Every click takes effect right away** — look, overlays and ending show up directly in the animator. **Music** lists all tracks: **▶** plays a preview, a click on the row chooses it.

**See what you set (since 11.10.2026, night).** While you are in the assistant, the animator behind it shows the matching spot: on *Format* and *Photos* **all signs** are on the map, on *Texts* the timeline jumps to the **title** at the start, on *Style* and *Camera* to the middle of the ride. If you move the scrubber yourself, it stays there even when you change something afterwards (since v0.9.851) — only switching tabs goes back to the matching spot. In the *Camera* tab each card shows a **short clip** of how the camera moves. **⤢** on a photo opens a **viewer** (← → to browse, Esc closes); from there **“Open in photo editor”** leads to the editor — close it and you are back in the viewer. If the photo search takes a while (e.g. on a NAS) it says **“Searching photos of this tour …”**; if the media library can't be reached yet, **“Waiting for the media library …”** — the photos appear by themselves once they are there.

### 🎬 Quick video — part of the video assistant since v0.9.851 (v0.9.739 to v0.9.850)

> **Since v0.9.851 there is no separate quick video dialog any more.** Everything it could do is in the **video
> assistant** (above): the video is ready right away there, and you can create it directly or keep it as a project.
> The command line (`gpsstudio render`) works exactly as before. The description below covers the building blocks the
> assistant and the command line use (flight styles, photo stops, length, end card …); mentions of the old dialog and
> its presets „Wide“, „Diary“ and „Pulse“ refer to older versions.

![Quick video: look, format, length and camera — that is all it takes.](img/handbuch/schnellvideo-en.jpg)


You just want a nice video of your tour, without keyframes and settings? Use the **quick video**: in the
**archive**, on the tour, **🎬 Quick video …** (detail column on the right or right-click), or in the
**Animator** at the very top of the sidebar for the open tour.

**Preview (since v0.9.782):** at the top of the dialog you see the whole map in the preset's style with the whole route and the title, in the chosen format. Of the photos that go into the video one is shown large, the others as small round pictures; the same for highlights (one with its name, the others as dots). The preview follows every change.

**Since v0.9.782 boiled down to one screen.** The quick video is meant to be quick: preset, format, length (Short ·
Normal · Long), title, photos (picked automatically, can be deselected, **+ Photos …** / **+ Folder …** for your own),
music (built-in pieces or your own file; **off by default since 26.10.2026** — tick it if you want music), numbers, elevation profile, highlights and the end card — nothing more.
Map style, photo style and overview map come with the preset. At the top a **preview** shows the whole map in the
preset's style with the whole route and the title, in the chosen format; of the photos that go into the video one is
shown open, the others as small round dots — the same for highlights. Numbers and elevation profile sit where the
preset shows them in the video. **Create video …** creates the project and opens the
same **export dialog** as in the Animator (quality 1080p/4K, presets, save to …); the video is written straight to
the chosen place, then **Show in Finder** or **Share**. Video clips, log book, custom length and individual map
styles are in the Animator (Sound & clips, Map, Format & timing). What follows about “custom length”, “quality”,
“map style” and “More” applies to older versions.

The dialog asks only a few things — the app remembers your choice for next time:

- **Format:** 9:16 portrait (preselected, for phones, Reels, Shorts), 16:9 or 1:1.
- **Camera flight style (since v0.9.792):** how the camera flies along the route — **Companion** (softly behind you, the
  classic, preselected) · **Skimmer** (close, low, steep) · **Swallow** (agile, hardly smoothed) · **Crane Swing** (swings
  outward in bends, the bend opens up across the picture) · **Thermal** (a little higher, calmly gliding) · **Cruising
  Altitude** (high and flat, lots of landscape) · **Dandelion** (drifts in one fixed direction) · **Falcon** (high, from
  above, slowly circling) · **Orbit** (straight down from far up, slow orbit) · **Carousel** (close up, slowly circling
  around your dot, about one round every 20 seconds) · **Albatross** (very calm, the dot moves freely in the middle part of the
  picture and the camera does not pull back at the highest point; since v0.9.886) · **Close behind** (low
  and close behind the dot, with horizon and sky; turns 10° per second at most, starting before the bend; in narrow valleys it moves closer and looks down more steeply so it does not end up in the slope. Looks best from about 60 seconds; since v0.9.886. Below the slider you see how far behind the dot it flies; a longer video brings it closer, since v0.9.887). The overview at the start and the closing
  view stay the same for all; the style does not change the video length. In the video assistant six of them
  (Companion, Close behind, Albatross, Falcon, Orbit, Carousel — the clearly different ones) are in the **Camera** tab under „Fly along“; Cruising Altitude is Companion + Height „High“ there (since v0.9.851). The others remain available on the command line. Remembered and saved in your own ★ templates. Command line:
  `--camera companion|skimmer|swallow|crane|thermal|cruise|dandelion|falcon|orbit|carousel|albatross|chaser`.
- **Create the camera flight again:** in the timeline (keyframe editor on), **„New camera flight …“** creates the camera flight again with another type (camera flight, start → finish, standard keyframes), another flight style and liveliness. Only the camera keyframes are replaced — markers, photos and signs stay — and ⌘Z brings back the previous flight in one step. When you switch the keyframe editor on, the question also offers **„Choose a flight …“**.
- **Circle once around the photo (since v0.9.792):** in the assistant in the **Photos** tab „Circle once around the photo“,
  in the sign editor per photo „Circle around once“: during the photo stop the camera flies a full round around the photo
  spot and arrives back in its direction. A round needs time — the stop then lasts at least 6 seconds. Not for clips.
  Command line: `--circle-photos`. For highlights of the story the assistant (**Camera** page, „Movement at single
  moments“) also offers the movement **„circle around once“**.
- **Length:** Short 20 s, Normal 40 s, Long 60 s or **Custom** (seconds in total, 15–600, remembered). From the Animator
  there is also **“As in the Animator · N s”** with the length currently set there (for a journey including the
  transitions) — applied to the project, the total length stays exactly that.
- **Quality:** 1080 or 4K.
- **Map style:** preset with your default. If the style is not cleared for commercial videos, a note
  appears below it — you can still render.
- **Title and subtitle:** preset with the tour name and date · place, editable. For trips over several days the date range shows („5 July – 9 August 2026“) and the region instead of a long list of places; the video assistant replaces long tour names with emojis (e.g. from Komoot) with a short suggestion.
- **Along the way:** "Numbers along the way" (distance and elevation) and "Elevation profile" — two checkboxes.
- **End card:** which values appear large at the end (distance, ascent, descent, moving time, time,
  average speed, date).
- **📸 Photo stops (since v0.9.764):** the dialog looks for this tour's photos in the photo archive (the tour's
  time window) and suggests up to eight — at most one per tenth of the route, photos taken during a break or in a
  series first. Clicking a thumbnail deselects it (or selects it again). In the video the track stops at each
  photo, the camera moves in, the photo appears large, then it moves on (a 3 s hold per stop, moving in and out while the track runs). That time is
  **taken from the chosen length** — 40 s stay 40 s. So that enough is left for the route, only as many stops fit
  as leave half of the animation time; the line under the pictures says how many it will be. The stops are
  ordinary photo signs with the “Photo stop” box ticked (see Signs) — in the Animator you change them like any sign. **If the archive has no photos** (since v0.9.771), the dialog offers **📁 Choose folder …** and **🖼 Choose photos …**: the app matches the photos to the route by their GPS position, otherwise by the time they were taken, and suggests the stops from them.

**Pace direction (since v0.9.782):** Under „More“ **„Slower at highlights and photos“** is ticked: at the highest point, the steepest climb and at photos without a stop the video slows down, the uniform stretches speed up instead — the length stays as you chose it. At the highest point the camera briefly pulls back and looks towards the horizon (summit view). In the Animator these places are normal entries in the tempo track.

**Smarter photo choice (since v0.9.782).** The quick video now picks photos more cleverly: near-identical pictures (the same motif shortly after each other) come in only once, photos taken while driving (according to the logbook) only if they were taken during a stop, and the choice mixes themes instead of showing the same view five times. On multi-day tours every day first gets its best photo. With **content search** switched on (Settings → Library) the app also recognises what is in the photos — view, summit, water, sky, people, animals, food, towns — and leaves out blurry pictures, screenshots and photos of the ground. As always you can tick or untick every photo in the dialog.

**Title suggestions (since v0.9.782):** After a second or two, up to three clickable suggestions appear under the title field — the summit at the highest point with its height (e.g. „Teide · 3715 m“), „Start → End“ with the nearest places, or „Around <place>“ for loops. Without internet there are none.

**Three templates (since v0.9.782).** At the very top of the dialog you choose how the video should look — the template sets the ingredients under “More” to match, and you can change everything afterwards (then it says “Template adjusted”; one click on the template restores it):
- **Wide** (default) — the landscape first: aerial imagery, look “Natural”, photos as a large **photo stop**, no numbers along the way, a few big values at the end; music “Panorama”.
- **Diary** — places and memories: look “Travel atlas” (paper map, handwritten titles), photos as an **instant print at the spot** with the place name as caption (the ride does not stop, afterwards the photo shrinks to a small round picture on the route; **since v0.9.792 photos count right up to the destination, and the last instant print shortly before it stays at least 3 seconds, up to the destination, and fades out when the closing card comes**), a small card with distance and climb, a summary with the title; music “Diary”.
- **Pulse** — route and performance: look “Night map”, a data bar at the bottom (distance, climb, speed) with elevation profile, photos as a small **picture in picture** top right without stopping, a compact summary at the end; music “Pulse”.

The photo style comes with the preset (since v0.9.782 the dialog has no field of its own for it; in the Animator every photo sign can be changed freely afterwards). Photos without a stop cost no length; so it does not get crowded, at most about one photo per 4 seconds of ride is added (best first).

**“More” — the ingredients (v0.9.778 to v0.9.781; since v0.9.782 everything is on one screen, see above).** To keep the quick video quick, the top only has **format, length, title and subtitle**. Everything else is under **“More”** (expand it; the app remembers whether it was open). Next to “More” a short summary shows what is in, e.g. “📸 4 · 🎞 1 · 📖 · 🎵 · 🏁”. Each ingredient is a switch; what the app finds is preselected:

- **📸 Photo stops** — as described above.
- **🎞 Video clips** — clips from your camera in the photo archive (MP4, MOV …; not 360° raw files), otherwise **📁 Choose folder …** / **🎞 Choose clips …**. A clip is a photo stop with moving picture: it grows out of the pin and plays there (at most 4 s, from the first quarter of the clip). **Original sound of the clips** is a switch of its own; the music gets quieter meanwhile. Photos and clips share the time (at most half of the animation), clips first — the status on the right says “4 / 6”, “1 / 1”.
- **📖 Logbook** — breaks and your own notes from the logbook: if a photo was taken during a break, it appears underneath (“☕ Pause · 25 min · Hut”). Longer breaks (10 min and more) and notes without a photo become small signs in the highlight look with a cup, moon or pen (at most three).
- **🎵 Music** — the app's own piece “On the way” or your own file (**…**), **▶** plays a preview. Plus **📷 Click for every photo**.
- **🗺 Overview map in the corner** — the whole route small at the top right, the travelled part grows along.
- **🏁 End card** — with the values shown large at the end.
- **📊 Numbers on the way**, **⛰ Elevation profile**, **⭐ Highlights**, plus **quality** and **map style**.

**The video:** the title sits over the overview (the loop faint in the background), then the camera flies
to the start and follows the route while the line draws; at the end it pulls back to the overview and the
end card appears.

**Only landscape and route (since v0.9.741):** roads, place names, POIs, railways and borders are hidden.
If you want them, switch them back on in the Animator under **Map**.

**Arrow and chase camera (since v0.9.741):** along the way an **arrow** points in the direction of travel
and the camera flies **behind the arrow** — the direction of travel points up in the frame. To keep this
calm even for a short video of a long, twisty route, the quick video smooths three times: the track itself
(GPS jitter removed), the arrow direction (over a stretch of route depending on speed — at a hairpin the
arrow turns instead of flipping) and the camera heading (from the smoothed direction of travel, plus the
calm camera). The heading ends up as ordinary keyframes in the timeline, so you can change it.

**Since v0.9.748:** the camera flies closer and looks down more steeply (45° instead of 55°, half a level closer) —
more over the track, hardly any horizon. The arrow points exactly in the direction the drawn line is coming from;
the line is smoothed a little more for this. In tight hairpins the arrow therefore turns visibly — just as the
line really runs.

**Render video** opens, since v0.9.744, a quick-video screen of its own over the whole app: the tour name at the top, in the middle first the map image of your tour with the current step (creating the project, loading the map, prewarming tiles …), then the video as it is being made, below it the progress and "Cancel". The Animator works invisibly behind it — you don't need to do anything there. **Close** takes you back to the archive (if you started the quick video in the Animator, you stay there), **Cancel** stops the video — if you started it in the Animator you are back in your own project afterwards (the started Quick-video project stays in the archive), otherwise in the Animator with the new project (since 0.9.781; the top then reads “Quick video · tour name”), **Open in the Animator** shows the project for further editing. When it is done, **"💾 Save …"** puts it wherever
you want, **"📤 Share"** opens the share menu on the Mac (AirDrop, Messages, Mail, Photos …); on Windows
the folder with the video opens.

**From the Animator: three ways (since v0.9.758).** If you press “🎬 Quick video …” in the Animator while a
project is open, the dialog has three buttons at the bottom:

- **Apply to this project** — the camera flight goes into *your* project as keyframes, and you adjust it from
  there. Existing keyframes are replaced; if the project has some, the dialog warns and asks first. One **⌘Z**
  brings everything back (a work state is also saved beforehand).
  **“Keep my look”** (preselected as soon as the project has overlays) only takes the timing: camera flight,
  intro/animation/hold, chase camera, arrow, track and camera smoothing and the highlights as signs (since v0.9.762).
  Map style, format, overlays, gradients and the look of the highlights stay as they are — title and end card are not added then. Unchecked, the whole quick video goes
  into the project. This also works: apply a template, then quick video with “Keep my look” — your look plus
  the camera flight.
- **New project** — creates a separate project “Tour name · Quick video” (what “Open in Animator” did).
  Your open project stays untouched.
- **🎬 Render video** — new project and the video right away.

**Open in Animator** creates the same but does not render — the quick video is then the basis for your own
video: the camera flight is made of normal keyframes, and you change title and end card under **Overlays** (title, subtitle and end card are normal overlays).

**Rebuild it by hand (since v0.9.752):** everything the quick video shows is a normal Animator project — overlays (logo badge, live values, elevation profile, title and subtitle in the intro, end card in the hold, north arrow), gradients top and bottom, highlights as signs, arrow with “Direction from the drawn line”, smooth camera and keyframes for the camera flight. Every one of these settings is in the Animator, so you can also build the video yourself step by step.

The project is called "Tour name · Quick video" and appears under **Projects → Created automatically**. If
you rename it, it moves to your projects.

> Not included yet (coming later): photos of the tour with a short stop, music, trips with several tours.

### 🧭 Tour assistant — from the tour to the finished project (since v0.9.689) ⭐

**File → “Tour assistant…” (⌘⇧N).** One window, three inputs, one button:

1. **Track**: “From the archive …” or “File …” (a file from outside is added to the archive first).
2. **Template**: preset with ★ “My default”.
3. **Project name**: preset with the name of the tour.

**“Go”** does the rest and shows every step as a line:

- **Track check with repair** of all red and yellow findings. Whatever you marked as “That's fine
  as it is” in the archive stays untouched. Gaps are routed along paths by the tour's activity
  (hiking → walking, bike → cycling, car → driving), straight only when no route fits or there is
  no network. The result becomes a **new version** in the archive; your file stays unchanged.
- **Project with the template** on that version.
- **Highlights as signs** (tick, on by default): peaks, passes, viewpoints, waterfalls, huts,
  castles, ruins, monuments, attractions and lakes (at the shore) from OpenStreetMap within 120 m
  of the track; villages up to 400 m fill gaps. Ranked (peaks first, near before far), each name
  once, spread along the tour, one per 5 km, eight to sixteen. Plus, from the track itself, the
  highest and lowest point (when the tour climbs at least 150 m), the fastest stretch (from 6 km/h)
  and the steepest stretch (from 8 %), each with its value, and start/finish with the place name. The signs then sit
  in the Animator and the Tour Map in the project's sign style and can be edited or deleted like
  any sign. Without network there is one line and no signs. Without the assistant use the
  **highlights window**: in the Animator and the Tour Map, **“🏔 Highlights from OpenStreetMap”** in
  the signs section. Add photo folders, tick the sources (places from OpenStreetMap, track spots,
  stops with photos) and “Find highlights”. The app matches every photo to the track (GPS,
  otherwise capture time), attaches photos to nearby places, finds stops with photos (named via
  the geocoder), groups photo series and lists single photos. In the list you tick or untick and
  edit the sign text; recommended rows are pre-ticked, minor places without a photo unticked. “Add
  as signs” creates the signs, photo cards where a photo belongs, as one ⌘Z step. Photo files are
  not modified.
  **Towns and passes along the route** (tick box in the highlights window, off by default): for
  tours where you want to see where you rode through — a motorcycle day, for example. The app
  fetches every city up to 5 km from the route (small towns up to 3 km), every village up to 1.5 km
  and every named pass the route goes over (up to 150 m, with its height: “Stelvio Pass · 2757 m”),
  named as they are locally. On an out-and-back ride a place is listed once for each pass, and its
  sign appears at that pass. To keep the video readable, the app unticks what would come too
  close for the video length (at most three signs at once, places at least 1.5 s apart; passes
  first, then cities, then villages, nearer before farther) — the row says why, and you can tick
  any place again. They are added as small pins (passes with a yellow pin) that show briefly at
  their spot; after that they are normal signs. OpenStreetMap is asked in a few large sections
  (twice for 500 km), the waiting message shows which one is running; the answers are kept for
  30 days.
- **Jump into the Animator** with the project open.
  **Look of the town and pass signs:** below the sources in the highlights window you set the **opacity** (10–100 %) and **size** of the town and pass signs for the whole project — with less opacity the route and terrain behind stay visible. Changing them updates all town signs already added; if some have their own values, the app asks whether to align them. If OpenStreetMap (Overpass) does not deliver the towns or only some of them, a clear note above the list offers **Try again** and **Retry automatically** (every 3 minutes, at most 10 attempts) — the other suggestions and your ticks stay as they are.

If there was nothing to repair, the list says so and the project hangs on the original file.
Photos and highlights come in the next stages of the assistant.

### 🖼 Project tiles show the last state (since v0.9.689)

The app photographs the preview of the open module (map with track in the Animator and Tour
Map, chart in the data animator, map in the web map) four seconds after the last change and
when leaving the module. The project tile in the archive shows this picture instead of the tour
thumbnail: satellite, track colour and overlays are visible when choosing. Templates take over
the picture of the project they were made from. The pictures live in `Bibliothek/bilder/projekte/`.

### 🧩 Templates — empty projects with your look (since v0.9.689) ⭐

**A template is an empty project:** everything design-related, nothing that hangs on the track.
It carries map style and map sliders, track shape (line, width, colour, glow, shadow, age colour,
colour-zone mode), running dot, camera, tempo base, pause mode, all overlays (font, colours,
positions, fields), sign style and size, photo size, stars, watermark, render settings; for the
Tour Map also format, margin, pins; for the data animator chart style, series, axes, stats fields;
for the geotagger camera offsets, time-from-track, backup, keywords. **Never in it:** keyframes,
trim, timeline events, groups, stages, extra tours, ghosts, sign positions, photos, waypoints.

**Where to find them — four places, none of them needs the tour assistant:**

1. **Archive → tab “Templates”** (next to “Projects” and “Tour archive”). Tiles with map style ·
   format · colour dot of the line · font. Buttons per tile: **➕ New project from this** (first
   choose the tours from the archive, then the name, then into the Animator with the track), **☆/★** sets “My default”, **✎** rename,
   **🗑** delete. On the left: **“New template from project …”**. **“Reisezoom default”** is built
   in (factory settings) and cannot be changed.
2. **Project tile → 🧩**: a small window with “Apply template” (selection) and “Save as new
   template” (name).
3. **Project menu in the header bar**: **“🧩 Apply template …”** and **“🧩 Save as template …”**.
   **“New project”** now also asks for the template (preset: ★).
4. **In the module:** Animator, Tour Map, data animator and web map have a **template bar at the top of the
   sidebar** (“🧩 Apply template…” · 💾 “Save as template…”; no selection field, a template is only the starting point) for the current project.
5. **Automatically:** every new project (opening a track, handing over a collection, “New
   project”) starts with the **★ template** (“My default”). Without your own star, Reisezoom
   default applies.

**Applying** overwrites only what the template carries — keyframes, signs, photos, groups and trim
of your project stay. **Undo works everywhere:** in a module “Template applied” is a normal ⌘Z
step (the other modules change in the background too; before that the app saves a work state you
can bring back under 🕘 “Earlier work states”); in the archive ⌘Z restores all modules of the
project, re-creates a deleted template and puts back the previous star.

**Your previous “own defaults”** (Settings → “Save current settings as default”) become the
template **“Meine Standardwerte”** with ★ on first start — nothing is lost. The button in
Settings and “Keep this look for new tracks” in the “Video done” window now write the ★ template
(“My default”).

---

### Export & import a project (.rzproj, since v0.9.537)

**Hand over a project as one file — no cloud needed.** In the project menu
(click “Session · Project” at the top) or via “File → Export project” you get a
`.rzproj` file: the track, **all projects** of the session (keyframes, signs,
overlays, settings), the tour data from the archive (name, tags, note) and
**preview images** of your photos plus the **images of your signs** — the original photos stay with you.

**Import:** “File → Import project”, the project menu, or simply drop the
`.rzproj` onto the app. The track is added to the archive (folder
“projekt_importe”), the projects attach to the track's session. If the track
already exists, the projects are **added** — nothing is overwritten, same-named
ones get “(imported)”. If the original photos are missing on the other
computer, the photos point to the bundled previews.

Use it to send a project for troubleshooting, move to a second computer, or
keep a backup without the cloud.

## 2b · Opening track files — many formats (since v0.9.282) ⭐

You don't need to have a **GPX**. Just open (via the GPX bar or by drag & drop) any of these formats — the app converts it to a GPX automatically on load and works from there:

| Format | Extension | Typically comes from |
|---|---|---|
| **GPX** | `.gpx` | almost all apps (Komoot, Strava, Garmin Connect, …) |
| **FIT** | `.fit` | Garmin, Wahoo, Coros, Suunto, Strava (bike computers & sport watches) |
| **NMEA 0183** | `.nmea` / `.log` | Canon EOS 6D, marine GPS, GPS loggers |
| **KML / KMZ** | `.kml` / `.kmz` | Google Earth, Google My Maps |
| **TCX** | `.tcx` | Garmin Training Center, Strava export |
| **GeoJSON** | `.geojson` | web / OSM tools |
| **IGC** (since v0.9.782) | `.igc` | flight recorders for paragliding, hang gliding, gliding — GPS altitude, pressure altitude as a sensor value |
| **DJI drone** (since v0.9.782) | `.srt` | subtitle file next to every DJI video (Mini, Air, Mavic, Phantom, Avata) — one point per second, height above take-off as a sensor value. The time is local time without a zone (note in the Inspector). Ordinary film subtitles are skipped as „no track“. |
| **Dashcam** (since v0.9.798) | `.dat` | GPS file next to the video, e.g. Vantrue — one point per second, time in UTC; several drives in one file become one tour with breaks in between. Other `.dat` files are recognised by their content and skipped as “no track”. |

Elevations and timestamps are carried over — as far as the format contains them — which matters for geotagging and the speed readout.

**Export as GPX:** Via the menu **Reisezoom → "Export as GPX…"** you save the currently loaded track as a real `.gpx` file — even if it came from another format. Handy when, for example, you need a clean GPX out of a camera `.log`.

**Export as CSV:** Via **Reisezoom → "Export as CSV…"** you get the same track as a table (`index,lat,lon,ele,time`, time as ISO-UTC). Ideal for spreadsheets, your own analyses, or importing into other tools.

> Note: A `.json` is only recognized if it looks like a GeoJSON track; a `.txt` only if it contains real NMEA sentences (`$GP…`).

---

## 2c · Module: Library 📚 — every tour in one place (since v0.9.486) ⭐

![The library: every tour with map, distance, elevation gain and duration.](img/handbuch/archiv-touren-en.jpg)


Collect tours for a few years and you end up with hundreds of GPX files scattered across
folders — and you can never find the right one again. That is what the **Library** is for:
it reads your track folders and shows every tour with a picture, a date and the numbers.

**Set up (once):** open the **📚 Library** tab → **“📂 Folders & scanning”** at the bottom
left → **“+ Add folder”** → pick the folder your tracks live in. The app reads it straight
away; **700 files take a good 20 seconds.** Sub-folders are included. You can watch as many
folders as you like. (While there is no folder, the empty area shows a big **“+ Add folder”**
button.)

### 🗺📷 Tours and media belong together — the tour page (since v0.9.787) ⭐

![A tour selected: on the right its map, figures, track check and description.](img/handbuch/archiv-tour-gewaehlt-en.jpg)


**Double-click a tour** to open its **tour page**: the map with the track and a point for every photo and clip in the
middle, the media strip in recording order below, the tour on the left (date, place, values, elevation profile, logbook)
with the actions **🎬 Video ▾** (quick video, Animator, data animator), **🗺 Map as image**, **⬇ Export …** and
**＋ Media from the same day …**. Click a picture to see its capture data on the right, double-click to open it large.
**„← Tours“ or Esc** takes you back to the same place in the list. The tour details on the right now also show
**„📷 34 photos · 🎬 5 clips“** with a picture strip and **„Open tour ▸“**.

**Tabs „Overview | Logbook“:** above the map you switch between media and the **logbook**. The logbook shows the tour
day by day on the right — driving time, breaks and overnight stays at the top, then the days (multi-day tours: three
days, „＋ more days“ shows the rest) and for each day the entries with place, duration and distance. Click an entry to
see its spot on the map; click a point on the map to select its entry. With **⋯** you rename an entry, add a note or
merge it with the previous/next one; **„Undo“** takes back the last change. Names and notes apply everywhere in GPS
Studio — in the GPX Inspector, in the Animator and in the video.
The logbook is on the right in **„Overview“** too (the picture strip and photo points stay); a clicked photo shows its
capture data there, **„← Logbook“** takes you back.

**What belongs to a tour?** Everything recorded **during the tour** (half an hour before and after counts too) that —
if it has coordinates — lies **at most 2 km from the track**. Without coordinates the time decides. A photo may belong to
several tours, e.g. when two devices recorded the same tour. **You have the last word:** right-click a picture →
**„Remove from this tour“**; **„＋ Media from the same day“** shows everything else from the tour's day with the reason
why it isn't included (outside the tour time, more than 2 km away, removed by you) — tick it, done. A photo's details
list all its tours with **✕** and **„＋ Add to a tour …“**. These corrections apply **everywhere in GPS Studio** — in the
archive, in the Animator („Media of the tour“) and in the quick video.

**Documents of a tour (since v0.9.790):** on the left of the tour page there is the **„Documents“** block — for the
announcement as a PDF, the route description, tickets, a list of participants. Use **„＋ Document …“** or simply drag
files onto the left column (PDF, text, Markdown, Word, OpenDocument, Pages, spreadsheets, HTML). The file stays where it
is and is never changed — GPS Studio only remembers the link. A click opens it in its app, **⋯** shows it in the Finder
or detaches it from the tour (the file stays). On a Mac the first page shows as a small preview. The documents' **text**
counts for the archive search: if „Schwarzenburg“ is only in the PDF announcement, the search still finds the tour.
Scanned PDFs without a text layer don't count (GPS Studio says so when adding). If a file was moved or the drive is
disconnected, it says „not found“.

**Large view like a light table:** the filmstrip (the photos you browse) below, the map with the tour and the photo's
point on the right, capture data and tours underneath — click a tour to open its tour page.

**One search for both:** search the tour archive for a place or name and **„📷 N photos and clips for …“** appears above
the list — direct hits and the photos of the tours found, even if the photo itself has no place in it. A four-digit
number works as the year („Masca 2023“). In Media, the search shows the matching tours at the top.

**Make a tour from photos:** no GPX, but photos with a location? Mark them in Media (⌘-click) and right-click
**„🧭 Make a tour from these photos …“** — or click **„🧭 Tour from these photos“** in the day header. The photos are
connected in recording order, as straight lines or **along paths** (on foot, bike, car). The new tour lands in the
archive and opens its tour page right away. **Since v0.9.790:** a small map in the dialog shows the result first — each
day in its own colour, the photos as dots. Every travel day becomes its own **stage** (no line overnight), every photo
sits on the line exactly at its capture time, and between two photos the dot waits at the earlier one and sets off just
in time to arrive — the lunch break is no longer smeared across the route. A photo with an obviously wrong location (an
impossible jump there and back) is left out and shown red in the preview. Along paths, the tour gets elevations from the
terrain.

**Days and trips:** in the Media grid, every day header shows **that day's tours** — a click opens the tour page. A
**collection** (e.g. „Tenerife 2026“) has the button **„🗺 Trip page ▸“** at the top, several marked tours have **„View
as a trip“**: all tours in their own colours on one map, all photos and clips of the trip below, sums and the tours on
the left (click → their tour page), plus **„Trip video …“** and export.

**Export with right-click:** right-click a tour (or several marked ones) → **„Export …“** → choose the format: GPX, KML,
KMZ, TCX, GeoJSON, CSV — or for one tour a **project** with all settings. One tour goes wherever you like (its name is
suggested), several become single files in a folder. Mark **photos and clips** in Media with **⌘-click** (Windows: Ctrl)
or **Shift-click** and right-click **„Export …“** — or **„Export all filtered …“**. As an **original copy** or **smaller
as JPEG** (1080, 2048, 3840 pixels or full size — also from RAW and HEIC), optionally **without location and camera
data** (for sharing — including the location in XMP/IPTC written by Lightroom or „Set location“; the colour profile stays), with the original name or as **Date_Time_Place**. Your originals stay unchanged, nothing is
overwritten; the status box at the bottom right shows the progress.

### Import assistant — drop the tour, take it over step by step (since v0.9.793)

**How do I get track, photos and clips into the archive after a tour with little work?** With the import assistant:
after the tour, put the track (e.g. the GPX from Komoot), your photos and clips into an inbox folder and start the
assistant in the library with **“Import assistant …”** (bottom left) or via **File → Import assistant…**. It only opens
when you start it, and it needs a new track in the inbox.

1. **What's in the inbox?** You choose the inbox folder and the target in the archive once; both are remembered. The
   assistant shows the new track, the number of photos and clips and what stays behind. A track that is already in the
   archive does not count as new.
2. **The track:** map, distance, date, duration and the result of the track check.
3. **About the tour:** title (suggestions from the places, e.g. “Around …”), type (pre-filled from the speed), note and
   collection — a new one too.
4. **Photos and clips:** they lie on the map by their capture time. If the camera stores no time zone, the assistant
   works it out from the track. Photos with their own GPS keep their position, shots from another day stay in the inbox.
   **If there is only a track in the inbox,** the assistant looks in the media archive for photos and clips from that
   time and adds missing locations if needed.
5. **Import like this?** An overview of what happens: a folder “date title” is created in the target, track, photos and
   clips (with Lightroom sidecars) move there, the photos get their position (backed up as a ZIP first), the tour goes
   into the archive with title, type, note and collection, the logbook is created and the photos are read into the media
   archive.
6. **What next?** Done, tour page with logbook, edit photos in the Geotagger, quick video, video assistant, design the
   video yourself in the Animator, create a map or animate data.

### New in v0.9.798: a more precise line, towns and passes, dashcam

- **Track points by distance:** the line now follows your GPX with one point every 10 m — on long tours hairpins stay on the road. Far right on the “Points” slider it uses all points (up to 50,000). Speed, gradient and distance always come from all points.
- **Towns and passes along the route:** the Highlights window has an option to place every town you pass through and every pass as small pins — thinned out so the picture does not get crowded.
- **Versions for elevation and time too:** if you only correct the elevation or repair times, “Replace in archive” creates its own version you can go back to with ↩︎.
- **Dashcam:** GPS files from dashcams (`.dat` next to the video, e.g. Vantrue) are read.
- **Fixes:** no more black wedge in the video when terrain tiles fail, “Smooth camera path” up to 4000 m, on Windows the first export goes to “Videos”, and the library is released cleanly on close. Thanks to @kaennchenstruggle for the contributions!

### New in v0.9.797: fixes from tester feedback

- **Deleting a project while it is open:** the project is closed everywhere — its track does not stay in the Animator and does not come back with the next click. “＋ Tour” with no project open opens the tour with its own project; in an empty project the first tour becomes the main tour. With a tour open, the project menu at the top also offers **“New empty project …”**.
- **Changing the title:** in “Overlays” the editor now shows the **text lines at the top** — the “Name in the list” field is only the name in the list. **Double-clicking a text in the preview** (e.g. the title at the start) puts the cursor straight into that line.
- **Keyframe changed by accident?** With a keyframe selected, moving, turning or zooming the map makes it take over the new view — a quiet line at the bottom says “Keyframe #2 takes over the map — ⌘Z undoes it”. **One ⌘Z** (Windows: Ctrl+Z) brings the keyframe back exactly.
- **Photo stop:** the round photo pin after the stop follows “Stays visible” and the fade-out instead of staying until the end of the video; you can drag its timeline bar shorter at the right edge. Moving a photo stop in the timeline moves its spot along the route — the camera flies to the new place. If the photo stop then sits more than 200 m from where the photo was taken, the caption names the place at the new spot; the time stays the time of the shot.
- **Breaks** from the logbook sit in the right place, also when the route passes the same spot twice, and the symbol can be set back to the **coffee cup**.
- **Editing a sign = as in the video:** the sign you are editing now sits exactly as in the finished video — same size, same place (since v0.9.846 exactly on its point at the picture edge too). Text signs can be grabbed by their text again after “↔ Move”, and a space typed on the map no longer jumps to the start.
- **Zoomed timeline:** keyframes outside the visible part can no longer be grabbed by accident (that could point the camera at the starry sky).

### New in v0.9.796: small fixes

- **Track check: find the archive's errors in the inspector.** If the archive flags a tour with “track has errors”, open it with “Repair in inspector”. At the top of the inspector the track check lists each kind of finding, and below it the individual spots as small buttons with their kilometre. A click jumps there, marks it on map and elevation profile and offers “Repair”. After repairing and “Replace in archive” the notice in the archive is gone. If the archive's result comes from an older check, GPS Studio checks the tour again when you open it and tells you what changed — often there is nothing left to repair.
- **Logbook: change the way of travelling.** On the tour page, the logbook entry menu “⋯” has **“Change type”**: drive, ferry, hike, walk, bike, run, water sports or break. A type GPS Studio only guessed can be confirmed there. The change applies everywhere — inspector, Animator, video assistant and the tour summary. “Undo” below the list takes it back.
- **Show the stage's vehicle.** In the stage editor, below “Travelling by”, there is the switch **“Show the stage's vehicle”**. On (default), the moving dot becomes the section's means of transport — car, plane, boat. Off, it keeps the shape you set under “Moving dot” (ball, arrow, symbol or own image); the means of transport then only decides whether the line follows the road or flies as an arc. No dot at all, just the line: button “Set up moving dot …” right below it, then untick “Show moving dot”. The switch applies per stage and takes effect at once.
- **Stage moving dot in 3D (since v0.9.884).** In the stage editor, switch between **2D** and **3D** to the right of “Travelling by”: the means of transport then moves as a 3D model, and for car, drone, camper van and hiker you pick the body shape below. 2D or 3D applies to all vehicles in the project. If you want something else to move, Santa Claus for example, click “Set up moving dot …” and pick a shape in the “3D” tab — “Show the stage's vehicle” switches off by itself. Every track has this tab; several tours move in 3D when they run one after another.
- **Place search: town before village.** If several places share a name, the search takes the town before the village (“Lindau” → Lindau (Bodensee), “Frankfurt” → Frankfurt am Main). If a neighbouring station is already set, the nearest place of that name wins.
- **Media:** photos you move or rename in Finder or Explorer show up in their new place right away, with the date that is now in the file (see “Keep up to date by itself”).

### New in v0.9.795: sturdier rendering

- **Aerial imagery at a border:** if your tour runs right along a border, the app also fetches the neighbouring country's aerial imagery for that corner. Where that service has no image, the spot stays transparent and the base map shows through — no warning and no needless retries.
- **Render browser crashed:** if the hidden browser that records the video frame by frame crashes mid-render, the app restarts it and continues at the same frame (“Render browser restarted – continuing at frame …”), at most twice. The video does not get longer or shorter. The log says why it crashed and how much memory was free — send it along if this happens more often.
- **Media:** while photos are read in in the background, a search list no longer jumps back to the top as you scroll.

### New in v0.9.794: quicker editing

- **Add tour:** at the top of the tour column in the library there is **“+ Add tour”** — with track file, watch a folder and import assistant. You can also simply drag track files into the library.
- **Several logbook entries as their own tour:** in the GPX Inspector logbook, **⇧-click** selects a range, **⌘-click** (Windows: Ctrl) single entries. The bar above the list offers **“Selection as its own tour …”** — from the first to the last selected entry, breaks in between included. That way you get e.g. the hike including the rest out of a file that also holds the drive. Esc clears the selection.
- **Stage editor:** drag stations by the handle ⠿ or move them with ▲▼; way of travelling, free curve and height move along. **Reverse** keeps the height of a high flight (the profile then runs the other way). A point set on the map can simply be **named** — nothing is searched; the magnifier next to it searches the text as a place if you want.
- **Signs:** a new sign appears on the map at once (dashed, “Type text …”) — you can **type the text right on the map**, the field on the right follows. **Double-click** a sign to open the sign editor.
- **Overlays:** clicking an overlay in the preview shows an **✕** in its corner — one click switches it off (⌘Z brings it back).
- **Play preview** keeps the panel on the right open (stage editor, sign editor). An unchanged stage is not recalculated.
- **Notices on the map** (e.g. “no official aerial imagery”) can be closed with ✕.
- **Keyframes keep the moved map:** a keyframe without a fixed centre (“camera follows the track”, or the overall view) now also remembers where you moved the map — as an offset to its centre. The camera keeps following, just with your framing; between two such keyframes the offset is blended. Switching “camera follows the track” on again at the keyframe clears the offset.
- **View not saved:** if you move the map with no keyframe selected (for example after the preview has played to the end), a quiet warning line appears at the bottom of the picture — “click keyframe #2 first …” or ““Capture keyframe” adds one at this spot”. It has no buttons and goes away by itself.
- **While rendering**, the detail column on the right is greyed out and locked as well.
- **Signs at the edge:** since v0.9.846 a sign always stands exactly on its point. At the edge it moves out with the map, and under the logo it disappears behind it — it is no longer pushed into the picture, so it no longer slides against the terrain while the camera moves. In the editor just like in the video. (Before, it was pulled in at the edge by up to a third of its size.)
- **Flight in the air:** the vertical lines under a high arc no longer flicker in the preview — when they are too close on screen, the app draws only every second, fourth … line.

### 🩺 Track check — the archive tells you what is wrong with a track (since v0.9.688)
A GPS spike, a gap or a camera writing ten points per second usually shows up only in the
finished video. So the archive checks every tour on import and shows a **warning sign ⚠︎** top
left on the tile: **red** = visible in the video (spikes, cold-start outliers, garbage elevation,
damaged file), **yellow** = degrades picture or data (gaps, missing elevation, impossible speed,
time running backwards, duplicate points, repeated seconds, standstill drift, clock set wrong).
Notes such as "no timestamps" (planned route) or "times without time zone" are grey and get no
sign. Only what the app can repair is reported.

The **detail column** shows the line "Track check: 3 spikes, 1 gap (240 m)" with three
options: **"Repair in Inspector"** opens the tour there with the findings box, **"Check again"**
recomputes the tour (e.g. after a repair), and per finding **"That's fine as it is"** — the app
then stops reporting that kind for this tour, neither on the tile nor when loading. Hidden kinds
are listed in grey below with "show again". A new version of the tour (after healing) is checked
afresh.

**What is never a finding:** a pause at the same place (inn), an overnight break with kilometres
in between (multi-day tour), the jump between two stages, and wide point spacing in planned
routes without time.

**When it checks:** on import, when opened in the Inspector, per tour via "Check again" and for
the whole archive via **"🩺 Check all tours"** bottom left (progress in the header — at the end "🩺 Track check: 35 checked · N with findings" stays there —, "Cancel" next
to it; about a minute per 1000 tours). After the update the archive asks **once** whether to
check the existing tours — "Later" never asks again and tells you where the button is.
**Nothing runs unasked in the background.** Checking only counts; your files are not changed.

**Damaged files:** if a GPX appears in the error list as "damaged, repairable" (cut-off
transfer, an "&" in the name, missing header), **"🩹 Repair"** puts a healthy copy into the
archive as a tour. Your file stays as it is.

### 🧭 The journey — tours in sequence, with their own stage times (since v0.9.671)
**Create stage (since v0.9.783).** Under *Tracks*, next to “＋ Add tour”, there is **“＋ Create stage”**. The editor opens in the right-hand column (✕ or Esc closes it). A stage is a
route without a GPS recording — journey there, flight, ferry, drive — that runs between or before your real tours.
Type the stops (Enter) or press 📍 and click on the map; between two stops choose **“then by …”** (car, motorbike,
bike, walking, train, boat, plane) — mixed within one stage, e.g. Berlin –plane→ Tenerife –car→ hotel. Under
**“Position”** you choose where it runs: before the first tour (journey there), between two tours or after the last;
start and destination are then prefilled with the end of the tour before and the start of the tour after. The stage
gets its own row (🗺, ✎ edits it again) and runs like any tour; the running dot shows the vehicle of the current
section. The stage belongs to the project (it also travels in the `.rzproj`) and has no clock time.

**Means of transport.** At the very top of the editor is the **“Travelling by”** row with 25 symbols (since v0.9.792, drone since 2026-11-10, reindeer sleigh since v0.9.883, wheelchair and expedition truck since v0.9.884): car,
motorbike, camper van, expedition truck, bus, bike, mountain bike, hiker, runner, wheelchair and horse rider follow roads and paths (the wheelchair takes the same way as the hiker; GPS Studio does not check whether it is step-free); ski, reindeer sleigh, train, boat,
sailboat, ferry, kayak, SUP, plane, helicopter, drone, paraglider and hot-air balloon go in an arc (ski and sleigh with heights from the
terrain, water and air flat). A click applies to all sections — or, with a point selected, from that point on. Single
sections are changed in the list between two stops; there you can also switch off “Road” (“Arc” for the arc ones), and
the section becomes a free curve. The small bar at the selected point always stays inside the map; drag it aside by its
grip ⠿.

**Drawing a stage.** The quickest way is to click the route onto the map: every click sets a point, a click on the line
inserts one in between, and you drag a point to move it. Every section **follows the road** (tick “Follow the road” in the
list). Click a point and it gets two **handles** and a small menu (*Sharp corner* · *from here by …* · *Delete
point*): drag or turn a handle and the two sections at that point become a **free curve** — that is how you draw an arc
over the sea or cut a corner. **Double-click** a point for a sharp corner, **Delete** removes the selected point, **Esc**
clears the selection, **⌘Z** undoes the last step. Below you set how **soft the curves** are and how **fine or coarse the
road** is drawn (coarse only really shows on long sections; a city street keeps its shape). At the top you see points and
distance; *Smooth all* resets your own handles and sharp corners, *Reverse* flips the direction, *Clear route* starts
over. Clicked points are named after the nearest place; a stage that attaches to a tour gets a short name “→ destination”,
and instead of the cinema flight the camera glides on in 1.5 seconds. **🔄 Round trip — back to the start** (from three
points, since 2026-10-08): the stage leads back to the start at the end; the way back has its own row “↩ A” with its own
means of transport and “Follow roads”. A click on that way adds a new last stop there; the name then reads
“Start 🔄 middle”.

**Across the date line (once around the world):** every stage takes the shorter way from the previous stop — whether it
goes east or west follows from the order of your points (Tokyo → Alaska flies across the Pacific, Alaska → Tokyo back).
Line and camera cross ±180° without a jump. If a single section should span more than half the globe, add a point in
between. GPX tracks that cross the date line (Fiji, flights across the Pacific) are drawn without a line across the
whole world map, too. **Since v0.9.792** videos across the date line render through (before, the export stood still there
for minutes), the camera no longer jumps to the other side of the Earth, and on a trip once around the world the globe no
longer spins a full turn at the end.

**Apply a stage and change it later.** While the editor is open, the stage is a sketch; only **“Apply stage”** turns it
into a track for preview and video (a hint in the editor reminds you — if you start the preview with the editor open, the
app applies the stage by itself). You can change it at any time: in the list under *Tracks* the **pencil ✎** of the stage opens the same
editor as when creating it, already filled in — add or move points, set the height, then apply again. A different **means of transport** shows on the map
right away for a finished stage; the matching route (footpath instead of road, flight arc …) is calculated by “Apply stage”. **“Cancel”**
brings the old means of transport back. At the top of the editor
are two tabs: **“Route”** and **“Line & moving dot”** — the latter has every setting of a normal GPX track (flat line or 3D tube, colour,
width, afterglow, moving dot). Switching tabs applies your changes to the route. **Place search:** the app asks two map services at
the same time (Photon and Nominatim, both OpenStreetMap) and takes the first answer; while searching you can press
**“Cancel”** and click the place on the map instead.

**High flight — flying up into the sky (since v0.9.792).** Every section of a stage has a **“Height”** button in the
list. It opens a small height editor: at the top, the slider sets the **highest point** (10 m to 1,000 km); below it you
see the section's **profile** — from the ground at the start over the peak back to the ground at the destination. Drag
the points with the mouse; **double-click** in the profile adds a point, double-click on a point removes it. Three
presets get you started: *Arc* (peak in the middle), *Plateau* (up quickly, a long time at the top, then down) and
*Climb* (climbing for a long time, down shortly before the destination). The curve always runs smoothly through your
points and never below the ground. Setting the slider to 0 switches high flight off for that section.

This lets you show even a short distance as a big, high flight — say 30 km across the Alps at 300 km altitude. When you
apply the stage, the app switches on **terrain** and **✈ Flight in the air**: the line sits at its height, with plumb
lines and a shadow on the ground. If the camera is fixed, the app sets it to **Follow**: the camera climbs with the dot
and pulls back with the height — from a few hundred kilometres up the map becomes a **globe**, and on the way down it
comes close again. Your own camera move stays as it is. A high flight does not count towards ascent/descent (a 300 km
flight is no climb); it still shows in the video's elevation profile.

**The camera circles around.** When the camera follows the flight it turns half way around: it starts behind the flight,
sees the arc **from the side** at the top and looks back at it on landing; high up it tilts flatter. The switch **“Camera
circles around (arc from the side)”** is in the height editor (on by default). The arc looks best from the side when height
and distance are about the same (e.g. 15 km up over 17 km); at 300 km over 17 km it becomes an almost vertical needle — and
instead the globe and a starry sky fill the picture.

**Map flight — fly to one place, no route needed (since v0.9.865).** You only want to show where something is — the camera comes from the globe and flies towards a place? In the archive under *Projects* → **"New project"** → **"Map animation without GPS"** → **"Map flight"** (or on the start page "Map animation without GPS" → "Map flight"; the other choice "Animate a route" is the stage workflow below): type the place (e.g. "Masca Tenerife" — with country/island the search finds the right one), **Search**, click the right result, choose the **length of the flight** in seconds and **fly in from** *Globe*, *Country* or *Region*, then **"Create map flight"**. The app creates a project "Map flight ‹place›": the camera starts looking straight down, flies in and tilts over the place at the end; the place sign stays until the end, there is no line and no position marker, and the number overlays (distance, elevation) are off. You can untick **Show place sign** in the dialog. **Without a place** (leave the field empty) you get a *free flight*: the camera starts above the globe and you set everything else. **Fly freely, keyframe to keyframe:** move the time slider, pan, zoom, tilt and rotate the map, **"Keyframe here"** — as often as you like, even far from the start. Afterwards everything is free: the **keyframe editor** is on — move keyframes, add more (e.g. a turn at the end), change the length, add a sign or photo, like with any tour. Internally the place is a "Show only the places" stage with an invisible second station 30 m away.

**Show only the places — places one after another (since v0.9.792).** For “I was here, and here, and here” without a
recorded track: create the places as a stage and tick **“Show only the places (no line)”** in the stage editor. There is no
line and no moving dot; each place appears in turn as a sign and stays until the end, at an even pace no matter how far apart
the places are. Below it you set the **seconds per place** and the camera: **“Everything in view”** (the map stands still,
all places visible) or **“Fly to each place”** (the camera flies from place to place and stops there). The app sets the
length of the video to match.

**What the app does with a stage by itself.** Every stop you set yourself gets a **sign with its place name** (tick *Label
stops* in the editor, on by default; a sign you changed stays the way you set it; the **eye** next to a stop turns just its sign off and on again). The sign at
the start appears with the start, the one at the finish goes with the arrival — title and end card stay clear. The **duration in the video** follows
the distance and the transport: a flight is over in a moment, a long drive takes a bit longer, a walk almost as long as a
tour — make it faster or slower via its pace like any stage. Road and path get their **elevations from the terrain**;
flight, ship and train stay flat in the elevation profile and do **not count towards ascent/descent**. In the overlays the
**kilometres** of the stage count, **time and speed** come only from the real tours. **📚 To archive** (in the editor of a
saved stage) puts it into the archive as a tour — listed there as *planned*.

**Map animation without GPS.** No recording at all, but you want to show a route — the journey to your destination, a
planned route? In the archive under *Projects* → **“New project”** → **“🗺 Map animation without GPS”** (or on the start
page) the app creates an empty project, opens the Animator and right away the stage editor. The first stage becomes the
project's track (row 1 with 🗺); add more stages and real tours as usual.

Several tours in the Animator, sequence **journey**: they run one after another, and in between
the camera flies to the next stage. The **Tracks** list now also shows the first tour as
**stage 1**, and every stage has its own field for its **length in the video**:

- **Field empty** — the stage gets its share of the total length, split by size.
  That is exactly how it worked before.
- **Number entered** — the stage runs exactly that long. Fill in every stage and their sum
  is the length of the animation.

Between two stages sits the **transition**, with its own style and its own length:

- **Cinematic flight** — the camera zooms out, flies across and zooms back in (default).
- **Straight line** — straight across, without zooming out.
- **Pause** — the moving dot waits and the camera stays put; the picture moves on with the next stage.
- **Cut** — no transition; the next picture already sits at the start of the next stage.

If the transition's length field stays empty, the shared **flight time** below applies.

**The test run now really shows the journey** (since v0.9.672): stage by stage, with the
flight in between. During a transition the running dot disappears — it sits at the end of the
old stage while the camera is on its way. **No straight line** is drawn across the map between
the stages; every stage is a strand of its own.

Who leads the camera: if you have set **keyframes**, they apply. If **Camera follows track**
is on, it follows the running dot across all stages. Otherwise it holds each stage's overall
view, just like the rendered video.

### 🌊 The swarm — all tours run at once (since v0.9.557, fully in the Animator since v0.9.569)
Select several tours (⌘/Ctrl-click) or open a collection and choose
**"🌊 Animate as a swarm …"** — a small dialog asks for the **speed mode**,
then the selection goes **straight into the Animator**:

- **All at the same speed** (default): the longest tour sets the video length,
  shorter ones finish earlier and their dot stays at the finish.
- **Finish together** (photo finish): every tour is scaled so all arrive
  exactly with the end of the video — short ones run slower, long ones faster.
- **Real time — with breaks**: every tour runs by its recorded timestamps —
  fast sections fast, and during a rest the dot really stands still. All start
  together; the tour with the longest duration sets the time axis. Tours
  without timestamps (planned routes) move evenly.
- **Real time — without breaks**: same as above, but breaks are cut out —
  pure moving pace is compared.

Your last choice is remembered; the mode itself is stored with the line-up —
pick the same tours again and it is back. Every tour keeps its colour from the library.
With many tours, a loading window counts along ("Loading tour 37 of 96 …").

Inside the Animator you then have **everything** you know from a single tour:
map styles and 3D, camera keyframes and the trial run, intro and hold,
resolutions up to 4K and portrait. Two things are swarm-specific:

- **🎥 Camera follows** (above the tour list): *nobody* (overview, the
  default), *the longest tour* — or **any single tour** of your choice. The
  camera accompanies it and **stays put at its finish** while the rest keep
  running.
- **Don't highlight the main tour** (checkbox above the tour list, since
  v0.9.618): normally the main tour gets shadow, glow and the big runner
  dot. With the checkbox it looks like all the others — nothing stands out.
- **⏱ Start delay** (since v0.9.626): every extra tour has a **"starts
  after X s"** field in the tour list (video time; 0 = starts together).
  In "photo finish" a delayed tour still arrives on time; in the other
  modes it simply sets off later at true speed. The **main tour** can wait
  too ("main tour starts after X s"): it keeps shadow and runner dot, the
  swarm keeps moving meanwhile, and it catches up by the end of the video.
  Preview and video show the same thing. Typical use: the planned loop runs
  in full while the part you have already walked starts mid-way.
- **Swarm numbers in the overlay:** "Distance done" and "Remaining" are the
  **sum over all tours** (how far the swarm has travelled altogether),
  "Distance" is the grand total — plus **"Still under way"** (e.g. "37 / 96")
  and **"Tours in total"** ("96 · 812 km"). Time, speed and elevation fields
  still show the longest tour.

The sequence (swarm or journey) is **chosen in the library** — the Animator
shows it above the tour list. To switch, simply hand the selection over again
in the library using the other button.

### "Add this tour to the archive?" — on opening (since v0.9.553)
A tour enters the library through the **watched folders**. Anything you open
through a file dialog used to pass it by — now the app checks on opening, in
any module:

- **It is exactly the library file** → nothing happens, everything as usual.
- **The library knows the tour, but the file comes from elsewhere** → a hint
  tells you that you are working on a **copy outside** the library (with the
  name of the library version). Useful when you grabbed an older file from
  your Downloads folder.
- **The tour is new** → the question **"Add this tour to the archive?"**. On
  **yes** the file is **copied** into your watched folder — the original
  stays put — and from then on you work with the library copy. With several
  watched folders you pick the target; with none, **Documents › Reisezoom
  Touren** is created for you.
- **After repairing a track in the inspector**, saving asks directly for
  archive tours: **"Replace in archive"** overwrites the original (backed up to
  the app storage first) — collections, projects (keyframes, photos, signs) and
  journey/swarm line-ups move along automatically. **"Save as new file …"** is
  the previous way; without the archive nothing changes.

**And the cloud?** If you have set it up, the added tour goes up on its own — the sync takes
everything that is in the archive and notices the change by itself. It does not happen
instantly: there has to be about a minute and a half of quiet first, so that not every little
thing ties up the line.

It only asks when you open a file yourself. App start, library clicks and
cloud imports stay silent. A **"no"** can be remembered per tour (checkbox in
the dialog), and then the question never comes back for that tour.

**The sidebar on the left decides which tours you see at all:**

| Section | Shows |
|---|---|
| 📚 **All tours** | everything, done and planned mixed |
| ✅ **Done** | only what you actually rode or walked |
| 📝 **Planned** | only the routes still ahead of you |
| ★ **Favourites** | your marked tours |
| 🚫 **Hidden** | what you put aside (only appears when there is something) |

Below that sit your **collections**: one click shows **only that one**, a second click undoes
it, the **⋯ button** on the collection (or a right-click) opens rename, show, “All in
Animator”, duplicate and delete. **Duplicate**
creates a “(copy)” with the same tours in the same order — handy for building a variant
without touching the original (and its Animator settings). The app remembers the
section you were last in.

**📅 By date and 📁 By folder (since v0.9.781)** — below, just like for photos: year → month → day with the number
of tours, and your watched folders with all subfolders (subfolders are counted in). Clicking a year, a month or a
folder unfolds it and shows exactly those tours; a second click folds it and clears the selection. The date goes into
the period field at the top (“custom period”), the folder appears as a chip **“📁 Tours › 2024 ✕”**; **Reset filters**
clears both. Filters belong to the library: after switching to another one the archive starts on Tours without filters, and if no
tour matches the filters, the empty archive shows a **„Reset filters“** button. **Several rows with ⇧ Shift:** click one row normally, then a second with Shift held — everything in
between is shown, e.g. 2023 to 2024 or 4 to 12 March (since v0.9.790).

**Which day does a tour belong to?** The calendar day on which it started **at its starting point** — in local time
there. A tour that set off in Norway at 00:44 is filed under that day, even though the GPS records the time in UTC
(22:44 the day before) and even if your computer is in another time zone right now. Date tree, period, year and
month statistics, tile, tour page and quick video all show the same day. A tour across midnight counts for its start
day; a track without timestamps has no date. Once the place of the tour is known, its country's time zone applies
(e.g. daylight saving time in the US). Existing archives are recomputed once on the next start — your files are not
touched.

**Done or only planned?** The app works this out by itself — no matter which app the track
comes from:

| Clue | Meaning |
|---|---|
| Sensor data (heart rate, cadence …) | definitely **done** — that only comes from recording |
| “(Completed)”, “Recorded”, “Planned” in the name | taken over directly |
| no timestamps | cannot be a recording → **planned** |
| otherwise: the **rhythm** | a recording has breaks and a varying pace, a planned route runs through evenly |

The last point is an estimate — it is right for about 9 out of 10 tours. That is why you can
set each tour to **Done**, **Planned** or **Automatic** in the right-hand column; below it you
see how the app recognised it. Your decision survives a rescan.

**Collections — several tours as one unit.** A multi-day tour consists of six GPX files, a
trip of twenty. As a collection they belong together:

- **Create:** select a tour → on the right **“+ Add to collection”** → pick an existing one or
  create a new one. Or **“+ New collection”** below the collections on the left. Faster via the
  filter: search for “Märkischer Landweg” and take **“All 5 matches into a collection”**.
- **Drag in:** simply drag a tour (or a whole selection) onto the collection on the left. The
  collection lights up as soon as you are over it; letting go puts the tours in, and **Undo**
  takes them out again.
- **Right-click a tour:** opens the same choices as the right-hand column, just right at the
  tour: the five tools (Animator, tour map, data animator, geotagger, inspector), “Show
  details”, “◼ As whole tour”, favourite, rename, “Show in file manager”, “Add to collection”,
  “Remove from collection” (when you are in one) and “Move to trash”. If you have marked
  several tours and right-click one of them, the menu applies to all.
- **Show:** click the collection on the left — you then see only its tours, in **their own
  order** (stage 1, 2, 3 …), sorted by date.
- **Carry on:** **“All in the Animator”** hands the whole collection to the Animator — first
  stage as the main track, all others as additional tours. Six stages become one video.
- A tour may sit in any number of collections; deleting a collection deletes **no** tours.

**Five views**, switchable on the right of the bar (the app remembers your choice). **Rows are the default**
(since 09.10.2026): a map image per tour in the archive style (default: the night map; images are drawn the first time
you see them and kept), name, date · activity, distance/ascent/duration, tags with **＋** to add one, the number of
photos and clips and **⋯** for all actions. The **checkbox** selects like ⌘-click; a bar „2 of 36 selected“ then offers
Tags, Add to collection, Export and ⋯. The filter row: search, activity, year, period, **tag**, length and sort order. Tags are listed alphabetically (OA8 before
OA10, upper/lower case doesn't matter); the small button next to them switches to **most used first** and back, and GPS
Studio remembers your choice.
**On the right** (click a row): title (click to rename), ★ favourite, ⋯, a large map image (⤢ opens the tour page), six
figures (distance, ascent, duration, highest point, descent, loop or point to point), description, tags as chips, date,
activity, device/app and folder, the tour's photos and clips and buttons for **all modules** plus **Export**; everything
else is under **„More details and settings“**. **Map style for the archive:** top left on the media, tour and tour-page
maps — the **looks** (Travel atlas, Night map, Minimal, Treasure map, Topo, Nautical, Pastel) and all maps.
**▤ Rows**, **▦ Cards** for browsing, **☰ List** for comparing many tours at a glance, **🌍 Map** —
every filtered tour on one world map, clicking a line selects it — and **📊 Statistics**.
Far-away tours are drawn as dots on the map and only turn into lines as you zoom in;
otherwise they would be invisible. They are drawn in **magenta with a dark outline**: the map
itself has orange roads and beige areas, and an orange track simply vanished on it. Favourites
are amber.

**Clicking a tour** on the map highlights it (white outline, orange line, on top) and opens a
small **info card** right on the map: name, date, activity, distance, ascent, duration — and
the two buttons **“Open in Animator”** and **“+ Add to collection”**. A click into empty space
closes it again.

**The statistics** always add up exactly what is selected right now — so “this collection
only”, “done tours only” or “2024 only” work as well. They show tours, kilometres, ascent,
and hours moving as four large figures (with a ring for done against planned tours). Below:
**distance per year** — bars for kilometres, a line for the number of tours, the current year highlighted;
switchable to **months** (the last 24) and **total** (cumulative) —, the **activity types** with their
kilometres, **activity by month** (one row per year, one field per month: the brighter, the more tours),
the **most frequent starting points** with a small map („Show all“ lists up to 25) and the **longest
tours** — a click opens the tour page, „Show all“ the list sorted by distance. The statistics use the
full width; the details column is hidden there.

**The app fetches map pictures on its own.** After a scan and on every start a leisurely
background run fetches a real map picture per tour from Mapbox — roughly one every one and a
half seconds. The header shows “Fetching map pictures 42/709” while it runs, the cards fill up
one by one, and you can keep working. Every picture is **stored on your machine for good**:
after that the view is offline, instant and costs no further quota. Without a Mapbox token
nothing happens and the line drawing stays. If you don’t want to wait, press **“Fetch map
pictures”** in **“📂 Folders & scanning”** to do it all at once.

**Your own picture for a tour:** in the right-hand column, **“Choose your own picture”** — the
nicest photo of that tour, say. It replaces the preview everywhere. The app stores a scaled
copy; your original stays untouched and may be moved.

**Finding a tour again:**

- **Search box** — searches name, file name, tags and notes. Accents don’t matter
  (“muritz” finds “Müritz”).
- **Year**, **Activity** (hiking, cycling, running …), **Sort by** (newest, longest, most
  ascent …).
- **Reset** puts the filters back; the section on the left stays as it is.

**Carrying on:** click a tour, then **“Open in Animator”** on the right (or tour map, data
animator, geotagger, inspector). **Double-clicking** a card sends it straight to the
Animator. This is exactly the same as opening the file via “Choose track” — just with a
picture and a search in front of it. The **📚 button** in the track bar takes you to the
library from any module.

**Keeping order:** in the right-hand column you set a **favourite ★**, **tags** (e.g.
`Mallorca, test ride`) and a **note**. All of it survives a rescan.

**Renaming:** the title at the top of the right-hand column is an input field — just type over
it. The file name stays visible underneath; clear your name and it applies again. The file on
disk is **not** renamed.

**Tidying up** — three levels at the bottom of the right-hand column:

| Button | What happens |
|---|---|
| **Hide** | the tour disappears from every list but stays in the “Hidden” section — for duplicates or test rides you don’t want to see |
| **Remove from library** | the library forgets the entry, the file stays put (the next scan picks it up again) |
| **Move to trash** | after a confirmation the file goes to the system trash — you can restore it from there as long as it has not been emptied |

**What the cards tell you:**

| Mark | Meaning |
|---|---|
| ★ | favourite |
| “planned” | the tour was only planned, never recorded |
| “off” | the tour is hidden |
| ● (orange) | there are already saved projects for this tour |

**On start the app carries on where you left off** — GPS Studio opens the
project you last worked on, with its tour and in the same module. If you
prefer to start in the archive, switch it off in the settings (“On start,
continue where I left off”).

**The window can open full screen** (since v0.9.864) — Settings → General → “Use the whole screen at startup”. It is on
by default on Windows and off on the Mac (there the window opens at the size and place you last had it). Switch it off
and the app remembers the window's size and position.

**Every project card carries all module icons** — 🎬 animator, 🗺 tour map,
📷 geotagger, 📈 data. One click opens the project straight in that module;
icons with work in them are highlighted, the others are dimmed. A
**double-click on the card** opens the project normally.

**The direction arrow:** if you pick “Arrow in direction of travel” for the
moving dot, the **“Arrow steadiness”** slider appears below it. It sets how
much track around the point the heading is read from — to the left the arrow
follows every twitch, to the right it shows the general direction. The
default is level 5 (60 m); that is enough for one-second recordings, where
GPS noise and real movement are the same size.

**Direction from the drawn line (since v0.9.752):** below it there is a switch with a slider in
metres. When it's on, the arrow points where the already drawn line runs over the last metres — it
always sits exactly on the line, and “Arrow steadiness” no longer applies. The quick video uses
exactly this setting.

**Find duplicates:** the button at the bottom left groups files with an **identical route** —
handy after a bulk export that downloaded the same tour several times.

Since the library exists this is **no longer a problem**: the archive shows
one tour anyway and merely notes "2× files". Clearing up is only worth it if
you want to save disk space. Ticked files go to **your system's trash** —
they are your files, GPS Studio never deletes anything for good, and the tour
stays either way because the library keeps its own copy. That copy is not
listed here.

**Import a single file (since v0.9.631):** a single GPX (or FIT, TCX,
KML …) — say, freshly downloaded from Komoot — doesn't need a watched
folder first: **"📂 Folders & Scan" → "+ Single track file …"**, or simply
**drag the file onto the archive**. The app copies it into its own import
folder (the original stays put, duplicates are skipped) and scans it right
away. **Since v0.9.713** the window then closes, the archive switches to “Tour archive → All tours” (collection, search and filters are cleared) and shows the new tour at the top, selected, with its details open on the right — with several files all new ones are marked. If the archive already knows the file, “Show the existing tour” takes you to it. **Since v0.9.733** the app asks after you pick the files whether the tours should go **into one or more collections** right away: tick existing collections and/or type a name under **“New collection”**, then **“Import”**. A collection that is open at the moment is ticked already. **“No collection”** imports as before, **✕** cancels the import. The tours are added once they are scanned — tours already in the archive too.

**New files:** press **“Rescan”** once after a bigger export. Files already known are
skipped, so it takes seconds.

**Choosing a period.** At the far left of the filter bar is a selector with
**“This year”**, **“Last 12 months”**, **“Last 12 weeks”** and **“Custom period …”**.
The custom option shows two date fields for *from* and *to*; both days are included.
The period applies to everything at once — list, map and statistics all show the
same slice. While a period is set, the year field is greyed out: both mean the same
thing, and the period is the more precise of the two.

**Filter by length.** Next to year and activity sit two small fields **“from km”**
and **“to km”**. Together the three filters answer questions like *“all hikes over
20 km in 2025”*: activity to hiking, year to 2025, “from km” to 20 — done.

**What the statistics compare.** Below the bars is a table **“Activities compared”**:
one row per year (or month), one column per activity. Top right you switch between
**years, months and weeks** and between **kilometres, hours and count**. The weeks
are **ISO calendar weeks** — the same counting Garmin and Komoot use, so the numbers
match what you see there. Across the whole library, weeks quickly become hundreds of
rows; set a period above and the table stays readable. A note under the table
reminds you of that. The strongest
activity of each period is highlighted, so you can see at a glance whether a year
leaned towards cycling or hiking. Below that are your **most used starting points**;
they fill in once the library has named the areas in the background.

**Telling bikes apart.** Besides *Bike*, *Mountain bike* and *Road bike* there are
now **E-bike** and **Gravel/trekking**. They are recognised from the tour name;
where that is not enough you set the activity yourself in the right-hand column —
the choice belongs to the tour and survives every rescan.

**Values from the recording.** If you record with a watch or bike computer, the
**FIT file** holds far more than the route. The library now reads it and shows it in
the detail column under **“From the recording”**: average, maximum and minimum heart
rate, cadence, power, calories, temperature, respiration rate, plus the device and —
if the watch pulled a forecast — the weather at the time.

**The activity now comes from the file.** A Garmin records whether it was a road,
gravel, mountain bike or e-bike ride — more reliable than guessing from the file
name. If you keep several bikes apart on the device, the library keeps them apart
too. The order is: **guessed** from name and speed → **from the file**, where it says
so → **set by you**, which beats both and survives every rescan. The **profile name**
comes along as well: if you named your bike “Gravel” on the device, you will find
those tours through the normal search.

> **What is NOT read:** resting heart rate, age, gender, height and weight are also
> in FIT files. They describe you, not your tour, and are discarded on import — as
> are training metrics such as heart rate zones or training effect. That is what
> Garmin Connect is for; this is about the tour.

**Existing library?** On the first start after the update, existing FIT tours are
re-read once. Depending on the number this takes a moment, but it happens only once.

**All bikes or everything on foot at once.** The activity filter starts with two
collective entries: **Everything by bike** (bike, road, gravel, mountain, e-bike) and
**Everything on foot** (hiking, walking, running). If you keep your bikes apart, this
lets you view them together — the list, the map and the statistics all follow. They
only appear when at least two types of the group actually occur in your library.

The same exists in the statistics: the **“Group”** switch above the “Activities
compared” table turns five narrow cycling columns into one wide one. The total row
stays put while you scroll.

**Sort by column heading.** In the list view every column heading is clickable: one
click sorts by it, another reverses the direction, a small arrow shows what is
currently sorted. Empty values always go last — otherwise “Start point A–Z” would
begin with a screenful of empty cells. The same applies to the “Activities compared”
table in the statistics.
**Column widths.** A thin grip at the right edge of every column heading: drag to set the width, double-click to reset all columns. The widths are remembered.

**Which name does a tour get?** The name stored in the file (for GPX, the route's title). If you renamed the file and
only added to the title — say “T 004 - 2026 10 01 - 1 p.gpx” with “2026 10 01 - 1 p” inside — the file name wins (since
v0.9.874). That keeps your own order, such as days of a trip, in the library, in the animator and in the video.
Meaningless file names like “Activity_123.gpx” leave the readable name alone, and so does a date or number around the title, as in Komoot exports. To give a tour a name of your own, use
**Rename** in the detail column.

**Name all tours after their file name (since v0.9.878).** If you rename your files with your own scheme, say
“T 080 - 2026-12-17 - activity_123.gpx”, while the name from the watch is inside (“Cusco Trecker”), switch
**Folders & scanning → Tour name from** to **the file name**. It applies right away to all tours already in the library;
you do not need to import anything again. Switching back to **the name inside the GPX file** brings the old names
back. Names you gave yourself with **Rename** stay either way.

**Hide, remove from library, trash — what is the difference?** The three buttons
at the bottom of the detail column look similar but do very different things.
Next to each is a **“?”** that explains it; for reference:

* **Hide** — the tour only disappears from the list and sits under “Hidden”. The
  file itself is untouched.
* **Remove from library** — removes only the entry. **Your file stays exactly
  where it is.** It reappears on the next scan as long as the folder is still
  watched. To keep it out for good, remove the folder under “Folders & scanning”.
* **Move to trash** — actually moves the file, into your system's trash. Just
  like deleting it in Finder or Explorer.
  If you edited the tour or made it from photos, the archive shows its newest version from the library; then GPS
  Studio asks “Move this tour with all its versions to the trash?” and removes the whole tour — your own file and all
  versions (since v0.9.845).
  If it was the tour's last file, an imported tour for example, GPS Studio also removes its copy in the library: the
  tour does not come back at the next start, and you can import the file again afterwards. If the same route is still
  there as a second file, only this one file goes to the trash (since v0.9.874).

**When is a file gone for good?** Only once you empty your trash. GPS Studio
never permanently deletes anything by itself; until then you can restore the file
from there. This also applies when you trash several tours at once.

**Files that don't become a tour.** If the header shows a note like **“12 files without a
route”** or **“3 files unreadable”**, click it. The dialog separates two things that are
easily confused:

* **No route data** — the file is perfectly fine, it simply contains no coordinates. With
  FIT that is the normal case for anything without GPS: indoor trainer, gym, pool swimming.
  A sports watch writes a file for those too. No tour can be built from them — but nothing
  is broken either.
* **Unreadable** — here something really did go wrong: an interrupted transfer, an unknown
  format, a damaged file.

Tick what you no longer want to see and press **“Take off the list”**. Nothing is deleted —
neither the file on disk nor the entry; only the message goes away, and it stays away after
the next scan. **“Also show dismissed”** brings everything back so you can restore it.

**The filter bar remembers your settings.** Sort order, year and activity survive a trip to
the animator and back — and a restart. The **search text** deliberately does not, so a
half-empty library doesn't greet you the next day. **“Reset”** clears everything.

**Drive not connected?** Then the app cannot find those files while scanning — but it does
**not** throw the tours away. They stay in the list, keep counting in the statistics and get a
🔌 on the card; a **“Not reachable”** section appears on the left. Plug the drive back in and
the next scan puts everything back. Only after 90 days without a sighting does the entry go —
and what you noted about it stays regardless.

**What you say about a tour sticks — to the tour, not to the file.** Favourite, tags, note,
your own name, hidden, the done/planned correction, your cover picture and the collections all
hang off the route itself. So:

- Remove a folder and add it back later → everything returns, map pictures included (they are
  **not** fetched again).
- The same tour sits in a second folder → it inherits all of it automatically.
- File renamed or moved → your entries find their way back to it.

Cleaning up is deliberately timid: preview pictures of tours that have not been in any of your
folders for over a year, and that you never said anything about, eventually get deleted.
Everything else — your own cover pictures above all — stays.

> **Your files stay where they are.** The library never moves or copies anything — it only
> remembers what sits where. The one exception is **“Move to trash”**, and that asks first.
>
> The preview pictures are plain line drawings without a map. That is deliberate: they
> appear instantly, work without internet and cost no map quota.

### Editing several tours at once (since v0.9.496)

**Cmd-click** (Windows: Ctrl-click) adds a tour to the selection, **Shift-click** takes a
whole range. With two or more selected, the right column turns into a bulk panel:

- **Assign collections** — as many as you like; a tour may sit in several.
- Set the **activity** for all of them, **add tags** (existing ones stay), mark
  **done/planned**, set or clear the favourite, **hide**, **move to trash**.

Opening a tool is not available while several are selected — the animator would have to guess
which tour you mean. **“Clear selection”** or a plain click on one tour ends it.

### Choosing the activity yourself (since v0.9.496)

The library guesses the activity from the name and the pace — usually right, sometimes not.
The detail column therefore has a picker; **“Detected automatically”** shows the guess next
to it. Your choice is stored against the route, survives every rescan and applies to every
copy of the same tour at once. Switching back to automatic restores the guess.

### Searching by area (since v0.9.496)

Type **“Tenerife”** and you get not only the tours with that word in their name but **every
tour that lies there** — even if “Tenerife” appears in no file at all. A line above the list
says what happened:

> 📍 Area: Tenerife — 163 tours here · 8 by name ✕

The ✕ switches back to plain text search. It works with any place name in any language —
island, town, county, country. It needs internet; without one you can still search names,
tags and notes.

The app also names the area of every tour in the background (town, province, region, country)
and remembers it. While it runs, the header shows **“Naming the areas 47/493”**. It takes its
time and does not get in the way; the next start continues where it left off.

### The overview map (globe button)

**Far out (since 26.09.2026):** when tours are spread across half of Europe, a day tour is a fraction of a pixel. Each tour is then shown as a **dot**, nearby tours as a **larger orange marker** (click to zoom in). From about zoom 7–9 the lines take over.

Every tour gets **its own colour**, derived from its route — with seven hundred tours all
lines would otherwise look the same and none could be followed. The colour stays the same
across sessions. Favourites keep their signal colour.

If you dislike one, set your own under **“Track colour on the map”** in the detail column;
**“Automatic”** restores the derived one. This colour applies **to the library only** — the
animator and the tour map keep their own per-project colour.

Top left on the map sits **🖼 PNG**: it saves the map exactly as it looks right now — same
section, same zoom, same colours.

---

## 2d · Photos 📷 — your picture stock in the archive (since v0.9.690) ⭐

### What it does

Next to *Projects*, *Templates* and *Tour archive* the archive has a fourth
area: **Media** (“Photos” up to v0.9.781). You name folders, GPS Studio indexes the photos **and videos**
in them and shows them by day, on a map, or grouped by tour. It only ever
**reads** — none of your files is changed.

### Taking folders in and reading them

Pick **Add folder …** on the left; subfolders come along. Reading then happens
in two passes:

1. **Finding files** — seconds, and the view already stands. On later checks the header says which mode is running: **quick** (only folders that changed — minutes) or **thorough** (every single file, once a week and on “Scan now” — on a NAS with many photos this takes a while). It also shows how far it is (“45,210 of ≈ 170,705 files checked, 26 %”, with a bar), how long it will still take and which folder it is in (since v0.9.781).
2. **Reading capture data** — time, coordinates, camera, lens and everything
   else in the file, plus the thumbnails. This runs in the background, shows its
   progress and can be cancelled. Next time it carries on where it stopped.

A folder you remove only disappears from the stock; the files stay where they are.

### The three views

* **▦ Grid** — grouped by day, newest first. Videos carry their length in the
  bottom right. Otherwise a tile shows nothing, not even on hover — a click
  shows name, capture time and all data on the right (since v0.9.781). What is missing is shown by the
  filters on the left (*Without coordinates*, *Without capture time*) and the findings on the right.
* **🌍 Map** — a density cloud of every file with coordinates; the more of them
  in one spot, the bigger and stronger the dot. Clicking the cloud shows on the
  right which files are there and **which of your tours passed by**. The tick
  *Show tours as lines* lays your routes faintly underneath.
* **🥾 By tour** — which photos belong to which tour. GPS Studio works that out
  from the tour's time window; it is written into no file. Clicking a tour shows
  its files in the grid. Since 2026-10-08 every tour shows its **date, place, way of travel and distance**, the list is
  grouped by year, and **“Search tours”** finds a tour by place, year or name. Tours whose file only has a number as its
  name (e.g. Garmin exports “…_ACTIVITY”) are named after their place here. **🎬 Open in Animator** on every tour opens it
  directly.
  While a tour is selected, the chip **“Tour: … ✕”** sits at the top (✕ clears it), next to **“← All tours”**: back to the
  list, right where you were and with your search — without reloading (since v0.9.789). Clicking “By tour” also shows all
  tours again.

### View large, videos, edit and place (since v0.9.781)

**View large:** double-click a tile, click the image on the right or press **space** to open the photo in the whole
window. **← / →** browse in raster order, **Esc** closes. Videos play there with sound and the usual controls;
**📸 Save still image** saves the frame shown as JPEG (you choose where; capture time and place of the video come
along). At the bottom: **Show in Finder** and **Open with default app**. If the large view
can't play a video itself (on Windows often HEVC/H.265, e.g. from DJI, GoPro or phone cameras, otherwise AVI or MKV),
GPS Studio converts it once into a playable copy — a few seconds with a progress note, then it plays right away. The copy
lives in the clip cache, your original stays untouched. *Windows:* if that fails too, the app shows a short guide to the
“HEVC Video Extensions” from the Microsoft Store.

**Place:** the small map on the right is always there. Without a location you click the map; with one you drag the
dot. Before writing you can add altitude and viewing direction and accept the suggested address.

**Edit photo data:** at the bottom of the column — the same fields as in the Geotagger (title, description, keywords,
rating, artist, copyright, place/city/country, camera …), plus **capture time** and **time zone**, and foldable
**all other fields** with search. **Write changes to photo** writes everything at once.

Before every write the app backs up the original (ZIP under *Backups*). Afterwards the library shows the new values
right away.

### By date (since v0.9.781)

On the left under **📅 By date** you unfold your library like in Lightroom: **year** → **month** →
**day** (“Wednesday, 4 March”), each with its number of photos. A click on a year or month unfolds or
folds it like the small arrow and, when unfolding, shows exactly that period; a click on a day shows that day. At
the top a chip like **“📅 March 2026 ✕”** appears — ✕, folding the year or month again, a second click on the
same day or **All** clears it. The app remembers what is unfolded. **Several days, months or years (since
v0.9.790):** click one row, then a second one with **⇧ Shift** held — everything in between is shown, the chip then
reads e.g. **“4–12 March 2026”**. The rows in the period are marked; a folded month that is only partly inside gets a
line on the left. A normal click starts over.

### By folder (since v0.9.781)

Below it is **📁 By folder**: every photo folder with all the subfolders it reads — each count includes subfolders.
A click unfolds a folder and shows its photos including subfolders, a second click folds it and clears the selection;
the bar then shows a chip like **“📁 Fotos › 2024 › Iceland ✕”**. It combines with date, camera and search. The NAS
recycle bin and preview folders (`#recycle`, `@eaDir` …) are not read in at all.

### Searching and filtering

The search box covers everything the files carry: file name, camera, lens,
keywords, place names. On top of that: year, camera and *with / without
coordinates*. On the left you see at a glance how many files have no coordinates
or no capture time — one click filters for them.

**Date from the folder name** (since v0.9.789): if a file carries no capture date — typical for scanned photos and
slides — but sits in a folder with a date in its name, that date counts. Recognised: `1980.01.10`, `1980-01-10`,
`1980_01_10`, `10.01.1980`, `19800110` and the folder chain `1980/01/10`, also with text after it
(`1980.01.10 Christmas`). The file itself is not changed. The photo then sits on that day in the grid, the details
say „(Date from folder name)“, and it no longer counts as „no capture time“. It is not assigned to a tour this way —
the time of day is missing.

The grid loads on as you scroll: reach the bottom and the next page is added
without a click. The foot says how many of how many are loaded, and at the end
that everything is there.

Above the grid you see **either** the **Scan now** button **or**, while a scan is
running, its progress with a cancel button. Never both at once.


While the automatic catch-up is on, the area above the grid shows what is
happening rather than a button. Only when you cancel does **Carry on** appear —
the next run continues where the cancelled one stopped.

And the app opens where you closed it: if you were last in the archive under
Photos, that is where the next start puts you, instead of the Animator with the
last project.


### Scanning — and what happens by itself

A folder you add is actually watched. When you open the photo area, the app
carries on where the last run stopped:

- **Files not read yet** are always picked up. That only touches files which are
  due anyway.
- **A full look** at what changed in the folders — new, changed and deleted
  files — runs at most every six hours. On a network drive such a pass takes
  minutes, so not on every visit. **Scan** in the sidebar does it right away. Since v0.9.781 the app also
  **checks quietly while it simply stays open** — about every 20 minutes it looks whether something is due,
  even while you work in the Animator. New photos on the NAS come in by themselves.
- **Moved or renamed** (since v0.9.796): if you move photos to another folder in Finder or Explorer (or rename
  them), the app notices as soon as you see them in the list — it checks in the background whether the shown files
  are still there and looks into that photo folder right away. The photos then show up in their new place, with the
  date that is now in the file. With “Keep up to date by itself” off they are only marked as missing; **Scan** then
  brings them to their new place.

Both run in the background, say what they are doing in the bottom right, and can
be cancelled. If you would rather they did not — on a hotspot, on someone else's
Wi-Fi — untick **Keep up to date by itself** in the sidebar.

**Since v0.9.782 you don't have to open Media for this:** if something is still open at start (unread files, missing
previews), the app continues reading in the background after one minute — also while you work in the Animator. The box
at the bottom right shows the progress everywhere.

**Three steps (since v0.9.781):** 1. the file list, 2. capture time, place and camera — only the header of each file is
read, which is quick even on a NAS, and afterwards search, date, map and folders work for everything —, 3. the previews.
**Since 06.10.2026 the app uses the small preview the camera already wrote into each JPEG** — it reads only about 2 % of
the file instead of all of it over the network, which makes step 3 many times faster. In the grid, the pictures you are
looking at are quietly replaced by sharp ones. RAW files next to a JPG of the same name take its picture. **Since v0.9.790 also with the
content search on:** the grid comes first (only the start of each file), then the search recognises photos in its own run.
Before, step 3 read every file in full for it — with large photos on a NAS that took days instead of hours. **Reading and
content search run gently:** at the system's background level, using only power nobody else needs right now. If you edit a
video at the same time or work in the Animator, reading steps back by itself — no setting, no pause button. After a restart the app first
finishes reading and only then (at the latest after 24 hours) checks for new files. Wherever you look, the pictures come right away. **If you close the app halfway, nothing is lost:** folders already checked are remembered at once; the next start
continues there (“continuing where it stopped”), and step 2 counts what has already been read.

> **Why the first scan matters:** capture data and thumbnails are created during
> it and then live in the library on your own machine. Before that, every tile
> has to fetch its picture from the drive one by one — about a second each for
> videos. While anything is outstanding, the header above the grid says so and
> offers the button right there.


### Search by content (since v0.9.781) ⭐

On request the search field also finds **what the photos show**: “sunset”, “dog on the beach”, “mountain lake”,
“night sky with stars” — in any language, without any keywords on your part.

- **Turning it on:** if you search and content search is still off, the app offers it above the grid: **Turn on Standard** (about 500 MB) or **Turn on Large** (about 1.6 GB, understands German and
  Spanish better but captures about six times slower). It then downloads the image model once (Google's SigLIP 2) and looks at every photo
  once in the background. This happens only on your computer, no account; no photo leaves it. You can keep using
  everything else; while a video renders or photos are being read in, it waits. The progress is shown on the left
  below the folder list (“Image content captured: 4,210 of 170,705 photos · about … left”).
- **Hits:** first what matches name, keyword or place, then **by image content — best first**. Above the grid you
  see how many of each; **By date** sorts the same hits by capture day. Year, camera, date and the other filters
  still apply; map and tours show the same hits.
- **Similar photos:** in the right column, **🖼 Similar photos** looks for pictures that look like this one — the bar
  then shows “Similar to …”, ✕ clears it.
- **Languages:** German finds as well as English; for rare Spanish words the search is weaker.
- **Settings → Library & Cloud → Content search:** turn it on or off, choose **Standard** or **Large** (understands
  German and Spanish better, about 1.6 GB, captures more slowly) and **Delete model and index**.
- **Moving:** the index lives in the library and moves with it. On another computer the app only downloads the
  model again — the photos don't have to be captured again.
- **Drive has a different name (since v0.9.782):** if your NAS or external drive is mounted under another name on
  another computer (e.g. `/Volumes/Fotos-1` instead of `/Volumes/Fotos`, on Windows `Y:\` instead of `Z:\`), the app
  notices when you open Photos: it checks a sample and asks once „… is now at …? Update the stock“. It backs up the
  library first; the folder tree, photo stops and content search then point at your photos again, without re-reading.
- **Choose the new location yourself (since v0.9.869):** if a copy of your photos is somewhere else under a different
  folder name (e.g. on an external SSD), the automatic check does not find it. Click **Choose new location …** in the
  „Not reachable: …“ note above the media and point to the folder that matches your photo folder (or one above it).
  The app checks a sample, asks once and redirects all paths — it backs up the library first.
- **Take the library to another computer (since v0.9.782):** Settings → Library → *Backup as ZIP* with the box
  **„For another computer: include the photo previews“**. On the other computer unzip it and choose it under **Open
  another library**: the previews are taken over once (the grid does not have to generate anything), the content
  search travels along anyway, and if the photo drive has a different name there, the app asks when you open Photos
  (see above). **Since v0.9.868:** the previews only come along completely with a backup made in v0.9.868 or newer
  (before, almost all were missing) — just make an older backup again. Your tours do not need their original track
  files there: the library keeps its own copy of every tour, and the app uses it wherever the file is missing (tour
  page, projects, inspector, web map …). **Since v0.9.869:** the brought-along previews show immediately — the app
  reads them straight from the library instead of copying them one by one first. Tracks added to a web map with „Add
  track“ appear there again, and a web map can be exported without „Choose track“.

### 🖼 Media like in Lightroom — grid, loupe, map (since v0.9.787)

- **Tiles:** the picture with date · time and place below. On hover a box at the top left **marks** it (or ⌘/Shift-click),
  the **heart** at the top right makes it a favourite. As soon as something is marked, a bar **„N selected“** floats at the bottom of
  the grid with Export, Set location, Change capture time, Favourite, Add to album, Add to tour, ✨ Auto, Open with and Move to Trash — the pictures
  stay where they are. Esc clears, ⌘A marks all.
- **Set location** (for photos without coordinates): the map starts where the photos belong — at photos of the same day that have
  GPS, otherwise at the tours of that day — and the place search prefers hits in that area. Hits with the same name appear once.
  If the files already contain a place name (city, region, country from IPTC/XMP — e.g. from Lightroom), the dialog shows it
  below the search field as a suggestion, with the number of files. If it applies to at least half of the marked files, it is
  already in the search field and searched; clicking another suggestion searches for that one.
- **Left:** the number, then **collections** (All, Favourites, Edited, Without coordinate …), **albums** (＋ creates one,
  right-click renames or deletes — the photos stay), date, folders and collapsible **filters** (year, camera, location).
- **One click** shows the picture on the right with all data (camera, aperture, shutter, ISO, size), the location with a
  map, the tours, keywords and albums.
- **Double-click, E or space** opens the **loupe**: the picture large next to the sidebar, the filmstrip below, the map with
  the track on the right and right below it **✎ Edit** with the sliders (next to it the
  **Info** tab; videos show Info). ←/→ browse, **F** = full screen, **G** or Esc back to the grid.
- **Zoom in the loupe like in Lightroom:** the pointer is a magnifier — one click zooms in exactly there (to 100 %, at
  least double), another click shows the whole picture again. **Pinch** on the trackpad or **⌘/Ctrl + scroll** zooms
  smoothly, drag to move the zoomed picture, **Z** toggles. Zooming in loads the full-resolution original.
- **Paging without waiting:** what the grid shows (plus the next two screens) and the neighbours in the filmstrip are
  prepared in the background at an in-between size; an edited photo is rendered again right after saving. Paging through
  shows the large picture at once.
- **Find duplicates …** shows how much space tidying up frees: in the button (e.g. „Tidy up 12 (3.4 GB)“), „saves …“ per
  group and, at the bottom, when the space is really free — after emptying the Trash, or only once you delete the folder.
- **Plain icons:** the whole app shows single-colour line icons instead of colourful emojis. Preview and video are
  not affected.
- **When it takes a while:** after about 3 seconds of waiting a little phrase appears under the spinner — just for fun (not in the small box at the
  bottom right; a new one comes after a minute at the earliest).
- **⬇ Export** (top right, also in the loupe): exports the marked media, the photo shown or all filtered ones — the
  menu offers what is there.
- **Map:** pick the map style at the top left — it applies to all maps in the archive (default: the night map). All archive
  maps show a **scale bar** at the bottom left (0 · 1 · 2 · 5 km), the track in turquoise and **start and finish as pins** (round trip: one). Clicking a spot shows the photo and a
  strip of all photos taken there.

### ✎ Edit photos (since v0.9.787)

In the loupe, tab **„✎ Edit“**: the histogram, **✨ Auto** (works out tone and white balance for the photo and sets the sliders to it — then fine-tune freely, like in Lightroom), the presets **Natural ·
Vivid · Matte · B&W** and sliders for exposure, contrast, highlights, shadows, temperature, tint, vibrance, saturation,
clarity and dehaze. **Hold „.“** (or hold „◐ Before“) to see the original; double-click a slider resets it, ↺ resets all.
The graphics card computes the preview: the picture follows the slider without delay and looks exactly as it will in the
export and the video.

**Crop and straighten:** **„Crop“** or the **R key**. The loupe then shows the whole photo with a frame and thirds lines. Drag
the frame to move it, drag corners and edges to resize it. **Straighten** rotates the picture by up to ±45°; the frame shrinks
so that no empty corners appear. Pick the **aspect ratio** below (Original, Free, 1:1, 4:5, 3:2, 2:3, 16:9, 9:16); the two
arrows rotate by 90°. **Enter** or „Done“ applies, **Esc** cancels, „Reset“ removes only the crop. The crop is part of the
recipe: grid, export, animator and video show the cropped photo, the original stays whole. „Copy/Paste“ and „✨ Auto“ for
several photos transfer only colour and light, every photo keeps its own crop.

- **The original stays untouched.** Only your settings are saved (a „recipe“ in the library). Export uses the edited
  version; **„💾 Save as new file …“** writes a developed JPEG next to it (never over the original).
- **Several at once:** „⧉ Copy“ remembers the settings, „Paste“ applies them (also in the bar for marked photos). **„✨ Auto“**
  in the bar and **„✨ Auto for all photos“** on the tour page enhance each photo on its own.
- Edited photos carry a ✎ on the tile and are listed under „Edited“ on the left. Wherever the photo shows up — loupe,
  details, animator signs, tour page, video — the new version appears at once, HEIC and RAW included.

### 📍 Set the location for several photos and clips (since v0.9.787)

Photos and clips without a coordinate are one click away: **„📍 21 without coordinate“** in the header is a button
and filters exactly those files (the same as „Without coordinate“ on the left). Mark several (⌘ or Shift click),
right-click → **„📍 Set location for N …“** — or for one photo **„Enter location …“** in its details. In the dialog
you can

- **search for a place** („Masca“ → click a hit),
- **paste a coordinate** — `28.2905, -16.8452`, with decimal commas `28,2905 -16,8452`, in degrees/minutes/seconds
  `28°17'25.8"N 16°50'42.7"W`, or a Google Maps link containing `@28.3059,-16.8417`,
- or **click into the map**.

The address is written too if you want. The location goes into the files themselves — the app backs up every
original first. Read-only files are counted as „could not be written“ afterwards.

### 🕒 Change the capture time of several photos and clips

If the camera clock was wrong (wrong year, time zone forgotten), you fix all affected files at once — like Lightroom's
„Edit Capture Time“. Mark them (⌘ or Shift click), then **„Change capture time …“** in the bar or right-click →
**„Change capture time of N …“**. In the dialog you choose:

- **Shift by a time span** — earlier or later by years, days, hours and minutes (e.g. „10 years earlier“ for a camera
  that wrote 2036 instead of 2026). All files move by the same amount; files without a capture time stay as they are.
- **Set to a specific date** — with „Keep the gaps“ the earliest shot gets exactly this time and all others move along
  (the order stays); without it, all get exactly this time. Files without a capture time get it in both cases.

The **preview** shows old → new for the first files and below how many will be changed and how many stay.
**RAW+JPG pairs** (same name in the same folder) are changed together, even if only the JPG is marked. The time is
written into the files themselves: for photos EXIF (capture, digitised and modify time) and existing XMP times, for RAW
also an existing sidecar (`.xmp` from Lightroom), for videos (MP4, MOV) the QuickTime times. A file's time zone note is
kept. Insta360 raw files, AVI, MKV and AVCHD stay unchanged — the preview says so. The app first makes **one backup of
all originals** (a ZIP); if that fails, nothing is changed. Progress shows at the bottom right, where you can also
cancel. Afterwards the files are read again: grid, „By date“ and the assignment to tours are right at once.

### 🗑 Move media to the Trash

Right-click a photo or clip → **„Move to Trash …“**, with several marked **„Move N to Trash …“** — or in the bar at the
bottom, or simply the **Delete/⌫ key**. GPS Studio asks first and says how many files it is and how much space they take.
Also:

- **RAW+JPG pairs:** if the matching RAW or JPG file lies next to the photo (same name, same folder), one tick takes it
  along.
- **Sidecar files** (`.xmp` from Lightroom or darktable) go along when their photo is gone completely — if the RAW file
  stays, its `.xmp` stays too.
- **In projects:** if a photo is used in a project (e.g. as a photo stop), the question names the project — it will be
  missing there afterwards.

The files go to **your system's Trash** and can be put back from there; they are only gone for good when you empty it. A
file on a drive without a Trash (e.g. a NAS) stays where it is, and the message says so. Grid, „By date“ and albums are
up to date at once, and the next photo moves up on the right.

### ⧉ Find and tidy up duplicates (since v0.9.787)

In Media on the left: **„⧉ Find duplicates …“**. The dialog has two tabs:

- **Identical** — the same file in several places (say the original and a copy in an export folder). Everything is
  marked except **one** copy: the largest, then the one in a **date folder** (e.g. `1980.01.10` — what you sorted by
  hand stays), then the one with a location, then the original rather than a „copy“ or
  an export (by name or folder), then the older file. Click another picture to keep that
  one instead. The top line says how much space this frees. Each picture shows the **full folder** it is in.
- **Almost the same** — the same shot but not the same file: a downsized export, a JPEG saved differently. Recognised
  by capture time (±2 seconds) and picture content. **Nothing is marked here** — look first, then click the picture
  that should stay. With content search switched off, the group relies only on time, camera and aspect ratio and
  carries the label **„uncertain“**. Long series shot every second (time-lapse, interval shots) don't count as
  duplicates — the dialog says how many it skipped.

At the bottom you choose where they go: **to the Trash** (restorable from there) or **to a folder „Duplicates (GPS
Studio)“** next to the original. Scanning skips that folder, so the files don't come back into the stock. Nothing is
ever deleted for good. While it tidies up, the window stays open.

**A NAS and other network drives usually have no Trash.** There the app leaves the files in place when you choose „to
the Trash“ and tells you so — choose „to folder ‚Duplicates (GPS Studio)‘“ for them. (Until 9 Oct 2026 the Finder
deleted them there at once; only a recycle bin of the NAS itself, e.g. the `#recycle` folder, caught them.)

**Decide row by row:** each group has a **„tidy up“** tick at the top left — off means nothing in this row is touched;
on again, and everything except the version that stays is marked. Above them are **„Mark all rows“** and **„None“**. Single
files can still be ticked on and off below their picture.

### ↗ Open with … — edit in your photo app (since v0.9.787)

Right-click a photo or clip (or several marked ones) → **„Open with …“** — also in the large view and in the media strip
of the tour page. On the Mac the list shows the apps that can open the file, the one you used last on top and the
default marked — one click opens the original there (say Lightroom, Affinity Photo, Pixelmator or Preview). On Windows
the system's „Open with“ dialog appears right away. If the app saves changes, GPS Studio picks them up at the next scan.

### What the stock knows about a photo

Click a tile and the right-hand column shows everything about that file:

**The picture, large**, and below it the **findings**. Each finding says two
things — what was detected and how it would be solved. If the coordinate is
missing and the capture time falls inside a recorded tour, that tour is named
and a button **"Place in Geotagger"** takes you straight there: track loaded,
photo folder read in. If no tour covers the time, that is what it says — no
button that leads nowhere. If the capture time is missing entirely, the line
admits that only the EXIF editor will fix it.

**The small map** shows the spot as a dot. If the picture belongs to a tour, the
tour's course lies underneath as a line and the view fits both, so you see at
once where on the trip the picture was taken. A click on the tour's name opens
it in the Animator.

**The capture data**: time (with the note *guessed* when the time zone was not
in the file), camera, lens, aperture, exposure, ISO, size, place and
coordinates. At the bottom **All capture data** unfolds every single entry the
file holds.

> **Which folder is there? (since v0.9.781)** Every photo folder shows its drive in the sidebar the way the Finder
> names it — “**Fotos**” instead of `/Volumes/Fotos` — and below it the state: 🟢 *connected*, 📴 *not connected*,
> ⚠️ *connected, but not responding* (hanging connection to the NAS) or ⚠️ *mounted under a different name*. Plus the
> kind: *Network drive on NAS*, *External drive* (USB disk, SD card) or *This computer*. If a network drive is
> disconnected, **“🔌 Connect”** connects it like ⌘K in the Finder — macOS asks for a password itself; the app
> remembers the address while the drive is connected.
>
> *What is /Volumes anyway?* That is where macOS mounts every additional drive; in the Finder you only see the
> name, on the left under **Locations**. *“Fotos-1”?* If macOS finds a name already taken when connecting, it mounts
> the share as “Fotos-1”. The app notices and says so — eject it in the Finder and connect again, then it is
> called “Fotos” again.
>
> **Several drives?** If your folders sit on different drives, the note names exactly
> the missing one — by its name, such as “NAS” or “SD card” — and adds that the
> folders on the other drives are read as usual.
>
> **On the road without the drive?** A note above the grid then names the missing
> drive, what still works and which state you are looking at. The sidebar marks the
> folder with 📴, the detail column says the original is out of reach. When the
> drive comes back, the app notices within twenty seconds and carries on reading. If you don't
> want to wait, **"↻ Try again"** in the notice checks right away. Afterwards the app says what it is doing: "Step 1 of 2 — looking through the folders" (compares only, opens nothing) and "Step 2 of 2 — reading the new files" (capture time, location, camera, preview — originals stay untouched), each with a count and the folder it is at. A result line follows; if there is nothing to do, it says so. The automatic check (every six hours) only asks folders in which something changed — minutes instead of half an hour on a network drive; once a week, and always via the "Read now" button, it looks at every file.
>
> **On the road without the drive?** Capture data and thumbnails live in the
> library on your own machine. Grid, search, map and the grouping by tour keep
> working when the NAS or the external disk is not there. The folder is marked
> *not there*, and a scan leaves the stock alone: nothing is marked as missing,
> nothing is stamped as broken, and files not yet read are picked up next time.

### What does not work (yet)

This first stage only reads. Locating photos without a track through their time
neighbours, building a track out of located photos, and editing capture data
here are stages of their own. To locate photos with a track, keep using the
**Geotagger** (chapter 6).

---

## 3 · Module: Animator — render a GPX as a video

![The Animator: the sidebar on the left, the preview in the middle, the timeline below.](img/handbuch/animator-uebersicht-en.jpg)


*(Since v0.9.782 no longer in the sidebar: the switch is gone, the steps will come back later as the video assistant — its own button next to “Quick video”. The following paragraph describes the interim version.)* **Simple or fine-tuning (since v0.9.782).** At the very top of the sidebar you switch between **Simple** and **Fine-tuning**. *Simple* shows just five steps — **Route** (tour, length, format — 16:9, 9:16, 1:1, 4:5, 4:3 or 21:9), **Look** (the four ready-made looks), **Places & photos** (highlights, photos, quick video), **Camera** (Fixed · Follow · Camera flight) and **Export** — with the big preview next to it. *Fine-tuning* is the full Animator with all sections. Both views edit **the same project**: what you choose in the simple view is there in fine-tuning too (and vice versa), ⌘Z works for both. The app remembers which view you used last. **On the very first start** the app asks once after setup: *What would you like to do?* — **Create a video**, **Improve a track** or **Geotag photos** — and takes you straight to the right tool. New users start the Animator in the simple view.

**Sidebars and detail column (since 06.10.2026).** The module's sidebar is always on the left; on the right the **editor of whatever you clicked** (sign, overlay) opens when needed — the map moves aside and is never covered. **Esc** or **✕** closes it; there is only ever one editor on the right. Drag the edge of either sidebar to make it **wider or narrower** — in every module, in the Archive on both edges; the app remembers the width per module. Double-click the edge to reset it. **Progress boxes** at the bottom right („Reading photos · step 3 of 3 …“) collapse to a slim line with **–**; they keep running, a click expands them again. The same goes for the progress at the top of **Media** (since v0.9.790): **–** leaves only the step, percentage and time left with the bar; a click on the line shows everything again.

**Camera card (since 06.10.2026).** The top of the *Camera* section shows just three things: **Camera** (*Fixed* · *Follow* · *Start → finish* · *Camera flight*), **Height above ground** (in metres or kilometres, exactly as in the video) and the **Viewing angle**. There is no speed slider — the pace follows from the video length. Rotation, inertia, smoothing, smooth camera and the keyframe editor are under **More**; clicking a keyframe in the timeline opens *More* by itself. If you already have keyframes, *Camera flight* just switches them back on instead of replacing them. **Start → finish** places the camera above the start and lets it glide to the finish in one calm move (two keyframes, freely editable); if you have your own keyframes, the app asks first. The height you set does not depend on the window size (since 0.9.848): make the app window bigger, collapse the sidebar or open an editor on the right, and the view stays the same — in the preview and in the video.

**Standard keyframes (since v0.9.783).** Even without the keyframe editor the camera runs on keyframes — you just don't
see them: the app creates them from the camera settings and, with several tours, from the view per tour and the
transitions (cinema flight, straight line, pause, cut). Preview, dragging in the timeline and video therefore always show
the same. **When you switch the keyframe editor on**, the app asks *"Take over the standard keyframes?"* — with *Take
over* they become your keyframes, appear in the timeline and can be changed. The app only asks when you don't have
keyframes of your own yet. **When you switch it off** (also via *Fixed* or *Follow*), the standard keyframes apply
again — but your keyframes stay saved in the project and just rest. **When you switch it back on** (or choose *Camera
flight*), exactly your camera flight is back, whether it came from the quick video, the video assistant or was made by
hand (since 19.10.2026; before, it was discarded when switching off). ⌘Z undoes the switch. Choosing another transition type while the editor is open inserts
the matching keyframes into that transition.
**Photo stops** (fly to the photo, a short sway, back) and the **orbit** at the end are keyframes too: when you drag the
playhead through the timeline you see the photo stop and the orbit exactly as in the video. After the orbit the camera
turns back smoothly in one and a half seconds.

**Tours & transitions (since v0.9.783).** At the very top of the timeline, above overlays, signs, media and sound, sits
the lane with the timing of the whole video. With one tour it is called *Tempo* (holds and slow sections), with several
*Tours & transitions*: each tour as a tile, the transitions between them as bands — wide bands say what they are
(*✈ Cinema flight 3.0 s*, *↗ Straight line*, *✂ Cut*, *⏸ Pause*). Drag a band to make it longer or shorter, a click picks
the type. The lane is always there, also without the keyframe editor.

### What it does
Loads a GPX file and renders an MP4 in which the track line is animated, drawn over a 3D Mapbox map. Use it for: YouTube video intros, website loops, memory animations.

### Workflow
1. **Load GPX**: the "📁 Choose GPX file" button, or drag & drop into the window
2. **The track is shown on the map** (live preview, in the WYSIWYG letterbox frame)
3. **Tune the settings** (see below) — all changes are immediately visible in the preview
4. Click **"▶ Render video"**

**Current frame as an image (snapshot, since v0.9.412):** Below the render button sits **"📸 Current frame as image"**. Scrub the preview to a nice spot and click the button — **exactly this frame** (track up to the current position, your camera framing, the overlays of the moment) is saved as a **full-resolution image**. Perfect for thumbnails or a still from a running flyover.

**Open as Tour-Map (since v0.9.412):** The button **"🗺 Open as Tour-Map"** switches to the Tour-Map and **takes over exactly your current framing** (position, zoom, rotation, tilt) — instead of fitting the whole route as it normally would. There you can render the still as a **PNG**; it keeps the adopted viewpoint. *(For an interactive map for the web, there's the dedicated ["🌐 Web Map"](#5c--modul-web-karte) module.)* With the **⤢** button (bottom right on the map) you jump back to the full view.

5. **Save dialog**: where should the MP4 go? Suggestion: `<GPX name>_<WxH>_<codec>.mp4`
6. The render runs — the live preview shows every frame
7. Done → the result view shows the MP4 + a "Show in Finder" button


> **Map labels as chips (since v0.9.451):** places, roads, points of interest, transit and borders are a compact **chip row** — tap to toggle, hover for the full description.

> **Animate the journey / a route?** Since v0.9.205 there's a dedicated **🛣 Travel Route** module for that (start/destination → calculated route). See chapter 4.

### Settings

> **↩︎ Undo for everything (since v0.9.322):** Every settings change can be undone with **⌘Z** (Mac) / **Ctrl+Z** (Windows) — in **Animator, Tour-Map, Geotagger and Data Animator**: colors, font, line width, glow, overlay fields, keyframes, trim, time offset, etc. Also in the **archive**: removing from / adding to a collection, creating, renaming, duplicating, deleting (including order) and hiding. **Redo** with **⌘⇧Z** / **Ctrl+Y**. (One slider drag = one step.)

![Section “Map”: looks, map style and colours.](img/handbuch/animator-karte-en.jpg)


**Map:**
- **Style**: 6 Mapbox styles (Satellite 3D, Satellite+Streets, Outdoors, Streets, Light, Dark)
- Enable **3D terrain** — for Alpine tours this looks spectacular
- **Track color + thickness** — freely selectable
- **Line style** (since v0.6.5) — Solid / Dashed / Dotted / Dash-dot / **Tube**. For dash/dot variants there's an additional **spacing** slider (multiplies the dash or dot lengths). "Tube" (since v0.8.10, in the line-style dropdown since v0.8.12) lays a white highlight strip on top of the line → makes it look more three-dimensional, like a hose.
- **Drop shadow under the track** (since v0.4) — makes the track look like a line floating above the map. Strength 0–10 px (default 4). With 3D terrain active, the shadow stays on the ground while the track is rendered 150 m above it → a three-dimensional 3D look.
- **Shadow direction (global, since v0.9.478)** — right below the shadow strength, the **"Shadow direction"** slider (0–360°) sets where the light comes from: **0° = right, 90° = bottom, 180° = left, 270° = top**. It is **one shared light source** — it applies to the **track shadow** and to the **drop shadow of all signs** (waypoint signs) at the same time, so everything looks lit by the same sun.
- **Line look and trail (new)** — in the track's appearance panel (✎ next to the tour): **Line look** *Classic*, *Ember* or *Neon*. Ember and Neon make the line glow by itself — a soft halo outside, a bright, almost white core inside; a matching colour is preselected when you switch (change it freely afterwards), and the dark outline is dropped. Looks best on aerial imagery and at dusk. **Trail** (0–15 % of the route): the last stretch behind the head shines brighter and fades out towards the back — the same in the preview, the test run and the video.
- **Short tours and drone flights (since v0.9.870)** — the 3D tube is measured in metres in the landscape. On tours
  smaller than 500 m (a drone flight over a field, a lap around the house) thickness, distance to the ground and head
  shrink automatically, in proportion to the tour — otherwise the tube filled half the picture. For drone files the switch
  **✈ Flight in the air** now also appears under **Map** when the file has no “height above take-off”: the line then hangs
  at its real flight altitude instead of running as a tube just above the ground.
- **Trail of the moving dot (new in v0.9.886)** — under **Display** in the track's appearance panel (✎ on the tour) there is now
  *Trail of the moving dot* next to *Flat* and *3D tube*: the line looks like what your moving dot leaves on the ground. Cars
  and campers draw two tyre tracks, a motorcycle one, the tractor wide lugs, the hiker shoe prints (with a dog there are paws
  too, with Nordic walking the poles), the horse hooves. Skis, snowboard, sled and ice skates have their own trails, the
  train rails, boats a wake, planes contrails. The gauge matches the size of the moving dot, **Track thickness** makes the
  marks bolder; colour, colour by speed or elevation and afterglow work as usual. **Kind of trail** is set to *Like the
  moving dot*; you can also pick a fixed trail there, for example shoes for the arrow. If the means of transport changes
  along a planned stage, the trail changes with it. With **Fade out** the prints disappear again after the number of seconds
  you set; far left they stay. **Line with it** decides what you see of the route: *Normal line, always* (the prints lie on it
  in a lighter tone), *Trail first, then line* or *No line*. The Tour Map has no fading, all prints stay there. Needs the free maps — with Mapbox the line is drawn flat, and so it is
  with several tours one after another.
- **3D tube up close (since v0.9.884)** — when you zoom in close to the route, the tube stops getting thicker on screen at a
  certain point. Glow, shadow, height above the ground and the comet head shrink along with it; from farther away nothing
  changes. Cars, hikers, boats and all other 3D models that do not fly always stand on the ground. Aircraft and the comet
  heads stay up at the tube. If you don't want a tube at all, set **Display** to *Flat*.
- **3D tube, comet and afterglow (new, 06.11.2026)** — in the track's appearance panel (✎ next to the tour), **Display**
  switches between *Flat* (the line lies on the map) and *3D tube*: the track floats as a glossy tube just above the
  terrain. At the front, the **Head** is a glowing **comet** — a white ball the tube comes out of; the *Comet arrow* (default) glows the same way, with the tube coming out of its notch and the glow behind it like an engine. Right at the head the tube has the head's colour and then turns into the glow; alternatively *3D arrow*
  or *3D puck*. **What runs at the front is chosen in one place — the moving dot's shape:** with the tube on, the tiles
  Comet arrow, Comet, 3D arrow and 3D puck come first there; pick ball, arrow, a vehicle or your picture instead and exactly
  that runs on the tube (the video assistant does the same in the Style tab under "Adjust yourself" → "Moving dot"). Back to flat, your moving
  dot choice applies again. **Gloss**, **Tube thickness** (in metres; from far away the tube stays at least as
  wide as the track width) and **Height above ground** are adjustable. **Afterglow** (0–5 s): the freshly covered stretch
  glows behind the head and cools down to the line colour in the set time — measured in video time, so it looks the same
  in the preview, after a jump and in the video, at 25, 30 or 60 frames per second, and it keeps cooling during a stop.
  The afterglow also works with the flat line. The **Glow colours** come *From the line colour* or from a ready-made look:
  *Coral*, *Warm to cool*, *Pink, violet, blue*, *Turquoise* (the looks bring their own end colour). The video assistant
  offers the same choices in the **Style** tab under „Adjust yourself“. **New projects** start with the tube, the comet arrow and 1.5 s afterglow;
  existing projects stay flat. The tube needs the free maps — with **Mapbox** the line is drawn flat and a note says so.
  The afterglow replaces the old **Trail** (% of the route): projects with a trail keep it until you switch on the afterglow.
- **Colour look and vignette (new)** — in the **Map** section below „Look“: **Colour look** grades the whole map picture like colour correction in an editing program — *Cinematic, Golden hour, Noir, Vivid, Matte, Sunbaked, Ember, Terracotta, Dreamy, Silhouette*. The **Strength** slider (0–150 %) doses it. **Vignette** darkens the edges. Overlays and text stay unchanged; preview and video look the same.
- **Flat map instead of globe (new)** — in the **Map** section below the vignette, in the Animator and the Tour Map. Zoomed far out, GPS Studio normally shows the globe with a starry sky; with this switch the map stays flat like an atlas. Handy for long journeys across a whole continent, because start and end are equally easy to see. Preview, video and image look the same, and opening the project as a Tour Map (small arrow next to the video export button) takes the setting along.
- **Colour per day (new)** — for multi-day tours in the track's appearance panel: each day gets its own colour. Day 1 keeps the track colour, the others come from the palette of the line look (Classic, Ember or Neon). The day change follows the tour's local time. For tours with stages or hidden logbook sections, their colours take precedence.
- **⏸ on the signs lane (new)** — the small button in the header of the „Signs“ lane makes the video stop at **every photo sign**; if all already stop, it stops at none. One ⌘Z takes it back. Each sign keeps its own stop in the editor.
- **Overlay „Plain values (editorial)“ (new)** — under **＋ New overlay**: distance done, altitude and **Day** in the top left, no box, a small heading above a large number. The new **Day** field counts along on multi-day tours (calendar day in local time) and can be chosen in any other overlay too. When you switch the line look, the faded upcoming route, the overview map and the elevation profile take the new colour along.
- **Waypoint signs (since v0.9.171, fully customizable since v0.9.179)** — place text signs along the route (e.g. "Summit reached!"). The **"🚩 Signs"** area in the sidebar:
  - **Placing:** **"📍 On track"** → click on the track (snaps into place), or **"📌 Place freely"** → click **anywhere** on the map (e.g. a landmark off the route). With free placement, the **display timing** still follows the nearest track point (anchored to the track + a free coordinate offset).
  - **Editing:** Clicking a sign (in the list or on the map) opens the **sign editor on the right in the detail column** (since 06.10.2026; previously a floating window) — the map moves aside, **Esc**/✕ closes it. The sign currently being edited is always visible (no matter where the playback point sits).
  - **Moving (drag & drop):** a **photo** that is open in the editor can be **dragged straight on the map** to where you want it (since v0.9.846). For text signs click **"↔ Move"** first, because you type in them. The editor window stays where you put it.
  - **Position: route or free (since v0.9.846):** at the top of the editor you choose how the sign stands. **Route** — it snaps to the track while you drag it. **Free** — it stays exactly where you let go, e.g. at a viewpoint next to the path; in the preview a dashed line to its point on the route shows when it appears. A free sign keeps its **fixed trigger time** when you drag it; a sign on the route takes its time along to the new place, so the photo stop happens where the photo now is. In the timeline every photo bar carries a small sign for its position (route or pin).
  - **Look (all live):** shape (speech bubble · destination banner · pin · signpost · plain), **sign colour** + text color (the **"Sign colour" picker** — called "Background" until 25.09.2026 is the **one** box/bubble color of the sign — since v0.9.271 there is no separate "accent color" and no "Auto" anymore), font (System · Rounded · Narrow · Serif · Monospace · Bold display), size/weight/italic/**alignment** (left/centre/right — visible as soon as you set a fixed minimum width > 0 under **"Width"**; with "Auto" the box hugs the text and alignment has no room to act, since v0.9.479), multi-line text, corner radius, **background opacity** (since v0.9.478 the slider dims **only the sign colour** — the text stays fully readable), **outer border** (width + color; called "Border" until 25.09.2026), **post length** (only for destination banner + signpost — how long the posts/pole under the sign are) and **drop shadow** (softness down to **0** = hard edge since v0.9.478; the **direction** comes from the global "Shadow direction" slider in the track section). **Add image** turns the sign into a **photo card** (the text then becomes the caption); the image size is adjustable separately.
  - **📷 Instant photo (new after v0.9.781):** photos appear like an instant print laid on the map — warm-white frame, slightly wider at the bottom, slightly tilted, with a handwritten caption (the sign text). New photos get it automatically; for others pick the shape **“Instant photo”** in the editor. It goes well with the exit **“Shrinks to a round mini photo (stays)”**: after the display time the photo straightens, turns round and stays as a small circle at its spot — in the video exactly as in the preview.
  - **📸 Photo stop (since v0.9.764, only with an image):** tick **“Stop here”** — on the map the sign then becomes a round **photo pin** (since v0.9.766) that appears 2.5 seconds before the stop; you only see the photo card while editing. Shortly before the photo the camera moves in (**Move in**, 0–4 zoom levels), the photo grows out of the pin and is already large on arrival: about two thirds of the frame height, with a white frame. The track holds for **Show photo** seconds; meanwhile the camera sways gently and the photo slowly zooms in. Then the track carries on straight away while the photo shrinks and the camera moves back (since v0.9.768; afterwards the pin stays in place). **Approach** and **Departure** (seconds) set how long moving in and out takes — both happen while the track moves. **Map sway (°)** (0–10, default 2) and **Photo zoom (%)** (0–30, default 8) set how much motion there is while the photo is shown; 0 turns it off (since v0.9.770). Under the photo is your caption, below it the **place and time** the photo was taken (since v0.9.778 the most striking place within 350 m instead of the municipality: summit, pass, hut, viewpoint, castle … — e.g. “🌋 Teide · 3715 m · 16:16” — summits and passes with their height from OpenStreetMap; the “Highest point” highlight carries the summit name when one is close by) (local time where it was taken, even if the camera was on home time; box, on by default) and, if you like, the **camera data (EXIF)** — camera, focal length, aperture, shutter speed, ISO. The stop shows up as a locked “Photo stop” hold in the tempo track and makes the video longer by the photo time. Preview, scrubbing and video show the same. A trip with several stages has no photo stops yet.
    **For all photos at once (since 11.10.2026):** “🎨 Apply style + behavior to all” in the editor of a photo sign also carries the photo stop — “Stop here”, duration, look while stopped and camera — to all other photo signs; text signs and clips stay as they are, every position stays where it is.
  - **📸 Several photos at one spot (new, in sync with the iPhone app):** below the picture of a photo sign you find **„More photos at this spot“** — **„Add photo“** takes up to three more (4 in all), ✕ removes one. **With a stop** („Large photo“) they come one after another in the same large card while the camera stays put; the stop lasts 2.5 s longer per extra photo, and only the picture fades briefly when it changes. **„Show as collage“** joins all photos into one picture — meant for photo signs without a stop (instant photo); with a stop the card then shows the collage.
  - **📸 Pause without moving in (new after v0.9.784):** in the photo stop, the tick **“Camera moves in”** switches the move off: the track stops and the photo appears, but the camera stays where it is — no zoom, no sway. Good when the overview should stay.
  - **📸 How the picture looks at the stop (since v0.9.789):** Under **“Show when stopped”** you choose: **Large photo** (as described above: pin, large framed photo, place and time), **Sign as on the way** (your sign stays exactly as you designed it — speech bubble, colour, corners —, the track stops and the camera moves in; no pin, no large photo) or **Own design**: the editor then shows the tabs **“On the way | At the stop”** at the top. Under “At the stop” you design a second look (e.g. the same speech bubble bigger or in another colour); it starts as a copy of the on-the-way look. When stopping, the sign fades smoothly from one look to the other and back afterwards. If you design a sign yourself (own colour, corners, border, shadow or a shape other than the speech bubble), the choice is set to “Sign as on the way” automatically; instant photo and plain photo sign stay on “Large photo”.
  - **📍 Photos without a location (new after v0.9.784):** photos without a GPS position are no longer skipped silently by **“📷 Add photos”**. The app asks **“Place photos without a location?”** and puts them on the route as instant photos: photos with a capture time inside the tour go to the matching spot, the rest are spread evenly (in file name order). Then drag each photo to its place in the signs lane or with **“↔ Move”**.
  - **🎞 Video clip (since v0.9.778):** a clip is a photo stop with moving picture — via **“🎞 Add video clips”** (below “Add photos”: choose clips, the app puts them where they were recorded — GPS, otherwise recording time) or from the quick video (ingredient “Video clips”) and appears like a photo: pin with ▶, moving in, large over the map; during the halt the clip plays. In the sign you set **From second** (start point in the clip), **Length** (= how long the track holds), **Original sound** and **Volume** (up to 150 %). The music gets quieter while the clip has sound. Preview and video show the same, frame by frame.
    - **Speech-bubble arrow direction (since v0.9.408):** With the **speech bubble** style you choose in the editor under **"Arrow direction"** where the tip points — **down, up, left or right**. The bubble automatically shifts to the opposite side so the tip always points at the location. (Analogous to choosing the direction on the signpost; applies to Animator and Tour-Map.)
    - **Pointer colour + pointer position (since v0.9.481):** For **speech bubble** and **pin** signs, **"Pointer colour"** in the editor sets the colour of the tip or the pin — independently of the background. The **"Auto"** button means "as before": the pointer follows the background. This also enables **background "None" (transparent) plus a coloured pin**; previously the pointer disappeared along with the background. Below it, **"Pointer position"** offers **left · centre · right** — handy when the sign would otherwise sit right on the trace and cover the track: the tip stays on its spot and the sign moves aside. **Since 0.9.861 the tip always points exactly at the spot** — at any camera height and window size; before, with left/right it sat a little off, and freely placed signs seemed to drift when zooming. Freely placed signs from older projects are converted once when first opened, so that the tip stays put in the view you open. With background **“None”** and pointer colour **“Auto”** the pointer stays invisible (there is no background colour for it to follow) — just pick a colour of your own in that case.
    - **One color instead of two (since v0.9.271):** There used to be an "accent color" **and** a "background" — both filled the same area, which was confusing. Now there's only the **"Sign colour" picker** = the color of the sign (for the pin, also of the drop). You set the **border** separately under "Border".
    - **Sign colour "None" (transparent, since v0.9.269):** For the sign colour you can now choose **"None"** alongside "Auto" → the sign box becomes completely **transparent**. Handy for **photo cards without a colored frame**: then you see only the image (plus an optional border), instead of a colored edge around the photo that, together with the border, would otherwise look like a **double frame**.
  - **Editing is flicker-free (since v0.9.255):** When dragging the sliders (size, corners, border, shadow, post length …) the preview updates instantly and smoothly. In the test run and the finished video the signs move fluidly along with the camera.
  - **Behavior & timing:** "Grow with zoom" on/off, **"Show the whole time"** (since v0.9.736 no checkbox any more: whole time = bar across the full width in the timeline; continuously visible), **lead-in** X sec. (appears earlier) + **"Stays visible"** X sec. (how long it stays after the marker reaches it — called "Visible after" until 25.09.2026; 0 = stays until the end), **Reveal** — since v0.9.479 four real variants: **Hard** (there instantly), **Fade in** (faded in gently), **Pop** (scales up with a slight overshoot) and **Fade + pop** (both together). Before, the animated variants looked the same. Otherwise it appears in the video exactly when the marker reaches the point; it stands upright facing the camera. **Since v0.9.204:** A sign right at the start of the track with a **lead-in** now already appears **in the intro** (lead-in = 1 sec → shows up in the last intro second, instead of popping up only at the track start).
  - **Trigger timing (since v0.9.259) — for out-and-back routes:** If your track passes the same spot **twice** (e.g. out and back), the app can't tell from the click position alone which pass you mean. The solution is in the **"Trigger timing"** block:
    1. Move the timeline **scrubber** to exactly the moment when the marker is at the spot on the **desired pass**.
    2. Click **🕐 "To timeline position"** → the sign is fixed to exactly this moment (status line: "Fixed time: NN %").
    3. **"Auto"** switches back to automatic position detection.
    This works identically in the preview and the finished video. (For **photo cards** this happens automatically via the photo's capture time.)
  - **Preview help:** the **"Show ALL signs in the preview"** checkbox — shows all signs at once while placing (preview only; in the video the timing still applies).
- **Show the whole route faintly (formerly "ghost track", since v0.9.169; since v0.9.734 in every tour's ▸ panel)** — shows the **entire route** semi-transparently in the background while only the animated part is drawn fully opaque on top. That way you can see from the start where things are still headed. Adjustable: **its own ghost-track color** (its own color picker, independent of the track color — e.g. a subtle gray, since v0.9.170) and **opacity** (slider 5–80 %, default 30 %). Works in preview and render including the alpha/transparent mode. On for new projects (since 05.10.2026), existing projects keep their setting.
- **Colour by speed, elevation or gradient (formerly “Multiple track colours”, since v0.9.435, extended v0.9.448)** — the track line can **change colour**. The quickest way there is the button **“Colour by speed, elevation or gradient …”** in the line's look (✎ on the tour): it switches the colours on (by speed if the track has times) and shows the block at the top of the editor — for every tour. The **"Colour by"** picker decides what drives it:
  - **Distance (km)** — colour stops **at km** (number), **at the current marker position** (adopts the scrubber position) or **at all GPX waypoints** (automatic). The first colour applies from km 0 (= track colour).
  - **Any data series of the track** — since v0.9.448 this offers **everything the Data Animator can plot**: elevation, speed, gradient and every sensor value from FIT/TCX files (**heart rate, power, cadence, temperature** …). The list only shows **what the loaded track actually contains**; the unit is in brackets.

    Colour stops are then set **in the value range of that series** (e.g. "from 145 bpm", "from 8 %", "from 2400 m"). **"＋ from &lt;series&gt; (here)"** adopts the value at the marker position, **"Auto (typical range)"** lays a blue→red ramp across the tour's typical range — from the 2nd to the 98th percentile, so a single GPS outlier (say 60 km/h in the middle of a hike) doesn't push the whole line into one colour. For speed there is also **"Traffic light"**: slow red, medium yellow, fast green, with limits at one and two thirds of the typical range (hard changes). The values always come from all points of the tour, however densely the line is drawn. To show the part not yet travelled faintly, use **"Show the whole route faintly"** in the same editor. Negative values are allowed — which matters for **gradient** (descents) and **temperature** (frost).

  Each stop has **value + colour**, the bin icon removes it. The **"Transition"** switch sets whether the colour changes **hard** (crisp bands) or as a soft **gradient**. Works WYSIWYG in preview, probe run and render. Off by default. *(Single-track animator only for now.)*
- **Map without labels** (since v0.4.4) — hides place names, street names and POI icons on the map. Turns the map into a pure background — a good look when you want the track as the visual lead actor instead of a Google-Maps-style overview. Works with all map styles and also in the Tour-Map module.

**🧱 Overlays (since v0.9.752)** — Everything that stays fixed in the frame is an **overlay**: values, elevation profile, charts, north arrow and scale bar, title, end card, logo. An overlay is a box made of **rows**.

- **Create:** in the sidebar under “Overlays”, pick a template from **“＋ New overlay”**: *Live values*, *Totals*, *Elevation profile*, *Title*, *End card*, *Logo*, *North arrow + scale bar*, *Frame* or *Empty*. The editor opens on the right in the detail column (since 06.10.2026, **Esc** closes it).
- **List:** checkbox = show, **✎** opens the editor, **⧉** duplicates, **✕** deletes. Change the order by dragging **⠿** or with **▲▼**: lower in the list means further in front in the picture.
- **Place:** **drag the overlay in the preview** (1 % grid, snaps to edges and centre, one ⌘Z step per drag), or in the editor under **Position and size**: **anchor** (nine points) plus **offset** in percent of the frame. Size **automatic** (as big as the content) or **fixed** (width and height in %), plus the alignment of the content. With automatic size, **“At most”** limits the width (in % of the frame): a long title then wraps onto the next line instead of running over the overview map, the paper band or the frame edge — empty means “up to the frame edge”. The titles of the video templates already have this limit. If two overlays overlap on the same edge (top or bottom) and are visible at the same time — typical in 9:16 portrait —, **the app stacks them**: the later one in the list moves away from the edge until it stands free. In landscape everything stays where you put it as long as nothing collides.
- **Edit right in the preview (since v0.9.851):** click an overlay to select it — if it isn't visible right now (title at the start, end card at the end), the scrubber jumps there. A **toolbar** appears above it (font, A− / A+, text colour, shadow, style), and a pink **corner** at the bottom right: drag it to make the text larger or smaller. **Click a line** (title, subtitle, a number) to select it (pink frame); **dragging the selected line** moves only that line, A− / A+ then change only its size, **↺** puts it back. Dragging the whole overlay works as before. While dragging, overlays and lines **snap** like in Keynote or Figma: to the **centre of the picture** (horizontal and vertical, solid pink line), to **edges and centres** of other elements (dashed line, e.g. same height) and to **equal spacing** between two neighbours (measure lines); hold **⌘** to drag freely. **Double-click a text** to type right there — **Enter** applies, **⇧Enter** new line, **Esc** cancels (texts with placeholders like `{dist_total}` open the editor as before). Every change is one ⌘Z step. New **„Editorial“ style**: no box, warm white, large numbers with a small heading, soft shadow — new videos from the video assistant use it for title, numbers, profile and end card (title in Cormorant Garamond, numbers in Manrope).
- **Stop editing (new):** **“Done”** at the right of the toolbar — or press **Esc**.
- **While a tour loads (since v0.9.851)**, a lock covers the app — so no keyframe from a half-loaded map ends up in the project. Since v0.9.879 it also appears when you open a saved project and stays until everything is there: map, line, all tours, map and terrain tiles, signs and vehicle. The text says what it is waiting for. If it takes longer than 12 seconds (slow map service), “Start anyway” appears. **Flying along without a roller coaster:** the view direction follows the overall direction of the route; loops such as motorway ramps or roundabouts no longer spin the camera.
- **Design everything freely (since v0.9.851):** Every overlay has, under **„Shape and accent“**, a **shape** (square · slanted · signpost), an **accent edge** (left/top/bottom/right, thickness, colour — e.g. the edge of a lower third), **rotation** (e.g. a slightly tilted paper note), a **gradient** fill (second colour and opacity — glass look with the **blur**, whose strength is adjustable), **dividers** between the values, **spread** (values across the full width), **letter spacing**, **italic**, **tape** and the **font weight**. A value's **label** can also sit **small after it** or **below the value**. **Every line** additionally has **„Style of this line“**: own colour, font, weight, letter spacing, capitals, italic, **outline** (just the outline of the letters), **vertical**, size, line height, alignment and its own **fill** (colour, opacity, square/slanted, padding) — empty means „like the overlay“. New line types: **accent line** (a bar in the accent colour), **progress** (the route as a bar, optionally with a dot and „Start/Finish“) and **progress ring** (a circle with the share in the middle). Values have an **„Otherwise“** field: if the track lacks a value (e.g. no elevation), the line shows the chosen substitute instead (e.g. the **share of route** — a new field). Without elevation the elevation profile honestly shows the progress instead of an invented profile. The elevation profile has a **Distance grid** switch: fine vertical lines marked „5 km“ (or miles/nautical miles, following the distance unit) in round steps, at most eight — so you can see where the climb is; in the video assistant on the *Texts* tab under „More“ (appears when the elevation profile is on). **„Attached to: moving dot“** turns an overlay into a sign that travels with the moving dot (offset in %, one corner sits at the dot), with a **leader line** and a ring at the dot; behind a slope it disappears; at the edge of the picture it slides out with the dot and is cut off until nothing of it is left (since v0.9.857). If you'd rather have it switch sides at the edge and over other overlays, turn on **„Switch sides at the edge“**. **„Keep position“** stops overlays from stacking automatically in portrait. New transitions: **Glide up**, **In from the edge**, **Reveal**. Under „More“ there are **Keep colours** and **Keep font** (another map look then leaves the overlay alone) and **Readability**: off · soft shadow · drop shadow · outline · shadow + outline, with strength and colour (otherwise automatic: dark for light text, light for dark text) — so text stays readable on light maps, beaches or snow; **S** in the preview toolbar switches shadow + outline on and off. „Dark gradients“ now also has **left**.
- **Video templates (since v0.9.851):** Below the list of overlays, **„Apply video template …“** applies one of ten ready-made templates — **Wanderlust** (calm, large serif type), **Plain** (just type and a progress line), **Margin note** (light paper band on the left), **On the road** (reportage with a lower third), **Field book** (tilted paper note, typewriter), **Forward** (sporty, big number on a slanted block, progress ring), **Signpost** (sign at the moving dot), **Cinema** (widescreen bands, quiet title), **Travel poster** (oversized title, outline number) and **Light glass** (soft glass band with profile). Each template sets overlays for **start, on the way and finish**, the dark gradients and the colours of the line and the preview route — all made of the same building blocks as above, so freely changeable afterwards; ⌘Z brings back the previous state. With **☆** you save your own overlays as a video template (enter a name, Enter) — they then appear here and in the **video assistant under „Style“**; when applied, the title becomes the title of the tour.
- **Styles as files (.rzstyle):** The button with the up arrow next to ☆ (**Export style**) saves a video template — one of the ten or your own — as an `.rzstyle` file; *All built-in ones into a folder …* saves all ten at once. The button next to it (**Import style**) adds `.rzstyle` files as your own video templates (if the name already exists, a number is added). This way you can share templates or take them to another device. Title, subtitle and labels are stored as placeholders (labels in German, English and Spanish) — the template fits any tour and language. Built-in templates contain 16:9, 9:16 and 1:1, your own ones the format you saved them in. The same is in the video assistant, *Style* tab, below the cards (*Export style …* takes the selected style).
- **Style = template for the look:** **Box** (semi-transparent box), **Free** (big numbers without a box, small label above, text shadow), **Badge** (dark rounded pill) and **None**. One click sets the style's values; after that you change any value yourself: layout (stacked/side by side), label (above the value, to the left, off), font, font size, text and background colour with opacity, background image (fill/fit, opacity), padding, row and column spacing. Under **More**: accent colour, corners, border, shadow, text shadow, blur, capitals, size of label and unit, opacity. All rows of one overlay look the same — if one row should look different, use a second overlay.
- **Rows** (**＋ Add row**, reorder with ⠿ or ▲▼):
  - **Value** — a field (list below) that is **live**, **total**, for journeys the **running stage** or a specific stage, for tours with a logbook **driving only**, **walking only** etc. The label can be renamed or hidden.
  - **Free text** — any text; `{dist_total}`, `{ele_high}` etc. insert values.
  - **Chart** — the elevation profile (line colour; for journeys the whole route or the running stage) or any data series of the track (you design its look in the Data Animator), with its own width and height in %.
  - **Image** — your own image or the GPS Studio logo, width in %.
  - **North arrow** and **scale bar**.
- **Time:** without a time span an overlay is visible for the whole video. **＋ Time span** adds one (seconds from–to, empty = until the end), several are possible; **whole video** removes them again. Plus **fade in** and **fade out** (hard, soft, pop) with duration. In the **timeline** every overlay has a bar in the “▸ Overlays” track: drag to move, the edges change start and end, the white dots the fades. A time in the intro is tied to the video start, during the animation to a point on the route, in the hold to the video end — so it stays right when you change duration or pace.
- **Gradients:** below the list you add a dark **gradient** at the top and bottom of the frame (strength in %), so light text stays readable on any map.
- **Units:** font size in percent of the shorter side of the frame, spacing relative to the font, position and size in percent of the frame. That's why an overlay looks the same at any window size and in the video, in 4K and portrait too.
- **Older projects** carry over when opened: stats boxes, elevation profile, charts, north arrow/scale bar, watermark (becomes the logo), the quick video's title and end card become overlays, the “Free” style becomes gradients. Nothing gets lost.
- **Tour Map** and **Web map** show the same overlays.

**More settings (map, sources, export):**

- **Source line** (since 2026-09-07) — crediting the map sources is mandatory and always stays visible, but you choose the **corner** (bottom right, bottom left, top right, top left) and the **width** (narrow = tall block, medium, wide = flat line, full width = bar along the bottom edge) so it does not cover the elevation profile or the north arrow. Preview and video show it at the same size. Since v0.9.741 it is much smaller: the text is 1.2 % of the short side of the frame (13 pixels in a 1080 video), in the same proportion for every format and window size.
- **Set the map by hand, no keyframes** (since 2026-09-05): if you zoom, pan or tilt the preview and have no keyframes, that view is the camera for the test run, for scrubbing and for the video. To get back to the overview use **⤢ in the overview map** (since v0.9.774, it only appears for a hand-set view without keyframes); once you set a keyframe, the keyframe wins.
- **Free satellite everywhere** (since 2026-09-05; zoom staging since v0.9.656: in wide views the style shows Sentinel-2 only, the official aerial imagery fades in from zoom 12 and is complete at 13.5 — since v0.9.658 one step later than before, because Sentinel stays pixel-sharp up to there; **since 2026-10-29** they fade in from zoom 10 and are complete at 11.5 when a single official service covers the tour plus 25 km around it — so even the overview at the start is sharp, without seams between services): where no official aerial imagery exists (Baden-Württemberg, New Zealand …) the style now shows Sentinel-2 satellite imagery (10 m, 2016, EOX) instead of an empty area. A banner on the map tells you. No houses or trails at that resolution, but landscape, rivers and city structure; for close-ups pick another style (MapTiler, OpenStreetMap). The credit “Sentinel-2 cloudless by EOX … Contains modified Copernicus Sentinel data 2016” appears in the attribution line; videos may be published.
- **Note „only the coarse satellite image“ with two ways out** (since 2026-10-19): if the track lies outside the
  official aerial imagery, the note at the top of the preview says that only the coarse Sentinel-2 image (10 m) is
  available here and that roads and place names are hard to make out in it. Below it are two buttons: **„MapTiler
  satellite (sharper, free key)“** switches to MapTiler satellite with labels — if no key has been entered yet, the
  settings open at Maps → MapTiler with the instructions; **„Map style with names“** switches to the Liberty map
  (OpenFreeMap, no key). In the Animator and the Tour Map the new style applies to the project (⌘Z brings the old one
  back), in the archive maps to all archive maps. The note is quiet, can be closed with ✕ and never appears in the
  video. Since the same version it also appears in the Animator when a project is opened straight away with „Satellite
  (free)“ outside the aerial imagery (before, only after a style change).
  **Since v0.9.853:** after 8 seconds the note shrinks to the yellow warning sign next to the zoom buttons. Clicking
  the sign opens it again with both buttons; it then stays open until you click ✕.
- **ProRes 422 HQ** (since 2026-09-05): Settings → video codec, for editing in Final Cut or Resolve. Output is .mov and large.
- **Export a map animation without GPS** (new after v0.9.784): a project without a recording travels in the `.rzproj` together with its stage — points, curves and means of transport stay editable. Importing creates a new project of its own (a second import overwrites nothing). If the project has no stage yet, the export says so instead of writing an empty file.
- **Export swarm/journey** (since 2026-09-05): “Export project (.rzproj)” now packs **all** tracks and the swarm/journey project of a composition. The recipient imports it as usual and the composition opens right in the Animator. Before, only the first track arrived, without the project.
- **Mac: double-click on .rzproj** works since 2026-09-05 while GPS Studio is already running (previously only at launch).
- **Starry sky (globe)** (since 2026-09-05, beta-tester request) — on the right in the **map editor** (button **“Map look and stars …”** in the **Map** section, since 2026-10-08; before that directly in the Map section): on/off, density, size and twinkle. Visible once the camera is far enough out (world approach, intro). Preview and video show the same stars. Mapbox styles do not have the group; Mapbox brings its own sky.
- **Sky above the horizon (new in v0.9.886)** — in the **map editor** next to the starry sky, on by default. When the camera looks low across the landscape there is a blue sky above the horizon, bright with haze at the bottom; on dark maps (Night map) a night sky. Zoomed far out, the starry sky behind the globe stays. Same in preview and video, also in existing projects; not with a transparent background and not on Mapbox maps. Untick it and the area above the horizon stays dark as before.
- **Preview quality** (since 2026-09-07) — Settings → Maps, at the very bottom: "full" (like the video), "brisk" (four times fewer tiles per frame, tile density as before 7 Sept) or "fast" (additionally half the image resolution; on Retina Macs this barely adds speed). Helps when the preview stutters. It only affects the window: video and still image always render in full, camera, route and overlays are identical. The app reloads the interface after the change.
  **Sharpness during playback (since 0.9.849, automatic):** on a Retina screen the graphics are usually the bottleneck. Before the preview drops to every second frame, it first draws with a lower pixel density during playback (2 → 1.5 → 1): lines and text keep their size, the picture just gets a little softer, and it runs at every frame again. As soon as you pause it is sharp again; the video always renders at full resolution. If that doesn't help (the processor is the bottleneck), the preview goes back to sharp and lowers the frame rate as before. In the log: "[takt] Vorschau zeichnet beim Abspielen mit Pixeldichte …".
  **Moving dot and line stay together (since 0.9.849):** on a busy computer the line reaches the map a little later. The preview then draws the last piece up to the moving dot itself, straight away — the dot no longer waits and never runs ahead without a line.
- **Source line: full or short** (since 2026-09-07) — in the "Source line" overlay group next to corner and width: "full" shows every source with its licence in the picture (as before). "short (names + link)" shows the short names of the sources in the picture, "modified" and then "Sources: <your link>" — the link must lead straight to the complete details for this video (your page, the video description). The names stay in the picture because many licences require visible credit; the links to licence and dataset sit behind your link. Without a link only the names and "modified" appear. Same in preview and video, not in the Web Map. After every render there is a **"Copy source text"** button: the complete text for the video description or the end credits (provider, dataset, licence with links, "Data modified", your link).
- **Source register** (since 2026-09-07) — in the settings under **Maps**, expandable in the rights table: for every map service the data licence with a link, whether commercial videos are allowed (✅ checked and allowed · 💰 buy rights · ⚠️ not verified or server rules · ❌ not allowed), the required credit in the picture and the date it was checked. Every service was read up on individually on 7 Sept 2026; since then the credit in the picture comes from this register, with a modification note where the licence requires one. It is re-checked at least every six months; if an entry is overdue, a note says so. The map badges in the style picker follow the register: CyclOSM and Humanitarian are not cleared for videos (the OpenStreetMap France server serves non-commercial sites only), OpenStreetMap and OpenTopoMap carry the note "video: mind server rules" (frame-by-frame rendering only by arrangement or with your own tile server). This is our reading, not legal advice — the links are right next to it.
- **Sharpness** (since 2026-09-07) — the last slider of the "Imagery look" or "Map look" (below "Hue"), 0–100 % (default 0): an unsharp mask on the map image, the same in preview and video (not in the Web Map exports). It only affects the map image, not the route, signs, labels, figures, elevation profile or source line. Background: the free Sentinel-2 layer (10 m, from 2016) is soft over islands and coasts without official aerial imagery — that is the source data, not the app. 40–60 % makes it readable; above that it gets grainy. Since the same day all raster maps on Retina screens and in the video fetch one or two tile levels deeper, so that one tile pixel lands on roughly one image pixel (before, they were enlarged 2 to 5 times).
- **Relief, haze and looks** (since 2026-09-17) — in the "Imagery look": **Relief** lays light and shadow from the terrain data over the aerial imagery (default 0 = off; the looks set 35–60 %), so the flat Sentinel-2 layer gets depth. **Remove haze** (0–100 %, default 0) takes the blue veil out of satellite imagery — technically a black point per colour channel on the map image, in the same layer as the sharpness; 15–35 % is the sweet spot, more looks harsh. The "Map look" (OSM, OpenTopoMap …) has "Remove haze" too. The **Look** selector (Natural / Vivid / Cinematic) sets all seven sliders at once; "Custom" means at least one slider differs. Everything the same in preview and video, undo with ⌘Z, not in the Web Map exports.
- **Map look** (since 2026-09-05) — like the aerial look and the starry sky on the right in the **map editor** (button **“Map look and stars …”**, since 2026-10-08), for every map except the official aerial imagery (which has its own “Aerial look”). Raster maps such as OpenStreetMap or OpenTopoMap: saturation, contrast, brightness, hue. Vector maps such as OpenFreeMap or MapTiler: brightness only, technically a dimming layer below the track so the track stays bright while the map recedes. Default 0 = map as delivered, “↺ Default” resets.
  The **Web map** (Leaflet) has the same two switches; north is always up there and the scale bar comes from Leaflet.

**Reorder everywhere with ⠿ or ▲▼ (since 25.09.2026):** every list with a ⠿ handle — overlays and their rows, signs and photos, route stations, ghost tracks, "Merge tours" — can be dragged by the handle (Esc cancels) or moved with the small **▲▼** on each row. This now works on Windows too.

**Which values are there?** In a **Value** row you pick the field. Fields your track can't provide are not offered; if a chosen field is no longer available (say “stage” after a journey was dissolved), it stays selected but greyed out. Available values:
- **Live (updates with the animation):** Traveled, Remaining, **Speed (km/h)**, Elapsed, **Time left**, Elevation, **Gradient (%)**.
  - *WYSIWYG (since v0.9.325):* These values already update **in the preview** — while dragging the scrubber and in the test run they count exactly as in the finished video, and the elevation profile fills up to the marker position. So you see in advance, pixel-accurate, how the stats will look in the render.
- **Totals:** Distance, Time (total time), **Moving time** (motion time without pauses), **Ø speed** (from moving time), **Ø speed (overall)** (from total time), **Max. speed**, Ascent, Descent, **Highest point**, **Lowest point**.
  - *Pace for runners (since v0.9.789):* Besides speed there are **Pace** (live), **Avg. pace**, **Avg. pace (total)** and **Best pace** in min/km. For a tour with the activity **Running**, the speed values switch to pace automatically (“Avg. pace 5:23 min/km”). In a value row with speed, choose under **“Show speed as”**: automatic, km/h or pace — for the whole project. When standing (below 1.5 km/h) it shows “—” instead of a huge number; the live pace is smoothed so it doesn’t jump with GPS noise. In the archive, running tours also show the **Avg. pace**.
  - *Units (since v0.9.845):* Distance in **kilometres, miles or nautical miles**, elevation in **metres or feet**, speed in **km/h, mph, knots, m/s** or as **pace**. Set it in a value row: for distance values under **“Distance in”**, for elevation values under **“Elevation in”**, for speed values under **“Show speed as”**. It applies to the whole project — all overlays, the highlight signs (“Highest point”, “Fastest spot”) and the scale bar. “Automatic” speed follows the distance: miles → mph, nautical miles → knots, running → pace (min/mi with miles). Preview and video show the same.
  - *Default (since v0.9.324):* New tracks show **Distance · Moving time · Ø speed · Max. speed · Ascent · Descent**. The **moving time** is the displayed time instead of the total time — both stay freely selectable. Once you've set your favorite selection, the app remembers it with **"Save as my defaults"** (project menu) for **all** new projects.
  - *Pause detection:* A pause is a segment in which, over a **60-second window, you barely made net progress** — the instantaneous speed doesn't count. So slow steep hiking (~1 km/h, but steady) counts as movement, and only actually standing still counts as a pause.
  - *Accuracy (since v0.9.324):* **Moving time** and **Max. speed** are computed at the **full track resolution** — the peak speed is no longer smoothed away by the render simplification.
- **❤️ Sensor values (since v0.9.330):** If your track brings sensor data — say a **FIT/TCX file** from Garmin, Wahoo, Polar or Coros, or a **GPX file with heart-rate extensions** — the available fields (**heart rate, cadence, temperature, power** and possibly others) automatically appear **at the bottom of the Live field list**. Check, sort and style them like any other live value; they run **point by point in sync with the track** in the render and preview (WYSIWYG). If your track has no sensors, nothing shows up here.
  - **✎ Rename & unit (since v0.9.334):** Every sensor field has a **✎**. With it you can change the **label and unit per project** — make cryptic device abbreviations like `GRD_PCT` or `NGP` readable, rename "cadence" to "step rate / spm" for running, or specify speed in "knots" for sailing. "Reset" restores the default.
- Values your track doesn't provide (e.g. speed/time without timestamps, elevation/gradient without altitude data) are **automatically grayed out**.

**⭐ Highlights (since v0.9.750, as signs since v0.9.751):** The overlays have a group called **Highlights**. When it's on, the app places special spots of your tour as **signs** on the map: **Highest point**, **Steepest section**, **Top speed**, **Halfway** and **Waypoints from the GPX**. Under **Look** you pick one of five styles (Pill, Box with pin, Round with card, Shape with frame, Brush stroke), under **Colours** "one per kind" or "one for all". Each highlight sign shows the label small on top and the value big below. Shortly before it appears, a small dot in its colour announces it, right at the spot on the track. If the spot is still outside the frame there is no dot (since v0.9.772; before, it sat at the edge and slid along it as the camera turned). The highlight signs are in the sign list and in the timeline, and you can change, move or delete them like any sign (⌘Z works). If you change the track or the selection, the app adjusts the highlight signs. The ones you edited by hand stay. The steepest section is measured over at least 150 m so that a single GPS error doesn't count. The quick video sets the highlights by itself, as "Pill" in one colour. **Since v0.9.792:** what you tick always appears — if two highlights are close together (say "Half way" and "Steepest section"), they share the time: the first one goes when the second one comes. Every sign appears when the moving dot really is at its spot (even with unevenly recorded points), and in portrait format the app pushes signs and instant prints that would stick out of the frame back into the picture.

![Section “Overlays”: numbers, elevation profile, title and logo as overlays.](img/handbuch/animator-einblendungen-en.jpg)


**Size per text line (since v0.9.773):** in an overlay's editor every text line has a **Size** field (20–300 % of the overlay's font size). This keeps title and subtitle in one overlay one below the other, even if the title wraps; the quick video does the same. If a frame takes longer while rendering, the progress line counts the seconds (e.g. “waiting for the map … 4 s”).

**Key-figure styles for your own signs (since v0.9.751):** The five styles are available for every sign in the sign editor under **Shape**. Put the label on the first line and the value on the second, e.g. "Summit cross" ↵ "2513 m". Then pick a **Symbol** and a **Colour**.

**When is a sign visible? (since v0.9.733)** Right below the overlays the timeline has a **“▸ Signs”** row. A click opens one row per sign (with text or image); each **bar is the time the sign is visible in the video** — exactly as the test run shows it. If a sign without a fixed moment sits where the route holds (for example a photo stop), “Stays visible” only counts from the end of the hold; since v0.9.854 the bar shows this too. While a sign is open for editing it stays on the map, but outside its time only faded: there it is not visible in the video. Drag an open photo straight to its place on the map; with an instant photo you type the caption into the white strip below it, the rest of the photo is for dragging (since v0.9.855). The bar stays selected while you change values in the sign window. **Drag the bar** to move the sign's moment (it gets a fixed moment; lead-in and “Stays visible” stay the same). The **left edge** changes the **lead-in** (how early it appears before the point), the **right edge** changes **“Stays visible”**; dragged all the way right means **until the end**. The status line shows the seconds while you drag. **Double-click or right-click** opens the sign window. **“Whole time” (since v0.9.736 without a checkbox):** a sign visible for the whole video simply has a bar across the full width. Drag an edge inward and it becomes a time window; drag both edges all the way out and it is the whole time again. New signs no longer inherit “whole time” from the previous sign. A hidden sign is grey. Every change is one ⌘Z step. **Fade in and out (since v0.9.735):** as with the overlays, the bar has two **white dots** — left the **fade-in**, right the **fade-out**. Dragging changes the duration (the dark wedge shows it); “Cut” becomes “Fade”, dragged all the way back it is “Cut” again. The sign window has **“Fade-in duration”**, **“Fade-out”** (Cut, Fade out, Pop out, Fade + pop out) and **“Fade-out duration”**. It only fades out if the sign disappears before the end of the video — so a bar that lasts until the end has no fade-out dot, and its right edge can be grabbed directly. Older signs look as before (0.6 s fade-in and the same fade-out). **To drag, the “▸ Signs” row must be open** — the collapsed strip only shows the bars.

![Section “Camera”: camera mode, height above the terrain and tilt.](img/handbuch/animator-kamera-en.jpg)


**Camera:**
- **🎥 Steady camera (3D terrain)** (checkbox, at the very top of the section, **default: off**) — *against the up-and-down bobbing of the camera over mountainous terrain.* With keyframe camera flights over 3D terrain, the camera normally "rides" the mountains and bobs up on every climb and down in the valley (especially with a steep tilt). Check this box and the camera **flies decoupled through space like a drone** — it hits exactly the framing you set at your keyframes, and moves steadily in between, without the terrain bobbing. **The default is off** (classic behavior); only check it if the bobbing over mountains bothers you. Applies both in the **test run** and in the finished **render** (what you see is what you get). *Tip:* If a specific project with the steady camera enabled ever looks odd (e.g. an approach from the world view), just uncheck it again.
- **🎥 Steady camera in one section only** (since v0.9.534) — click the transition symbol between two keyframes to open “Transition to next keyframe”; it now has a checkbox “🎥 Smooth camera in this section”. The terrain smoothing then applies only between these two keyframes (with a short blend at the edges) — handy when a tour runs partly over mountains, partly on the flat. The symbol shows a small 🎥. The sidebar checkbox still applies to the whole video.
- **Tilt (pitch)** 0–80° — how steeply the camera looks down
- **Rotation** 0–60° — the camera's sweep during the video. At 0 = no rotation. At 20° it rotates a steady 20° over the length of the video.
- **Camera follows track** — the camera stays on the moving point instead of on the whole route.
  - **Calm flight** (since v0.9.886) — the camera follows only loosely: the moving dot may leave the centre but always stays in the picture. The camera knows the way ahead and starts to turn before a bend; switchbacks are evened out. The higher the value, the calmer; far left is off. While it is on, inertia and path smoothing are hidden. At a photo stop the camera glides to a halt and moves in only gently.
  - **Height of the dot in the picture** (since v0.9.886) — where the moving dot sits while the camera follows it: 50 % is the centre, up to 75 % moves it down and leaves room above for landscape and sky. In the overview and the closing view the tour stays centred. The flight style “Close behind” sets 60 %.
  - **Camera inertia** (appears then) — soft trailing instead of hard sticking to the point (against GPS jitter).
  - **Smooth camera path** (since v0.9.741, 0–4000 m) — the camera looks at a smoothed path instead of every kink of the track; in fast videos of twisty routes the map stops jerking back and forth. The point drifts a little around the centre instead. 0 = exactly above the point. The slider is also shown during a camera ride (keyframe editor on) as long as "Camera follows track" is on; the quick video sets up to 4000 m here depending on the speed.
- **Points** (Track section, since v0.9.798) — sets how closely the line follows your GPX. The default is **one point every 10 m**: short and long tours look equally precise, hairpins and junctions stay on the road. The label shows what applies, e.g. “1 point every 10 m · 12,000 of 48,000”. Far right uses **all points** of your file; only very large files (over 50,000 points) stop at 50,000, then “maximum” is shown. To the left the line gets coarser — line, moving point/arrow and camera use the same track when scrubbing, in the test run and in the video. Speed, elevation, gradient and distance in overlays and track colours always come from all points, wherever the slider is. (Before, the Animator silently got at most 800 points — on long tours the line cut hairpins.)
- **Smooth track** (Track section, below "Points", since v0.9.741, 0–200 m) — removes GPS jitter and small zigzags. Line, moving point/arrow, camera and the faint whole route then use the smoothed track. 0 = original track.
  **Since v0.9.789 the slider is called “Calm arrow and camera” and sits in the fold-out panel of the track (below “Points”).** It only smooths the arrow direction and the camera movement — the **line itself always stays exactly on the path**. Before, it rounded every junction into an arc across the field. In addition, the app now keeps corners when reducing to the preview points: junctions and hairpins are no longer cut off.
- **Terrain exaggeration** 0–4× — how pronounced the mountains look

**Time & size:**
- **Animation duration** in seconds — how long the track is drawn
- **Hold** in seconds — how long the finished image stays on screen at the end
- **Resolution**: 4K (3840×2160), 1080p, 4K↕ and 1080↕ (portrait for Shorts/Reels), or custom
- **FPS**: 24 (cinema) · 25 (PAL/Europe TV) · 30 (standard) · 50 (PAL HFR) · 60
- **Codec**: H.264 (universally compatible) or H.265 (HEVC, ~30% smaller)

![Section “Tracks”: the pencil opens the track editor with line and moving dot.](img/handbuch/animator-tracks-en.jpg)


**The moving dot itself (since v0.9.509):** Under *Track* you find **"Show
moving dot"** — switch it off, choose between the **dot** and an **arrow
pointing in the direction of travel**, and set its size. The dot looks the same
in the preview and trial run as in the finished video, and it glides smoothly —
including in long videos, where it used to stutter.

**How the dot travels along the route (since v0.9.506):**

At the top of *Track* sits **“Spread along the track”**. It does not decide how
long the video runs (the duration does) — it decides **where the dot is when**:

- **Even** — the dot moves at a steady pace along the route. Calm, always works,
  and it is the default for new projects.
- **Real pace** — the dot is fast where you were fast: it races down the descent
  and crawls up the climb. The file needs **timestamps** for this; planned routes
  have none, so the option is greyed out there.
- **As recorded** — follows your device's own rhythm. That is unpredictable (one
  measured file had 1121 metres between two points) and it is only there so older
  projects still look the way they did.

The **preview run already shows the chosen spread** — what you see in the
preview is what comes out of the render.

**Stops** (only with “Real pace”): half an hour of rest would otherwise be half
an hour of frozen picture — on a measured mountain tour with 27 breaks that would
have been 63 of 232 seconds. So you can choose:

- **Shorten** (default) — every stop above the threshold lasts just a few seconds
  in the video. You still see *that* there was a break, without the picture
  falling asleep.
- **Skip** — stops drop out entirely; what is left is pure movement.
- **Show in full** — honest, but only pleasant on short tours with few stops.

Underneath you always see what this means **for your tour**: total time, time
standing still, the number of stops, and how many seconds of that remain in the
video.

**Performance & output (since v0.4):**
- **Track smoothness (point density)** — how finely the track is drawn:
  - **Low** (100 points) — fastest render, good for preview
  - **Medium** (250 points) — recommended default
  - **High** (500 points) — finer curves with lots of S-bends
  - **Maximum** — all original GPX points (slower, rarely needed)
  
  ℹ️ Render time depends **much more** on **duration × FPS × resolution** than on the number of points. If a render takes too long: reduce FPS/resolution first.

- **Animation without map (alpha channel)** ⭐ **For video-editor compositing**:
  - Enable the checkbox → renders **only track, point, signs and overlays** on a transparent background — since v0.9.752 through the same path as every video, so exactly as the preview shows it (several tours too).
  - The output is a **`.mov` file** (ProRes 4444 with an alpha channel, larger than MP4 but NLE-ready).
  - In **Premiere Pro, Final Cut Pro, DaVinci Resolve, CapCut Pro** you can lay this file directly **over real video** — the track appears as an animated overlay on your drone, GoPro or vlog footage.
  - A Mapbox token is **not required** in this mode (no map is rendered, after all).
  - Map style, terrain, tilt and codec are ignored in alpha mode.
  - **Solid colour background for keying (since v0.9.871):** below the map style, instead of “Transparent background (ProRes 4444)” choose **“Solid colour background (for keying)”** and pick the colour next to it (default: chroma green). Track and overlays then sit on that area, and the video uses the codec from the export settings, e.g. **H.265 as .mp4**. That is much smaller and faster than ProRes 4444, especially for tracks lasting many hours. In your editor you key the area out with chroma key. Pick a colour that doesn't appear in the track or overlays. The darkening gradients behind overlays (top, bottom, left) are left out on the solid colour, so no shadow remains after keying.

**Manual map position (WYSIWYG):**
You can **pan** the preview map with the mouse (click+drag) and **zoom** with the scroll wheel. The render adopts your position 1:1 — what you see in the preview is what comes out in the video.

If you want the track centered again: in the Tour-Map the **⤢** button at the bottom right, in the Animator **⤢** in the overview map.

**🗺 Overview map in the Animator (since v0.9.774):** at the bottom right of the preview a small window with a dashed border and the tag “view only” shows the whole track, a white frame for the section the preview currently shows, and the position dot — handy when the camera is close. Click: larger/smaller, “–”: hide, 🗺: show again. It's only a helper in the Animator and **never appears in the video**. The former “⤢ Zoom to track” button is gone from the Animator (with keyframes it only zoomed out briefly and jumped back).

### Camera keyframes (timeline bar, since v0.7) ⭐

**Cluster and collapsing tracks (since v0.9.761):** the **Cluster** row sums up the camera tracks below it (pitch,
rotation, zoom, position, framing): one marker per point in time where any of them has a keyframe. A click selects
all of them at that time, dragging moves them together, right-click opens a small menu with **Delete** (since v0.9.870; before, right-click deleted at once), a double-click in the cluster row
creates all of them (a double-click in a single track only that one). Every track can be narrowed with **▾** at the
front of its label. **If you collapse the cluster, the camera tracks below disappear completely** and everything
moves up; the narrow cluster still shows the markers. **▸** brings them back. The app remembers this.

> **Since v0.8.16 this is an optional pro feature.** Default for new projects: just a "🎥 Keyframe editor" checkbox in the sidebar. Only when enabled: the timeline bar appears under the map, the detail editor becomes accessible in the sidebar, and map pins are drawn. Existing projects with keyframes are enabled automatically.

With the timeline bar **below** the map preview you can shape the camera flow dynamically — freely set tilt, rotation and zoom at any points in the track. The engine interpolates cleanly between the keyframes (just like in Premiere or Final Cut).

**Anatomy of the bar:**
- **Timeline axis 0–100 %** — the entire render duration (animation **+** hold)
- An **orange vertical divider** marks the **end of the animation phase**. To the left the track runs, to the right is the hold phase (the track endpoint stands still, but the camera can keep interpolating).
- The **hold area** is orange-hatched with a "HOLD" label above it
- A **🎥 marker** per set keyframe (outlined in yellow when selected). Keyframes can also be placed into the hold phase — e.g. "zoom out to the whole route at the end" while the track is already finished.
- **Scrubber** (yellow line) — shows the current preview position
- **Position readout**: `Point 234 / 1500 · 15.6 %` plus a mode indicator:
  - `🎥 on keyframe #2` — the detail editor in the sidebar is active
  - `free (📍 = new keyframe)` — the map is freely manipulable, without changing keyframes
  - `⏸ Hold` — the scrubber is in the hold phase, the track endpoint stands

**Snapshot workflow** (the core):
1. Drag the map normally with the mouse, scroll to zoom
2. **<kbd>Cmd</kbd> + Drag** (Mac) or **Right-click + Drag** tilts the map (pitch + bearing at once)
3. When the map is positioned the way you want → press **"📍 Keyframe here"**
4. Position, pitch, bearing and zoom are all recorded automatically
5. Repeat for further spots in the track

**Free mode vs. edit mode:**
- **On a keyframe** (scrubber exactly on it) → the detail editor appears in the sidebar with 4 sliders (Anchor, Pitch, Bearing, Zoom-Δ) for fine-tuning. Map edits are NOT automatically taken into the keyframe — for that you press "📍 Keyframe here" again (which updates the existing one) or the "Update with current map view" button in the editor.
- **Between keyframes** → the editor is gone. The map is **free** — pan/zoom/cmd-drag changes NO existing keyframe. "📍 Keyframe here" creates a new one at this position.

**Test run:** The **▶ button** plays the whole track in your actual animation duration (so if you set 12 s, the test takes 12 s). A second click (or <kbd>Space</kbd>) stops it immediately. A pure preview feature, no render needed.

**Keyboard navigation** (like in an NLE):
| Key | Action |
|---|---|
| <kbd>←</kbd> / <kbd>→</kbd> | one frame back/forward (since v0.9.775; before: one GPS point) |
| <kbd>⇧</kbd> + <kbd>←</kbd>/<kbd>→</kbd> | one second back/forward |
| <kbd>↑</kbd> / <kbd>↓</kbd> | to the previous/next edge: start and end of intro, animation and hold, keyframes, holds and photo stops, overlays, signs |
| <kbd>Home</kbd> / <kbd>End</kbd> | video start / video end (with intro and hold) |
| <kbd>Space</kbd> | start/stop test run |
| <kbd>Del</kbd> / <kbd>Backspace</kbd> | delete the selected keyframe |

**Transport bar and full view (since v0.9.775, like a video editor):** at the very bottom, in the timeline's button row (since v0.9.777, with the play button exactly in the middle; when the timeline is hidden it floats at the bottom of the preview), there is a transport bar: ⏮ start · ⇤ previous edge · ◀︎ one frame back · ▶/⏸ play · ▶︎ one frame forward · ⇥ next edge · ⏭ end, next to it the time (“0:06.8 / 0:16.0”). With ⇧ the frame buttons jump one second. At the top right two switches, like in Final Cut, hide the **sidebar** and the **timeline** separately — the preview gets larger and the keys keep working. The state is remembered.

**🪧 Highlights as an editorial hint pin (since v0.9.851).** Under **Highlights → Style** there is **„Editorial (symbol and text, no box)“**: a round dark symbol with a ring in the accent colour on a fine line above the spot, to the right the kind small („Highest point“) and the value large („1219 m“) — no box, soft shadow. Font, size, accent and text colour are set like for any sign; the sign editor now also offers **Cormorant Garamond** and **Manrope**. New videos from the video assistant use it for highlights and places along the way. Overlays know both fonts too; a font fixed on an overlay (e.g. the summit title) stays when you change the map look.

**⛰ Mountain names in the terrain (since v0.9.851).** Under **Map → 3D on the map → Mountain names** the names of the peaks in view stand with their height below — in a serif font (Cormorant Garamond), without a box, with a soft shadow and a fine line down to the summit. Near peaks are larger than distant ones; at most **four** names at a time (two in portrait), they never overlap, and **peaks hidden behind a mountain** are left out. **Signs stay in front:** when a sign (highest point, steepest section …) stands on a name, the name fades out. Names fade in and out smoothly, in the video frame by frame exactly as in the preview. The peaks come from OpenStreetMap (via OpenFreeMap, the same tiles as the labels); the map's built-in peak names are hidden then so nothing appears twice. Below the switch: **font** (Cormorant Garamond, Georgia, Manrope, IBM Plex Sans, system font, Caveat), **size**, **colour** and **shadow**. In **new projects** mountain names are on; existing projects stay as they were. The video assistant has the switch in the **Style** tab under „Adjust yourself“. Works in the Animator and Tour-Map.

**🏠 3D buildings (since v0.9.779).** Under **Map → 🏠 3D buildings** buildings stand on the map as blocks with real footprint and height — from district zoom, below the track, on the 3D terrain. The data comes from OpenStreetMap: footprints are almost complete in Germany, height comes from floors or metres, otherwise a default (often equal blocks in the countryside). The very first time you play in a new area, the play button briefly shows ⏳ while the preview is prepared — one click is enough. With **↥ grow** next to it the buildings rise out of the ground as the camera approaches (between zoom 14 and 15.8) — nice when flying into a town; off, they stand at full height right away. In the **quick video** the buildings are the ingredient **🏠 3D buildings** under “More” — preselected when the tour passes through a settlement. On aerial maps every building gets **its roof colour from the aerial image** (red tiles, grey flat roofs …); the walls look a little darker through the lighting. If a building consists of several parts (podium, tower), they all get the same colour. There are no roof shapes — but it is free to use, also in videos. Next to it you choose how the buildings look (since v0.9.886): **Coloured with facades** (default) draws windows and floors on the walls, high-rises get glass fronts, and on dark maps some windows are lit. **Coloured** leaves out the windows, **Single colour** shows plain blocks. On street maps the colours come from OpenStreetMap where someone has entered them; all other buildings get a matching tone. The facades are drawn and do not show the real building.

**✈ Flight in the air (since v0.9.782).** For drone, paragliding and gliding flights: under **Map → ✈ Flight in the
air** the line sits at its **real height above the ground**. Vertical drop lines (like a curtain) and a dark shadow on
the ground show the distance; the moving dot floats with a drop line below it. If the camera follows the track, it
aims at the point in the air — otherwise the flight would drift out at the top of the frame. Height above ground comes
from „height above take-off“ for DJI drones, otherwise from flight altitude minus terrain (IGC, GPX with elevation).
Requirements: **terrain (3D) on** and one of the **free maps** (not Mapbox), a single tour (not a journey with several
tours). If something is missing, the app tells you when you switch it on. Also applies to the rendered video.

**Since v0.9.792:** with “Flight in the air” the camera moves calmly — it smooths its path, keeps one viewing direction (the main direction of the flight) and does not turn with thermal circles; the glider circles in the picture, the landscape stays calm.

**Signs on the flight line (since v0.9.886):** highlights such as “Highest point” and photos you took during the flight hang up on the line. Places, summits, stations and signs you put on the map yourself stay on the ground. If you move a sign by hand, it stands on the ground afterwards too. “Highest point” shows your real flight altitude; the name of a summit only appears if you were within 40 m of its height. There is no “Steepest section” for flights.

**Colours by height, speed … in the air too (since v0.9.793):** the line in the air is coloured exactly like the line on the ground — **Track → Multiple track colours**: by distance, height, speed, gradient or a sensor, with hard colour changes or a smooth gradient, plus **colour per day** and the stage colours. For a paraglider, „by height“ shows at a glance where the glider climbs in a thermal and where it glides. The plumb lines take the colour of their point. Every change to the colour stops shows at once, in the video too.

**IGC tracks go into the air by themselves (since v0.9.793):** load a paragliding, gliding or hang-gliding flight as an IGC file into a project and the app switches terrain and “Flight in the air” on by itself — nothing to set. If you switch it off, it stays off in that project. For DJI drone flights a hint points to the switch, because low camera flights often look better on the ground. The switch is under **Map → 3D on the map → Route**; it appears for flights (IGC, drone) and whenever it is on. 

**Drone flights are recognised (since 2026-11-10):** the subtitle file of a DJI drone (`.srt` next to the video), GPX and KML files from drone apps (AirData, Litchi, DroneLink, DroneDeploy, UgCS, DJI, Antigravity …) and DJI waypoint missions are filed in the archive with the mode of travel **Drone** — the import assistant suggests it too. Open such a flight in a project and the moving dot becomes a **3D drone** once by itself; a note tells you, **⌘Z** undoes it. If you then pick something else, it stays that way in this project. Flights from the Antigravity app get the 360° drone straight away. The video assistant also keeps the drone as the moving dot for a drone flight, whichever style you pick (unless you switch the dot off). A hike on which you also flew (“Hike with drone”) stays a hike.

**Moving dot by activity (since 2026-10-19):** In the track editor, under the moving dot, switch on **“Symbol by activity (from the logbook)”**. The dot then shows what the logbook detected at that spot: **car** for a drive (the **motorbike** if the tour is filed as a motorbike tour in the archive), **boat** on a ferry (the ferry with the vehicle look “Symbol”), **hiker** for hikes and walks, **bicycle**, **runner** and **kayak** for water sports. Breaks and overnight stops keep the symbol before them. At each change the dot shrinks briefly and grows again; the line stays one line. Sections that would be on screen for less than a second (the minute from the car park to the viewpoint) keep the previous symbol so the dot doesn't flicker — the hint below the switch says which symbols are left out for that reason; a longer video shows them. This applies in the preview, while scrubbing, in the video and to the dot in the air. A planned stage's vehicle, your own image and “Show moving dot” off still take precedence. Without a logbook (tour not in the archive, no timestamps, several tours in a row) the switch is grey, with the reason next to it.

**Moving dot in the air (since v0.9.794):** the dot flying along at flight height looks exactly like your moving dot on the ground — ball, arrow, symbol (e.g. paraglider), vehicle or own image, with colour and size, and it turns with the direction of flight. Change the moving dot and you see it at once, in the preview and in the video.

**Moving dot behind terrain (since 29.10.2026):** when the tour runs behind a slope or ridge, the terrain hides the line — and now the moving dot too: it fades out softly there and reappears behind it. In the track editor under the moving dot, **“Behind terrain”** sets what happens: **Hide** (default), **Show through** (the dot shimmers through the mountain; **“Opacity when showing through”** sets how strongly, default 40 %) or **Always on top** (the dot always stays visible, as up to 0.9.846). This applies in the preview, when scrubbing and in the video, on the ground and in the air. Signs use the same, now more precise check for a mountain in front of them.

**The camera avoids terrain folds (since 29.10.2026):** with automatic camera moves — quick video, video assistant, camera “Camera flight” or “Start → finish”, **New camera flight** and “Camera follows track” without your own keyframes — GPS Studio works out before playing and rendering where the moving dot or the line just behind it would disappear behind a fold. There the camera gently looks down more steeply beforehand (at most 20°, about 3 s in and out) so it isn't noticeable. If that is not enough, the spot stays hidden — the camera makes no wild jumps. **Your own keyframes are never changed:** as soon as you edit a generated move, it counts as yours and the avoidance is off there. Older projects get it with **New camera flight**.

**🌈 HDR (since v0.9.779).** Under **Video settings → Colour space** choose **SDR** (default), **HDR · HLG** (recommended) or **HDR · PQ (HDR10)**. You need HDR when the video goes into an HDR timeline (Final Cut, DaVinci, YouTube with HDR footage from your camera) — a normal video looks grey and flat there. The map is converted cleanly to the HDR colour space (BT.2020, white at 203 nits as the standard says, 10 bit). HLG also looks good on normal screens; PQ is for pure HDR projects. The video becomes HEVC (or ProRes if you chose ProRes in “Quality & export”). With an alpha background there is no HDR.

**🎵 Music and sound (since v0.9.778).** In the section **“🎵 Music and sound”** you put music under the video: **“On the way”** is the app's own piece (40 s, loops seamlessly, free for YouTube and the like), plus five more in other styles: **Expanse** (calm, cinematic), **Summit push** (driving), **Break** (lo-fi, relaxed), **Ridge** (epic), **Hiking song** (folk with guitar); with **…** you use your own music (MP3, M4A, WAV, FLAC …; you need the rights yourself). Plus **volume**, **fade in** and **fade out** (seconds) and **📷 Click at every photo stop** with its own **sound** (DSLR, mirrorless, film camera with winder, rangefinder, phone, instant camera, pop, wood, little bell, whoosh + click, simple — or your own sound from a file via **…**, **▶** plays it) and volume — the click comes when the photo has arrived. In the timeline the **“Sound”** lane shows the music (the slopes are fade in and out — drag them to change), the clicks and the sound of the clips; double-click opens the settings. While playing you already hear everything in the preview; **🔊** next to the time mutes the preview. In the finished video the sound is a normal audio track (AAC).

![Section “Music and sound”.](img/handbuch/animator-ton-en.jpg)


**Timeline with pictures (since v0.9.778).** The track lane shows the tour's **elevation profile** small (during holds it stands still, like the dot in the video); in a trip every tour tile has its own profile. In the signs lane the bars show **name and time** and their **photo** — or ▶ for a clip, the pill's icon for highlights and logbook. Opened, signs that do not overlap in time share a row, so the lane stays short; if they overlap, the next one goes to the next row. The bar of a **photo stop** starts when its photo pin appears on the map (shortly before the halt) and runs to the end of the video — that is how long the pin stands in the preview. The bar shows the phases: pale = pin only, medium = approach and departure, strong with thumbnail = **photo large**. Drag the borders to make approach, photo time and departure longer or shorter (the line below shows the value). Drag the **left edge** to make the pin appear earlier or later (in the sign: “Pin before (s)”, default 2.5 s before the approach). **⌘+ / ⌘−** zoom the timeline, **⌘0** shows everything again (Windows: Ctrl). Drag the **grip on the top edge** of the timeline up or down — the lanes get taller or lower (double-click: default). The timeline never takes more than 60 % of the preview area — in a small window the map stays visible. **Only what you need (since 26.10.2026):** if there is not enough room, the timeline temporarily folds away what you are not working on — first the camera detail lanes (the cluster row keeps showing all keyframes), then sound, overlays, signs. The group you opened last stays open; a click on a folded group (or ▸ on the cluster) brings it back. Nothing of this is remembered — with a bigger window everything opens again by itself. If the open group itself has more rows than there is room for (say 50 signs), **it scrolls on its own** — mouse wheel or two fingers on the trackpad; its header row stays on top. **Delete:** click a bar (sign, photo, photo stop, overlay) and press **Delete/⌫** — it is gone (for an overlay with several time ranges only the clicked one); ⌘Z brings it back. A click outside the timeline clears the selection.

**🗺 Overview map in the video (since v0.9.778).** **Overlays → ＋ New overlay → Overview map** puts the whole route small into the picture, the travelled part in the line colour, a dot shows where you are. It is a normal overlay: move it, size (width/height in %), style, when it is visible. Unlike the “view only” overview at the bottom right of the preview, this one is **in the video**.

Works only when no slider/input currently has focus. If you've just adjusted a slider and the arrow keys don't respond → click the map once.

**Deleting a keyframe** works in 4 ways:
1. **Detail editor** → the "🗑 Delete this keyframe" button at the bottom
2. **Right-click** on the 🎥 marker in the bar or the map pin
3. The <kbd>Del</kbd>/<kbd>Backspace</kbd> key with a keyframe selected
4. The "🗑 Clear all" button (removes ALL → back to classic behavior)

**Timeline anchor (since v0.8.11):** The keyframes hang on a **position on the entire timeline** (animation + hold), in the range 0..100 %. With e.g. 12 s animation + 5 s hold, the track end sits at ~70.6 % — keyframes before it move with the track, keyframes after it move only the camera (the track endpoint stands still).

That's how "zoom out to the whole route at the end" works, for instance: a keyframe at the start zooms to the starting point, a keyframe at the track end zooms back to normal, a keyframe far back in the hold phase zooms out to the whole route → a cinematic outro.

**Fallback to classic behavior:** If no keyframes are set, everything runs in classic mode — static pitch (from the sidebar slider) + a linear bearing sweep (from the rotation slider). As soon as you set the first keyframe, the two sidebar sliders get a yellow note "⏱ Controlled by timeline keyframes" and become visually secondary. "🗑 Clear all" makes them the primary control again.

### World rotation — the Earth spins on the way to the track (since v0.9.136) ⭐

If you want to show **the whole globe** at the start and have it spin one or more times as you zoom into the track, that now runs — exactly like on the **Insta360** — directly via the **longitude** of the map position. There's no separate "world rotation" track anymore; the rotation is baked into the longitude value itself.

**How it works:** Each keyframe has two new fields in the editor, **Lon** (longitude) and **Lat** (latitude) — a slider plus a click-editable number field, just like pitch/rotation/zoom. The longitude is **unwrapped**: values above ±180° mean full Earth rotations on the way from the previous keyframe.

- Longitude `10` and at the next KF `370` → the Earth spins **once completely** and lands back at longitude 10.
- `10` → `730` → **two full rotations**, then landing at 10.
- `10` → `380` → one rotation **plus** 10° eastward.

**Workflow for "the Earth spins, then zoom in":**

1. **KF1 at the start** (anchor 0): zoom to ~0 (globe visible), pitch=0. Optionally the **Center world** button for sensible defaults.
2. **KF2 at the end** (anchor 1): zoom to e.g. 14 (track detail), and set the **longitude** to the track's longitude **plus 360°** (one rotation) or **+720°** (two rotations).

The Earth spins evenly between the two KFs and ends up exactly at the track — the zoom/pan flight stays clean (no "wild flight"), because the full rotations are computed separately from the flight curve.

**When you drag the map, the value counts up automatically:** if you rotate the Earth with the mouse past the date line, the longitude doesn't snap back to −180° but keeps counting (181°, 182°, … 370°, …). Just make as many rotations as you want and then press the snapshot button — the value is taken over with all the rotations.

**Slider tricks:**
- **Click the Lon label** → type a number directly instead of dragging the slider
- Values **outside the slider range** (e.g. `1090` for 3 rotations) are also allowed
- The Lon label automatically shows the **rotation counter**: `370° (1↻)`, `730° (2↻)`
- Works the same for all other KF sliders (Pitch, Bearing, Zoom, Lat)

> **Note for old projects:** Projects from earlier versions with the old "world rotation" track still load, but the old rotation track is ignored. Set the rotation anew via the longitude if needed.

### Limit the render range — trim handles (since v0.9.41) ⭐
Sometimes you only want to render a **section of the track** instead of the whole route. Example: a 30 km tour, but you only want the mountain section as a video.

In the timeline bar you'll find **two sliders** with a gray handle — the left and right trim handles. Drag them inward to shorten the render range. The selected range is highlighted in light orange; the grayed-out areas remain on the left/right.

- **Left trim handle** = where the render track starts
- **Right trim handle** = where the render track stops
- **Keyframes outside** stay visible (dimmed), acting as a "run-up" setup: the camera interpolation runs through them, but the track marker itself only starts at the left handle
- **Drag values right on the marker** (since v0.9.512): click the small icon
  of a property (pitch, bearing, zoom, world position) — it gets highlighted in
  the sidebar. Then hold **Option** and drag: you change its **value** instead
  of moving the keyframe. Map and sidebar follow live, **Shift** fine-tunes.
  ⚠️ **Option + drag on the cluster icon 🎬 still duplicates** the whole
  keyframe. The "map" lane cannot be dragged — a map centre is moved on the map.
- **Keyframes stick to the route, not to the clock** (since v0.9.511): a
  keyframe you place at a particular bend triggers its camera move exactly
  there — even if you later move the handles or change the duration. It travels
  with the landscape, not with the second.
  ⚠️ Projects from older versions that used trimming will show their camera
  move at a different spot — set those keyframes once more.
- **Test run + render** play only the trimmed range (the render output length stays the same, though, because the animation duration is fixed)
- **Only the camera move over the finished route** (since v0.9.880): drag the **start flag** (below the bar) past the end of the ride **into the hold**. The video then starts there: the route is already fully drawn, and only your camera move in the hold plays, for example a pan or a circle over the whole loop. The dashed frame shows what goes into the video; the test run starts there too. The hold now goes up to **120 seconds**. Drag the flag back into the ride and everything is as before. The **end flag** works the same way (since v0.9.881): drag it into the hold and the video ends there. This lets you cut any piece out of the hold.

### Intro / Animation / Hold (since v0.9.59) ⭐
Three input fields in the "Time & size" block control how long your render video runs:

| Field | What happens |
|---|---|
| **Intro** | seconds BEFORE the track starts. The marker sits at the left trim handle, camera keyframes run → for setup shots (e.g. globe → route-start zoom) |
| **Animation** | seconds in which the track is traced |
| **Hold** | seconds AFTER the track ends. The marker sits at the right trim handle, camera keyframes run → for an outro (e.g. "zoom out to the whole route") |

The **timeline visualizes** this in three zones:
- 🔵 **Light-blue INTRO region** on the left (visible when intro > 0)
- ⚪ **Anim region** in the middle (between the trim handles)
- 🟠 **Orange HOLD region** on the right (visible when hold > 0)

Default values: Intro 0 / Animation 12 / Hold 5. So a 17-second output video in total.

### Show the track before the trim start (since v0.9.55) ⭐
When you render only part of the track, you can choose whether the **track line before it** stays visible (as a faint background line for orientation) or whether the line only starts at the left trim handle. A checkbox in the overlay settings modal ("🧭 Stats from the trim range" / "🧭 Show track before the trim start"). On by default.

### Live render preview
During the render you see the frame currently being produced in the preview window. If the combination of style and camera angle doesn't suit you: click **"⨯ Cancel"** — the half-finished file is deleted immediately and you can reconfigure without having waited 5 min for a render that turns out to be nothing.

### Preview = video (since v0.9.658) ⭐

![The preview plays the video exactly as it will be rendered — with signs and overlays.](img/handbuch/vorschau-abspielen-en.mp4)

Since v0.9.658 the finished video is literally the preview in high resolution: the same map, the same lines, dashes, signs, overlays and the same camera path, just drawn at the video's pixel density. What you see in the test run is what you get — line widths and sign sizes in the video are exactly as large **relative to the frame width** as in the preview. Tip: judge the preview at the window size you render with; a much wider window shows (and renders) the signs a little smaller in relation to the picture.

**When a map service fails (since v0.9.745):** if an aerial imagery service returns no tiles while rendering (server error), the app no longer waits for them on every frame: since v0.9.747 the app fills the spot with the matching part of the next coarser tile of the same aerial imagery (a little softer but the same colours — no pale patches, no flicker); only if that is missing too does the Sentinel satellite image show through. The tile is quietly retried once after 20 seconds. The progress then says e.g. "⚠️ Aerial imagery Spain is not responding – 12 tiles missing, rendering continues". So you know why something looks softer, and the render no longer stalls (before: up to 5 seconds of waiting per frame).

**No more black picture at the start (since v0.9.744):** until the first frame is rendered, the progress area shows the map image that was in the preview when you clicked "Render video" — dimmed, with the current step on top. Then the live image takes over.

**Loading ahead while rendering (since v0.9.746):** while the video is made frame by frame, a second, invisible "forerunner" runs a few seconds ahead of the camera path and already loads the map tiles for the next frames. Prewarming before the first frame is no longer needed. Measured with an empty tile cache (20 s portrait video): 164 instead of 314 seconds; with a filled cache about as fast as before. This applies to every video from the Animator, Travel route and Tour map.

**Prewarming tiles (faster since v0.9.742):** before the first frame the render loads the map tiles along the camera path — first coarsely across the whole video, then finer. It takes at most 45 seconds and shows its progress as "prewarming tiles 12 of 120". When you render the same place again most of it is already cached and it continues after a few seconds. Measured with an empty cache (20 s portrait video): prewarming 45 s instead of 104 s, whole render 185 s instead of 226 s.

With the swarm on 3D terrain, the lines now run just above the terrain in the preview too (no more flickering on ridges) — just like in the video. Since 12 Oct 2026 the height above ground depends on the zoom: from afar as before (up to 150 m), close up only a few metres — before, accompanying tours visibly floated next to the route in close views.

Since v0.9.752 every video, still image and the alpha export (transparent background) runs through this preview scene — there is no second, older render path any more. If a render stops, **Help → Report a problem** with the log helps to narrow it down.

### 📷 Photos on the map (since v0.9.74) ⭐

![Section “Signs and photos”: highlights, your own signs and photos along the route.](img/handbuch/animator-schilder-en.jpg)


Photos with GPS EXIF appear as small thumbnails at their capture position. Perfect for travel vlogs: the track runs along, and the photo points are visible as polaroids on the map.

**Workflow:**

1. **Choose a photo source:**
   - **"Choose folder"** → native folder picker. The app scans all photos in the folder (JPEG/HEIC/RAW).
   - **Drag & drop** into the "📷 Photos" panel (multiple files or a folder).
   - **"Take over from Geotagger"** — if you first ran the photos through the Geotagger module (with freshly written GPS tags), the list comes over with one click.

2. **What happens:** photos with GPS land as mini thumbnails on the map. Photos without GPS are skipped — you get a message "X of Y photos loaded, Z skipped".

3. **Set the size:** the **Size** slider (24–80 px) controls how large the thumbnails appear on the map. Takes effect instantly and live in the preview and the finished render.

4. The **"Show on map"** checkbox hides all pins without clearing the list — handy when you only want them for the Tour-Map and not in the Animator video.

5. **"🗑 Remove all"** clears the list for the current project completely.

**List in the sidebar:** shows each photo with a thumbnail + filename + coordinates. A click flies the map to the photo.

**Shared between Animator and Tour-Map:** The photo list lives at the project level. What you load in the Animator is instantly on the Tour-Map too (and vice versa). The size is separate per module — the video can have smaller pins than the print map.

**Persistence:** paths + GPS coordinates are stored in the project. On the next opening the thumbnails are regenerated automatically (disk cache, hence fast). If you moved or deleted a photo file in the meantime, it quietly drops out of the list — no crash.

**In the render:** photo pins appear **as soon as the animated marker reaches their position** (since v0.9.187 — before that they were accidentally visible from the first frame), and then stay until the end. The position is exactly the EXIF GPS position (even if it's not on the track, e.g. a summit photo next to the hiking trail).

---

### Copying keyframes (since v0.9.505)

Once a camera setting is the way you want it, you do not have to build it again:

* **Hold Alt/Option and drag** — the original stays where it is and a copy
  appears where you let go. While dragging, the marker has a dashed outline, so
  you can see it is copying rather than moving.
* **⌘C, then ⌘V** — click the keyframe, copy it, put the playhead where you want
  it and paste. Easier when you want to move it across half the timeline.

Drag the **large** marker and the whole keyframe comes along: pitch, bearing,
zoom and centre. Drag one of the **small** markers below it and only that single
property is copied — handy when only the zoom should match at a second spot.

If a keyframe with the same property is already at the target, it is replaced.
Two different values at the same spot are something the program could not play
back.

> **Not possible:** carrying keyframes over into a **different project**. They
> are tied to the track and to the position within it — on another route with a
> different length and shape that position simply does not exist.


**New colours and outline (after v0.9.781):** the app now uses the **„Trailframe“** colour concept: dark slate, **teal** for everything you operate (active tab, sliders, switches, focus), **coral** only for the one main action per module (in the Animator „⤓ Export video“ at the top right), font IBM Plex. Sliders show their filled part, checkboxes in the sidebars are switches, sections are collapsible cards, the module bar shows symbol and short name. New projects start with a **teal route with a dark outline** and with **„Show the whole route faintly“** switched on (30 %) — set the outline below the line width (**Outline**: width 0–6 px, 0 = off, and its own colour). Existing projects keep their colours.

**🚲 Vehicle instead of a dot (v0.9.782):** Besides ball and arrow the moving dot can now be a **hiker, runner, bicycle, car, motorbike, boat, train or plane** — a white symbol on a round badge in your line colour (on light line colours the symbol turns dark). The plane is a silhouette and turns with the direction of travel. With several tours you pick the symbol per tour. **New sign „Card“:** a warm-white card with a soft shadow and a small tip — calmer than the dark speech bubble. On light looks (Travel atlas, Minimal) the app uses the **GPS Studio logo in dark** so it stays visible.

**🎨 Looks (after v0.9.781):** At the top of the **Map** section there are four ready-made looks — **Natural** (aerial imagery, yellow-green line with dark outline), **Travel atlas** (paper map in warm tones, red line, handwritten titles), **Night map** (dark map, glowing line, numbers in Plex Mono) and **Minimal** (light, calm map, dark line). One click changes map, line, outline, glow, the dark gradients and font and colours of all overlays at once. Afterwards you can still change every control freely; **⌘Z** undoes the whole look in one step. „Night map“ and „Travel atlas“ are also in the map style list on their own — both free and cleared for video. Under **🎵 Music and sound** there are three new pieces (**Panorama**, **Diary**, **Pulse**, 40 s each, looped for longer videos) and two photo-stop sounds (**Soft with tone**, **Camera shutter**).

**🗺 Eight looks and the map editor (new after v0.9.784):** Under **Look** there are now eight tiles in two rows — Natural, Travel atlas, Night map and Minimal are joined by **Treasure map** (parchment, brown ink, dashed borders, strong relief), **Topo** (like a hiking map: blue water, green forest, roads with casing, relief), **Sea chart** (sandy land, sea in depth bands, dark coast) and **Pastel** (light and friendly). Each tile shows a small picture in the look's colours. The map looks colour every map role on its own (land, water, rivers, forest, parks, buildings, minor/main roads, motorway, rail, borders, labels) and can show mountains in relief (hillshade from free terrain data), draw the coastline or show sea depths in bands; a glow along the roads can be switched on in the editor. **Design your own:** a click on the **✎** on the chosen tile opens the **map editor** on the right — colour fields for every role, dashed or solid borders, label style (regular, bold, italic like an atlas), capitals, labels on/off, coastline, relief with shadow, light and accent colour and strength, glow and sea depths. If the editor stays open while you pick another look on the left, it shows that look's colours straight away. **Aerial look, map look and starry sky** live here in the editor too — in the Map section on the left the button **“Map look and stars …”** opens it (also for maps without a look, then with the look settings only). You see every change in the preview right away, the video shows exactly the same; ⌘Z undoes one editing round. **“Save as my own look …”** puts your look under **“Your looks”** — in every project; an ✕ on hover deletes it (projects using it keep their copy). **“As a file …”** saves it as `.rzlook` to pass on, **“Import a look …”** reads such a file. The project always carries its look — in the `.rzproj` too. The aerial image (Natural) has no colours per role; there you set brightness, saturation and contrast under “Aerial look”. Older projects with Travel atlas or Night map keep their previous map until you pick the look again.

**🗺 Choosing and setting up the map (since 2026-10-08):** on the left there are only tiles now: the eight looks and, as the ninth, **“All maps”**. A click opens the list of all maps with small previews on the right, in three groups: **🛰 Aerial** (free, MapTiler Satellite, MapTiler Satellite + labels, Mapbox Satellite, Mapbox Satellite + streets) · **🗺 Maps** (OpenStreetMap, OpenTopoMap, CyclOSM, Humanitarian, “No map”) · **🔑 With your own key** (MapTiler and Mapbox maps; without a key they say “key missing”). A chosen map then shows on the tile; an aerial image marks the **Natural** tile, which shows at the bottom of its picture which aerial source is running. Everything else you set **on the right in the editor**, which the **✎** on the marked tile opens — and closes again with a second click (it lights up while open). Depending on the map the right side shows: for a look its colours, for Natural **“Aerial imagery from …”** (free, MapTiler, Mapbox) and the aerial look, for another map its map look — and always **3D terrain with exaggeration, 3D buildings, “Show on the map”** (places, roads, POIs, transit, borders) and the **starry sky**. **“Save as my own look …”** stores terrain, exaggeration, 3D buildings and the map elements too; picking your look later sets them again (the built-in looks leave these values alone). Liberty, Bright, Positron, Night map and Travel atlas are no longer in the list — the looks cover them; projects using them keep drawing as before. The top of the right column always says which section on the left the window belongs to (🗺️ Map, 🧭 Tracks, 🚩 Signs and photos, 📊 Overlays). **Multiple track colours** now exist **for every tour on its own**, in the track editor on the right (✎ on its entry in the tour list): colour by distance, elevation, speed or gradient, hard or as a gradient, stops with value and colour; “Auto (min → max)” spans green → yellow → red over the whole tour. It works in the chain (one after another), in the swarm (at the same time), with “Show whole” and in the video. For track 1 you also get all of the track's data series there (heart rate, power …) and the **colour per stage**.

**Signs in the look (since v0.9.782):** If the project has simple text or photo signs, the app asks after you click a look whether it should adapt them — *Travel atlas*: text as „card“, photos as instant photo; *Night map*: pill; *Minimal*: plain; *Natural*: speech bubble. Only the basic style changes; highlight signs, banners and signposts stay, every sign stays editable on its own, ⌘Z undoes it.

## 3c · Merging several tours into one video 🧭 (since v0.9.539)

**Several days become one story.** Select several tours in the **archive**
(⌘-click, shift for a range) and click **“🧭 Merge into one video …”** on the right.

In the dialog:

- **Order** — every tour has a handle **⠿** on the left to drag it up or down.
  The default is by date, which is usually already right.
- **Transition** between the tours:
  - **Cinematic flight** — the camera flies across, the connection stays
    **invisible** (default)
  - **Straight line** — the connection is **shown**
  - **Follow roads** — the **real journey** is computed and shown (needs the
    Mapbox token)
  - **Hard cut** — it continues straight away, without a transition
- **Duration** per transition and a **name** for the whole thing.

The result is **a perfectly normal GPX file** — each tour becomes a *stage* —
which is added to the archive and opened in the animator right away. Because it
is a normal track, everything works as usual: keyframes, signs, timeline, trim,
photos, Data Animator.

**Colour per stage (since v0.9.720):** in the Animator, the “Tracks” section lists one line per
stage below the merged track, each with a colour field. The colour applies in preview and video
from the first second; every pick is one ⌘Z step. The colour on the track itself is used for
stages you have not given a colour of their own.

**Where do they live?** In the archive sidebar under **🧭 Merged**. They
deliberately do **not** sit among your normal tours and do **not** count in the
statistics — otherwise the kilometres of the source tours would appear twice.

**What the video shows:** distance and time are the **sum of your tours** — the
transition does not count. During an invisible transition only the camera
moves: no marker, no growing line, the numbers stand still.

**Stage values:** the overlay fields now also offer **Stage** (name),
**Stage no.** (2 / 4), **In this stage** (distance) and **Time in this stage**.
The stage value runs on the left while the total keeps counting on the right.
Each stage can also have **its own colour**.

Since 26.09.2026 this also works for **several tours in a row** (trip, "All in the Animator"): each tour is a stage, and **Date & time** show the clock of that tour.

> **By the way:** a single GPX with several stages (multiple `<trk>` or
> `<trkseg>`, e.g. a multi-day tour in one file) is now drawn correctly too —
> no more line running across the map between stages.

## 4 · Module: Travel Route — the journey there as a video 🛣️ (since v0.9.205)

![Travel route: the stops of your journey as a video.](img/handbuch/reiseroute-en.jpg)


> **Hidden since 2026-10-08:** the Travel route no longer appears in the module bar. Planned legs (flight, ferry, car,
> round trip) are now created as a **stage in the Animator** (Tracks → “＋ Create stage”). Old Travel route projects still
> open from the archive as before.

### What it does
Animates the **journey** to a tour: you enter a start and destination, from which a route is calculated and animated like a track — e.g. as an intro before the actual hiking video. The loaded GPX (the hike) is shown as a **ghost** in the background.

Travel Route is a **full-fledged clone of the Animator**: everything that works there (map style, keyframes, signs, render options) works here just the same — only, instead of a GPX, the calculated route is animated. Its own settings and its own signs (independent of the Animator).

### Workflow
1. **Load a GPX** (the hike) — as usual via the GPX bar. In the Travel Route tab it appears automatically as a **ghost** (faint line).
2. The **"🛫 Route / journey"** area: choose a **style** — **🛣️ Follow the road** (road route via OpenStreetMap services, no token needed) or **✈️ Flight path (great circle)** (the shortest path on the globe, like real flights — it bows poleward on the map).
3. Enter **stations** — **start, any number of waypoints, and destination**. Type each station as an **address/place** (e.g. "Dresden Hauptbahnhof"), set it via **📍 click on the map**, or as `lat,lon`. **"➕ Waypoint"** inserts a station before the destination; **✕** removes one. With **"📍 Click mode"** you simply click the stations **one after another on the map** — each click appears as a new station in the list (Esc ends it). Handy when the real route (e.g. a ferry) doesn't follow the direct path.
4. For "Follow the road": **mode of travel** (car/foot/bike) + a **detail level** slider (fine → coarse). Coarse makes a deliberately **flowing, simplified** line that loosely follows the route (not as fine-grained as a real hike). The animation always stays smooth.
5. **"Calculate route"** → the route is loaded as an animated track, the hike remains as a ghost behind it. Distance + travel time are shown below the button.
6. Continue as in the Animator: test run, camera, signs, **render video**.

> **The detail level takes effect only at the next "Calculate route"** — move the slider, then recalculate.

> **Without Mapbox (since 07.09.2026):** "Follow the road" calculates via free OpenStreetMap services: car via OSRM (any length), foot and bike via Valhalla (up to 100 km or 150 km per route; beyond that the app switches to the OSRM road network). A Mapbox token is now only a fallback if the free services do not answer. The same applies in the Inspector to "snap to paths" and "Route A→B (follow roads)".

> **Check place names (since 07.09.2026):** the place search asks Photon first (OpenStreetMap, no token) and understands local-language names such as "Teneriffa" or "Kapstadt"; before, Mapbox returned a Teneriffe in Australia for that, and the flight from Berlin went once around the world. A typo still finds some place ("berin" → Berin in Hungary) — the **✓ line below the field** always shows what was found. If it is wrong: add to the name ("Berlin, Germany") or set it with 📍 on the map. A waypoint that is already resolved pulls the search for the next stations towards nearby matches.

**Mode of travel per leg (since v0.9.782).** Under each station there is „↓ then by …“ — **car, bicycle, on foot, train, boat or plane**. A trip like *car to the harbour → ferry across the lake → on foot to the summit* becomes one route: car, bike and on foot follow the road, train, boat and plane take the shortest way (great circle). In playback and in the video the moving dot changes its symbol accordingly — the car drives, the boat crosses the lake, the plane turns in flight direction. „as set above“ uses the style and mode from above.

### Reordering and checking stops (since v0.9.538)

**Change the order:** every stop has a handle **⠿** on the left — drag it up or
down in the list. Start and destination follow from the order, so they move
along (topmost is the start, bottom one the destination).

**Check a place:** type an address and press **Enter** — the address is looked
up and the map flies there, with the match shown below the field. You spot a
typo right away instead of after “Compute route”. “47.05, 13.59” flies straight
there without a lookup.

### Configure the GPX ghost
The **"👻 GPX ghost"** area: show on/off, **color**, **opacity**, **line width**, **dashed**. Takes effect live in the preview and in the rendered video. (In the Travel Route module the stats overlays are hidden for this.)

### What gets saved
All stations (start, waypoints, destination), style, detail level, profile **and the last calculated route** are stored in the project — after a restart everything is back (the route appears without recalculating).

### Mapbox token — only a fallback
Since 07.09.2026 road routes are computed with free OpenStreetMap services (see "Without Mapbox" above). A Mapbox token (the same as for the map) only steps in if those services do not answer. The flight path (great circle) needs no service at all.

## 5 · Module: Tour-Map — static map PNG

![Tour-Map: the tour as a still image.](img/handbuch/tourmap-en.jpg)


### What it does
Like the Animator, but **a single image instead of a video**. Output: a PNG in any resolution. Use it for: YouTube thumbnails, Instagram posts, blog covers, Komoot gallery images.

**Formats for social media (since 25.09.2026):** below the resolutions there is a second row **Insta 1:1** (1080×1080), **Insta 4:5** (1080×1350) and **Story 9:16** (1080×1920). **"Open as Tour-Map"** in the Animator takes over map style and bearing and fits the same area into the Tour-Map format; the bearing slider shows the same value as the map.

The Tour-Map is **the same interface as the Animator** — just in **still-image mode**: everything that only makes sense for a moving video (timeline, keyframes, live stats, trim, camera flight, FPS/duration) is hidden. What you see on the map is **exactly** the rendered PNG (WYSIWYG).

**Vehicle at the finish (since v0.9.886):** a vehicle or figure now stands at the end of the tour, and the start gets a plain dot. On a round trip, where start and finish coincide, you only see the vehicle. Older Tour Maps with a vehicle therefore look a little different the next time you open them. Ball, glowing dot, arrow and your own picture stay where they were.

### Workflow
1. **Load a GPX** (same way as the Animator)
2. **Choose a format**: YouTube 16:9 (1920×1080) · 4K · Shorts 9:16 (1080×1920) · Instagram 1:1 (1080×1080) · or custom
3. **Style + camera** as in the Animator — map style, line look, tilt, zoom level, signs/photos
4. **Fine-tune the framing** with the camera controls (see below) or directly with pan/zoom on the map
5. **"🗺 Render map as PNG"** → save dialog → the PNG is ready in about 10 seconds

**Compositions (since 07.09.2026):** if you open a swarm or journey project in the Tour Map, it shows all tours in their colours, fits the framing to all of them, and the PNG contains them; with a swarm the totals box counts all tours together.

Since 07.09.2026 the PNG, like the video, is made from the preview itself (see "Preview = video"): the same map, the same labels, signs, pins and the source line, just at the chosen image size. What the preview shows relative to its width, the image shows too.

### Still-image camera controls (since v0.9.310)
In the **Camera** section there are three controls that only appear in still-image mode — all take effect **instantly, live in the preview**:
- **Orientation** (−180…180°) — rotates the map (which compass direction is up)
- **Padding** (0–30 %) — how much air stays between the track and the image edge
- **Start/destination markers** (On/Off) — two points: **start white** with a track-colored border, **destination in the track color** with a white border

Plus, as in the Animator: **tilt** (pitch) and **zoom level**. The **"Image settings"** section now only contains the resolution.

### Result view
After the render: a large preview image, "Show in Finder", "Copy path", "New map".

### Choose a map style — including OpenStreetMap (since v0.9.406) ⭐
In the **map style** dropdown, the Tour-Map module offers, in addition to the Mapbox styles (Satellite, Streets …), four **OpenStreetMap styles** to choose from: **OSM Standard, OpenTopoMap, CyclOSM, Humanitarian** — and that's **even if you have a Mapbox token stored**. If you pick an OSM style, the preview shows it immediately. *(OSM styles need no token.)*

> **An interactive map for the web?** The Tour-Map produces a **still image (PNG)**. If you need a **zoomable/pannable map for your blog**, use the dedicated **"🌐 Web Map"** module (since v0.9.422) — see [section 5c](#5c-modul-web-karte).

---

## 5c · Module: Web Map 🌐 — interactive map for your blog (since v0.9.422) ⭐

![Web Map: the tour as an interactive map for your blog.](img/handbuch/webkarte-en.jpg)


### What it does
A dedicated, deliberately **lean** tab for **interactive maps for the web/blog** — completely separate from the Tour-Map. The track is drawn automatically from the loaded GPX, and you add **text labels directly onto the map**. The result is a light, standalone HTML file (~40 KB) with a token-free OpenStreetMap map — to zoom and pan in the browser, like the embedded maps in Reisezoom blog posts. The preview in the app is **exactly** the export.

*(If instead you want a high-quality still image with satellite/3D/signs/photos, use the [Tour-Map](#5--modul-tour-map).)*

### Workflow
1. **Load a GPX** (the global GPX bar at the top). The track appears immediately and is fitted.
2. Set the **track color/width**, the **map style** and the **source credit** on the left — the credit sits small in the **bottom-right corner** (default) or as a **thin bar across the full width**, the same in preview and export.
3. **Add labels:** click **"＋ Add label"** → tap on the map. In the **label list** below, you set the **text, color and size** for each entry and delete it with 🗑. On the map each label can be **dragged** (moved); clicking it jumps to the matching row in the list. The text color (light/dark) is chosen automatically to match the selected color. **Since v0.9.870** every label also has a **link** field (e.g. to your page about a sight): with a link, the label is clickable in the exported map and opens the page just like the track links (in the same window or a new tab, depending on the setting under “Links to your pages”).
4. Optionally enable the **GDPR button** (see below).
5. **"Export as HTML"** — at the top right of the header (like „Export video“ in the Animator) or at the very bottom of the sidebar → a window with the output options.

### Multiple tracks (since v0.9.432) ⭐
You can show several GPX tracks on **one** map — e.g. multiple stages of a tour or the outbound and return legs. The **first track comes from the loaded GPX** (global GPX bar). Add more in the sidebar section **"More tracks"** via **"＋ Add track"** and pick a GPX per file. For each track you set **name, colour, width** and **start/finish pins**; remove it again with 🗑. The map automatically fits to **all** tracks together, and the preview is, as always, **exactly** the export. **Since v0.9.870:** the button **“All tracks in the track colour”** below the list gives all additional tracks the track colour from above — handy when lines of the base map (e.g. borders) would otherwise look like tracks.

### Clickable tracks — link to your page (new)
Under **"Links to your pages"** you give the loaded track a **name** and a **link** (e.g. `https://my-site.com/mosel-day-1.html`); every further track has a link field in its row too. In the exported map, **hovering** a track with a link shows its name and highlights it. A **click shows a label** with the name and **"To the tour →"** — like at the pins; only this link opens the page. If you'd rather jump straight there, set **"Clicking a track"** to **"opens the link straight away"**. Under **"The link opens"** you choose where: **in the same window** (default: the page you embedded the map in switches to the tour page) or **in a new tab**. Normal web addresses, `mailto:` and relative addresses such as `tour.html` are allowed. Tracks without a link stay as before.

**Adding many tours at once:** in the "Add tours from the archive" window, **"All"** ticks every tour in the list (after search, collection, year, type and length filters), **"None"** removes all ticks. **Range:** click the first tour, **shift-click** the last. **Ctrl+A** (Mac: **⌘A**) selects all — in the search field only while it is empty. The list shows up to 5000 results. This applies wherever tours are picked from the archive (web map, animator, projects).

### GDPR button (optional)
With the **"GDPR consent button"** checkbox the map gets a preceding consent layer — the external map tiles (and thus the IP transfer to OpenStreetMap) are **loaded only after a click**. The consent text and button label are freely editable and pre-filled sensibly. Behind the text lies a **blurred preview image of your map**, which is **embedded firmly in the HTML** (no external loading) — so the gate doesn't look empty and is still GDPR-compliant. *(Exporting with active consent takes a few seconds longer, because the map is rendered once for it.)*

### Leaflet source (since v0.9.430)
In the export area you choose **where the embedded map loads Leaflet from**:
- **CDN (unpkg)** — default, smallest file; Leaflet comes from the public CDN (with the GDPR button active, only after "Load map").
- **Self-hosted (URL)** — you provide a base URL (e.g. `https://yourblog.com/leaflet/`); the HTML loads `leaflet.css` + `leaflet.js` from there. You put the two files on your server yourself.
- **Embed in HTML** — Leaflet is written completely into the file: **no external fetch** (GDPR-clean, works offline), the file grows by ~160 KB.

### After the export
- **▶ Open in browser** — shows the map immediately in the default browser. *(Double-clicking the file only opens an editor on some systems — so use this button.)*
- **Copy snippet (no upload):** a ready-made **`<iframe>` snippet** for a WordPress **"Custom HTML" block**. The entire map is inside the snippet (`srcdoc`) — no separate file upload needed.
- **Show in Finder:** finds the `.html` on disk to upload to your own server.

**Deliberately minimal:** only track + text labels. No photos, no sign graphics, no 3D/overlay — this is the light "blog map" export.

---

## 5b · Module: Data Animator — measurements as a video 📊

![Data Animator: elevation, speed or heart rate as a video.](img/handbuch/datenanimator-en.jpg)


> **New in v0.9.437:** This module used to be called the **Elevation Animator** and could only do elevation. It now animates **any data series from your track** — hence the new name. Your existing projects keep working unchanged and still start with elevation.

### What it does
Builds a **video from your track in which a measurement curve builds up live** — a moving marker shows the current value and the distance. Ideal as an overlay in the edit (also with a **transparent background** via ProRes 4444 alpha).

### Choosing the data series (since v0.9.437) ⭐
At the very top of the sidebar you'll find **“Data series”**. That's where you pick what gets animated:
- **Always available:** **Elevation**, **Speed** and **Gradient** — the app derives these from the track itself.
- **From FIT/TCX files** (e.g. Garmin, Wahoo, Suunto): **heart rate**, **cadence**, **power**, **temperature** and other sensor values.

The list only offers **what your track actually contains**. Load a plain GPX file without sensor data and you're left with elevation/speed/gradient. The axis labels, marker and info bar adopt the name and unit automatically — with heart rate it reads “139 bpm” instead of “1240 m”.

Two displays are elevation-specific and only appear for the **Elevation** series: the mountain icon ⛰ and everything around **ascent/descent and gradient**. They'd be meaningless for heart rate or power, so they stay hidden.

### Two series at once (since v0.9.438) ⭐
Right below the first picker sits **“Second data series (right axis)”**. Pick something there and **two curves run at once** — the classic being **elevation on the left, heart rate on the right**.

The second series gets **its own axis on the right edge**, auto-scaled to its own value range. It's labelled in the second curve's line colour so it's obvious which axis belongs to which curve — colour and line width are set right next to it. The marker box shows both values stacked.

Separate axes are deliberate: elevation (m) and heart rate (bpm) share no common value range — on one axis, one of the two curves would collapse into a flat line. The second curve is drawn as a **line only** (no area or colour zones), because two filled areas on top of each other would be unreadable. With no second series, everything stays as before.

### Workflow
1. Load a GPX/FIT/TCX (the global GPX bar at the top). The preview plays immediately.
2. Pick the **data series** (default: elevation).
3. Set the look, info bar and points (see below). Everything runs **WYSIWYG** in the preview.
4. Use the **trim handles** under the curve to limit the animated range (optional).
5. **▶ Render video** — choose codec/alpha, progress runs along.

### Factual info bar (since v0.9.394) ⭐
Above the profile you show a **value bar** — toggle it on/off in the **"Info bar"** section and select it per field: **distance, elevation gain ↑/↓, Ø gradient, max. gradient (↑/↓), elevation (max/min/Ø)**. In addition, the **marker callout** shows the **current gradient** (e.g. "↗ +6.2 %" / "↘ −4.7 %") next to elevation and distance — can be turned off via "Show gradient % at the marker".

**The info bar shows the same numbers as the animator, tour map and archive.** Elevation gain ↑/↓, elevation max/min, speed max and Ø speed are calculated from all recorded points, not from the simplified curve. Speed max is the top speed: single GPS jumps are left out, a real sprint lasting several seconds counts. Ø speed is distance divided by moving time, so breaks don't count. The summit and low point signs (⛰ / ▼) carry the same elevation as “elevation max/min”. The curve itself stays simplified and smoothed and can therefore stay a little below a peak. If you trim the tour, the values of the selected part apply.

### Points along the route (since v0.9.394) ⭐
In the **"Points along the route"** section you place labeled markers into the profile — from four sources, individually toggleable:
- **Set yourself:** click **"Place a point on the profile"**, then click into the curve. Enter a name, choose a color, rename or delete it later.
  **Without the mouse (since 26.09.2026):** after "Place a point on the profile" an **"or at km"** field appears — type the kilometre, press Enter or "Set" (a comma works too).
- **From the photos:** the photos located in the project appear at their track position (name = filename).
- **GPX waypoints:** `<wpt>` POIs from the GPX file (e.g. from Komoot/Garmin) are taken over.
- **Auto markers:** the highest/lowest point as well as the steepest ascent and descent are detected and labeled automatically.

Each point **appears animated as soon as the line reaches it**. You can hide/show individual points from a source in the list via 👁. **Many points close together** (e.g. a long trip with hundreds of GPX waypoints): the labels move out of each other's way, but at most three rows — whatever finds no room then stays as a point without a label, so the curve stays visible. Your own points get a place first, then photos, GPX waypoints and auto markers. Your manual points + all settings are stored **per project**.

**Fully configurable axes (since v0.9.447):** Below the "Show axis labels" switch there is now a detail block. It lets you toggle the **X axis**, the **left Y axis** and the **right Y axis** (second data series) individually, pick the **font size** (8–60 px) and set **how many values** each axis labels (1–12). When an axis is off its margin drops to a minimum — the curve gets the free space. The main switch above still turns everything off at once.

**Colors (since v0.9.395):** In the "Look" section, alongside background and line color you now also choose the **grid color** (helper grid) and **label color** (axes, info bar, marker callout).

**Smoothing (since v0.9.400):** The **"Smoothing"** slider in the Look section (0–20) softens jagged profiles — helpful with tracks that have many GPS points and small elevation jumps. It applies a moving average over the elevation data; 0 = raw data, higher values = smoother. The smoothing takes effect WYSIWYG on line, area, the gradient fields of the info bar, the gradient at the marker and the point elevations — the same in preview, video render and HTML export. Elevation gain and elevation max/min in the info bar stay the values of the tour.

**Area under the line (since v0.9.402):** In the **"Area under the line"** section you set **whether** the area under the curve is filled, in which **fill color** and with what **opacity** (0–100 %).
Below that you can create **color zones by elevation:** with "**Add elevation**" you define an elevation (in meters) plus a color — **from this elevation up** the fill color changes. This creates the classic relief-map look (e.g. green in the valley, brown at mid-altitudes, white at the summit). Below the lowest zone the normal fill color applies. Via **color transition** you choose between a **soft gradient** (the colors blend into each other) and **hard bands** (the color jumps at each elevation). Without zones, the fill color is simply used for the whole area.

**Create elevation steps automatically (since v0.9.403):** Instead of setting each zone by hand, you enter a number at **"Number of steps"** (e.g. 4) and click **"Create steps"** — the elevation range of your track is then automatically divided into that many equal-sized steps and given a terrain color ramp (green → brown → white). You can edit the generated steps as normal afterwards (change elevation/color, delete, add).

**Elevation steps for background and line (since v0.9.403):** The same elevation color zones are additionally available in the **"Background elevation steps"** and **"Line elevation steps"** sections. With them you color the **background** or the **elevation line** by altitude — each with the same generator, zone editor and soft/hard toggle. The base color is the respective base color from the Look section ("Background" or "Line color").

**Point & info box separated (since v0.9.405):** In the "Marker" section there are two independent switches: **"Show point (draws the line)"** controls the moving point at the tip of the animation, **"Show info box"** controls the info box beside it. That way you can, for example, turn the info box off entirely and still keep the point (or vice versa). The point color and point size above apply to the point.

**Background only in the chart (since v0.9.404):** In the "Background elevation steps" section there's the **"Only in the chart area (inside the axes)"** checkbox. When active, the elevation color gradient of the background is drawn only **inside the axis frame** (exactly where the elevation line and the area sit) — the border all around keeps the normal background color. Without the checkmark, the gradient colors the whole image as before.

**Configure the marker (since v0.9.396):** The dedicated **"Marker"** section makes the moving point and its info box fully customizable: **point color + size**; for the box **background color + opacity, border color + border thickness, font size**; and which values it contains — **⛰ symbol, elevation, gradient (%), distance** each individually toggleable (the box adjusts its size automatically).

**Undo:** **⌘Z / Ctrl+Z** undoes **everything** in the Data Animator — look, colors, info-bar fields, waypoints and source switches (one press per step).

**Attribution link (since v0.9.513):** Above the export button sits the
checkbox **"Embed 'created with Reisezoom GPS Studio' link"** — just like in
the web map. When it is on (the default), a small link to the web version
appears in the bottom right of the graphic. Its wording follows the language
you have set. Take the tick out if you need the export without it.

**Export as HTML (blog/web, since v0.9.397):** Below the video render button sits **"Export as HTML"**. This produces a **self-running `.html` file** — the same animation as in the video, but it runs **completely in the browser** (pure HTML, no video), with an auto-loop and a **"↻" replay button**. Ideal for a blog post. After the export a **window opens in the center of the screen** with these options:
- **▶ Open in browser** — shows the finished animation immediately in the default browser. *(Double-clicking the file in Finder only starts an editor on some systems — then you only see source code; so use this button.)*
- **Copy snippet (no upload):** a ready-made **`<iframe>` snippet** — paste into a WordPress **"Custom HTML" block**. The entire animation is inside the snippet (`srcdoc`), cleanly isolated from the theme.
- **Show in Finder:** finds the `.html` on disk; upload it to your server and embed it via `<iframe src="…">`.
No WordPress plugin needed; no Mapbox/CDN — the file runs on its own.

**Settings are kept (since v0.9.399):** colors, marker settings, resolution, duration, etc. are **stored per project** and restored on the next opening.

---

## 6 · Module: Geotagger — tag photos with GPS

![The Geotagger: photos get their location from the track.](img/handbuch/geotagger-en.jpg)


> **The Geotagger comes in two variants:**
> 1. **In GPS Studio** (this module) — together with Animator, Tour-Map & Co.
>    You need **no Mapbox token** for it: without a token the app shows an
>    OpenStreetMap map and geotagging works in full.
> 2. **As a web tool in the browser** — tags **JPEG** photos entirely locally (nothing is uploaded), no installation. For RAW/HEIC/video you need the desktop app.
>
> Both use the same logic. The following workflow steps apply to the desktop variant.
>
> *The former standalone app "Reisezoom Geotagger" has not been built since
> 15 August 2026 — its only advantage was doing without a Mapbox token, and the
> full app has not needed one for a long time.*

### What it does
Reads the capture time from the EXIF data of each photo and finds the matching track point in the GPX track. Writes the GPS coordinates as an EXIF tag into the photo. **Works with JPG, RAW (CR3/NEF/ARW/RAF/RW2/ORF/DNG/PEF/RWL/SRW/HEIC) and video (MP4/MOV/INSV)** (web tool: JPG only).

### Workflow
1. **Load a GPX** — the map shows the track
2. **Select photos** — either "📁 Choose photos", "📁 Load a whole folder", or drag & drop
   **Windows:** dragging from Explorer doesn’t work there (Windows would otherwise ask “Choose an app …”). Use “Choose photos” or “Load a whole folder” — or simply click the area “Your photos go here” (since v0.9.789).
3. **Photo tiles** appear in the middle with thumbnails. Markers on the map show where each photo was assigned based on capture time. **Dragging in more photos or picking them via "Choose photos …" adds to the list** (duplicates are skipped). **Loading a different folder** asks whether it should **replace** the current photos (default) or be **added**; the question mentions changes to the current photos that have not been written yet. To clear it, use **"🗑 Remove all"**.
4. **Check the offset** (see "Time zones" below) — usually it fits right away
5. **"Write GPS into photos"** → **choose a target folder** → the fully tagged **copies** land there, your **originals stay untouched** → done, the folder opens

### RAW+JPG as a pair, description for Lightroom (since v0.9.792)

- **RAW+JPG as a pair** (tick box on the left below the photo buttons, on by default): if a RAW file and a JPEG with the
  same name sit side by side (`P1000123.RW2` + `P1000123.JPG`), the list shows only the JPEG with the badge **RAW+JPG**.
  Location, time and every field you enter on the JPEG are written to **both** files. Untick the JPEG = both stay
  untouched. Box off = every file on its own as before.
- **Description, title, keywords, author, copyright** go to EXIF, IPTC **and** XMP — so Lightroom, ACDSee, Apple Photos
  and others show them.
- **RAW files** additionally get a sidecar file `NAME.xmp` with GPS and fields: Lightroom reads a RAW file's data from
  that file. If it already exists (e.g. with your Lightroom settings), it is only added to.

### Several tracks at once — the archive finds them (since v0.9.686)

Shooting with a camera without GPS often ends with 2000 photos and a dozen tracks.
You no longer run the geotagger once per track:

1. **Load a folder of photos** ("📁 Load whole folder"). GPX files next to the photos
   are taken **into the archive** and you are told so. They count as **provided**.
2. The **archive** compares the capture times with **all** tours it knows and shows a
   **confirmation list**: a checkbox per tour, the number of photos falling on it, and
   how many photos fit **no** tour (those stay untouched). What you brought yourself
   is marked "provided". Missing a tour? **"From the archive …"** adds it via the usual
   picker.
3. **"Use tracks"** — all chosen tracks lie on the map in their own colour, the sidebar
   lists them with their photo count. Every photo lands on the track whose time window
   fits; time zone, camera offsets and writing work as before, per photo against its
   track.

If a photo fits **two** tracks (logger and phone ran in parallel), the nearer point
wins, provided tracks first. The photo then carries the chip **"↔ also: …"**, the list
says "n of them also fit another tour", and the summary counts "n on two tours".
**"🗂 Tracks from the archive …"** in the sidebar adds more tracks at any time. The main
track (first in the list) stays the one in the GPX bar; the session belongs to it.

### How the tagged photos are saved (since v0.9.372)
- **Your originals are never touched.** When writing, you choose **a target folder once**; the app writes the fully tagged **copies** there. The originals thus remain as a backup — there's no separate backup ZIP anymore (unnecessary).
- **A single consistent flow**, whether you loaded the photos via **drag & drop** or via **"Choose folder"**: a clean folder with the tagged images always results. The done dialog shows **"Saved in …"** + **"Open folder"**.
- **Tag the originals directly after all?** Just choose the **folder of your originals** as the target. Then the app asks **"Overwrite originals?"** — if you confirm, it **first makes a ZIP backup of the originals** and then tags in place. The result dialog shows the backup (*Show backup*). Without confirmation, the app **never** overwrites an original.
- **Cleaning up old backups:** If the same photos are backed up several times, the **oldest** (untouched originals) and the **newest** stay; everything in between is removed automatically. When you first write a new tour, the Geotagger asks whether **backups of earlier tours** may go (*Show*, *Keep*, *Delete*). Deleted backups stay in GPS Studio's trash for 14 days. Nothing else is deleted automatically; with more than 20 backups the app warns at start and you tick what can go.

> **Some cameras write an empty GPS field.** Insta360, for example, puts 0/0 into
> every RAW file — a spot in the Gulf of Guinea. The app recognises such empty
> fields and ignores them (since v0.9.545 during the fast read as well), so your
> photos are matched to the track by capture time. If RAW files used to end up
> “in the Atlantic” for you: that was the reason.

### Time-zone magic
The app reads the `OffsetTimeOriginal` EXIF tag from each photo and converts the
capture time to UTC. If your camera writes that tag, the track fits **right
away**, without you setting anything.

**Not every camera writes it.** The tag only arrived with **Exif 2.31** (2016)
and became common in cameras around **2017/2018**. Older models store the clock
time only — **the clock can be perfectly correct**, what is missing is how far
it was from UTC. Exactly then photos and track sit apart by the time-zone
offset (two hours in German summer), although each of them is right on its own.
The app now tells you: as soon as photos without a stored time zone are loaded,
a note appears under the offset slider naming the cameras concerned.

**And it works the time zone out for you (since v0.9.540).** With a track loaded,
the same note carries the suggestion: *"Computed from the track: UTC+2 — that puts
11 of 11 photos inside the track."* One click on **Apply** sets the camera time
zone and the matching is recalculated at once. Other programs look the time zone
up via a **web service** for the place you were and leave daylight saving for you
to add — here it is **measured**: the app tries every time zone and takes the one
that puts your photos inside the track. No internet needed, and daylight saving is
included automatically, because it does not matter *why* it is two hours.

Only what the track can actually support is suggested: if your photos cover just
one hour of a full-day tour, several time zones fit equally well — then you get
**no** suggestion and the manual route instead. If several close ones fit, the
note says so explicitly.

Here is how to bring them together (because the camera writes no time zone, or
because the clock really was wrong):
- **Offset slider** in the left panel — ±2h default, with expandable ±3 / ±6 / ±12h options
- **Set a reference photo** — click a photo tile, then click the actual capture position on the map. The app computes the offset itself.
- **Choose the camera time zone** (✎ → "Enter exact offset") — some cameras (many Olympus/OM, GoPro) store **no** time zone in the photo. If you travel to, say, Vietnam (UTC+7), the images then sit 7 hours off the track. Just set the **time zone of the camera clock** in the offset dialog — once set, everything fits. Photos that stored their own time zone (phones, etc.) stay untouched, so you can tag phone and camera photos from the same trip together without a problem. The active time zone is shown below the offset value.
- **Offset per camera (since v0.9.354)** — if you tag photos from **two cameras at once** and only one has the wrong clock, you can give each camera its own offset:
  1. At the top of the overview, click the **camera button** of the affected camera (filters to only its photos).
  2. Now the **offset slider** and the **reference photo** apply only to this camera. Set the offset (slider or reference photo).
  3. If needed, filter to the second camera and adjust separately there.
  4. Set the filter back to **"All"** — both cameras keep their own offset.
  Each camera's button shows its set offset as a small badge (e.g. `📷 OM-3 +1h`). Without a camera filter ("All") you set the **global default**, which applies to all cameras without their own offset. The per-camera offsets stay saved and also take effect in the optional capture-time correction.

**When the time zone stored IN the photo is wrong (since v0.9.724):** Cameras that write their time zone can still be off — typically you set the clock to local time on holiday but leave the time zone setting at home. Every photo then claims e.g. +02:00 although the clock ran on UTC+1, and all photos land an hour early on the track (on a hike, well over a kilometre off). The app checks this per camera: if a shift puts clearly more photos on the track, the hint box shows **“⚠️ … The time zone stored in the photos does not fit the track — with +1 h, 73 instead of 58 of 73 photos fall on the track”** with **Apply**, which sets the offset for that camera only. It only suggests what is unambiguous: photos from a single hour in the middle of the tour cannot reveal a shift, so no hint appears.

### When the position is uncertain (since v0.9.499)

If your track has a **recording gap** and a photo falls into it, the photo gets the
nearest point in time. That is usually exactly right: step into a pub and you lose
reception inside — the last point sits at the door, and that is where the photo was taken.

It only goes wrong when the journey **continued** during the gap: the watch dies and you
walk on for two hours. Or you pause recording and take the cable car up. Then the assigned
point is kilometres away.

Those photos are now easy to spot:

- **An amber ⚠︎ on the tile** instead of the orange dot
- **A note with the real figures** — “12 min gap, 2.0 km further on”
- **A line in the summary** (“3 with an uncertain position”)
- **A filter of their own**, so you can review them together

**They are still geotagged, exactly as before.** They get the same position and are
written the same way — they are simply labelled honestly. An approximate position is
almost always better than none.

If you want one of them to be precise, use the **reference photo**: click the photo, then
click the actual spot on the map.

> **Why distance counts, not duration:** at the pub the point before and the point after
> the gap sit almost on top of each other — even after two hours. With the cable car they
> are kilometres apart after ten minutes. Above **150 m** the position counts as a guess.

### Options
- **No backup needed** (since v0.9.372) — the originals are never touched (the tagged copies land in the chosen target folder), so there's no backup checkbox anymore.
- **When a photo already has data** (since v0.9.339) — three modes:
  - **Keep, fill in only what's missing** (default): existing GPS stays untouched, only what's missing is added (e.g. address, view direction). Ideal for mixed batches (phone photos with their own GPS + camera photos without). **A location stored in the photo takes precedence over the time assignment** — a photo that already has "Porto" as GPS is located in Porto, not at the track point matched by clock time.
  - **Overwrite everything**: also replaces existing data with the track values.
  - **Skip photos with GPS entirely**: doesn't touch photos with their own GPS.
- **Also adjust the photo's capture time with the offset** (default off)

### View direction from the Reisezoom Logger 🧭 (since v0.9.336)
If your GPX track was recorded with the **Reisezoom Logger app** (Android), it contains the **real camera view direction** (compass, true north) per point. The Geotagger writes this as **GPSImgDirection** into the photo — so later, for example, Lightroom or Apple Photos knows which direction you were shooting (an arrow on the map).

- Each photo tile shows a **🧭 chip** with the direction and the source:
  - **(camera)** — the photo already stored the direction itself (a camera with a compass) → stays untouched
  - **(logged)** — taken over from the Reisezoom Logger → is written into the photo
  - **(motion)** — roughly estimated from the direction of movement → is **not** written into the photo (only shown as a hint)
- You don't have to set anything: if a logged direction is present, it's written along automatically during the normal "Write GPS into photos".
- Works in the Studio's Geotagger module.

### Set the shooting direction yourself — a map compass 🧭 (since v0.9.337)
You can set each photo's view direction **directly on the map**:
- **Select a photo** → a **compass** with the photo thumbnail in the center appears on the map.
- **Drag the ring** to rotate the direction (N/E/S/W markers + degree readout) — this is how you set which way the camera was pointing.
- The **red ✕** turns the direction off if you don't know it (no view direction is then written into the photo).
- If a direction already exists (from the camera or the Reisezoom Logger), it's **shown** and can be corrected.
- Manually set directions are written as **GPSImgDirection** when tagging (the chip shows "(manual)").

### Multiple photos at the same point — fan out (since v0.9.347)
If two or more photos have (almost) exactly the same position, their map pins lie on top of each other and you only hit the topmost one on a click. **Just click the pin** — it **fans the photos out in a circle** (with small leader lines), then you click the one you want individually. Selecting one collapses it again automatically; a click on the empty map or a move/zoom also collapses it. (Alternatively you can reach every photo via the **list on the left** + the ↑/↓ arrow keys.)

### View photo details — EXIF tabs (since v0.9.341)
Clicking a photo (in the list or on the map pin) opens the preview panel on the right with two tabs:
- **Info** — capture time, coordinates, address and the light-stamp chips, **plus the most important camera data**: camera, lens, focal length (with the 35mm equivalent, if available), ISO, exposure time, aperture, exposure compensation and flash.
- **EXIF** — the **complete** list of all metadata fields stored in the photo (everything ExifTool can read), to scroll through. Thumbnail/binary fields are hidden.

**Edit fields directly (since v0.9.343, batched since v0.9.344):** In the **EXIF tab** you can **click and change** any value — an input opens inline, **Enter** (or ✓) applies, **Esc** (or ✕) cancels. Emptying a field = the tag is deleted. Grayed-out fields (filename, file size, image dimensions, ExifTool version …) are inherently **not** editable because ExifTool doesn't write them. Tip: camera, lens, ISO, aperture, etc. are found as individually editable tags (`Make`, `Model`, `LensModel`, `ISO`, `FNumber`, `ExposureTime`) in the EXIF tab.

**When is it saved?** Your changes are **not written immediately** into the photo, but collected as **pending** (marked yellow, with a hint line + "discard") — in addition, a small yellow **warning banner** appears above the photos/map as long as unsaved changes are open. They're only written when you click **"Write tags"** at the bottom — together with GPS/address/direction and **within the same ZIP backup**. That way there's a backup before every change. The write button is active even if you only edited EXIF fields (without GPS).

### Auto-tag via image recognition 🔍 (since v0.9.349, Mac only)
On the **Mac** the Geotagger can automatically detect **keywords** for each photo — scenes and objects like "outdoor, forest, deer, beach". This is done by the **built-in Apple Vision framework**: completely **on the device**, no internet, no account, no download, and fast (a fraction of a second per photo). Common terms are translated into German.

Here's how: click the **"🔍 Auto-tag (image recognition)"** button in the write section → the app analyzes all visible/checked photos → the suggestions land as **pending changes** (yellow, in the `Keywords` field) → you skim/correct them in the EXIF tab and then write them with **"Write tags"** (incl. backup). The AI only suggests — you decide.

**Asks first (since v0.9.724):** Before it starts, the app asks how many photos to recognise and roughly how long it takes — with **“Only this photo”** if one is selected. For fewer photos, untick tiles or use a filter.

> **Windows / Linux:** This function is **not** available there — Apple Vision is Mac-exclusive, and we didn't want to bundle a huge AI model for it. The button is simply hidden there; everything else in the Geotagger works identically.

### Global fields — creator & copyright for the whole batch (since v0.9.346)
Some fields you want to **set once and write to all photos** — name, copyright, etc. For that there's the **"✎ Global fields (creator, copyright …)"** button in the write section. In the form you enter what you need:
- **Creator** (your name), **copyright**, **usage terms**, **credit**, **source**, **website/URL**, **email**, **keywords** (comma-separated).

These values are **stored as a profile** — you type name + copyright **once**, and after that they're already there for every batch. On **"Write tags"** they're written to **all visible/checked photos**, and per field into several metadata tags at once (EXIF + IPTC + XMP) so that Lightroom, Apple Photos & Co. find them everywhere. If you changed the same value by hand for a photo in the EXIF tab, **your individual change takes precedence** over the global value. Emptying a field in the form = it's no longer written.

### Write the address into the photo 📍 (since v0.9.337, automatic since v0.9.338)
As soon as photos are assigned, the app **automatically** determines the **complete address** (street, town, state, country) for each and shows it in the photo popup. On tagging it's written into the photo as **IPTC + XMP** — Lightroom, Apple Photos & Co. then show the location and country. The **"📍 Fetch addresses"** button is now only for **re-fetching**.

- **Clever instead of slow:** the lookup runs as a **3-tier pyramid** — first one query on the centroid of all photos (= country), then one per ~1-km area (= town), then finely the street. That way all images are roughly filled after a few queries, with the street following.
- **Provider selectable** (⚙ → "Address search"): **Automatic** (since 07.09.2026 always Photon, no token needed; Mapbox only if you choose it explicitly and a token is stored), **Mapbox** (fastest, needs a token), **Photon/Komoot** or **Nominatim/OpenStreetMap** — all without an account except Mapbox. Each option is explained in the dialog.
- **Can be turned off:** in the settings the address search can be **disabled** entirely — then nothing is sent to the internet at all, and you type addresses by hand as needed.
- **Correctable per photo:** if an address is wrong, adjust it via the **✎** in the photo popup.

### Choose what gets written
In the write section you can specify per run **what goes into the photo**: GPS coordinates (always), **elevation**, **view direction** and **address** — each option individually toggleable. The selection is remembered.

### Tap a track point (since v0.9.163) ⭐
Click the **track line** on the map → a small popup shows the **GPS coordinates, elevation and date/time (UTC)** of the nearest track spot. Handy for quickly checking when/where you were at a spot.

### Filter the overview (since v0.9.163) ⭐
The **"Overview"** in the left panel counts how many photos will be tagged, lie outside the track time, have no usable EXIF time, or already had GPS. Behind each line sits a **"show"** button: a click filters the photo list to exactly this category (e.g. only those outside the time, to check them). **"Reset filter"** brings all photos back.

### Filter by camera + tag selectively (since v0.9.164) ⭐
- **Camera filter:** if you have photos from several cameras, the overview lists each **camera** with a count + a **"show"** button. A click shows only the images from that camera.
- **Checkbox per photo:** each photo has a checkbox at the top left — **on by default**. On writing, **only photos that are currently visible (through the active filter) AND checked are tagged**. That way you can, for example, use the camera filter to tag only one camera on purpose, or uncheck individual images that should not be tagged.
- **Remove a photo:** a small **✕** at the top right of the photo (when hovering) or **Backspace/Del** on the selected photo takes it out of the list. The file itself stays untouched.

### Place photos manually on the map (since v0.9.166) ⭐
Some photos **can't be assigned by time** — e.g. because they only carry the export date and thus land "outside the track time". Instead of giving up on them, **just drag them from the photo list onto the map** — where you release, the GPS coordinates are set and written.

- **Search for a place (since v0.9.886):** there is a search field above the map. Type a place, an address, a summit or coordinates and click the result: the map flies there and a pin marks the spot. Then drag the photo onto it. This helps with scanned photos without GPS, for example. The search needs internet, coordinates work without.
- **Place freely** (default): the photo lands exactly where you drop it. Works **even without any track** — so you can also geotag photos without a GPX.
- **Snap to track:** the **"Snap to track"** switch (the "Place manually" section on the left) instead places the photo on the **nearest track point** (incl. its elevation). **Holding ⌘** while dropping briefly reverses the mode (free ↔ snap).
- **Fine-tune:** manually set pins are **blue** and can be **moved directly on the map**. The same snap logic applies while moving (toggle + ⌘).
- A hint bar on the map indicates while dragging whether it's currently being set **freely** or **on the track**.
- **Take the capture time from the track (since v0.9.281):** the **"Take capture time from track"** switch (directly under "Snap to track") additionally writes, on tagging, the **time of the track point** as the capture time (`DateTimeOriginal`) into the photo for **snapped** photos. Perfect for **WhatsApp photos from friends** that only have a wrong forwarding time — so after tagging they sort correctly among your own photos. Applies **only** to snapped photos; time-matched photos keep their original time. The track time (UTC) is converted to your local time zone — correct if you were traveling in your home time zone.

> Note: manual placements apply to the running session. If you switch modules and come back, you may have to set them anew.

### Speed
ExifTool runs as a daemon in the background — RAW processing is ~8× faster than a naive `subprocess` call. Tagging 200 photos takes ~15 seconds.

---

## 7 · Module: GPX Inspector — repair a track 🔍 (since v0.9.233)

![The GPX Inspector: check the track, repair outliers and gaps, logbook.](img/handbuch/gpx-inspektor-en.jpg)


### What it does
Shows **every single point** of your track on the map (the full raw track, not the smoothed preview downsample) — as a small arrow in the direction of travel; on very long tracks (more than 20,000 points) as dots when zoomed out and arrows from zoom 14, so the map stays smooth — and lets you repair broken spots: smooth GPS outliers, fill gaps, move or delete individual points. Needs **no** Mapbox token (works in OSM mode too). It **remembers its tool settings** (sensitivity, what „Heal“ repairs, speed colours, logbook view, tolerances) across a restart; the routing profile, however, is estimated anew for each tour from its speed. Saves as a new file `<name>_geheilt.gpx` — your original stays untouched. Opens **all importable formats** (GPX, FIT, KML/KMZ, TCX, GeoJSON, NMEA/`.LOG`) — foreign formats are converted to GPX automatically (since v0.9.296).

> **❤️ FIT/TCX sensors are preserved (since v0.9.334):** If you edit a track with sensor data (heart rate, temperature, cadence …), the healed GPX keeps these values. Unchanged and smoothed points carry their real readings on, newly inserted gap points are interpolated. So you can use the healed track afterwards as normal in the Animator with a sensor overlay.
>
> **💾 "Save as…" + format (since v0.9.335):** On saving, a file dialog opens — the default folder is that of your original file (no longer a hidden system folder). Choose **GPX** (sensors sit in the file directly via `gpxtpx`) or **TCX** (Garmin format with heart rate/cadence). That keeps the file portable and it doesn't lose standard sensors even outside Reisezoom.

### Tools

**Heal (smooth a jump)** — for GPS zigzags: a point sits briefly far off (a tunnel, an urban canyon). Click **anchor A** (green, before the jump) and **anchor B** (red, after it), then **🩹 Heal**. The points in between are laid onto the direct line — **position and elevation interpolated, the timestamps stay unchanged**. That way the speed corrects itself (previously e.g. "180 km/h on foot").

**Fill a gap (straight line)** — when *points are missing* between A and B: inserts new points on the straight line (position, elevation and time interpolated). The spacing is adjustable via "Spacing when filling".

**Draw & fill a path** — like "Fill a gap", but you draw the path yourself: choose anchors A+B → **✏️ Draw & fill a path** → click on the map (the cursor becomes a crosshair) → **✓ Apply path**. The gap is filled along the line you drew.

**Individual points:** click a point (anchor A only) → **🗑 Delete this point** or simply **Del/Backspace**. Or **move the green point with the mouse** — e.g. drag it onto the real path without deleting it (time + elevation stay, speed still fits).

**Trim the start or end (since v0.9.320):** click a point (anchor A only) → **⏮ Trim everything before** (the point becomes the new **start**) or **⏭ Trim everything after** (the point becomes the new **end**). Just the thing when at the end of a tour you **forgot to stop the recording** and the track has a pointless tail (the drive home / standing still) — or when the approach at the start should go. ⌘Z undoes it.

**Point info / timestamp (since v0.9.263):** As soon as you click a point (anchor A), the selection line shows its **index, the time (local) and the elevation**. If you set A **and** B, it additionally shows the **duration** between the two points — handy for seeing how much time lies on a segment.

**🛣 Match to road/path (map matching, since v0.9.263):** Lays a noisy GPS trace cleanly onto the **path network** (smooths drift along paths/roads). Choose a profile (**On foot / Bicycle / Car**), then:
- **Route A→B (follow the road)** — finds the real **road/path route** between anchor A and B (Directions). A and B are snapped to the nearest road, and the section in between is routed → **robust against any GPS drift, no 50-m limit**. Ideal for a section that follows a path. The found route is **densified to the typical point density of your track** and re-timed with the **average speed of the section** (instead of being squeezed into the old A→B time) — that way the healed spot **doesn't run too fast in the Animator**, and the following timestamps shift consistently with it (since v0.9.268).
- **Snap the whole track** — the complete trace via map matching onto nearby paths (follows the shape of the trace). Adjustable via a **snap radius** (5–50 m).
With the **search radius** (5–50 m, slider) you set how far a point may be from the path to still be snapped: small = only very close to the path, large = catches more GPS drift, but can rather jump onto a **parallel** road. The position is snapped, **time and elevation are distributed over the new length**, everything is **undoable** (⌘Z). Long tracks are automatically split into pieces (Mapbox limit). If the app finds **no** path within the radius, nothing happens and you get a clear message. **Important:** only sensible if the track actually follows paths/roads — for **cross-country hikes** it can distort the trace. Needs **internet + a Mapbox token**.

### 🌡️ Seeing outliers: colour by speed + live stats
How do you know *whether* a tour has a GPS outlier? Two helpers:

- **Live stats** at the top of the sidebar: distance, duration, average speed,
  **max. speed** and elevation — computed live from the current points.
  44 km/h on a hike? Something is off.
- **🌡️ "Colour by speed"**: colours the track by the speed between points —
  green = normal, yellow = brisk, orange = very fast, **red = likely
  outlier**. The thresholds come from the tour itself (so it works for hiking
  and cycling alike), and the legend shows the actual km/h limits. Inspect the
  red bits → heal (or smooth the section manually). Needs timestamps.

After auto-healing, a **"Before → After" box** appears: points, distance,
max. speed and elevation compared (improvements in green), and the **old track
stays on the map as a grey dashed line** until you close the box — so you can
see exactly what healing changed.

### 🩺 The findings box — track check on opening (since v0.9.688)
As soon as a track is in the Inspector, the findings box sits **at the very top**: "Track check:
2 spikes, 1 gap (240 m), clock is wrong (1989)". Every line has a **checkbox** — red and yellow
preselected, grey notes not — and **"🩹 Repair"** runs exactly the ticked steps: put spikes on
the line (time stays), fill gaps — with the profile from **“Fill gaps as”** along real paths (preset from the tour's activity, otherwise estimated from speed; straight line only for “Straight line”, without network or when the route would be a detour), smooth impossible speed (distance
stays, the tour gets a few seconds longer), fix time running backwards, remove duplicate
points, spread repeated seconds, collapse standstill drift onto one spot (the pause stays a
pause), interpolate garbage and missing elevation, drop cold-start points. Then the **before →
after** box appears, **⌘Z** takes everything back, and the track check runs again — what is
repaired disappears from the box.

Findings without an automatic fix get a jump instead of a checkbox: "clock is wrong" leads to
**Set times**, "no timestamps" to **Create timeline**. If the tour is in the archive, each
finding has **"That's fine as it is"** — the kind is no longer reported for this tour (see
archive). If you prefer to fill gaps along real paths, keep using **Heal (automatic)** with the
route profile; the ticks in the box apply there too.

### 🎯 No false alarms: the track check knows the movement mode (since v0.9.701)
The track check judges every stretch by **what you were doing there**: walking, cycling,
running, driving, ferry, stop or pause. The tour's activity in the archive helps. It was checked
against more than 700 real tours; about three in four of the old warnings turned out to be false
alarms and are gone.

- **Spikes (red)** are reported only when a point really lies visibly off the way — at least
  40 m and clearly more than the normal jitter on that stretch.
- **Jitter while standing** (at a viewpoint, in a café) is a **stop**, not an error.
- **A car or train ride** in the middle of a hike is **driving**, not a speed error.
- **Gaps** count by **missing movement**, not metres: yellow from one minute (about 80 m when
  walking, only past a kilometre or so in a car), below that grey as a **small gap**. A break in
  an inn is no gap as long as you come out of the same door. Recording apps that only set a point
  every few hundred metres no longer produce gaps — that is their rhythm.
- **Duplicate points** and **seconds used several times** are quirks of the recording: grey, no
  tick, and **quietly cleaned up** with any repair.

The repair fixes exactly what the box reports — the gaps it fills are the ones it counts.

### 🩹 Auto-heal: outliers + gaps (since v0.9.295)
Instead of searching by hand: **🩹 Auto-heal** scans the whole track and shows as a **preview on the map** what it would do — before anything is changed:
- **🟠 Outliers** (orange) — GPS jumps that fly off *and come back again*. Are smoothed on healing.
- **🟣 Gaps** (magenta, dashed line + faint ghost points) — larger dropouts/outages without points in between. Are filled on healing with interpolated points (position, elevation and time).
- **✂️ Reduce points (since v0.9.635):** A slider from 2 points up to your track's real point count (100 % = everything stays). While you drag, the map shows **immediately** what would remain — the surviving points in orange, the original faded behind them, plus "X points will be dropped". Only **"Reduce"** changes the file; ⌘Z undoes it. Useful for very large recordings and for other programs with point limits.
- **🕐 Create a time axis (since v0.9.635):** Appears **only for tracks without timestamps** — typically a planned route from Komoot. Given a desired average speed it gets a plausible time axis: duration, average speed and the animator's time readouts work afterwards, and in a swarm it can run in "real clock time" mode. Recorded tracks don't need this — their broken timestamps are fixed precisely by "fix impossible speeds".
- **⏱️ Impossible speeds** — some jumps are a *permanent offset* (the track leaps 40 m and stays there): smoothing positions doesn't help, because the distance really was covered — only the timestamps claim "in 3 seconds". The **"Fix impossible speeds"** option corrects the time of such spots to the usual pace of the surroundings; the tour gets a few seconds longer, distance and positions stay untouched. With **"Max. plausible speed"** you set the threshold yourself (e.g. 15 km/h for a hike with some running) — empty means automatic.

With **‹ / Next ›** you jump through the outliers, **🩹 Heal all** applies both at once. The **sensitivity slider** (1–10) sets how strictly it searches (low = only glaring jumps/large gaps, high = also small ones), the **fill spacing** determines how densely gaps are filled — both update the preview live. Everything can be undone with **⌘Z**.

**Why is this an outlier? (since v0.9.782)** Below the slider you see what is being measured right now — e.g.
„Measured: jump from 73 m · speed from 38 km/h“. The preview gives the reason for every outlier („42 km/h between two
points (limit 30 km/h)“ or „Jump of 480 m at a usual point spacing of 12 m“). With **Getting around** you choose how you
travelled: **Automatic** measures against the usual pace of the tour; **On foot** (30 km/h), **Running** (40),
**Bicycle** (90) and **Car/motorbike** (250) add a fixed upper limit, **Flying/paragliding** allows high speeds. Ferries
and flights over 10 km never count as outliers. The choice also applies to the findings above and is remembered.
**Tours from the archive** bring their type along: a motorbike tour opens with „Car/motorbike“, a hike with „On foot“, a
drone flight with „Flying“ — the remembered choice only applies to files without a type. If you change it for the open
tour yourself, your choice stays.

**Fill gaps as** (profile): **Straight line** = a straight connection (safe, touches only the gap). **Hiking/Bicycle/Car** = finds the real route on the path network (Mapbox). ⚠️ **Protection since v0.9.315:** If the road route results in a big **detour/loop** (at junctions Mapbox sometimes routes via an exit + roundabout back), it's **automatically discarded and the gap filled straight** — so a clean trace is no longer bent. The toast then says "… detours discarded".

**Cut out a loop/detour:** if you have a spot in the track that runs out and back (e.g. an old healing detour or a real turnaround you don't want in the video): under **"Edit manually (A→B)"** set **anchor A** before and **anchor B** after the spot, then **✂️ Cut out the points between A→B**. A and B remain, the line connects them directly. (⌘Z undoes it.)

**"Snap the whole track to the path network"** lays the **complete** track onto Mapbox roads and **overwrites your points** — this can create detours/loops at junctions. Hence, since v0.9.315, with a **warning + 2-click confirmation**. For just gaps/outliers, rather use the normal **Heal**.

### 🔗 Join tracks — since v0.9.456
Two recordings that are really **one tour**? Typical when the watch stopped halfway, the battery died or a multi-day tour comes as **one file per day**. Under **"🔗 Join tracks"** you append another file to the loaded track:

1. Choose **Insert**: *at the end* (the usual case), *at the start*, or *by time of day* — then the timestamps decide what comes first.
2. Click **Append another track …** and pick the file (any supported format: GPX, FIT, TCX, KML …).

After that it is **one** track: heal, trim, correct the elevation, save — everything as usual. In the Animator, Tour-Map and Data Animator it runs as one unit too.

**What happens to the times:**
- If the appended track comes **later in time** than the first one, all timestamps stay **unchanged**. The real break in between is part of your tour and is not retouched away.
- If the two **overlap** (or the new one comes before), it is shifted back — otherwise the time axis would run backwards and speed, duration and charts would be nonsense. **Pause in between** sets how many seconds of gap this creates.
- **Without timestamps** nothing is shifted; only the chosen order counts.

**The gap at the seam** is shown to you (distance and time) — but **not bridged automatically**. A straight line from A to B would be a route you never took. If you want to close it, use **🩹 Heal → "Fill gaps with points"** afterwards: that routes along real paths.

**Sensor data** (heart rate, power, cadence, temperature) stays with its own recording per section — the heart rate from track 1 is not blended into track 2.

### ⛰ Correct elevation (map instead of GPS) — since v0.9.292

**Tour with no elevation at all?** The archive (detail column) and the tour page have the button “Add elevation from terrain” — one click, new version, done. The Inspector is for mixing and correcting existing elevation.
GPS elevation values are often noisy — especially with poor reception the elevation jumps a few meters back and forth, and in the end there are far too many **elevation meters** in the stats (e.g. 1800 instead of 1400). Here you can blend the **smooth terrain elevation from the Mapbox map** (digital elevation model) with your GPS elevation — and see **exactly what happens**:

1. **🗺 Load the elevation profile from the map** — the app briefly runs over the whole track once (loading the elevation tiles) and reads the map elevation for each point.
2. **Below the map** an **elevation profile** appears with three lines on top of each other: **GPS (orange, thin)** = your original, **Map/Mapbox (blue, thin)** = the smooth terrain, and the **bold green result line** = what would come out.
3. With the **GPS ⟷ Map** slider you blend live: far right (100 %) = pure map elevation (very smooth), far left (0 %) = unchanged GPS, default **70 %**. The green line and the elevation-meter readout (GPS / Map / Result) move along immediately.
4. Does it fit? **⛰ Apply this elevation** writes the green line into the track. Then **💾 save** — the corrected elevation lands in the GPX and takes effect everywhere (Animator, Tour-Map, Data Animator).

**🧭 Remove drift (since v0.9.782)** — for recordings with an **altimeter** (watch, bike computer): instead of replacing the elevation with the map, this button only removes the **slow offset** to the map (air pressure, weather, wrong calibration — often 20–80 m over hours). The fine elevation changes of your device stay; short stretches where the map doesn't know the height you walked at (**bridges, tunnels**) don't get in the way. Below the button you see how large the drift was at the start and at the end and how the climb changes; ⌘Z undoes it.

> Needs a **Mapbox token** (settings) and internet — without a token the "Load" button is grayed out. Applying can be undone with **⌘Z**. If you change points afterwards (delete/insert), the profile discards itself automatically — just reload it.

**Zoom sync & clickable points (since v0.9.293):** the map and the elevation profile are linked — **zoom/pan the map** and the profile automatically shows only the visible section; the **mouse wheel over the profile** zooms, **dragging** pans, and the map moves along each time. **Cursor linked (since v0.9.294):** if you move the mouse over the **map**, a **vertical bar in the elevation profile** shows where you currently are; if you move over the **profile**, a **white ring appears on the track**. That way you find spots in a flash, without clicking.

**A single click on a point** (map or profile) shows a **small info field right at the point** (without dimming the background) with all data (position, elevation GPS + map, time, distance, speed, gradient) and "As anchor A/B" buttons. Click another point and the field moves there. A **double-click** sets the anchor directly — the fast way to heal.

### 🔁 Carry your work over to the healed track — since v0.9.550
The classic flow: you are already building in the **Animator**, notice the
track is off, repair it in the inspector, save — and the animator used to
start empty, because a healed track is a **new tour** to the app (tours are
recognised by their coordinates, not their file name — which is why the app finds your
projects even after renaming). The inspector therefore
asks **once after saving** whether your work should come along. Say yes and
**all projects** of the tour move over — animator (camera, keyframes, look),
tour map, geotagger, Data Animator, plus photos and signs. The project that was last
active is at the front again afterwards.

> **Honest caveat:** depending on **how much** was healed, the transfer may
> not fit everywhere. Keyframes, signs and photo pins sit at a **position on
> the track**. A few smoothed outliers — you won't notice. Many inserted
> points or a cut start — everything shifts by that amount; please glance over
> keyframes and signs then. If the tour changed noticeably, the app says so
> after the transfer.

**The old tour stays untouched.** If you don't like the result, just open the
original file again — everything there is unchanged.

### 🗂 How the sidebar is organised (since v0.9.687)
The track figures and ↩︎/↪︎ at the top, **Save** and **Discard** pinned at the bottom. In between six collapsible sections — whatever you leave open stays open next time:

1. **Look & check** — colour by speed, splits table. Nothing is changed here.
2. **Heal (automatic)** — outliers, gaps, impossible speed.
3. **Edit (anchors A→B)** — a status line at the top says which anchor is still missing; below, grouped by *section between A and B*, *at point A* (delete, trim before/after, start here, split here) and *whole track* (reverse).
4. **Points & times** — reduce (evenly), simplify by deviation, create a time axis, set times.
5. **Join tracks**
6. **Correct elevation**

### 🧰 The tools from the web (since v0.9.687)
The sections hold the same tools as on reisezoom.com/gps — here without size limit, without upload, and the sensors (heart rate, cadence …) stay with the points:

- **Reverse** — the track runs backwards. Timestamps are mirrored (the start stays the start), otherwise the clock would run backwards.
- **Start here (anchor A)** — start a loop somewhere else: set anchor A, click, the old beginning is appended at the end. If start and end are far apart, the note says so (it was not a closed loop).
- **Split here (anchor A) …** — cuts at anchor A into two parts; the cut point belongs to both. In the dialog: **keep part 1**, **keep part 2** or **save both as files** (`<name>_teil1.gpx`, `_teil2.gpx` next to the source, nothing is overwritten).
- **📥 Save section A→B as a new tour in the archive …** (since v0.9.718) — set anchors A and B, click, enter a name: the points from A to B (with times and sensors) become a **separate new tour in the archive**. The track in the inspector stays as it is. Afterwards: *Show in archive* (the new tour is selected there), *Keep working here* or *Remove again* (trash). Typical case: a drive and a hike in one file — the hike becomes its own tour. To get it out as a file, use **File → Export as GPX**.
- **Simplify, deviation** — Douglas-Peucker: removes points that deviate less than the given metres from the line; start and end always stay. (“Reduce” further up takes every n-th point evenly instead.)
- **Times** — *shift by* (seconds, negative allowed: time zone, forgotten DST, camera sync), *set start to* (date/time), *set duration to* (minutes, squeezes or stretches all intervals). Needs timestamps — without a clock, use “create time axis” above first.
- **Splits every … km → Splits table** — split times per section: distance, duration, pace, climb and descent. “Copy as table” puts it semicolon-separated on the clipboard (fits any spreadsheet).

Every step is an undo step (⌘Z). Start and split need exactly **one** anchor (A without B).

### 📖 The logbook of the tour — what happened when (since v0.9.706)
When you open a tour from the archive, the logbook appears **below the map**: a **timeline** across the full width on the left, a **list** that scrolls along on the right. Both come from the track automatically, without internet.

**Same look as on the tour page (since 11.10.2026):** the entries carry the same plain symbols and titles as the logbook on the tour page — „Drive to Hamburg“, „Walk in Hamburg“ instead of just „Drive“. Notes and names you set here or on the tour page show up in both places. The pro tools (timeline, split, change type, drag borders) stay here only.

- **What is in it:** drives, ferries, hikes and walks, breaks (from ten minutes of standstill — anything shorter, a traffic light say, merges into the part before), overnight stays, plus the **highest point**, **start** and **finish** of every day. Every entry shows from–to in the tour's local time, duration, distance, climb and pace. Multi-day trips are grouped by day, a day tour is a flat list.
- **Timeline:** three tracks — days, movement (coloured blocks: drive blue, ferry teal, walking green, bike orange, run yellow, break grey; the elevation profile lies over them as a silhouette) and points. **Double-click a day** or click its header in the list to zoom to it, the **mouse wheel** zooms, **⤢ Whole tour** goes back.
- **Coupled with the map:** click an entry (list or timeline) to highlight that part on the track and zoom to it. Click the track to select the entry the point belongs to. Move the mouse over the track or the elevation profile and a marker with the time follows in the timeline. **Esc** clears the selection.
- **“show everything”** brings short stops and the raw ranges of the recognition back; **↻** recognises the logbook again; **▾** collapses it (remembered).
- **Water sport:** if the tour is filed as boat/kayak/SUP in the archive, its slow parts are called water sport instead of hike.
- **Flight (since 2026-11-11):** if the tour is filed as a drone in the archive (drone flights are recognised), all moving parts are called flight instead of drive or hike — with the flight time in the summary. With “Symbol by activity” the moving dot shows the drone there.
- **“assumed”** marks entries where the recognition had to guess — slow driving through towns that looks like cycling, for example.
- The head line sums it up: “99 h 5 min drive · 2 ferries · 47 walks · 214 breaks · 37 overnight stays”.

**Editing (since v0.9.709):** every entry has a **⋯ menu** (also right-click in the list or on a block in the timeline): *Rename*, *Note*, *Change type* (drive, ferry, hike, walk, bike, run, water sport, break), *Split activity* — here (in the timeline, at the mouse), at anchor A, at a time or in the middle; only the entry is split, never the track —, *Merge with previous/next*, *Delete* — the deleted part merges into its neighbour. **Drag boundaries:** grab the transition between two blocks in the timeline and move it. **＋ A→B** turns the part between anchors A and B into an entry of your own, **📍 Point** sets a point of your own (with a name) with the next click on the map. Everything is one **⌘Z** step; your hand-made changes stay even after ↻ (recognise again).

**⚙ Settings:** from how many minutes of standstill a break starts, from how many kilometres or metres of climb walking becomes a hike, and when a short “bike” between two drives counts as a drive — *only for this tour* or *as the default for all tours*; “Reset” removes the tour's own values. This too can be undone with ⌘Z.

**Place names and sights (since v0.9.710):** once the logbook stands, the app fetches **place names** in the background (box bottom right, can be cancelled) — breaks and points get “in place, municipality”, drives “from … to …”; names from your recording app come first, looked-up names are remembered and added later when there was no internet. **Sights along the way** (OpenStreetMap) lie in a **POI track** in the timeline (the “POIs” tick hides it, ⚙ sets the amount): peaks, passes, castles and anything near a break are in the logbook right away (⭐ rows), any other marker comes in with a click (⌘Z). Both can be switched off in ⚙ — the logbook itself never needs the internet.

**⤢ Large window:** the whole logbook as a draggable, resizable table — columns time, type, name, place, duration, km, climb, pace, sortable by clicking the header; ticks for multi-select (shift-click for a range) with a bar *Change type · Merge · Delete*; double-click a name to rename; clicking a row selects the entry on the map; ⋯ and right-click as in the list. Since v0.9.714 it is a real window: drag it by the title bar, pull any edge or corner to resize, double-click the title bar (or ▢) to maximise and restore; ⤢ opens and closes it, position and size are remembered.

**Findings and own tracks (since v0.9.711):** the **Findings** tick shows every spot the track check found as a diamond in its colour in the timeline — click to jump there on the map and mark the finding like “Show” in the box. **Own tracks** (“with the kids”, “rain”): set anchors A and B → **＋ A→B → Own track …** → pick an existing track or name a new one, label the part; the **Own** tick shows them as a row of their own, right-click a part to rename or remove it (or the whole track) — all undoable. The timeline grows and shrinks with the visible tracks.

**Confirming guessed types (since v0.9.713):** where detection was unsure, an entry carries the **“guessed”** mark. Click it — or right-click/⋯ in the list, timeline or on the map — and the top item is **“✓ Confirm bike”** (or whatever type is shown); you can still pick another type. Confirmed entries count as your own edits and survive ↻ re-detection. In the **large window** the **“guessed only”** tick shows just those entries; select all → **“✓ Confirm guessed”**. All undoable.

**On the map (since v0.9.713):** the highest point, your own points and sights appear as **round markers on the map**, findings as coloured dots. **Click a marker** — or the point in the list or timeline — to open a box that says **what it is** (e.g. “Sight from OpenStreetMap · castle”, “Highest point of the tour · 3,746 m”), with time, place and the buttons *Rename*, *Note*, *Delete*; a sight that is not yet in the logbook gets *Add to logbook*. A **finding** says what is broken, what the repair would do, and asks right away: **🩹 Repair** (affects all spots of this kind, undoable), *Next spot*, *This is fine*. **Right-click the track** for the same menu as in the timeline (rename, type, split activity here, merge …) plus *Set your own point here* and *Anchor here*. **Zoom coupling:** zoom in the timeline and the map shows the same stretch, highlighted; pan or zoom the map and the timeline shows the visible stretch. **Unticking “POIs”** removes the sights everywhere — timeline row, list and map. A deleted automatic point (including a POI) does not come back when the logbook is recognised again.

**Entry as a separate tour (since v0.9.718):** right-click an entry (timeline, list or ⋯) → **📥 Save as separate tour in archive …** turns exactly this stretch into a new tour — named after the entry (or type + date) and with a matching activity (hike → hiking, bike → bike, drive → car). This is how you pull the hike out of a file that also contains the drive, without setting anchors.

**In the archive:** under a tour's key figures you now find the **logbook summary** (“5 h drive · 1 ferry · 2 hikes · highest point 1,240 m”, plus the number of days for trips) — or honestly “no logbook yet” until you have opened the tour in the inspector once.

**In the video (since v0.9.724):** Every logbook section can be **shown**, drawn **faded**, **sped up** (runs 8× faster) or **skipped** in the video (the line is gone, the dot jumps across in a split second) — e.g. the drive between two hikes. Set it in the Inspector via ⋯ or right-click on the entry (**“In the video”**, with ⌘Z) or in the Animator in the **“📖 Log in the video”** section (a choice per entry; **“All at once”** at the top sets e.g. every drive in one go, and on trips over several days day headers structure the list). Both are the same setting; it belongs to the tour and survives re-detection. The Inspector list marks such entries with ◌ / ⏩ / ⤼. With several tours in a row the stage schedule leads; it does not apply there yet.

![Section “Logbook in the video”: show, fade, speed up or skip each section.](img/handbuch/animator-logbuch-en.jpg)


> The logbook exists for tours in the **archive** (it belongs to the tour, not to the file). A file from outside gets a note.

### Undo
**⌘Z** undoes every edit, **⌘⇧Z** redoes it (or the ↩︎/↪︎ buttons). When you load a new track, the history starts fresh.

### Saving
**💾 Save healed GPX** writes `<name>_geheilt.gpx` and loads it directly as the active track — all modules use the clean version from then on.

---

## 8 · General Features

### Clear the workspace ✕
At the top of the module header, **right next to the GPX name**, sits a **red ✕** (tooltip "Clear workspace"). Click → a brief safety prompt → **all loaded data gone, in all modules at once**: GPX track, photos, markers, preview, match data — and the GPX name at the top disappears too. Handy when you edit several different tours one after another.

> Since v0.9.155 there's **just this one central ✕ instead of three separate "↺ Clear workspace" buttons** per module. Before, the GPX name remained after clearing — that's now fixed.

> **Since v0.9.865 everything really is empty afterwards:** the open module looks like after a start without a project — format, duration, intro/ending and keyframe tools of the closed project disappear, as does the map view with the position marker. And the project no longer reopens at the next start. It is still saved: open it again in the archive under *Projects*.

**What stays:** the Mapbox token, all settings (style, pitch, color, etc.), the last used save folder.

### Save dialog before the render
The Animator and Tour-Map ask **before the render** where the output should land. A default name is suggested:
- Animator: `<GPX stem>_<WxH>_<codec>.mp4` e.g. `Oderlandweg_1920x1080_h264.mp4`
- Tour-Map: `<GPX stem>_<WxH>.png` e.g. `Oderlandweg_1920x1080.png`

On the next render the dialog lands in the same folder again. **Cancel** → no render runs (saves 5-15 min with the Animator).

### Drag & drop everywhere
You can:
- drag GPX files into any module window
- drag whole folders of photos into the Geotagger (recursive)
- drag individual photos into the Geotagger

### App logo + stats in the header
Top left: the app icon + name. In the middle (when a GPX is loaded): stats pills (distance, time, ascent, descent). Top right: **?** (help) and **⚙** (settings).

---

## 8a · What is happening right now — the status box (since v0.9.690) ⭐

When you have to wait for the app, **a window appears in the middle of the screen**
(since v0.9.704). It says **what** is running (for example "Loading signs") and **how
far** it has got ("1,200 / 2,830 (42 %)") with a bar. If the amount cannot be known, a
ring spins. Where cancelling is possible there is a **Cancel** button. While the window
is open the app waits for that task; an error stays until you click **OK**.

You see it wherever you wait: loading tracks and photos, checking, repairing and saving in the Inspector, merging and importing in the archive, switching libraries, cloud sync, route and address search and exports (since v0.9.705). **Work that
runs in the background** without making you wait, such as indexing the photo stock,
stays **a small box at the bottom right** that locks nothing.

**Media: the last view right away** (since v0.9.783). When you open Media in the archive, what you saw last is there at
once — first page, folders, counts and the "By date" and "By folder" trees — with the note "Last view — fetching the new
page …" on top. The fresh page replaces it as soon as it arrives. Where nothing is remembered yet, a spinner in the
sidebar ("Checking photo folders …", "loading …") shows instead of a 0.

**Photos now arrive in chunks.** If a project holds many photos, the list is
there immediately and the pictures trickle in. The first time takes a while
(every picture is read once), after that it is quick because the thumbnails are
kept.

### Picking photos (since v0.9.690)

When you pull photos into a project — through **From Geotagger** or from a
folder — GPS Studio first shows a **list with thumbnails and checkboxes**. Up to
60 photos everything is preselected. Above that the app proposes a selection
spread over time (at most 40), because in the Animator **every photo becomes a
sign**: a hundred signs on one tour are no longer a story, they are a wall.
**All**, **None** and **Propose a spread** change the preselection in one click.
The button at the bottom tells you how many come along, e.g. **“Add 40 of 312”**
(since v0.9.872). Photos with the same file name from different folders both
become signs; only the very same photo is not added twice. The message afterwards
says what was already in or could not be read.

### When the track file is gone

If a project points at a file you deleted or moved, GPS Studio takes **the copy
from your library** and tells you so. This used to be an error message.

### "That is the same tour"

Export the same trip again from your tracking app and GPS Studio recognises it
by its **path on the map**, not by its file name — and opens your existing
project with all the work in it. A note tells you. If you deliberately want to
work on it separately, create a second project for the same tour from the
project menu.

---

## 8b · Command line — gpsstudio for scripts (since v0.9.790)

With the command line, scripts and other programs make videos and map images of your tours — without anyone clicking.
Example: a hiking archive with 120 tours where every new tour gets a 9:16 video overnight.

**Set up:** Settings → General → **Advanced** → **“Set up command line”**. On a Mac the command then lives in
`~/.local/bin/gpsstudio`. If the terminal can't find it, run `echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc`
once and open a new terminal. On Windows, `gpsstudio.cmd` is placed in `C:\Users\<you>\AppData\Local\Microsoft\WindowsApps`,
a folder that is already on the search path. It sits **next to** the `Windows` folder, not inside it, and `AppData` is
hidden in Explorer. The `.cmd` does only one thing: it lets the terminal find the command `gpsstudio` and calls
`gpsstudio.exe` in the app folder. A program can also call the `.exe` directly (e.g.
`"C:\Program Files\Reisezoom GPS Studio\gpsstudio.exe" render …`) and doesn't need the `.cmd` at all. If you move the
app, simply set it up again.

**Commands:**

```
gpsstudio tours --search "Gantrisch 2025"          # tours as a list (id, name, date, km, file)
gpsstudio templates                                # all templates as a list (name, id, names in de/en/es)
gpsstudio render "Gantrisch" --template wanderlust --out video.mp4
gpsstudio render tour.gpx --template "My hiking look" --format 9:16 --length 40 --out ~/Videos/
gpsstudio render tour.gpx --template-file Cinema.rzstyle --out video.mp4
gpsstudio map-image 11660e04ed1c9695 --out map.png
```

- **Tour:** a GPX/FIT/… file (anywhere, it doesn't have to be in the archive), the **id** from `gpsstudio tours` or a
  unique name. If several tours match, the command stops and lists the candidates.
- **Template (all video templates since v0.9.852):** the ten video templates of the video assistant — `wanderlust`,
  `plain`, `margin-note`, `on-the-road`, `field-book`, `forward`, `signpost`, `cinema`, `travel-poster`, `light-glass` —,
  `classic`, the older `landscape`, `memory`, `social` (the default stays `landscape`) or the name of your own ★
  template. The German or Spanish name works too. There is no template folder: the built-in ones live in the app, your ★
  templates in the settings. `gpsstudio templates` lists them all as JSON — a program is best off taking the names from
  there. `--template-file x.rzstyle` uses a template file (video assistant → Style → “Export style …”) without
  importing it into the app; own templates come in the format they were built in unless you pass `--format`.
- **Options:** `--format 16:9|9:16|1:1`, `--length` (seconds, 15–600), `--no-photos`, `--out` (file or folder; without:
  the app's render folder), `--overwrite`, `--library <folder>` (another library), `--no-library` (don't open the library
  at all; then a GPX file is needed).
- **Library on a NAS, called over SSH (since v0.9.852):** if you sign in to a Windows PC over SSH with a key, that
  session may not use the network drive — Windows has no password there to sign in to the NAS. It works at the PC itself,
  not over SSH. If a GPX file is passed, GPS Studio then renders without the library (a note on stderr and as `"warning"`
  in the JSON line; photos from the archive are left out); `--no-library` does that right away. For tours from the
  archive: sign in first (`net use \\nas\share /user:NAME PASSWORD`), use SSH with a password instead of a key, or point
  `--library` to a local library.
- **Never overwrites:** if the target file exists, a timestamp is put in front of the name — unless you pass `--overwrite`.

**What a script gets back:** progress line by line on stderr (in the app's language); at the end exactly **one JSON
line** on stdout, e.g. `{"ok": true, "file": "/…/video.mp4", "duration_s": 84}` or `{"ok": false, "error": "…"}`. Exit
code 0 = ok, 1 = error, 2 = wrong usage.

**Safe next to the app:** the command line only reads your archive — it changes nothing and may run while GPS Studio is
open. The video is made exactly as in the app (quick video with the chosen template, photo stops from your archive,
music, end card); its project lives only briefly in a temp folder. The copy of the tour, preview images and
intermediate files go there too, never into the library (since v0.9.849) — so the library may also live on a NAS.

### For AI assistants (MCP, since v0.9.792)

Claude and other AI apps that speak the **Model Context Protocol (MCP)** control GPS Studio through the same command:
“Find my Gantrisch tour and make a 9:16 video of it.” Everything runs on your computer, nothing is uploaded.

**Set up:** first **“Set up command line”** (see above), then in the same place **“Copy setting for AI apps”**. That copies
this entry (with the path of your command):

```json
{ "mcpServers": { "gps-studio": { "command": "/Users/you/.local/bin/gpsstudio", "args": ["mcp"] } } }
```

In **Claude** (desktop app): Settings → Developer → Edit Config, paste the entry, restart Claude. In **Claude Code**:
`claude mcp add gps-studio -- gpsstudio mcp`. Other apps have a similar MCP setting.

**What the AI may do:** search tours, see the templates, order a **video** or a **map image** of a tour, ask for the
progress and cancel a job. A video takes a few minutes; the AI checks in between and tells you at the end where the file
is. Jobs run one after another. The AI **cannot change anything in the archive** and cannot choose where to save: videos
and map images go to the app's render folder (or the folder from `gpsstudio mcp --out-dir FOLDER`) and never overwrite
anything. For a map image the AI gets a small preview to look at.

## 9 · Help, Feedback & Bug Reports

### Help menu
Clicking **?** at the top right (or the macOS **Help** menu) opens a modal with five actions:

1. **📖 User Manual** — opens the HTML version of these docs in the browser
2. **🔑 Set up a Mapbox token** — the step-by-step guide
3. **📧 Feedback / bug report to Marc** — see below
4. **📋 Open log file** — for technical diagnosis on errors
   The macOS **Help** menu also has **"Show Log File in Finder"** (since v0.9.742) — handy to copy or send the file.
5. **ℹ About the app** — version, paths, credits

### Send bug reports to Marc
Clicking **📧 Feedback / bug report to Marc** (or on a render error) opens a modal with:

- **Recipient**: `marc@reisezoom.com` with a copy button
- **Subject** (pre-filled with the app version + a short error) with a copy button
- **Message** (pre-filled with the app version, OS, Python version and a log excerpt) with a copy button

**What you need to do:**
1. Copy the recipient address (📋)
2. Switch to your webmail (Gmail / Outlook / iCloud in the browser) or mail program, start a new mail, paste the recipient
3. Copy + paste the subject
4. Copy + paste the message
5. In the message text, replace the placeholder `[insert your text here]` with a short description — what you did, what didn't work
6. Send


### The app no longer reacts, reset the settings (since v0.9.688)
Like Final Cut: **hold ⌘⌥ while starting** (Windows: **Ctrl+Alt**) until the “Reset?” question appears. Or, in the running app, **Help → “Reset settings and restart …”**, which works even when the interface itself no longer reacts to clicks. Window position, map style, last open project and all sliders go back to factory defaults. Your tours, projects and the archive stay, map keys and language too. The old settings are kept as `settings.reset-<time>.json` next to the new file.

### A project freezes every time it opens (since v0.9.704)
The app notes when it starts loading a project and when loading has finished. If it freezes or you quit before that, it asks at the next start: **Don't open**, **Open normally** or **Open without signs and photos**. With the third option the track comes with all its settings while signs and photos stay hidden. Nothing is deleted; a banner at the top says what is hidden, and **Bring back signs and photos** restores them. While hidden they cannot be changed, so the empty list overwrites nothing. This helps exactly where resetting does not: the app recognises a tour by its course and would otherwise open the same project again and again.

### Log file
On render errors an error modal opens automatically with an expandable log excerpt + "Show in Finder", "Open log", "📧 Send to Marc" buttons. You can find the full log file at any time at:
- macOS: `~/Library/Application Support/Reisezoom GPS Studio/logs/app.log`
- Windows: `%APPDATA%\Reisezoom GPS Studio\logs\app.log`
- Linux: `~/.local/share/Reisezoom GPS Studio/logs/app.log`

---

## 10 · FAQ

**Frequent questions from your emails (since 26 Oct 2026):** the questions people write to me most often — each with the
short answer first. The technical questions follow below.

### How do I select many or all tours at once (e.g. for the web map)?
In the "Add tours from the archive" window with **"All"** — it ticks every tour in the list as you have filtered it (search,
collection, year, type, length). **"None"** removes all ticks. For a **range**, click the first tour and **shift-click**
the last. **Ctrl+A** (Mac: **⌘A**) selects all as well.

### Can a click on a track in the web map open my own page?
Yes. In the web map you give each track a link under **"Links to your pages"** or in its row. In the exported map,
hovering shows the name and a click a label with the link "To the tour →" (or, if you set it that way, the page itself) — in the same window or in a new tab.

### Can the web map show which way I went?
Yes. In the web map, tick **"Direction arrows on the tracks"** in the settings. Every track then shows small white
arrows in the direction of travel, in the preview and in the exported map. Their spacing on screen stays the same when
you zoom. Off by default. Tours you add from the archive are named in the web map as in the archive since v0.9.865
(before, tours from the library sometimes showed a code like "dc89f64186b703b8.gpx"); older web maps get the archive
name the next time you open them, a name you typed yourself stays.

**Since v0.9.865 in three more places:** in the **tour map**, tick **"Direction arrows on the tracks"** under "Tracks"
(saved with the project, used for the image and the interactive HTML map). In the **archive's map view**, the
**"Arrows"** button on the right of the map turns them on and off (they appear once you zoom in a little, so the overview
stays calm). In the **GPX inspector** they are **on by default** under "Look & check": zoomed out they show the direction
on the line, from zoom 14 the track points themselves take over, drawn there as small arrows.

### I have no GPX file, only photos – does it still work?
Yes, GPS Studio turns photos with a GPS position into a tour, and with that everything else works. GPS Studio is meant for
a recorded track (from a phone, watch or navigation device); without one, select the photos in the archive under
**Media** (⌘-click or Ctrl-click) and choose **„🧭 Make a tour from these N photos …“** from the right-click menu. For a
single day there is **„🧭 Tour from these photos“** in the day header. A small map shows the route first; every travel day
becomes its own stage. For legs across seas and continents choose **„straight lines“**, for day tours **„along paths“**.
The tour ends up as a GPX file in the archive. Select several day tours and choose **„View as a trip“** — there you find
**„Trip video …“**. This way is less tried than the one with a real track; write to me if something goes wrong.

### My tour shows no elevation gain – can GPS Studio take the elevation from the map?

Yes. Some devices and route planners don't save elevation. The archive then shows a dash “—” for climb and descent and
below it the button **“Add elevation from terrain”** (also on the tour page). One click takes the elevation from the
map's terrain model and saves it as a new version of the tour; the original is kept. If every point says exactly 0 m,
the tour also counts as having no elevation — some devices write that when they know no elevation. If the tour has its
own elevation, the button does not appear.

By hand, with more control (e.g. mixing GPS and map), it works in the **GPX Inspector**:

1. Open the tour in the **GPX Inspector**.
2. Expand **“Correct elevation”** and click **“Load elevation profile from map”** (needs internet once).
3. Move the **“GPS ⟷ Map”** slider all the way to **100 %** and click **“Apply this elevation”**.
4. **“Save healed track …”** → **“Take as new version”**. Archive, tour page and videos then show the elevation gain;
   the original is kept as a version.

Good to know: the terrain model knows no bridges or tunnels — there the elevation lies on the ground or over the mountain.

### How do I get my own video clip into the animation?
As a **clip stop**: the track pauses at that spot, the clip appears large over the map and plays. In the Animator choose
**„🎞 Add video clips“** under „Add photos“; GPS Studio puts every clip where it was recorded (by GPS, otherwise by
recording time). If a clip fits the tour neither by place nor by time, the app asks and puts it at the **playhead** — so
move the playhead to the right spot first; you can move the clip afterwards in the „Signs“ lane. In the sign you set from
which second it plays, for how long (that is how long the track pauses) and whether the original sound plays along.

### Where do I find my saved templates – and how do I delete some?
Everything you created with **„Save as template“** is in the **archive, on the „Templates“ tab** (at the top next to
*Projects* and the tour archive). Each template is a tile there; the **bin** on the tile deletes it, **⌘Z**
(Windows: Ctrl+Z) brings it back. Existing projects keep their look. *Reisezoom default* ships with the app and cannot
be deleted.

There are two smaller kinds of templates as well: your own **video templates** (the ☆ below the overlays, or „Save as
template“ in the video assistant) are deleted in the **video assistant**: right-click the template. Your own **export
presets** in the export dialog are deleted with the **✕** on the preset (click twice).

### How do I change the title in the video?
In the Animator under **„Overlays“**: the editor shows the text lines at the top; „Name in the list“ is only the overlay's
name in the list, not the text in the picture. Quicker: **double-click the title in the preview** — the cursor goes
straight into its line.

### The video export hangs at „Track is loading“ or says „The map service … is not responding“ – what can I do?
Usually a firewall, a VPN, a company proxy or a web protection cuts the connection to the map services. Since v0.9.804
the export starts anyway and tells you when map parts are missing. If it still fails, start the export without the VPN
or with the web protection briefly off, or choose another map style (e.g. Satellite). More below under the note „The map
service … is not responding“.

### A video in the large view only plays with sound, no picture – what can I do?
Nothing to set: since v0.9.858 GPS Studio notices this itself and converts the video once into a playable copy (a few
seconds, depending on its length); then it plays with picture. It happens mostly on Windows with videos in HEVC (H.265),
as recorded in 4K by DJI cameras (e.g. Osmo Pocket 3), GoPro and many phones — Windows can't show HEVC without the
“HEVC Video Extensions” from the Microsoft Store. Your original stays untouched; for the animation and the video export
GPS Studio uses its own still frames anyway, so the problem doesn't occur there.

### Which files can I read in?
Besides GPX also FIT (Garmin, Wahoo, Coros, Suunto), TCX, KML/KMZ, GeoJSON, NMEA, IGC (flight recorders), the subtitle
files of DJI drones (`.srt`) and GPS files of dashcams (`.dat`, e.g. Vantrue) — the app converts them to GPX when loading
(table in chapter 2b). Not yet: CSV tracks and GPS that only sits inside the video itself (e.g. Viofo dashcams, Insta360
or GoPro). Photos with GPS become a tour via „Tour from photos“ (see above).

### Does GPS Studio run on my computer?
Yes, on every Mac with Apple Silicon (M1 or newer) and on Windows (64-bit). Older Intel Macs are not supported, the app
does not start there. There is no ready-made download for Linux; the app runs there from the source code (instructions in
chapter 1).

### Why is the satellite image blurry in some places?
Because only the free Sentinel-2 satellite image exists there (10 m per pixel, from 2016); really sharp are the official
aerial photos many countries offer for free (list under „Which official aerial imagery is behind ‚Satellite (free)‘?“). When
you are in such an area, the app tells you. It gets sharper with the MapTiler satellite (free key, see „Getting a MapTiler
key“) or with a map style with names and paths.

### Why is there no satellite image from Google or Apple?
Because Google and Apple only release their satellite images for their own apps and services, not for other programs
like GPS Studio. GPS Studio only uses sources that explicitly allow use in your videos: official aerial photos,
Sentinel-2 and MapTiler with your own key.

### I changed a keyframe by accident – how do I get it back?
With **⌘Z** (Windows: **Ctrl+Z**) — one press brings the keyframe back exactly. While a keyframe is selected it takes
over every map movement, and at the bottom it says „Keyframe #n takes over the map“. If you only want to look around,
first click an empty spot of the timeline next to the keyframes.

### Where does a photo end up after I changed its capture time?
It stays where it is and keeps its name — only the time inside the file changes. Before that GPS Studio backs up the
originals in the app folder (`_backups_photos`). The app does not sort files into folders by date.

### When clearing duplicate files nothing ends up in the trash – why?
Because NAS and other network drives usually have no trash; the app then leaves the files where they are and tells you.
Choose „to folder ‚Duplicates (GPS Studio)‘“ for them — nothing is ever deleted for good.

### Will I see places and descriptions in Lightroom afterwards?
Yes, GPS Studio writes position and description into the file (EXIF, IPTC, XMP) and for RAW files also into the `.xmp`
sidecar. If the photos are already in Lightroom, it picks up the change only after **„Metadata → Read Metadata from
Files“**.

**Technical questions:**

### Content search (SigLIP 2): what exactly happens?

**New photos first (since v0.9.794):** photos that have just arrived — through the import assistant or when reading in — are captured by the content search before all others. If the long first capture of your whole archive is running, it moves the new ones forward at the next batch; yesterday's photos can be found via “sunset” or “summit cross” after minutes, not hours. At the end, the import assistant tells you whether content search is running or where to switch it on.
Content search finds photos by what is in them — “sunset”, “dog on the beach”, “glacier” — in any language. An image model looks at every photo once for this.

- **Which model?** **SigLIP 2** by Google, an open model (Apache licence). It runs **only on your computer** — no photo leaves it, no account, no cloud.
- **What happens when I switch it on?** The app downloads the model **once** (*Standard* ≈ 500 MB, *Large* ≈ 1.6 GB; from reisezoom.com, otherwise from Hugging Face) and checks the checksum. Then it looks at each photo once (at 600 px) and stores a short description in numbers — the “vector”. Searching later only looks at these vectors; that takes a fraction of a second.
- **Where is what stored?** The **model** lives outside the app, in the app folder: Mac `~/Library/Application Support/Reisezoom GPS Studio/inhaltssuche/`, Windows `%APPDATA%\Reisezoom GPS Studio\inhaltssuche\`. The **index** (the vectors, about 1.5 KB per photo) lives in your **library** in the folder `inhaltsindex/`.
- **What happens if I copy a new version of the app over it?** **Nothing is lost.** Model and index are not inside the app; the new version finds both and downloads nothing again. Only if a later version brings a **different** model does it download that once and recognise the photos again — the index remembers which model built it. The old one stays until you delete it.
- **And on another computer?** The index moves with the library. Each computer downloads the model once itself.
- **When are photos recognised?** In the background while you keep working. Since v0.9.790 in its own run after reading — first the grid, then the search — and gently at the system's background level: if you work on something else (video editing, Animator), it steps back. It pauses while a video renders or photos are being read.
- **Where do I see the progress?** In the Archive under **Media** in the sidebar (line with 🔍: “Image content captured: … of … photos”) and under **Settings → Library & cloud → Content search in photos**.
- **Switch off or delete?** Under **Settings → Library & cloud → Content search in photos**. “Delete model and index” frees the space; your photos stay untouched.

### How do I get new versions? (since v0.9.280, without reinstalling since v0.9.732)
On startup the app checks in the background whether a newer version is available (at most every 12 hours). If so, a slim bar appears at the top, **"New version vX.Y.Z is available"**, with **Update now** and **What's new?**; the **✕** dismisses the notice for this version. To check right away, use **Help → Check for Updates …** (or the About dialog) — the update window opens with the result.

**Updating without reinstalling (since v0.9.732):**
- **Mac:** **"Update now"** downloads the new version, checks its checksum and signature (it must come from the same developer) and then shows **"Restart now"**. GPS Studio quits, swaps itself and restarts after a few seconds. Your projects and settings stay as they are; the old version ends up in the **Trash** (in case you want to go back). Requirement: GPS Studio lives in the Applications folder and your user may write there — otherwise the window offers **"Download"** as before.
- **Windows:** **"Update now"** downloads and checks the installer; **"Install now"** closes GPS Studio and starts the usual installer, which replaces the old version (Windows asks for administrator rights).
- **Linux:** update from the source code (git pull), as for the installation.

The update check fetches a small file from reisezoom.com; this produces the usual server log data like any website visit — no IDs, no telemetry.

**The automatic check can be switched off** (⚙ Settings → “Check for a new
version at startup”). Off means: the app makes no network connection on its
own — it only fetches maps when you display one, using your own Mapbox
account. The manual button in the About dialog keeps working.

### How can I support the project? (since 07.09.2026)
The **About dialog** (logo top left → "About") has buttons for supporting:
PayPal for the development of the app (covers developer account, signing,
servers), and below them the free services the app runs on without any key:
OpenStreetMap Foundation, FOSSGIS e. V. (runs the routing and address services),
OpenFreeMap (vector maps) and MapLibre (the map library). They live on donations
and members — any support there also keeps this app free.

### "Really open?" on the first launch (macOS)
macOS shows this prompt for **every** app downloaded from the web, signed ones included — confirm it
once and never again. Since v0.9.4x the app is **signed and notarized by Apple**; the old
"unidentified developer" block with the right-click trick is gone. If it still appears, the file
was not downloaded completely — download it again.

### "Allow GPS Studio to find devices on local networks?" (macOS)
macOS (since 15) asks this the first time you start a build with a new
signature — for example after switching to the notarized version from the
DMG. **The app does not scan your network.** The trigger is the built-in tile
server: since v0.9.651 the map preview loads the government aerial imagery and
the terrain through a small server on `127.0.0.1` (the computer talking to
itself), and WebKit reports that first connection as "local network" even
though it never leaves the machine. Apart from that the app only talks to the
map services on the internet. **"Allow" is harmless** and needed so the preview
receives tiles. If you chose "Don't allow" and see an empty map: System
Settings → Privacy & Security → Local Network → enable GPS Studio. If you leave
the dialog open for a long time, the app looks frozen — it is only waiting for
your answer.

### "GPS Studio would like to access Apple Music and your media library" (macOS)
This appears while the photo library is indexing **videos**. **The app never
touches your music.** The trigger is the preview image: for a video, GPS Studio
first lets QuickLook draw a frame (`qlmanage`), because that costs about four
times less than decoding it ourselves — and QuickLook loads Apple's media
components to do it. macOS then attributes the question to whoever called
QuickLook, which is us. **"Don't Allow" is the right answer:** nothing is lost,
because wherever QuickLook gives up, the built-in video decoder steps in. macOS
remembers your answer, so the question won't come back.

### "Windows Defender protected your PC" (Windows)
The same problem on Windows. **"More info" → "Run anyway"**.

### An antivirus deletes GPS Studio or reports "IDP.Generic" (Windows)
This is a false alarm. Detections like "IDP.Generic" (Norton) are not a known piece of malware but a guess based on the
behaviour of an unknown, unsigned program. Older versions of GPS Studio on Windows started two small Windows programs
(for the computer ID and to open the log file); the current version no longer starts any other program. Fix: **restore**
GPS Studio from the antivirus **quarantine** and add it as an **exception**, or download the current version again. You
can find the log file without the app in Explorer at `%APPDATA%\Reisezoom GPS Studio\logs\app.log`.

### Windows blocks GPS Studio: "Smart App Control"
This happens because the Windows version of GPS Studio is not signed (yet). If **Smart App Control** is switched on in
Windows 11, it blocks such programs without a "Run anyway" option — often only after a while, because it first just
observes and then switches itself on. Fix: **Windows Security → App & browser control → Smart App Control settings →
Off** (if “Check apps and files” is greyed out with the note that Smart App Control manages it, Smart App Control is on). GPS Studio then starts again; Windows Defender and SmartScreen keep protecting the PC. On current Windows 11
versions (from the April 2026 update) the feature can be switched back on there later; on older versions that was only
possible by reinstalling Windows. If you don't want to switch it off, you can use the **web version** of GPS Studio in
the browser.

### GPS Studio won't start on Windows: error mentioning "Reisezoom Tour Maps"
Before v0.9.856 the start failed when the Windows **Pictures** folder wasn't in its usual place, for example because OneDrive backs it up or it was moved to another drive. Since v0.9.856 GPS Studio asks Windows for the real Pictures folder. If that still can't be used, tour maps go into the app folder and GPS Studio starts normally. Fix for older versions: just update to the new version.

### The first Animator render takes a long time
On the very first render the app downloads Chromium once for the map render pipeline (~150 MB). A modal appears with a progress indicator. After that, every further render starts right away.

### Notice "The map service … is not responding" (since v0.9.727)
The map shows this when a map service fails to deliver tiles several times in a row (server error or no connection). Parts of the map are then missing. What helps: wait a moment and move the view slightly, or pick another map style. Single cancelled tiles — for example while a very long tour is fitted into the view — no longer trigger the notice; before v0.9.727 it sometimes appeared for no reason.

### "Mapbox token missing" on the render
Only the **Animator render** needs the token. Tour Map, Web Map, Geotagger, GPX Inspector and Data Animator run without one — the Tour Map then draws with an OpenStreetMap style instead of satellite or 3D (since v0.9.406). Enter it in the ⚙ modal (on the Mac also with Cmd+,); how to get a free one in two minutes is explained in chapter 2.

### My RAW format isn't recognized
Currently supported: CR3, CR2, NEF, ARW, RAF, RW2, ORF, DNG, PEF, RWL, SRW, HEIC, HEIF. If your format is missing: mail Marc, probably easy to add.

**HEIC and RAW need nothing extra.** iPhone photos (HEIC) work out of the box since v0.9.57, RAW since v0.9.61: both the decoder plugin (`pillow-heif` with libheif) and **ExifTool** are built into the app bundle on macOS and Windows. You install nothing. Only on **Linux** (running from source) do you get ExifTool from the package manager — the commands are in chapter 1.

### The render eats hours / seems to hang
**Small window (since 25.09.2026):** if the progress stops at "Opening project …", the display now says what it is waiting for (e.g. "loading 1 sign image"). A sign image that does not load no longer blocks the render after 30 s. If the preview is very small (under 640 px wide, e.g. with a small app window), GPS Studio still renders at 640 px width: same framing, but lines, text and the attribution are fine instead of coarsely enlarged.

An Animator render at 4K with 30 fps × 17 sec = 510 frames. Per frame ~3-5 seconds with terrain enabled = ~30 min realistic for a 17-sec video.

Since v0.9.286, at **4K** there's additionally **supersampling (anti-shimmer)**: the image is computed larger internally and cleanly downscaled so that fine satellite detail doesn't shimmer during the pan. This makes 4K renders **a bit slower**, but noticeably calmer. 1080p is not affected — if you need speed and can do without the last polish, render in 1080p.

At the end, ffmpeg's `+faststart` phase takes another 2-3 min (the file size stays constant — **this is not a hang**, it's the Mapbox encoder finalizing).

### Does the app remember my settings? Can I set defaults?
Yes, in two tiers:

- **Per track:** every route remembers its **own** settings (style, color, pitch, overlays, keyframes, photos, "Smooth map" …). Open the same track again later and everything is as it was last. The track is recognized by its **content** (not by the filename).
- **For new tracks:** a **new** track normally starts with the factory settings. If you always want the same look, go to **Settings** → **"Save current settings as default"**. From then on every new track adopts your look. With **"Reset to factory settings"** you go back to the shipped state. Existing tracks stay untouched in doing so. Track-specific things (keyframes, trim, photo selection) are deliberately not adopted as defaults. Quicker right after a render: the “Video done” window (Tour Map too) has **“Keep this look for new tracks”** — one click, same effect. Since v0.9.689 this is a **template** with ★ (“My default”, Archive → Templates) — see “🧩 Templates” above.

### My 4K video shimmers slightly ("like the wrong shutter speed")
This was a known issue up to v0.9.286 and is now fixed (tile cross-fading turned off + supersampling + a slight map blur against the texture shimmer). If you still have an old video: just re-render it with the current version.

You control the strength via the **"Smooth map"** slider in the **video settings** (Animator). The default is a subtle value that removes the shimmer without making the map mushy. If the map is too soft for you → slider down (0 = off, sharpest map). If there's still shimmer → slider up. Takes effect only on 4K renders and **since v0.9.882 only on aerial maps** (free satellite, MapTiler and Mapbox satellite); OpenStreetMap, OpenTopoMap and all other maps always stay sharp. Statistics, numbers and the track line stay sharp anyway.

### My video looks softer or paler than the preview – what can I do?
Short answer: use the current version, compare at 100 %, and export in SDR unless you have an HDR project.
- **Current version (since v0.9.877):** At some window sizes, for example on laptops with strong Windows scaling, the map in the video was drawn one pixel too narrow and stretched soft; the overlays stayed sharp. And "Highest quality" made the lettering on raster maps (OpenStreetMap and others) half as large. Both are fixed.
- **Map lettering (since v0.9.877):** The animator and tour map preview load raster maps (OpenStreetMap, aerial images …) at the same step as the video. Place and street names there are as large as in the finished video, also on screens without scaling. Exception: with preview quality "brisk" or "fast" the preview shows the map coarser, with larger lettering.
- **Compare at 100 %:** In full screen, video players often stretch a 1080p video to the screen width, 1.5 times and more on a large or high-resolution screen. Any video then looks softer than the preview. A fair comparison is at original size, or a 4K export.
- **Pale or grey:** If **HDR · HLG** or **HDR · PQ** is chosen under colour space, the video looks flat in players without HDR display. For normal videos choose **SDR (standard)**; HDR only pays off in an HDR timeline.

### Can I use the command line with a library on a NAS?
Yes. The command line only reads the library and writes nothing into it: the copy of the tour, the project and
intermediate files stay in a temp folder on your computer (since v0.9.849). For automated jobs, point `--out` at a local
disk and pass the tour as a GPX file or by its `id` from `gpsstudio tours`. Older versions logged “[dateischutz]
VERWEIGERT …” for intermediate files in the library, and those files could stay behind — files with `.tmp` in their
name under `touren/` and `bilder/karten/` can be deleted. `--library` needs a folder that already is a GPS Studio
library (with `bibliothek.json`); the command line does not set up an empty folder as a library.

### A command-line render stops at “trial run in step mode” – what can I do?
Usually GPS Studio is still loading terrain data from the internet. Before the first frame the render fetches the
heights for the camera path; on a slow or blocked network this takes a while. Since v0.9.862 the progress and the log
file say what it is waiting for (“loading terrain heights for … camera points”, “camera avoidance: terrain tiles … of
…”, “calculating camera path … of …”), and it only gives up when nothing has moved for three minutes. The log file
also names the graphics of the render browser (“Grafik im Render-Browser: …”) — if it says SwiftShader or another
software renderer, the render runs without a graphics card, for example on Windows in an SSH session, and is much
slower. Check that the computer can reach the internet in that session (the terrain data comes from Amazon Web
Services), and send me the log file if it still hangs.

### The track is positioned wrong on the map
Probably a time-zone problem: the photo capture time doesn't match the GPX track time. Solution in the Geotagger:
- move the offset slider until the markers land where they belong
- choose the **camera time zone** in the offset dialog (✎) — when the images are off by exactly whole hours (typical for foreign trips with cameras that lack a time-zone tag, e.g. Olympus/OM)
- or set a reference photo (see the Geotagger workflow)

### At the top appears "Source file not found — is the drive mounted?" (since v0.9.305)
Your most recently loaded GPX file is currently not readable — usually because the **external drive was unplugged** or the file was moved/deleted. Reconnect the drive (the banner disappears on the next load) or click **"Choose file again"** and pick the GPX anew. As long as the banner is up, the Tour-Map, Data Animator and Geotagger can't build the track.

### How do I report a bug?
**Help → 📧 Feedback / bug report to Marc** — everything pre-filled (see section 7).

---

## 11 · Keyboard Shortcuts (macOS)

### General

| Shortcut | Action |
|----------|--------|
| `Cmd + ,` | Open settings |
| `Cmd + Q` | Quit the app |
| `Cmd + M` | Minimize the window |
| `Cmd + W` | Close the window (the app keeps running in the background) |

### Undo / Redo (since v0.9.66/67) ⭐

| Shortcut | Action |
|----------|--------|
| `Cmd + Z` | Undo the last action |
| `Cmd + Shift + Z` | Redo |

Each module has its **own undo stack with 50 steps**:

- **Animator:** set/delete/move keyframes, trim handles, intro/animation/hold values, keyframe-editor toggle.
- **Tour-Map:** all sidebar settings (line color, width, glow, stats-box position, pin size, map style…).
- **Geotagger:** the photo offset slider, the reference point, "Include subfolders". **Not** undoable: GPS tags already written into photos — no worry, though, since since v0.9.372 it always writes into copies and the originals stay untouched (unless you deliberately choose the original folder + confirm overwriting).

When switching between projects, the undo stack of the affected module is cleared (there's no "undo" across project boundaries).

During a continuous drag (dragging a slider, moving a trim), **one** undo snapshot is stored per "edit session" (throttle 800 ms). Discrete actions like a KF snapshot or a checkbox click push immediately.

### Animator timeline

| Shortcut | Action |
|----------|--------|
| `←` / `→` | 1 GPS point forward/back |
| `Shift + ← / →` | 10 GPS points forward/back |
| `Home` / `End` | track start / end |
| `Space` | test run start/stop |

On Windows/Linux, `Ctrl + …` instead of `Cmd + …` accordingly, and `Ctrl + Y` additionally for redo.

---

## 12 · Known Limitations (as of v0.9.628)

- **macOS**: Apple Silicon only (M1/M2/M3/M4) — no Intel Mac
- **The Windows build is not signed** → SmartScreen speaks up once (macOS is signed + notarized)
- **Video overlay** — laying live values over an existing MP4: not built yet. That is why the "Overlay" tab is labelled "soon". Until then, render in the Animator with **"Animation without map (alpha channel)"** and put the `.mov` over your footage in your editing program — the result is the same.
- **Your own font files** cannot be loaded; you choose from the built-in ones. You can still get a **logo** into the picture: as an image in a waypoint sign.
- **Auto-tag via image recognition** is only available on the Mac (Apple Vision).

**What used to be here and no longer applies:** several tours in one video work since v0.9.539 (merging), v0.9.544 (ghost tracks) and v0.9.557 (swarm — up to 96 tours at once). Since v0.9.166 photos can be placed freely on the map instead of only snapping to the nearest track point.


---

## Cloud archive — your library on your own server

**Optional. Without a cloud, GPS Studio works exactly the same — nothing goes
online and the keychain is never touched.**

Since v0.9.640 the cloud is a **copy of your library**. What goes up: your
tours (each version separately), the tour register, your projects, your own
input (tags, favourites, notes, custom names, colours, collections) and the
cover images you chose. Everything is encrypted before it leaves your machine.

**What does NOT go up:** the archive database (it is rebuilt from the tours),
preview and map images (those come from Mapbox) and your photos — they are
yours and never lived inside the app.

### Second computer

*Load library from the cloud* fetches everything missing there: tours,
projects, collections, your input. Anything already present is not
overwritten. Afterwards your archive looks like it does on the first machine.

This is also your way back after a loss: if the database is gone, the library
alone is enough — the tours are taken into the archive from it.

### Setting it up

You need any web space with **PHP 7.4 or newer** — nothing else, no database,
no service, no subscription. In the settings GPS Studio puts the file
**`rz-cloud.php`** on your desktop; upload it to your server and give the app
its address. That is all.

The server never sees your data: everything is encrypted on your machine
before it goes up. It stores blobs whose names it cannot read. Only you have
the key — it lives in your keychain. You need it for a second computer; the
settings can show it to you.

### Tidying up

*Remove unknown* discards whatever does not belong to your library — for
instance data from an older version of GPS Studio. Two clicks, and it lands
in the server's trash, not in nothing.

**Nothing is ever deleted automatically.** With two computers, "up there but
unknown here" usually means "from the other machine". Tidying up is always
your explicit decision.

## 13 · Support & Contact

- **Bug reports & feedback**: Help → 📧 (see section 7) or directly `marc@reisezoom.com`
- **Blog & updates**: [reisezoom.com](https://reisezoom.com)
- **YouTube channel**: [@reisezoom](https://www.youtube.com/@reisezoom)

Have fun rendering! 🚀

<p align="center">
  <img src="GitHubAssets/AIPLAY_banner_4_brand.png" alt="AIPLAY Studio: a creative studio that lives on your computer." width="100%">
</p>

<h1 align="center">AIPLAY Studio</h1>

> **RunPod preview:** keep the studio on your PC and render from the normal Images and Video screens on your own GPU Pod. Start with `npm run start:remote` or **AIPLAY RunPod.cmd**. New users can follow the [beginner quick start](docs/RUNPOD_QUICKSTART.md); technical setup, tests and limitations are in the [complete guide](docs/RUNPOD_SETUP.md). The contributor reports live RunPod validation of checkpoint images and LTX 2.5 text-to-video; see the complete guide for the tested scope and limitations.

<p align="center">
  <b>Make a song. Make it yours.</b><br>
  Generate the track, shape its score, mix it in the DAW and bring it to the screen.<br>
  Free, open source and local first. Use the UI or your own MCP assistant.
</p>

<p align="center">
  <a href="https://github.com/Senzube4n/AIPLAY-Studio/releases/latest/download/AIPLAY.Studio.Setup.exe"><b>Download for Windows</b></a>
  &nbsp;·&nbsp; <a href="docs/LINUX_INSTALL.md"><b>Download for Linux</b></a>
  &nbsp;·&nbsp; <a href="docs/macOS-install.md"><b>macOS preview</b></a>
  &nbsp;·&nbsp; <a href="https://senzube4n.github.io/AIPLAY-Studio/#quick-tour">31-second Studio tour</a>
  &nbsp;·&nbsp; <a href="#yue2-music-only-quickstart">Quickstart</a>
  &nbsp;·&nbsp; <a href="INSTALL.md">Full install</a>
  &nbsp;·&nbsp; <a href="docs/STUDY_GUIDE.md"><b>Community guide</b></a>
  &nbsp;·&nbsp; <a href="docs/YUE2_GGUF.md">YuE2 guide</a>
  &nbsp;·&nbsp; <a href="docs/DEEP_DIVE.md">How it works</a>
  &nbsp;·&nbsp; <a href="https://github.com/Senzube4n/AIPLAY-Studio/archive/refs/heads/main.zip">Source code (for developers)</a>
</p>

<p align="center">
  <b>Senzu’s build</b> is the original and the default during setup.
  <b>Bucky’s build</b> is an optional fork you can select deliberately.
</p>

<p align="center">
  The installer is currently unsigned. If antivirus quarantines it, keep it quarantined and use the <a href="INSTALL.md#if-antivirus-blocks-the-installer">source-install alternative</a>; do not disable protection.
</p>

**Windows Setup 1.5:** download a fresh copy from the button above. It keeps
the installer file when it closes and installs locked npm dependencies without
running dependency lifecycle scripts. It checks
required files and startup imports before replacing an install. If an older
installer left a `shared` module missing, reinstall into the same folder;
settings, songs and models are kept. [Repair guide](INSTALL.md#if-the-launcher-says-a-shared-module-is-missing).

Setup downloads the current `main` of the build you choose. The GitHub release
date belongs to the installer, not the Studio code it downloads. **Update** in
the launcher keeps your selected repository; a Git checkout pulls its own
tracking branch.

**Linux:** desktop packages for Intel/AMD x64 and ARM64 bring their own Node.js.
Install the `.deb`, then open **AIPLAY Studio** from the application menu.
Studio downloads and opens its launcher; engines and models remain optional.
[Linux installation, updates and compatibility](docs/LINUX_INSTALL.md).

**macOS preview:** drag the Apple silicon or Intel app from its `.dmg` into
Applications. It supplies Node.js for Studio and the DAW. The preview is
ad-hoc signed, without Developer ID signing or notarization; macOS may block
it. Local engine/model support is separate.
[macOS installation and limitations](docs/macOS-install.md).

<p align="center">
  Runs on <b>NVIDIA</b>, <b>AMD</b>, <b>Intel Arc</b> or just your <b>CPU</b>.
</p>

---

AIPLAY Studio connects the pieces of a creative project: **song → score and DAW
→ cover and vectors → video, VFX and 3D**. Start with lyrics and a style, compare
different takes, edit the musical idea, then build its visual world in the same
app. You can work by hand or let an MCP assistant use the same project tools.

Local generation needs no Studio account or per-render credits. Optional hosted
engines and API assistants send the inputs they need to your chosen provider;
paid services use your own key. Software is Apache-2.0. Each model has its own
licence, shown before installation.

## Current updates

- **Community study guide:** a 20-page screenshot guide to Linux/macOS/Windows
  installation, YuE2, H3 reference settings, MOSS options and full projects.
  Open **Community guide** on Studio's Home screen or **About → Getting started**.
  [Read the guide and download the offline pack](docs/STUDY_GUIDE.md).
- **MOSS-Image recipes:** Standard, optional Spectrum and 4/8-step presets,
  Kromoss, and direct 2048 × 2048 HiRes generation. This is a text-to-image
  path; Standard remains MOSS's default. Qwen Image 2.1 remains the automatic
  picture choice and the reference/editing engine.
  [MOSS guide](docs/MOSS_IMAGE.md) · [Spectrum setup](docs/MOSS_SPECTRUM_SETUP.md) ·
  [Kromoss and HiRes](docs/MOSS_KROMOSS_HIRES.md).
- **H3 REF2V Turbo V1.1:** eight-step reference renders prefer V1.1 when
  installed, with V1.0 as fallback. In one matched Singularity V2 comparison on
  an RTX 4070 Ti SUPER 16 GB at 1344 × 768, 124 frames at 24 fps and eight steps,
  running time fell from
  **260.611 s to 246.861 s (5.276%)**. The sampled result changed more of the
  reference scene; this is one pair, not a general speed or quality ranking.
  [Recipe and comparison](docs/H3_REF_TURBO.md).
- **Video favourites:** star saved clips and filter the library to **Starred**,
  through the UI or MCP, while keeping their media and render history.
- **Guided Hugging Face setup:** connect in the browser for optional LTX 2.5,
  check publisher access, then approve installation. A read token remains an
  option; publisher terms and access approval still apply.
  [Local model setup](docs/LOCAL_MODEL_SETUP.md).

One local MOSS comparison at 1024 × 1024 on an **RTX 4070 Ti SUPER 16 GB**
recorded resident-model means of **16.920 s for Standard**, **12.375 s for
Spectrum H1** and **4.988 s for Turbo 4**, each over two new prompts. These are
different recipes; faster drafts can change detail and composition. See the
[comparison settings and first-load timings](docs/MOSS_IMAGE.md#local-comparison-22-october-2026).

<p align="center">
  <img src="GitHubAssets/AIPLAY_banner_1_make-music.png" alt="The Music screen: lyrics, styles and a library of finished songs." width="100%">
</p>

**Only want music? You are in the right place.** Music only is a launch mode of
this same app, **not a separate GitHub repository or edition**. To make songs
with native YuE2 GGUF you do not need ComfyUI, Python, MiniMax or any image and
video models.

**No strong graphics card?** Two ways, in this order:

1. **Ask a friend with a strong card to render for you.** It is free. In Full
   Studio, add each other once on **Collab**, then press **Ask friend** beside a
   scene (Production → Video clips) and send them the sealed file it makes; they
   send the finished clip back as a file for you to look at before you keep it.
   Nothing connects to anybody: you pass the files on however you already send
   files. It lends video scenes, not songs, one scene per sealed file. Lending
   is built but not yet tried between two PCs. See [Ask a friend to render](docs/FRIEND_RENDERING.md)
   and [Collab](docs/COLLAB.md).
2. **Or pay for a service with your own key.** Both are off until you switch
   them on, and paid work requires spending confirmation. Studio uses only a key typed into
   Studio on your Windows account, never one from another program or an
   environment variable, and each key card says when it was saved and by which
   copy of Studio.
   - **Songs:** Full Studio's hosted engine runs MiniMax Music 3 on your own
     fal.ai key, with a monthly cap. Paste the key in **Settings → No strong
     graphics card? → Hosted engine**.
   - **Pictures, clips, sound and 3D:** the launcher's **Use Comfy API** mode
     runs hosted models through
     [Comfy Router](https://docs.comfy.org/development/comfy-router/quickstart)
     on your own Comfy API key and credits, with no ComfyUI and no card. Get a
     key at [platform.comfy.org](https://platform.comfy.org/profile/api-keys),
     choose **Use Comfy API** in the launcher and paste it on the page, or run
     `npm run start:cloud`. That mode has no Music, Production or Collab screen,
     so a music video still needs Full Studio. Full Studio and Music only never
     spend Comfy credits.

## YuE2 music-only quickstart

Works on **Windows x64 with any card**: setup picks audio.cpp's CUDA build on
NVIDIA, its official Vulkan build on AMD and Intel, and its CPU build when there
is no graphics card at all.

**You need:** Windows x64. Setup.exe brings its own Node.js 20 or newer when the PC has none; from the
source ZIP you install [Node.js 20 or newer](https://nodejs.org) yourself. On NVIDIA you also need
a CUDA 13.3-compatible driver and, if it is missing, the
[Microsoft Visual C++ v14 x64 Redistributable](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist).
The Vulkan and CPU builds bring their own.

1. **Download and run [AIPLAY Studio Setup.exe](https://github.com/Senzube4n/AIPLAY-Studio/releases/latest/download/AIPLAY.Studio.Setup.exe)**.
   The installer is currently unsigned. If antivirus blocks it, use the
   [source-install alternative](INSTALL.md#if-antivirus-blocks-the-installer).
   Choose **Senzu's build**;
   then choose a folder, where the default is right. No
   admin prompt.
   (Developers: the [source ZIP](https://github.com/Senzube4n/AIPLAY-Studio/archive/refs/heads/main.zip) works too; open the extracted folder,
   not the ZIP viewer.)
2. **Start AIPLAY Studio** from the shortcut Setup made (it is `AIPLAY Studio.exe`;
   from the ZIP, double-click that file or `AIPLAY Studio.cmd`) and choose
   **Music only**. The first run installs what the app needs, then opens Studio
   in your browser. Keep the launcher running while you work.
3. Go to **Models → Review Q4 / Q8 setup** and pick **Q4_0** (smaller, the
   default) or **Q8_0** (optional, higher precision). Read the size and licence,
   accept if you agree, and click **Install**.
4. Open **Music**. A new install opens it on **Simple**: choose one of the
   **Presets…** and press **Make song**. To write your own words, press
   **Advanced**, fill in **Lyrics** and **Style**, and press **Create**.
   Finished songs appear as WAV files in the **Library**.

**What gets downloaded?** About **2.93 GB** of model files for Q4 (**4.53 GB**
for Q8). The separate native runtime is about **833 MB on NVIDIA**, **58 MB for
Vulkan** or **24 MB for CPU**. Nothing downloads until
you take an explicit action: picking a model or asking for a song never starts
a download on its own. Q8 has not been benchmarked or listening-tested in
Studio yet, so treat it as optional rather than a guaranteed upgrade.

**Prefer a terminal?** In the extracted folder:

```text
npm ci --omit=dev
npm run start:music
```

**Already running Studio?** Update the same checkout. Let running songs finish
and close Studio before switching modes, because both use
`http://127.0.0.1:4173`. Choose **Full Studio** in the launcher when you want
the whole suite.

**Good to know:** one Q4 test on an RTX 4070 Ti SUPER 16 GB made 49.4 seconds
of audio in 22.0 seconds. A minimum amount of graphics memory has not been
certified yet. The YuE2 weights' licence file reads **CC BY-NC 4.0**; the
model's authors have said individuals may sell what it makes and companies need
a commercial licence (15 Sep 2026), and Studio's label follows that statement.
Read the [hardware notes, troubleshooting and licence details](docs/YUE2_GGUF.md)
before you publish or sell anything; the label is not a ruling on every song you
make.

## What you can make

<p align="center">
  <img src="GitHubAssets/AIPLAY_banner_2_song-to-video.png" alt="One studio: from a song on the Music screen to a video on the Studio timeline." width="100%">
</p>

Keep developing the idea after the first render. Full Studio brings music,
editing and visual production together; optional engines have their own setup
and hardware requirements.

| | |
|---|---|
| 🎵 **Music** | Generate songs from lyrics and a style with native YuE2 GGUF, Python YuE2, ComfyUI YuE2, MiniMax Music 3 or [ACE-Step 1.5](docs/DEEP_DIVE.md#ace-step-15). Model-specific controls cover references, continuation, covers and instrumentals where supported. Queue different seeds and keep the results in your library. |
| ☾ **Batch & schedule** | Open it from Music to collect different song ideas with their own exact lyrics, styles and engine settings. Choose takes per idea, review the queue and start now or at a later time. Studio must be running and the computer awake; songs render one at a time. [Batch guide](docs/music-workbench.md#batch--schedule). |
| ♩ **Follow the score** | Open a saved score in the main fullscreen player: note highlights, Follow scrolling and timing adjustments. Edit ABC, print notation or export MIDI. Generated notation timing can drift from the recording. |
| 🎛️ **Local accompaniment** | Generate a backing part for 1–16 bars of one track with Magenta RealTime 3. Preview it with the source or solo, then add a separate muted track. [Experimental setup and limits](docs/MAGENTA.md). |
| 🎹 **DAW to AI takes** | Edit melody notes in the piano roll, preview their YuE2 ABC, then generate **2 or 3 alternatives** for reviewed bars against a compatible saved Python YuE2 song. Keep the rest of the recording, with **80 ms blends at the seams**; compare before keeping. This is background generation, not instant note-level audio inpainting. [Workflow and limits](docs/daw-passages.md). |
| 🎧 **Takes** | Compare **2, 4 or 8 saved recordings** with loudness-matched playback, switch A–H at the same time position, save a favourite and inspect exact receipts and choice history. This compares saved audio; new songs are queued separately. [Take comparison](docs/take-comparison.md). |
| ✨ **Shared cues** | Place one cue at a musical bar/beat/tick. Preview a dry impact or 909 kick with a flash, then Apply to the DAW and VFX composition or Undo. Explicit alignment keeps the two timelines understandable. [Shared cues](docs/shared-cues.md). |
| 💬 **Chat and Simple mode** | Describe the song you want in plain words and let the assistant write the lyrics, style and title for you. |
| ✨ **Enhance and galleries** | One click turns a rough style line or lyrics into a fuller one. Save the ones you like and reuse them later. |
| 🎰 **Genre Roulette** | Spin six reels (genre, vocals, instrument, mood, rhythm, production) when you have no idea where to start. |
| 🖼️ **Covers, layers and vectors** | Generate with [MOSS-Image and its optional presets](docs/MOSS_IMAGE.md), or use Qwen Image 2.1 for references and edits. Use the layer image editor for masks, selections and text. Trace a raster to SVG, review detail crops and clean selected geometry through the UI or MCP. [Vector workflow](docs/vector.md). |
| 🎬 **Video and Production** | Generate clips with routes including [H3 REF2V Turbo V1.1](docs/H3_REF_TURBO.md), star favourite takes, or plan a whole project on **Production**: scenes, cast, reference sheets, storyboards, saved takes and a timeline to finish. For a series, carry the bible and chosen references between episode projects. Block a camera in Blender for the render to follow. |
| 🌀 **Reactive** | Pictures that move with a song: cut on the beat, pulse with the bass, flash on the hits. Five cut-and-dissolve styles run on the compositor alone and work on any card, AMD included. Two more repaint a clip frame by frame so the figure moves and the look turns with the music, with a black circle that opens on the bass. |
| ⚭ **Collab** | Make an episode with friends, and **lend each other a graphics card**. A project or one scene travels as a sealed file addressed to one person; an order asking a friend to render a scene carries four words and nothing else, and the take comes home to quarantine for you to adopt or throw away. Nothing on the screen opens a connection and there is no server in it. See [COLLAB.md](docs/COLLAB.md). |
| ◎ **Community sessions** | Open the pinned **Community** entry to find public live listening rooms and upcoming events, or borrow a style pack for your next song. Browsing does not publish your local creations. |
| ✂️ **Edit, mix and finish** | A timeline editor, a VFX compositor and a DAW with recording, piano roll, instruments, insert racks, sends and returns. Install native **VST3 effects**, control their parameters through the UI or MCP and hear the same chain in playback and export. Master with EQ, dynamics and stereo tools; inspect loudness, true peak, reference differences and delivery checks. [Plugin guide](docs/daw-plugins.md). |
| 🧪 **Native workbench** | Optional YuE2 planning and saved-stage replay, dataset preparation and adapter training, audio-to-MIDI/DAW import and processing previews. Advanced tools have separate runtime and model requirements; the current native planner/trainer needs NVIDIA CUDA. [Workbench guide](docs/music-workbench.md). |
| 📚 **More** | Audiobooks in Production, stems, timed lyrics, 3D models from a picture, batches of images and clips, and a little game for while you wait. |

The [deep dive](docs/DEEP_DIVE.md) covers every one of these in detail, and
[`examples/`](examples/) shows real requests next to what they produced.

## Chat, Simple mode and Enhance

**Simple mode** is the easiest way in: describe your idea ("a slow synthwave
song about driving home at 3am") and the assistant writes the lyrics, the style
and a title, ready for **Create**. The **Chat** screen does the same across the
whole studio, and asks before it spends any time on your graphics card.

Both can use a **local model** on your own card (Qwen3 through ComfyUI) or an
**API model** you connect on the **Agent** page (Claude, ChatGPT, Gemini or
an OpenAI-compatible server). **✨ Enhance** under the Styles and Lyrics boxes uses the same choice,
set in **Settings → Enhance**. A local model waits while the card is busy with a
render; an API model never needs to.

On the Studio computer, **Chat → Connection** also offers **ChatGPT via
Codex** and **Claude Code** for text conversations. Install and sign in to
the CLI first. Studio streams replies into Chat and keeps each provider's
conversation history available under **Earlier**. Choose **Studio models**
to work with Studio tools.

## Why this rather than a cloud tool

- **Local first, with optional services.** Local generation and editing stay
  on your computer. You choose when to download models, browse Community,
  connect an API assistant or use a hosted renderer. Hosted modes transmit
  their required inputs and may charge your own provider account.
- **Every render is recorded.** The model, prompt, seed and settings behind
  each file go into a tamper-evident log *before* the render starts, so you can
  always tell what made a file. (Comfy API runs keep their own run list and
  raw answers, not this log.)
- **It checks before it spends.** A render that would fail is refused up front,
  with the reason, instead of after half an hour on your graphics card.
- **Licences are read, not guessed.** Each model shows what its licence says
  about the model and, separately, about what you make with it, so you know
  whether you can sell a song or picture before you render it.
- **Hands and agents share project tools.** Typed MCP controls use the same
  validated handlers as the UI. Preview, review and apply workflows are
  documented for assistants; some playback, OS and trust decisions stay in
  the UI.

The full reasoning is in [the deep dive](docs/DEEP_DIVE.md#why-this-rather-than-a-cloud-tool-in-full).

## NVIDIA, AMD, Intel or CPU

**No ComfyUI on this PC? Studio installs one.** The launcher asks what to run
on (**NVIDIA**, **AMD**, **Intel Arc** or **CPU only**, with your card marked)
and installs a private ComfyUI into `%USERPROFILE%\.aiplay-studio\engine`. It
never touches anything else on the PC, and an existing ComfyUI is never
modified. If a step fails, the partial install is removed and the launcher
shows you the exact error.

**Already have ComfyUI?** Studio finds it (portable, from source, or ComfyUI
Desktop) and launches it the way its own launcher does. It never installs or
replaces torch, CUDA or ROCm.

| your card | what works |
|---|---|
| **NVIDIA** | The widest accelerated support, including optional native CUDA planner/training tools. Individual features still have runtime and memory requirements. Use the portable `ComfyUI_windows_portable_nvidia.7z` (not `_cu126`) or a source install with a `+cu130` torch. |
| **AMD Radeon** | Native YuE2 GGUF (Vulkan), YuE2, ACE-Step 1.5, MiniMax Music 3 and images through ComfyUI, Reactive, the DAW and compositor. MiniMax needs Studio's default launch flags (below). The 3D stack needs CUDA. |
| **Intel Arc** | Native YuE2 GGUF (Vulkan), and ComfyUI with an XPU torch. |
| **No GPU** | Native YuE2 GGUF on the CPU build, the DAW and the compositor. For video clips (here, or on any card too small for them), first ask a friend with a strong card to render them for you (**Collab**, free; built, not yet tried between two PCs). Then, paid on your own key: [the hosted engine](docs/DEEP_DIVE.md#no-gpu-api-mode) for MiniMax Music 3 songs, or the launcher's **Use Comfy API** mode. |

**Default ComfyUI launch flags:** `--use-pytorch-cross-attention --disable-cuda-graphs`.
They fixed MiniMax Music 3's broken audio on an RX 9060 XT, and they replace any other
attention flag your install uses (two attention flags stop ComfyUI starting). Change them
under **Advanced** in the launcher.

Measured AMD results, launch flags and the details of every layout are in
[the hardware section of the deep dive](docs/DEEP_DIVE.md#hardware-nvidia-amd-intel-and-cpu).

## Full Studio: your first song

For the whole suite (music, images, video and the rest):

1. Run **[Setup.exe](https://github.com/Senzube4n/AIPLAY-Studio/releases/latest/download/AIPLAY.Studio.Setup.exe)**.
   Developers using the source ZIP install **[Node.js 20+](https://nodejs.org)** themselves.
2. Have a **ComfyUI**, or let the launcher install one for you. See
   [Getting a ComfyUI](docs/DEEP_DIVE.md#getting-a-comfyui).
3. Double-click **`AIPLAY Studio.exe`** and choose **Full Studio**. It fetches
   its npm packages once and opens Studio in your browser.
4. Open **Models**. It reads your card and memory and suggests what is worth
   installing on *your* machine, with the size and licence of each: for music
   on a fresh install, YuE2 3B through ComfyUI (the 3.96 GB int8 build), or the
   native YuE2 GGUF Q4 on a small card or none. Nothing downloads until you
   press a button.
5. Open **Music**. It opens on **Simple**: choose one of the **Presets…** and
   press **Make song**, or press **Advanced**, write lyrics and a style, and
   press **Create**.

MiniMax Music 3 (11.9 GB) is still in the Models list for anyone who picks it.
On an RTX 4070 Ti SUPER a MiniMax song takes roughly real time: about four
and a half minutes for four and a half minutes of audio. A shorter lyric means
a shorter wait. Want a caption to start from? Try
[`examples/01-song`](examples/01-song/).

[INSTALL.md](INSTALL.md) has the complete walkthrough and troubleshooting.

## The models

Nothing downloads on its own. The **Models** screen reads your card and memory,
tells you what your machine can run, and fetches what you ask for, resuming if
the connection drops and checking every file when it arrives.

For optional MOSS pictures, [the SFT guide](docs/MOSS_IMAGE.md) covers Standard
and the tested acceleration presets. [Kromoss and HiRes](docs/MOSS_KROMOSS_HIRES.md)
add explicit checkpoint, eight-step DMD2 and 2048-square HiRes choices without
changing Standard or a saved image default. HiRes's publisher has not supplied
an explicit adapter licence; Models records its terms as unknown.

For H3 reference videos, [REF2V Turbo versions](docs/H3_REF_TURBO.md) explains
the V1.1 preference, V1.0 fallback and the scope of the comparison.

<details>
<summary><b>Every model, with its size, licence and hardware needs</b></summary>

<!-- MODELS:BEGIN -->
<!-- Generated by scripts/models_table.mjs from server/models.js. Do not edit by hand:
     the pre-commit hook fails if this block and the catalogue disagree. -->

| capability | download | licence | your card | your RAM |
|---|---|---|---|---|
| Music engine — MiniMax Music 3 | 11.9 GB | MiniMax Music3 Community | 6 GB (12 rec) | 16 GB (32 rec) |
| Music engine — YuE2 GGUF Q4 / optional Q8 (experimental) | ~2.9 GB | CC BY-NC 4.0 (weights) · Apache-2.0/MIT (native code) · NVIDIA CUDA runtime terms on NVIDIA only · ⚠ sellable by individuals | Unknown (experimental) | Unknown (experimental) |
| Cover — SheetSage2 song-to-score (ComfyUI) | 1.4 GB | CC BY-NC 4.0 (weights) · ⚠ not for sale | 4 GB (8 rec) | 8 GB (16 rec) |
| Video clips — TaoMate 3-step LoRA (H3) | 2.5 GB | MiniMax H3 Community Licence (derived from H3) · ⚠ territory | 8 GB (12 rec) | 16 GB (32 rec) |
| Video clips — video-to-video control (H3 Fun ControlNet) | 2.3 GB | MiniMax H3 Community Licence (a patch on H3's weights) · ⚠ territory | 12 GB (16 rec) | 16 GB (32 rec) |
| Video clips — full-width H3 video-to-video control (6.81 GB) | 6.8 GB | MiniMax H3 Community Licence (a patch on H3's weights) · ⚠ territory | 12 GB (16 rec) | 16 GB (32 rec) |
| Video clips — Fast setting for H3 (TaoMate 3-step, 182 MB) | 182 MB | MiniMax H3 Community Licence (derived from H3) · ⚠ territory | 8 GB (12 rec) | 16 GB (32 rec) |
| Video clips — 4-step speed-up for H3 (1.96 GB) | 2.0 GB | MiniMax H3 Community Licence (derived from H3) · ⚠ territory | 8 GB (12 rec) | 16 GB (32 rec) |
| Video clips — Quick draft for H3 (pi-H3 2-step, 2.19 GB) | 2.2 GB | MiniMax H3 Community Licence (derived from H3) · ⚠ territory | 8 GB (12 rec) | 16 GB (32 rec) |
| Video clips — 8-step speed-up for H3 (1.96 GB) | 2.0 GB | MiniMax H3 Community Licence (derived from H3) · ⚠ territory | 8 GB (12 rec) | 16 GB (32 rec) |
| H3 conditioning bridge — BUNNY (action logic) | 22.0 MB | MiniMax H3 Community Licence (derived from H3) · ⚠ territory | none (0 rec) | 0 GB (0 rec) |
| H3 conditioning bridge — Semantic Bridge v1 | 11.0 MB | MiniMax H3 Community Licence (derived from H3) · ⚠ territory | none (0 rec) | 0 GB (0 rec) |
| Music engine — YuE2 3B for ComfyUI (int8) | 4.0 GB | CC BY-NC 4.0 (weights) · ⚠ sellable by individuals | 8 GB (12 rec) | 16 GB (32 rec) |
| YuE2 instrumental planner LoRA (ComfyUI) | 213 MB | CC BY-NC 4.0 (weights, derived from YuE2-3B) · ⚠ not for sale | 8 GB (12 rec) | 16 GB (32 rec) |
| YuE2 real-audio NAR LoRA (ComfyUI) | 108 MB | CC BY-NC 4.0 (weights, derived from YuE2-3B) · ⚠ not for sale | 8 GB (12 rec) | 16 GB (32 rec) |
| YuE2 real-audio tokenizer (head + MERT-v2-FullSong) | 2.7 GB | CC BY-NC 4.0 (head from YuE2-3B; MERT-v2-FullSong) · ⚠ not for sale | none (4 rec) | 8 GB (16 rec) |
| Music engine — ACE-Step 1.5 turbo (ComfyUI) | 14.7 GB | MIT (ACE-Step's LICENSE; the ComfyUI repack's card tags apache-2.0 with no licence text) | 8 GB (16 rec) | 16 GB (32 rec) |
| Music engine — YuE2 3B | 7.8 GB | CC BY-NC 4.0 (weights) · ⚠ sellable by individuals | 16 GB (24 rec) | 24 GB (32 rec) |
| Audio reference — MiniMax Music 3 DAV encoder | 306 MB | MiniMax Music3 Community · +pip | 4 GB (6 rec) | 8 GB (16 rec) |
| Cover art — FLUX.2 klein 4B | 12.5 GB | Apache-2.0 | 8 GB (12 rec) | 16 GB (32 rec) |
| Fast covers: Supra2-IMG | 1.7 GB | Apache-2.0 | none (0 rec) | 4 GB (8 rec) |
| Chat — Qwen3 4B | 8.0 GB | Apache-2.0 | 8 GB (12 rec) | 16 GB (32 rec) |
| Stem separation — HTDemucs (fine-tuned) | ~336 MB | MIT · pip | 4 GB (6 rec) | 8 GB (16 rec) |
| Video clips — MiniMax H3 (quantised) | 42.9 GB | MiniMax H3 Community · ⚠ territory | 8 GB (12 rec) | 16 GB (32 rec) |
| Video clips — FastH3 (8 steps, experimental) | 42.1 GB | MiniMax H3 Community Licence (derived from H3) · ⚠ territory | 8 GB (12 rec) | 16 GB (32 rec) |
| Video references — MiniMax H3 ref2va | 24.9 GB | MiniMax H3 Community · ⚠ territory | 8 GB (12 rec) | 16 GB (32 rec) |
| Background removal — BiRefNet | 444 MB | MIT | 4 GB (6 rec) | 8 GB (16 rec) |
| Images — Ideogram 4 (open 9B) | 25.2 GB | Ideogram Non-Commercial Model Agreement · ⚠ terms unread | 12 GB (16 rec) | 32 GB (32 rec) |
| Narration — TTS voices (Kokoro + Qwen3-TTS) | ~15.5 GB | Apache-2.0 (both engines) · pip | none (8 rec) | 16 GB (32 rec) |
| Sound effects — Stable Audio 3 Small SFX | 3.5 GB | Stability AI Community License | 6 GB (8 rec) | 16 GB (32 rec) |
| Images — Z-Image Turbo (Apache-2.0) | 14.6 GB | Apache-2.0 | 8 GB (12 rec) | 16 GB (32 rec) |
| Ming Image 0.2 Design (experimental) | 25.9 GB | MIT | Unknown (experimental) | Unknown (experimental) |
| MOSS-Image SFT (experimental) | 13.0 GB | Apache-2.0 | Unknown (experimental) | Unknown (experimental) |
| Kromoss INT8 (experimental) | 5.4 GB | Apache-2.0 | Unknown (experimental) | Unknown (experimental) |
| MOSS-Image Turbo 4 (experimental) | 1.2 GB | Apache-2.0 | Unknown (experimental) | Unknown (experimental) |
| MOSS-Image DMD 8 (experimental) | 1.2 GB | Apache-2.0 | Unknown (experimental) | Unknown (experimental) |
| Kromoss DMD2 8 (experimental) | 1.2 GB | Apache-2.0 | Unknown (experimental) | Unknown (experimental) |
| MOSS HiRes v0.3 (experimental) | 182 MB | Not supplied by publisher · ⚠ terms unread | Unknown (experimental) | Unknown (experimental) |
| MOSS NSFW Uncensored (optional) | 74.4 MB | Apache-2.0 | Unknown (experimental) | Unknown (experimental) |
| Images — Qwen Image 2.1 (research licence) | 17.3 GB | Qwen Research License Agreement · ⚠ not for sale | Unknown (experimental) | Unknown (experimental) |
| Images — Fast draft for Qwen Image 2.1 (Viggle turbo LoRA) | 680 MB | Qwen Research License Agreement · ⚠ not for sale | Unknown (experimental) | Unknown (experimental) |
| Images — Krea 2 Turbo (community licence) | 19.0 GB | Krea 2 Community License Agreement | 12 GB (16 rec) | 32 GB (48 rec) |
| Images — Z-Image base (Apache-2.0) | 14.6 GB | Apache-2.0 | 8 GB (12 rec) | 16 GB (32 rec) |
| Images — Anima (non-commercial model, sellable pictures) | 1.4 GB | CircleStone Labs Non-Commercial v1.2 | 6 GB (10 rec) | 16 GB (32 rec) |
| Video clips — LTX 2.5 (quantised) | 39.7 GB | LTX-2.x Community · ⚠ gated | 16 GB (16 rec) | 32 GB (32 rec) |
| Structural control — WAN 2.1 VACE 1.3B | 11.3 GB | Apache-2.0 | 8 GB (16 rec) | 16 GB (32 rec) |
| Pose extraction — DWPose (TorchScript) | 353 MB | Split: Apache-2.0 + terms unread · ⚠ terms unread | 4 GB (6 rec) | 8 GB (16 rec) |
| Depth extraction — Depth Anything V2 Small | 99.2 MB | Apache-2.0 | 2 GB (4 rec) | 8 GB (16 rec) |
| Depth extraction — Depth Anything V2 Large (non-commercial) | 1.3 GB | CC-BY-NC-4.0 · ⚠ not for sale | 4 GB (6 rec) | 8 GB (16 rec) |
| Motion module — AnimateDiff v3 (SD1.5) | 1.8 GB | Apache-2.0 | 6 GB (12 rec) | 16 GB (32 rec) |
| Source on the hits — SparseCtrl RGB (AnimateDiff v3) | 2.0 GB | Apache-2.0 | 8 GB (12 rec) | 16 GB (32 rec) |
| SD1.5 checkpoint — DreamShaper 8 (the Motion look's painter) | 2.1 GB | CreativeML Open RAIL-M | 4 GB (8 rec) | 8 GB (16 rec) |
| ControlNet v1.1 — depth and line art (SD1.5, fp16) | 1.4 GB | OpenRAIL | 4 GB (8 rec) | 8 GB (16 rec) |
| Picture references — IP-Adapter Plus (SD1.5) | 98.2 MB | Apache-2.0 | 4 GB (8 rec) | 8 GB (16 rec) |
| CLIP vision tower — ViT-H/14 (LAION-2B) | 2.5 GB | MIT | 4 GB (8 rec) | 8 GB (16 rec) |
| 3D mesh from a picture — TripoSG 1.5B | 7.9 GB | MIT | 4 GB (12 rec) | 16 GB (32 rec) |
| Skeleton and skin for a mesh — UniRig | 5.8 GB | MIT | 4 GB (8 rec) | 8 GB (16 rec) |
| Whisper: transcription and timed lyrics | ~3.1 GB | MIT · pip | 4 GB (6 rec) | 8 GB (16 rec) |
| Smooth motion — RIFE 4.26 | 22.7 MB | MIT | 4 GB (6 rec) | 8 GB (16 rec) |
| Upscale — Real-ESRGAN 2x | 67.1 MB | BSD-3-Clause | 4 GB (8 rec) | 16 GB (32 rec) |
| Music engine · ACE-Step 1.5 XL-SFT (experimental) | 19.9 GB | MIT (ACE-Step's LICENSE; the ComfyUI repack's card tags apache-2.0 with no licence text) | Unknown (experimental) | Unknown (experimental) |
| Music engine · ACE-Step 1.5 XL-Turbo (experimental) | 19.9 GB | MIT (ACE-Step's LICENSE; the ComfyUI repack's card tags apache-2.0 with no licence text) | Unknown (experimental) | Unknown (experimental) |
| Music engine · ACE-Step 1.5 XL-Base (experimental) | 19.9 GB | MIT (ACE-Step's LICENSE; the ComfyUI repack's card tags apache-2.0 with no licence text) | Unknown (experimental) | Unknown (experimental) |
| Pictures · SDXL Turbo (fp16) | 6.9 GB | Stability AI model terms (review repository) · ⚠ terms unread | 8 GB (12 rec) | 16 GB (32 rec) |
| MiniMax H3 fl2va W6A8 (experimental) | 16.0 GB | MiniMax H3 Community · ⚠ territory | Unknown (experimental) | Unknown (experimental) |
| MiniMax H3 ref2va W6A8 (experimental) | 16.0 GB | MiniMax H3 Community · ⚠ territory | Unknown (experimental) | Unknown (experimental) |
| YuE2 style LoRA — TRBDR Broadside | 118 MB | CC BY-NC 4.0 (adapter weights) · ⚠ not for sale | 8 GB (12 rec) | 16 GB (32 rec) |
| YuE2 style LoRA — TRBDR Lantern | 118 MB | CC BY-NC 4.0 (adapter weights) · ⚠ not for sale | 8 GB (12 rec) | 16 GB (32 rec) |
| YuE2 style LoRA — TRBDR Hearth | 118 MB | CC BY-NC 4.0 (adapter weights) · ⚠ not for sale | 8 GB (12 rec) | 16 GB (32 rec) |
| YuE2 style LoRA — TRBDR Ferryman | 177 MB | CC BY-NC 4.0 (adapter weights) · ⚠ not for sale | 8 GB (12 rec) | 16 GB (32 rec) |
| YuE2 style LoRA — TRBDR Porch | 177 MB | CC BY-NC 4.0 (adapter weights) · ⚠ not for sale | 8 GB (12 rec) | 16 GB (32 rec) |
| YuE2 style LoRA — GRVL Ember | 118 MB | CC BY-NC 4.0 (adapter weights) · ⚠ not for sale | 8 GB (12 rec) | 16 GB (32 rec) |
| YuE2 style LoRA — GRVL Smoulder | 118 MB | CC BY-NC 4.0 (adapter weights) · ⚠ not for sale | 8 GB (12 rec) | 16 GB (32 rec) |
| YuE2 style LoRA — GRVL Cinder | 118 MB | CC BY-NC 4.0 (adapter weights) · ⚠ not for sale | 8 GB (12 rec) | 16 GB (32 rec) |
| YuE2 style LoRA — GRVL Wildfire | 118 MB | CC BY-NC 4.0 (adapter weights) · ⚠ not for sale | 8 GB (12 rec) | 16 GB (32 rec) |
| YuE2 style LoRA — GRVL Thunder | 118 MB | CC BY-NC 4.0 (adapter weights) · ⚠ not for sale | 8 GB (12 rec) | 16 GB (32 rec) |
| YuE2 style LoRA — GRVL Tempest | 118 MB | CC BY-NC 4.0 (adapter weights) · ⚠ not for sale | 8 GB (12 rec) | 16 GB (32 rec) |

77 capabilities. **Choose one music engine** and install the runtime and models for the features you want. Native YuE2 music-only does not require MiniMax, ComfyUI or Python. Hardware figures are capability-specific guidance, not a guarantee; an experimental Unknown means no minimum has been established. Streaming support and memory measurements from other engines must not be applied to native GGUF.

⚠ **territory** — **TaoMate 3-step LoRA (H3) and Fast setting for H3 (TaoMate 3-step, 182 MB) and 4-step speed-up for H3 (1.96 GB) and Quick draft for H3 (pi-H3 2-step, 2.19 GB) and 8-step speed-up for H3 (1.96 GB) and BUNNY (action logic) and Semantic Bridge v1.** Derived from MiniMax H3, so its Community Licence applies: rights only inside the Applicable Territory, which excludes the EU, the UK, the Republic of Korea and the United States of America. The download goes straight to the publisher. **video-to-video control (H3 Fun ControlNet) and full-width H3 video-to-video control (6.81 GB).** A patch on MiniMax H3, so its Community Licence applies unchanged: rights only inside the Applicable Territory, which excludes the EU, the UK, the Republic of Korea and the United States of America. MiniMax's hosted API is available everywhere; it is running the open weights locally that is limited. The download goes straight to the publisher. **MiniMax H3 (quantised) and MiniMax H3 ref2va and MiniMax H3 fl2va W6A8 (experimental) and MiniMax H3 ref2va W6A8 (experimental).** MiniMax grants H3 rights only inside its Applicable Territory, which excludes the EU, the UK, the Republic of Korea and the United States of America. If you are in one of those places you may not use these weights — and §V.4 says the same about anything they generate. AIPLAY Studio does not host them — the download goes straight to the publisher, and the licence is between you and MiniMax. **FastH3 (8 steps, experimental).** Derived from MiniMax H3, so its Community Licence applies: rights only inside the Applicable Territory, which excludes the EU, the UK, the Republic of Korea and the United States of America. AIPLAY Studio does not host the weights; the download goes straight to the publisher. Studio treats this as a blocking acknowledgement and refuses the download without it.

**Optional models requiring an account** — **LTX 2.5 (quantised).** This is optional, not a required Studio installation step. Optional LTX model. Open Models > Set up LTX, approve access on the publisher's page, connect Hugging Face, then install. About 40 GB. Licence and access: https://huggingface.co/Lightricks/LTX-2.5

⚠ **terms unread** — **Ideogram 4 (open 9B)** — https://huggingface.co/ideogram-ai/ideogram-4-fp8/blob/main/LICENSE.md

The Ideogram Non-Commercial Model Agreement is behind a gate: the URL above returns HTTP 401 to an anonymous request (checked 2026-08-27) and no copy of the text has been read here. The name says non-commercial; every other non-commercial licence in this catalogue restricts the MODEL and leaves the output alone — but Ideogram's may not, and Studio will not guess in either direction. Accept the agreement on the model page, read §-by-§, and decide. If you need a settled answer today, FLUX.2 klein 4B is Apache-2.0.

**MOSS HiRes v0.3 (experimental)** — https://huggingface.co/comfyanonymous/MOSS_image_MAX_ULTRA_hires_lora_test/tree/9af7b1f3d135ce132cc6c4b8147030efff19507f

MOSS SFT's Apache-2.0 licence does not establish separate adapter terms. Check with the adapter publisher before commercial use.

**DWPose (TorchScript)** — https://github.com/IDEA-Research/DWPose/blob/main/LICENSE

Half of this capability is verified and half is not, and the unread half is the one that makes the skeleton, so the row answers with the weaker of the two. The detector (yolox_l.torchscript.pt) is Apache-2.0: Megvii's own LICENSE was diffed against the canonical text and every operative clause is identical. The estimator (dw-ll_ucoco_384_bs5.torchscript.pt) has no readable terms at all — its redistributor's entire model card is 28 bytes of frontmatter with no LICENSE file, and so is the card of the yzd-v/DWPose repository usually named as its origin. The Apache-2.0 licence linked above, IDEA-Research's, is reached only by a filename match, and a filename is not a grant. In practice a skeleton is a measurement of a video you supplied, and the clip it goes on to steer carries the rendering model's own terms, including H3's territory terms when used with H3, so this is narrower than it sounds. Read the chain yourself before relying on the skeleton itself being licensed. Separately, and binding whoever trained the model rather than whoever runs it: DWPose was trained on COCO-WholeBody and UBody, which carry dataset terms of their own.

**Pictures · SDXL Turbo (fp16)** — https://huggingface.co/stabilityai/sdxl-turbo

Review the publisher’s current model terms before use.

⚠ **not for sale** — **SheetSage2 song-to-score (ComfyUI).** Studio retains a conservative noncommercial / not-for-sale classification. This does not establish that every generated output is governed by the weights' licence. Review the source terms and output scope: https://huggingface.co/m-a-p/SheetSage2/blob/main/LICENSE. **YuE2 instrumental planner LoRA (ComfyUI).** Studio retains a conservative noncommercial / not-for-sale classification. This does not establish that every generated output is governed by the weights' licence. Review the source terms and output scope: https://huggingface.co/m-a-p/YuE2-3B/blob/main/LICENSE. **YuE2 real-audio NAR LoRA (ComfyUI).** Studio retains a conservative noncommercial / not-for-sale classification. This does not establish that every generated output is governed by the weights' licence. Review the source terms and output scope: https://huggingface.co/m-a-p/YuE2-3B/blob/main/LICENSE. **YuE2 real-audio tokenizer (head + MERT-v2-FullSong).** Studio retains a conservative noncommercial / not-for-sale classification. This does not establish that every generated output is governed by the weights' licence. Review the source terms and output scope: https://huggingface.co/m-a-p/YuE2-3B/blob/main/LICENSE. **Qwen Image 2.1 (research licence).** Studio retains a conservative noncommercial / not-for-sale classification. This does not establish that every generated output is governed by the weights' licence. Review the source terms and output scope: https://huggingface.co/Qwen/Qwen-Image-2.1/blob/790c92633540aa0cb11d9abf19eb46d861714758/LICENSE. **Fast draft for Qwen Image 2.1 (Viggle turbo LoRA).** Studio retains a conservative noncommercial / not-for-sale classification. This does not establish that every generated output is governed by the weights' licence. Review the source terms and output scope: https://huggingface.co/Viggle/Qwen-Image-2.1-viggle-turbo/blob/2b85c1fcb7b2584c4133fe0c547ec968ff2ae20e/LICENSE. **Depth Anything V2 Large (non-commercial).** Studio retains a conservative noncommercial / not-for-sale classification. This does not establish that every generated output is governed by the weights' licence. Review the source terms and output scope: https://github.com/DepthAnything/Depth-Anything-V2#license. **TRBDR Broadside.** Studio retains a conservative noncommercial / not-for-sale classification. This does not establish that every generated output is governed by the weights' licence. Review the source terms and output scope: https://huggingface.co/becausereasons/yue2-trbdr-folk-troubadour/blob/078b19e52baebaa71463ea94afac5ce13abfe29a/README.md. **TRBDR Lantern.** Studio retains a conservative noncommercial / not-for-sale classification. This does not establish that every generated output is governed by the weights' licence. Review the source terms and output scope: https://huggingface.co/becausereasons/yue2-trbdr-folk-troubadour/blob/078b19e52baebaa71463ea94afac5ce13abfe29a/README.md. **TRBDR Hearth.** Studio retains a conservative noncommercial / not-for-sale classification. This does not establish that every generated output is governed by the weights' licence. Review the source terms and output scope: https://huggingface.co/becausereasons/yue2-trbdr-folk-troubadour/blob/078b19e52baebaa71463ea94afac5ce13abfe29a/README.md. **TRBDR Ferryman.** Studio retains a conservative noncommercial / not-for-sale classification. This does not establish that every generated output is governed by the weights' licence. Review the source terms and output scope: https://huggingface.co/becausereasons/yue2-trbdr-folk-troubadour/blob/078b19e52baebaa71463ea94afac5ce13abfe29a/README.md. **TRBDR Porch.** Studio retains a conservative noncommercial / not-for-sale classification. This does not establish that every generated output is governed by the weights' licence. Review the source terms and output scope: https://huggingface.co/becausereasons/yue2-trbdr-folk-troubadour/blob/078b19e52baebaa71463ea94afac5ce13abfe29a/README.md. **GRVL Ember.** Studio retains a conservative noncommercial / not-for-sale classification. This does not establish that every generated output is governed by the weights' licence. Review the source terms and output scope: https://huggingface.co/becausereasons/yue2-grvl-raspy-rock-soul/blob/314dbcf2779e92b1b04e8539f4c2ceee3516f969/README.md. **GRVL Smoulder.** Studio retains a conservative noncommercial / not-for-sale classification. This does not establish that every generated output is governed by the weights' licence. Review the source terms and output scope: https://huggingface.co/becausereasons/yue2-grvl-raspy-rock-soul/blob/314dbcf2779e92b1b04e8539f4c2ceee3516f969/README.md. **GRVL Cinder.** Studio retains a conservative noncommercial / not-for-sale classification. This does not establish that every generated output is governed by the weights' licence. Review the source terms and output scope: https://huggingface.co/becausereasons/yue2-grvl-raspy-rock-soul/blob/314dbcf2779e92b1b04e8539f4c2ceee3516f969/README.md. **GRVL Wildfire.** Studio retains a conservative noncommercial / not-for-sale classification. This does not establish that every generated output is governed by the weights' licence. Review the source terms and output scope: https://huggingface.co/becausereasons/yue2-grvl-raspy-rock-soul/blob/314dbcf2779e92b1b04e8539f4c2ceee3516f969/README.md. **GRVL Thunder.** Studio retains a conservative noncommercial / not-for-sale classification. This does not establish that every generated output is governed by the weights' licence. Review the source terms and output scope: https://huggingface.co/becausereasons/yue2-grvl-raspy-rock-soul/blob/314dbcf2779e92b1b04e8539f4c2ceee3516f969/README.md. **GRVL Tempest.** Studio retains a conservative noncommercial / not-for-sale classification. This does not establish that every generated output is governed by the weights' licence. Review the source terms and output scope: https://huggingface.co/becausereasons/yue2-grvl-raspy-rock-soul/blob/314dbcf2779e92b1b04e8539f4c2ceee3516f969/README.md.

⚠ **sellable by individuals** — **YuE2 GGUF Q4 / optional Q8 (experimental).** Sellable by individuals (YuE2 authors' statement, 15 Sep 2026) · companies need a commercial licence. The licence file shipped with the weights still reads CC BY-NC 4.0; Studio's label follows the authors' statement: https://huggingface.co/m-a-p/YuE2-3B/discussions/5. **YuE2 3B for ComfyUI (int8).** Sellable by individuals (YuE2 authors' statement, 15 Sep 2026) · companies need a commercial licence. The licence file shipped with the weights still reads CC BY-NC 4.0; Studio's label follows the authors' statement: https://huggingface.co/m-a-p/YuE2-3B/discussions/5. **YuE2 3B.** Sellable by individuals (YuE2 authors' statement, 15 Sep 2026) · companies need a commercial licence. The licence file shipped with the weights still reads CC BY-NC 4.0; Studio's label follows the authors' statement: https://huggingface.co/m-a-p/YuE2-3B/discussions/5.

**pip, not a download** — Some capabilities are Python packages that fetch their own weights, so Studio has no file to verify and no button to press. They belong in a Python that is **not** ComfyUI's: installing them there can pull the torch build the engine depends on back down, which costs about 5× the speed of everything (INSTALL.md §5).

  · **MiniMax Music 3 DAV encoder** — `python -m pip install numpy torch av` (on top of the 306 MB of weights in the table)
  · **HTDemucs (fine-tuned)** — `python -m pip install demucs`
  · **TTS voices (Kokoro + Qwen3-TTS)** — kokoro + qwen-tts (sidecar venv at tts-venv/) — no single command; see the Models screen
  · **Whisper: transcription and timed lyrics** — `python -m pip install faster-whisper stable-ts`
    → Into Studio's own whisper venv, not the python on your PATH: `%USERPROFILE%\aiplay-whisper\venv` (or the python chosen in Settings > Songs > "timed lyrics python", or AIPLAY_WHISPER_PYTHON). With Python 3.11 or newer, in a new Command Prompt or PowerShell window (both open in your user folder): `python -m venv "aiplay-whisper\venv"`, then `aiplay-whisper\venv\Scripts\python.exe -m pip install torch torchaudio --index-url https://download.pytorch.org/whl/cu126`, then `aiplay-whisper\venv\Scripts\python.exe -m pip install faster-whisper stable-ts`. The torch line is for an NVIDIA card only. On Linux the venv's python is `aiplay-whisper/venv/bin/python`.

`node scripts/extras_setup.mjs` prints the exact command for your machine, aimed at the interpreter Studio will actually invoke, and says which are already installed.

**selling what you make** — Model licences and rights in generated material are separate questions. The catalogue records them separately. 30 of 77 are classified as placing no licence conditions on generated material (ACE-Step 1.5 turbo (ComfyUI), FLUX.2 klein 4B, Fast covers: Supra2-IMG, Qwen3 4B, HTDemucs (fine-tuned), BiRefNet, TTS voices (Kokoro + Qwen3-TTS), Z-Image Turbo (Apache-2.0), Ming Image 0.2 Design (experimental), MOSS-Image SFT (experimental), Kromoss INT8 (experimental), MOSS-Image Turbo 4 (experimental), MOSS-Image DMD 8 (experimental), Kromoss DMD2 8 (experimental), MOSS NSFW Uncensored (optional), Z-Image base (Apache-2.0), WAN 2.1 VACE 1.3B, Depth Anything V2 Small, AnimateDiff v3 (SD1.5), SparseCtrl RGB (AnimateDiff v3), IP-Adapter Plus (SD1.5), ViT-H/14 (LAION-2B), TripoSG 1.5B, UniRig, Whisper: transcription and timed lyrics, RIFE 4.26, Real-ESRGAN 2x, Music engine · ACE-Step 1.5 XL-SFT (experimental), Music engine · ACE-Step 1.5 XL-Turbo (experimental), Music engine · ACE-Step 1.5 XL-Base (experimental)). 25 say you may and attach conditions (MiniMax Music 3, YuE2 GGUF Q4 / optional Q8 (experimental), TaoMate 3-step LoRA (H3), video-to-video control (H3 Fun ControlNet), full-width H3 video-to-video control (6.81 GB), Fast setting for H3 (TaoMate 3-step, 182 MB), 4-step speed-up for H3 (1.96 GB), Quick draft for H3 (pi-H3 2-step, 2.19 GB), 8-step speed-up for H3 (1.96 GB), BUNNY (action logic), Semantic Bridge v1, YuE2 3B for ComfyUI (int8), YuE2 3B, MiniMax Music 3 DAV encoder, MiniMax H3 (quantised), FastH3 (8 steps, experimental), MiniMax H3 ref2va, Stable Audio 3 Small SFX, Krea 2 Turbo (community licence), Anima (non-commercial model, sellable pictures), LTX 2.5 (quantised), DreamShaper 8 (the Motion look's painter), depth and line art (SD1.5, fp16), MiniMax H3 fl2va W6A8 (experimental), MiniMax H3 ref2va W6A8 (experimental)). 18 are conservatively classified noncommercial / not for sale; that label does not resolve every output's legal status. 4 — Ideogram 4 (open 9B), MOSS HiRes v0.3 (experimental), DWPose (TorchScript), Pictures · SDXL Turbo (fp16) — nobody here has read. For MiniMax Music 3: §3.1 — a commercial product or service that uses it must show “MiniMax-Music3” prominently in its interface. That is why the name sits in Studio's corner rather than on a credits page. The operative sentence is quoted verbatim in `server/models.js` and shown on the Models screen before you download anything.

**shared files** — 11 files are used by more than one capability, so picking two of those costs less than adding their rows — up to 40.8 GB less. `qwen3vl_32b_minimax_h3-int4_convrot.safetensors` (14.2 GB) is shared by MiniMax H3 (quantised), FastH3 (8 steps, experimental); `qwen_4b_ace15.safetensors` (8.4 GB) is shared by ACE-Step 1.5 turbo (ComfyUI), Music engine · ACE-Step 1.5 XL-SFT (experimental), Music engine · ACE-Step 1.5 XL-Turbo (experimental), Music engine · ACE-Step 1.5 XL-Base (experimental); `qwen_3_4b.safetensors` (8.0 GB) is shared by FLUX.2 klein 4B, Qwen3 4B, Z-Image Turbo (Apache-2.0), Z-Image base (Apache-2.0); `minimax_h3_video_vae_fp16.safetensors` (5.2 GB) is shared by MiniMax H3 (quantised), FastH3 (8 steps, experimental); `minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors` (2.0 GB) is shared by 8-step speed-up for H3 (1.96 GB), MiniMax H3 (quantised); `qwen_0.6b_ace15.safetensors` (1.2 GB) is shared by ACE-Step 1.5 turbo (ComfyUI), Music engine · ACE-Step 1.5 XL-SFT (experimental), Music engine · ACE-Step 1.5 XL-Turbo (experimental), Music engine · ACE-Step 1.5 XL-Base (experimental); `minimax_h3_audio_vae_fp32.safetensors` (605 MB) is shared by MiniMax H3 (quantised), FastH3 (8 steps, experimental); `ace_1.5_vae.safetensors` (337 MB) is shared by ACE-Step 1.5 turbo (ComfyUI), Music engine · ACE-Step 1.5 XL-SFT (experimental), Music engine · ACE-Step 1.5 XL-Turbo (experimental), Music engine · ACE-Step 1.5 XL-Base (experimental); `flux2-vae.safetensors` (336 MB) is shared by FLUX.2 klein 4B, Ideogram 4 (open 9B); `ae.safetensors` (335 MB) is shared by Z-Image Turbo (Apache-2.0), Z-Image base (Apache-2.0); `qwen_image_vae.safetensors` (254 MB) is shared by Krea 2 Turbo (community licence), Anima (non-commercial model, sellable pictures). The Models screen quotes the deduplicated figure.

Studio hosts no weights and mirrors none: every download goes straight to the publisher, and the licence is between you and them.
<!-- MODELS:END -->

</details>

## Drive it from an agent

Studio speaks MCP. Point an assistant at `node server/mcp.js` and it can make
songs, pictures, clips and whole music videos, edit a DAW project or a
compositor scene, and read the render log back. The **Agent** screen in the app
has the config block to paste. See [the tool list](docs/DEEP_DIVE.md#drive-it-from-an-agent)
and [API.md](API.md).

The [MCP workflow map](docs/MCP_WORKFLOWS.md) covers image references, vector
cleanup, reviewed DAW passages, take comparisons, shared cues, native training
and replay, Reactive video, and collaboration. Ask `pipeline_guide` for
`topic:"music-editing"` or `topic:"music-workbench"` to discover the music
workflows. Typed tools call the same API as the page. `studio_api_reference`
and `studio_api_request` cover existing JSON API
operations without a dedicated tool. Peer verification records the user's actual
word check; adding a capability does not grant trust or send files by itself.
Browser playback, OS dialogs and legacy canvas capture remain browser operations.

## What Studio will not make

Studio refuses any request that pairs a child or teenager with nudity or sexual
content: "This can't be made: it pairs a child or teenager with sexual
content." That holds for every model, screen, agent and setting, including
private and overnight renders, and nothing switches it off. Adult content stays
your choice. See [docs/SAFETY.md](docs/SAFETY.md).

## Working on this repository

**Changing the interface? Read [docs/UI_GUIDE.md](docs/UI_GUIDE.md) first.**
Short labels, one-sentence hints, status as chips, the shared page kit, and
where new settings, tools and pages go. AI agents: [AGENTS.md](AGENTS.md).

**Run the gate before you push.** `sh .githooks/pre-commit` runs every test lane
in the repository (about six minutes). It is the same gate that guards a commit:
it checks the licences, the docs against the catalogue, and that every screen,
route and tool matches its other half.

```
sh .githooks/pre-commit        every lane, about six minutes
node scripts/trace_load.mjs    just the boot check, about a second
npm test                       the JavaScript suites
```

**Testing an install without touching your own.** Copy the repo
(`git ls-files -co --exclude-standard`), run `npm ci` in the copy, then start
`scripts/setup.mjs` and `launcher/launcher.mjs` with `AIPLAY_APPDATA` pointing at
an empty folder, different `AIPLAY_LAUNCHER_PORT` / `AIPLAY_UI_PORT`, and
`AIPLAY_LAUNCHER_NO_WINDOW=1`. Point `USERPROFILE`, `APPDATA` and `LOCALAPPDATA`
at empty folders too to simulate a PC with nothing installed.

**Three habits this codebase is built around:**

1. **Never claim more than you tested.** If an assertion does not cover a claim,
   say so in the same breath.
2. **When other code must know about something new** (a tool, a screen, an
   event, a test suite), add the check that fails when the two sides disagree,
   in the same commit.
3. **Build the file list from `git status`, not from your plan.**

The folder layout is described in [the deep dive](docs/DEEP_DIVE.md#layout).

## Known gaps

- **The ETA is noisy for the first ~30 seconds** of a render, then settles.
- **Rigging a 3D model cannot run on Windows yet.** It needs flash-attention,
  which has no Windows build. It refuses up front rather than pretending.
- **No Blender blockout has been scored through VACE yet.** The camera gate's
  0.924 motion agreement (against a time-shift null of 0.402) was measured on a
  synthetic corridor; a real stage set was watched, not scored.
- **Keeping a performer's identity across shots is unmeasured.**
- **The DAW's export-parity test compares no audio samples.** Parity holds by
  construction, but the regression that would break it is not covered.
- **Two model licences have not been read:** Ideogram 4's sits behind a login,
  and the DWPose estimator has no readable terms. Both rows say so and claim no
  rights.

## Thanks

The Suno-style Music screen, the one-click engine installer and AMD, Intel and
CPU support were merged from [bani4kaskashka's fork](https://github.com/bani4kaskashka).
Reactive is a re-creation of Yvann Barbot's idea (ComfyUI_Yvann-Nodes) on
Studio's own engine. The model authors and their licences are listed on the
Models screen and in [NOTICE](NOTICE).

<p align="center">
  <img src="GitHubAssets/aiplay-logo.png" alt="AIPLAY Studio logo" width="72"><br>
  <sub>Made for people who would rather own their tools.</sub>
</p>

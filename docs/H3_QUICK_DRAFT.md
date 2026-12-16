# H3 Quick draft (pi-H3 2-step)

A rough preview of an H3 clip, to check a shot before the real render. It is
never a final: every reply and the Video screen say so, and the clip's card in
the library carries a `draft` tag.

## What it is

[pi-H3 1.5](https://huggingface.co/Lakonik/pi-H3) is a 2-step adapter over the
same H3 checkpoint. Its last step writes pixels itself, so the video VAE never
decodes. Studio runs the pack's own `pi-H3-1_5-DWD` recipe with spark-attn
sparse attention (`server/h3tier.js`, `H3_DRAFT`).

## How to ask for one

- Video screen: the **Draft** chip in the quality row. It shows only where a
  draft can run.
- MCP: `make_clip` with `draft: true`.
- Route: `POST /api/video` `{ action: "create", draft: true, ... }`.
  `action: "check"` with the same body says what would run, or why not.

## What it needs

1. An NVIDIA card. On AMD, Intel and the CPU the option is absent.
2. The adapter, `pi_h3_1_5_2step_dwd_adapter_int8_convrot.safetensors`
   (2.19 GB), in a `loras` folder; a subfolder is fine. The Models screen
   downloads it (row **Quick draft for H3**, id `videoH3Draft`), and so does a
   click on the dimmed **Draft** chip. It is under the MiniMax H3 Community
   licence, like the base model.
3. ComfyUI 0.45 or newer. Studio does not update ComfyUI for this; on an older
   one the draft is refused and says so.

The nodes need no step of yours. Studio ships a copy of
[ComfyUI-piFlow](https://github.com/Lakonik/ComfyUI-piFlow) (Apache-2.0,
pinned in `server/comfy_nodes/ComfyUI-piFlow/SOURCES.json`) and copies it
into the engine's `custom_nodes` at an engine start while the adapter is on
disk. After a download with the engine running, the first draft restarts the
engine once to load them. A `ComfyUI-piFlow` folder you installed yourself is
never written into; the engine loads yours. Studio takes its own copy out
again at a start without the adapter.

## What it refuses

Text, an opening picture and a closing picture are all it takes. Each of these
is refused by name, and nothing is rendered in its place:

- reference pictures or audio, or a saved character (the adapter has no
  reference path, so it cannot keep a face)
- a song under the clip
- continuing a clip, and video-to-video
- your own LoRAs, and the optional H3 add-ons
- a custom Video workflow

The step count is always 2, whatever was asked. The bridge, the block cache
and the attention backend do not ride a draft.

## Measured

2026-12-15, RTX 4070 Ti SUPER 16 GB, ComfyUI 0.49.1, 5 s clips (124 frames),
warm, from a first frame, fresh prompt each run.

| Setting | 1344x768 | 864x480 |
|---|---|---|
| Quick draft (2 steps) | 51 to 65 s | 24 to 37 s |
| Fast (TaoMate 3 steps, sol-attn) | 78 to 80 s | not run |

The spread is the engine's launch flags: the lower number is a bare engine,
the higher one Studio's own (`--lowvram --reserve-vram 1.0`).

Picture: at 1344x768 it holds the first frame and a crowded scene about as
well as Fast, with softer edges and slightly more warped hands. At 864x480 it
invents detail and smears hands and faces.

Not measured: other cards, other lengths, the sound, a closing picture.

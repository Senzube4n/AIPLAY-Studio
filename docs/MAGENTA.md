# Accompaniment in the DAW

Select a track, then open **Tools → Accompaniment**. Choose a part and the first and last bars, optionally describe the style, then choose **Generate preview**. Use **Solo backing** to hear the new part on its own. **Add muted track** saves only that part at the first bar. Unmute it in the mixer to play it with your arrangement. **Discard preview** leaves the project unchanged.

The experimental preview uses one dry track, including its notes and audio clips. It ignores other tracks, mixer effects, mute and solo. A loop sets the initial bar range. Both ends are inclusive. Select 1–16 bars lasting 1–60 seconds. Playback starts after offline generation finishes. Music, YuE2 and model defaults stay unchanged.

## Local setup

This feature needs the DAW Python environment, a compatible standalone [audio.cpp build](https://github.com/0xShug0/audio.cpp/tree/5c3becb5bbab461a4e5bc7ec9eb4d67fa81a3222) and the [Magenta RealTime 3 Q8_0 conversion](https://huggingface.co/audio-cpp/Magenta-RealTime-3-GGUF). Studio doesn't install software or download weights when you open the dialog. Previewing requires the local Studio address on this computer. Hosted, LAN and RunPod sessions cannot start a render.

1. Review the [Google model card and terms](https://huggingface.co/google/magenta-realtime-3#terms-of-use). Use audio you have permission to use.
2. Install a trusted audio.cpp build with the **magenta_realtime_3** loader. Keep its libraries and model specifications beside the executable. Leave Studio's YuE2 runtime in place. The Windows test used the [portable x64 Vulkan artifact](https://github.com/0xShug0/audio.cpp/actions/runs/48940859897/artifacts/16603657268) at the source revision above. GitHub artifacts require sign-in and expire. The archive SHA-256 is `9557bc7e5a813e8ccdb4043a0feb06b27ed8539d7095dfd5f1620b1a733ca6d1`. The standard non-portable build failed on the test Ryzen CPU.
3. Put the executable in `~/.aiplay-studio/magenta-rt3/runtime/` as `audiocpp_cli` or `audiocpp_cli.exe` on Windows. Alternatively, set `AIPLAY_MRT3_CLI` to its absolute path. Studio uses its configured app data folder in place of `~/.aiplay-studio` when overridden.
4. From the Studio source folder, run the following commands. The first downloads 3,594,652,384 bytes. The second verifies the pinned SHA-256 and checks for the offline loader. If you have the file, set `AIPLAY_MRT3_MODEL` to its absolute path and run only the second command.

```sh
node scripts/setup-magenta.mjs --download
node scripts/setup-magenta.mjs --check
```

The default model path is `~/.aiplay-studio/magenta-rt3/models/magenta-rt3-base-q8_0.gguf`. The default backend is `cpu`. To use a supported accelerator, set `AIPLAY_MRT3_BACKEND` to `vulkan`, `cuda` or `metal` in the environment that starts Studio. Restart Studio after changing paths or the backend. Run a short preview to verify the selected device. The setup check does not render audio.

## What gets saved

The backing track starts muted with its gain set to −6 dB for headroom. The mixed preview uses the same relative level. Check the master meter after unmuting, especially with other tracks playing.

A preview stays in memory for up to 15 minutes. Closing the dialog releases it. Only one generation runs at a time, and two previews can be held open across tabs. Changing the project during generation or before saving invalidates the preview. Reload the latest project before trying again.

The kept clip stores its source track ID, bar range, style, role, seed and model. Audio stays local. The DAW records a generation event and includes a model credit and synthetic-content marker in exports containing the audible backing. Review the style text before sharing project files.

## Timing and limitations

The [offline engine](https://github.com/0xShug0/audio.cpp/blob/5c3becb5bbab461a4e5bc7ec9eb4d67fa81a3222/docs/models/magenta_realtime_3.md) processes 40 ms frames. Studio prepends 280 ms to compensate for anticipation and the discarded initial frame, pads the ending and crops to the exact project sample range. The DAW uses the project's tempo and meter maps at 48 kHz. A generated part can still miss a beat or include unexpected instruments. Listen before keeping it.

Tested on Windows with the portable build on CPU and Vulkan. On a synthetic 16-second 120 BPM rhythm test, 19 of the 20 strongest drum onsets fell within 10 ms of the grid after compensation. This is one timing check, with no guarantee of timing or quality on other material. Other hardware and operating systems need their own audio tests.

## Attribution

Magenta RealTime 3 by Google DeepMind, copyright 2026 Google LLC. The [weights](https://huggingface.co/google/magenta-realtime-3) use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [audio.cpp conversion](https://huggingface.co/audio-cpp/Magenta-RealTime-3-GGUF/tree/fb49737d6362de908cd4528406252ca534791cd1) quantizes them to Q8_0. See the [usage terms](https://huggingface.co/google/magenta-realtime-3#terms-of-use) for your responsibilities when using the model or sharing outputs.

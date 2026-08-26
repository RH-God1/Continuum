# Continuum Studio video kit

This kit tells one 105-second story using the deterministic Studio lane. It does not authorize a Minds call, imply a live send, or hide the DEMO mode strip.

## Files

- `script-en.md` and `script-zh-Hans.md`: shot-by-shot voiceover scripts.
- `continuum-studio-en.srt` and `continuum-studio-zh-Hans.srt`: full subtitle tracks.
- `render-video.sh`: a non-overwriting ffmpeg assembly scaffold for a 95-second screen recording between five-second cover bookends.
- `../review-20260827/cover-light.png` and `cover-dark.png`: rendered 1920×1080 cover inputs.

## Recording contract

Record the scene-seeded Studio at 1920×1080. Keep the DEMO mode strip visible, do not reveal the proof drawer's copy values, and do not crop out simulated labels. Capture Today → Airlock → Working → Result → Memory → Proof → Preflight in the script order.

The scaffold expects an input recording with stereo voiceover audio. It trims that recording to 95 seconds, adds five-second cover bookends, burns the selected subtitle track, and refuses to overwrite an existing output.

Example after installing ffmpeg:

```sh
docs/video-kit-20260827/render-video.sh recording.mov en light continuum-studio-en.mp4
```

No video was rendered during the Studio build because ffmpeg and source footage were not present.

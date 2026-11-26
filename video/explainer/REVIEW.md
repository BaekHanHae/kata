# Explainer review

The first four scenes follow one kickoff request. The third shows what happens
when that request is missing its assignee. The estimate scene switches to the
homepage's website project example and carries the same ¥200,000 total into
the invoice. The animation illustrates the product workflow with English copy.

HyperFrames 0.9.94 lint passed with zero errors and warnings. Strict inspection
found zero layout issues at 14 timestamps. The review used the beat, cut and
360px sheets, followed by eight samples of the document-to-data switch at
21.9–22.6s. We held the document view for about three seconds so the viewer has
time to read it. That view still contains the densest copy in the film.

The VIDEO-1 craft check flagged three static holds and the original silent
soundtrack. The holds give the viewer time to read the original note, the
clarification question and the invoice comparison.

The original VIDEO-1 render took 45.4 seconds in HyperFrames. FFprobe reported
one H.264 video track with 1,110 frames at 1920 × 1080 and 30 fps. The frames
below were decoded from that original render. Separate samples confirmed the
validation pass at 17.2s and the document view at 21.9s before the switch to
the table.

| Scene | Time | Frame |
| --- | --- | --- |
| Rough note | 00:03.0 | [01-messy.png](frames/01-messy.png) |
| Work order fields | 00:10.0 | [02-fields.png](frames/02-fields.png) |
| Clarification | 00:14.8 | [03-clarification.png](frames/03-clarification.png) |
| Data view | 00:23.0 | [04-data-view.png](frames/04-data-view.png) |
| Estimate and invoice | 00:30.0 | [05-estimate-invoice.png](frames/05-estimate-invoice.png) |
| Wordmark and motto | 00:35.0 | [06-motto.png](frames/06-motto.png) |

## VIDEO-3 audio mix

Muse supplied five English narration recordings through the links in
[`SHEET-VIDEO-3.md`](../../SHEET-VIDEO-3.md). The source MP3s are stored
under `assets/`. Times below use decoded durations.

| File | Scene window | Narration in–out | Script |
| --- | --- | --- | --- |
| [scene1.mp3](assets/scene1.mp3) | 0–5 s | 0.000–3.168 s | It starts as one loose sentence, just as you'd say it. |
| [scene2.mp3](assets/scene2.mp3) | 5–12 s | 5.000–10.448 s | Kata reads it as a work order: assignee, due date, and tasks, each in its place. |
| [scene3.mp3](assets/scene3.mp3) | 12–19 s | 12.000–17.448 s | If something is missing, it asks. Nothing is guessed, and nothing incomplete is saved. |
| [scene4.mp3](assets/scene4.mp3) | 19–25 s | 19.000–23.320 s | One document, two views: prose to read, fields to check. |
| [scene5.mp3](assets/scene5.mp3) | 25–32 s | 25.000–29.368 s | An approved estimate becomes the invoice, with the same items and the same amount. |

[background.flac](assets/background.flac) is an original 39-second instrumental
synthesized by Codex for this video from sine-wave piano and pad voices. It
uses original synthesis and no third-party recordings. The background track
is dedicated to the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

FFmpeg compressed and level-matched the narration to approximately −19 dBFS
RMS, mapped the centered mono voice to stereo, and delayed each clip to its
scene start. It mixed the music 19.1–20.4 dB below the voice across the five
clip windows, raised it 8 dB between clips, and faded it out from 35.000 to
37.000 s. The wordmark scene at 32–37 s carries music only.

The mux copied the H.264 stream with `-c:v copy` and encoded the mix as stereo
AAC at 48 kHz, 160 kbps. The finished file is 37.000 seconds and 1,531,744
bytes. Its measured true peak is −2.3 dBFS. The copied video packet hash
matches the silent render (`2fa8890c892229f1414c5f1774d2c95d092c4b9f7fb988fae07c0db838c72f60`).
The homepage imports a byte-identical copy at its existing asset path.

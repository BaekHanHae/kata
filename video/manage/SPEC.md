# Manage your documents

24 seconds at 30 fps, 1920 × 1080, silent. The scenes reconstruct the app’s
workflow. Paper, Paper Dim, Ink, Indigo, Ask, Pass and Pretendard follow
[the original explainer](../explainer/SPEC.md). Hard cuts separate scenes.
The small value changes happen within the interface.

| Time | Action | Representative frame |
| --- | --- | --- |
| 0–6 s | Open a pending work order from the personal cell. | [3.3 s](frames/01.png) |
| 6–12 s | Check the work order and choose Confirm reviewed values. | [9.5 s](frames/02.png) |
| 12–17 s | The confirmed order appears in Recent. | [15.3 s](frames/03.png) |
| 17–24 s | After changing status, open the saved revision beside the original. | [21.2 s](frames/04.png) |

From the repository root, run `sh video/render-feature-demo.sh manage`.

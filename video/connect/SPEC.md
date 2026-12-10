# Connect an estimate and invoice

24 seconds at 30 fps, 1920 × 1080, silent. The scenes reconstruct the app’s
workflow. Paper, Paper Dim, Ink, Indigo, Ask, Pass and Pretendard follow
[the original explainer](../explainer/SPEC.md). Hard cuts separate scenes.
The small value changes happen within the interface.

| Time | Action | Representative frame |
| --- | --- | --- |
| 0–6 s | Open a confirmed estimate with its items and total. | [3.2 s](frames/01.png) |
| 6–12 s | Select Poster print as the source estimate. | [9.4 s](frames/02.png) |
| 12–17 s | The reference stays on the draft as its items and amounts appear. | [15.2 s](frames/03.png) |
| 17–24 s | A separate MCP proposal arrives and stays pending for human review. | [21.2 s](frames/04.png) |

From the repository root, run `sh video/render-feature-demo.sh connect`.

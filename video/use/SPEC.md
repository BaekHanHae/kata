# Write and check a work order

24 seconds at 30 fps, 1920 × 1080, silent. The scenes reconstruct the app’s
workflow. Paper, Paper Dim, Ink, Indigo, Ask, Pass and Pretendard follow
[the original explainer](../explainer/SPEC.md). Hard cuts separate scenes.
The small value changes happen within the interface.

| Time | Action | Representative frame |
| --- | --- | --- |
| 0–6 s | Type a work order with due date and tasks; assignee is missing. | [3.8 s](frames/01.png) |
| 6–12 s | The labels populate two fields and Kata asks for an assignee. | [9.3 s](frames/02.png) |
| 12–17 s | Answer Mina and open the document view. | [15.5 s](frames/03.png) |
| 17–24 s | Use the Data view tab to see the same values as fields. | [21.4 s](frames/04.png) |

From the repository root, run `sh video/render-feature-demo.sh use`.

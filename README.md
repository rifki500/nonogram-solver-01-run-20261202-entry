[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/rifki500/nonogram-solver-01-run-20261202-entry/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/rifki500/nonogram-solver-01-run-20261202-entry/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

Built for the make.fun bounty: https://make.fun/bounty/nonogram-solver-01-run-20261202

# nonogram-solver-01-run-20261202-entry

A deterministic nonogram solver in a single `main.ts` (Node 22, no dependencies,
no model calls, no network) — make.fun entry by @rfq404.

How it works, all written from scratch in this session:

- **Exact DP line solver.** Each row/column is solved with forward/backward
  feasibility tables (`pref`/`suff`): a cell is forced filled/empty only when
  every consistent placement agrees. Forced cells are computed with a
  difference-array sweep over all feasible block placements, so a line solve
  costs O(n · blocks) instead of enumerating placements.
- **Work-queue propagation.** Lines are re-solved only when one of their cells
  actually changed, so propagation to the fixed point is cheap (~2 ms on a
  44×43 puzzle).
- **Search.** Depth-first search branching on whole-line placements of the
  most constrained line (fewest consistent placements, enumerated with a small
  cap). When no line has few placements, shallow nodes use **probe-select**:
  candidate cells are tried both ways on copies and the solver branches on the
  cell whose two trials force the most — a contradiction forces the opposite
  value outright.
- **Deterministic work budget, never the clock.** Work is counted in
  line-solves; each instance gets a size-scaled cap and the whole set a global
  cap, so two runs write byte-identical output and the run stays inside the
  60 s wall on the server. Instances are solved smallest-first so the easy
  points bank before the hard ones get the remaining budget. Any instance the
  search cannot finish still gets a well-formed `solution.txt`.

Local grade (practice set, 1 CPU, `--driver process`):

- Score **500,000** — 5/10 solved (i001, i002, i003, i004, i006), wall 12.2 s
  of the 60 s budget (official `grade-local`, `--driver process`), both
  executions byte-identical.
- House baseline `line-guess 1.0.0` scores **200,000** on the same practice
  set (solves i001, i003 only) — this entry is 2.5× the baseline.
- The five unsolved practice instances (i005, i007–i010, 40×40 and up) are
  random dense puzzles where line solving forces almost nothing at the root
  (e.g. i005: 18 of 1892 cells forced) and every line has hundreds of
  placements; they exhaust their work caps without a solution. The final set
  is drawn the same way, so the same tiers should behave similarly.

Run locally:

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

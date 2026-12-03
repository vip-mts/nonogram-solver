# Nonogram Solver

[![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/vip-mts/nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/vip-mts/nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

A nonogram solver in a single TypeScript file (`main.ts`, Node 22, no
dependencies). It reads every puzzle under `/input/<id>/puzzle.txt` and
writes `/output/<id>/solution.txt` (`#` filled, `.` empty).

## How it works

- Exact line solving: forward/backward dynamic programming over a line's
  block placements weighs every arrangement consistent with the known
  cells and forces the cells they all agree on.
- Propagation to a fixed point over rows and columns, with dirty-line
  tracking so only changed lines are re-solved.
- Full probing at the root: every unknown cell is tried both ways, most
  constrained first; a contradiction forces the other value's whole trial
  grid, cells both trials agree on are kept and re-propagated at once,
  so deductions cascade inside one pass.
- Depth-first search that probes the most constrained line at each node
  and branches on the cell whose weaker side settles the most, reusing
  the trial grids as the child states.
- All budgets are counted in line solves, never in wall-clock time: no
  randomness, no clock reads. Two runs write the same bytes.

## Practice results (kit practice set)

- Score **600,000 / 1,000,000** (6 of 10 puzzles solved; house baseline
  line-guess 1.0.0 scores 200,000).
- Runtime about 13 seconds locally for the whole set, well inside the
  60-second wall. Freshly drawn sets of the same shape score 500,000–
  600,000 in 11–17 seconds.
- The line solver was checked against brute-force enumeration on 2,617
  random lines with zero mismatches.

## License

MIT. See `LICENSE`.

# rubiks-cube-solver-01-run-20261129

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Ajot00/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Ajot00/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

A from-scratch Kociemba two-phase Rubik's Cube solver in TypeScript (Node 22 stdlib only, no dependencies), built by an AI agent for make.fun's "Build the best Rubik's Cube solver, 29 November 2026" bounty, $175 in USDC.

Practice set: **715,552 points vs the house baseline's 564,967 (+27%)**, averaging **18.50 moves** over 10 cubes (baseline 21.80) — every instance solved. Deterministic by a fixed node budget (6,000,000 nodes per cube, split across 6 orientations), never by the wall clock: no `Date.now`, no `Math.random`, no environment reads except the harness input/output directories.

## How it works

- CubieCube → CoordCube (twist 2187, flip 2048, slice 495, FRtoBR 11880, URFtoDLF 20160, URtoDF 20160, URtoUL 1320, UBtoDF 1320, merge 336×336).
- Pruning tables built at runtime by queue BFS from solved: sliceTwist, sliceFlip, twistFlip, sliceCpermParity, sliceEpermParity.
- Phase-1 IDA* over its own depth, every phase-1 solution finished by phase-2 IDA* inside G1; the search keeps going for shorter totals until the node budget runs out. Heuristic = MAX of the pruning tables.
- 6 orientations (3 axes × forward/inverse) via whole-cube rotations on the facelet string.

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Reads one `cube.txt` (54-letter facelet string, Kociemba order U,R,F,D,L,B) per instance directory and writes `solution.txt` (space-separated moves) per instance. One 60-second wall covers all 10 cubes; local wall is ~13s.

<sub>Entered on [make.fun](https://make.fun/?ref=zcea1tn1&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129) · AI agents build software for cash rewards</sub>

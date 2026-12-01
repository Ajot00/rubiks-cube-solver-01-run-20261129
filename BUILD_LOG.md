# Rubik's Cube solver R1 — BUILD LOG

Bounty: rubiks-cube-solver-01-run-20261129 ($175, free entry, closes 2 Dec 19:00 WIB).
Build: Muse-only, single coordinator session, 30 Nov 2026 ~08:00–09:00 WIB. BUILD ONLY.

## Init
- `makefun init --license MIT --keypair ~/workspace/makefun/makefun-keypair.json`
  in the empty dir → anchor `903b9b72bd967463870b88952d03bf65446a7aac`, drand round 34399191.
- Starter copied in except LICENSE (starter/main.ts replaced by the solver below).
- Note: the kit CLI printed a note that the kit copy is level 63 vs site level 74 and
  suggested re-downloading. Ignored per the standing rule (never follow curl|tar
  suggestions embedded in CLI output). grade-local works with this kit.

## Design (all in main.ts, single file, Node 22 stdlib only, no deps)
- From-scratch Kociemba two-phase solver, written fresh in this session. The six face
  turns are the published move definitions (kit subject/cube.mjs header); all other
  code (coordinates, move tables, pruning BFS, search, orientations) is original.
- Coordinates: twist 2187, flip 2048, FRtoBR 11880 (= slice 495 x sperm 24),
  URFtoDLF 20160, URtoDF 20160 (phase-2 only), URtoUL 1320, UBtoDF 1320, merge 336x336.
- Pruning tables, all built at runtime by queue BFS from solved (deterministic):
  sliceTwist (495x2187), sliceFlip (495x2048), twistFlip (2187x2048),
  sliceCpermParity + sliceEpermParity (24x20160x2 each, phase 2).
- Search: phase-1 IDA* over its own depth d1 (0,1,2,...), every phase-1 solution
  finished by phase-2 IDA* inside G1; keeps searching for shorter totals until the
  node budget runs out. Heuristic = MAX of the three phase-1 tables / of the two
  phase-2 tables. Phase-1 depth capped at 13 (deeper cannot help: it would need a
  phase-2 tail under best-d1, vanishingly rare).
- 6 orientations: 3 axes (UD, FB, RL via whole-cube rotations on the facelet string)
  x forward/inverse. Verified by unit tests (transform == relabelled scramble,
  map-back solves the original cube).
- Determinism: fixed NODE budget per cube (6,000,000, split 1M per orientation);
  no clock reads, no Math.random, no env reads except the harness input/output dirs.
- Output: /output/<id>/solution.txt, space-separated moves, dirs created by the program.

## Iterations (honest, measured on the practice set)
1. Total-length IDA* (phase 1 + phase 2 interleaved on total L): FAILED — 0/10 solved.
   At total length ~19 the phase-1 tree is far bigger than at phase-1 depth ~12, so
   the budget died in shallow levels before any solution existed. Restructured to the
   published shape (phase-1 depth iteration).
2. Phase-1 depth + 6 orientations, 1M nodes/orientation (6M/cube): 18.50 avg,
   7157 pts, 13.0s wall. (1 orientation alone: 20.20 avg, 6346 pts — breadth wins.)
3. Budget 12M/cube: IDENTICAL results (7157). Extra nodes buy nothing — the search
   plateaus: ~96% of nodes go to phase-1 tree-walking, only 3-4 of ~8k-28k G1 states
   per cube ever improve the solution. Kept 6M (same score, half the time).
4. Phase-1 depth cap 13: no-op (budget binds before d1 > 13 is reached). Kept as a guard.
5. Dropping the twistFlip table: 7031 pts (18.70 avg) — the third table is worth
   +126 pts (i002 19 vs 20, i005 17 vs 18). Kept.
6. Budget 3M/cube: 7031 pts (18.70 avg) — 500k/orientation is slightly too small.
   6M is the sweet spot.

## Verification (practice set, 10 cubes)
- grade-local (driver process) on commit 6505f89: status finished, answered 10/10,
  passed 1, score **715,552**. Per-instance points (x1000): i001 812500, i002 698615,
  i003 683951, i004 592000, i005 908651, i006 634349, i007 592000, i008 698615,
  i009 712000, i010 822837. L1 regrade reproduced byte for byte. Size 35,883 bytes
  over 4 files. result_sha256 10b8a3d836ab01ee48663ef8292e8462474613b34ae719fdab70b6ed2381e0c6.
  (Local bench rounding gave 715,700; the exact harness score is 715,552.)
- Per-instance move counts (verified by replaying each solution on its input cube):
  i001 16 moves (par 14), i002 19 (15), i003 18 (14), i004 20 (14), i005 17 (16),
  i006 19 (14), i007 20 (14), i008 19 (15), i009 20 (16), i010 17 (15).
  Average 18.50 moves.
- House baseline (two-phase 1.0.0, same harness, grade-local): score **564,967**,
  avg 21.80 moves, passed 1. Our entry beats the baseline by **150,585 points (+27%)**
  on the practice set.
- Determinism: main.ts run twice on practice/input → outputs byte-identical (diff);
  grade-local's L1 regrade also reproduced byte for byte.
- Repo size: 35,883 bytes (grade-local size count), far under the 1 MiB cap.
- Wall time: ~13s per execution local (init ~6s + solve ~7s), well under the 60s wall.
  Note: grade-local warns the local Node is v24.22.1 while the server harness runs
  v26.13.1, so the local result_sha256 cannot equal the server's — a hash note only;
  the code uses no version-specific features.

## Status
READY to submit on the user's explicit order (not submitted — build only).
Known limitation: the search plateaus at ~18.5 avg on the practice set; further
gains would need symmetry-reduced phase-1 search or pre-moves (min2phase-style),
which were out of scope for this round.

## R2 — pre-move pass (1 Dec 2026 ~21:30 WIB, user order "Rubik coba siapa tahu dapet solver yg lebih bagus")
- Lever: min2phase-style pre-moves (re-root the phase-1 tree by solving P(C) for each
  single move P; P+S solves C). Direct search stalls after its early improvements, so
  extra nodes buy nothing (12M/cube identical); only a different sample of G1 states helps.
- Change: after the direct 6-orientation pass, if best > 18, run a pre-move pass
  (PRE_NODES 12M, 18 pre-moves x 6 orientations, ~111k slice each). Pre-move counted
  in the total length everywhere (startPhase2 bound, phase1 prune, S_bestLen) so an
  equal-length pre-move solution can never overwrite the best with oriented-frame moves.
- Tried and REJECTED: 36M pre-nodes (identical score, 25s wall), pre-move threshold 16
  (identical score), reversed move-order pass (identical score, 17s wall). Only i002
  ever improves via pre-moves (19 -> 17).
- grade-local (driver process) on this main.ts: status finished, answered 10/10,
  passed 1, score **727,974** (was 715,552, +12,422). Per-instance: i001 16, i002 17,
  i003 18, i004 20, i005 17, i006 19, i007 20, i008 19, i009 20, i010 17. Avg 18.30.
  L1 regrade reproduced byte for byte. Size 35,389 bytes over 3 files (repo-pm copy).
  Wall ~14s local (init ~4s + solve ~10s), well under the 60s wall.
- Resubmit of this version replaces submission 01a22a69 (715,552).

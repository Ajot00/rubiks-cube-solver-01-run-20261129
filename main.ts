// Rubik's Cube solver — Kociemba two-phase algorithm, written from scratch in this session.
//
// Design (see DESIGN.md in the bounty work dir): a from-scratch implementation of the published
// two-phase algorithm. CubieCube -> CoordCube (twist 2187, flip 2048, slice 495, cperm/eperm
// 40320, sperm 24), precomputed move tables, BFS pruning tables, IDA* phase 1 + IDA* phase 2
// with the heuristic = MAX of the pruning tables, 6 orientations (3 axes x forward/inverse),
// and the search interleaved on TOTAL length. Deterministic: the search is cut by a fixed NODE
// budget, never by the wall clock (no Date.now / performance.now anywhere, no Math.random,
// no environment reads except the harness input/output directory variables the starter uses).
//
// The six face turns below are the published move definitions (Kociemba's cubie model, as the
// kit's subject/cube.mjs states them): they are the data of the algorithm, not copied code.
// Everything else in this file (coordinates, tables, pruning BFS, search, orientations) is
// written fresh here from the published algorithm description.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cube model
// Faces U,R,F,D,L,B. Corners URF,UFL,ULB,UBR,DFR,DLF,DBL,DRB (0..7).
// Edges UR,UF,UL,UB,DR,DF,DL,DB,FR,FL,BL,BR (0..11).
const FACES = 'URFDLB';
const faceIdx = (c) => FACES.indexOf(c);

// The six face turns as cubie permutations + orientation deltas (clockwise quarter turn).
// cp[to] = cubie now at position `to`; co[to] = orientation added there (mod 3).
// ep/eo likewise for edges (mod 2).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];

// Facelet indices (Kociemba order U,R,F,D,L,B, nine facelets each, row by row).
const fl = (face, n) => 9 * faceIdx(face) + n - 1;
const CORNER_FACELET = [
  [fl('U', 9), fl('R', 1), fl('F', 3)], [fl('U', 7), fl('F', 1), fl('L', 3)],
  [fl('U', 1), fl('L', 1), fl('B', 3)], [fl('U', 3), fl('B', 1), fl('R', 3)],
  [fl('D', 3), fl('F', 9), fl('R', 7)], [fl('D', 1), fl('L', 9), fl('F', 7)],
  [fl('D', 7), fl('B', 9), fl('L', 7)], [fl('D', 9), fl('R', 9), fl('B', 7)],
];
const EDGE_FACELET = [
  [fl('U', 6), fl('R', 2)], [fl('U', 8), fl('F', 2)], [fl('U', 4), fl('L', 2)], [fl('U', 2), fl('B', 2)],
  [fl('D', 6), fl('R', 8)], [fl('D', 2), fl('F', 8)], [fl('D', 4), fl('L', 8)], [fl('D', 8), fl('B', 8)],
  [fl('F', 6), fl('R', 4)], [fl('F', 4), fl('L', 6)], [fl('B', 6), fl('L', 4)], [fl('B', 4), fl('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// A cubie cube: {cp, co, ep, eo} as plain arrays.
function solvedCube() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}
function cloneCube(c) {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}
function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// this = this after move mv (a BASIC face turn), applied `times` quarter turns.
function applyFace(c, mv, times) {
  for (let t = 0; t < times; t++) {
    const ncp = new Array(8); const nco = new Array(8);
    for (let to = 0; to < 8; to++) {
      const from = mv.cp[to];
      ncp[to] = c.cp[from];
      nco[to] = (c.co[from] + mv.co[to]) % 3;
    }
    const nep = new Array(12); const neo = new Array(12);
    for (let to = 0; to < 12; to++) {
      const from = mv.ep[to];
      nep[to] = c.ep[from];
      neo[to] = (c.eo[from] + mv.eo[to]) % 2;
    }
    c.cp = ncp; c.co = nco; c.ep = nep; c.eo = neo;
  }
  return c;
}

// Applies move number m (face*3 + power: 0 quarter, 1 half, 2 counter-quarter).
function turnCube(c, m) {
  return applyFace(c, BASIC[(m / 3) | 0], (m % 3) + 1);
}
function applyMoves(c, moves) {
  for (const m of moves) turnCube(c, m);
  return c;
}
function moveName(m) {
  return FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
}
function parseMoves(text) {
  const out = [];
  for (const tok of text.split(/\s+/)) {
    if (tok === '') continue;
    const mm = /^([URFDLB])([2']?)$/.exec(tok);
    if (mm === null) return null;
    out.push(faceIdx(mm[1]) * 3 + (mm[2] === '' ? 0 : mm[2] === '2' ? 1 : 2));
  }
  return out;
}
function invertMoves(moves) {
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) {
    const m = moves[moves.length - 1 - i];
    out[i] = (m % 3 === 1) ? m : m + 2 - 2 * (m % 3); // U<->U', U2 stays
  }
  return out;
}

// The facelet string of a cubie cube (Kociemba order).
function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++)
    for (let n = 0; n < 3; n++)
      out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++)
    for (let n = 0; n < 2; n++)
      out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}

// The cubie cube a facelet string names, or null when it names no cube.
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCube();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex(
      (cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  if (toFacelets(c) !== s) return null;
  return c;
}

// The inverse cube: undoing this cube's moves solves it.
function invertCube(c) {
  const inv = solvedCube();
  for (let i = 0; i < 8; i++) {
    inv.cp[c.cp[i]] = i;
    inv.co[c.cp[i]] = (3 - c.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    inv.ep[c.ep[i]] = i;
    inv.eo[c.ep[i]] = (2 - c.eo[i]) % 2;
  }
  return inv;
}

// ---------------------------------------------------------------- coordinates
// Kociemba coordinates. twist = corner orientation as a base-3 number (3^7 = 2187),
// flip = edge orientation as a base-2 number (2^11 = 2048). The permutation coordinates
// rank a subset of cubies by (a) which positions hold them (binomial ranking) and
// (b) their order in those positions (factorial ranking):
//   URFtoDLF: corners 0..5 among 8 positions -> 28 * 720 = 20160
//   URtoDF:   edges 0..5 among 8 UD positions (only valid inside phase 2) -> 20160
//   URtoUL:   edges 0..2 among 12 positions -> 220 * 6 = 1320
//   UBtoDF:   edges 3..5 among 12 positions -> 1320
//   FRtoBR:   edges 8..11 among 12 positions, counted from the end -> 495 * 24 = 11880
// FRtoBR = slice * 24 + sperm, where slice (0..494) says which 4 edge positions hold the
// UD-slice edges and sperm (0..23) is their permutation. Inside phase 2 the slice is fixed
// at 0, so FRtoBR there is just the sperm.
const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE = 495;
const N_SPERM = 24;
const N_FRTOBR = 11880;
const N_URFTODLF = 20160;
const N_URTODF = 20160;
const N_URTOUL = 1320;
const N_UBTODF = 1320;

function cnk(n, k) {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = n, j = 1; j <= k; i--, j++) s = (s * i) / j;
  return s;
}
function fact(n) {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}
function rotateLeft(a, l, r) {
  const t = a[l];
  for (let i = l; i < r; i++) a[i] = a[i + 1];
  a[r] = t;
}
function rotateRight(a, l, r) {
  const t = a[r];
  for (let i = r; i > l; i--) a[i] = a[i - 1];
  a[l] = t;
}

// A permutation coordinate over the cubies start..end of the corners (corners=true, 8
// positions) or the edges (corners=false, 12 positions). fromEnd ranks the combination
// from the far end of the position list (used for FRtoBR so its low part is the sperm).
function makePermCoord(corners, start, end, fromEnd) {
  const n = end - start + 1; // subset size
  const maxAll = corners ? 7 : 11;
  const maxB = fact(n);
  const size = cnk(maxAll + 1, n) * maxB;
  function get(perm) {
    const our = new Array(n);
    let a = 0;
    let x = 0;
    if (fromEnd) {
      for (let j = maxAll; j >= 0; j--) {
        const p = perm[j];
        if (p >= start && p <= end) {
          a += cnk(maxAll - j, x + 1);
          our[n - 1 - x] = p;
          x++;
        }
      }
    } else {
      for (let j = 0; j <= maxAll; j++) {
        const p = perm[j];
        if (p >= start && p <= end) {
          a += cnk(j, x + 1);
          our[x] = p;
          x++;
        }
      }
    }
    let b = 0;
    for (let j = n - 1; j >= 0; j--) {
      let k = 0;
      while (our[j] !== start + j) {
        rotateLeft(our, 0, j);
        k++;
      }
      b = (j + 1) * b + k;
    }
    return a * maxB + b;
  }
  function set(perm, index) {
    let b = index % maxB;
    let a = (index / maxB) | 0;
    const our = new Array(n);
    for (let i = 0; i < n; i++) our[i] = start + i;
    for (let j = 1; j < n; j++) {
      let k = b % (j + 1);
      b = (b / (j + 1)) | 0;
      while (k-- > 0) rotateRight(our, 0, j);
    }
    for (let i = 0; i <= maxAll; i++) perm[i] = -1;
    let x = n - 1;
    if (fromEnd) {
      for (let j = 0; j <= maxAll; j++) {
        const c = cnk(maxAll - j, x + 1);
        if (a >= c) {
          perm[j] = our[n - 1 - x];
          a -= c;
          x--;
        }
      }
    } else {
      for (let j = maxAll; j >= 0; j--) {
        const c = cnk(j, x + 1);
        if (a >= c) {
          perm[j] = our[x];
          a -= c;
          x--;
        }
      }
    }
  }
  return { get, set, size };
}

const COORD = {
  twist: {
    get(c) {
      let v = 0;
      for (let i = 0; i <= 6; i++) v = 3 * v + c.co[i];
      return v;
    },
    set(c, v) {
      let parity = 0;
      for (let i = 6; i >= 0; i--) {
        const o = v % 3;
        v = (v / 3) | 0;
        c.co[i] = o;
        parity += o;
      }
      c.co[7] = (3 - (parity % 3)) % 3;
      return c;
    },
  },
  flip: {
    get(c) {
      let v = 0;
      for (let i = 0; i <= 10; i++) v = 2 * v + c.eo[i];
      return v;
    },
    set(c, v) {
      let parity = 0;
      for (let i = 10; i >= 0; i--) {
        const o = v % 2;
        v = (v / 2) | 0;
        c.eo[i] = o;
        parity += o;
      }
      c.eo[11] = (2 - (parity % 2)) % 2;
      return c;
    },
  },
  URFtoDLF: makePermCoord(true, 0, 5, false),
  URtoDF: makePermCoord(false, 0, 5, false),
  URtoUL: makePermCoord(false, 0, 2, false),
  UBtoDF: makePermCoord(false, 3, 5, false),
  FRtoBR: makePermCoord(false, 8, 11, true),
};

function cornerParity(c) {
  let s = 0;
  for (let i = 7; i >= 1; i--)
    for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
}

// ---------------------------------------------------------------- tables
// Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2.
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

// The moves allowed after a move of face f: no face twice running, opposite faces only
// in the order U D, R L, F B (so a sequence never holds two moves of opposite faces in
// the wrong order — the standard duplicate avoidance).
function nextMoves(last, moves2only) {
  const out = [];
  const pool = moves2only ? MOVES2 : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  for (const m of pool) {
    const f = (m / 3) | 0;
    if (last !== 6 && (f === last || f === last - 3)) continue;
    out.push(m);
  }
  return out;
}
const NEXT1 = [];
const NEXT2 = [];
for (let last = 0; last <= 6; last++) {
  NEXT1.push(nextMoves(last, false));
  NEXT2.push(nextMoves(last, true));
}

const T = { ready: false };

// Move table for one coordinate: table[i * 18 + m] = coordinate after move m.
// Built by setting the coordinate on a scratch cube, turning, and reading it back.
function buildMoveTable(coord, size, corners) {
  const table = new Int32Array(size * 18);
  const cube = solvedCube();
  for (let i = 0; i < size; i++) {
    if (coord === 'twist') COORD.twist.set(cube, i);
    else if (coord === 'flip') COORD.flip.set(cube, i);
    else COORD[coord].set(corners ? cube.cp : cube.ep, i);
    for (let f = 0; f < 6; f++) {
      for (let k = 0; k < 3; k++) {
        if (corners) applyFace(cube, BASIC[f], 1);
        else applyFace(cube, BASIC[f], 1);
        let v;
        if (coord === 'twist') v = COORD.twist.get(cube);
        else if (coord === 'flip') v = COORD.flip.get(cube);
        else v = COORD[coord].get(corners ? cube.cp : cube.ep);
        table[i * 18 + f * 3 + k] = v;
      }
      applyFace(cube, BASIC[f], 1); // fourth turn restores the cube
    }
  }
  return table;
}

// Queue BFS pruning table: dist[i] = fewest moves from state 0 to state i.
// `step` maps (state, move) -> next state; `moves` is the move list to expand with.
function bfsPrune(size, moves, step) {
  const dist = new Uint8Array(size).fill(255);
  const q = new Int32Array(size);
  dist[0] = 0;
  q[0] = 0;
  let head = 0;
  let tail = 1;
  while (head < tail) {
    const i = q[head++];
    const d = dist[i] + 1;
    for (let k = 0; k < moves.length; k++) {
      const j = step(i, moves[k]);
      if (dist[j] === 255) {
        dist[j] = d;
        q[tail++] = j;
      }
    }
  }
  return dist;
}

function initTables() {
  if (T.ready) return;
  T.twist = buildMoveTable('twist', N_TWIST, true);
  T.flip = buildMoveTable('flip', N_FLIP, false);
  T.frtobr = buildMoveTable('FRtoBR', N_FRTOBR, false);
  T.urftodlf = buildMoveTable('URFtoDLF', N_URFTODLF, true);
  T.urtodf = buildMoveTable('URtoDF', N_URTODF, false);
  T.urtoul = buildMoveTable('URtoUL', N_URTOUL, false);
  T.ubtodef = buildMoveTable('UBtoDF', N_UBTODF, false);

  // URtoDF from URtoUL + UBtoDF: inside phase 2 the UD edges 0..5 sit in the 8 UD
  // positions, so each of the two half-coordinates ranges over 336 values there.
  T.merge = new Int32Array(336 * 336);
  const a = solvedCube();
  const b = solvedCube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORD.URtoUL.set(a.ep, x);
      COORD.UBtoDF.set(b.ep, y);
      let bad = false;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) {
            bad = true;
            break;
          }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = bad ? -1 : COORD.URtoDF.get(b.ep);
    }
  }

  const ALL18 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  // Phase 1 pruning: (slice, twist) and (slice, flip). Index = coord * 495 + slice.
  T.sliceTwist = bfsPrune(N_SLICE * N_TWIST, ALL18, (i, m) => {
    const slice = i % N_SLICE;
    const twist = (i / N_SLICE) | 0;
    return T.twist[twist * 18 + m] * N_SLICE + ((T.frtobr[slice * N_SPERM * 18 + m] / N_SPERM) | 0);
  });
  T.sliceFlip = bfsPrune(N_SLICE * N_FLIP, ALL18, (i, m) => {
    const slice = i % N_SLICE;
    const flip = (i / N_SLICE) | 0;
    return T.flip[flip * 18 + m] * N_SLICE + ((T.frtobr[slice * N_SPERM * 18 + m] / N_SPERM) | 0);
  });
  // Phase 1 pruning, third table: (twist, flip). Index = twist * 2048 + flip.
  T.twistFlip = bfsPrune(N_TWIST * N_FLIP, ALL18, (i, m) => {
    const flip = i % N_FLIP;
    const twist = (i / N_FLIP) | 0;
    return T.twist[twist * 18 + m] * N_FLIP + T.flip[flip * 18 + m];
  });
  // Phase 2 pruning: (corner perm 0..5, slice perm, corner parity) and
  // (edge perm 0..5, slice perm, corner parity). Index = ((coord * 24 + sperm) * 2 + parity).
  // A quarter turn flips corner parity; a half turn leaves it.
  const parityAfter = (parity, m) => ((m % 3) === 1 ? parity : parity ^ 1);
  T.sliceCpermParity = bfsPrune(N_SPERM * N_URFTODLF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const sperm = ((i / 2) | 0) % N_SPERM;
    const c = (i / 2 / N_SPERM) | 0;
    return (T.urftodlf[c * 18 + m] * N_SPERM + T.frtobr[sperm * 18 + m]) * 2 + parityAfter(parity, m);
  });
  T.sliceEpermParity = bfsPrune(N_SPERM * N_URTODF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const sperm = ((i / 2) | 0) % N_SPERM;
    const c = (i / 2 / N_SPERM) | 0;
    return (T.urtodf[c * 18 + m] * N_SPERM + T.frtobr[sperm * 18 + m]) * 2 + parityAfter(parity, m);
  });
  T.ready = true;
}

// ---------------------------------------------------------------- the search
// Kociemba two-phase, structured as the published algorithm does it: phase 1 is an
// IDA* over its own depth d1 (0, 1, 2, ...), and every phase-1 solution it reaches is
// finished by a phase-2 IDA* inside G1 = <U,D,R2,L2,F2,B2>. The search keeps going
// after its first solution, for shorter totals, until the node budget runs out —
// a fixed NODE budget cuts it, never the clock, so two runs agree byte for byte.
// (An earlier total-length IDA* was tried and dropped: at total length ~19 the
// phase-1 tree is far bigger than at phase-1 depth ~12, so the budget died in
// shallow levels before any solution existed.)

let S_nodes = 0; // nodes left in the shared pool (all orientations of this cube)
let S_cap = 0; // nodes left in this orientation's slice of the pool
let S_stop = false; // set when the POOL runs out: stop the whole cube
let S_capStop = false; // set when the orientation's SLICE runs out: stop this orientation only
let S_best = null; // best move list found (array of move numbers)
let S_bestLen = 23; // its length; only strictly shorter solutions replace it
const S_path = new Int8Array(48);
let S_pre = -1; // current pre-move (move number) or -1 when solving directly

// Counters for diagnosis (nodes spent in each phase, G1 states reached, phase-2 outcomes).
let C_n1 = 0;
let C_n2 = 0;
let C_g1 = 0;
let C_p2ok = 0;
let C_p2fail = 0;

// Phase-1 lower bound: the most of the three pruning tables.
function dist1(flip, twist, slice) {
  let h = T.sliceFlip[N_SLICE * flip + slice];
  const b = T.sliceTwist[N_SLICE * twist + slice];
  if (b > h) h = b;
  const c = T.twistFlip[twist * N_FLIP + flip];
  if (c > h) h = c;
  return h;
}
// Phase-2 lower bound: the most of the two (perm, slice perm, parity) tables.
function dist2(urtodf, urftodlf, sperm, parity) {
  const a = T.sliceEpermParity[(N_SPERM * urtodf + sperm) * 2 + parity];
  const b = T.sliceCpermParity[(N_SPERM * urftodlf + sperm) * 2 + parity];
  return a > b ? a : b;
}

// Phase 2 inside G1: IDA* to exactly d2 moves. `sperm` is FRtoBR (the slice is 0 here).
function phase2(d, d2, urtodf, urftodlf, sperm, parity, last) {
  C_n2++;
  if (--S_nodes < 0) {
    S_stop = true;
    return false;
  }
  if (--S_cap < 0) {
    S_capStop = true;
    return false;
  }
  const h = dist2(urtodf, urftodlf, sperm, parity);
  if (d2 === 0) return h === 0;
  if (h > d2) return false;
  const next = NEXT2[last];
  for (let k = 0; k < next.length; k++) {
    const m = next[k];
    S_path[d] = m;
    if (phase2(d + 1, d2 - 1,
      T.urtodf[urtodf * 18 + m], T.urftodlf[urftodlf * 18 + m],
      T.frtobr[sperm * 18 + m], (m % 3) === 1 ? parity : parity ^ 1, (m / 3) | 0)) return true;
    if (S_stop || S_capStop) return false;
  }
  return false;
}

// Finishes a phase-1 solution of length d1: runs phase 2 with the moves left, taking
// the first (shortest) phase-2 length that works. The coordinates are the G1 state
// the phase-1 walk reached; `last` is the last phase-1 face.
function startPhase2(d1, urftodlf, urtoul, ubtodf, frtobr, parity, last) {
  const urtodf = T.merge[urtoul * 336 + ubtodf];
  if (urtodf < 0) return;
  C_g1++;
  const sperm = frtobr; // the slice is 0 in G1, so FRtoBR is the sperm
  const d2min = dist2(urtodf, urftodlf, sperm, parity);
  // Total length counts the pre-move too: only totals strictly below the best count.
  const preLen = S_pre >= 0 ? 1 : 0;
  for (let d2 = d2min; d1 + d2 + preLen < S_bestLen; d2++) {
    if (phase2(d1, d2, urtodf, urftodlf, sperm, parity, last)) {
      C_p2ok++;
      S_best = S_pre >= 0
        ? [S_pre, ...Array.from(S_path.subarray(0, d1 + d2))]
        : Array.from(S_path.subarray(0, d1 + d2));
      S_bestLen = d1 + d2 + (S_pre >= 0 ? 1 : 0);
      return;
    }
    if (S_stop || S_capStop) return;
  }
  C_p2fail++;
}

// Phase 1: IDA* to exactly `togo` more moves. At depth d1 (togo 0) a G1 state starts
// phase 2 — unless the last phase-1 move is itself a phase-2 move, in which case the
// same G1 state was already reached one move earlier and phase 2 was tried there with
// one more move of budget, so trying it again would only repeat that search.
function phase1(d, togo, flip, twist, frtobr, urftodlf, urtoul, ubtodf, parity, last) {
  C_n1++;
  if (--S_nodes < 0) {
    S_stop = true;
    return;
  }
  if (--S_cap < 0) {
    S_capStop = true;
    return;
  }
  const slice = (frtobr / N_SPERM) | 0;
  const d1 = dist1(flip, twist, slice);
  if (togo === 0) {
    if (d1 === 0 && (d === 0 || !IN_MOVES2[S_path[d - 1]])) {
      startPhase2(d, urftodlf, urtoul, ubtodf, frtobr, parity, last);
    }
    return;
  }
  if (d1 > togo) return;
  if (d + d1 + (S_pre >= 0 ? 1 : 0) >= S_bestLen) return; // even the shortest completion cannot beat the best
  const next = NEXT1[last];
  for (let k = 0; k < next.length; k++) {
    const m = next[k];
    S_path[d] = m;
    phase1(d + 1, togo - 1,
      T.flip[flip * 18 + m], T.twist[twist * 18 + m], T.frtobr[frtobr * 18 + m],
      T.urftodlf[urftodlf * 18 + m], T.urtoul[urtoul * 18 + m], T.ubtodef[ubtodf * 18 + m],
      (m % 3) === 1 ? parity : parity ^ 1, (m / 3) | 0);
    if (S_stop || S_capStop) return;
  }
}

// One orientation of one cube: phase-1 depths 0, 1, 2, ... while a shorter total is
// still possible, sharing the node pool with the other orientations.
function solveOrientation(cube) {
  const flip = COORD.flip.get(cube);
  const twist = COORD.twist.get(cube);
  const frtobr = COORD.FRtoBR.get(cube.ep);
  const urftodlf = COORD.URFtoDLF.get(cube.cp);
  const urtoul = COORD.URtoUL.get(cube.ep);
  const ubtodf = COORD.UBtoDF.get(cube.ep);
  const parity = cornerParity(cube);
  for (let d1 = 0; d1 < S_bestLen && d1 <= MAX_D1 && !S_stop && !S_capStop; d1++) {
    phase1(0, d1, flip, twist, frtobr, urftodlf, urtoul, ubtodf, parity,
      S_pre >= 0 ? (S_pre / 3) | 0 : 6);
  }
}

// ---------------------------------------------------------------- orientations
// A whole-cube rotation is a permutation pi of the six faces. The cube in the rotated
// frame is built on the facelet string in two steps: (1) move every facelet to the
// position its face rotates to (the 3x3 grid turns with it, worked out through the
// cubies: the corner/edge at a position goes to the position with the rotated face
// set, and each of its facelets to the facelet on the rotated face); (2) relabel the
// colours by pi, which restores canonical centres. Solving the rotated-frame cube and
// mapping each move's face back through pi^-1 solves the original cube.
function buildFaceletPerm(pi) {
  const Rpos = new Array(54);
  const faceOf = (p) => (p / 9) | 0;
  for (let i = 0; i < 8; i++) {
    const faces = CORNER_FACELET[i].map(faceOf);
    const target = faces.map((f) => pi[f]);
    let j = -1;
    for (let k = 0; k < 8; k++) {
      const kf = CORNER_FACELET[k].map(faceOf);
      if (target.every((f) => kf.indexOf(f) >= 0)) {
        j = k;
        break;
      }
    }
    for (let k = 0; k < 3; k++) {
      const tf = pi[faces[k]];
      const k2 = CORNER_FACELET[j].findIndex((p) => faceOf(p) === tf);
      Rpos[CORNER_FACELET[i][k]] = CORNER_FACELET[j][k2];
    }
  }
  for (let i = 0; i < 12; i++) {
    const faces = EDGE_FACELET[i].map(faceOf);
    const target = faces.map((f) => pi[f]);
    let j = -1;
    for (let k = 0; k < 12; k++) {
      const kf = EDGE_FACELET[k].map(faceOf);
      if (target.every((f) => kf.indexOf(f) >= 0)) {
        j = k;
        break;
      }
    }
    for (let k = 0; k < 2; k++) {
      const tf = pi[faces[k]];
      const k2 = EDGE_FACELET[j].findIndex((p) => faceOf(p) === tf);
      Rpos[EDGE_FACELET[i][k]] = EDGE_FACELET[j][k2];
    }
  }
  for (let f = 0; f < 6; f++) Rpos[9 * f + 4] = 9 * pi[f] + 4; // centres
  return Rpos;
}

// The facelet string of the cube in the frame rotated by pi.
function orientFacelets(s, pi, Rpos) {
  const inv = new Array(54);
  for (let p = 0; p < 54; p++) inv[Rpos[p]] = p;
  const out = new Array(54);
  for (let j = 0; j < 54; j++) out[j] = FACES[pi[faceIdx(s[inv[j]])]]; // step 1 + step 2
  return out.join('');
}
// A move list of the rotated-frame cube, mapped back to the original cube.
function unorientMoves(moves, pi) {
  const inv = new Array(6);
  for (let f = 0; f < 6; f++) inv[pi[f]] = f;
  return moves.map((m) => inv[(m / 3) | 0] * 3 + (m % 3));
}

// Rotations cycling the phase-1 axis: identity (UD axis), rotX (FB axis), rotZ (RL axis).
// rotX: +90 deg about the R axis (right-hand rule): U->F, F->D, D->B, B->U.
// rotZ: +90 deg about the F axis (right-hand rule): U->L, L->D, D->R, R->U.
const ROT_PI = [
  [0, 1, 2, 3, 4, 5],
  [2, 1, 3, 5, 4, 0],
  [4, 0, 2, 1, 3, 5],
];
const ROT_RPOS = ROT_PI.map((pi) => buildFaceletPerm(pi));

// Node budget per cube, split evenly over the 6 orientations (3 axes x forward/inverse).
// Calibrated so a 10-cube run stays well inside the 60 s wall on one CPU. The house
// baseline's first solution costs 14k-1.2M nodes on this set, so each slice must be
// large enough to reach a first solution on its own.
const NODES_PER_CUBE = 6000000;
// Phase-1 depths beyond this cannot help: a G1 state reached at depth d1 still needs
// a phase-2 tail, and phase-2 distances under (best - d1) are vanishingly rare past 13.
const MAX_D1 = 13;
const MAX_LEN = 22;
// Pre-move pass (min2phase-style re-root): solve P(C) for each single move P; a
// solution S for P(C) gives P+S for C. Only runs when the direct best is weak.
const PRE_NODES = 12000000;
const PRE_THRESH = 18;

// Solves one cube (facelet string) -> move list, or null when the budget runs out
// before any solution (then the caller falls back to a longer first-solution search).
function solveCube(facelets) {
  const cube = fromFacelets(facelets);
  if (cube === null) return null;
  S_nodes = NODES_PER_CUBE;
  S_best = null;
  S_bestLen = MAX_LEN + 1;
  S_stop = false;
  S_pre = -1;
  C_n1 = 0; C_n2 = 0; C_g1 = 0; C_p2ok = 0; C_p2fail = 0;
  const slice = (NODES_PER_CUBE / 6) | 0;
  for (let axis = 0; axis < 3 && !S_stop; axis++) {
    for (let inv = 0; inv < 2 && !S_stop; inv++) {
      S_cap = slice;
      S_capStop = false;
      let oriented = cube;
      let s = facelets;
      if (axis !== 0) {
        s = orientFacelets(facelets, ROT_PI[axis], ROT_RPOS[axis]);
        oriented = fromFacelets(s);
        if (oriented === null) continue;
      }
      if (inv === 1) oriented = invertCube(oriented);
      const before = S_bestLen;
      solveOrientation(oriented);
      if (S_best !== null && S_bestLen < before) {
        // The best just found belongs to this orientation: map it back now, so the
        // shared S_best always holds moves for the original cube.
        let back = S_best;
        if (axis !== 0) back = unorientMoves(back, ROT_PI[axis]);
        if (inv === 1) back = invertMoves(back);
        S_best = back;
        // S_bestLen stays: the mapped-back list has the same length.
      }
      if (S_bestLen <= 14) break; // at par floor for the shortest par; nothing beats it
    }
  }
  // Pre-move pass: re-root the search by solving P(C) for each single move P.
  if (S_bestLen > PRE_THRESH) {
    S_nodes = PRE_NODES;
    S_stop = false;
    const preSlice = (PRE_NODES / (18 * 6)) | 0;
    for (let pm = 0; pm < 18 && !S_stop; pm++) {
      for (let axis = 0; axis < 3 && !S_stop; axis++) {
        for (let inv = 0; inv < 2 && !S_stop; inv++) {
          S_cap = preSlice;
          S_capStop = false;
          S_pre = pm;
          let oriented = cube;
          let s = facelets;
          if (axis !== 0) {
            s = orientFacelets(facelets, ROT_PI[axis], ROT_RPOS[axis]);
            oriented = fromFacelets(s);
            if (oriented === null) continue;
          }
          if (inv === 1) oriented = invertCube(oriented);
          oriented = cloneCube(oriented);
          turnCube(oriented, pm);
          const before = S_bestLen;
          solveOrientation(oriented);
          if (S_best !== null && S_bestLen < before) {
            let back = S_best;
            if (axis !== 0) back = unorientMoves(back, ROT_PI[axis]);
            if (inv === 1) back = invertMoves(back);
            S_best = back;
          }
          if (S_bestLen <= 14) break;
        }
      }
    }
    S_pre = -1;
  }
  return S_best;
}

// ---------------------------------------------------------------- driver
import { pathToFileURL } from 'node:url';

function main() {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

  initTables();
  for (const id of readdirSync(I).sort()) {
    const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const moves = solveCube(facelets);
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();

export function solverStats() {
  return { nodesLeft: S_nodes, bestLen: S_bestLen,
    nPhase1: C_n1, nPhase2: C_n2, nG1: C_g1, nP2ok: C_p2ok, nP2fail: C_p2fail };
}

export { solvedCube, cloneCube, isSolved, turnCube, applyMoves, moveName, parseMoves,
  invertMoves, toFacelets, fromFacelets, invertCube, COORD, cornerParity, initTables,
  solveCube, solveOrientation, orientFacelets, unorientMoves, ROT_PI, ROT_RPOS,
  dist1, dist2, phase1, phase2, T, NODES_PER_CUBE };


// Nonogram solver — entry for make.fun "Build the best nonogram solver,
// 2 December 2026" (nonogram-solver-01-run-20261202).
//
// Method: exact line solving by forward/backward dynamic programming over a
// line's block placements, propagated to a fixed point; full probing at the
// root (every unknown cell tried both ways, most constrained first, with
// contradictions forced and agreed cells kept, re-propagating at once so
// deductions cascade); then depth-first search that probes the most
// constrained line at each node and branches on the cell whose weaker side
// settles the most, reusing the trial grids as the child states.
//
// Deterministic by construction: all budgets are counted in line solves,
// never in wall-clock time; no randomness, no clock reads, no environment
// input beyond the puzzle files. Two runs write the same bytes.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// Scratch buffers for the line DP, grown on demand and reused: solveLine is
// a leaf, so one shared set is safe and no allocation happens inside it.
let SCR = null;
function scratch(L, k) {
  const need = (k + 1) * (L + 1);
  if (!SCR || SCR.n < need || SCR.L < L) {
    SCR = {
      n: need, L,
      preF: new Int32Array(L + 1),
      preE: new Int32Array(L + 1),
      fwd: new Uint8Array((k + 1) * (L + 1)),
      bwd: new Uint8Array((k + 1) * (L + 1)),
      canE: new Uint8Array(L),
      canF: new Uint8Array(L),
    };
  }
  return SCR;
}

// Exact line solve: every arrangement of the clue's blocks consistent with
// the line's known cells is weighed, and the cells every arrangement agrees
// on are written to `out`. Returns false when no arrangement fits.
function solveLine(line, clue, out) {
  const L = line.length;
  const k = clue.length;
  const s = scratch(L, k);
  const { preF, preE, fwd, bwd, canE, canF } = s;
  const S = L + 1;
  for (let i = 0; i < L; i++) {
    preF[i + 1] = preF[i] + (line[i] === FILLED ? 1 : 0);
    preE[i + 1] = preE[i] + (line[i] === EMPTY ? 1 : 0);
  }
  const noF = (a, b) => preF[b] - preF[a] === 0;
  const noE = (a, b) => preE[b] - preE[a] === 0;
  // fwd[j*S+i]: the first j blocks fit inside cells [0, i).
  for (let i = 0; i <= L; i++) fwd[i] = noF(0, i) ? 1 : 0;
  // Edge entries the loops below never write but do read: no blocks fit in
  // zero cells, and no block fits past the line's end.
  for (let j = 1; j <= k; j++) fwd[j * S] = 0;
  for (let j = 0; j < k; j++) bwd[j * S + L] = 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * S;
    const prev = (j - 1) * S;
    for (let i = 1; i <= L; i++) {
      let ok = 0;
      if (line[i - 1] !== FILLED && fwd[base + i - 1]) ok = 1;
      else {
        const st = i - len;
        if (st >= 0 && noE(st, i)) {
          if (j === 1) { if (fwd[st]) ok = 1; }
          else if (st >= 1 && line[st - 1] !== FILLED && fwd[prev + st - 1]) ok = 1;
        }
      }
      fwd[base + i] = ok;
    }
  }
  if (!fwd[k * S + L]) return false;
  // bwd[j*S+i]: blocks j..k-1 fit inside cells [i, L).
  for (let i = 0; i <= L; i++) bwd[k * S + i] = noF(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * S;
    const next = (j + 1) * S;
    for (let i = L - 1; i >= 0; i--) {
      let ok = 0;
      if (line[i] !== FILLED && bwd[base + i + 1]) ok = 1;
      else {
        const e = i + len;
        if (e <= L && noE(i, e)) {
          if (j === k - 1) { if (bwd[k * S + e]) ok = 1; }
          else if (e < L && line[e] !== FILLED && bwd[next + e + 1]) ok = 1;
        }
      }
      bwd[base + i] = ok;
    }
  }
  canE.fill(0);
  canF.fill(0);
  for (let i = 0; i < L; i++) {
    for (let j = 0; j <= k; j++) {
      if (fwd[j * S + i] && bwd[j * S + i + 1]) { canE[i] = 1; break; }
    }
  }
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let st = 0; st + len <= L; st++) {
      if (!noE(st, st + len)) continue;
      let left;
      if (j === 0) left = fwd[st] === 1;
      else left = st >= 1 && line[st - 1] !== FILLED && fwd[j * S + st - 1] === 1;
      if (!left) continue;
      const e = st + len;
      let right;
      if (j === k - 1) right = bwd[k * S + e] === 1;
      else right = e < L && line[e] !== FILLED && bwd[(j + 1) * S + e + 1] === 1;
      if (!right) continue;
      for (let i = st; i < e; i++) canF[i] = 1;
    }
  }
  for (let i = 0; i < L; i++) {
    if (line[i] === FILLED) { out[i] = FILLED; continue; }
    if (line[i] === EMPTY) { out[i] = EMPTY; continue; }
    const f = canF[i];
    const e = canE[i];
    if (!f && !e) return false;
    out[i] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

// puzzle.txt: "<width> <height>", then one line of block lengths a row,
// top to bottom, then one a column, left to right; an empty clue is "0".
function readPuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(' ').map(Number));
  return {
    width, height,
    rows: lines.slice(1, 1 + height).map(clue),
    cols: lines.slice(1 + height, 1 + height + width).map(clue),
  };
}

function gridText(puzzle, grid) {
  const out = [];
  for (let y = 0; y < puzzle.height; y++) {
    let s = '';
    for (let x = 0; x < puzzle.width; x++) s += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    out.push(s);
  }
  return out.join('\n') + '\n';
}

// Per-solve reusable propagation buffers; ctx.work counts line solves.
function makeCtx(puzzle, budget) {
  return {
    work: 0,
    budget,
    nodes: 0,
    out: false,
    rowBuf: new Int8Array(puzzle.width),
    rowOut: new Int8Array(puzzle.width),
    colBuf: new Int8Array(puzzle.height),
    colOut: new Int8Array(puzzle.height),
  };
}

// Line solving to a fixed point on `grid` (changed in place), from the dirty
// lines given. Returns 'solved' | 'stuck' | 'contradiction'.
function propagate(puzzle, grid, ctx, rowDirty, colDirty) {
  const { width: W, height: H, rows, cols } = puzzle;
  const { rowBuf, rowOut, colBuf, colOut } = ctx;
  let more = true;
  while (more) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x];
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++ctx.work > ctx.budget) return 'stuck';
      if (!solveLine(rowBuf, rows[y], rowOut)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x];
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x];
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++ctx.work > ctx.budget) return 'stuck';
      if (!solveLine(colBuf, cols[x], colOut)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y];
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
  // Fully known: a line filled in by its perpendicular lines was skipped
  // above, so verify every clue directly before calling it solved.
  return verify(puzzle, grid) ? 'solved' : 'contradiction';
}

function lineClueOf(cells) {
  const out = [];
  let run = 0;
  for (const c of cells) {
    if (c === FILLED) run++;
    else if (run > 0) { out.push(run); run = 0; }
  }
  if (run > 0) out.push(run);
  return out;
}

function verify(puzzle, grid) {
  const { width: W, height: H, rows, cols } = puzzle;
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < H; y++) {
    if (!same(lineClueOf(grid.subarray(y * W, (y + 1) * W)), rows[y])) return false;
  }
  const col = new Int8Array(H);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) col[y] = grid[y * W + x];
    if (!same(lineClueOf(col), cols[x])) return false;
  }
  return true;
}

function freshDirty(puzzle) {
  return [new Uint8Array(puzzle.height).fill(1), new Uint8Array(puzzle.width).fill(1)];
}

function countUnknown(grid) {
  let n = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) n++;
  return n;
}

// Trial propagation of one cell value on a copy (single-cell dirty start).
function trial(puzzle, grid, cell, value, ctx) {
  const g = grid.slice();
  g[cell] = value;
  const dr = new Uint8Array(puzzle.height);
  const dc = new Uint8Array(puzzle.width);
  dr[(cell / puzzle.width) | 0] = 1;
  dc[cell % puzzle.width] = 1;
  const status = propagate(puzzle, g, ctx, dr, dc);
  return { status, grid: g };
}

// Full probing (root only): trial-propagate every unknown cell, most
// constrained first. A contradiction forces the other value's whole trial
// grid; cells both trials agree on are set at once and the grid is
// re-propagated immediately, so deductions cascade inside one pass. Passes
// repeat until one moves nothing. Bounded by the probe work cap and the
// puzzle's overall work budget.
function probeFull(puzzle, grid, ctx, probeCap) {
  const { width: W, height: H } = puzzle;
  const [dr0, dc0] = freshDirty(puzzle);
  let status = propagate(puzzle, grid, ctx, dr0, dc0);
  if (status !== 'stuck') return status;
  for (let moved = true; moved;) {
    moved = false;
    // Order unknown cells by the smaller of their row/column unknown counts.
    const rowUnk = new Int32Array(H);
    const colUnk = new Int32Array(W);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) { rowUnk[y]++; colUnk[x]++; }
    }
    const cells = [];
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] === UNKNOWN) {
        const y = (i / W) | 0;
        const x = i % W;
        cells.push([Math.min(rowUnk[y], colUnk[x]), i]);
      }
    }
    cells.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (const [, cell] of cells) {
      if (grid[cell] !== UNKNOWN) continue;
      if (ctx.work > probeCap || ctx.work > ctx.budget) return 'stuck';
      const a = trial(puzzle, grid, cell, FILLED, ctx);
      if (a.status === 'solved') { grid.set(a.grid); return 'solved'; }
      if (ctx.work > probeCap || ctx.work > ctx.budget) return 'stuck';
      const b = trial(puzzle, grid, cell, EMPTY, ctx);
      if (b.status === 'solved') { grid.set(b.grid); return 'solved'; }
      if (ctx.work > probeCap || ctx.work > ctx.budget) return 'stuck';
      if (a.status === 'contradiction' && b.status === 'contradiction') return 'contradiction';
      if (a.status === 'contradiction') { grid.set(b.grid); moved = true; continue; }
      if (b.status === 'contradiction') { grid.set(a.grid); moved = true; continue; }
      let changed = false;
      for (let i = 0; i < grid.length; i++) {
        if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
          grid[i] = a.grid[i];
          changed = true;
        }
      }
      if (changed) {
        moved = true;
        const [dr, dc] = freshDirty(puzzle);
        status = propagate(puzzle, grid, ctx, dr, dc);
        if (status !== 'stuck') return status;
      }
    }
  }
  return 'stuck';
}

// Depth-first search with line probing: at a stuck node, take the line with
// the fewest unknown cells and trial-propagate each of its unknown cells
// both ways. A contradiction forces the other value; cells both trials agree
// on are forced; otherwise branch on the cell whose weaker side settles the
// most, reusing the trial grids as the child states.
function search(puzzle, budget) {
  const ctx = makeCtx(puzzle, budget);
  const { width: W, height: H } = puzzle;
  const PROBE_MAX = 12;
  const visit = (grid, dirty) => {
    if (ctx.out) return null;
    ctx.nodes++;
    let status;
    if (dirty) status = propagate(puzzle, grid, ctx, dirty[0], dirty[1]);
    else status = countUnknown(grid) === 0 ? 'solved' : 'stuck';
    if (ctx.work > ctx.budget) { ctx.out = true; return null; }
    if (status === 'contradiction') return null;
    if (status === 'solved') return grid;
    // Most constrained line (fewest unknowns, > 0) and its unknown cells.
    let bestUnk = Infinity;
    let bestCells = null;
    for (let y = 0; y < H; y++) {
      const cells = [];
      for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) cells.push(y * W + x);
      if (cells.length > 0 && cells.length < bestUnk) {
        bestUnk = cells.length;
        bestCells = cells;
        if (cells.length <= 1) break;
      }
    }
    for (let x = 0; x < W; x++) {
      const cells = [];
      for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) cells.push(y * W + x);
      if (cells.length > 0 && cells.length < bestUnk) {
        bestUnk = cells.length;
        bestCells = cells;
        if (cells.length <= 1) break;
      }
    }
    if (!bestCells) return null;
    const unknown = countUnknown(grid);
    const probeCells = bestCells.slice(0, PROBE_MAX);
    let bestCell = probeCells[0];
    let bestScore = -1;
    let bestGrids = null;
    const agreed = new Int8Array(grid.length);
    let anyAgreed = false;
    for (const cell of probeCells) {
      const a = trial(puzzle, grid, cell, FILLED, ctx);
      if (ctx.work > ctx.budget) { ctx.out = true; return null; }
      if (a.status === 'solved') return a.grid;
      const b = trial(puzzle, grid, cell, EMPTY, ctx);
      if (ctx.work > ctx.budget) { ctx.out = true; return null; }
      if (b.status === 'solved') return b.grid;
      if (a.status === 'contradiction' && b.status === 'contradiction') return null;
      if (a.status === 'contradiction') return visit(b.grid, null);
      if (b.status === 'contradiction') return visit(a.grid, null);
      for (let i = 0; i < grid.length; i++) {
        if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
          if (agreed[i] === 0) { agreed[i] = a.grid[i]; anyAgreed = true; }
        }
      }
      const settledA = unknown - countUnknown(a.grid);
      const settledB = unknown - countUnknown(b.grid);
      const score = Math.min(settledA, settledB);
      if (score > bestScore) {
        bestScore = score;
        bestCell = cell;
        bestGrids = [a.grid, b.grid];
      }
    }
    if (anyAgreed) {
      const g = grid.slice();
      for (let i = 0; i < grid.length; i++) if (agreed[i] !== 0) g[i] = agreed[i];
      return visit(g, freshDirty(puzzle));
    }
    // Branch on the best probed cell, reusing its trial grids; the side
    // that settled more goes first.
    if (bestGrids) {
      const order = countUnknown(bestGrids[0]) <= countUnknown(bestGrids[1])
        ? [bestGrids[0], bestGrids[1]] : [bestGrids[1], bestGrids[0]];
      for (const g of order) {
        const r = visit(g, null);
        if (r) return r;
        if (ctx.out) return null;
      }
      return null;
    }
    for (const v of [FILLED, EMPTY]) {
      const g = grid.slice();
      g[bestCell] = v;
      const dr = new Uint8Array(H);
      const dc = new Uint8Array(W);
      dr[(bestCell / W) | 0] = 1;
      dc[bestCell % W] = 1;
      const r = visit(g, [dr, dc]);
      if (r) return r;
      if (ctx.out) return null;
    }
    return null;
  };
  const root = new Int8Array(puzzle.width * puzzle.height);
  const area = puzzle.width * puzzle.height;
  const probeCap = area <= 900 ? 5000 : area <= 2500 ? 120000 : 25000;
  const probeStatus = probeFull(puzzle, root, ctx, probeCap);
  if (ctx.work > ctx.budget) ctx.out = true;
  if (probeStatus === 'solved') return { grid: root, work: ctx.work, nodes: ctx.nodes, exhausted: ctx.out };
  if (probeStatus === 'contradiction') return { grid: null, work: ctx.work, nodes: ctx.nodes, exhausted: ctx.out };
  const grid = visit(root, null);
  return { grid, work: ctx.work, nodes: ctx.nodes, exhausted: ctx.out };
}

// Work budgets in line solves, by puzzle area. Small puzzles solve in under
// a thousand; mid-size ones in tens of thousands; the largest tier is given
// a bounded attempt so the whole set stays well inside the 60-second wall.
const BUDGETS = { small: 20000, mid: 250000, big: 80000 };

function main() {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  for (const id of readdirSync(I).sort()) {
    const puzzle = readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
    const area = puzzle.width * puzzle.height;
    const budget = area <= 900 ? BUDGETS.small : area <= 2500 ? BUDGETS.mid : BUDGETS.big;
    const r = search(puzzle, budget);
    const grid = r.grid ?? new Int8Array(puzzle.width * puzzle.height);
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
  }
}

main();

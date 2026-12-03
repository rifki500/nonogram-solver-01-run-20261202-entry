// Nonogram solver — written from scratch for make.fun nonogram-solver-01-run-20261202.
// Approach: exact DP line solver (forward/backward feasibility tables) driven to a
// fixed point by a dirty-line queue, then depth-first search branching on whole-line
// placements of the most constrained line (fewest consistent placements), with a
// single-cell fallback when a line has too many placements. Fully deterministic:
// fixed branch order, no clock, no randomness. Work is budgeted by search nodes,
// never by wall time, so two runs produce byte-identical output.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNK = -1;
const EMP = 0;
const FIL = 1;

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// ---------- puzzle parsing ----------
function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = [];
  const cols = [];
  for (let y = 0; y < height; y++) rows.push(clue(lines[1 + y]));
  for (let x = 0; x < width; x++) cols.push(clue(lines[1 + height + x]));
  return { width, height, rows, cols };
}

// ---------- DP line solver ----------
// cells: Int8Array view of length n (values UNK/EMP/FIL), clue: number[].
// Returns: 0 = ok (writes forced values into `out`, same length, -1 = still unknown),
//          1 = contradiction. `out` receives the forced value per cell (or UNK).
// Scratch buffers are reused across calls (single-threaded, deterministic).
let _pref = new Uint8Array(0);
let _suff = new Uint8Array(0);
let _empPref = new Int32Array(0);
let _diff = new Int32Array(0);
let work = 0;          // deterministic work currency: counted line-solves
let workLimit = 0;     // per-instance cap
let workGlobal = 0;    // total across the set
let workGlobalLimit = 0;
function solveLine(clue, cells, n, out) {
  work++;
  const m = clue.length;
  const W = m + 1;
  const need = (n + 1) * W;
  if (_pref.length < need) { _pref = new Uint8Array(need * 2); _suff = new Uint8Array(need * 2); }
  if (_empPref.length < n + 1) _empPref = new Int32Array((n + 1) * 2);
  if (_diff.length < n + 1) _diff = new Int32Array((n + 1) * 2);
  const pref = _pref;
  const suff = _suff;
  const empPref = _empPref;
  pref.fill(0, 0, need);
  suff.fill(0, 0, need);
  pref[0] = 1;
  // blockFit[j][t]: block j fits at start t (cells [t,t+len) all != EMP), via prefix sums
  for (let i = 0; i < n; i++) empPref[i + 1] = empPref[i] + (cells[i] === EMP ? 1 : 0);
  const blockFits = (j, t) => {
    const len = clue[j];
    return t + len <= n && empPref[t + len] - empPref[t] === 0;
  };
  for (let i = 1; i <= n; i++) {
    const base = i * W;
    const prev = (i - 1) * W;
    pref[base] = (pref[prev] && cells[i - 1] !== FIL) ? 1 : 0;
    for (let j = 1; j <= m; j++) {
      let ok = 0;
      if (pref[prev + j] && cells[i - 1] !== FIL) ok = 1;
      else {
        const len = clue[j - 1];
        if (i >= len && blockFits(j - 1, i - len)) {
          if (i - len === 0 || cells[i - len - 1] !== FIL) {
            const pi = i - len - 1;
            if (pref[(pi < 0 ? 0 : pi) * W + (j - 1)]) ok = 1;
          }
        }
      }
      pref[base + j] = ok;
    }
  }
  if (!pref[n * W + m]) return 1;
  // suff[i*W+j]: blocks j..m-1 fit in [i,n), cell i empty or start of block j
  suff[n * W + m] = 1;
  for (let i = n - 1; i >= 0; i--) {
    const base = i * W;
    const nxt = (i + 1) * W;
    suff[base + m] = (suff[nxt + m] && cells[i] !== FIL) ? 1 : 0;
    for (let j = m - 1; j >= 0; j--) {
      let ok = 0;
      if (cells[i] !== FIL && suff[nxt + j]) ok = 1;
      else {
        const len = clue[j];
        if (blockFits(j, i)) {
          if (i + len === n || cells[i + len] !== FIL) {
            const si = i + len === n ? n : i + len + 1;
            if (suff[si * W + (j + 1)]) ok = 1;
          }
        }
      }
      suff[base + j] = ok;
    }
  }
  // forced values. canFil via difference array: for every block placement (j,t)
  // consistent with pref/suff, mark [t, t+len) as possibly-filled in O(1).
  const diff = _diff;
  diff.fill(0, 0, n + 1);
  for (let j = 0; j < m; j++) {
    const len = clue[j];
    for (let t = 0; t + len <= n; t++) {
      if (empPref[t + len] - empPref[t] !== 0) continue;
      if (t > 0 && cells[t - 1] === FIL) continue;
      if (t + len < n && cells[t + len] === FIL) continue;
      if (!pref[(t === 0 ? 0 : t - 1) * W + j]) continue;
      if (!suff[(t + len === n ? n : t + len + 1) * W + (j + 1)]) continue;
      diff[t]++;
      diff[t + len]--;
    }
  }
  let run = 0;
  for (let p = 0; p < n; p++) {
    run += diff[p];
    if (cells[p] !== UNK) { out[p] = cells[p]; continue; }
    const canFil = run > 0;
    let canEmp = false;
    for (let j = 0; j <= m; j++) {
      if (pref[p * W + j] && suff[(p + 1) * W + j]) { canEmp = true; break; }
    }
    if (!canEmp && !canFil) return 1;
    if (canEmp && !canFil) out[p] = EMP;
    else if (canFil && !canEmp) out[p] = FIL;
    else out[p] = UNK;
  }
  return 0;
}

// ---------- propagation ----------
// Work-queue propagation: every line is solved once up front; a line is re-solved
// only when one of its cells actually changed. Returns 0 ok, 1 contradiction, 2 solved.
function propagate(puz, grid) {
  const { width: W, height: H, rows, cols } = puz;
  const lineCells = new Int8Array(Math.max(W, H));
  const forced = new Int8Array(Math.max(W, H));
  const q = new Int32Array(grid.length + H + W); // one push per forced cell at most
  const inQ = new Uint8Array(H + W);
  let qh = 0;
  let qt = 0;
  for (let y = 0; y < H; y++) { q[qt++] = y; inQ[y] = 1; }
  for (let x = 0; x < W; x++) { q[qt++] = H + x; inQ[H + x] = 1; }
  let unknown = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNK) unknown++;
  while (qh < qt) {
    const li = q[qh++];
    inQ[li] = 0;
    if (li < H) {
      const y = li;
      for (let x = 0; x < W; x++) lineCells[x] = grid[y * W + x];
      if (solveLine(rows[y], lineCells, W, forced) === 1) return 1;
      for (let x = 0; x < W; x++) {
        if (forced[x] !== UNK && grid[y * W + x] === UNK) {
          grid[y * W + x] = forced[x];
          unknown--;
          if (!inQ[H + x]) { q[qt++] = H + x; inQ[H + x] = 1; }
        }
      }
    } else {
      const x = li - H;
      for (let y = 0; y < H; y++) lineCells[y] = grid[y * W + x];
      if (solveLine(cols[x], lineCells, H, forced) === 1) return 1;
      for (let y = 0; y < H; y++) {
        if (forced[y] !== UNK && grid[y * W + x] === UNK) {
          grid[y * W + x] = forced[y];
          unknown--;
          if (!inQ[y]) { q[qt++] = y; inQ[y] = 1; }
        }
      }
    }
    if (unknown === 0) return 2;
  }
  return unknown === 0 ? 2 : 0;
}

// ---------- placement enumeration for one line ----------
function enumPlacements(clue, cells, n, cap) {
  const m = clue.length;
  const out = [];
  const cur = new Int8Array(n); // 0 empty, 1 filled (built incrementally)
  let count = 0;
  let overflow = false;
  // suffix minimum length needed for blocks j..m-1
  const minLen = new Int32Array(m + 1);
  for (let j = m - 1; j >= 0; j--) minLen[j] = minLen[j + 1] + clue[j] + (j + 1 < m ? 1 : 0);
  function rec(j, pos) {
    if (overflow) return;
    if (j === m) {
      for (let p = pos; p < n; p++) if (cells[p] === FIL) return;
      count++;
      if (count > cap) { overflow = true; return; }
      out.push(cur.slice());
      return;
    }
    const len = clue[j];
    const last = n - minLen[j];
    for (let s = pos; s <= last; s++) {
      // cells [pos, s) must be empty-compatible
      let ok = true;
      for (let p = pos; p < s; p++) if (cells[p] === FIL) { ok = false; break; }
      if (!ok) break; // further s only extends the empty run past a filled cell
      for (let p = s; p < s + len; p++) if (cells[p] === EMP) { ok = false; break; }
      if (!ok) continue;
      if (s + len < n && cells[s + len] === FIL) continue;
      for (let p = s; p < s + len; p++) cur[p] = FIL;
      rec(j + 1, s + len + 1);
      for (let p = s; p < s + len; p++) cur[p] = EMP;
      if (overflow) return;
    }
  }
  rec(0, 0);
  return overflow ? null : out;
}

// ---------- search ----------
let nodeCount = 0;

// Probe a cell both ways on copies: returns 'contra' (value contradicts),
// 'solved' (trial solves the puzzle, grid in g2), or {forced} count.
function probeCell(puz, grid, idx, v) {
  const g2 = grid.slice();
  g2[idx] = v;
  const st = propagate(puz, g2);
  if (st === 1) return { contra: true };
  if (st === 2) return { solved: true, grid: g2 };
  let forced = 0;
  for (let i = 0; i < g2.length; i++) if (g2[i] !== UNK && grid[i] === UNK) forced++;
  return { forced };
}

function isSolved(grid) {
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNK) return false;
  return true;
}

// Pick branching line: among the lines with the fewest unknown cells, take the one
// with the fewest consistent placements (enumerated with a small cap); branch on
// each of its placements in fixed order.
function search(puz, grid, depth) {
  if (work >= workLimit || work >= workGlobalLimit) return null;
  nodeCount++;
  const st = propagate(puz, grid);
  if (st === 1) return null;
  if (st === 2) return grid;
  if (work >= workLimit || work >= workGlobalLimit) return null;
  const { width: W, height: H, rows, cols } = puz;
  // candidate lines: fewest unknowns first
  const cands = [];
  for (let y = 0; y < H; y++) {
    let unk = 0;
    for (let x = 0; x < W; x++) if (grid[y * W + x] === UNK) unk++;
    if (unk > 0) cands.push({ isRow: true, idx: y, unk });
  }
  for (let x = 0; x < W; x++) {
    let unk = 0;
    for (let y = 0; y < H; y++) if (grid[y * W + x] === UNK) unk++;
    if (unk > 0) cands.push({ isRow: false, idx: x, unk });
  }
  if (cands.length === 0) return grid; // no unknowns (should have been solved)
  cands.sort((a, b) => a.unk - b.unk);
  const lineCells = new Int8Array(Math.max(W, H));
  const readLine = (c) => {
    const n = c.isRow ? W : H;
    for (let i = 0; i < n; i++) lineCells[i] = c.isRow ? grid[c.idx * W + i] : grid[i * W + c.idx];
    return n;
  };
  let best = null; // {cand, placements}
  const tryN = Math.min(8, cands.length);
  for (let k = 0; k < tryN; k++) {
    const c = cands[k];
    const n = readLine(c);
    const clue = c.isRow ? rows[c.idx] : cols[c.idx];
    const placements = enumPlacements(clue, lineCells, n, 48);
    if (!placements || placements.length <= 1) continue;
    const cnt = placements.length;
    if (!best || cnt < best.placements.length) {
      best = { cand: c, placements };
      if (cnt === 2) break;
    }
  }
  if (best) {
    const c = best.cand;
    const n = c.isRow ? W : H;
    for (const pl of best.placements) {
      if (work >= workLimit || work >= workGlobalLimit) return null;
      const g2 = grid.slice();
      for (let i = 0; i < n; i++) {
        if (c.isRow) g2[c.idx * W + i] = pl[i];
        else g2[i * W + c.idx] = pl[i];
      }
      const r = search(puz, g2, depth + 1);
      if (r) return r;
    }
    return null;
  }
  // No line has few placements: at shallow depth, probe-select a high-impact
  // cell (both values tried on copies; a contradiction forces the opposite
  // value here, a solved trial wins at once). Otherwise branch on the first
  // unknown cell of the most constrained line.
  let gi = -1;
  let firstVal = FIL;
  if (depth <= 4) {
    const candCells = [];
    for (let k = 0; k < Math.min(2, cands.length) && candCells.length < 8; k++) {
      const c = cands[k];
      const n = readLine(c);
      for (let i = 0; i < n && candCells.length < 8; i++) {
        if (lineCells[i] === UNK) {
          candCells.push(c.isRow ? c.idx * W + i : i * W + c.idx);
        }
      }
    }
    let bestScore = -1;
    let bestMax = -1;
    for (const idx of candCells) {
      if (work >= workLimit || work >= workGlobalLimit) return null;
      const rf = probeCell(puz, grid, idx, FIL);
      if (rf.contra) { grid[idx] = EMP; const r = search(puz, grid, depth); if (r) return r; return null; }
      if (rf.solved) return rf.grid;
      if (work >= workLimit || work >= workGlobalLimit) return null;
      const re = probeCell(puz, grid, idx, EMP);
      if (re.contra) { grid[idx] = FIL; const r = search(puz, grid, depth); if (r) return r; return null; }
      if (re.solved) return re.grid;
      const mn = Math.min(rf.forced, re.forced);
      const mx = Math.max(rf.forced, re.forced);
      if (mn > bestScore || (mn === bestScore && mx > bestMax)) {
        bestScore = mn; bestMax = mx; gi = idx;
        firstVal = rf.forced >= re.forced ? FIL : EMP;
      }
    }
  }
  if (gi < 0) {
    const c = cands[0];
    const n = readLine(c);
    let cell = -1;
    for (let i = 0; i < n; i++) if (lineCells[i] === UNK) { cell = i; break; }
    if (cell < 0) return null;
    gi = c.isRow ? c.idx * W + cell : cell * W + c.idx;
    firstVal = FIL;
  }
  for (const v of [firstVal, 1 - firstVal]) {
    if (work >= workLimit || work >= workGlobalLimit) return null;
    const g2 = grid.slice();
    g2[gi] = v;
    const r = search(puz, g2, depth + 1);
    if (r) return r;
  }
  return null;
}

function solvePuzzle(puz) {
  const cells = puz.width * puz.height;
  // work budget scales with size; the global cap bounds the whole run
  workLimit = workGlobal + (cells <= 600 ? 100000 : cells <= 2500 ? 80000 : 80000);
  nodeCount = 0;
  const work0 = work;
  const grid = new Int8Array(cells).fill(UNK);
  const solved = search(puz, grid, 0);
  const finalGrid = solved || grid;
  // if search failed, fall back to the propagated partial grid (unknowns -> empty)
  const out = [];
  for (let y = 0; y < puz.height; y++) {
    let row = '';
    for (let x = 0; x < puz.width; x++) {
      row += finalGrid[y * puz.width + x] === FIL ? '#' : '.';
    }
    out.push(row);
  }
  return { text: out.join('\n') + '\n', solved: !!solved, nodes: nodeCount, work: work - work0 };
}

workGlobalLimit = 500000;
const ids = readdirSync(I).sort();
const puzzles = ids.map((id) => ({ id, puz: parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8')) }));
puzzles.sort((a, b) => (a.puz.width * a.puz.height) - (b.puz.width * b.puz.height));
for (const { id, puz } of puzzles) {
  workGlobal = work;
  const { text } = solvePuzzle(puz);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), text);
}

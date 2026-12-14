// Board generation, path tracing and the solver.
// Tiles are lowercase strings: single letters, plus "qu" for the Qu tile.
window.LR = window.LR || {};
(function () {
  // Letter weights tuned for playable boards (not taken from any commercial dice set).
  const WEIGHTS = {
    e: 12, a: 9, i: 8, o: 7.5, n: 6.5, r: 6.5, t: 6.5, s: 6, l: 4.5, u: 3.5, d: 3.5,
    c: 3, g: 2.5, h: 2.5, m: 2.5, p: 2.5, b: 2, f: 1.8, y: 1.8, w: 1.5, k: 1.2, v: 1.2,
    x: 0.4, z: 0.4, j: 0.3, qu: 0.4,
  };
  const ENTRIES = Object.entries(WEIGHTS);
  const TOTAL = ENTRIES.reduce((s, [, w]) => s + w, 0);
  const VOWELS = new Set(['a', 'e', 'i', 'o', 'u']);
  const RARE = new Set(['j', 'x', 'z', 'qu']);

  // How many words a board should hold before we accept it, by size and minimum length.
  const TARGET = {
    4: { 3: 45, 4: 25, 5: 10 },
    5: { 3: 120, 4: 80, 5: 40 },
  };

  const nbCache = {};
  function neighbors(size) {
    if (nbCache[size]) return nbCache[size];
    const out = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const list = [];
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (!dr && !dc) continue;
            const rr = r + dr;
            const cc = c + dc;
            if (rr >= 0 && rr < size && cc >= 0 && cc < size) list.push(rr * size + cc);
          }
        }
        out.push(list);
      }
    }
    nbCache[size] = out;
    return out;
  }

  function isAdjacent(size, a, b) {
    const ra = Math.floor(a / size), ca = a % size;
    const rb = Math.floor(b / size), cb = b % size;
    return a !== b && Math.abs(ra - rb) <= 1 && Math.abs(ca - cb) <= 1;
  }

  function sampleLetter(rng) {
    let r = rng() * TOTAL;
    for (const [letter, w] of ENTRIES) {
      r -= w;
      if (r <= 0) return letter;
    }
    return 'e';
  }

  function acceptable(tiles, size) {
    let vowels = 0;
    let rare = 0;
    const count = {};
    for (const t of tiles) {
      if (VOWELS.has(t)) vowels++;
      if (RARE.has(t)) rare++;
      count[t] = (count[t] || 0) + 1;
    }
    const [vmin, vmax] = size === 4 ? [5, 7] : [8, 11];
    if (vowels < vmin || vowels > vmax) return false;
    if (rare > (size === 4 ? 1 : 2)) return false;
    const cap = size === 4 ? 2 : 3;
    for (const t in count) if (count[t] > cap + (t === 'e' ? 1 : 0)) return false;
    return true;
  }

  function randomTiles(size, rng) {
    let tiles = [];
    for (let attempt = 0; attempt < 5000; attempt++) {
      tiles = [];
      for (let i = 0; i < size * size; i++) tiles.push(sampleLetter(rng));
      if (acceptable(tiles, size)) break;
    }
    return tiles;
  }

  // All dictionary words on the board, longest first.
  function solve(tiles, size, minLen) {
    const nb = neighbors(size);
    const used = new Array(tiles.length).fill(false);
    const found = new Set();
    function dfs(i, prefix) {
      const s = prefix + tiles[i];
      if (!LR.dict.hasPrefix(s)) return;
      if (s.length >= minLen && LR.dict.has(s)) found.add(s);
      used[i] = true;
      for (const j of nb[i]) if (!used[j]) dfs(j, s);
      used[i] = false;
    }
    for (let i = 0; i < tiles.length; i++) dfs(i, '');
    return [...found].sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
  }

  // Generates a board with a healthy number of words. Returns { tiles, words }.
  function generate(size, minLen, rng = Math.random) {
    const target = (TARGET[size] || TARGET[4])[minLen] || 20;
    let best = null;
    for (let attempt = 0; attempt < 200; attempt++) {
      const tiles = randomTiles(size, rng);
      const words = solve(tiles, size, minLen);
      if (!best || words.length > best.words.length) best = { tiles, words };
      if (words.length >= target) break;
    }
    return best;
  }

  // Finds a path of tile indices spelling `word`, or null.
  // With `partial`, the word may end part-way through the last tile (e.g. "q" on a Qu tile).
  function tracePath(tiles, size, word, partial) {
    if (!word) return [];
    const nb = neighbors(size);
    const used = new Array(tiles.length).fill(false);
    const path = [];
    function dfs(i, pos) {
      const t = tiles[i];
      const rest = word.slice(pos);
      let next;
      if (rest.startsWith(t)) next = pos + t.length;
      else if (partial && t.startsWith(rest)) next = word.length;
      else return false;
      used[i] = true;
      path.push(i);
      if (next === word.length) return true;
      for (const j of nb[i]) if (!used[j] && dfs(j, next)) return true;
      used[i] = false;
      path.pop();
      return false;
    }
    for (let i = 0; i < tiles.length; i++) if (dfs(i, 0)) return path;
    return null;
  }

  function tileLabel(t) {
    return t === 'qu' ? 'Qu' : t.toUpperCase();
  }

  LR.board = { generate, solve, tracePath, neighbors, isAdjacent, tileLabel };
})();

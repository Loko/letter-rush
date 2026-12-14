// Rules: defaults, word checks and scoring.
window.LR = window.LR || {};
(function () {
  const DEFAULTS = { size: 4, duration: 180, minLen: 3, cancelShared: true };

  const OPTIONS = {
    size: [4, 5],
    duration: [60, 90, 120, 180, 240],
    minLen: [3, 4, 5],
  };

  function sanitize(s) {
    const out = Object.assign({}, DEFAULTS);
    if (OPTIONS.size.includes(+s.size)) out.size = +s.size;
    if (OPTIONS.duration.includes(+s.duration)) out.duration = +s.duration;
    if (OPTIONS.minLen.includes(+s.minLen)) out.minLen = +s.minLen;
    out.cancelShared = !!s.cancelShared;
    return out;
  }

  // Points by word length (letters, so a Qu tile counts as two).
  function points(word) {
    const n = word.length;
    if (n <= 4) return 1;
    if (n === 5) return 2;
    if (n === 6) return 3;
    if (n === 7) return 5;
    return 11;
  }

  // Returns null if the word is valid, otherwise 'short' | 'board' | 'dict'.
  function check(word, tiles, size, minLen) {
    if (!/^[a-z]+$/.test(word) || word.length < minLen) return 'short';
    if (!LR.board.tracePath(tiles, size, word, false)) return 'board';
    if (!LR.dict.has(word)) return 'dict';
    return null;
  }

  // wordsById: { playerId: Iterable<string> }. Returns { playerId: { words: [...], score } }.
  function scoreRound(wordsById, cancelShared) {
    const count = new Map();
    for (const id in wordsById) {
      for (const w of wordsById[id]) count.set(w, (count.get(w) || 0) + 1);
    }
    const out = {};
    for (const id in wordsById) {
      let score = 0;
      const words = [...wordsById[id]]
        .sort((a, b) => b.length - a.length || (a < b ? -1 : 1))
        .map((w) => {
          const shared = count.get(w) > 1;
          const cancelled = cancelShared && shared;
          const pts = cancelled ? 0 : points(w);
          score += pts;
          return { w, pts, shared, cancelled };
        });
      out[id] = { words, score };
    }
    return out;
  }

  LR.rules = { DEFAULTS, OPTIONS, sanitize, points, check, scoreRound };
})();

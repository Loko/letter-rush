// Dictionary: decodes the packed word list (js/words.js) into a sorted array and a Set.
window.LR = window.LR || {};
(function () {
  const CODES = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let words = null;
  let set = null;

  function load() {
    if (words) return;
    const packed = window.LR_WORDS_PACKED || '';
    words = [];
    let prev = '';
    let i = 0;
    const n = packed.length;
    while (i < n) {
      const shared = CODES.indexOf(packed[i]);
      i++;
      let j = i;
      while (j < n && packed.charCodeAt(j) >= 97) j++; // lowercase letters continue the word
      const w = prev.slice(0, shared) + packed.slice(i, j);
      words.push(w);
      prev = w;
      i = j;
    }
    set = new Set(words);
  }

  // True if some dictionary word starts with `prefix` (the prefix itself counts).
  function hasPrefix(prefix) {
    let lo = 0;
    let hi = words.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (words[mid] < prefix) lo = mid + 1; else hi = mid;
    }
    return lo < words.length && words[lo].startsWith(prefix);
  }

  LR.dict = {
    load,
    has: (w) => set.has(w),
    hasPrefix,
    size: () => (words ? words.length : 0),
  };
})();

// App controller: screens, input handling and rendering.
// The host's UI talks to its Host object directly; everyone else talks to the host through a Client.
(function () {
  const $ = (sel) => document.querySelector(sel);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const isTouch = window.matchMedia('(pointer: coarse)').matches;

  const S = {
    mode: null,          // 'host' | 'client'
    host: null,
    client: null,
    me: null,            // my player id
    code: null,
    room: null,          // last 'state' message
    round: null,         // last 'round' message
    results: null,       // last 'results' message
    shownResults: 0,     // round number whose results are rendered
    found: [],
    foundSet: new Set(),
    sel: [],             // selected tile indices
    endsAt: 0,
    roundOver: false,
    timerId: 0,
    screen: 'screen-home',
  };

  const token = (() => {
    let t = sessionStorage.getItem('lr-token');
    if (!t) {
      t = Math.random().toString(36).slice(2) + Date.now().toString(36);
      sessionStorage.setItem('lr-token', t);
    }
    return t;
  })();

  function show(id) {
    S.screen = id;
    document.querySelectorAll('.screen').forEach((s) => { s.hidden = s.id !== id; });
    document.querySelectorAll('.host-only').forEach((e) => { e.hidden = S.mode !== 'host'; });
    window.scrollTo(0, 0);
  }

  // ---------------- Home ----------------

  function initHome() {
    $('#name').value = localStorage.getItem('lr-name') || '';
    const params = new URLSearchParams(location.search);
    const room = (params.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    if (room) {
      $('#join-code').value = room;
      $('#join-btn').classList.add('primary');
      homeStatus('You were invited to room ' + room + '. Enter your name and press Join.');
    }
    $('#create-btn').onclick = createRoom;
    $('#join-btn').onclick = joinRoom;
    $('#join-code').addEventListener('input', (e) => {
      e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    });
    $('#join-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinRoom(); });
    $('#name').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') ($('#join-code').value.length === 4 ? joinRoom : createRoom)();
    });
    $('#home-btn').onclick = () => { location.href = location.pathname; };
    show('screen-home');
    if (!isTouch) $('#name').focus();
  }

  function homeStatus(text) { $('#home-status').textContent = text; }
  function setBusy(b) { $('#create-btn').disabled = b; $('#join-btn').disabled = b; }

  function getName() {
    const n = $('#name').value.trim().slice(0, 16);
    if (!n) {
      homeStatus('Enter your name first.');
      $('#name').focus();
      return null;
    }
    localStorage.setItem('lr-name', n);
    return n;
  }

  function peerLoaded() {
    if (typeof window.Peer === 'function') return true;
    homeStatus('The networking library (PeerJS) did not load. Check your internet connection and reload the page.');
    return false;
  }

  function createRoom() {
    const name = getName();
    if (!name || !peerLoaded()) return;
    setBusy(true);
    homeStatus('Opening a room…');
    S.mode = 'host';
    S.host = new LR.net.Host(name, token, onMessage, (text) => {
      setBusy(false);
      homeStatus(text);
      S.mode = null;
      S.host = null;
    });
    S.host.open((code) => { S.code = code; });
  }

  function joinRoom() {
    const name = getName();
    if (!name || !peerLoaded()) return;
    const code = $('#join-code').value.trim().toUpperCase();
    if (code.length !== 4) {
      homeStatus('Room codes are 4 letters.');
      $('#join-code').focus();
      return;
    }
    setBusy(true);
    homeStatus('Connecting to room ' + code + '…');
    S.mode = 'client';
    S.code = code;
    S.client = new LR.net.Client(code, name, token, onMessage, onClientStatus);
    S.client.connect();
  }

  function onClientStatus(status, detail) {
    if (status === 'connected') {
      history.replaceState(null, '', '?room=' + S.code);
      return;
    }
    const text = {
      notfound: 'No room called ' + S.code + ' is open. Check the code, or ask the host whether their game tab is still open.',
      timeout: 'Could not reach room ' + S.code + '. Check your connection and try again. Some strict networks block peer-to-peer connections.',
      closed: 'The connection to the host was lost. The host may have closed or reloaded their tab.',
      error: 'Connection problem (' + detail + '). Try again.',
    }[status] || 'Disconnected.';
    if (S.room) {
      fatal('Disconnected', text);
    } else {
      setBusy(false);
      homeStatus(text);
      S.mode = null;
      S.client = null;
    }
  }

  function fatal(title, text) {
    clearInterval(S.timerId);
    if (S.client) S.client.destroy();
    if (S.host) S.host.close();
    S.mode = null;
    $('#message-title').textContent = title;
    $('#message-text').textContent = text;
    show('screen-message');
  }

  // ---------------- Messages ----------------

  function onMessage(msg) {
    switch (msg.t) {
      case 'welcome': S.me = msg.id; break;
      case 'full': fatal('Room is full', 'That room already has the maximum of 12 players.'); break;
      case 'state': S.room = msg; S.code = msg.code; route(); break;
      case 'round': startRoundUI(msg); break;
      case 'results': S.results = msg; break;
      case 'reject': onReject(msg); break;
    }
  }

  function route() {
    const room = S.room;
    if (room.phase === 'lobby') {
      renderLobby();
      if (S.screen !== 'screen-lobby') show('screen-lobby');
    } else if (room.phase === 'playing' && S.round && S.round.round === room.round) {
      if (S.screen !== 'screen-game') show('screen-game');
      renderGamePlayers();
    } else if (room.phase === 'results' && S.results && S.results.round === room.round) {
      if (S.shownResults !== room.round) {
        S.shownResults = room.round;
        clearInterval(S.timerId);
        renderResults();
      }
      if (S.screen !== 'screen-results') show('screen-results');
    }
  }

  // ---------------- Lobby ----------------

  function inviteLink() {
    return location.origin + location.pathname + '?room=' + S.room.code;
  }

  function renderLobby() {
    const room = S.room;
    const isHost = S.mode === 'host';
    $('#room-code').textContent = room.code;
    $('#share-link').value = inviteLink();
    const localOnly = location.protocol === 'file:' ||
      /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/i.test(location.hostname) || location.hostname.endsWith('.localhost');
    $('#share-note').textContent = localOnly
      ? 'This copy of the game runs on your own computer, so this link only works here (fine for testing with several tabs). To invite friends, publish the folder to a web host (see README) and create the room from that address.'
      : 'Send the link to friends, or tell them the code.';
    $('#share-note').classList.toggle('warn', localOnly);

    const list = $('#lobby-players');
    list.replaceChildren(...room.players.map((p) => playerItem(p, room.round > 0 ? String(p.total) : '')));
    $('#player-count').textContent = '(' + room.players.filter((p) => p.online).length + ')';

    const s = room.settings;
    const fields = [['#set-size', s.size], ['#set-duration', s.duration], ['#set-minlen', s.minLen]];
    for (const [sel, value] of fields) {
      const e = $(sel);
      e.disabled = !isHost;
      if (document.activeElement !== e) e.value = String(value);
    }
    $('#set-cancel').disabled = !isHost;
    $('#set-cancel').checked = s.cancelShared;
    $('#settings-note').textContent = isHost ? 'Only you (the host) can change these.' : 'The host sets the rules.';

    $('#start-btn').hidden = !isHost;
    $('#start-btn').textContent = room.round > 0 ? 'Start round ' + (room.round + 1) : 'Start round';
    $('#lobby-wait').hidden = isHost;
  }

  function playerItem(p, right) {
    const li = el('li');
    if (p.id === S.me) li.classList.add('me');
    li.append(el('span', 'dot' + (p.online ? '' : ' off')));
    li.append(el('span', 'name', p.name));
    const tags = [];
    if (S.room && p.id === S.room.hostId) tags.push('host');
    if (p.id === S.me) tags.push('you');
    if (!p.online) tags.push('away');
    if (tags.length) li.append(el('span', 'tag', tags.join(' · ')));
    if (right) li.append(el('span', 'num', right));
    return li;
  }

  function initLobby() {
    const push = () => {
      if (S.mode !== 'host') return;
      S.host.setSettings({
        size: $('#set-size').value,
        duration: $('#set-duration').value,
        minLen: $('#set-minlen').value,
        cancelShared: $('#set-cancel').checked,
      });
    };
    ['#set-size', '#set-duration', '#set-minlen', '#set-cancel'].forEach((s) => $(s).addEventListener('change', push));
    $('#start-btn').onclick = () => { if (S.mode === 'host') S.host.startRound(); };
    $('#copy-btn').onclick = async () => {
      const link = $('#share-link').value;
      try {
        await navigator.clipboard.writeText(link);
      } catch (e) {
        $('#share-link').select();
        document.execCommand('copy');
      }
      $('#copy-btn').textContent = 'Copied!';
      setTimeout(() => { $('#copy-btn').textContent = 'Copy link'; }, 1500);
    };
  }

  // ---------------- Game ----------------

  function buildBoard(container, tiles, size, onTap) {
    container.style.setProperty('--n', size);
    container.classList.remove('bad', 'shake');
    container.replaceChildren(...tiles.map((t, i) => {
      const b = el('button', 'tile' + (t === 'qu' ? ' qu' : ''), LR.board.tileLabel(t));
      b.type = 'button';
      b.dataset.i = i;
      if (onTap) b.addEventListener('click', () => onTap(i));
      else b.tabIndex = -1;
      return b;
    }));
  }

  function highlight(container, path, bad) {
    const tiles = container.children;
    for (const t of tiles) {
      t.classList.remove('sel', 'head');
      delete t.dataset.order;
    }
    (path || []).forEach((idx, k) => {
      tiles[idx].classList.add('sel');
      tiles[idx].dataset.order = k + 1;
      if (k === path.length - 1) tiles[idx].classList.add('head');
    });
    container.classList.toggle('bad', !!bad);
  }

  function startRoundUI(msg) {
    S.round = msg;
    S.found = [];
    S.foundSet = new Set();
    S.sel = [];
    S.roundOver = false;
    S.endsAt = Date.now() + msg.remainingMs;
    for (const w of msg.mine || []) { S.found.push(w); S.foundSet.add(w); }

    buildBoard($('#board'), msg.tiles, msg.size, onTileTap);
    $('#round-label').textContent = 'Round ' + msg.round;
    $('#min-label').textContent = msg.minLen + '+ letters';
    const input = $('#word-input');
    input.value = '';
    input.disabled = false;
    input.classList.remove('bad');
    $('#submit-btn').disabled = false;
    $('#clear-btn').disabled = false;
    $('#end-btn').disabled = false;
    feedback('', '');
    renderFound(null);
    show('screen-game');
    if (S.room) renderGamePlayers();
    if (!isTouch) input.focus();

    clearInterval(S.timerId);
    S.timerId = setInterval(tick, 200);
    tick();
  }

  function tick() {
    const left = Math.max(0, S.endsAt - Date.now());
    const secs = Math.ceil(left / 1000);
    const t = $('#timer');
    t.textContent = Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0');
    t.classList.toggle('urgent', secs <= 10 && left > 0);
    t.classList.toggle('over', left <= 0);
    if (left <= 0 && !S.roundOver) {
      S.roundOver = true;
      clearSelection();
      $('#word-input').disabled = true;
      $('#submit-btn').disabled = true;
      $('#clear-btn').disabled = true;
      feedback("Time's up! Adding up the scores…", 'warn');
    }
  }

  function onTileTap(i) {
    if (S.roundOver) return;
    const sel = S.sel;
    const last = sel[sel.length - 1];
    if (sel.length && last === i) sel.pop();                              // tap the last tile again: undo it
    else if (sel.includes(i)) S.sel = sel.slice(0, sel.indexOf(i) + 1);  // tap an earlier tile: go back to it
    else if (!sel.length || LR.board.isAdjacent(S.round.size, last, i)) sel.push(i);
    else S.sel = [i];                                                     // not adjacent: start a new word
    $('#word-input').value = S.sel.map((k) => S.round.tiles[k]).join('').toUpperCase();
    $('#word-input').classList.remove('bad');
    highlight($('#board'), S.sel, false);
  }

  function onTyped() {
    const input = $('#word-input');
    const clean = input.value.replace(/[^a-z]/gi, '').toUpperCase();
    if (clean !== input.value) input.value = clean;
    const word = clean.toLowerCase();
    const path = LR.board.tracePath(S.round.tiles, S.round.size, word, true);
    S.sel = path || [];
    const bad = word.length > 0 && !path;
    input.classList.toggle('bad', bad);
    highlight($('#board'), path, false);
  }

  function clearSelection() {
    S.sel = [];
    $('#word-input').value = '';
    $('#word-input').classList.remove('bad');
    highlight($('#board'), [], false);
  }

  const REASONS = {
    short: (w, r) => 'Words need at least ' + r.minLen + ' letters',
    board: (w) => w + " can't be made on this board",
    dict: (w) => w + " isn't in the dictionary",
    late: (w) => w + ' arrived after the round ended',
  };

  function submitWord() {
    if (S.roundOver || !S.round) return;
    const word = $('#word-input').value.toLowerCase().replace(/[^a-z]/g, '');
    if (!word) return;
    const r = S.round;
    const W = word.toUpperCase();
    if (S.foundSet.has(word)) {
      feedback('You already have ' + W, 'warn');
      clearSelection();
      return;
    }
    const reason = LR.rules.check(word, r.tiles, r.size, r.minLen);
    if (reason) {
      feedback(REASONS[reason](W, r), 'bad');
      const board = $('#board');
      highlight(board, LR.board.tracePath(r.tiles, r.size, word, true) || S.sel, true);
      board.classList.remove('shake');
      void board.offsetWidth; // restart the animation
      board.classList.add('shake');
      setTimeout(clearSelection, 350);
      $('#word-input').value = '';
      return;
    }
    S.found.unshift(word);
    S.foundSet.add(word);
    renderFound(word);
    feedback('+' + LR.rules.points(word) + '  ' + W, 'good');
    clearSelection();
    if (S.mode === 'host') S.host.localFound(word);
    else S.client.send({ t: 'found', round: r.round, word });
  }

  function onReject(msg) {
    if (!S.foundSet.has(msg.word)) return;
    S.foundSet.delete(msg.word);
    S.found = S.found.filter((w) => w !== msg.word);
    renderFound(null);
    const r = S.round || { minLen: 3 };
    feedback((REASONS[msg.reason] || REASONS.dict)(msg.word.toUpperCase(), r), 'bad');
  }

  function feedback(text, kind) {
    const f = $('#feedback');
    f.textContent = text;
    f.className = 'feedback ' + (kind || '');
    void f.offsetWidth;
    if (text) f.classList.add('pop');
  }

  function renderFound(newWord) {
    const list = $('#found-list');
    if (!S.found.length) {
      list.replaceChildren(el('li', 'empty', 'No words yet'));
      list.firstChild.style.background = 'none';
    } else {
      list.replaceChildren(...S.found.map((w) => {
        const li = el('li', w === newWord ? 'new' : '', w);
        li.append(el('span', 'pts', '+' + LR.rules.points(w)));
        return li;
      }));
    }
    const pts = S.found.reduce((s, w) => s + LR.rules.points(w), 0);
    $('#found-summary').textContent = '(' + S.found.length + ' · up to ' + pts + ' pts)';
  }

  function renderGamePlayers() {
    const players = [...S.room.players].sort((a, b) => b.count - a.count);
    $('#game-players').replaceChildren(...players.map((p) => playerItem(p, p.count + (p.count === 1 ? ' word' : ' words'))));
  }

  function initGame() {
    const input = $('#word-input');
    input.addEventListener('input', onTyped);
    $('#submit-btn').onclick = () => { submitWord(); if (!isTouch) input.focus(); };
    $('#clear-btn').onclick = () => { clearSelection(); if (!isTouch) input.focus(); };
    $('#end-btn').onclick = () => { if (S.mode === 'host') S.host.endRound(); };

    document.addEventListener('keydown', (e) => {
      if (S.screen !== 'screen-game' || S.roundOver) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        submitWord();
        if (!isTouch) input.focus();
      } else if (e.key === 'Escape') {
        clearSelection();
      } else if (document.activeElement !== input) {
        if (/^[a-z]$/i.test(e.key)) {
          input.focus(); // the key press then lands in the input
        } else if (e.key === 'Backspace' && S.sel.length) {
          e.preventDefault();
          onTileTap(S.sel[S.sel.length - 1]);
        }
      }
    });
  }

  // ---------------- Results ----------------

  function renderResults() {
    const R = S.results;
    $('#results-title').textContent = 'Round ' + R.round + ' results';
    const top = R.players[0];
    const tied = R.players.filter((p) => p.score === top.score);
    $('#results-winner').textContent = !top || top.score === 0
      ? 'Nobody scored this round.'
      : tied.length > 1
        ? 'Tie between ' + tied.map((p) => p.name).join(' and ') + ' with ' + top.score + ' points!'
        : top.name + ' wins the round with ' + top.score + ' point' + (top.score === 1 ? '' : 's') + '!';

    const board = $('#results-board');
    buildBoard(board, R.tiles, R.size, null);
    $('#results-word').textContent = 'Click any word to see it on the board.';

    const rows = R.players.map((p, i) => {
      const tr = el('tr', p.id === S.me ? 'me' : '');
      tr.append(el('td', '', String(i + 1)), el('td', '', p.name + (p.id === S.me ? ' (you)' : '')),
        el('td', '', String(p.score)), el('td', '', String(p.total)));
      return tr;
    });
    $('#standings').replaceChildren(...rows);
    $('#results-legend').textContent = R.cancelShared
      ? 'Struck-out words were found by more than one player and score nothing.'
      : 'Shared words still score for everyone this round.';

    const cards = R.players.map((p) => {
      const card = el('div', 'card');
      const h = el('h2', '', p.name);
      h.append(el('span', 'muted', '  ' + p.words.length + ' word' + (p.words.length === 1 ? '' : 's') + ' · ' + p.score + ' pts'));
      card.append(h);
      const chips = el('div', 'chips');
      if (!p.words.length) chips.append(el('span', 'empty', 'No words'));
      for (const w of p.words) {
        const cls = 'chip' + (w.cancelled ? ' cancelled' : '') + (w.shared ? ' shared' : '');
        chips.append(wordChip(w.w, cls, '+' + w.pts, w.shared ? 'Also found by another player' : ''));
      }
      card.append(chips);
      return card;
    });
    $('#results-players').replaceChildren(...cards);

    const missed = $('#missed');
    const LIMIT = 120;
    const shown = R.missed.slice(0, LIMIT).map((w) => wordChip(w, 'chip missed', String(LR.rules.points(w)), ''));
    if (R.missed.length > LIMIT) shown.push(el('span', 'more', '+' + (R.missed.length - LIMIT) + ' more'));
    if (!R.missed.length) shown.push(el('span', 'empty', 'You found them all!'));
    missed.replaceChildren(...shown);
    const foundCount = R.possible - R.missed.length;
    $('#missed-summary').textContent = '(players found ' + foundCount + ' of ' + R.possible + ')';

    const isHost = S.mode === 'host';
    $('#next-btn').hidden = !isHost;
    $('#lobby-btn').hidden = !isHost;
    $('#results-wait').hidden = isHost;
  }

  function wordChip(word, cls, pts, title) {
    const b = el('button', cls, word);
    b.type = 'button';
    if (title) b.title = title;
    b.append(el('span', 'pts', pts));
    b.addEventListener('click', () => showWordOnBoard(word, b));
    b.addEventListener('mouseenter', () => showWordOnBoard(word, b));
    return b;
  }

  function showWordOnBoard(word, chip) {
    const R = S.results;
    const path = LR.board.tracePath(R.tiles, R.size, word, false);
    highlight($('#results-board'), path, false);
    document.querySelectorAll('.chip.active').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    $('#results-word').textContent = word.toUpperCase() + ' · ' + LR.rules.points(word) + ' pt' + (LR.rules.points(word) === 1 ? '' : 's');
  }

  function initResults() {
    $('#next-btn').onclick = () => { if (S.mode === 'host') S.host.startRound(); };
    $('#lobby-btn').onclick = () => { if (S.mode === 'host') S.host.backToLobby(); };
  }

  // ---------------- Boot ----------------

  window.addEventListener('beforeunload', (e) => {
    if (S.mode === 'host' && S.host && S.host.onlineGuests() > 0) {
      e.preventDefault();
      e.returnValue = ''; // closing the host tab ends the room for everyone
    }
  });

  function boot() {
    LR.dict.load();
    $('#loading').hidden = true;
    initLobby();
    initGame();
    initResults();
    initHome();
  }

  // Let the page paint before decoding the dictionary.
  setTimeout(boot, 0);

  // Exposed for debugging in the browser console.
  window.LR.app = { state: S };
})();

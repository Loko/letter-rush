// Networking over PeerJS (WebRTC data channels).
// The host's browser is the authority: it owns the room, deals boards, checks words,
// runs the timer and scores rounds. Clients only send their name and the words they find.
//
// Host -> player messages:
//   {t:'welcome', id}                  your player id
//   {t:'state', phase, code, round, settings, hostId, players:[{id,name,total,online,count}]}
//   {t:'round', round, tiles, size, minLen, duration, remainingMs, mine:[words]}
//   {t:'results', round, tiles, size, cancelShared, players:[{id,name,words,score,total}], missed, possible}
//   {t:'reject', word, reason}         a word the host did not accept
//   {t:'full'}
// Player -> host messages:
//   {t:'hello', name, token}           token lets a refreshed tab reclaim its seat
//   {t:'found', round, word}
window.LR = window.LR || {};
(function () {
  const PREFIX = 'letterrush-v1-';
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O
  const MAX_PLAYERS = 12;
  const HOST_ID = 'p0';

  function randomCode() {
    let s = '';
    for (let i = 0; i < 4; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    return s;
  }

  function cleanName(name) {
    const n = String(name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);
    return n || 'Player';
  }

  class Host {
    // emit(msg): delivers messages addressed to the host's own player (the local UI).
    // onFatal(text): the room could not be opened.
    constructor(name, token, emit, onFatal) {
      this.emit = emit;
      this.onFatal = onFatal;
      this.settings = Object.assign({}, LR.rules.DEFAULTS);
      this.roundSettings = this.settings;
      this.phase = 'lobby';
      this.round = 0;
      this.players = new Map();
      this.nextId = 1;
      this.players.set(HOST_ID, {
        id: HOST_ID, name: cleanName(name), token, conn: null, total: 0, online: true, words: new Set(),
      });
      this.tiles = null;
      this.solution = [];
      this.endsAt = 0;
      this.timer = null;
      this.lastResults = null;
      this.code = null;
      this.peer = null;
      this.idAttempts = 0;
      this.opened = false;
    }

    open(onReady) {
      this.code = randomCode();
      const peer = new Peer(PREFIX + this.code);
      this.peer = peer;
      peer.on('open', () => {
        if (this.opened) return; // re-registration after a signaling reconnect
        this.opened = true;
        onReady(this.code);
        this.emit({ t: 'welcome', id: HOST_ID });
        this.broadcastState();
      });
      peer.on('connection', (conn) => this.accept(conn));
      peer.on('disconnected', () => {
        // Lost the signaling server. Existing players stay connected; try to get new joins working again.
        setTimeout(() => { if (!peer.destroyed) peer.reconnect(); }, 2000);
      });
      peer.on('error', (err) => {
        if (err.type === 'unavailable-id' && !this.opened && this.idAttempts++ < 5) {
          peer.destroy();
          this.open(onReady);
          return;
        }
        if (!this.opened) this.onFatal('Could not open a room (' + err.type + '). Check your internet connection and try again.');
        else console.warn('PeerJS error', err.type, err);
      });
    }

    close() {
      clearTimeout(this.timer);
      if (this.peer) this.peer.destroy();
    }

    accept(conn) {
      conn.on('data', (msg) => this.onData(conn, msg));
      conn.on('close', () => this.dropConn(conn));
      conn.on('error', () => this.dropConn(conn));
    }

    dropConn(conn) {
      const p = this.players.get(conn.lrId);
      if (p && p.conn === conn) {
        p.online = false;
        p.conn = null;
        this.broadcastState();
      }
    }

    onData(conn, msg) {
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'hello') {
        const token = String(msg.token || '').slice(0, 64);
        let p = null;
        for (const x of this.players.values()) {
          if (x.id !== HOST_ID && token && x.token === token) p = x;
        }
        if (p) {
          if (p.conn && p.conn !== conn) { try { p.conn.close(); } catch (e) { /* ignore */ } }
          p.conn = conn;
          p.online = true;
        } else {
          if (this.players.size >= MAX_PLAYERS) {
            conn.send({ t: 'full' });
            setTimeout(() => conn.close(), 500);
            return;
          }
          p = {
            id: 'p' + this.nextId++, name: this.uniqueName(cleanName(msg.name)), token,
            conn, total: 0, online: true, words: new Set(),
          };
          this.players.set(p.id, p);
        }
        conn.lrId = p.id;
        this.send(p, { t: 'welcome', id: p.id });
        if (this.phase === 'playing') this.send(p, this.roundMsg(p));
        if (this.phase === 'results' && this.lastResults) this.send(p, this.lastResults);
        this.broadcastState();
        return;
      }
      const p = this.players.get(conn.lrId);
      if (!p || p.conn !== conn) return;
      if (msg.t === 'found') this.found(p, msg.round, msg.word);
    }

    uniqueName(name) {
      const taken = new Set([...this.players.values()].map((p) => p.name.toLowerCase()));
      if (!taken.has(name.toLowerCase())) return name;
      for (let i = 2; ; i++) {
        const n = name.slice(0, 13) + ' ' + i;
        if (!taken.has(n.toLowerCase())) return n;
      }
    }

    send(p, msg) {
      if (p.id === HOST_ID) { this.emit(msg); return; }
      if (p.conn && p.conn.open) {
        try { p.conn.send(msg); } catch (e) { console.warn('send failed', e); }
      }
    }

    broadcast(msg) {
      for (const p of this.players.values()) this.send(p, msg);
    }

    stateMsg() {
      return {
        t: 'state',
        phase: this.phase,
        code: this.code,
        round: this.round,
        settings: this.settings,
        hostId: HOST_ID,
        players: [...this.players.values()].map((p) => ({
          id: p.id, name: p.name, total: p.total, online: p.online, count: p.words.size,
        })),
      };
    }

    broadcastState() {
      this.broadcast(this.stateMsg());
    }

    onlineGuests() {
      let n = 0;
      for (const p of this.players.values()) if (p.id !== HOST_ID && p.online) n++;
      return n;
    }

    // ---- Host-only actions (called by the host's UI) ----

    setSettings(s) {
      if (this.phase === 'playing') return;
      this.settings = LR.rules.sanitize(s);
      this.broadcastState();
    }

    startRound() {
      if (this.phase === 'playing') return;
      const s = (this.roundSettings = Object.assign({}, this.settings));
      const board = LR.board.generate(s.size, s.minLen);
      this.tiles = board.tiles;
      this.solution = board.words;
      this.round++;
      this.phase = 'playing';
      for (const p of this.players.values()) p.words = new Set();
      this.endsAt = Date.now() + s.duration * 1000;
      clearTimeout(this.timer);
      // A short grace period lets words typed in the last instant arrive.
      this.timer = setTimeout(() => this.endRound(), s.duration * 1000 + 800);
      for (const p of this.players.values()) this.send(p, this.roundMsg(p));
      this.broadcastState();
    }

    roundMsg(p) {
      return {
        t: 'round',
        round: this.round,
        tiles: this.tiles,
        size: this.roundSettings.size,
        minLen: this.roundSettings.minLen,
        duration: this.roundSettings.duration,
        remainingMs: Math.max(0, this.endsAt - Date.now()),
        mine: [...p.words],
      };
    }

    localFound(word) {
      this.found(this.players.get(HOST_ID), this.round, word);
    }

    found(p, round, word) {
      word = String(word || '').toLowerCase();
      if (this.phase !== 'playing' || round !== this.round || Date.now() > this.endsAt + 1500) {
        this.send(p, { t: 'reject', word, reason: 'late' });
        return;
      }
      if (p.words.has(word)) return;
      const reason = LR.rules.check(word, this.tiles, this.roundSettings.size, this.roundSettings.minLen);
      if (reason) {
        this.send(p, { t: 'reject', word, reason });
        return;
      }
      p.words.add(word);
      this.broadcastState();
    }

    endRound() {
      if (this.phase !== 'playing') return;
      clearTimeout(this.timer);
      this.phase = 'results';
      const byId = {};
      const all = new Set();
      for (const p of this.players.values()) {
        byId[p.id] = p.words;
        for (const w of p.words) all.add(w);
      }
      const scored = LR.rules.scoreRound(byId, this.roundSettings.cancelShared);
      const players = [...this.players.values()].map((p) => {
        const r = scored[p.id];
        p.total += r.score;
        return { id: p.id, name: p.name, words: r.words, score: r.score, total: p.total };
      });
      players.sort((a, b) => b.score - a.score || b.total - a.total);
      this.lastResults = {
        t: 'results',
        round: this.round,
        tiles: this.tiles,
        size: this.roundSettings.size,
        cancelShared: this.roundSettings.cancelShared,
        players,
        missed: this.solution.filter((w) => !all.has(w)),
        possible: this.solution.length,
      };
      this.broadcast(this.lastResults);
      this.broadcastState();
    }

    backToLobby() {
      if (this.phase === 'playing') return;
      this.phase = 'lobby';
      this.broadcastState();
    }
  }

  class Client {
    // onMessage(msg); onStatus(status, detail) with status in connected | notfound | timeout | closed | error
    constructor(code, name, token, onMessage, onStatus) {
      this.code = code;
      this.name = name;
      this.token = token;
      this.onMessage = onMessage;
      this.onStatus = onStatus;
      this.peer = null;
      this.conn = null;
      this.done = false;
    }

    connect() {
      const peer = (this.peer = new Peer());
      let connected = false;
      const timeout = setTimeout(() => { if (!connected) this.fail('timeout'); }, 15000);
      peer.on('open', () => {
        const conn = (this.conn = peer.connect(PREFIX + this.code, { reliable: true }));
        conn.on('open', () => {
          connected = true;
          clearTimeout(timeout);
          conn.send({ t: 'hello', name: this.name, token: this.token });
          this.onStatus('connected');
        });
        conn.on('data', (msg) => { if (!this.done) this.onMessage(msg); });
        conn.on('close', () => this.fail('closed'));
        conn.on('error', () => this.fail('closed'));
      });
      peer.on('error', (err) => {
        clearTimeout(timeout);
        if (err.type === 'peer-unavailable') this.fail('notfound');
        else if (!connected) this.fail('error', err.type);
        else console.warn('PeerJS error', err.type, err);
      });
    }

    fail(status, detail) {
      if (this.done) return;
      this.done = true;
      this.onStatus(status, detail);
      this.destroy();
    }

    send(msg) {
      if (this.conn && this.conn.open) this.conn.send(msg);
    }

    destroy() {
      this.done = true;
      if (this.peer && !this.peer.destroyed) this.peer.destroy();
    }
  }

  LR.net = { Host, Client, HOST_ID };
})();

# Letter Rush

A browser word-finding party game. Everyone gets the same grid of letters and the same timer, and
players chain touching tiles (including diagonals) into words. Longer words score more. With
"Cancel shared words" on, a word that more than one player found scores nothing.

Plain HTML/CSS/JavaScript with no build step and no server code. One player's browser (the host)
runs the room. Everyone else connects to it directly over WebRTC using [PeerJS](https://peerjs.com),
which is loaded from the unpkg CDN.

## Playing

1. Open the site, enter a name and press **Create a room**. You are the host.
2. Share the invite link (or the 4-letter code). Friends open it, enter a name and press **Join**.
3. Pick the rules in the lobby, then press **Start round**.
4. Type words, or tap tiles one after another, and press Enter or **Submit**.
   - Tapping the last tile again removes it; tapping an earlier tile goes back to it.
   - Tapping a tile that does not touch the last one starts a new word.
   - Esc clears the current word.
5. After the timer runs out, the results screen shows everyone's words, cancelled words, scores,
   running totals and the words nobody found. Click a word to see its path on the board.

Default rules: 4×4 board, 3-minute rounds, words of 3+ letters, shared words cancelled.
Scoring: 3–4 letters 1 point, 5 letters 2, 6 letters 3, 7 letters 5, 8 or more letters 11.
The **Qu** tile counts as two letters.

Things to know:
- **The host's tab is the room.** If the host closes or reloads it, the room ends for everyone.
  The host gets a "leave page?" warning while others are connected.
- A player who reloads can press **Join** again and keep their seat, score and words for the round.
- Up to 12 players per room.
- Connections use public STUN servers only. On some strict corporate or mobile networks two players
  may not be able to connect directly. A TURN server would fix that (see "Ideas" below).

## Running it locally

Serve the folder over HTTP. `serve.ps1` is a tiny static server that needs nothing but Windows
PowerShell.

Easiest: **double-click `serve.cmd`**. It starts the server and opens http://localhost:8765 in your
browser; close the window to stop the server. (`serve.cmd 9000` uses another port.)

Or from a terminal in the `letter-rush` folder (running `.\serve.ps1` directly fails if Windows
blocks scripts; `-ExecutionPolicy Bypass` applies only to this one command):

```powershell
powershell -ExecutionPolicy Bypass -File .\serve.ps1 -Root . -Port 8765
```

then open http://localhost:8765 (Ctrl+C stops the server). Any other static server works too, such
as `python -m http.server` or VS Code's Live Server. Several tabs on one machine can join the same
room for testing. Players on other devices need the published site (below), because the local
server only listens on `localhost`.

## Publishing (so friends can play from a link)

The folder is a static site: upload it anywhere that serves static files over HTTPS.

- **Netlify Drop**: go to https://app.netlify.com/drop and drag the `letter-rush` folder onto the page.
- **GitHub Pages**: push the folder to a GitHub repository, then enable Pages in the repository's
  settings (Deploy from branch, root folder).
- **Cloudflare Pages**, **Vercel** and similar hosts also work with no build command.

The invite link is built from whatever address the page is served from, so it works on any host.

## Files

| File | What it does |
| --- | --- |
| `index.html` | All screens: home, lobby, game, results, error |
| `css/style.css` | Styles and layout (responsive down to phone width) |
| `js/words.js` | The ENABLE word list, prefix-delta packed (~560 KB, ~172k words) |
| `js/dict.js` | Unpacks the word list; `has(word)` and `hasPrefix(prefix)` |
| `js/board.js` | Board generation (weighted letters, re-rolled until the board has enough words), path tracing, solver |
| `js/rules.js` | Defaults, word checks and scoring |
| `js/net.js` | `Host` (room authority: boards, timer, word checks, scoring) and `Client` over PeerJS |
| `js/app.js` | UI controller: screens, tile tapping and typing, rendering |

Words are checked on the player's device for instant feedback and checked again by the host, which
is the source of truth for scores.

To rebuild `js/words.js` from a different word list, keep one lowercase word per line in sorted
order and use the same encoding: each entry is one character (`0-9A-Z`, the length of the prefix
shared with the previous word) followed by the rest of the word.

## Word list

ENABLE (Enhanced North American Benchmark Lexicon), which is in the public domain. Words shorter
than 3 letters, and words containing a `q` not followed by `u` (which cannot be made with the Qu
tile), are left out.

## Ideas for later

- Swipe or drag input across tiles on touch screens
- Sound effects and more animation
- A TURN server, or a small WebSocket server, for networks where peer-to-peer fails
- Host migration, so the room survives the host leaving
- Persistent leaderboards (would need a database)

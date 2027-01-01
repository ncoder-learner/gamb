# Game Hunk — High-Low Grid

A free, four-player multiplayer card game. No wagering, chips, tokens, deposits, prizes, or cash value.

## Play

- Production game: https://gamehunk-mu.vercel.app/
- Direct game page: https://gamehunk-mu.vercel.app/highlow.html

## Stack

- Frontend: static HTML, CSS, and JavaScript
- Realtime backend: Node.js, Express, and Socket.IO
- Hosting: Vercel (frontend) and Render (realtime server)

## Run locally

```bash
npm install
npm start
```

The server listens on `PORT` (default 3000) and serves the `public` directory. The browser client connects to the production realtime endpoint unless its server URL is changed in `public/highlow.js`.

## Checks

```bash
npm run build
```

The build validates JavaScript syntax and runs the High-Low Grid checks in `test.js`.

## Game rules

Four players each receive a four-card grid. Players draw or take the discard, then swap or discard. Matching ranks cancel in pairs. The lowest total score wins after three rounds. Kings trigger a clockwise card shift. Bottom cards are briefly revealed at round start and when those individual cards change.

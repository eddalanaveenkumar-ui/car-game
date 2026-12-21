# Aether Racers — Friend Room Socket Server

A tiny WebSocket server that powers **Friend Race** (private rooms for 2–8 players). Plain Node + one dependency (`ws`), no database, rooms live in memory.

## Deploy on Render

**Option A — Blueprint (one click)**

The repo root contains `render.yaml`. In Render: **New → Blueprint**, pick this repository, apply. It creates the service with the right root directory, build and start commands.

**Option B — manual Web Service**

| Setting | Value |
| --- | --- |
| Root Directory | `server` |
| Runtime | Node |
| Build Command | `npm install` |
| Start Command | `npm start` |
| Health Check Path | `/health` |
| Instance type | Free is fine |

Render injects `PORT` automatically; the server binds `0.0.0.0` so Render can route to it. Deploy takes a minute, then your URL looks like `https://aether-racers-socket.onrender.com`.

**Copy that URL into the game**: Menu → 🤝 FRIEND RACE → `SOCKET SERVER` field. It is remembered in `localStorage`, so players only paste it once.

> Free Render services spin down after ~15 minutes idle. The first player to connect may wait up to ~50 seconds while it wakes. The game shows "Could not reach the server…" if it gives up — just tap again.

## Play locally

```bash
cd server
npm install
npm start            # ws://localhost:8080
```

Then open the game (`npx serve .` in the repo root, or any static server), go to 🤝 FRIEND RACE, and use `ws://localhost:8080` as the server URL. Two browser tabs on the same machine is the quickest way to test.

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8080` | Set by Render |
| `HOST` | `0.0.0.0` | Bind address |

## HTTP endpoints

- `GET /health` → `{ ok: true, rooms, players, uptime }` — used by Render health checks.
- `GET /` → small JSON banner.

## Protocol (JSON over WebSocket)

Client → server

| Message | Payload | Notes |
| --- | --- | --- |
| `create` | `{ name, level }` | Makes a room, sender becomes host |
| `join` | `{ code, name }` | 4-char code, case-insensitive; rejected once racing |
| `start` | — | Host only, needs **2+ players** |
| `state` | `{ d, lane, sp, dr, bo, lap }` | ~22 Hz position snapshot |
| `finish` | `{ time }` | First report wins |
| `end` | — | Host force-finishes |
| `rematch` | — | Host returns everyone to the lobby |
| `leave` | — | Leaves the room |
| `ping` | `{ at }` | Round-trip probe |
| `mic` | `{ on: 0 \| 1 }` | Announces voice chat state; rebroadcast in `room` |
| `voice` | `{ to, kind, data }` | WebRTC signaling relay (see below) |

Server → client

| Message | Payload |
| --- | --- |
| `welcome` | `{ id, limits, voice: true }` |
| `room` | `{ code, hostId, level, status, you, players[{ id, slot, name, mic }] }` |
| `start` | `{ level, startAt }` |
| `states` | `{ players: [{ id, d, lane, sp, dr, bo, lap, f }] }` — 20 Hz |
| `peerFinish` | `{ id, time }` |
| `results` | `{ standings: [{ place, id, name, slot, time }] }` |
| `peerLeft` | `{ id, name }` |
| `error` | `{ message }` |
| `voice` | `{ from, kind, data }` — relayed untouched to one peer |

## Voice chat

The server never touches audio. Voice is a **WebRTC mesh**: every player who turns
the mic on opens a direct peer connection to each other player in the room, and this
server only relays the handshake.

| `kind` | `data` | Meaning |
| --- | --- | --- |
| `offer` | `{ type: "offer", sdp }` | Caller's session description |
| `answer` | `{ type: "answer", sdp }` | Answer from the other side |
| `ice` | `{ candidate, sdpMid, sdpMLineIndex }` | Trickle ICE candidate |
| `bye` | `null` | Peer is closing the call |

Rules the relay enforces:

- `to` must be another player **in the same room**; anything else is dropped.
- Only the four kinds above are accepted, payloads must be objects under 24 KB.
- 300 signaling messages per 10 s per player — a normal call uses a handful.

Audio itself travels peer-to-peer; only `stun:` servers are used, so a symmetric NAT
on both ends can block the media path. On a home/mobile network it just works.

## Notes / limits

- Maximum 8 racers per room, minimum 2 to start; 500 rooms per instance.
- Rooms are in-memory and single-instance: no horizontal scaling, restarting the service clears rooms.
- Crashed/silent sockets are culled with a 25 s ping; abandoned rooms expire after 2 hours.
- Everything is relayed as-is — there is no anti-cheat. It's a friendly race, not a ranked ladder.
- Voice needs `https` (or `localhost`) on the game page: browsers only allow microphone access in a secure context.

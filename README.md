# Aether Racers — Fantasy Grand Prix

A single-page 3D racing game built with [Three.js](https://threejs.org/). 20 levels, 3 laps per race, pickable car colours, drifting, nitro, pause and results screens, plus procedural audio.

## Play

Open `index.html` in a browser, or serve the folder:

```bash
npx serve .        # or: python3 -m http.server 8000
```

Then visit the printed URL. Everything is static — no build step and no npm dependencies.

> `index.html` loads `./three.min.js` from the same folder, so keep both files together if you move them.

## Controls

| Action | Keys |
| --- | --- |
| Accelerate / brake | `W` `S` or `↑` `↓` |
| Steer | `A` `D` or `←` `→` |
| Drift | `Space` |
| Nitro | `Shift` / on-screen button |
| Pause | `P` |
| Restart race | `R` |

Touch controls appear automatically on mobile devices.

## Friend Race (private rooms, 2-8 players)

A socket-based multiplayer mode: create a private room, share the 4-character code, and race up to 7 friends. **A room cannot start until 2 racers are in it.**

1. The game ships with the official server already wired in: **`https://car-game-lsph.onrender.com`** (set as `DEFAULT_SOCKET_SERVER` near the "FRIEND ROOMS" block in `index.html`). Nothing to configure.
2. In the game: **Main menu -> 🤝 FRIEND RACE**, enter a name, then **CREATE ROOM**. A status pill above the field shows whether that server is awake (Render's free tier sleeps when idle — the first connect can take ~50 s).
3. Friends open the same game, pick **JOIN**, and type the room code. Name and server are remembered per device.

Running your own copy instead? Deploy `server/` on Render (see [server/README.md](server/README.md)) and paste its URL into the `SOCKET SERVER` field — or just change `DEFAULT_SOCKET_SERVER`.

How a friend race works:

- The host picks the circuit implicitly: the room uses the host's current circuit, and any joiner is loaded into that exact circuit automatically (the page reloads once, keeping the campaign pointers intact).
- The lobby lists everyone with the host marked; the host's **START RACE** stays disabled until a second racer joins.
- During the race the local car is simulated at 60 Hz and a compact snapshot (position, lane, speed, drift, nitro state) goes to the server ~22 times a second; every client renders the other cars from those snapshots, with one-way latency compensation and smoothing. No AI filler cars — it is friends only.
- Finishing shows a "waiting for friends" banner with live standings; the host can end the race for everyone. Results list the full order with times, then the host can start a **REMATCH** back in the same lobby.
- If the host leaves, the next racer is promoted automatically. If a player loses the connection mid-race, they are dropped back to the friend menu.

Room links look like `?room=CODE&server=https://your-server`, so you can also share a URL that opens the join screen with the server already filled in.

### Voice chat

Race and lobby talk to each other from inside the game — no app, no meeting link:

- In the lobby (or from the mic button in the HUD during a race, or from the results screen) tap **🎙 ENABLE VOICE CHAT** and allow the microphone. Everyone else in the room hears you immediately.
- Tap again to mute; the room sees a muted mic. A player who has not enabled a mic can still hear everyone who has ("🔊 LISTENING · TAP TO TALK").
- A green pulse on a lobby row or on the leaderboard marks whoever is talking right now. Headphones keep the echo out.
- Voice runs **peer-to-peer over WebRTC**; the socket server only relays the offer/answer/ICE handshake, so audio never goes through Render. It uses public STUN servers, which covers home and mobile networks; a strict corporate NAT on both ends can block it.
- Voice needs `https` (the Vercel URL is fine) or `localhost`. Leaving the room, quitting or losing the connection stops the microphone and closes every call.

## Mobile

The game runs **landscape only** on phones and tablets:

- A "Rotate to landscape" screen covers portrait, and an in-progress race is paused automatically when the device is turned back to portrait.
- `GO FULLSCREEN` on that screen (and pressing `START`) asks the browser for fullscreen plus an orientation lock where the platform supports it. iOS has no element fullscreen, so there the prompt just asks you to turn the phone.
- Controls are split by thumb: steering pads bottom-left, brake/gas plus DRIFT and NITRO bottom-right. They are sized for thumbs, show a pressed state, and give a short vibration where supported.
- The HUD is compacted — race info top-left, leaderboard top-right, minimap under the utility buttons, speedometer bottom-centre — and every panel respects `safe-area` insets so notches and rounded corners do not clip it.

## Speed lines

Speed lines are drawn on a 2D canvas overlay above the 3D scene. They fade in at medium speed (around 50 km/h), grow denser and brighter with speed, and get an extra push while nitro or magic boost is active. They stay off in menus and are disabled under `prefers-reduced-motion`.

## Project layout

| File | Purpose |
| --- | --- |
| `index.html` | The whole game — markup, styles and game logic in one file, including the touch HUD, the speed-line overlay, the friend-room client and the WebRTC voice mesh |
| `three.min.js` | Three.js r15x build (classic script, not an ES module) |
| `server/` | Standalone WebSocket server for friend rooms (`npm start`, one dependency) |
| `render.yaml` | Render blueprint for deploying `server/` |

## Deployment

**Game (static):** any static host works. On Vercel no build command or output directory is required — the repository root is served as-is, and `server/` is ignored as plain files.

**Friend rooms + voice (socket server):** deploy `server/` on Render as a Web Service (`npm install` / `npm start`, health check `/health`), or apply the included `render.yaml` blueprint. The same service relays voice signaling. Full steps and the message protocol are in [server/README.md](server/README.md).

To bake the server address into the build, set `DEFAULT_SOCKET_SERVER` near the top of the friend-room block in `index.html`; otherwise players paste the URL once and it is stored in `localStorage`.

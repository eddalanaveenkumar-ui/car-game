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
| `index.html` | The whole game — markup, styles and game logic in one file, including the touch HUD and the speed-line overlay |
| `three.min.js` | Three.js r15x build (classic script, not an ES module) |

## Deployment

The site is static, so any static host works. On Vercel no build command or output directory is required: the repository root is served as-is.

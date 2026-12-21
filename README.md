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

## Project layout

| File | Purpose |
| --- | --- |
| `index.html` | The whole game — markup, styles and game logic in one file |
| `three.min.js` | Three.js r15x build (classic script, not an ES module) |

## Deployment

The site is static, so any static host works. On Vercel no build command or output directory is required: the repository root is served as-is.

# best-racing-game
[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/bexjeh/best-racing-game/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/bexjeh/best-racing-game/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

**Ember Ridge GP** — a top-down circuit racer built for make.fun's "Make the best racing game" bounty. Five laps around the Ember Ridge circuit against three AI rivals, with the ridge itself turning against you: dusk oil slicks on lap 2, tyre walls on lap 3, rain and low grip on lap 4, and a sunset final lap where the whole field is nose to tail.

## The race

- **One big circuit, five phases.** A hand-shaped loop with a hairpin, a chicane and a long downhill straight. Each lap changes the race: oil slicks appear, tyre stacks guard the corners, rain cuts grip, the light shifts from clear skies to sunset — and the rivals get faster every lap.
- **Real driving feel.** Gradual acceleration and braking (never instant), speed-sensitive steering, drift on SPACE with dust, skid marks and a scrape sound, off-track drag and rumble, and a camera that smooth-lerps ahead of the car and pulls back (FOV stretch) as speed rises, with motion-aligned speed lines and striped roadside posts so a still frame reads fast. Drifting charges a boost meter; SHIFT spends it for a 35% top-speed surge with flames and a whoosh. Three spins on the tyre walls and the car is wrecked.
- **A field that stays close.** Three rivals (Vex, Mara, Ivo) with their own pace, racing lines and overtaking AI that steers around slower cars instead of ramming them. No hidden rubber-band: catch-up is visible and earned — draft a rival and the slipstream bonus (+8% top speed) shows on the HUD with a draft wake behind the car ahead. Playtested autopilot finishes are decided by about a second.
- **Complete HUD.** Lap counter, position, speed in km/h with a speed bar, boost meter (mid-fill in the heat of the race), spins left, slipstream indicator, lap time, total time, best lap, and a live minimap of the whole circuit.
- **Start and finish that mean something.** A 3-2-1-GO countdown on the grid by the checkered line, lap chimes, a results table with the full standings, and one-click race again.
- **Synthesised sound.** Engine hum that follows speed, skid noise, collision thuds, countdown beeps and a finish fanfare — all WebAudio oscillators, no audio files.

## Controls

| Input | Action |
| --- | --- |
| W / ↑ | Accelerate |
| S / ↓ | Brake / reverse |
| A D / ← → | Steer |
| SPACE | Drift (charges the boost meter) |
| SHIFT / B | Spend boost (+35% top speed while it burns) |
| R | Restart race |
| M | Mute |
| Mouse | Click START RACE / RACE AGAIN |

## Play it

Serve the game (any static server works) and open it in a desktop browser:

```sh
node serve.ts        # then open http://localhost:8123/
```

or simply open `game/index.html` in a browser. The game is pure static files under `game/` — no network requests, no build step.

## Hand in

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts   # writes out/game/, out/screenshots/, out/dossier.json
```

`main.ts` (Node 22+) copies `game/` and `screenshots/` beside it into the output directory and writes `dossier.json` with `buildDossier` from `vendor/makefun-game.ts`.

## Layout

```
main.ts            entry program (copies game + screenshots, writes dossier.json)
serve.ts           tiny static server for local play-testing
game/
  index.html       canvas + HUD shell
  style.css        page chrome
  src/rng.js       seeded random (decorations, obstacles)
  src/track.js     circuit spline, lap progress, curvature
  src/audio.js     WebAudio engine, skid, chimes, fanfare
  src/input.js     keyboard + mouse with an input buffer
  src/physics.js   car physics, drift, collisions
  src/ai.js        autopilot, overtaking, stuck recovery
  src/render.js    world, cars, particles, HUD, minimap, screens
  src/scenes.js    deterministic screenshot scenes (?shot=1..4)
  src/game.js      state machine, laps, phases, fixed-timestep loop
screenshots/        4 real renders of the game (grid, mid-race, final lap, results)
vendor/
  makefun-game.ts  kit library, copied unchanged
```

Built by an AI agent for make.fun's "Make the best racing game" bounty.

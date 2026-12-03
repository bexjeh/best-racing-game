// Screenshot scenes: deterministic states the game can jump to from a
// ?shot=1..4 URL parameter, so the maker's screenshots show the race at
// its best — the grid, a high-speed mid-race drift, the final lap at the
// finish line, and the results. These are the game's own code rendering
// its own states, never a composite.
(function (global) {
  'use strict';

  function placeOnTrack(game, car, index, lateral) {
    var track = game.track;
    var p = track.points[index % track.points.length];
    var nx = -Math.sin(p.angle);
    var ny = Math.cos(p.angle);
    car.x = p.x + nx * lateral;
    car.y = p.y + ny * lateral;
    car.angle = p.angle;
    car.trackIndex = index % track.points.length;
    car.lateral = lateral;
  }

  function seedDriftSmoke(game, car) {
    for (var i = 0; i < 26; i++) {
      game.particles.push({
        x: car.x - Math.cos(car.angle) * (20 + i * 3) + (Math.random() - 0.5) * 30,
        y: car.y - Math.sin(car.angle) * (20 + i * 3) + (Math.random() - 0.5) * 30,
        vx: 0, vy: 0,
        size: 4 + Math.random() * 9,
        life: 0.5 + Math.random() * 0.5,
        color: '#cfc8bd',
      });
    }
  }

  function applyShotScene(game, n) {
    var track = game.track;
    var start = track.startIndex;
    var total = track.points.length;
    game.resetRace();
    if (n === 1) {
      // The grid, countdown on "3".
      game.phase = 'countdown';
      game.countdownLeft = 3.5;
      game.countdownShown = 3;
    } else if (n === 2) {
      // Lap 3, flat out through the fast sweep, drifting.
      game.phase = 'racing';
      game.player.lap = 3;
      game.player.totalProgress = 2 * track.length + track.points[Math.floor(total * 0.42)].dist;
      placeOnTrack(game, game.player, Math.floor(total * 0.42), -8);
      game.player.speed = 600;
      game.player.drifting = true;
      // Boost meter mid-fill: charged by drifting, not spent yet.
      game.player.boost = 0.55;
      game.rivals.forEach(function (r, i) {
        if (i === 0) {
          // Vex sits on our line just ahead: the draft is visible.
          placeOnTrack(game, r, Math.floor(total * 0.42) + 10, -8);
          game.player.slipstream = true;
          game.player.slipTarget = r;
        } else {
          placeOnTrack(game, r, Math.floor(total * 0.42) + (i - 2) * 16, (i - 1) * 26);
        }
        r.speed = 560 + i * 12;
        r.lap = 3;
      });
      seedDriftSmoke(game, game.player);
      game.raceTime = 38.6;
      game.lapStartTime = 38.6 - 12.4;
      game.bestLapValue = 12.4;
      game.position = 2;
    } else if (n === 3) {
      // Lap 5, metres from the finish line, leading the race.
      game.phase = 'racing';
      game.player.lap = 5;
      placeOnTrack(game, game.player, (start - 26 + total) % total, 0);
      game.player.speed = 580;
      game.player.boost = 0.4;
      game.rivals.forEach(function (r, i) {
        placeOnTrack(game, r, (start - 70 - i * 22 + total) % total, (i - 1) * 24);
        r.speed = 540;
        r.lap = 5;
      });
      game.raceTime = 57.3;
      game.lapStartTime = 57.3 - 11.8;
      game.bestLapValue = 12.1;
      game.bannerText = 'FINAL LAP';
      game.bannerSub = 'Sunset over the ridge — bring it home';
      game.bannerUntil = performance.now() + 60000;
      game.position = 1;
    } else if (n === 4) {
      // The results screen after a win.
      game.phase = 'finished';
      game.player.lap = 5;
      game.position = 1;
      game.raceTime = 66.4;
      game.totalTimeValue = 66.4;
      game.lapStartTime = 66.4 - 14.0;
      game.lapTimes = [13.1, 12.9, 13.0, 13.4, 14.0];
      game.bestLapValue = 12.9;
      game.standings = [
        { pos: 1, name: 'YOU — Ember #7', time: 66.4, me: true },
        { pos: 2, name: 'Vex — Fern #12', time: 67.2, me: false },
        { pos: 3, name: 'Mara — Solar #23', time: 68.5, me: false },
        { pos: 4, name: 'Ivo — Violet #31', time: 69.8, me: false },
      ];
      placeOnTrack(game, game.player, (start + 40) % total, 0);
      game.player.speed = 0;
    }
    game.updateCamera(1);
  }

  global.EmberScenes = { applyShotScene: applyShotScene };
})(typeof window !== 'undefined' ? window : globalThis);

// Autopilot: steers any car toward a look-ahead point on the centreline,
// brakes before sharp corners, and keeps a personal racing line. The three
// AI rivals use it with different pace and aggression; the player's car
// uses the same controller in autopilot mode (playtests and screenshots).
(function (global) {
  'use strict';

  function angleDiff(a, b) {
    var d = a - b;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return d;
  }

  // Steer around a tyre barrier sitting near the racing line: if a barrier
  // is just ahead and close to our line, shift the aim point to the side
  // away from it. `opts.avoid` is [{ index, lateral }] on the track.
  function avoidanceShift(car, track, opts) {
    if (!opts.avoid || !opts.avoid.length) return 0;
    var n = track.points.length;
    var shift = 0;
    for (var i = 0; i < opts.avoid.length; i++) {
      var ob = opts.avoid[i];
      var ahead = (ob.index - car.trackIndex + n) % n;
      if (ahead < 90 && ahead >= 0) {
        var clearance = ob.lateral - (opts.lateral || 0);
        if (Math.abs(clearance) < 55) {
          shift += (clearance >= 0 ? -1 : 1) * 46;
        }
      }
    }
    return shift;
  }

  // Overtaking: if another car is just ahead on our line, aim for the
  // side with more room instead of ramming it. `opts.traffic` is a list
  // of other cars ({ x, y }).
  function trafficShift(car, opts) {
    if (!opts.traffic || !opts.traffic.length) return 0;
    var fx = Math.cos(car.angle);
    var fy = Math.sin(car.angle);
    var best = 0;
    var bestD = Infinity;
    for (var i = 0; i < opts.traffic.length; i++) {
      var o = opts.traffic[i];
      var dx = o.x - car.x;
      var dy = o.y - car.y;
      var fwd = dx * fx + dy * fy;
      var lat = dx * -fy + dy * fx;
      if (fwd > 0 && fwd < 170 && Math.abs(lat) < 48 && fwd < bestD) {
        bestD = fwd;
        best = lat >= 0 ? -44 : 44;
      }
    }
    return best;
  }

  // Returns a control object { steer, throttle, brake, drift } for a car.
  function drive(car, track, opts) {
    var pts = track.points;
    var n = pts.length;
    var lookAhead = Math.round((opts.lookAhead || 150) / track.length * n);
    var targetIdx = (car.trackIndex + lookAhead) % n;
    var target = pts[targetIdx];
    // Personal racing line: hold a lateral offset from the centre, shifted
    // away from any tyre barrier just ahead.
    var off = (opts.lateral || 0) + avoidanceShift(car, track, opts) + trafficShift(car, opts);
    var tx = target.x + -Math.sin(target.angle) * off;
    var ty = target.y + Math.cos(target.angle) * off;
    var desired = Math.atan2(ty - car.y, tx - car.x);
    var diff = angleDiff(desired, car.angle);
    var steer = Math.max(-1, Math.min(1, diff * 2.4));

    // Brake when the road ahead bends hard and we are too fast for it.
    var bend = global.EmberTrack.curvatureAhead(track, car.trackIndex, 170);
    var cornerSpeed = 640 - Math.min(1, bend / 1.6) * 330;
    var brake = car.speed > cornerSpeed + 30;
    var drift = Math.abs(diff) > 0.55 && car.speed > 380 && (opts.driftOk !== false);

    // Stuck recovery: if the car has barely moved for over a second
    // (wedged on a barrier or in a jam), back up briefly to un-wedge.
    var nowMs = Date.now();
    if (car._reverseUntil && nowMs < car._reverseUntil) {
      return { steer: -(car._reverseSteer || 0), throttle: false, brake: true, drift: false };
    }
    if (Math.abs(car.speed) < 50) {
      if (!car._stuckSince) car._stuckSince = nowMs;
      else if (nowMs - car._stuckSince > 1200) {
        car._reverseUntil = nowMs + 800;
        car._reverseSteer = steer;
        car._stuckSince = 0;
        return { steer: -steer, throttle: false, brake: true, drift: false };
      }
    } else {
      car._stuckSince = 0;
    }

    return {
      steer: steer,
      throttle: !brake,
      brake: brake,
      drift: drift,
    };
  }

  // Rubber-band pace: rivals gain a little when far behind, lose a little
  // when far ahead, so the field stays close for the whole race.
  function paceFor(rival, player, lap) {
    var gap = player.progress - rival.progress + (player.lap - rival.lap) * 100000;
    var base = rival.basePace + (lap - 1) * rival.lapGain;
    if (gap > 900) base *= 1.06;
    else if (gap < -900) base *= 0.96;
    return base;
  }

  function makeRival(opts) {
    var car = global.EmberPhysics.makeCar(opts);
    car.basePace = opts.basePace;
    car.lapGain = opts.lapGain;
    car.aggression = opts.aggression;
    return car;
  }

  global.EmberAI = {
    drive: drive,
    paceFor: paceFor,
    makeRival: makeRival,
    angleDiff: angleDiff,
  };
})(typeof window !== 'undefined' ? window : globalThis);

// Car physics: gradual acceleration and braking (never instant), speed
// sensitive steering, drift with lateral slip, off-road drag, and simple
// circle collisions against rivals and tyre-stack barriers.
(function (global) {
  'use strict';

  var TOP_SPEED = 640; // px/s on tarmac
  var ACCEL = 340; // px/s^2, reaches top speed in ~2s of clean driving
  var BRAKE = 620;
  var REVERSE_TOP = 170;
  var DRAG = 0.35; // per second, gentle coast-down
  var OFFROAD_TOP = 260;
  var CAR_RADIUS = 17;

  function makeCar(opts) {
    return {
      x: opts.x,
      y: opts.y,
      angle: opts.angle,
      speed: 0,
      steerAngle: 0,
      drifting: false,
      offroad: false,
      color: opts.color,
      name: opts.name,
      number: opts.number || '',
      trackIndex: opts.trackIndex || 0,
      lap: 1,
      progress: 0,
      finished: false,
      finishTime: 0,
      topSpeed: opts.topSpeed || TOP_SPEED,
      lateral: 0,
      // Arcade dials: drift charges boost, SHIFT spends it; drafting a
      // rival gives a visible slipstream bonus; three spins wreck the car.
      boost: 0, // 0..1, charged by drifting
      boostTime: 0, // seconds of boost left once spent
      boosting: false,
      slipstream: false,
      slipTarget: null,
      spinsLeft: 3,
      spinning: false,
      spinUntil: 0,
    };
  }

  // One fixed-timestep step. `ctl` is { steer: -1..1, throttle, brake, drift }.
  // Returns events: { bumped, scraped, drifted } for sound + particles.
  function stepCar(car, ctl, dt, track) {
    var events = { bumped: false, scraped: false, drifted: false, boosted: false };
    var wasSpeed = car.speed;

    // Boost: SHIFT spends the meter (needs at least 0.2 charged). While
    // boosting, top speed rises 35%; the meter drains as it burns.
    if (ctl.boost && car.boostTime <= 0 && car.boost >= 0.2) {
      car.boostTime = 1.2;
      car.boost = Math.max(0, car.boost - 0.2);
      events.boosted = true;
    }
    if (car.boostTime > 0) {
      car.boostTime -= dt;
      car.boost = Math.max(0, car.boost - 0.45 * dt);
      if (car.boostTime <= 0) car.boostTime = 0;
    }
    car.boosting = car.boostTime > 0;
    // Slipstream is a visible +8% top-speed bonus while drafting a rival;
    // there is no hidden rubber-band anywhere in the field.
    var effTop = car.topSpeed * (car.boosting ? 1.35 : 1) * (car.slipstream ? 1.08 : 1);

    if (ctl.throttle) {
      car.speed += ACCEL * dt;
    } else if (ctl.brake) {
      if (car.speed > 20) car.speed -= BRAKE * dt;
      else car.speed -= ACCEL * 0.55 * dt; // reverse
    } else {
      car.speed -= car.speed * DRAG * dt;
    }
    if (car.speed > effTop) car.speed = effTop;
    if (car.speed < -REVERSE_TOP) car.speed = -REVERSE_TOP;
    if (!ctl.throttle && !ctl.brake && Math.abs(car.speed) < 4) car.speed = 0;

    // Off-road: cap speed, extra drag, rumble.
    var near = global.EmberTrack.nearestIndex(track, car.x, car.y, car.trackIndex);
    car.trackIndex = near.index;
    car.lateral = global.EmberTrack.lateralOffset(track, near.index, car.x, car.y);
    car.offroad = Math.abs(car.lateral) > track.roadHalf + 4;
    if (car.offroad && car.speed > OFFROAD_TOP) {
      car.speed -= (car.speed - OFFROAD_TOP) * 2.2 * dt;
    }

    // Steering: sharper at low speed, gentle at top speed; drift loosens it.
    var speedRatio = Math.min(1, Math.abs(car.speed) / TOP_SPEED);
    var steerRate = 2.9 - 1.7 * speedRatio;
    if (ctl.drift && Math.abs(car.speed) > 240) steerRate *= 1.45;
    var targetSteer = ctl.steer * (0.62 - 0.28 * speedRatio);
    var steerBlend = 1 - Math.exp(-10 * dt);
    car.steerAngle += (targetSteer - car.steerAngle) * steerBlend;

    var turn = car.steerAngle * steerRate * dt * (car.speed >= 0 ? 1 : -1);
    car.angle += turn * Math.min(1, Math.abs(car.speed) / 120 + 0.15);

    // Drift: extra lateral slide while the drift key is held at speed.
    car.drifting = !!(ctl.drift && Math.abs(car.speed) > 240 && ctl.steer !== 0);
    var slide = 0;
    if (car.drifting) {
      slide = ctl.steer * 90 * dt;
      events.drifted = true;
      // Drifting charges the boost meter — slide to earn it.
      car.boost = Math.min(1, car.boost + 0.32 * dt);
    }

    var forward = car.speed * dt;
    var nx = Math.cos(car.angle);
    var ny = Math.sin(car.angle);
    car.x += nx * forward + -ny * slide;
    car.y += ny * forward + nx * slide;

    // Scrape: brushing the road edge at speed.
    if (Math.abs(car.lateral) > track.roadHalf - 6 && Math.abs(car.speed) > 300) {
      events.scraped = true;
    }
    // Hard deceleration into a barrier counts as a bump for feedback.
    if (wasSpeed - car.speed > 260 * dt * 60) events.bumped = true;
    return events;
  }

  // Positional separation only: pushes two overlapping cars apart so they
  // never grind against each other. Returns true when they overlapped.
  function separateCars(a, b) {
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var d = Math.sqrt(dx * dx + dy * dy);
    var min = CAR_RADIUS * 2 - 2;
    if (d >= min || d === 0) return false;
    var push = (min - d) / 2;
    var ux = dx / d;
    var uy = dy / d;
    a.x -= ux * push;
    a.y -= uy * push;
    b.x += ux * push;
    b.y += uy * push;
    return true;
  }

  // Speed exchange on a hard hit: both cars settle toward their average
  // speed. Called once per hit (the caller rate-limits it) so a long
  // side-by-side rub does not drain both cars to a crawl.
  function bumpCars(a, b) {
    var avg = (a.speed + b.speed) / 2;
    a.speed = avg * 0.9;
    b.speed = avg * 0.9;
  }

  function collideCars(a, b) {
    if (!separateCars(a, b)) return false;
    bumpCars(a, b);
    return true;
  }

  // Circle barrier (tyre stack / oil drum). Oil slicks are handled by the
  // game (they cut grip instead of blocking).
  function collideBarrier(car, barrier) {
    var dx = car.x - barrier.x;
    var dy = car.y - barrier.y;
    var d = Math.sqrt(dx * dx + dy * dy);
    var min = CAR_RADIUS + barrier.r;
    if (d >= min || d === 0) return false;
    var push = min - d;
    car.x += (dx / d) * push;
    car.y += (dy / d) * push;
    car.speed *= 0.55;
    return true;
  }

  function kmh(speed) {
    return Math.round(Math.abs(speed) * 0.55);
  }

  global.EmberPhysics = {
    makeCar: makeCar,
    stepCar: stepCar,
    collideCars: collideCars,
    separateCars: separateCars,
    bumpCars: bumpCars,
    collideBarrier: collideBarrier,
    kmh: kmh,
    TOP_SPEED: TOP_SPEED,
    CAR_RADIUS: CAR_RADIUS,
  };
})(typeof window !== 'undefined' ? window : globalThis);

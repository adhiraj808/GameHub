/* Shared by the games you see from above (Kart Clash, Truck Chase, Last Shot):
   controls, camera, walls, driving, finding a way around walls, and smoothing
   the movement of online players.

   Positions are in world units, speeds in units per second, angles in radians. */

const Arena = (() => {
  const { clamp } = Hub;
  const TAU = Math.PI * 2;
  const REACH = 46;   // how far a thumb moves for full speed, in pixels

  const KEYS = [
    { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', fire: ['Space', 'KeyF'] },
    { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', fire: ['Enter', 'ShiftRight', 'Slash'] }
  ];
  const ALL_KEYS = new Set(KEYS.flatMap(k => [k.up, k.down, k.left, k.right, ...k.fire]));

  /** The short way round from angle b to angle a. */
  const turnTo = (a, b) => ((a - b) % TAU + TAU * 1.5) % TAU - Math.PI;

  /** Two halves of the screen, side by side or one above the other. */
  function halves(w, h) {
    return w >= h
      ? [{ x: 0, y: 0, w: w / 2, h }, { x: w / 2, y: 0, w: w / 2, h }]
      : [{ x: 0, y: 0, w, h: h / 2 }, { x: 0, y: h / 2, w, h: h / 2 }];
  }

  /**
   * Keyboard, mouse and touch, for one or two people on this device.
   *
   * You push the way you want to go, on every kind of device. On touch screens each
   * person gets a joystick on the left and a round button on the right.
   *
   * read(i) gives { x, y, toward, power, fire, aim, by } for local player i:
   *   x, y           direction, -1 to 1
   *   toward, power  the same as an angle (null when not moving) and a strength
   *   fire           the action key or button is held, or was just tapped
   *   aim            angle of a thumb dragged on the button, or null
   *   by             how they last aimed: 'keys', 'mouse' or 'touch'
   *
   * aim lets a thumb on the round button aim. action: false leaves the button out.
   * Call button(i) whenever you draw: it also keeps the joystick in its corner.
   */
  function controls(s, canvas, { aim = false, action = true } = {}) {
    const duo = s.match.mode === 'duo';
    const keys = new Set(), mouse = { x: 0, y: 0, down: false };
    const people = Array.from({ length: duo ? 2 : 1 }, () => ({ by: 'keys', tapped: false, move: null, act: null, stick: null, button: null }));
    let shown = false, size = '';

    const area = i => (duo ? halves(canvas.width, canvas.height)[i] : { x: 0, y: 0, w: canvas.width, h: canvas.height });
    const firing = () => KEYS.some(k => k.fire.some(code => keys.has(code)));

    // ---- Keyboard ----

    s.onKey(code => {
      if (!ALL_KEYS.has(code)) return false;
      if (!keys.has(code)) {
        KEYS.forEach((k, i) => {
          if (!k.fire.includes(code)) return;
          const person = people[duo ? i : 0];
          person.tapped = true;
          person.by = 'keys';
        });
      }
      keys.add(code);
      return true;
    });
    s.on(document, 'keyup', e => keys.delete(e.code));
    s.on(window, 'blur', () => { keys.clear(); mouse.down = false; });

    // ---- The joystick and the button ----

    function showTouch() {
      if (shown) return;
      shown = true;
      for (const person of people) {
        person.stick = Hub.h('div', { class: 'stick' }, Hub.h('span'));
        person.button = Hub.h('div', { class: 'act', hidden: !action });
        s.stage.append(person.stick, person.button);
      }
      size = '';
    }
    const put = (el, at) => { el.style.left = `${canvas.el.offsetLeft + at.x}px`; el.style.top = `${canvas.el.offsetTop + at.y}px`; };

    /** Where the joystick and button rest. Called while drawing, so it follows a turned phone. */
    function layout() {
      const now = `${canvas.width} ${canvas.height}`;
      people.forEach((person, i) => {
        const r = area(i), gap = Math.min(82, r.h * 0.27);
        person.home = { x: r.x + gap, y: r.y + r.h - gap };
        person.buttonAt = { x: r.x + r.w - gap * 0.9, y: r.y + r.h - gap };
      });
      if (now === size || !shown) return;
      size = now;
      for (const person of people) { put(person.stick, person.home); put(person.button, person.buttonAt); }
    }

    s.on(s.stage, 'pointerdown', e => {
      if (s.blocked) return;
      const p = canvas.at(e);
      if (e.pointerType === 'mouse') {
        if (duo) return; // two people can't share one mouse
        Object.assign(mouse, p, { down: true });
        people[0].by = 'mouse';
        people[0].tapped = true;
        return;
      }
      showTouch();
      layout();
      const i = duo ? halves(canvas.width, canvas.height).findIndex(r => p.x < r.x + r.w && p.y < r.y + r.h) : 0;
      const person = people[Math.max(0, i)], r = area(Math.max(0, i));
      person.by = 'touch';
      const onButton = action && Math.hypot(p.x - person.buttonAt.x, p.y - person.buttonAt.y) < 62;
      if ((onButton || (action && person.move) || (aim && p.x > r.x + r.w * 0.55)) && !person.act) {
        person.act = { id: e.pointerId, from: p, x: 0, y: 0, moved: false };
        person.tapped = true;
        person.button.classList.add('down');
      } else if (!person.move) {
        person.move = { id: e.pointerId, from: { ...p }, x: 0, y: 0 };
        put(person.stick, p);
        person.stick.classList.add('down');
      } else return;
      s.stage.setPointerCapture(e.pointerId);
    });

    s.on(s.stage, 'pointermove', e => {
      const p = canvas.at(e);
      if (e.pointerType === 'mouse') {
        Object.assign(mouse, p);
        if (!duo && !firing()) people[0].by = 'mouse';
        return;
      }
      for (const { move, act, stick } of people) {
        if (move?.id === e.pointerId) {
          let dx = (p.x - move.from.x) / REACH, dy = (p.y - move.from.y) / REACH;
          const far = Math.hypot(dx, dy);
          if (far > 1) { // the joystick follows the thumb, so turning back is quick
            dx /= far; dy /= far;
            move.from.x = p.x - dx * REACH;
            move.from.y = p.y - dy * REACH;
            put(stick, move.from);
          }
          move.x = dx; move.y = dy;
          stick.firstChild.style.transform = `translate(${dx * 30}px, ${dy * 30}px)`;
        } else if (act?.id === e.pointerId) {
          act.x = p.x - act.from.x;
          act.y = p.y - act.from.y;
          act.moved ||= Math.hypot(act.x, act.y) > 16;
        }
      }
    });
    for (const type of ['pointerup', 'pointercancel']) {
      s.on(window, type, e => {
        if (e.pointerType === 'mouse') { mouse.down = false; return; }
        for (const person of people) {
          if (person.move?.id === e.pointerId) {
            person.move = null;
            person.stick.classList.remove('down');
            person.stick.firstChild.style.transform = '';
            put(person.stick, person.home);
          } else if (person.act?.id === e.pointerId) {
            person.act = null;
            person.button.classList.remove('down');
          }
        }
      });
    }
    if (window.matchMedia?.('(pointer: coarse)').matches) showTouch();

    return {
      mouse,
      get touch() { return shown; },
      /** The middle of player i's round button, or null without a touch screen. */
      button(i) {
        layout();
        return shown && action ? people[i].buttonAt : null;
      },
      read(i) {
        const person = people[i], sets = duo ? [KEYS[i]] : KEYS;
        const held = name => sets.some(k => keys.has(k[name]));
        let x = held('right') - held('left'), y = held('down') - held('up');
        if (person.move && Math.hypot(person.move.x, person.move.y) > 0.2) ({ x, y } = person.move);
        else if (x && y) { x *= Math.SQRT1_2; y *= Math.SQRT1_2; }
        const { act } = person;
        const fire = sets.some(k => k.fire.some(code => keys.has(code))) || mouse.down || Boolean(act) || person.tapped;
        person.tapped = false;
        return {
          x, y, fire, by: person.by,
          toward: x || y ? Math.atan2(y, x) : null,
          power: Math.min(1, Math.hypot(x, y) * 1.2),
          aim: aim && act?.moved ? Math.atan2(act.y, act.x) : null
        };
      }
    };
  }

  /**
   * A camera that follows somebody. Everyone sees about the same amount of the world,
   * whatever the shape of their screen. `span` is roughly how much, in world units.
   * It goes a little past the edges, so the clock, the scores and the joystick never cover you.
   */
  function camera(canvas, world, span, input) {
    let at = null, last = 0;
    return function look(focus, rect, paint) {
      const { ctx } = canvas;
      const r = rect || { x: 0, y: 0, w: canvas.width, h: canvas.height };
      const scale = Math.max(Math.sqrt(r.w * r.h) / span, 0.5, r.w / world.w, r.h / world.h);
      const now = performance.now(), pull = at ? 1 - Math.exp(-(now - last) / 110) : 1;
      last = now;
      // Look a little ahead, in the direction it is moving.
      const want = { x: focus.x + (focus.vx || 0) * 0.28, y: focus.y + (focus.vy || 0) * 0.28 };
      at = at ? { x: at.x + (want.x - at.x) * pull, y: at.y + (want.y - at.y) * pull } : want;
      const seenW = r.w / scale, seenH = r.h / scale;
      const side = Math.min(150, r.w * 0.2) / scale, top = Math.min(84, r.h * 0.2) / scale, bottom = Math.min(input.touch ? 150 : 66, r.h * (input.touch ? 0.4 : 0.2)) / scale;
      at.x = clamp(at.x, seenW / 2 - side, world.w - seenW / 2 + side);
      at.y = clamp(at.y, seenH / 2 - top, world.h - seenH / 2 + bottom);
      const { x: cx, y: cy } = at;
      ctx.save();
      ctx.beginPath();
      ctx.rect(r.x, r.y, r.w, r.h);
      ctx.clip();
      ctx.save();
      ctx.translate(r.x + r.w / 2, r.y + r.h / 2);
      ctx.scale(scale, scale);
      ctx.translate(-cx, -cy);
      paint(ctx);
      ctx.restore();
      const view = {
        rect: r, scale,
        toWorld: p => ({ x: (p.x - r.x - r.w / 2) / scale + cx, y: (p.y - r.y - r.h / 2) / scale + cy }),
        toScreen: p => ({ x: (p.x - cx) * scale + r.x + r.w / 2, y: (p.y - cy) * scale + r.y + r.h / 2 }),
        /** An arrow at the edge of the screen, pointing at something you can't see. */
        arrow(target, color, big = 1) {
          const p = view.toScreen(target);
          if (p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) return;
          const mx = r.x + r.w / 2, my = r.y + r.h / 2, dx = p.x - mx, dy = p.y - my, edge = 22;
          const k = Math.min((r.w / 2 - edge) / Math.abs(dx || 1), (r.h / 2 - edge) / Math.abs(dy || 1));
          ctx.save();
          ctx.translate(mx + dx * k, my + dy * k);
          ctx.rotate(Math.atan2(dy, dx));
          ctx.scale(big, big);
          ctx.beginPath();
          ctx.moveTo(14, 0); ctx.lineTo(-9, -11); ctx.lineTo(-4, 0); ctx.lineTo(-9, 11);
          ctx.closePath();
          ctx.lineWidth = 5;
          ctx.lineJoin = 'round';
          ctx.strokeStyle = 'rgba(0, 0, 0, .55)';
          ctx.stroke();
          ctx.fillStyle = color;
          ctx.fill();
          ctx.restore();
        }
      };
      view.done = () => ctx.restore();
      return view;
    };
  }

  /** 3, 2, 1, Go. Call the result in step(): it returns false until the round begins. It stays clear of `me`. */
  function countIn(s, me, world) {
    const spot = s.match.mode === 'duo' ? ' mid' : me.y < world.h / 2 ? ' low' : '';
    const el = Hub.h('div', { class: `count${spot}` });
    s.stage.append(el);
    let left = 2.4;
    return dt => {
      if (left <= 0) return true;
      left -= dt;
      const text = left > 0 ? String(Math.ceil(left / 0.8)) : 'Go!';
      if (el.textContent !== text) el.textContent = text;
      if (left <= 0) s.later(0.6, () => el.remove());
      return left <= 0;
    };
  }

  /** Push a circle out of walls and back inside the world. Returns the direction it was pushed, or null. */
  function collide(o, radius, world) {
    let nx = 0, ny = 0;
    for (const [x, y, w, h] of world.walls) {
      const px = clamp(o.x, x, x + w), py = clamp(o.y, y, y + h);
      let dx = o.x - px, dy = o.y - py, d = Math.hypot(dx, dy);
      if (d >= radius) continue;
      let depth = radius - d;
      if (d === 0) { // its centre is inside: leave by the nearest side
        const sides = [[o.x - x, -1, 0], [x + w - o.x, 1, 0], [o.y - y, 0, -1], [y + h - o.y, 0, 1]];
        const [near, sx, sy] = sides.reduce((a, b) => (b[0] < a[0] ? b : a));
        dx = sx; dy = sy; d = 1;
        depth = near + radius;
      }
      o.x += dx / d * depth;
      o.y += dy / d * depth;
      nx += dx / d;
      ny += dy / d;
    }
    const x = clamp(o.x, radius, world.w - radius), y = clamp(o.y, radius, world.h - radius);
    nx += Math.sign(x - o.x);
    ny += Math.sign(y - o.y);
    o.x = x;
    o.y = y;
    const size = Math.hypot(nx, ny);
    return size ? { x: nx / size, y: ny / size } : null;
  }

  /** Is the straight line free of walls, with `gap` to spare on both sides? */
  function clear(ax, ay, bx, by, walls, gap = 0) {
    const dx = bx - ax, dy = by - ay;
    return walls.every(([x, y, w, h]) => {
      let from = 0, to = 1;
      for (const [start, move, low, high] of [[ax, dx, x - gap, x + w + gap], [ay, dy, y - gap, y + h + gap]]) {
        if (Math.abs(move) < 1e-9) {
          if (start <= low || start >= high) return true;
          continue;
        }
        const a = (low - start) / move, b = (high - start) / move;
        from = Math.max(from, Math.min(a, b));
        to = Math.min(to, Math.max(a, b));
        if (from >= to) return true;
      }
      return false;
    });
  }

  /** Finds the way around walls. toward(...) gives the angle to go in next. */
  function pathfinder(world, radius, cell = 40) {
    const cols = Math.ceil(world.w / cell), rows = Math.ceil(world.h / cell);
    const centre = i => ({ x: (i % cols + 0.5) * cell, y: (Math.floor(i / cols) + 0.5) * cell });
    const open = Array.from({ length: cols * rows }, (_, i) => {
      const p = centre(i);
      return world.walls.every(([x, y, w, h]) =>
        Math.hypot(p.x - clamp(p.x, x, x + w), p.y - clamp(p.y, y, y + h)) >= radius);
    });
    const cellAt = (x, y) => clamp(Math.floor(y / cell), 0, rows - 1) * cols + clamp(Math.floor(x / cell), 0, cols - 1);
    const saved = new Map();

    function stepsTo(target) {
      let steps = saved.get(target);
      if (steps) return steps;
      if (saved.size > 60) saved.clear();
      steps = new Int16Array(cols * rows).fill(-1);
      steps[target] = 0;
      const queue = [target];
      for (let q = 0; q < queue.length; q++) {
        const i = queue[q], c = i % cols;
        for (const n of [i - cols, i + cols, c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1]) {
          if (n < 0 || n >= steps.length || steps[n] >= 0 || !open[n]) continue;
          steps[n] = steps[i] + 1;
          queue.push(n);
        }
      }
      saved.set(target, steps);
      return steps;
    }

    return {
      open: (x, y) => open[cellAt(x, y)],
      toward(x, y, tx, ty) {
        if (clear(x, y, tx, ty, world.walls, radius * 0.9)) return Math.atan2(ty - y, tx - x);
        const steps = stepsTo(cellAt(tx, ty));
        const here = cellAt(x, y), c = here % cols, r = Math.floor(here / cols);
        let best = null, fewest = Infinity;
        // Look a few cells ahead and head for the furthest one in plain sight.
        for (let dr = -3; dr <= 3; dr++) {
          for (let dc = -3; dc <= 3; dc++) {
            if (c + dc < 0 || c + dc >= cols || r + dr < 0 || r + dr >= rows) continue;
            const i = here + dr * cols + dc;
            if (steps[i] < 0 || steps[i] >= fewest) continue;
            const p = centre(i);
            if (Math.abs(dr) + Math.abs(dc) > 1 && !clear(x, y, p.x, p.y, world.walls, radius * 0.9)) continue;
            fewest = steps[i];
            best = p;
          }
        }
        return best ? Math.atan2(best.y - y, best.x - x) : Math.atan2(ty - y, tx - x);
      }
    };
  }

  /**
   * Car physics. `input` is { toward, power }: the way to go and how hard. Without `toward`
   * it is { x, y } as a steering wheel and pedals, which computer drivers use to back out of corners.
   * `spec` has max, accel, turn, grip and radius. Returns the wall it hit, if any.
   */
  function drive(car, input, spec, dt, world) {
    const cos = Math.cos(car.a), sin = Math.sin(car.a);
    let ahead = car.vx * cos + car.vy * sin;
    let sideways = -car.vx * sin + car.vy * cos;
    let gas, turn;
    if (input.toward === null || input.toward === undefined) {
      gas = -input.y;
      turn = input.x;
    } else {
      const off = turnTo(input.toward, car.a), wide = Math.abs(off);
      gas = input.power * (wide > 1.7 ? 0.15 : wide > 0.8 ? 0.5 : 1); // turn first, then go
      turn = clamp(off * 6, -1, 1);
      if (wide > 1.7 && ahead > 0) ahead -= ahead * 4 * dt; // brake hard to turn around
    }
    const max = spec.max * (car.boost > 0 ? 1.55 : 1);
    ahead -= ahead * (Math.abs(gas) > 0.05 ? 0.35 : 1.4) * dt;
    if (gas < 0) ahead += gas * spec.accel * 0.7 * dt;
    else if (ahead < max) ahead = Math.min(max, ahead + gas * spec.accel * (ahead < 0 ? 2.5 : 1) * dt);
    if (ahead > max) ahead += (max - ahead) * Math.min(1, dt * 5); // slows down after a boost
    ahead = Math.max(ahead, -spec.max * 0.45);
    sideways *= Math.exp(-spec.grip * dt);
    const grip = input.toward != null ? 1 : Math.min(1, 0.25 + Math.abs(ahead) / 170) * (Math.abs(gas) > 0.05 || Math.abs(ahead) > 25 ? 1 : 0);
    car.a += turn * spec.turn * grip * (ahead < -5 && input.toward == null ? -1 : 1) * dt;

    const c = Math.cos(car.a), n = Math.sin(car.a);
    car.vx = ahead * c - sideways * n;
    car.vy = ahead * n + sideways * c;
    car.x += car.vx * dt;
    car.y += car.vy * dt;
    const wall = collide(car, spec.radius, world);
    if (wall) {
      const into = car.vx * wall.x + car.vy * wall.y;
      if (into < 0) {
        car.vx -= wall.x * into * 1.35;
        car.vy -= wall.y * into * 1.35;
      }
    }
    return wall;
  }

  /** Computer drivers get wedged in corners. This backs them out. Returns true while it does. */
  function unstick(car, dt) {
    if (car.reversing > 0) {
      car.reversing -= dt;
      return true;
    }
    car.slow = Math.hypot(car.vx, car.vy) < 35 ? (car.slow || 0) + dt : 0;
    if (car.slow > 0.7) {
      car.slow = 0;
      car.reversing = 0.7;
      car.reverseTurn = Math.random() < 0.5 ? -1 : 1;
    }
    return false;
  }

  /** Remember what an online player sent, and move them there smoothly. */
  function heard(o, [x, y, a, vx = 0, vy = 0]) {
    o.net = { x, y, a: a / 100, vx, vy, age: 0 };
    if (!o.placed || Math.hypot(o.x - x, o.y - y) > 250) Object.assign(o, { x, y, a: a / 100, placed: true });
  }
  function glide(o, dt) {
    if (!o.net) return;
    o.net.age = Math.min(o.net.age + dt, 0.3); // don't guess too far ahead
    const pull = Math.min(1, dt * 14);
    o.x += (o.net.x + o.net.vx * o.net.age - o.x) * pull;
    o.y += (o.net.y + o.net.vy * o.net.age - o.y) * pull;
    o.a += turnTo(o.net.a, o.a) * pull;
    o.vx = o.net.vx;
    o.vy = o.net.vy;
  }
  /** What heard() understands, as whole numbers to keep messages short. */
  const place = o => [Math.round(o.x), Math.round(o.y), Math.round(o.a * 100), Math.round(o.vx || 0), Math.round(o.vy || 0)];

  /** Calls fn about `perSecond` times a second. Use it to send positions. */
  function every(perSecond, fn) {
    let owed = 0;
    return dt => {
      owed += dt;
      if (owed < 1 / perSecond) return;
      owed %= 1 / perSecond;
      fn();
    };
  }

  /** Little bits that fly off when something breaks, rings, and words that float up. */
  function sparks() {
    const bits = [], rings = [], words = [];
    const age = (list, dt) => { for (let i = list.length - 1; i >= 0; i--) if ((list[i].life -= dt) <= 0) list.splice(i, 1); };
    return {
      burst(x, y, color, count = 14, speed = 220) {
        for (let i = 0; i < count; i++) {
          const a = Math.random() * TAU, v = speed * (0.3 + Math.random() * 0.7);
          bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.35 + Math.random() * 0.3, size: 3 + Math.random() * 5, color });
        }
        if (count > 12) rings.push({ x, y, color, life: 0.35 });
      },
      say(x, y, text, color = '#ffffff') { words.push({ x, y, text, color, life: 1 }); },
      step(dt) {
        for (const b of bits) { b.x += b.vx * dt; b.y += b.vy * dt; b.vx *= 1 - 3 * dt; b.vy *= 1 - 3 * dt; }
        for (const w of words) w.y -= 45 * dt;
        age(bits, dt); age(rings, dt); age(words, dt);
      },
      draw(ctx) {
        for (const b of bits) { ctx.fillStyle = b.color; disc(ctx, b.x, b.y, b.size * Math.min(1, b.life * 4)); }
        for (const o of rings) {
          ctx.globalAlpha = o.life / 0.35;
          ctx.strokeStyle = o.color;
          ctx.lineWidth = 8;
          ctx.beginPath();
          ctx.arc(o.x, o.y, 20 + (0.35 - o.life) * 190, 0, TAU);
          ctx.stroke();
        }
        for (const w of words) { ctx.globalAlpha = Math.min(1, w.life * 2); label(ctx, w.text, w.x, w.y, w.color, 28); }
        ctx.globalAlpha = 1;
      }
    };
  }

  // ---- Drawing ----

  function disc(ctx, x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }

  /** A filled box with round corners. */
  function box(ctx, x, y, w, h, r, color) {
    if (color) ctx.fillStyle = color;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); // older browsers get square corners
    else ctx.rect(x, y, w, h);
    ctx.fill();
  }

  /** Words you can read on any background. */
  function label(ctx, text, x, y, color = '#ffffff', size = 20, align = 'center') {
    ctx.font = `800 ${size}px Figtree, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = size / 4;
    ctx.strokeStyle = 'rgba(0, 0, 0, .6)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function bar(ctx, x, y, w, h, part, color) {
    box(ctx, x - 2, y - 2, w + 4, h + 4, h / 2 + 2, 'rgba(0, 0, 0, .55)');
    if (part > 0) box(ctx, x, y, Math.max(h, w * clamp(part, 0, 1)), h, h / 2, color);
  }

  /** A bouncing arrow over your own player, so you can find yourself at the start. */
  function hereYouAre(ctx, x, y, color, time) {
    const up = y - Math.abs(Math.sin(time * 5)) * 12;
    ctx.beginPath();
    ctx.moveTo(x, up); ctx.lineTo(x - 17, up - 24); ctx.lineTo(x + 17, up - 24);
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 7;
    ctx.strokeStyle = 'rgba(0, 0, 0, .6)';
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fill();
  }

  return {
    controls, camera, countIn, halves, collide, clear, pathfinder, drive, unstick, heard, glide, place, every,
    sparks, disc, box, label, bar, hereYouAre, turnTo
  };
})();

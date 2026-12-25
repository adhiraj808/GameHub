/* Kart Clash: pick up items, hit other karts, most hits when the clock stops wins.

   Each device drives its own kart and decides when it is hit, then tells everyone. */
(() => {
  const LENGTH = 100;   // seconds in a match
  const KART = { max: 370, accel: 620, turn: 5.4, grip: 5, radius: 23 };
  const ROCKET = { speed: 650, life: 2, size: 8, bounces: 2 };
  const SPIN = 1.1, SAFE = 2.4, BOX_WAIT = 6;
  const ITEMS = {
    rocket: { name: 'Rocket', color: '#ff7d6e' },
    mine: { name: 'Mine', color: '#ffffff' },
    boost: { name: 'Boost', color: '#ffcf33' },
    shield: { name: 'Shield', color: '#5fdcf0' }
  };
  const WORLD = {
    w: 1600, h: 1000,
    walls: [
      [360, 260, 180, 60], [1060, 260, 180, 60], [360, 680, 180, 60], [1060, 680, 180, 60],
      [770, 420, 60, 160], [180, 470, 90, 60], [1330, 470, 90, 60], [770, 120, 60, 110], [770, 770, 60, 110]
    ]
  };
  const BOXES = [[800, 325], [800, 675], [600, 500], [1000, 500], [240, 200], [1360, 200], [240, 800], [1360, 800]];
  // aim: how far off its shots can be. wait: seconds it holds an item before using it.
  const LEVELS = {
    easy: { speed: 0.6, aim: 0.3, wait: 3.5 },
    medium: { speed: 0.85, aim: 0.18, wait: 1.6 },
    hard: { speed: 0.98, aim: 0.1, wait: 0.6 }
  };
  const BOTS = [['Biscuit', '#ff7d6e'], ['Turnip', '#8fe36b'], ['Pickle', '#5fdcf0'], ['Waffle', '#ff9f43'], ['Noodle', '#ff8fc4']];

  const { clamp } = Hub;
  const { controls, camera, countIn, halves, collide, clear, pathfinder, drive, unstick, heard, glide, place, every, sparks, disc, box, label, hereYouAre, turnTo } = Arena;

  function play(s) {
    const { match } = s;
    const rand = Hub.random(match.seed);
    const spin = Math.floor(rand() * 10) * (Math.PI / 5);
    const people = match.players.map((p, i) => ({ ...p, name: p.you && match.mode !== 'duo' ? 'You' : p.name, local: i }));
    const bots = match.mode === 'solo' ? BOTS : match.mode === 'duo' ? BOTS.slice(0, 2) : [];
    bots.forEach(([name, color], i) => people.push({ id: 101 + i, name, color, bot: LEVELS[match.level || 'medium'] }));

    const all = people.map((p, i) => {
      const a = (i / people.length) * Math.PI * 2 + spin;
      return {
        ...p, x: 800 + Math.cos(a) * 700, y: 500 + Math.sin(a) * 430, a: a + Math.PI, vx: 0, vy: 0,
        hits: 0, item: '', boost: 0, shield: 0, spin: 0, safe: 0, itemAge: 0, asked: 0, gone: false
      };
    });
    const byId = id => all.find(k => k.id === id);
    const me = all.find(k => k.you);
    const mine = all.filter(k => k.you || k.bot);
    const boxes = BOXES.map(([x, y]) => ({ x, y, back: 0 }));
    const rockets = [], mines = [], bits = sparks();
    const paths = pathfinder(WORLD, KART.radius + 6);
    const skids = [];
    let time = 0, made = 0;

    const canvas = s.fullCanvas(draw);
    const input = controls(s, canvas);
    const views = match.players.filter(p => p.you).map(() => camera(canvas, WORLD, 760, input));
    const ready = countIn(s, me, WORLD);
    const game = Hub.loop(1 / 60, step, draw);
    const send = every(20, () => s.tell({ k: 'at', p: place(me), b: me.boost > 0 ? 1 : 0, s: me.shield > 0 ? 1 : 0, i: me.item }));

    if (match.mode === 'duo') s.hint('Player 1: W A S D to drive, Space to use an item. Player 2: arrow keys, and Enter.', '');
    else s.hint('Press the way you want to go: W A S D or the arrow keys. Space uses your item.', '');

    // ---- Things that happen, on every device ----

    s.onMessage((from, d) => {
      const kart = byId(d.id ?? from);
      if (d.k === 'at') {
        if (kart.you) return;
        heard(kart, d.p);
        kart.boost = d.b ? 0.2 : 0;
        kart.shield = d.s ? 0.2 : 0;
        kart.item = d.i;
      } else if (d.k === 'box') takeBox(boxes[d.i], kart, d.item);
      else if (d.k === 'rocket') rockets.push({ ...d, vx: Math.cos(d.a) * ROCKET.speed, vy: Math.sin(d.a) * ROCKET.speed, life: ROCKET.life, bounces: ROCKET.bounces });
      else if (d.k === 'mine') mines.push({ ...d, age: 0 });
      else if (d.k === 'hit') hit(kart, byId(d.by), d.n, d.blocked);
    });
    s.onGone(id => { const k = byId(id); k.gone = true; });

    function takeBox(box, kart, item) {
      if (box.back > 0) return; // somebody else was first
      box.back = BOX_WAIT;
      if (kart.item) return;
      kart.item = item;
      kart.itemAge = 0;
    }

    function hit(kart, by, n, blocked) {
      for (const list of [rockets, mines]) {
        const i = list.findIndex(o => o.n === n);
        if (i >= 0) list.splice(i, 1);
      }
      bits.burst(kart.x, kart.y, blocked ? '#5fdcf0' : kart.color, 20, 280);
      if (blocked) { kart.shield = 0; bits.say(kart.x, kart.y - 40, 'Blocked', '#5fdcf0'); return; }
      kart.spin = SPIN;
      kart.safe = SAFE;
      kart.item = '';
      kart.boost = 0;
      if (by && by !== kart) {
        by.hits++;
        if (by === me) s.score(me.hits);
        if (by.you) bits.say(by.x, by.y - 40, '+1', '#ffcf33');
        if (kart.you) bits.say(kart.x, kart.y - 40, `Hit by ${by.name}`, '#ff9a8a');
        showInfo();
      }
    }

    /** Called on the device that owns the kart. */
    function struck(kart, by, n = '') {
      if (kart.safe > 0 || kart.struck > 0) return;
      kart.struck = 0.5; // online, the answer takes a moment to come back
      s.emit({ k: 'hit', id: kart.id, by, n, blocked: kart.shield > 0 });
    }

    function useItem(kart) {
      const { item } = kart;
      if (!item || kart.spin > 0) return;
      kart.item = '';
      const n = `${kart.id}-${++made}`;
      const out = item === 'mine' ? -38 : 38;
      const at = { id: kart.id, n, x: Math.round(kart.x + Math.cos(kart.a) * out), y: Math.round(kart.y + Math.sin(kart.a) * out) };
      if (item === 'rocket') s.emit({ k: 'rocket', ...at, a: kart.a });
      if (item === 'mine') s.emit({ k: 'mine', ...at });
      if (item === 'boost') kart.boost = 1.3;
      if (item === 'shield') kart.shield = 7;
    }

    // ---- Driving ----

    function botDrive(k, dt) {
      if ((k.think = (k.think ?? Math.random() * 0.4) - dt) <= 0) {
        k.think = 0.3;
        const near = list => list.reduce((a, b) => (!a || Math.hypot(b.x - k.x, b.y - k.y) < Math.hypot(a.x - k.x, a.y - k.y) ? b : a), null);
        k.foe = near(all.filter(o => o !== k && !o.gone && o.safe <= 0));
        k.goal = k.item && k.item !== 'shield' && k.item !== 'mine' && k.foe ? k.foe : near(boxes.filter(b => !b.back)) || k.foe;
      }
      const { foe } = k;
      const away = foe ? Math.hypot(foe.x - k.x, foe.y - k.y) : Infinity;
      if (k.item && k.itemAge > k.bot.wait) {
        const angle = foe && Math.atan2(foe.y - k.y, foe.x - k.x);
        const ahead = foe && Math.abs(turnTo(angle, k.a)) < k.bot.aim;
        if (k.item === 'shield' && k.itemAge > k.bot.wait + 1) useItem(k);
        else if (k.item === 'mine' && ((away < 260 && Math.abs(turnTo(angle, k.a)) > 2) || k.itemAge > 5)) useItem(k);
        else if (ahead && k.item === 'rocket' && away < 620 && clear(k.x, k.y, foe.x, foe.y, WORLD.walls, 10)) useItem(k);
        else if (ahead && k.item === 'boost' && away < 380) useItem(k);
      }
      if (unstick(k, dt)) return { x: k.reverseTurn, y: 1, toward: null };
      const goal = k.goal || { x: 800, y: 325 };
      return { toward: paths.toward(k.x, k.y, goal.x, goal.y), power: 1 };
    }

    function step(dt) {
      if (!ready(dt)) return;
      time += dt;
      for (const k of all) {
        for (const timer of ['boost', 'shield', 'spin', 'safe', 'asked', 'struck']) k[timer] = Math.max(0, (k[timer] || 0) - dt);
        k.itemAge += dt;
        if (k.gone) continue;
        if (!mine.includes(k)) { glide(k, dt); continue; }

        const c = k.bot ? botDrive(k, dt) : input.read(match.mode === 'duo' ? k.local : 0);
        if (c.fire) useItem(k);
        const spec = k.bot ? { ...KART, max: KART.max * k.bot.speed } : KART;
        drive(k, k.spin > 0 ? { x: 0, y: 0, toward: null } : c, spec, dt, WORLD);
        if (k.spin > 0) { k.vx *= 1 - 2.5 * dt; k.vy *= 1 - 2.5 * dt; }

        for (const o of all) {
          if (o === k || o.gone) continue;
          const dx = k.x - o.x, dy = k.y - o.y, d = Math.hypot(dx, dy) || 1;
          if (d >= KART.radius * 2) continue;
          const push = (KART.radius * 2 - d) / 2;
          k.x += dx / d * push;
          k.y += dy / d * push;
          const closing = ((k.vx - o.vx) * dx + (k.vy - o.vy) * dy) / d;
          if (closing < 0) { k.vx -= dx / d * closing * 0.6; k.vy -= dy / d * closing * 0.6; }
          if (o.boost > 0 && !(k.boost > 0)) struck(k, o.id);
        }
        collide(k, KART.radius, WORLD);

        boxes.forEach((b, i) => {
          if (b.back > 0 || k.item || k.asked || Math.hypot(b.x - k.x, b.y - k.y) > 40) return;
          k.asked = 0.4;
          const names = Object.keys(ITEMS);
          s.emit({ k: 'box', i, id: k.id, item: ['rocket', ...names][Math.floor(Math.random() * 5)] });
        });
        for (const r of [...rockets]) {
          if ((r.id !== k.id || r.life < ROCKET.life - 0.35) && Math.hypot(r.x - k.x, r.y - k.y) < KART.radius + ROCKET.size) struck(k, r.id, r.n);
        }
        for (const m of [...mines]) if (m.age > 0.7 && Math.hypot(m.x - k.x, m.y - k.y) < KART.radius + 14) struck(k, m.id, m.n);
      }

      for (const b of boxes) b.back = Math.max(0, b.back - dt);
      for (const m of mines) m.age += dt;
      while (mines.length > 24) mines.shift();
      for (let i = rockets.length - 1; i >= 0; i--) if (!fly(rockets[i], dt)) rockets.splice(i, 1);
      for (const k of all) { // tyre marks when sliding
        const slide = Math.abs(-k.vx * Math.sin(k.a) + k.vy * Math.cos(k.a));
        if (slide > 95 && !k.gone) skids.push({ x: k.x, y: k.y, a: k.a, life: 2.5 });
      }
      for (const m of skids) m.life -= dt;
      while (skids.length > 260 || skids[0]?.life <= 0) skids.shift();
      bits.step(dt);
      send(dt);
      showInfo();
      if (time >= LENGTH) finish();
    }

    /** Move a rocket, bouncing off walls. Returns false when it is spent. */
    function fly(r, dt) {
      const blocked = (x, y) => x < 0 || y < 0 || x > WORLD.w || y > WORLD.h
        || WORLD.walls.some(([wx, wy, w, h]) => x > wx && x < wx + w && y > wy && y < wy + h);
      const x = r.x + r.vx * dt, y = r.y + r.vy * dt;
      if (blocked(x, y)) {
        if (!r.bounces--) { bits.burst(r.x, r.y, '#ffcf33', 8); return false; }
        if (blocked(x, r.y)) r.vx *= -1;
        if (blocked(r.x, y)) r.vy *= -1;
      } else {
        r.x = x;
        r.y = y;
      }
      return (r.life -= dt) > 0;
    }

    function finish() {
      if (match.mode === 'online') { s.out(me.hits); game.stop(); return; }
      const order = [...all].sort((a, b) => b.hits - a.hits);
      const top = order.filter(k => k.hits === order[0].hits);
      const title = top.length > 1 ? 'Draw' : top[0].you && match.mode === 'solo' ? 'You win' : `${top[0].name} wins`;
      s.finish({ title, text: order.slice(0, 4).map(k => `${k.name} ${k.hits}`).join(', ') });
    }

    function showInfo() {
      const left = Math.max(0, Math.ceil(LENGTH - time));
      s.clock(`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`);
      s.board(all.map(k => ({ name: k.name, color: k.color, score: k.hits, you: k.you })));
    }

    // ---- Drawing ----

    function draw() {
      canvas.ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (match.mode === 'duo') {
        const rects = halves(canvas.width, canvas.height);
        rects.forEach((rect, i) => scene(all[i], i, rect));
        canvas.ctx.fillStyle = '#ffffff';
        if (rects[1].x) canvas.ctx.fillRect(rects[1].x - 2, 0, 4, canvas.height);
        else canvas.ctx.fillRect(0, rects[1].y - 2, canvas.width, 4);
      } else scene(me, 0);
    }

    function scene(self, i, rect) {
      const { ctx } = canvas;
      const view = views[i](self, rect, () => {
        drawTrack(ctx, WORLD, boxes, time);
        for (const m of skids) {
          ctx.save();
          ctx.translate(m.x, m.y);
          ctx.rotate(m.a);
          ctx.fillStyle = `rgba(0, 0, 0, ${0.1 * m.life})`;
          ctx.fillRect(-18, -16, 9, 7);
          ctx.fillRect(-18, 9, 9, 7);
          ctx.restore();
        }
        for (const m of mines) drawMine(ctx, m, time);
        for (const r of rockets) drawRocket(ctx, r);
        for (const k of all) if (!k.gone) drawKart(ctx, k, time);
        for (const k of all) if (!k.gone && k !== self) label(ctx, k.name, k.x, k.y - 42, '#ffffff', 18);
        if (time < 2.5) hereYouAre(ctx, self.x, self.y - 42, self.color, performance.now() / 1000);
        bits.draw(ctx);
      });
      for (const k of all) if (k !== self && !k.gone) view.arrow(k, k.color, 0.8);
      drawSlot(ctx, self, view.rect, input.button(i), i);
      view.done();
    }

    /** What you are carrying: on the round button with touch, otherwise at the bottom. */
    function drawSlot(ctx, k, r, button, i) {
      if (button) {
        ctx.fillStyle = 'rgba(10, 6, 34, .6)';
        disc(ctx, button.x, button.y, 40);
        if (k.item) drawItem(ctx, k.item, button.x, button.y, 1.5);
        else label(ctx, '?', button.x, button.y, 'rgba(255, 255, 255, .5)', 30);
        return;
      }
      const w = 236, x = r.x + r.w / 2 - w / 2, y = r.y + r.h - 62;
      box(ctx, x, y, w, 52, 8, 'rgba(10, 6, 34, .7)');
      if (!k.item) return label(ctx, 'Drive over a ? box', x + w / 2, y + 27, 'rgba(255, 255, 255, .75)', 17);
      drawItem(ctx, k.item, x + 30, y + 26, 1.1);
      label(ctx, ITEMS[k.item].name, x + 56, y + 27, '#ffffff', 20, 'left');
      const key = match.mode === 'duo' && i === 1 ? 'Enter' : 'Space';
      box(ctx, x + w - 78, y + 11, 66, 30, 5, '#ffffff');
      ctx.fillStyle = '#1b1642';
      ctx.font = '800 16px Figtree, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(key, x + w - 45, y + 27);
    }

    showInfo();
    game.start();
    return { start: game.start, stop: game.stop };
  }

  function drawTrack(ctx, world, boxes, time) {
    ctx.fillStyle = '#35217a';
    ctx.fillRect(0, 0, world.w, world.h);
    ctx.fillStyle = '#3b2685';
    for (let x = 0; x < world.w; x += 100) for (let y = (x / 100) % 2 * 100; y < world.h; y += 200) ctx.fillRect(x, y, 100, 100);
    ctx.strokeStyle = 'rgba(255, 255, 255, .1)';
    ctx.lineWidth = 14;
    ctx.beginPath(); ctx.arc(world.w / 2, world.h / 2, world.h * 0.3, 0, Math.PI * 2); ctx.stroke();
    // A striped kerb around the edge, so you can see where the arena ends.
    for (let i = 0; i < world.w; i += 40) { ctx.fillStyle = (i / 40) % 2 ? '#ffffff' : '#ff5c8a'; ctx.fillRect(i, 0, 40, 9); ctx.fillRect(i, world.h - 9, 40, 9); }
    for (let i = 0; i < world.h; i += 40) { ctx.fillStyle = (i / 40) % 2 ? '#ffffff' : '#ff5c8a'; ctx.fillRect(0, i, 9, 40); ctx.fillRect(world.w - 9, i, 9, 40); }
    for (const [x, y, w, h] of world.walls) { // rows of stacked tyres
      box(ctx, x + 4, y + 12, w, h, 14, 'rgba(0, 0, 0, .35)');
      box(ctx, x, y, w, h, 14, '#d63f74');
      const across = Math.round(w / 30), down = Math.round(h / 30), sx = w / across, sy = h / down;
      for (let c = 0; c < across; c++) {
        for (let q = 0; q < down; q++) {
          ctx.fillStyle = (c + q) % 2 ? '#ffffff' : '#ff7fa8';
          disc(ctx, x + (c + 0.5) * sx, y + (q + 0.5) * sy, 13);
          ctx.fillStyle = '#7d1f45';
          disc(ctx, x + (c + 0.5) * sx, y + (q + 0.5) * sy, 6);
        }
      }
    }
    for (const b of boxes) {
      if (b.back > 0) continue;
      const lift = Math.sin(time * 4 + b.x) * 4;
      ctx.fillStyle = 'rgba(0, 0, 0, .3)';
      ctx.beginPath(); ctx.ellipse(b.x, b.y + 24, 18 - lift, 6, 0, 0, Math.PI * 2); ctx.fill();
      box(ctx, b.x - 21, b.y - 21 + lift, 42, 42, 9, '#b98600');
      box(ctx, b.x - 21, b.y - 23 + lift, 42, 40, 9, '#ffcf33');
      ctx.fillStyle = '#35217a';
      ctx.font = '28px Bungee, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', b.x, b.y - 1 + lift);
    }
  }

  function drawKart(ctx, k, time) {
    if (k.safe > 0 && k.spin <= 0 && Math.floor(time * 12) % 2) return; // blinks while it can't be hit
    ctx.save();
    ctx.translate(k.x, k.y);
    ctx.fillStyle = 'rgba(0, 0, 0, .3)';
    ctx.beginPath(); ctx.ellipse(4, 8, 30, 24, 0, 0, Math.PI * 2); ctx.fill();
    ctx.rotate(k.a + (k.spin > 0 ? k.spin * 12 : 0));
    if (k.boost > 0) {
      ctx.fillStyle = '#ff9f43';
      ctx.beginPath(); ctx.moveTo(-26, -11); ctx.lineTo(-56 - Math.random() * 16, 0); ctx.lineTo(-26, 11); ctx.fill();
      ctx.fillStyle = '#fff3b0';
      ctx.beginPath(); ctx.moveTo(-26, -5); ctx.lineTo(-42 - Math.random() * 8, 0); ctx.lineTo(-26, 5); ctx.fill();
    }
    for (const [x, y] of [[-25, -24], [9, -23], [-25, 14], [9, 13]]) box(ctx, x, y, 17, 10, 4, '#150b33');
    box(ctx, -28, -17, 9, 34, 3, '#150b33');            // rear wing
    box(ctx, -23, -14, 42, 28, 9, k.color);
    box(ctx, 14, -9, 17, 18, 7, k.color);
    box(ctx, 18, -3, 13, 6, 3, 'rgba(255, 255, 255, .75)');
    box(ctx, -17, -11, 25, 22, 8, 'rgba(0, 0, 0, .35)');
    ctx.fillStyle = '#ffffff';
    disc(ctx, -4, 0, 10);
    box(ctx, -1, -7, 6, 14, 3, '#1b1642');               // visor
    ctx.restore();
    if (k.shield > 0) {
      ctx.fillStyle = 'rgba(95, 220, 240, .2)';
      disc(ctx, k.x, k.y, 38);
      ctx.strokeStyle = '#5fdcf0';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(k.x, k.y, 38, 0, Math.PI * 2); ctx.stroke();
    }
  }

  function drawRocket(ctx, r) {
    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.rotate(Math.atan2(r.vy, r.vx));
    ctx.fillStyle = '#ffcf33';
    ctx.beginPath(); ctx.moveTo(-13, -5); ctx.lineTo(-26 - Math.random() * 8, 0); ctx.lineTo(-13, 5); ctx.fill();
    box(ctx, -14, -10, 9, 20, 2, '#b3202a');
    box(ctx, -13, -6, 22, 12, 4, '#ffffff');
    ctx.fillStyle = '#ff5c4d';
    ctx.beginPath(); ctx.moveTo(7, -6); ctx.lineTo(18, 0); ctx.lineTo(7, 6); ctx.fill();
    ctx.restore();
  }

  function drawMine(ctx, m, time) {
    ctx.save();
    ctx.translate(m.x, m.y);
    for (let i = 0; i < 4; i++) { ctx.rotate(Math.PI / 4); box(ctx, -19, -3, 38, 6, 3, '#d5cdf5'); }
    ctx.fillStyle = '#150b33';
    disc(ctx, 0, 0, 14);
    ctx.fillStyle = Math.floor(time * 4) % 2 ? '#ff4a3a' : '#7a1a12';
    disc(ctx, 0, 0, 6);
    ctx.restore();
  }

  function drawItem(ctx, item, x, y, big = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(big, big);
    if (item === 'rocket') drawRocket(ctx, { x: 0, y: 0, vx: 1, vy: -1 });
    else if (item === 'mine') { ctx.scale(0.85, 0.85); drawMine(ctx, { x: 0, y: 0 }, 0); }
    else if (item === 'boost') {
      ctx.fillStyle = ITEMS.boost.color;
      ctx.beginPath();
      ctx.moveTo(4, -15); ctx.lineTo(-10, 3); ctx.lineTo(-1, 3); ctx.lineTo(-4, 15); ctx.lineTo(10, -4); ctx.lineTo(1, -4);
      ctx.fill();
    } else {
      ctx.strokeStyle = ITEMS.shield.color;
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  Hub.register({
    id: 'karts',
    name: 'Kart Clash',
    about: 'Grab items and knock out the other karts. Up to 10 players online.',
    field: '#4a2a9c',
    tile: 'featured',
    help: {
      keys: [['W A S D or arrows', 'Drive that way'], ['Space', 'Use your item']],
      touch: [['Joystick', 'Drive that way'], ['Round button', 'Use your item']]
    },
    levels: { easy: 'Easy', medium: 'Medium', hard: 'Hard' },
    online: { max: 10, rule: 'score', seconds: LENGTH + 6, scoreWord: 'hits' },
    previewStart: 2,
    play,
    preview(ctx, w, h, t) {
      const world = { w: 800, h: 800 * h / w, walls: [[300, 215, 200, 60]] };
      const mid = { x: 400, y: world.h / 2 };
      ctx.scale(w / world.w, w / world.w);
      drawTrack(ctx, world, [{ x: 110, y: 90 }, { x: 690, y: world.h - 80 }, { x: 400, y: 345 }], t);
      const on = (turn, rx, ry) => {
        const at = a => ({ x: mid.x + Math.cos(a) * rx, y: mid.y + Math.sin(a) * ry });
        const p = at(turn), q = at(turn + 0.02);
        return { ...p, a: Math.atan2(q.y - p.y, q.x - p.x) };
      };
      const go = t * 0.9;
      drawMine(ctx, { x: 150, y: world.h - 110 }, t);
      const rocket = on(go + 0.38, 270, 190);
      drawRocket(ctx, { ...rocket, vx: Math.cos(rocket.a), vy: Math.sin(rocket.a) });
      [['#ffcf33', 0, 270, 190], ['#5fdcf0', 0.75, 270, 190], ['#ff7d6e', 2.4, 300, 215], ['#8fe36b', 4.2, 285, 200]]
        .forEach(([color, ahead, rx, ry], i) => drawKart(ctx, { ...on(go + ahead, rx, ry), color, boost: i === 2 ? 1 : 0, shield: i === 3 ? 1 : 0, spin: 0, safe: 0 }, t));
    }
  });
})();

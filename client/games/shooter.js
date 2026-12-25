/* Last Shot: everyone for themselves in a closing ring. The last one standing wins.

   Each device decides when its own player is hit, so nobody is hit by something
   that wasn't on their screen. Shots are drawn on every device. */
(() => {
  const RADIUS = 18, SPEED = 235, HEALTH = 8;
  const SHOT = { speed: 700, life: 0.95, wait: 0.3, size: 5 };
  const RING = { wait: 15, shrink: 75, from: 1240, to: 0 };  // seconds and units. It starts bigger than the arena.
  const WORLD = {
    w: 1600, h: 1000,
    walls: [
      [740, 440, 120, 120],
      [300, 220, 200, 40], [1100, 220, 200, 40], [300, 740, 200, 40], [1100, 740, 200, 40],
      [220, 420, 40, 160], [1340, 420, 40, 160],
      [560, 120, 40, 180], [1000, 120, 40, 180], [560, 700, 40, 180], [1000, 700, 40, 180],
      [520, 480, 120, 40], [960, 480, 120, 40]
    ]
  };
  const CRATES = [[400, 480], [1200, 480], [800, 200], [800, 800], [140, 140], [1460, 860]];
  const CRATE_WAIT = 14;
  // error: how badly the computer aims. wait: how long it takes to notice you. slow: gap between its shots.
  const LEVELS = {
    easy: { error: 0.36, wait: 1, speed: 0.72, slow: 3.2 },
    medium: { error: 0.26, wait: 0.7, speed: 0.84, slow: 2.4 },
    hard: { error: 0.17, wait: 0.4, speed: 0.95, slow: 1.7 }
  };
  const BOT_NAMES = ['Rust', 'Moss', 'Ember', 'Slate', 'Coral'];
  const BOT_COLORS = ['#ff9f43', '#8fe36b', '#ff7d6e', '#d3b2ff', '#5fdcf0'];

  const { clamp } = Hub;
  const { controls, camera, countIn, halves, collide, clear, pathfinder, heard, glide, place, every, sparks, disc, box, label, bar, hereYouAre, turnTo } = Arena;

  function spawnAt(i, count, spin) {
    const a = (i / count) * Math.PI * 2 + spin;
    return { x: 800 + Math.cos(a) * 700, y: 500 + Math.sin(a) * 440, a: a + Math.PI };
  }

  function play(s) {
    const { match } = s;
    const rand = Hub.random(match.seed);
    const spin = Math.floor(rand() * 10) * (Math.PI / 5);
    const ringAt = { x: 800 + (rand() - 0.5) * 500, y: 500 + (rand() - 0.5) * 240 };
    const people = match.players.map((p, i) => ({ ...p, name: p.you && match.mode !== 'duo' ? 'You' : p.name, local: p.you ? i : -1 }));
    if (match.mode === 'solo') {
      BOT_NAMES.forEach((name, i) => people.push({ id: 101 + i, name, color: BOT_COLORS[i], bot: LEVELS[match.level], local: -1 }));
    }
    const all = people.map((p, i) => ({
      ...p, ...spawnAt(i, people.length, spin), vx: 0, vy: 0, hp: HEALTH, alive: true, kills: 0,
      wait: 0, rapid: 0, burn: 0, flash: 0, seen: 0, strafe: 1, think: Math.random() * 0.3
    }));
    const me = all.find(p => p.you);
    const mine = all.filter(p => p.you || p.bot);   // moved and judged by this device
    const crates = CRATES.map(([x, y], i) => ({ x, y, kind: i % 2 ? 'rapid' : 'health', back: 0 }));
    const shots = [], bits = sparks();
    const paths = pathfinder(WORLD, RADIUS + 4);
    const duo = match.mode === 'duo';
    let time = 0, ending = 0, view = null, pain = 0;

    const canvas = s.fullCanvas(draw);
    const input = controls(s, canvas, { aim: true });
    const views = match.players.filter(p => p.you).map(() => camera(canvas, WORLD, 780, input));
    const ready = countIn(s, me, WORLD);
    s.stage.style.cursor = 'crosshair';
    const game = Hub.loop(1 / 60, step, draw);
    const send = every(20, () => { if (me.alive) s.tell({ k: 'at', p: place(me), hp: me.hp }); });
    const living = () => all.filter(p => p.alive);

    if (duo) s.hint('Player 1: W A S D and Space. Player 2: arrow keys and Enter. You aim at whoever is in front of you.', '');
    else s.hint('Move with W A S D and aim with the mouse. Or use only the keyboard: Space shoots whoever is in front of you.', '');

    function ringSize() {
      return RING.from + (RING.to - RING.from) * clamp((time - RING.wait) / RING.shrink, 0, 1);
    }
    const inRing = (p, spare = 0) => Math.hypot(p.x - ringAt.x, p.y - ringAt.y) < ringSize() - spare;

    // ---- Things that happen, on every device ----

    function shoot(p) {
      if (p.wait > 0) return;
      p.wait = SHOT.wait * (p.rapid > 0 ? 0.45 : 1) * (p.bot ? p.bot.slow : 1);
      const shot = { by: p.id, x: p.x + Math.cos(p.a) * 26, y: p.y + Math.sin(p.a) * 26, a: p.a };
      addShot(shot);
      s.tell({ k: 'shot', ...shot, x: Math.round(shot.x), y: Math.round(shot.y) });
    }
    function addShot({ by, x, y, a }) {
      shots.push({ by, x, y, vx: Math.cos(a) * SHOT.speed, vy: Math.sin(a) * SHOT.speed, life: SHOT.life });
    }

    function hurt(p, by) {
      p.hp--;
      p.flash = 0.15;
      if (p === me) pain = 0.35;
      if (p.hp > 0) return;
      s.emit({ k: 'dead', id: p.id, by });
    }

    s.onMessage((from, d) => {
      const sender = all.find(p => p.id === from);
      if (d.k === 'at' && !sender.you) { heard(sender, d.p); sender.hp = d.hp; }
      else if (d.k === 'shot') addShot(d);
      else if (d.k === 'crate') openCrate(d.i, all.find(p => p.id === d.id));
      else if (d.k === 'dead') kill(all.find(p => p.id === d.id), all.find(p => p.id === d.by));
    });
    s.onGone(id => { const p = all.find(q => q.id === id); if (p.alive) kill(p); });

    function kill(p, by) {
      if (!p?.alive) return;
      p.alive = false;
      p.hp = 0;
      bits.burst(p.x, p.y, p.color, 24);
      if (by && by !== p) by.kills++;
      if (by === me) s.score(me.kills);
      if (by?.you && by !== p) bits.say(by.x, by.y - 50, `${p.name} is out`, '#ffcf33');
      if (p === me) {
        s.out(me.kills);
        if (match.mode === 'online') s.hint('You are out. You are watching the others now.');
      }
      if (match.mode === 'solo' && (p === me || living().length === 1)) ending = 0.9;
      if (match.mode === 'duo') ending = 0.9;
      showInfo();
    }

    function finish() {
      const left = living();
      if (match.mode === 'duo') {
        s.finish({ title: left.length === 1 ? `${left[0].name} wins` : 'Draw' });
      } else {
        const hits = `You knocked out ${me.kills} of ${all.length - 1}.`;
        s.finish(me.alive ? { title: 'You win', text: hits } : { title: `You came ${ordinal(left.length + 1)} of ${all.length}`, text: hits });
      }
    }
    const ordinal = n => ['', '1st', '2nd', '3rd'][n] || `${n}th`;

    function openCrate(i, p) {
      const crate = crates[i];
      if (crate.back > 0 || !p?.alive) return; // somebody else was first
      crate.back = CRATE_WAIT;
      if (crate.kind === 'health') p.hp = Math.min(HEALTH, p.hp + 3);
      else p.rapid = 7;
      if (p.you) bits.say(p.x, p.y - 50, crate.kind === 'health' ? '+ Health' : 'Fast shots', crate.kind === 'health' ? '#8fe36b' : '#ffcf33');
    }

    // ---- Moving ----

    /** Whoever you most likely mean: in sight, close, and within `cone` of the way you face. */
    function target(p, cone) {
      let best = null, least = 620;
      for (const q of all) {
        if (q === p || !q.alive) continue;
        const away = Math.hypot(q.x - p.x, q.y - p.y);
        if (away < least && Math.abs(turnTo(Math.atan2(q.y - p.y, q.x - p.x), p.face)) < cone && clear(p.x, p.y, q.x, q.y, WORLD.walls, 6)) { best = q; least = away; }
      }
      return best;
    }

    function movePerson(p, i) {
      const c = input.read(i);
      p.face ??= p.a;
      if (c.toward !== null) p.face = c.toward;
      p.vx = c.x * SPEED;
      p.vy = c.y * SPEED;
      let shootNow = c.fire;
      if (c.aim !== null) p.a = p.face = c.aim;                       // a thumb dragged on the button
      else if (c.by === 'mouse' && view) {
        const at = view.toWorld(input.mouse);
        p.a = Math.atan2(at.y - p.y, at.x - p.x);
      } else {
        // No way to aim with keys or a tap, so help: turn to whoever is there.
        const foe = target(p, c.by === 'touch' ? Math.PI : 0.9);
        p.a = foe ? Math.atan2(foe.y - p.y, foe.x - p.x) : p.face;
        // With one thumb you can't steer and shoot, so it also shoots by itself, but slower.
        if (c.by === 'touch' && foe && !c.fire && (p.auto = (p.auto || 0) - 1 / 60) <= 0) { shootNow = true; p.auto = 0.6; }
      }
      if (shootNow) shoot(p);
    }

    function moveBot(p, dt) {
      const others = living().filter(q => q !== p);
      const far = q => Math.hypot(q.x - p.x, q.y - p.y);
      const sees = q => far(q) < 640 && clear(p.x, p.y, q.x, q.y, WORLD.walls, 6);
      if ((p.think -= dt) <= 0) {
        p.think = 0.25;
        others.sort((a, b) => far(a) + (sees(a) ? 0 : 500) - far(b) - (sees(b) ? 0 : 500));
        p.target = others[0];
        if (Math.random() < 0.15) p.strafe *= -1;
        p.error = (Math.random() * 2 - 1) * p.bot.error;
      }
      const foe = p.target?.alive ? p.target : others[0];
      if (!foe) { p.vx = p.vy = 0; return; }
      const visible = sees(foe);
      p.seen = visible ? p.seen + dt : 0;

      const crate = crates.find(c => !c.back && c.kind === (p.hp <= 2 ? 'health' : 'rapid') && far(c) < (p.hp <= 2 ? 700 : 260) && inRing(c, 60));
      let way;
      if (!inRing(p, 70)) way = paths.toward(p.x, p.y, ringAt.x, ringAt.y);
      else if (crate) way = paths.toward(p.x, p.y, crate.x, crate.y);
      else if (visible && far(foe) < 380) way = Math.atan2(foe.y - p.y, foe.x - p.x) + p.strafe * (far(foe) < 200 ? 2.2 : 1.4);
      else way = paths.toward(p.x, p.y, foe.x, foe.y);
      p.vx = Math.cos(way) * SPEED * p.bot.speed;
      p.vy = Math.sin(way) * SPEED * p.bot.speed;

      const aim = visible ? Math.atan2(foe.y - p.y, foe.x - p.x) + (p.error || 0) : way;
      p.a += clamp(turnTo(aim, p.a), -7 * dt, 7 * dt);
      if (visible && p.seen > p.bot.wait && Math.abs(turnTo(aim, p.a)) < 0.12) shoot(p);
    }

    function step(dt) {
      if (!ready(dt)) return;
      time += dt;
      pain -= dt;
      for (const p of all) {
        p.wait -= dt; p.rapid -= dt; p.flash -= dt;
        if (!p.alive) continue;
        if (p.you) movePerson(p, duo ? p.local : 0);
        else if (p.bot) moveBot(p, dt);
        else { glide(p, dt); continue; }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (collide(p, RADIUS, WORLD)) p.strafe *= -1;
        if (!inRing(p)) {
          p.burn += dt;
          if (p.burn > 1.1) { p.burn = 0; hurt(p, 0); }
        }
        crates.forEach((c, i) => {
          if (c.back <= 0 && p.alive && Math.hypot(c.x - p.x, c.y - p.y) < 36 && !p.asked) {
            p.asked = 0.4; // wait for the answer before asking again
            s.emit({ k: 'crate', i, id: p.id });
          }
        });
        p.asked = Math.max(0, (p.asked || 0) - dt);
      }
      for (const c of crates) c.back = Math.max(0, c.back - dt);

      for (let i = shots.length - 1; i >= 0; i--) {
        const b = shots[i];
        const fromX = b.x, fromY = b.y;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.life -= dt;
        const hit = all.find(p => p.alive && p.id !== b.by && Math.hypot(p.x - b.x, p.y - b.y) < RADIUS + SHOT.size);
        if (hit) {
          bits.burst(b.x, b.y, hit.color, 6);
          if (mine.includes(hit)) hurt(hit, b.by);
        }
        const gone = hit || b.life <= 0 || b.x < 0 || b.y < 0 || b.x > WORLD.w || b.y > WORLD.h
          || !clear(fromX, fromY, b.x, b.y, WORLD.walls);
        if (gone) shots.splice(i, 1);
      }
      bits.step(dt);
      send(dt);
      if (ending > 0 && (ending -= dt) <= 0) finish();
    }

    function showInfo() {
      s.clock(`${living().length}`, 'left');
      s.board(all.map(p => ({ name: p.name, color: p.color, score: p.kills, you: p.you, out: !p.alive })));
    }

    // ---- Drawing ----

    function draw() {
      const { ctx } = canvas;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (duo) {
        const rects = halves(canvas.width, canvas.height);
        rects.forEach((rect, i) => scene(all[i], i, rect));
        ctx.fillStyle = '#ffffff';
        if (rects[1].x) ctx.fillRect(rects[1].x - 2, 0, 4, canvas.height);
        else ctx.fillRect(0, rects[1].y - 2, canvas.width, 4);
      } else scene(me.alive ? me : living()[0] || me, 0);
    }

    function scene(self, i, rect) {
      const { ctx } = canvas, size = ringSize();
      view = views[i](self, rect, () => {
        drawFloor(ctx, WORLD, crates, time);
        for (const b of shots) {
          ctx.strokeStyle = 'rgba(255, 224, 130, .5)';
          ctx.lineWidth = 6;
          ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(b.x - b.vx * 0.035, b.y - b.vy * 0.035); ctx.lineTo(b.x, b.y); ctx.stroke();
          ctx.fillStyle = '#fff6cf';
          disc(ctx, b.x, b.y, SHOT.size);
        }
        for (const p of all) {
          if (!p.alive) continue;
          drawPerson(ctx, p);
          bar(ctx, p.x - 26, p.y - 40, 52, 8, p.hp / HEALTH, p.hp > 3 ? '#8fe36b' : '#ff7d6e');
          if (p !== self) label(ctx, p.name, p.x, p.y - 56, '#ffffff', 17);
        }
        if (time < 2.5 && self.you) hereYouAre(ctx, self.x, self.y - 54, self.color, performance.now() / 1000);
        bits.draw(ctx);
        drawRing(ctx, WORLD, ringAt, size);
      });
      const foe = living().filter(p => p !== self).sort((a, b) => Math.hypot(a.x - self.x, a.y - self.y) - Math.hypot(b.x - self.x, b.y - self.y))[0];
      if (foe) view.arrow(foe, foe.color);
      const r = view.rect;
      if (self.alive && !inRing(self)) {
        view.arrow(ringAt, '#ffffff', 1.5);
        if (Math.floor(time * 4) % 4) label(ctx, 'Get back in the ring!', r.x + r.w / 2, r.y + r.h * 0.25, '#ffffff', Math.min(30, r.w / 13));
      } else if (time < RING.wait && time > 3) label(ctx, `The ring closes in ${Math.ceil(RING.wait - time)}`, r.x + r.w / 2, r.y + (r.w < 620 ? 112 : 72), '#ffffff', 17);
      if (self === me && pain > 0 && !duo) { // a red edge when you are hit
        ctx.strokeStyle = `rgba(255, 60, 40, ${pain * 2})`;
        ctx.lineWidth = 26;
        ctx.strokeRect(r.x, r.y, r.w, r.h);
      }
      const button = input.button(i);
      if (button) drawSight(ctx, button.x, button.y);
      view.done();
    }

    showInfo();
    game.start();
    return { start: game.start, stop: game.stop, destroy: () => { s.stage.style.cursor = ''; } };
  }

  function drawSight(ctx, x, y) {
    ctx.fillStyle = 'rgba(40, 12, 4, .6)';
    disc(ctx, x, y, 40);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x, y, 13, 0, Math.PI * 2);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + dx * 8, y + dy * 8); ctx.lineTo(x + dx * 22, y + dy * 22); }
    ctx.stroke();
  }

  function drawFloor(ctx, world, crates, time = 0) {
    ctx.save();                                          // nothing is drawn past the edge
    ctx.beginPath(); ctx.rect(0, 0, world.w, world.h); ctx.clip();
    ctx.fillStyle = '#c98f5a';
    ctx.fillRect(0, 0, world.w, world.h);
    ctx.fillStyle = '#c2864f';
    for (let x = 0; x < world.w; x += 160) for (let y = (x / 160) % 2 * 80; y < world.h; y += 160) box(ctx, x + 5, y + 5, 150, 70, 10);
    ctx.strokeStyle = '#7a4526';
    ctx.lineWidth = 16;
    ctx.strokeRect(0, 0, world.w, world.h);
    for (const [x, y, w, h] of world.walls) { // stacked wooden crates
      box(ctx, x + 5, y + 14, w, h, 5, 'rgba(50, 20, 5, .35)');
      const across = Math.max(1, Math.round(w / 40)), down = Math.max(1, Math.round(h / 40)), sx = w / across, sy = h / down;
      for (let c = 0; c < across; c++) {
        for (let q = 0; q < down; q++) {
          const bx = x + c * sx, by = y + q * sy;
          box(ctx, bx, by, sx, sy, 4, '#5a2f17');
          box(ctx, bx + 2, by + 2, sx - 4, sy - 4, 3, '#8f5128');
          box(ctx, bx + 7, by + 7, sx - 14, sy - 14, 2, '#a9653a');
          ctx.strokeStyle = '#8f5128';
          ctx.lineWidth = 5;
          ctx.beginPath(); ctx.moveTo(bx + 8, by + 8); ctx.lineTo(bx + sx - 8, by + sy - 8); ctx.stroke();
        }
      }
    }
    for (const c of crates) {
      if (c.back > 0) continue;
      const health = c.kind === 'health', y = c.y + Math.sin(time * 4 + c.x) * 3;
      ctx.fillStyle = health ? 'rgba(143, 227, 107, .35)' : 'rgba(255, 207, 51, .35)';
      disc(ctx, c.x, c.y, 32);
      box(ctx, c.x - 19, y - 15, 38, 34, 7, health ? '#2f7d2a' : '#b98600');
      box(ctx, c.x - 19, y - 18, 38, 34, 7, health ? '#ffffff' : '#ffcf33');
      if (health) { box(ctx, c.x - 4, y - 12, 8, 22, 2, '#e0453a'); box(ctx, c.x - 11, y - 5, 22, 8, 2, '#e0453a'); }
      else for (const dx of [-10, -2, 6]) box(ctx, c.x + dx, y - 11, 5, 20, 2, '#5a3d00');
    }
    ctx.restore();
  }

  function drawPerson(ctx, p) {
    const dark = '#2a1408';
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.fillStyle = 'rgba(50, 20, 5, .35)';
    ctx.beginPath(); ctx.ellipse(3, 9, 22, 17, 0, 0, Math.PI * 2); ctx.fill();
    ctx.rotate(p.a);
    box(ctx, 10, -5, 30, 10, 3, dark);                   // the blaster
    box(ctx, 15, -3, 16, 6, 2, p.rapid > 0 ? '#ffcf33' : '#8a96a3');
    ctx.fillStyle = p.flash > 0 ? '#ffffff' : p.color;
    ctx.strokeStyle = dark;
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(0, 0, RADIUS, 0, Math.PI * 2); ctx.stroke(); ctx.fill();
    for (const [x, y] of [[17, 7], [24, -6]]) { ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.stroke(); ctx.fill(); }
    box(ctx, -15, -12, 9, 24, 4, 'rgba(0, 0, 0, .3)');   // backpack
    ctx.fillStyle = '#ffffff';
    disc(ctx, 6, -7, 5); disc(ctx, 6, 7, 5);
    ctx.fillStyle = dark;
    disc(ctx, 8, -7, 2.5); disc(ctx, 8, 7, 2.5);
    ctx.restore();
  }

  function drawRing(ctx, world, at, size) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, world.w, world.h);
    ctx.clip();
    ctx.fillStyle = 'rgba(190, 20, 40, .42)';
    ctx.beginPath();
    ctx.rect(0, 0, world.w, world.h);
    ctx.arc(at.x, at.y, Math.max(0, size), 0, Math.PI * 2, true);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(at.x, at.y, Math.max(0, size), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  Hub.register({
    id: 'shooter',
    name: 'Last Shot',
    about: 'Dodge, shoot and stay inside the ring.',
    field: '#8a2f20',
    help: {
      keys: [['W A S D or arrows', 'Move'], ['Mouse', 'Aim, and click to shoot'], ['Space', 'Shoot without a mouse']],
      touch: [['Joystick', 'Move, it shoots by itself'], ['Round button', 'Shoot. Drag it to aim.']]
    },
    levels: { easy: 'Easy', medium: 'Medium', hard: 'Hard' },
    online: { max: 10, rule: 'last', seconds: 150, scoreWord: 'knocked out' },
    previewStart: 0.6,
    play,
    preview(ctx, w, h, t) {
      const world = { w: 640, h: 400, walls: [[285, 150, 70, 100], [90, 80, 110, 26], [440, 294, 110, 26]] };
      drawFloor(ctx, world, [{ x: 120, y: 310, kind: 'health' }]);
      const a = { x: 190 + Math.sin(t) * 40, y: 215 + Math.cos(t * 1.4) * 50, color: '#ffcf33' };
      const b = { x: 480 + Math.cos(t * 1.1) * 40, y: 120 + Math.sin(t * 1.6) * 40, color: '#5fdcf0' };
      const c = { x: 400 + Math.sin(t * 0.9) * 30, y: 330, color: '#8fe36b' };
      a.a = Math.atan2(c.y - a.y, c.x - a.x);
      b.a = Math.atan2(c.y - b.y, c.x - b.x);
      c.a = Math.atan2(a.y - c.y, a.x - c.x);
      ctx.fillStyle = '#fff';
      for (const [p, q] of [[a, c], [b, c], [c, a]]) {
        const part = (t * 1.3 + p.x / 90) % 1;
        disc(ctx, p.x + (q.x - p.x) * part, p.y + (q.y - p.y) * part, 5);
      }
      for (const p of [a, b, c]) drawPerson(ctx, p);
      drawRing(ctx, world, { x: 320, y: 210 }, 290);
    }
  });
})();

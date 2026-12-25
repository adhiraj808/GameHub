/* Truck Chase: drive a stolen truck and stay ahead of the police.

   Alone, you last as long as you can on the fuel you find. With other people, one
   drives the truck and the rest are police, and the driver changes every round.

   The truck driver's device decides about damage and moves the computer's police cars. */
(() => {
  const WORLD_W = 2400, WORLD_H = 1600, BLOCK = 400, ROAD = 140;
  const TRUCK = { max: 350, accel: 560, turn: 5.5, grip: 9, radius: 26 };
  const COP = { max: 375, accel: 660, turn: 5.8, grip: 9, radius: 18 };
  const LEVELS = {
    easy: { speed: 0.92, damage: 0.65, every: 26, most: 6 },
    medium: { speed: 0.98, damage: 0.8, every: 18, most: 8 },
    hard: { speed: 1.03, damage: 1, every: 12, most: 10 }
  };
  const WITH_FRIENDS = { speed: 0.99, damage: 0.33 };
  const TANK = 40;            // seconds a full tank lasts
  const ROUND = { duo: 60, online: 75 };
  const STATIONS = [[400, 30], [1200, 30], [2000, 30], [30, 800], [2370, 800], [400, 1570], [1200, 1570], [2000, 1570]];

  const { clamp } = Hub;
  const { controls, camera, countIn, halves, collide, pathfinder, drive, unstick, heard, glide, place, every, sparks, disc, box, label, bar, hereYouAre, clear } = Arena;

  /**
   * Helps a person take a turn they pressed a bit late. If a building is in the way and
   * a street is close by, aim for that street instead of driving into the wall.
   */
  function townSteer(car, input, spec, town) {
    if (input.toward === null) return input;
    const cos = Math.cos(input.toward), sin = Math.sin(input.toward), flat = Math.abs(cos) > Math.abs(sin);
    if (Math.max(Math.abs(cos), Math.abs(sin)) < 0.85) return input;       // a diagonal push: leave it alone
    const [along, across, sign] = flat ? ['x', 'y', Math.sign(cos)] : ['y', 'x', Math.sign(sin)];
    const ahead = { x: car.x, y: car.y, [along]: car[along] + sign * 110 };
    if (clear(car.x, car.y, ahead.x, ahead.y, town.walls, spec.radius)) return input;
    const street = Math.round(car[across] / BLOCK) * BLOCK, off = Math.abs(car[across] - street);
    if (off > 165) return input;
    const aim = { [across]: street, [along]: off < 75 ? car[along] + sign * 100 : Math.round(car[along] / BLOCK) * BLOCK + sign * 20 };
    return { ...input, toward: Math.atan2(aim.y - car.y, aim.x - car.x) };
  }

  /** The same town for everyone who has the same seed. */
  function buildTown(seed) {
    const rand = Hub.random(seed);
    const walls = [], parks = [];
    const colors = ['#c98b5e', '#8fa3b8', '#b8717a', '#8a9a6b', '#a68bc0'];
    for (let bx = 0; bx < WORLD_W; bx += BLOCK) {
      for (let by = 0; by < WORLD_H; by += BLOCK) {
        const x = bx + ROAD / 2, y = by + ROAD / 2, size = BLOCK - ROAD, part = 90, kind = rand();
        const add = (...rect) => walls.push(Object.assign(rect, { color: colors[Math.floor(rand() * colors.length)] }));
        if (kind < 0.35) add(x, y, size, size);
        else if (kind < 0.55) { add(x, y, part, size); add(x + size - part, y, part, size); }
        else if (kind < 0.75) { add(x, y, size, part); add(x, y + size - part, size, part); }
        else if (kind < 0.85) { add(x, y, size, part); add(x, y + part, part, size - part); }
        else parks.push([x, y, size, size]);
      }
    }
    return { w: WORLD_W, h: WORLD_H, walls, parks };
  }

  function play(s) {
    const { match } = s;
    const solo = match.mode === 'solo';
    const level = solo ? LEVELS[match.level] : WITH_FRIENDS;
    const town = buildTown(match.seed);
    const paths = pathfinder(town, 25);
    const driver = match.players[(match.round - 1) % match.players.length];
    const truck = {
      ...driver, x: 1200, y: 800, a: 0, vx: 0, vy: 0, hp: 100, fuel: 100, local: match.players.indexOf(driver), placed: true
    };
    const police = match.players.filter(p => p !== driver).map((p, i) => newCop({
      ...p, local: match.players.indexOf(p), x: STATIONS[i % 8][0], y: STATIONS[i % 8][1]
    }));
    const iDrive = truck.you;
    const me = iDrive ? truck : police.find(p => p.you);
    const limit = ROUND[match.mode];
    const cans = [], bits = sparks();
    let time = 0, points = 0, boxed = 0, over = false, botNumber = 0;

    const canvas = s.fullCanvas(draw);
    const input = controls(s, canvas, { action: false });
    const views = match.players.filter(p => p.you).map(() => camera(canvas, town, 900, input));
    const ready = countIn(s, me, town);
    const game = Hub.loop(1 / 60, step, draw);
    const send = every(20, () => {
      if (!iDrive) return s.tell({ k: 'cop', p: place(me), d: me.down > 0 ? 1 : 0 });
      s.tell({ k: 'truck', p: place(truck), hp: Math.round(truck.hp), b: police.filter(c => c.bot).map(c => [...place(c), c.down > 0 ? 1 : 0]) });
    });

    function newCop(more) {
      return { a: Math.atan2(800 - more.y, 1200 - more.x), vx: 0, vy: 0, down: 0, bumped: 0, rest: 0, name: '', ...more };
    }
    function addBot() {
      const far = [...STATIONS].sort((a, b) => Math.hypot(b[0] - truck.x, b[1] - truck.y) - Math.hypot(a[0] - truck.x, a[1] - truck.y));
      const [x, y] = far[Math.floor(Math.random() * 3)];
      police.push(newCop({ id: `bot${++botNumber}`, bot: true, x, y }));
    }
    const botsWanted = () => (solo
      ? Math.min(level.most, 2 + Math.floor(time / level.every))
      : Math.max(1, 4 - police.filter(c => !c.bot).length));

    if (iDrive) for (let i = botsWanted(); i > 0; i--) addBot();
    if (solo) for (let i = 0; i < 4; i++) addCan();

    if (solo) s.hint('Press the way you want to go. Pick up fuel, and hit police cars head-on to wreck them.', '');
    else if (match.mode === 'duo') s.hint(`${driver.name} drives the truck, ${police[0].name} is the police. Player 1: W A S D. Player 2: arrow keys.`, `${driver.name} drives the truck, ${police[0].name} is the police.`);
    else s.hint(iDrive ? 'You drive the truck. Get away until the time runs out.' : `Stop ${driver.name}'s truck: ram it from the side or box it in.`);

    // ---- Things that happen, on every device ----

    s.onMessage((from, d) => {
      if (d.k === 'truck' && !iDrive) {
        heard(truck, d.p);
        truck.hp = d.hp;
        d.b.forEach((b, i) => {
          let cop = police.find(c => c.id === `bot${i + 1}`);
          if (!cop) police.push(cop = newCop({ id: `bot${i + 1}`, bot: true, x: b[0], y: b[1] }));
          heard(cop, b);
          cop.down = b[5];
        });
      } else if (d.k === 'cop') {
        const cop = police.find(c => c.id === from);
        if (!cop || cop.you) return;
        heard(cop, d.p);
        if (d.d) cop.down = 0.2;
      } else if (d.k === 'wreck') {
        const cop = police.find(c => c.id === d.id);
        cop.down = 2.5;
        bits.burst(cop.x, cop.y, '#5fa8ff', 22, 260);
        bits.say(cop.x, cop.y - 34, 'Wrecked', '#8fc4ff');
      } else if (d.k === 'over' && !over) {
        over = true;
        bits.burst(truck.x, truck.y, '#ffcf33', d.away ? 0 : 40, 320);
        const won = d.away === iDrive;
        if (match.mode === 'online') s.out(won ? 1 : 0);
        else s.later(0.8, () => s.finish({ title: d.away ? `${driver.name} got away` : `${police[0].name} stopped the truck`, text: 'You swap sides in the next game.' }));
      }
    });
    s.onGone(id => {
      if (id === driver.id && !over) { over = true; s.out(1); } // the driver left, so the police win
      const i = police.findIndex(c => c.id === id);
      if (i >= 0) police.splice(i, 1);
    });

    // ---- Alone: fuel ----

    function addCan() {
      for (;;) {
        const x = Math.round(Math.random() * 6) * BLOCK, y = Math.round(Math.random() * 4) * BLOCK;
        const spot = Math.random() < 0.5 ? [x + 200, y] : [x, y + 200]; // halfway along a street
        spot[0] = clamp(spot[0], 40, WORLD_W - 40);
        spot[1] = clamp(spot[1], 40, WORLD_H - 40);
        if (Math.hypot(spot[0] - truck.x, spot[1] - truck.y) < 350 || cans.some(c => Math.hypot(c.x - spot[0], c.y - spot[1]) < 300)) continue;
        cans.push({ x: spot[0], y: spot[1], kind: Math.random() < 0.25 ? 'repair' : 'fuel' });
        return;
      }
    }

    function driveAlone(dt) {
      truck.fuel -= dt * 100 / TANK;
      for (let i = cans.length - 1; i >= 0; i--) {
        const c = cans[i];
        if (Math.hypot(c.x - truck.x, c.y - truck.y) > 52) continue;
        if (c.kind === 'fuel') truck.fuel = Math.min(100, truck.fuel + 45);
        else truck.hp = Math.min(100, truck.hp + 30);
        points += 10;
        bits.say(truck.x, truck.y - 50, c.kind === 'fuel' ? '+ Fuel' : '+ Repair', c.kind === 'fuel' ? '#8fe36b' : '#ffffff');
        cans.splice(i, 1);
        addCan();
      }
      while (police.length < botsWanted()) addBot();
      const score = points + Math.floor(time);
      s.score(score);
      if ((truck.hp <= 0 || truck.fuel <= 0) && !over) {
        over = true;
        if (truck.hp <= 0) bits.burst(truck.x, truck.y, '#ffcf33', 40, 320);
        s.later(0.8, () => s.finish({ title: truck.hp <= 0 ? 'Caught' : 'Out of fuel', text: `You lasted ${Math.floor(time)} seconds.`, score }));
      }
    }

    // ---- Moving ----

    function botDrive(cop, dt) {
      if ((cop.rest -= dt) > 0) return { x: 0, y: 0, toward: null }; // a breather after each hit
      if (unstick(cop, dt)) return { x: cop.reverseTurn, y: 1, toward: null };
      const away = Math.hypot(truck.x - cop.x, truck.y - cop.y), lead = clamp(away / 450, 0, 0.9);
      const tx = clamp(truck.x + truck.vx * lead, 30, WORLD_W - 30), ty = clamp(truck.y + truck.vy * lead, 30, WORLD_H - 30);
      return { toward: paths.toward(cop.x, cop.y, paths.open(tx, ty) ? tx : truck.x, paths.open(tx, ty) ? ty : truck.y), power: 1 };
    }

    function step(dt) {
      if (!ready(dt)) return;
      if (over) { bits.step(dt); return; }
      time += dt;

      if (iDrive) drive(truck, townSteer(truck, input.read(match.mode === 'duo' ? truck.local : 0), TRUCK, town), TRUCK, dt, town);
      else glide(truck, dt);

      for (const cop of police) {
        cop.bumped -= dt;
        const here = cop.you || (cop.bot && iDrive);
        if (cop.down > 0) {
          cop.down -= dt;
          if (here && cop.down <= 0) {
            const [x, y] = [...STATIONS].sort((a, b) => Math.hypot(b[0] - truck.x, b[1] - truck.y) - Math.hypot(a[0] - truck.x, a[1] - truck.y))[Math.floor(Math.random() * 4)];
            Object.assign(cop, { x, y, vx: 0, vy: 0, a: Math.atan2(800 - y, 1200 - x) });
          }
          if (cop.down > 0) { if (!here) glide(cop, dt); continue; }
        }
        if (!here) { glide(cop, dt); continue; }
        const c = cop.bot ? botDrive(cop, dt) : townSteer(cop, input.read(match.mode === 'duo' ? cop.local : 0), COP, town);
        drive(cop, c, cop.bot ? { ...COP, max: COP.max * level.speed } : COP, dt, town);
        for (const other of police) if (other !== cop && other.down <= 0) bump(cop, other, COP.radius * 2, 0.5);
      }

      for (const cop of police) if (cop.down <= 0) meetTruck(cop);
      collide(truck, TRUCK.radius, town);

      if (iDrive) {
        const speed = Math.hypot(truck.vx, truck.vy);
        const close = police.some(c => c.down <= 0 && Math.hypot(c.x - truck.x, c.y - truck.y) < 75);
        boxed = speed < 55 && close ? boxed + dt : 0;
        if (boxed > 0.8) truck.hp -= 15 * damage() * dt;
        if (solo) driveAlone(dt);
        else if (truck.hp <= 0) s.emit({ k: 'over', away: false });
        else if (time >= limit) s.emit({ k: 'over', away: true });
      }
      bits.step(dt);
      send(dt);
      showInfo();
    }

    /** Push `o` away from `other` when they touch. Returns how fast they met, or 0. */
    function bump(o, other, distance, share) {
      const dx = o.x - other.x, dy = o.y - other.y, d = Math.hypot(dx, dy) || 1;
      if (d >= distance) return 0;
      const nx = dx / d, ny = dy / d;
      o.x += nx * (distance - d) * share;
      o.y += ny * (distance - d) * share;
      const closing = (o.vx - other.vx) * nx + (o.vy - other.vy) * ny;
      if (closing < 0) { o.vx -= nx * closing * share; o.vy -= ny * closing * share; }
      return Math.max(0, -closing);
    }

    /** With many police around, each hit counts for less. */
    const damage = () => level.damage * (solo ? 1 : Math.min(1, Math.sqrt(4 / police.length)));

    function meetTruck(cop) {
      const dx = truck.x - cop.x, dy = truck.y - cop.y, d = Math.hypot(dx, dy) || 1;
      const reach = TRUCK.radius + COP.radius;
      if (d >= reach) return;
      const copInto = (cop.vx * dx + cop.vy * dy) / d;          // the car's own speed towards the truck
      const truckInto = -(truck.vx * dx + truck.vy * dy) / d;   // and the truck's towards the car
      if (cop.you || (cop.bot && iDrive)) bump(cop, truck, reach, 0.85);
      if (!iDrive) return;
      bump(truck, cop, reach, 0.15);
      if (cop.bumped > 0) return;
      cop.bumped = 0.6;
      if (truckInto > 210) {
        s.emit({ k: 'wreck', id: cop.id });
        truck.hp -= 2 * damage();
      } else if (copInto > 60) {
        truck.hp -= clamp(copInto * 0.032, 2, 11) * damage();
        cop.rest = 1;
        bits.burst((truck.x + cop.x) / 2, (truck.y + cop.y) / 2, '#ffcf33', 8);
      }
    }

    function showInfo() {
      if (solo) return s.clock(`${s.points}`, 'points');
      const left = Math.max(0, Math.ceil(limit - time));
      s.clock(`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`);
    }

    // ---- Drawing ----

    function draw() {
      const { ctx } = canvas;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (match.mode === 'duo') {
        const rects = halves(canvas.width, canvas.height);
        [truck, police[0]].forEach(who => scene(who, who.local, rects[who.local]));
        ctx.fillStyle = '#ffffff';
        if (rects[1].x) ctx.fillRect(rects[1].x - 2, 0, 4, canvas.height);
        else ctx.fillRect(0, rects[1].y - 2, canvas.width, 4);
      } else scene(me, 0);
      drawMap(ctx);
    }

    function scene(self, i, rect) {
      const { ctx } = canvas;
      const view = views[i](self, rect, () => {
        drawTown(ctx, town);
        for (const c of cans) drawCan(ctx, c, time);
        for (const cop of police) drawCop(ctx, cop, time);
        drawTruck(ctx, truck);
        for (const cop of police) if (!cop.bot && cop !== self) label(ctx, cop.name, cop.x, cop.y - 36, '#8fc4ff', 18);
        if (self !== truck) label(ctx, truck.name, truck.x, truck.y - 48, '#ffcf33', 18);
        if (time < 2.5) hereYouAre(ctx, self.x, self.y - 46, '#ffcf33', performance.now() / 1000);
        bits.draw(ctx);
      });
      if (self === truck) {
        for (const cop of police) if (cop.down <= 0 && Math.hypot(cop.x - truck.x, cop.y - truck.y) < 1100) view.arrow(cop, '#5fa8ff', 0.8);
        // The nearest of what you need most, so you never have to search the map.
        const want = kind => cans.filter(c => c.kind === kind).sort((a, b) => Math.hypot(a.x - truck.x, a.y - truck.y) - Math.hypot(b.x - truck.x, b.y - truck.y))[0];
        if (want('fuel')) view.arrow(want('fuel'), '#8fe36b', 1.3);
        if (truck.hp < 60 && want('repair')) view.arrow(want('repair'), '#ffffff', 1.3);
      } else view.arrow(truck, '#ffcf33', 1.5);
      meters(ctx, view.rect);
      input.button(i);
      view.done();
    }

    function meters(ctx, r) {
      const w = Math.min(170, r.w * 0.27), x = r.x + (r.x ? 74 : 14); // the clock sits on the line between two halves
      const rows = [['Truck', truck.hp / 100, truck.hp > 35 ? '#8fe36b' : '#ff7d6e']];
      if (solo) rows.push(['Fuel', truck.fuel / 100, truck.fuel > 25 ? '#ffcf33' : '#ff7d6e']);
      rows.forEach(([name, part, color], i) => {
        const y = r.y + 14 + i * 30;
        bar(ctx, x, y, w, 20, part, color);
        label(ctx, name, x + 9, y + 11, '#ffffff', 14, 'left');
      });
      const warning = boxed > 0.4 ? 'Boxed in! Move!' : solo && truck.fuel < 25 && truck.fuel > 0 ? 'Low fuel: follow the green arrow' : '';
      if (warning && Math.floor(time * 4) % 4) label(ctx, warning, r.x + r.w / 2, r.y + r.h * 0.24, '#ffffff', Math.min(28, r.w / 15));
    }

    function drawMap(ctx) {
      const size = clamp(canvas.width * 0.22, 84, 170), k = size / WORLD_W, h = WORLD_H * k;
      const x = canvas.width - size - 10, y = 10;
      box(ctx, x - 3, y - 3, size + 6, h + 6, 6, 'rgba(10, 6, 34, .75)');
      const dot = (o, color, r) => { ctx.fillStyle = color; disc(ctx, x + o.x * k, y + o.y * k, r); };
      for (const c of cans) dot(c, c.kind === 'fuel' ? '#8fe36b' : '#ffffff', 2.5);
      for (const c of police) if (c.down <= 0) dot(c, '#5fa8ff', c === me ? 4 : 3);
      dot(truck, '#ffcf33', 4);
    }

    showInfo();
    game.start();
    return { start: game.start, stop: game.stop };
  }

  function drawTown(ctx, town) {
    const half = ROAD / 2;
    ctx.save();                                          // nothing is drawn past the edge
    ctx.beginPath(); ctx.rect(0, 0, town.w, town.h); ctx.clip();
    ctx.fillStyle = '#3a4350';
    ctx.fillRect(0, 0, town.w, town.h);
    // Lane lines, and crossings where streets meet.
    ctx.fillStyle = '#e8c65a';
    for (let x = 0; x <= town.w; x += BLOCK) for (let y = 0; y < town.h; y += 50) if (y % BLOCK > 100 && y % BLOCK < 300) ctx.fillRect(x - 3, y, 6, 28);
    for (let y = 0; y <= town.h; y += BLOCK) for (let x = 0; x < town.w; x += 50) if (x % BLOCK > 100 && x % BLOCK < 300) ctx.fillRect(x, y - 3, 28, 6);
    ctx.fillStyle = 'rgba(255, 255, 255, .5)';
    for (let x = 0; x <= town.w; x += BLOCK) {
      for (let y = 0; y <= town.h; y += BLOCK) {
        for (let i = -half + 12; i < half - 8; i += 20) {
          ctx.fillRect(x + i, y - half - 22, 10, 18);
          ctx.fillRect(x + i, y + half + 4, 10, 18);
          ctx.fillRect(x - half - 22, y + i, 18, 10);
          ctx.fillRect(x + half + 4, y + i, 18, 10);
        }
      }
    }
    for (let x = 0; x < town.w; x += BLOCK) for (let y = 0; y < town.h; y += BLOCK) box(ctx, x + half - 9, y + half - 9, BLOCK - ROAD + 18, BLOCK - ROAD + 18, 14, '#8b95a1');
    for (const [x, y, w, h] of town.parks) {
      box(ctx, x, y, w, h, 12, '#4c9a57');
      box(ctx, x + w / 2 - 12, y, 24, h, 0, '#d9c79a');
      box(ctx, x, y + h / 2 - 12, w, 24, 0, '#d9c79a');
      for (const [dx, dy] of [[0.18, 0.2], [0.8, 0.17], [0.3, 0.38], [0.2, 0.8], [0.79, 0.8], [0.7, 0.66]]) {
        ctx.fillStyle = 'rgba(0, 0, 0, .22)'; disc(ctx, x + w * dx + 5, y + h * dy + 8, 24);
        ctx.fillStyle = '#2f7a3d'; disc(ctx, x + w * dx, y + h * dy, 24);
        ctx.fillStyle = '#5cb868'; disc(ctx, x + w * dx - 6, y + h * dy - 7, 12);
      }
    }
    for (const wall of town.walls) {
      const [x, y, w, h] = wall;
      box(ctx, x + 7, y + 13, w, h, 6, 'rgba(0, 0, 0, .35)');
      box(ctx, x, y, w, h, 6, wall.color);
      box(ctx, x + 9, y + 9, w - 18, h - 18, 3, 'rgba(255, 255, 255, .16)');
      for (let i = 34; i < Math.max(w, h) - 30; i += 74) { // boxes and vents on the roof
        const [vx, vy] = w > h ? [x + i, y + h * 0.42] : [x + w * 0.42, y + i];
        box(ctx, vx, vy, 22, 22, 3, 'rgba(0, 0, 0, .28)');
        box(ctx, vx, vy - 3, 22, 20, 3, 'rgba(255, 255, 255, .5)');
      }
    }
    ctx.strokeStyle = '#8b95a1';                         // a pavement around the town
    ctx.lineWidth = 16;
    ctx.strokeRect(0, 0, town.w, town.h);
    ctx.restore();
  }

  function drawTruck(ctx, t) {
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.rotate(t.a);
    box(ctx, -40, -14, 90, 42, 8, 'rgba(0, 0, 0, .28)');
    ctx.fillStyle = 'rgba(255, 244, 190, .2)';           // headlights
    ctx.beginPath(); ctx.moveTo(44, -14); ctx.lineTo(125, -44); ctx.lineTo(125, 44); ctx.lineTo(44, 14); ctx.fill();
    for (const [x, y] of [[-36, -24], [-17, -24], [22, -24], [-36, 17], [-17, 17], [22, 17]]) box(ctx, x, y, 15, 7, 3, '#14181d');
    box(ctx, -44, -20, 60, 40, 4, '#f4efe4');
    ctx.fillStyle = '#d6cebd';
    for (let x = -35; x < 12; x += 11) ctx.fillRect(x, -18, 2, 36);
    box(ctx, 18, -18, 27, 36, 8, '#e8752a');
    box(ctx, 32, -14, 8, 28, 3, '#22303d');
    box(ctx, 20, -12, 8, 24, 2, '#ff9a52');
    ctx.fillStyle = '#fff6c8';
    disc(ctx, 44, -12, 3); disc(ctx, 44, 12, 3);
    ctx.restore();
  }

  function drawCop(ctx, c, time) {
    const blink = Math.floor(time * 7 + (c.bot ? 0 : 1)) % 2;
    ctx.save();
    ctx.translate(c.x, c.y);
    if (c.down > 0) ctx.globalAlpha = 0.35;
    else {
      ctx.fillStyle = blink ? 'rgba(255, 59, 48, .2)' : 'rgba(61, 139, 255, .22)';
      disc(ctx, 0, 0, 46);
    }
    ctx.rotate(c.a);
    box(ctx, -24, -8, 54, 26, 6, 'rgba(0, 0, 0, .28)');
    for (const [x, y] of [[-19, -16], [9, -16], [-19, 11], [9, 11]]) box(ctx, x, y, 12, 5, 2, '#0d1117');
    box(ctx, -26, -13, 53, 26, 7, '#1b2a4a');
    box(ctx, -11, -13, 21, 26, 2, '#ffffff');
    box(ctx, 9, -10, 6, 20, 2, '#9fc3e6');
    box(ctx, -17, -9, 5, 18, 2, '#9fc3e6');
    box(ctx, -4, -11, 7, 10, 2, blink ? '#ff3b30' : '#7a1c18');
    box(ctx, -4, 1, 7, 10, 2, blink ? '#1c3a7a' : '#3d8bff');
    ctx.restore();
  }

  function drawCan(ctx, c, time) {
    const y = c.y + Math.sin(time * 4 + c.x) * 4, fuel = c.kind === 'fuel';
    ctx.fillStyle = fuel ? 'rgba(143, 227, 107, .25)' : 'rgba(255, 255, 255, .22)';
    disc(ctx, c.x, c.y, 40 + Math.sin(time * 4) * 4);
    box(ctx, c.x - 17, y - 17, 34, 40, 6, fuel ? '#3f8f2b' : '#a8b0ba');
    box(ctx, c.x - 17, y - 20, 34, 40, 6, fuel ? '#8fe36b' : '#ffffff');
    if (fuel) {
      box(ctx, c.x - 6, y - 28, 18, 9, 3, '#3f8f2b');
      ctx.fillStyle = '#1d4a12';                         // a drop
      ctx.beginPath(); ctx.moveTo(c.x, y - 13); ctx.quadraticCurveTo(c.x + 17, y + 11, c.x, y + 12); ctx.quadraticCurveTo(c.x - 17, y + 11, c.x, y - 13); ctx.fill();
    } else {
      box(ctx, c.x - 4, y - 12, 8, 24, 2, '#e0453a');
      box(ctx, c.x - 12, y - 4, 24, 8, 2, '#e0453a');
    }
  }

  Hub.register({
    id: 'chase',
    name: 'Truck Chase',
    about: 'You took the truck. Now get away, or play as the police.',
    field: '#2f4858',
    tile: 'wide',
    help: {
      keys: [['W A S D or arrows', 'Drive that way'], ['Green arrow', 'Shows where the fuel is']],
      touch: [['Joystick', 'Drive that way'], ['Green arrow', 'Shows where the fuel is']]
    },
    levels: { easy: 'Easy', medium: 'Medium', hard: 'Hard' },
    levelsLabel: 'Drive alone',
    scored: true,
    online: { max: 10, rule: 'score', seconds: ROUND.online + 8 },
    previewStart: 0.4,
    play,
    preview(ctx, w, h, t) {
      ctx.fillStyle = '#5b6572';
      ctx.fillRect(0, 0, w, h);
      const move = t * 260, colors = ['#c98b5e', '#8fa3b8', '#b8717a', '#8a9a6b'];
      for (let i = -1; i < 7; i++) {
        const n = i + Math.floor(move / 260), x = i * 260 - (move % 260) + 20;
        ctx.fillStyle = colors[((n % 4) + 4) % 4];
        ctx.fillRect(x, -30, 220, 105);
        ctx.fillStyle = colors[(((n + 2) % 4) + 4) % 4];
        ctx.fillRect(x + 90, h - 75, 220, 105);
      }
      ctx.fillStyle = '#39424e';
      ctx.fillRect(0, 95, w, h - 190);
      ctx.fillStyle = 'rgba(255, 255, 255, .4)';
      for (let x = -(move % 90); x < w; x += 90) ctx.fillRect(x, h / 2 - 4, 45, 8);
      const cars = [
        [w * 0.46 + Math.sin(t * 1.3) * 40, h / 2 - 50 + Math.sin(t * 1.9) * 18],
        [w * 0.34 + Math.cos(t) * 50, h / 2 + 45 + Math.cos(t * 1.6) * 14],
        [w * 0.2 + Math.sin(t * 0.8) * 50, h / 2 - 20 + Math.sin(t * 1.2) * 40]
      ];
      ctx.save();
      cars.forEach(([x, y], i) => { ctx.save(); ctx.translate(x, y); ctx.scale(1.7, 1.7); drawCop(ctx, { x: 0, y: 0, a: Math.sin(t * 2 + i) * 0.08, down: 0 }, t + i * 0.07); ctx.restore(); });
      ctx.translate(w * 0.72 + Math.sin(t * 0.7) * 30, h / 2 + Math.sin(t * 1.1) * 40);
      ctx.scale(1.9, 1.9);
      drawTruck(ctx, { x: 0, y: 0, a: Math.cos(t * 1.1) * 0.1 });
      ctx.restore();
    }
  });
})();

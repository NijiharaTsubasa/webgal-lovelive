// Ported from the 北风猫 WebGAL 1.1 cumulative bug-fix patch, assets/index-CqRG6ihg.js.
// Source SHA-256: 2b1bb1ccb833702139445d289b3738e28c79ea89427da36f9e0fd008eabce65a
export function installBeifengEffects(api, catalog) {
  const { engine, register, Container, Sprite, Texture } = api;
  const TAU = Math.PI * 2;
  let serial = 0;
  const wrap = (n, size) => ((n % size) + size) % size;
  const clamp = (n) => Math.max(0, Math.min(1, n));
  const colors = [0xffcf75, 0xff82af, 0x87dcff, 0xb7a0ff, 0x99efc3, 0xffedb0];
  function randomFor(text) {
    let n = 2166136261;
    for (let i = 0; i < text.length; i++) n = Math.imul(n ^ text.charCodeAt(i), 16777619) >>> 0;
    return () => (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296;
  }
  function drawTexture(kind) {
    const canvas = document.createElement('canvas');
    canvas.width =
      kind === 'sigil'
        ? 1024
        : ['aurora', 'ring'].includes(kind)
        ? 512
        : ['trail', 'lightning'].includes(kind)
        ? 256
        : 128;
    canvas.height =
      kind === 'sigil'
        ? 1024
        : ['beam', 'spotlight', 'ring', 'lightning'].includes(kind)
        ? 512
        : kind === 'aurora'
        ? 256
        : kind === 'trail'
        ? 32
        : 128;
    const c = canvas.getContext('2d');
    if (!c) throw new Error('无法创建预制特效纹理');
    const fill = (stops, x, y, r) => {
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      for (const [at, alpha] of stops) g.addColorStop(at, `rgba(255,255,255,${alpha})`);
      c.fillStyle = g;
      c.fillRect(0, 0, canvas.width, canvas.height);
    };
    if (kind === 'glow' || kind === 'star') {
      fill(
        [
          [0, 1],
          [0.08, 0.95],
          [0.21, 0.4],
          [0.52, 0.07],
          [1, 0],
        ],
        64,
        64,
        64,
      );
      if (kind === 'star') {
        c.fillStyle = 'rgba(255,255,255,.9)';
        c.beginPath();
        c.moveTo(64, 7);
        c.quadraticCurveTo(69, 57, 110, 64);
        c.quadraticCurveTo(69, 70, 64, 121);
        c.quadraticCurveTo(58, 70, 18, 64);
        c.quadraticCurveTo(58, 57, 64, 7);
        c.fill();
      }
    } else if (kind === 'trail') {
      const g = c.createLinearGradient(0, 0, 256, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.65, 'rgba(255,255,255,.18)');
      g.addColorStop(1, 'rgba(255,255,255,.9)');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(0, 16);
      c.lineTo(256, 10);
      c.quadraticCurveTo(266, 16, 256, 22);
      c.closePath();
      c.fill();
    } else if (kind === 'beam' || kind === 'spotlight') {
      // A tapered shaft, with soft horizontal/vertical edges; no blur filter.
      for (let y = 0; y < 512; y += 2) {
        const t = y / 512,
          half = 10 + t * 54,
          a = Math.sin(Math.PI * t) * (kind === 'spotlight' ? 0.65 : 0.18);
        const g = c.createLinearGradient(64 - half, 0, 64 + half, 0);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(0.5, `rgba(255,255,255,${a})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = g;
        c.fillRect(0, y, 128, 2);
      }
    } else if (kind === 'rainThread') {
      // A fine lit edge and a darker underside keep the distant shower legible on stone and sky.
      for (const [offset, mid, tip] of [
        [8, 'rgba(64,87,101,.38)', 'rgba(58,80,93,.6)'],
        [0, 'rgba(219,235,242,.83)', 'rgba(245,252,255,.96)'],
      ]) {
        const g = c.createLinearGradient(3, 0, 123, 0);
        g.addColorStop(0, 'rgba(192,213,225,0)');
        g.addColorStop(0.36, mid);
        g.addColorStop(0.93, tip);
        g.addColorStop(1, 'rgba(220,236,245,0)');
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(2, 64 + offset);
        c.quadraticCurveTo(80, 53 + offset, 120, 42 + offset);
        c.quadraticCurveTo(129, 61 + offset, 119, 84 + offset);
        c.quadraticCurveTo(70, 72 + offset, 2, 64 + offset);
        c.fill();
      }
    } else if (kind === 'rainDrop' || kind === 'rainNear') {
      // A refracted edge and a small lit head; lens-near drops lose the hard contour.
      const soft = kind === 'rainNear';
      for (const [x, y, rx, ry, color] of soft
        ? [
            [63, 64, 62, 44, 'rgba(115,146,166,.40)'],
            [80, 62, 46, 35, 'rgba(218,235,243,.67)'],
            [91, 54, 25, 18, 'rgba(255,255,255,.64)'],
          ]
        : [
            [64, 64, 62, 23, 'rgba(139,171,190,.55)'],
            [81, 67, 44, 33, 'rgba(75,100,115,.56)'],
            [90, 61, 35, 31, 'rgba(226,245,252,.96)'],
            [98, 53, 19, 14, 'rgba(255,255,255,1)'],
          ]) {
        c.save();
        c.translate(x, y);
        c.scale(rx, ry);
        const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
        g.addColorStop(0, color);
        g.addColorStop(soft ? 0.23 : 0.48, color);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = g;
        c.fillRect(-1, -1, 2, 2);
        c.restore();
      }
    } else if (kind === 'rainSplash') {
      c.strokeStyle = 'rgba(225,241,255,.75)';
      c.lineWidth = 2.5;
      c.beginPath();
      c.ellipse(64, 92, 48, 11, 0, 0, TAU);
      c.stroke();
      c.fillStyle = 'rgba(240,248,255,.88)';
      for (const [x, y, rx, ry, angle] of [
        [27, 49, 2.8, 6, -0.65],
        [46, 65, 2, 4, -0.4],
        [83, 47, 2.5, 6, 0.5],
        [101, 60, 2, 4, 0.8],
      ]) {
        c.beginPath();
        c.ellipse(x, y, rx, ry, angle, 0, TAU);
        c.fill();
      }
    } else if (kind === 'seed') {
      c.strokeStyle = 'rgba(255,255,255,.8)';
      c.lineWidth = 1.7;
      c.beginPath();
      c.moveTo(64, 53);
      c.quadraticCurveTo(69, 76, 74, 111);
      c.stroke();
      for (let j = 0; j < 17; j++) {
        const a = Math.PI + (j / 16) * Math.PI,
          x = 64 + Math.cos(a) * 45,
          y = 51 + Math.sin(a) * 38;
        c.beginPath();
        c.moveTo(64, 55);
        c.lineTo(x, y);
        c.stroke();
        c.beginPath();
        c.moveTo(x - 4, y - 5);
        c.lineTo(x, y);
        c.lineTo(x + 4, y - 5);
        c.stroke();
      }
      c.fillStyle = 'rgba(255,239,210,.95)';
      c.beginPath();
      c.ellipse(74, 111, 3, 7, -0.2, 0, TAU);
      c.fill();
    } else if (kind === 'leaf') {
      c.fillStyle = '#fff';
      c.beginPath();
      c.moveTo(63, 10);
      c.lineTo(73, 39);
      c.lineTo(103, 25);
      c.lineTo(96, 52);
      c.lineTo(120, 62);
      c.lineTo(85, 82);
      c.lineTo(88, 99);
      c.lineTo(65, 88);
      c.lineTo(42, 102);
      c.lineTo(44, 83);
      c.lineTo(12, 61);
      c.lineTo(37, 53);
      c.lineTo(28, 26);
      c.lineTo(54, 39);
      c.closePath();
      c.fill();
      c.strokeStyle = 'rgba(98,48,14,.4)';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(62, 23);
      c.lineTo(64, 116);
      c.moveTo(64, 66);
      c.lineTo(40, 49);
      c.moveTo(64, 66);
      c.lineTo(88, 47);
      c.moveTo(64, 78);
      c.lineTo(41, 73);
      c.stroke();
    } else if (kind === 'butterfly') {
      const g = c.createRadialGradient(64, 64, 2, 64, 64, 65);
      g.addColorStop(0, '#fff');
      g.addColorStop(0.4, 'rgba(185,229,255,.95)');
      g.addColorStop(1, 'rgba(72,126,255,.1)');
      c.fillStyle = g;
      for (const sign of [-1, 1]) {
        c.beginPath();
        c.moveTo(64, 66);
        c.bezierCurveTo(64 + sign * 25, 6, 64 + sign * 68, 6, 64 + sign * 49, 54);
        c.bezierCurveTo(64 + sign * 45, 71, 64 + sign * 22, 72, 64, 66);
        c.fill();
        c.beginPath();
        c.moveTo(64, 65);
        c.bezierCurveTo(64 + sign * 54, 67, 64 + sign * 45, 116, 64 + sign * 17, 98);
        c.closePath();
        c.fill();
        c.strokeStyle = 'rgba(240,253,255,.75)';
        c.lineWidth = 1.5;
        c.beginPath();
        c.moveTo(64, 65);
        c.lineTo(64 + sign * 37, 29);
        c.moveTo(64, 65);
        c.lineTo(64 + sign * 26, 88);
        c.stroke();
        c.beginPath();
        c.moveTo(64, 51);
        c.quadraticCurveTo(64 + sign * 7, 37, 64 + sign * 13, 37);
        c.stroke();
      }
      c.fillStyle = 'rgba(230,248,255,.95)';
      c.beginPath();
      c.ellipse(64, 68, 3, 20, 0, 0, TAU);
      c.fill();
    } else if (kind === 'petal') {
      const g = c.createLinearGradient(25, 20, 99, 100);
      g.addColorStop(0, '#fff');
      g.addColorStop(0.5, 'rgba(255,220,235,.95)');
      g.addColorStop(1, 'rgba(206,120,160,.75)');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(35, 22);
      c.bezierCurveTo(80, 3, 121, 43, 88, 83);
      c.bezierCurveTo(70, 110, 46, 105, 28, 112);
      c.bezierCurveTo(39, 77, 6, 47, 35, 22);
      c.fill();
      c.strokeStyle = 'rgba(255,255,255,.25)';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(34, 102);
      c.quadraticCurveTo(80, 60, 58, 23);
      c.stroke();
    } else if (kind === 'bubble') {
      fill(
        [
          [0, 0],
          [0.65, 0],
          [0.79, 0.02],
          [0.88, 0.18],
          [0.93, 0.5],
          [0.96, 0.12],
          [1, 0],
        ],
        64,
        64,
        60,
      );
      c.strokeStyle = 'rgba(255,255,255,.75)';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(64, 64, 52, Math.PI * 1.06, Math.PI * 1.52);
      c.stroke();
      c.strokeStyle = 'rgba(255,255,255,.28)';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(64, 64, 52, 0.14, 1.3);
      c.stroke();
      c.fillStyle = 'rgba(255,255,255,.6)';
      c.beginPath();
      c.ellipse(42, 29, 9, 4, -0.6, 0, TAU);
      c.fill();
    } else if (kind === 'haze') {
      fill(
        [
          [0, 0.8],
          [0.2, 0.55],
          [0.5, 0.19],
          [0.8, 0.035],
          [1, 0],
        ],
        64,
        64,
        64,
      );
    } else if (kind === 'aurora') {
      for (let x = 0; x < 512; x += 2) {
        const y = 104 + Math.sin(x * 0.014) * 35 + Math.cos(x * 0.036) * 12,
          g = c.createLinearGradient(0, y - 82, 0, y + 65);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(0.5, 'rgba(255,255,255,.12)');
        g.addColorStop(0.65, `rgba(255,255,255,${0.45 + 0.25 * Math.sin(x * 0.17) ** 2})`);
        g.addColorStop(0.76, 'rgba(255,255,255,.68)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = g;
        c.fillRect(x, 0, 3, 256);
      }
    } else if (kind === 'sigil' || kind === 'ring') {
      const size = canvas.width,
        center = size / 2,
        radius = size * 0.44;
      c.strokeStyle = 'rgba(255,255,255,.9)';
      c.lineWidth = size / 280;
      for (const ratio of kind === 'sigil' ? [0.42, 0.62, 0.78, 0.93, 1] : [0.86, 1]) {
        c.beginPath();
        c.arc(center, center, radius * ratio, 0, TAU);
        c.stroke();
      }
      const points = kind === 'sigil' ? 12 : 48;
      for (let i = 0; i < points; i++) {
        const a = (i / points) * TAU;
        c.save();
        c.translate(center, center);
        c.rotate(a);
        c.beginPath();
        c.moveTo(radius * 0.94, -size * 0.008);
        c.lineTo(radius * 0.94, size * 0.008);
        c.stroke();
        if (kind === 'sigil') {
          c.beginPath();
          c.moveTo(radius * 0.83, -size * 0.018);
          c.lineTo(radius * 0.89, 0);
          c.lineTo(radius * 0.83, size * 0.018);
          c.lineTo(radius * 0.85, 0);
          c.closePath();
          c.stroke();
          c.beginPath();
          c.moveTo(radius * 0.66, -size * 0.012);
          c.lineTo(radius * 0.72, size * 0.012);
          c.moveTo(radius * 0.66, size * 0.012);
          c.lineTo(radius * 0.72, -size * 0.012);
          c.stroke();
        }
        c.restore();
      }
      if (kind === 'sigil')
        for (let j = 0; j < 2; j++) {
          c.beginPath();
          for (let i = 0; i < 3; i++) {
            const a = (i / 3 + j / 6) * TAU - Math.PI / 2,
              x = center + Math.cos(a) * radius * 0.6,
              y = center + Math.sin(a) * radius * 0.6;
            i ? c.lineTo(x, y) : c.moveTo(x, y);
          }
          c.closePath();
          c.stroke();
        }
    } else if (kind === 'lightning') {
      const rng = randomFor('branching-lightning'),
        points = [[126, 4]];
      let x = 126;
      for (let y = 35; y < 490; y += 29) {
        x += Math.floor(rng() * 65) - 32;
        x = Math.max(34, Math.min(220, x));
        points.push([x, y]);
      }
      const path = (points, width, alpha) => {
        c.strokeStyle = `rgba(255,255,255,${alpha})`;
        c.lineWidth = width;
        c.beginPath();
        points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
        c.stroke();
      };
      path(points, 15, 0.08);
      path(points, 7, 0.22);
      path(points, 2.5, 1);
      for (let i = 3; i < points.length - 2; i += 3) {
        const [x, y] = points[i],
          sign = i % 2 ? 1 : -1,
          branch = [
            [x, y],
            [x + sign * 27, y + 9],
            [x + sign * 17, y + 28],
            [x + sign * 65, y + 54],
          ];
        path(branch, 8, 0.12);
        path(branch, 1.4, 0.9);
      }
    } else if (kind === 'hexagon') {
      fill(
        [
          [0, 0.03],
          [0.72, 0.025],
          [0.9, 0],
          [1, 0],
        ],
        64,
        64,
        60,
      );
      c.strokeStyle = 'rgba(255,255,255,.65)';
      c.lineWidth = 2;
      c.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU,
          x = 64 + Math.cos(a) * 54,
          y = 64 + Math.sin(a) * 54;
        i ? c.lineTo(x, y) : c.moveTo(x, y);
      }
      c.closePath();
      c.stroke();
    } else if (kind === 'paper') {
      c.fillStyle = '#fff';
      c.fillRect(38, 15, 52, 98);
      c.fillStyle = 'rgba(60,40,90,.16)';
      c.fillRect(38, 15, 10, 98);
    }
    return Texture.from(canvas);
  }
  function createLayer(preset, foreground) {
    if (preset.spectacle) return createSpectacleLayer(preset, foreground);
    const stage = engine.gameplay.pixiStage;
    const container = new Container();
    const tickerKey = `BeifengPreset:${preset.id}:${foreground ? 'fg' : 'bg'}:${++serial}`;
    const target = foreground ? stage?.foregroundEffectsContainer : stage?.backgroundEffectsContainer;
    if (!stage || !target) return { container, tickerKey };
    const random = randomFor(preset.id + (foreground ? ':fg' : ':bg'));
    const textures = new Map(),
      particles = [],
      beams = [],
      bursts = [];
    const texture = (kind) => {
      if (!textures.has(kind)) textures.set(kind, drawTexture(kind));
      return textures.get(kind);
    };
    function sprite(shape, tint = 0xffffff, additive = false) {
      const s = new Sprite(texture(shape));
      s.anchor.set(0.5);
      s.tint = tint;
      s.blendMode = additive ? 1 : 0;
      container.addChild(s);
      return s;
    }
    const count = foreground ? Math.ceil(preset.count * 0.6) : Math.floor(preset.count * 0.4);
    const depth = foreground ? 1 : 0.65;
    if (preset.kind === 'sunDust' && !foreground) {
      for (let i = 0; i < 4; i++)
        beams.push({ s: sprite('beam', 0xffe8b3, true), x: 0.06 + i * 0.21, phase: random() * TAU });
    }
    if (preset.kind === 'fireworks') {
      for (let i = 0; i < count; i++) {
        const tint = colors[(i + (foreground ? 0 : 3)) % colors.length],
          bits = [];
        for (let j = 0; j < 72; j++)
          bits.push({
            s: sprite(j % 8 === 0 ? 'star' : 'glow', j % 4 === 0 ? 0xfff1d7 : tint, true),
            tail: sprite('trail', tint, true),
            a: (j / 72) * TAU + random() * 0.05,
            v: 0.5 + random() * 0.5,
            size: 46 + random() * 32,
          });
        bursts.push({
          bits,
          rocket: sprite('trail', tint, true),
          x: 0.15 + random() * 0.7,
          y: 0.22 + random() * 0.33,
          offset: (foreground ? 0 : 0.8) + i * 1.55,
          period: 4.6 + random() * 0.65,
          radius: 590 + random() * 250,
        });
      }
    } else {
      const shapes = {
        fireflies: 'glow',
        sunDust: 'glow',
        dandelion: 'seed',
        leaves: 'leaf',
        butterflies: 'butterfly',
        petals: 'petal',
        bubbles: 'bubble',
        stardust: 'star',
        meteors: 'trail',
        embers: 'glow',
        confetti: 'paper',
      };
      for (let i = 0; i < count; i++) {
        const p = {
          x: random(),
          y: random(),
          phase: random() * TAU,
          speed: 0.65 + random() * 0.7,
          size: random(),
          a: random() * TAU,
          spin: (random() - 0.5) * 1.5,
        };
        let tint = 0xffffff,
          add = false;
        if (preset.kind === 'fireflies') {
          tint = i % 3 === 0 ? 0xc9ff8d : 0xffd879;
          add = true;
        }
        if (preset.kind === 'sunDust') {
          tint = 0xffe9bd;
          add = true;
        }
        if (preset.kind === 'leaves') tint = [0xf6bf57, 0xef8c42, 0xd95737, 0xe6a441][i % 4];
        if (preset.kind === 'butterflies') tint = i % 3 === 0 ? 0xd3b5ff : 0xb2e9ff;
        if (preset.kind === 'petals') tint = [0xffb3d4, 0xef80b2, 0xffd5e9, 0xf8a1c9][i % 4];
        if (preset.kind === 'bubbles') tint = i % 2 ? 0xbbeaff : 0xe4d6ff;
        if (preset.kind === 'stardust') {
          tint = colors[2 + (i % 4)];
          add = true;
        }
        if (preset.kind === 'meteors') {
          tint = i % 2 ? 0xc9d9ff : 0xffe6bd;
          add = true;
          p.head = sprite('glow', tint, true);
        }
        if (preset.kind === 'embers') {
          tint = i % 3 ? 0xff8f36 : 0xffd58a;
          add = true;
        }
        if (preset.kind === 'confetti') tint = colors[i % colors.length];
        p.s = sprite(preset.kind === 'stardust' && i % 3 !== 0 ? 'glow' : shapes[preset.kind], tint, add);
        particles.push(p);
      }
    }
    let elapsed = 0,
      destroyed = false;
    function render() {
      const w = Number(engine.stageWidth || api.stageSize?.width) || 2560,
        h = Number(engine.stageHeight || api.stageSize?.height) || 1440;
      const u = Math.min(w / 2560, h / 1440),
        t = elapsed;
      container.alpha = clamp(t / 0.55) * (foreground ? 1 : 0.66);
      for (const b of beams) {
        b.s.position.set(w * b.x + Math.sin(t * 0.13 + b.phase) * 35 * u, h * 0.35);
        b.s.width = 530 * u;
        b.s.height = 1950 * u;
        b.s.rotation = -0.34;
        b.s.alpha = 0.6 + 0.15 * Math.sin(t * 0.3 + b.phase);
      }
      for (const p of particles) {
        const s = p.s,
          phase = p.phase,
          drift = Math.sin(t * 0.7 + phase),
          z = depth * u;
        let x = p.x * w,
          y = p.y * h,
          size = 30,
          alpha = 0.8,
          rotation = p.a,
          flip = 1;
        switch (preset.kind) {
          case 'fireflies':
            x += Math.sin(t * 0.36 * p.speed + phase) * 100 * u;
            y += Math.cos(t * 0.29 * p.speed + phase) * 65 * u;
            size = 32 + p.size * 36;
            alpha = 0.18 + 0.82 * Math.pow(0.5 + 0.5 * Math.sin(t * 1.25 + phase), 2);
            break;
          case 'sunDust':
            x = wrap(p.x * w + t * 12 * p.speed * u, w + 100 * u) - 50 * u;
            y += Math.sin(t * 0.23 + phase) * 45 * u - t * 2 * u;
            y = wrap(y + 50 * u, h + 100 * u) - 50 * u;
            size = 10 + p.size * 22;
            alpha = 0.24 + 0.45 * (0.5 + 0.5 * Math.sin(t * 0.8 + phase));
            break;
          case 'dandelion':
            x = wrap(p.x * (w + 160 * u) + t * 43 * p.speed * u, w + 160 * u) - 80 * u;
            y = wrap(p.y * (h + 120 * u) - t * 12 * p.speed * u + drift * 24 * u, h + 120 * u) - 60 * u;
            size = 55 + p.size * 55;
            rotation = Math.sin(t * 0.6 + phase) * 0.42 + 0.2;
            alpha = 0.5 + p.size * 0.45;
            break;
          case 'leaves':
            x = wrap(p.x * (w + 180 * u) + t * 31 * p.speed * u + drift * 85 * u, w + 180 * u) - 90 * u;
            y = wrap(p.y * (h + 180 * u) + t * 91 * p.speed * u, h + 180 * u) - 90 * u;
            size = 54 + p.size * 52;
            rotation = p.a + t * p.spin;
            flip = 0.25 + 0.75 * Math.abs(Math.cos(t * 1.8 + phase));
            break;
          case 'butterflies':
            x =
              wrap(p.x * (w + 180 * u) + t * 36 * p.speed * u + Math.sin(t * 0.6 + phase) * 150 * u, w + 180 * u) -
              90 * u;
            y = wrap(p.y * (h + 150 * u) - t * 13 * u + Math.cos(t * 0.9 + phase) * 65 * u, h + 150 * u) - 75 * u;
            size = 84 + p.size * 52;
            rotation = Math.sin(t * 0.7 + phase) * 0.4;
            flip = 0.16 + 0.84 * Math.abs(Math.sin(t * (7 + p.speed) + phase));
            alpha = 0.6 + p.size * 0.35;
            break;
          case 'petals':
            x = wrap(p.x * (w + 150 * u) + t * 42 * p.speed * u + drift * 52 * u, w + 150 * u) - 75 * u;
            y = wrap(p.y * (h + 150 * u) + t * 70 * p.speed * u, h + 150 * u) - 75 * u;
            size = 32 + p.size * 43;
            rotation = p.a + t * p.spin * 0.65;
            flip = 0.25 + 0.75 * Math.abs(Math.cos(t * 1.6 + phase));
            break;
          case 'bubbles':
            x += Math.sin(t * 0.55 + phase) * 50 * u;
            y = h + 100 * u - wrap((1 - p.y) * (h + 200 * u) + t * 55 * p.speed * u, h + 200 * u);
            size = 52 + p.size * 115;
            alpha = 0.25 + p.size * 0.45;
            rotation = 0;
            break;
          case 'stardust':
            x += Math.sin(t * 0.27 + phase) * 68 * u;
            y = wrap(p.y * (h + 100 * u) - t * 18 * p.speed * u, h + 100 * u) - 50 * u;
            size = 23 + p.size * 38;
            alpha = Math.pow(0.5 + 0.5 * Math.sin(t * 1.7 + phase), 2) * 0.85;
            rotation = t * 0.12 + p.a;
            break;
          case 'meteors': {
            const duration = 2.3,
              cycle = 4.3 + p.speed,
              q = wrap(t + p.y * cycle, cycle) / duration;
            alpha = q < 1 ? Math.sin(q * Math.PI) * 0.88 : 0;
            x = (0.3 + p.x * 0.7) * w - q * w * 0.48;
            y = (0.02 + p.size * 0.2) * h + q * h * 0.54;
            const length = (480 + p.size * 380) * u,
              angle = Math.atan2(h * 0.54, -w * 0.48);
            s.position.set(x - Math.cos(angle) * length * 0.5, y - Math.sin(angle) * length * 0.5);
            s.width = length;
            s.height = (32 + p.size * 24) * u;
            s.rotation = angle;
            s.alpha = alpha;
            p.head.position.set(x, y);
            p.head.width = p.head.height = 90 * u;
            p.head.alpha = alpha;
            continue;
          }
          case 'embers':
            x += Math.sin(t * 0.8 + phase) * 65 * u + t * 13 * u;
            x = wrap(x + 60 * u, w + 120 * u) - 60 * u;
            y = h + 70 * u - wrap((1 - p.y) * (h + 140 * u) + t * 93 * p.speed * u, h + 140 * u);
            size = 21 + p.size * 28;
            alpha = (0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * 4 + phase))) * clamp(y / (h * 0.28));
            break;
          case 'confetti':
            x = wrap(p.x * (w + 120 * u) + t * 13 * u + Math.sin(t * 1.1 + phase) * 70 * u, w + 120 * u) - 60 * u;
            y = wrap(p.y * (h + 160 * u) + t * 138 * p.speed * u, h + 160 * u) - 80 * u;
            size = 26 + p.size * 25;
            rotation = p.a + t * p.spin * 2;
            flip = 0.14 + 0.86 * Math.abs(Math.cos(t * 4 + phase));
            alpha = 0.8;
            break;
        }
        s.position.set(x, y);
        s.rotation = rotation;
        s.width = size * z * flip;
        s.height = size * z;
        s.alpha = alpha;
      }
      for (const b of bursts) {
        const age = wrap(t + b.offset, b.period),
          launch = 0.85,
          burst = 3.7;
        const x = b.x * w,
          y = b.y * h,
          rocket = b.rocket;
        rocket.alpha = age < launch ? Math.sin((age / launch) * Math.PI) : 0;
        rocket.position.set(x, h - (h - y) * (age / launch));
        rocket.rotation = -Math.PI / 2;
        rocket.width = 300 * u;
        rocket.height = 30 * u;
        const q = (age - launch) / burst,
          active = q >= 0 && q < 1;
        const spread = b.radius * u * (1 - Math.exp(-Math.max(q, 0) * 3.2));
        for (const bit of b.bits) {
          const s = bit.s,
            tail = bit.tail;
          s.visible = tail.visible = active;
          if (!active) continue;
          s.position.set(x + Math.cos(bit.a) * spread * bit.v, y + Math.sin(bit.a) * spread * bit.v + q * q * 165 * u);
          s.width = s.height = bit.size * u * (1 - q * 0.5);
          s.alpha = Math.pow(1 - q, 1.3) * (0.65 + 0.35 * Math.sin(q * 36 + bit.a) ** 2);
          const speed = b.radius * u * 3.2 * Math.exp(-q * 3.2) * bit.v,
            angle = Math.atan2(Math.sin(bit.a) * speed + q * 330 * u, Math.cos(bit.a) * speed),
            length = (50 + 180 * (1 - q)) * u * bit.v;
          tail.position.set(
            s.position.x - Math.cos(angle) * length * 0.5,
            s.position.y - Math.sin(angle) * length * 0.5,
          );
          tail.rotation = angle;
          tail.width = length;
          tail.height = 14 * u;
          tail.alpha = Math.pow(1 - q, 1.7) * 0.95;
        }
      }
    }
    const originalDestroy = container.destroy.bind(container);
    container.destroy = function () {
      if (destroyed) return;
      destroyed = true;
      stage.removeAnimation(tickerKey);
      if (container.parent) container.parent.removeChild(container);
      originalDestroy({ children: true, texture: false, baseTexture: false });
      for (const t of textures.values()) t.destroy(true);
      textures.clear();
      particles.length = 0;
      beams.length = 0;
      bursts.length = 0;
    };
    target.addChild(container);
    render();
    stage.registerAnimation(
      {
        setStartState: () => {},
        setEndState: () => {},
        tickerFunc: (delta) => {
          if (destroyed || !Number.isFinite(delta) || delta <= 0) return;
          elapsed += delta / 60;
          render();
        },
      },
      tickerKey,
    );
    return { container, tickerKey };
  }
  function createSpectacleLayer(preset, foreground) {
    const stage = engine.gameplay.pixiStage,
      container = new Container(),
      tickerKey = `BeifengSpectacle:${preset.id}:${foreground ? 'fg' : 'bg'}:${++serial}`;
    const target = foreground ? stage?.foregroundEffectsContainer : stage?.backgroundEffectsContainer;
    if (!stage || !target) return { container, tickerKey };
    const rng = randomFor(preset.id + (foreground ? ':fg' : ':bg')),
      textures = new Map(),
      particles = [],
      decor = [];
    const kind = preset.kind,
      frontShare = kind === 'downpour2' ? 0.21 : 0.6;
    const count = foreground ? Math.ceil(preset.count * frontShare) : Math.floor(preset.count * (1 - frontShare));
    function sprite(shape, tint = 0xffffff, additive = true) {
      if (!textures.has(shape)) textures.set(shape, drawTexture(shape));
      const s = new Sprite(textures.get(shape));
      s.anchor.set(0.5);
      s.tint = tint;
      s.blendMode = additive ? 1 : 0;
      container.addChild(s);
      return s;
    }
    function decoration(shape, tint, n, role) {
      for (let i = 0; i < n; i++)
        decor.push({
          s: sprite(shape, tint instanceof Array ? tint[i % tint.length] : tint),
          i,
          role,
          phase: rng() * TAU,
        });
    }
    if (kind === 'galaxy') {
      decoration('haze', [0x864dff, 0x487fff, 0xff78cf], 4, 'nebula');
      decoration('haze', 0xd5b8ff, 1, 'core');
    }
    if (kind === 'aurora') {
      decoration('aurora', [0x52ffcb, 0x57bcff, 0x9f72ff], foreground ? 2 : 3, 'curtain');
      decoration('haze', 0x48e6c5, 2, 'horizon');
    }
    if (kind === 'magic') {
      decoration('sigil', foreground ? 0xffd47d : 0xa58cff, 1, 'sigil');
      decoration('ring', [0xffedb5, 0xc39bff], 2, 'magicRing');
      decoration('haze', 0xcba0ff, 1, 'core');
    }
    if ((kind === 'downpour' || kind === 'downpour2') && !foreground) decoration('haze', 0xc5d8e4, 5, 'rainMist');
    if (kind === 'thunder') {
      decoration('lightning', [0xc5ddff, 0xc0b6ff], 2, 'bolt');
      decoration('haze', 0xb4caff, 1, 'flash');
    }
    if (kind === 'goldenStage') {
      decoration('spotlight', [0xffd15d, 0xfff2b0], foreground ? 4 : 5, 'spotlight');
      decoration('haze', 0xffbd4e, 2, 'footlight');
    }
    if (kind === 'prism') {
      decoration('haze', [0xff719e, 0x6498ff, 0xa083ff], 3, 'nebula');
    }
    if (kind === 'butterflyDream') {
      decoration('haze', [0x54a5ff, 0xc78bff], 2, 'nebula');
    }
    if (kind === 'warp') {
      decoration('ring', [0x82edff, 0x996fff], foreground ? 2 : 3, 'warpRing');
      decoration('haze', 0x8b6eff, 1, 'core');
    }
    for (let i = 0; i < count; i++) {
      const p = { x: rng(), y: rng(), z: rng(), phase: rng() * TAU, speed: 0.65 + rng() * 0.7, i };
      let shape = 'glow',
        tint = colors[2 + (i % 4)],
        add = true;
      if (kind === 'galaxy') {
        shape = i % 11 === 0 ? 'star' : 'glow';
        tint = [0xa4baff, 0xe7ccff, 0xffb9e0, 0x8de4ff][i % 4];
      }
      if (kind === 'aurora') {
        shape = i % 9 === 0 ? 'star' : 'glow';
        tint = 0xc8faff;
      }
      if (kind === 'magic') {
        shape = i % 5 ? 'glow' : 'star';
        tint = i % 3 ? 0xffdc8f : 0xc3a1ff;
      }
      if (kind === 'downpour2') {
        p.depth = foreground ? 0.46 + 0.54 * p.z : 0.06 + 0.39 * p.z;
        shape = foreground ? (p.depth > 0.92 ? 'rainNear' : 'rainDrop') : 'rainThread';
        tint = foreground ? 0xf1f9ff : 0xe3f0f6;
        add = false;
        if (i % (foreground ? 4 : 12) === 0 && p.depth < 0.92) {
          p.splash = sprite('rainSplash', 0xd4e6f1, false);
          p.splash.anchor.set(0.5, 92 / 128);
        }
      }
      if (kind === 'downpour') {
        shape = 'trail';
        tint = foreground ? 0xe1eff8 : 0xadc1d0;
        add = false;
        if (foreground && i % 4 === 0) {
          p.splash = sprite('rainSplash', 0xd4e6f1, false);
          p.splash.anchor.set(0.5, 92 / 128);
        }
      }
      if (kind === 'thunder') {
        shape = 'trail';
        tint = 0xb0d4ff;
      }
      if (kind === 'goldenStage') {
        shape = i % 4 ? 'glow' : 'star';
        tint = i % 4 ? 0xffcd65 : 0xfff4c7;
      }
      if (kind === 'meteorStorm' || kind === 'warp') {
        shape = 'trail';
        tint = [0xb1edff, 0xd9b4ff, 0xffdca8][i % 3];
        p.head = sprite('glow', tint);
      }
      if (kind === 'prism') {
        shape = i % 3 ? 'bubble' : 'hexagon';
        tint = colors[i % colors.length];
        p.halo = sprite('haze', tint);
      }
      if (kind === 'petalStorm') {
        shape = 'petal';
        tint = [0xffa0c5, 0xffd0e5, 0xf881b8, 0xffb0d8][i % 4];
        add = false;
      }
      if (kind === 'butterflyDream') {
        shape = 'butterfly';
        tint = [0x9aeaff, 0xd5b0ff, 0xffc0eb][i % 3];
        add = false;
        p.halo = sprite('glow', tint);
      }
      p.s = sprite(shape, tint, add);
      particles.push(p);
    }
    // Integral of the crosswind, so rain and impact points agree at any frame rate.
    const rainWind = (t) => 0.23 * t + 0.13 * (1 - Math.cos(t * 0.83)) + 0.02 * Math.sin(t * 1.7);
    let elapsed = 0,
      destroyed = false;
    function render() {
      const w = Number(engine.stageWidth || api.stageSize?.width) || 2560,
        h = Number(engine.stageHeight || api.stageSize?.height) || 1440,
        u = Math.min(w / 2560, h / 1440),
        t = elapsed;
      const cx = w * 0.5,
        cy = h * 0.46,
        depth = foreground ? 1 : 0.72;
      const wind = kind === 'downpour' || kind === 'downpour2' ? rainWind(t) : 0;
      const rainSlope = kind === 'downpour2' ? 0.23 + 0.1079 * Math.sin(t * 0.83) + 0.034 * Math.cos(t * 1.7) : 0;
      const rainAngle =
        kind === 'downpour'
          ? Math.PI / 2 + Math.atan(0.23 + 0.1079 * Math.sin(t * 0.83) + 0.034 * Math.cos(t * 1.7))
          : 0;
      container.alpha = clamp(t / 0.65) * (foreground ? 1 : kind === 'downpour2' ? 0.94 : 0.65);
      for (const d of decor) {
        const s = d.s,
          i = d.i,
          phase = d.phase;
        switch (d.role) {
          case 'nebula':
            s.position.set(cx + Math.sin(t * 0.11 + phase) * w * 0.27, cy + Math.cos(t * 0.14 + phase) * h * 0.3);
            s.width = (1400 + i * 160) * u;
            s.height = (900 + i * 70) * u;
            s.rotation = t * 0.04 + phase;
            s.alpha = kind === 'prism' ? 0.21 : 0.16;
            break;
          case 'core':
            s.position.set(cx, cy);
            s.width = s.height = (kind === 'galaxy' ? 900 : kind === 'warp' ? 1000 : 1200) * u;
            s.alpha = kind === 'magic' ? 0.18 : 0.3;
            break;
          case 'curtain':
            s.position.set(cx + Math.sin(t * 0.16 + phase) * w * 0.08, h * (0.12 + i * 0.13));
            s.width = w * 1.35;
            s.height = h * (0.8 + i * 0.06);
            s.rotation = Math.sin(t * 0.1 + phase) * 0.13;
            s.alpha = 0.58 + 0.15 * Math.sin(t * 0.3 + phase);
            break;
          case 'horizon':
            s.position.set(w * (0.2 + i * 0.6), h * 0.27);
            s.width = w * 0.85;
            s.height = h * 0.6;
            s.alpha = 0.15;
            break;
          case 'sigil': {
            const unfold = 0.15 + 0.85 * (1 - Math.exp(-t * 2));
            s.position.set(cx, h * 0.58);
            s.width = 1400 * u * unfold;
            s.height = 1000 * u * unfold;
            s.rotation = (foreground ? 1 : -1) * t * 0.12;
            s.alpha = 0.66 + 0.15 * Math.sin(t * 1.2);
            break;
          }
          case 'magicRing':
            s.position.set(cx, h * 0.58);
            s.width = (1650 + i * 250) * u;
            s.height = (1080 + i * 130) * u;
            s.rotation = t * (i ? -0.2 : 0.17);
            s.alpha = 0.42;
            break;
          case 'rainMist':
            s.position.set(
              (w * (i + 0.5)) / 5 + w * 0.09 * Math.sin(t * 0.48 + phase),
              h * (0.89 + 0.06 * Math.sin(t * 0.32 + phase)),
            );
            s.width = w * (0.55 + i * 0.04);
            s.height = h * (0.21 + 0.04 * Math.cos(t * 0.6 + phase));
            s.alpha = 0.23;
            break;
          case 'bolt': {
            const period = 3.5 + i * 0.6,
              age = wrap(t + i * 1.7 + (foreground ? 0 : 1.1), period),
              q = age / 0.8;
            const strike = Math.floor((t + i * 1.7 + (foreground ? 0 : 1.1)) / period);
            s.position.set(w * (0.16 + wrap(strike * 0.29 + i * 0.43 + (foreground ? 0.1 : 0), 0.7)), h * 0.36);
            s.width = 620 * u;
            s.height = 1160 * u;
            s.rotation = (i ? 1 : -1) * 0.14;
            s.alpha = q < 1 ? Math.sin(q * Math.PI) * (0.75 + 0.25 * Math.cos(q * TAU * 1.5)) : 0;
            break;
          }
          case 'flash': {
            const q = wrap(t + (foreground ? 0 : 1.1), 3.5) / 0.8;
            s.position.set(cx, h * 0.22);
            s.width = w * 2.1;
            s.height = h * 1.9;
            s.alpha = q < 1 ? Math.sin(q * Math.PI) * 0.22 : 0;
            break;
          }
          case 'spotlight':
            s.anchor.set(0.5, 0);
            s.position.set(w * (0.13 + i * 0.22), h * 1.04);
            s.width = 900 * u;
            s.height = 2500 * u;
            s.rotation = Math.PI + Math.sin(t * 0.35 + phase) * 0.58;
            s.alpha = 0.9;
            break;
          case 'footlight':
            s.position.set(w * (0.2 + i * 0.6), h * 1.04);
            s.width = 1100 * u;
            s.height = 800 * u;
            s.alpha = 0.42;
            break;
          case 'warpRing': {
            const q = wrap(t * 0.13 + i * 0.23 + (foreground ? 0 : 0.11), 1);
            s.position.set(cx, cy);
            s.width = (160 + q * q * 3400) * u;
            s.height = s.width * 0.68;
            s.rotation = t * 0.12;
            s.alpha = Math.sin(q * Math.PI) * 0.36;
            break;
          }
        }
      }
      for (const p of particles) {
        const s = p.s,
          phase = p.phase;
        let x = p.x * w,
          y = p.y * h,
          size = 35,
          alpha = 0.8,
          rotation = 0,
          flip = 1;
        switch (kind) {
          case 'galaxy': {
            const r = (70 + p.x * 1250) * u,
              a = phase * 0.16 + ((p.i % 4) * TAU) / 4 + p.x * 7 + t * (0.11 + 0.18 * (1 - p.x));
            x = cx + Math.cos(a) * r;
            y = cy + Math.sin(a) * r * 0.57;
            size = 20 + p.z * 42;
            alpha = 0.35 + 0.65 * Math.sin(t * 1.2 + phase) ** 2;
            rotation = t * 0.2;
            break;
          }
          case 'aurora':
            x += Math.sin(t * 0.2 + phase) * 35 * u;
            size = 18 + p.z * 28;
            alpha = 0.25 + 0.5 * Math.sin(t + phase) ** 2;
            break;
          case 'magic': {
            const q = wrap(p.x + t * 0.06 * p.speed, 1),
              a = phase + t * (0.2 + p.z * 0.3),
              r = (450 + q * 650) * u;
            x = cx + Math.cos(a) * r;
            y = h * 0.58 + Math.sin(a) * r * 0.5 - q * q * 360 * u;
            size = 24 + p.z * 40;
            alpha = Math.sin(q * Math.PI) * 0.9;
            rotation = a;
            break;
          }
          case 'downpour2': {
            const z = p.depth,
              speed = (670 + 2350 * z) * (0.86 + 0.21 * p.speed) * u,
              margin = 150 * u;
            const ground = p.splash ? h * (0.66 + 0.33 * z) : h + margin,
              fall = (ground + margin) / speed;
            const cycle = fall + (p.splash ? 0.17 : 0),
              age = wrap(t + p.y * cycle, cycle),
              impact = p.splash && age >= fall;
            const q = Math.min(age / fall, 1),
              approach = 0.05 + 0.23 * z,
              zoom = 1 / (1 - approach * q);
            const lane =
              wrap(p.x * (w + 2 * margin) - speed * (impact ? rainWind(t - age + fall) : wind), w + 2 * margin) -
              margin -
              cx;
            x = cx + lane * zoom;
            y = -margin + (ground + margin) * (1 - approach) * q * zoom;
            s.visible = !impact;
            s.position.set(x, y);
            s.rotation = Math.atan2(1 - approach, (lane * approach) / (ground + margin) - rainSlope / zoom);
            s.width = (foreground ? (35 + 91 * z * z) * (0.74 + 0.34 * p.speed) : 54 + 65 * p.z) * zoom * u;
            s.height = (foreground ? 3 + 13 * z * z + (z > 0.92 ? 7 : 0) : 4.5 + 5.5 * p.z) * zoom * u;
            s.alpha = foreground ? (z > 0.92 ? 0.38 : 0.55 + 0.17 * z) : 0.62 + 0.28 * p.z;
            if (p.splash) {
              const b = p.splash;
              b.visible = !!impact;
              if (impact) {
                const f = (age - fall) / 0.17;
                b.position.set(x, ground);
                b.width = (12 + 58 * f) * z * zoom * u;
                b.height = (8 + 44 * Math.sin(f * Math.PI)) * z * zoom * u;
                b.alpha = (0.38 + 0.5 * z) * (1 - f);
              }
            }
            continue;
          }
          case 'downpour': {
            const speed = (foreground ? 2100 : 1250) * (0.74 + 0.55 * p.z) * u,
              margin = 120 * u;
            const ground = p.splash ? h * (0.78 + 0.21 * p.z) : h + margin,
              fall = (ground + margin) / speed;
            const cycle = fall + (p.splash ? 0.17 : 0),
              age = wrap(t + p.y * cycle, cycle),
              impact = p.splash && age >= fall;
            x =
              wrap(p.x * (w + margin) - speed * (impact ? rainWind(t - age + fall) : wind), w + margin) - margin * 0.5;
            s.visible = !impact;
            s.position.set(x, age * speed - margin);
            s.rotation = rainAngle;
            s.width = (foreground ? 60 + 100 * p.z : 26 + 42 * p.z) * u;
            s.height = (foreground ? 5 + 7 * p.z : 3 + 4 * p.z) * u;
            s.alpha = (foreground ? 0.66 : 0.53) + 0.24 * p.z;
            if (p.splash) {
              const b = p.splash;
              b.visible = !!impact;
              if (impact) {
                const q = (age - fall) / 0.17;
                b.position.set(x, ground);
                b.width = (12 + 58 * q) * u;
                b.height = (8 + 44 * Math.sin(q * Math.PI)) * u;
                b.alpha = 0.82 * (1 - q);
              }
            }
            continue;
          }
          case 'thunder': {
            const q = wrap(p.y + t * 0.38 * p.speed, 1);
            x = wrap(p.x * w - q * 250 * u, w);
            y = q * (h + 200 * u) - 100 * u;
            s.position.set(x, y);
            s.width = (65 + p.z * 120) * u;
            s.height = (2 + p.z * 3) * u;
            s.rotation = 1.83;
            s.alpha = 0.3 + p.z * 0.4;
            continue;
          }
          case 'goldenStage':
            x = wrap(p.x * w + Math.sin(t * 0.5 + phase) * 85 * u, w);
            y = h + 80 * u - wrap(p.y * (h + 160 * u) + t * (55 + p.z * 70) * u, h + 160 * u);
            size = 25 + p.z * 52;
            alpha = 0.3 + 0.7 * Math.sin(t * 1.6 + phase) ** 2;
            rotation = t * 0.25;
            break;
          case 'meteorStorm': {
            const q = wrap(p.y + t * 0.3 * p.speed, 1);
            x = (0.15 + p.x * 1.3 - q * 0.9) * w;
            y = (-0.25 + q * 1.6) * h;
            alpha = Math.sin(q * Math.PI);
            const angle = Math.atan2(h * 1.6, -w * 0.9),
              length = (580 + p.z * 420) * u;
            s.position.set(x - Math.cos(angle) * length * 0.5, y - Math.sin(angle) * length * 0.5);
            s.width = length;
            s.height = (25 + p.z * 38) * u;
            s.rotation = angle;
            s.alpha = alpha;
            p.head.position.set(x, y);
            p.head.width = p.head.height = (70 + p.z * 65) * u;
            p.head.alpha = alpha;
            continue;
          }
          case 'prism':
            x = wrap(p.x * (w + 450 * u) + Math.sin(t * 0.2 + phase) * 150 * u + t * 18 * u, w + 450 * u) - 225 * u;
            y = h + 250 * u - wrap(p.y * (h + 500 * u) + t * (20 + p.z * 38) * u, h + 500 * u);
            size = 110 + p.z * 440;
            alpha = 0.24 + p.z * 0.42;
            rotation = t * 0.05 + phase;
            p.halo.position.set(x, y);
            p.halo.width = p.halo.height = size * u * 1.2;
            p.halo.alpha = 0.22 + p.z * 0.18;
            break;
          case 'petalStorm': {
            const q = wrap(p.x + t * 0.045 * p.speed, 1),
              a = phase + t * (0.45 + p.z * 0.4) + q * 4,
              r = (150 + q * 1550) * u;
            x = cx + Math.cos(a) * r;
            y = cy + Math.sin(a) * r * 0.6;
            size = 35 + q * 100;
            alpha = Math.sin(q * Math.PI) * 0.95;
            rotation = a + t * p.speed;
            flip = 0.2 + 0.8 * Math.abs(Math.cos(t * 3 + phase));
            break;
          }
          case 'butterflyDream': {
            const a = phase + t * 0.18 * p.speed;
            x = cx + Math.sin(a) * (w * 0.42) * (0.25 + p.x * 0.75);
            y = cy + Math.sin(a * 2 + t * 0.16) * (h * 0.4) * (0.35 + p.y * 0.65);
            size = 48 + p.z * 86;
            rotation = Math.sin(a) * 0.5;
            flip = 0.16 + 0.84 * Math.abs(Math.sin(t * (7 + p.speed) + phase));
            alpha = 0.5 + p.z * 0.45;
            p.halo.position.set(x, y);
            p.halo.width = p.halo.height = size * 1.8 * u;
            p.halo.alpha = 0.26;
            break;
          }
          case 'warp': {
            const q = wrap(p.x + t * 0.24 * p.speed, 1),
              a = phase + t * 0.018,
              r = (10 + q * q * 1750) * u;
            x = cx + Math.cos(a) * r;
            y = cy + Math.sin(a) * r * 0.65;
            const angle = Math.atan2(Math.sin(a) * 0.65, Math.cos(a)),
              length = (8 + q * q * q * 780) * u;
            alpha = Math.sin(q * Math.PI) * 0.9;
            s.position.set(x - Math.cos(angle) * length * 0.5, y - Math.sin(angle) * length * 0.5);
            s.width = length;
            s.height = (3 + q * 18) * u;
            s.rotation = angle;
            s.alpha = alpha;
            p.head.position.set(x, y);
            p.head.width = p.head.height = (12 + q * 50) * u;
            p.head.alpha = alpha;
            continue;
          }
        }
        s.position.set(x, y);
        s.width = size * u * depth * flip;
        s.height = size * u * depth;
        s.alpha = alpha;
        s.rotation = rotation;
      }
    }
    const originalDestroy = container.destroy.bind(container);
    container.destroy = function () {
      if (destroyed) return;
      destroyed = true;
      stage.removeAnimation(tickerKey);
      if (container.parent) container.parent.removeChild(container);
      originalDestroy({ children: true, texture: false, baseTexture: false });
      for (const texture of textures.values()) texture.destroy(true);
      textures.clear();
      particles.length = 0;
      decor.length = 0;
    };
    target.addChild(container);
    render();
    stage.registerAnimation(
      {
        setStartState: () => {},
        setEndState: () => {},
        tickerFunc: (delta) => {
          if (destroyed || !Number.isFinite(delta) || delta <= 0) return;
          elapsed += delta / 60;
          render();
        },
      },
      tickerKey,
    );
    return { container, tickerKey };
  }
  for (const preset of catalog)
    register(preset.id, { fg: () => createLayer(preset, true), bg: () => createLayer(preset, false) });
}

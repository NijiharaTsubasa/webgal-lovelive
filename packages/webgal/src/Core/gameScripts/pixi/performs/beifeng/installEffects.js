// From 北风猫 WebGAL 1.2, assets/index-CqRG6ihg.js (SHA-256 541c68b1084717eac81a88ac9e44f678c3c3cf5563df858c2aefd0c75162de6e).
// Native Pixi effects use the engine ticker for playback and video capture.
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
    if (
      [
        'branch',
        'mist',
        'crowd',
        'dustBand',
        'filmGate',
        'darkEdge',
        'glassArc',
        'spiral',
        'filmDust',
        'scan',
      ].includes(kind)
    ) {
      canvas.width = 512;
      canvas.height = ['mist', 'crowd', 'dustBand', 'branch'].includes(kind) ? 256 : 512;
    }
    if (['streak', 'comet', 'skyLine', 'jet', 'spike', 'ink'].includes(kind)) {
      canvas.width = 512;
      canvas.height = 64;
    }
    if (kind === 'boltA' || kind === 'boltB') {
      canvas.width = 512;
      canvas.height = 768;
    }
    if (kind === 'scratch' || kind === 'spindle') {
      canvas.width = 48;
      canvas.height = 512;
    }
    if (kind === 'butterfly' || kind === 'moth' || kind === 'dial') {
      canvas.width = canvas.height = kind === 'dial' ? 768 : 192;
    }
    const c = canvas.getContext('2d');
    if (!c) throw new Error('无法创建预制特效纹理');
    const fill = (stops, x, y, r) => {
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      for (const [at, alpha] of stops) g.addColorStop(at, `rgba(255,255,255,${alpha})`);
      c.fillStyle = g;
      c.fillRect(0, 0, canvas.width, canvas.height);
    };
    const stops = (g, pairs) => {
      for (const [pos, color] of pairs) g.addColorStop(pos, color);
      return g;
    };
    const rng = randomFor('texture/' + kind);
    if (kind === 'glow' || kind === 'star' || kind === 'firefly' || kind === 'glint') {
      fill(
        [
          [0, 1],
          [0.065, 1],
          [0.125, 0.83],
          [0.21, 0.42],
          [0.39, 0.17],
          [0.68, 0.05],
          [1, 0],
        ],
        64,
        64,
        64,
      );
      if (kind === 'firefly') {
        c.fillStyle = '#fff';
        c.beginPath();
        c.ellipse(64, 64, 4, 5, -0.35, 0, TAU);
        c.fill();
        c.fillStyle = 'rgba(255,255,200,.24)';
        for (const d of [-1, 1]) {
          c.beginPath();
          c.ellipse(64 + 6 * d, 60, 3, 7, 0.78 * d, 0, TAU);
          c.fill();
        }
      } else if (kind !== 'glow') {
        c.translate(64, 64);
        for (let j = 0; j < 8; j++) {
          const len = j % 2 ? 20 : j % 4 ? 39 : 60;
          c.fillStyle = j % 2 ? 'rgba(255,255,255,.46)' : '#fff';
          c.beginPath();
          c.moveTo(-5, 0);
          c.quadraticCurveTo(-1, -6, 0, -len);
          c.quadraticCurveTo(1, -6, 5, 0);
          c.fill();
          c.rotate(TAU / 8);
        }
        if (kind === 'glint') {
          c.lineWidth = 1.5;
          c.strokeStyle = 'rgba(255,255,255,.6)';
          c.beginPath();
          c.arc(0, 0, 17, 0, TAU);
          c.stroke();
        }
      }
    } else if (['streak', 'comet', 'skyLine', 'jet'].includes(kind)) {
      c.fillStyle = stops(c.createLinearGradient(0, 0, 512, 0), [
        [0, '#ffffff00'],
        [0.32, '#ffffff17'],
        [0.8, '#ffffff94'],
        [0.98, '#fffffffb'],
        [1, '#ffffff00'],
      ]);
      for (const spread of [29, 17, 9, 4, 2.5]) {
        c.globalAlpha = spread > 18 ? 0.16 : spread > 12 ? 0.24 : spread > 5 ? 0.51 : 0.98;
        c.beginPath();
        c.moveTo(0, 32);
        c.quadraticCurveTo(361, 32 - spread, 505, 32 - spread * 0.52);
        c.quadraticCurveTo(517, 32, 505, 32 + spread * 0.52);
        c.quadraticCurveTo(361, 32 + spread, 0, 32);
        c.fill();
      }
      if (kind === 'comet' || kind === 'skyLine')
        for (let i = 0; i < 80; i++) {
          const x = rng();
          c.globalAlpha = (0.14 + rng() * 0.8) * x;
          c.fillRect(20 + x * 473, 32 + (rng() - 0.5) * (1.1 - x) * 46, 1 + 9 * rng(), 0.6 + 2 * rng());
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
      const spot = kind === 'spotlight';
      for (let y = 0; y < 512; y += 2) {
        const t = y / 512,
          half = spot ? 5 + 58 * t : 39 + 24 * t,
          a = spot ? 0.98 * Math.pow(1 - t, 0.63) * clamp(t * 65) : 0.93 * (1 - t) ** 1.05;
        c.fillStyle = stops(c.createLinearGradient(64 - half, 0, 64 + half, 0), [
          [0, '#ffffff00'],
          [0.19, '#ffffff6a'],
          [0.5, '#ffffffe7'],
          [0.81, '#ffffff65'],
          [1, '#ffffff00'],
        ]);
        c.globalAlpha = a;
        c.fillRect(0, y, 128, 2);
      }
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-atop';
      c.strokeStyle = 'rgba(255,255,255,.45)';
      for (let i = 0; i < 17; i++) {
        const x = rng() - 0.5;
        c.lineWidth = 1 + rng() * 3;
        c.beginPath();
        c.moveTo(64 + x * (spot ? 9 : 82), 0);
        c.lineTo(64 + x * 125, 512);
        c.stroke();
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
      c.shadowColor = '#52330fbf';
      c.shadowBlur = 2;
      c.lineCap = 'round';
      c.strokeStyle = '#70432a98';
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(64, 53);
      c.quadraticCurveTo(67, 83, 78, 111);
      c.stroke();
      c.lineWidth = 1.5;
      c.strokeStyle = '#fff7dc';
      c.stroke();
      c.fillStyle = '#e5ab57';
      c.beginPath();
      c.ellipse(78, 111, 2.7, 9, -0.35, 0, TAU);
      c.fill();
      for (let i = 0; i < 52; i++) {
        const a = (TAU * i) / 52,
          r = 0.7 + rng() * 0.28,
          x = 63 + Math.cos(a) * r * 59,
          y = 32 + Math.sin(a) * r * 20 + rng() * 4;
        c.lineWidth = 1.25 + 1.1 * rng();
        c.strokeStyle = 'rgba(255,253,235,' + (0.35 + 0.64 * rng()) + ')';
        c.beginPath();
        c.moveTo(64, 56);
        c.quadraticCurveTo(60 + (x - 63) * 0.21, 38, x, y);
        c.stroke();
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(x - 3, y - 3);
        c.lineTo(x, y);
        c.lineTo(x + 3, y - 4);
        c.stroke();
      }
      fill(
        [
          [0, 0.9],
          [0.23, 0.24],
          [1, 0],
        ],
        64,
        51,
        22,
      );
    } else if (kind === 'leaf' || kind === 'ginkgo') {
      c.fillStyle = stops(c.createLinearGradient(21, 15, 105, 100), [
        [0, '#fffce0'],
        [0.35, '#ffda8c'],
        [0.63, '#fd9145'],
        [1, '#9b2314'],
      ]);
      c.beginPath();
      if (kind === 'leaf') {
        c.moveTo(62, 96);
        for (const [x, y] of [
          [53, 93],
          [39, 101],
          [41, 94],
          [29, 94],
          [42, 81],
          [14, 76],
          [23, 72],
          [5, 57],
          [20, 59],
          [16, 51],
          [38, 58],
          [25, 19],
          [39, 32],
          [38, 24],
          [54, 48],
          [62, 4],
          [69, 27],
          [72, 22],
          [74, 49],
          [98, 20],
          [94, 38],
          [100, 34],
          [86, 58],
          [113, 47],
          [108, 56],
          [124, 53],
          [107, 72],
          [114, 74],
          [82, 81],
          [98, 96],
          [87, 94],
          [90, 103],
          [70, 93],
        ])
          c.lineTo(x, y);
      } else {
        c.moveTo(63, 91);
        c.bezierCurveTo(44, 66, 5, 67, 7, 36);
        for (let k = 0; k < 23; k++) {
          const x = 8 + k * 5;
          c.lineTo(x, 14 + 0.007 * (x - 63) ** 2 + 6 * rng() + (k === 11 ? 24 : 0));
        }
        c.bezierCurveTo(118, 68, 80, 71, 63, 91);
      }
      c.closePath();
      c.fill();
      c.lineWidth = 1.5;
      c.strokeStyle = '#82241b88';
      c.stroke();
      c.save();
      c.clip();
      c.strokeStyle = '#ffedd0a6';
      c.lineWidth = 1.4;
      for (let i = -7; i <= 7; i++) {
        c.beginPath();
        c.moveTo(64, 91);
        c.quadraticCurveTo(65 + i * 1.6, 66, 64 + Math.sin(i * 0.245) * 65, 80 - 76 * Math.cos(i * 0.19));
        c.stroke();
      }
      for (let i = 0; i < 70; i++) {
        c.fillStyle = rng() < 0.5 ? '#64172533' : '#ffefbc55';
        c.fillRect(rng() * 128, rng() * 105, 2, 2);
      }
      c.restore();
      c.strokeStyle = '#a64321';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(64, 88);
      c.quadraticCurveTo(65, 111, 76, 123);
      c.stroke();
    } else if (kind === 'butterfly' || kind === 'moth') {
      c.scale(1.5, 1.5);
      const violet = kind === 'moth';
      for (const d of [-1, 1]) {
        c.save();
        c.translate(64, 65);
        c.scale(d, 1);
        for (const back of [true, false]) {
          c.fillStyle = stops(c.createLinearGradient(0, 0, 48, back ? 25 : -44), [
            [0, '#101736'],
            [0.19, violet ? '#ffe4b8' : '#a6fcff'],
            [0.49, violet ? '#f677da' : '#23dafa'],
            [0.73, violet ? '#903aca' : '#3265fb'],
            [0.85, '#202266'],
            [1, '#0b123c'],
          ]);
          c.beginPath();
          c.moveTo(0, 0);
          if (back) {
            c.bezierCurveTo(50, -11, 53, 23, 39, 34);
            c.quadraticCurveTo(33, 46, 32, 53);
            c.lineTo(27, 40);
            c.bezierCurveTo(7, 42, 3, 17, 0, 0);
          } else {
            c.bezierCurveTo(6, -33, 38, -58, 57, -56);
            c.bezierCurveTo(61, -39, 55, -25, 51, -20);
            c.quadraticCurveTo(51, -10, 44, -9);
            c.quadraticCurveTo(42, 1, 27, 2);
            c.quadraticCurveTo(20, 7, 0, 0);
          }
          c.closePath();
          c.fill();
          c.strokeStyle = '#111639';
          c.lineWidth = 2;
          c.stroke();
          c.save();
          c.clip();
          for (let j = 0; j < 8; j++) {
            const a = (back ? 0.08 : -1.25) + j * 0.17,
              x = Math.cos(a) * 72,
              y = Math.sin(a) * 72;
            c.strokeStyle = '#131743ab';
            c.lineWidth = 0.8;
            c.beginPath();
            c.moveTo(0, 0);
            c.quadraticCurveTo(x * 0.51, y * 0.28, x, y);
            c.stroke();
          }
          c.fillStyle = '#edffff';
          for (let j = 0; j < 7; j++) {
            const x = back ? 12 + j * 4 : 51 - j * 3,
              y = back ? 32 + 4 * Math.sin(j * 0.53) : -44 + 6 * j;
            c.beginPath();
            c.ellipse(x, y, 1.3, 2.6, 0.57, 0, TAU);
            c.fill();
          }
          c.restore();
        }
        c.strokeStyle = '#0f1e38';
        c.lineWidth = 0.9;
        c.beginPath();
        c.moveTo(0, -8);
        c.quadraticCurveTo(1, -23, 10, -27);
        c.stroke();
        c.restore();
      }
      c.fillStyle = '#161838';
      c.beginPath();
      c.ellipse(64, 67, 2.5, 17, 0, 0, TAU);
      c.fill();
    } else if (kind === 'petal') {
      c.fillStyle = stops(c.createLinearGradient(30, 17, 91, 116), [
        [0, '#fff9ef'],
        [0.17, '#ffb5ca'],
        [0.4, '#fd5c8e'],
        [0.75, '#b81756'],
        [1, '#650f39'],
      ]);
      c.beginPath();
      c.moveTo(63, 113);
      c.bezierCurveTo(53, 93, 2, 73, 15, 33);
      c.bezierCurveTo(25, 5, 48, 21, 60, 16);
      c.bezierCurveTo(85, 5, 117, 20, 110, 51);
      c.bezierCurveTo(106, 90, 80, 93, 63, 113);
      c.fill();
      c.save();
      c.clip();
      c.fillStyle = '#7f123e66';
      c.beginPath();
      c.moveTo(10, 25);
      c.bezierCurveTo(48, 36, 34, 88, 63, 113);
      c.lineTo(0, 100);
      c.fill();
      c.fillStyle = '#ffebde96';
      c.beginPath();
      c.moveTo(11, 34);
      c.bezierCurveTo(55, -6, 84, 59, 117, 23);
      c.lineTo(95, 0);
      c.lineTo(10, 0);
      c.fill();
      c.strokeStyle = '#ffccc734';
      for (let j = 0; j < 10; j++) {
        c.beginPath();
        c.moveTo(63, 111);
        c.quadraticCurveTo(41 + j * 5, 84, 17 + j * 10, 24);
        c.stroke();
      }
      c.restore();
    } else if (kind === 'bubble') {
      c.fillStyle = stops(c.createRadialGradient(64, 64, 0, 64, 64, 61), [
        [0, '#9bdcff00'],
        [0.53, '#8dd6ff06'],
        [0.84, '#afefff29'],
        [0.91, '#79dfffa6'],
        [0.96, '#ffffffac'],
        [1, '#acd7ff00'],
      ]);
      c.fillRect(0, 0, 128, 128);
      for (const [start, end, color, lw, r] of [
        [3.48, 4.78, '#f8ffff', 4, 52],
        [4.9, 5.6, '#83f1ff', 1.7, 53],
        [0.45, 1.55, '#ffbde9', 4, 53],
        [1.42, 2.43, '#fff598', 2, 57],
        [2.75, 3.9, '#489fdd', 1.2, 59],
      ]) {
        c.lineWidth = lw;
        c.lineCap = 'round';
        c.strokeStyle = color;
        c.beginPath();
        c.arc(64, 64, r, start, end);
        c.stroke();
      }
      c.fillStyle = 'white';
      for (const [x, y, rx, ry] of [
        [36, 31, 10, 5],
        [49, 22, 3, 2],
        [97, 91, 6, 3],
      ]) {
        c.beginPath();
        c.ellipse(x, y, rx, ry, -0.72, 0, TAU);
        c.fill();
      }
    } else if (kind === 'coal') {
      fill(
        [
          [0, 1],
          [0.15, 0.99],
          [0.29, 0.49],
          [0.62, 0.16],
          [1, 0],
        ],
        64,
        64,
        64,
      );
      c.fillStyle = '#fff4c1';
      c.beginPath();
      c.moveTo(60, 43);
      c.lineTo(69, 55);
      c.lineTo(67, 86);
      c.lineTo(58, 74);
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
      for (let x = 0; x < 512; x++) {
        const y = 149 + 33 * Math.sin(x * 0.018) + 14 * Math.sin(x * 0.047 + 0.9) + 8 * Math.cos(x * 0.08),
          r = 94 + 25 * Math.sin(x * 0.031) + 21 * rng();
        c.fillStyle = stops(c.createLinearGradient(0, y - r, 0, y + 34), [
          [0, '#9f4cff00'],
          [0.25, '#714aff26'],
          [0.53, '#40c0ff46'],
          [0.8, '#4affc599'],
          [0.934, '#a2ffe5fc'],
          [1, '#19ffd400'],
        ]);
        c.globalAlpha = (0.54 + 0.27 * Math.sin(x * 0.19) ** 2 + 0.19 * rng()) * clamp(Math.min(x, 512 - x) / 65);
        c.fillRect(x, 0, 1, 256);
      }
    } else if (kind === 'spiral') {
      c.translate(256, 256);
      for (let j = 0; j < 4800; j++) {
        const q = rng(),
          a = (TAU * (j % 3)) / 3 - q * 4.2 + (rng() + rng() + rng() - 1.5) * (0.45 + q * 0.68),
          r = 8 + 218 * q;
        const x = r * Math.cos(a),
          y = r * Math.sin(a);
        c.fillStyle = j % 5 === 0 ? '#ffbdab' : j % 3 === 0 ? '#ada0ff' : '#71ceff';
        c.globalAlpha = (1 - q * q) * (0.08 + 0.7 * rng());
        c.beginPath();
        c.arc(x, y, 0.35 + 1.45 * rng(), 0, TAU);
        c.fill();
        if (j % 9 === 0) {
          c.globalAlpha = 0.082 * (1 - q);
          c.beginPath();
          c.arc(x, y, 6 + 17 * rng(), 0, TAU);
          c.fill();
        }
      }
    } else if (kind === 'sigil' || kind === 'dial' || kind === 'ring') {
      const sigil = kind === 'sigil',
        dial = kind === 'dial',
        r = canvas.width * 0.443;
      c.translate(canvas.width * 0.5, canvas.height * 0.5);
      c.scale(r / 444, r / 444);
      c.strokeStyle = '#fff';
      c.fillStyle = '#fff';
      c.lineJoin = 'round';
      const circle = (r, w, a = 0, b = TAU) => {
        c.lineWidth = w;
        c.beginPath();
        c.arc(0, 0, r, a, b);
        c.stroke();
      };
      for (const [r, w] of sigil
        ? [
            [92, 3],
            [106, 1.5],
            [279, 2],
            [289, 5],
            [340, 2],
            [383, 3],
            [391, 1.5],
            [435, 4],
            [444, 1.5],
          ]
        : dial
        ? [
            [326, 2],
            [334, 4],
            [411, 2],
            [439, 5],
          ]
        : [
            [424, 2],
            [432, 1.5],
            [443, 5],
          ])
        circle(r, w);
      if (sigil) {
        for (let j = 0; j < 2; j++) {
          c.rotate(Math.PI / 8);
          c.beginPath();
          for (let k = 0; k <= 8; k++) {
            const a = (k * 3 * TAU) / 8;
            c.lineTo(336 * Math.cos(a), 336 * Math.sin(a));
          }
          c.stroke();
          c.beginPath();
          c.rect(-201, -201, 402, 402);
          c.stroke();
        }
      }
      const n = sigil ? 16 : dial ? 48 : 32;
      for (let i = 0; i < n; i++) {
        c.rotate(TAU / n);
        c.lineWidth = 2.1;
        if (sigil) {
          c.beginPath();
          c.moveTo(110, 0);
          c.bezierCurveTo(170, -5, 209, -63, 276, 0);
          c.bezierCurveTo(209, 63, 170, 5, 110, 0);
          c.stroke();
          c.beginPath();
          c.moveTo(295, 0);
          c.lineTo(350, -14);
          c.lineTo(425, 0);
          c.lineTo(350, 14);
          c.closePath();
          c.stroke();
          c.beginPath();
          c.arc(357, 0, 6, 0, TAU);
          c.fill();
        } else if (dial) {
          c.lineWidth = 3;
          c.beginPath();
          c.moveTo(348, -10);
          c.lineTo(397, 5);
          c.lineTo(380, -10);
          c.moveTo(361, 10);
          c.lineTo(370, -10);
          if (i % 3) c.lineTo(391, 10);
          c.stroke();
          if (i % 4 === 0) {
            c.beginPath();
            c.moveTo(417, -6);
            c.lineTo(472, 0);
            c.lineTo(417, 6);
            c.fill();
          }
        } else {
          circle(403, 4, 0, 0.115);
          circle(453, 2, 0, 0.086);
        }
        for (let k = 0; k < 6; k++) {
          c.rotate(TAU / (6 * n));
          c.fillRect(418, -1, k ? 10 : 16, 2);
        }
        c.rotate(-TAU / n);
      }
    } else if (kind === 'boltA' || kind === 'boltB') {
      const path = (pts, w) => {
        c.lineJoin = 'round';
        c.lineCap = 'round';
        for (const [r, a] of [
          [15, 0.045],
          [7, 0.1],
          [3, 0.29],
          [1, 0.99],
        ]) {
          c.strokeStyle = 'rgba(255,255,255,' + a + ')';
          c.lineWidth = r * w;
          c.beginPath();
          for (const [x, y] of pts) c.lineTo(x, y);
          c.stroke();
        }
      };
      let x = 245,
        y = -5;
      const line = [[x, y]];
      for (let i = 0; i < 83; i++) {
        x = Math.min(396, Math.max(116, x + 21 * (rng() - 0.5) + Math.sin(i * 0.38) * 4));
        y += 4 + 12 * rng();
        line.push([x, y]);
        if (i % 5 === 2) {
          const side = rng() < 0.5 ? -1 : 1,
            branch = [[x, y]];
          let bx = x,
            by = y;
          for (let j = 0; j < 15; j++) {
            bx += side * (3 + 11 * rng()) + 10 * (rng() - 0.5);
            by += rng() * 16 - 4;
            branch.push([bx, by]);
            if (j === 6)
              path(
                [
                  [bx, by],
                  [bx + 9 * side, by + 17],
                  [bx + 4 * side, by + 21],
                  [bx + 23 * side, by + 51],
                ],
                0.56,
              );
          }
          path(branch, 0.8);
        }
      }
      path(line, 2.7);
    } else if (kind === 'bokeh' || kind === 'ghost') {
      const ghost = kind === 'ghost';
      fill(
        ghost
          ? [
              [0, 0.05],
              [0.71, 0.1],
              [0.9, 0.25],
              [0.96, 0.65],
              [1, 0],
            ]
          : [
              [0, 0.31],
              [0.67, 0.38],
              [0.83, 0.5],
              [0.94, 0.35],
              [1, 0],
            ],
        64,
        64,
        62,
      );
      c.lineWidth = ghost ? 1.2 : 3;
      c.strokeStyle = '#ffffff63';
      c.beginPath();
      c.arc(64, 64, 55, 0.32, 1.96);
      c.stroke();
    } else if (kind === 'paper' || kind === 'curl') {
      c.fillStyle = stops(c.createLinearGradient(25, 20, 90, 110), [
        [0, '#ffffff'],
        [0.22, '#cfbde6'],
        [0.43, '#fff'],
        [0.7, '#947797'],
        [1, '#fffadc'],
      ]);
      if (kind === 'paper') {
        c.beginPath();
        c.moveTo(32, 12);
        c.lineTo(91, 19);
        c.quadraticCurveTo(73, 63, 100, 109);
        c.lineTo(44, 115);
        c.quadraticCurveTo(14, 64, 32, 12);
        c.fill();
      } else {
        c.strokeStyle = c.fillStyle;
        c.lineWidth = 12;
        c.beginPath();
        c.moveTo(85, 8);
        c.bezierCurveTo(4, 16, 111, 55, 82, 39);
        c.bezierCurveTo(9, 47, 117, 98, 85, 76);
        c.bezierCurveTo(53, 63, 31, 110, 69, 120);
        c.stroke();
      }
    } else if (kind === 'dustBand') {
      for (let j = 0; j < 850; j++) {
        const x = rng(),
          y = 192 - 129 * x + 29 * Math.sin(x * 8 + 1) + (rng() + rng() + rng() - 1.5) * 47;
        c.fillStyle = ['#ffaaec', '#74beff', '#fff7cd'][j % 3];
        c.globalAlpha = Math.sin(Math.PI * x) * (0.25 + 0.75 * rng());
        c.beginPath();
        c.arc(x * 512, y, 0.12 + rng(), 0, TAU);
        c.fill();
        if (j % 4 === 0) {
          c.globalAlpha = 0.052 * Math.sin(Math.PI * x);
          c.beginPath();
          c.arc(x * 512, y, 4 + 17 * rng(), 0, TAU);
          c.fill();
        }
      }
    } else if (kind === 'glass') {
      c.save();
      c.translate(64, 68);
      c.scale(0.86, 1);
      c.fillStyle = stops(c.createRadialGradient(0, -9, 1, 0, 0, 54), [
        [0, '#2e48694a'],
        [0.65, '#2f496876'],
        [0.85, '#152339cb'],
        [0.92, '#e1fbffab'],
        [1, '#c0d5ec00'],
      ]);
      c.fillRect(-60, -62, 120, 121);
      c.fillStyle = stops(c.createLinearGradient(0, -14, 0, 50), [
        [0, '#a1d7eb00'],
        [0.75, '#cbf3ffea'],
        [1, '#fff'],
      ]);
      c.beginPath();
      c.ellipse(1, 22, 34, 21, -0.13, 0, TAU);
      c.fill();
      c.fillStyle = 'white';
      c.beginPath();
      c.ellipse(-22, -27, 11, 5, -0.58, 0, TAU);
      c.fill();
      c.restore();
    } else if (kind === 'spindle') {
      for (let y = 0; y < 512; y += 2) {
        const x = 24 + 5 * Math.sin(0.019 * y) + 3 * Math.cos(0.071 * y),
          r = 3 + Math.sin(y * 0.062) + 5 * (y / 512) ** 4;
        c.globalAlpha = y / 512;
        c.fillStyle = stops(c.createLinearGradient(x - r, 0, x + r, 0), [
          [0, '#20335900'],
          [0.17, '#192f5199'],
          [0.75, '#c8e6fa66'],
          [0.88, '#ecfaffad'],
          [1, '#ffffff00'],
        ]);
        c.fillRect(0, y, 48, 2);
      }
    } else if (kind === 'mist') {
      for (let i = 0; i < 86; i++) {
        const x = 70 + 372 * rng(),
          y = 116 + 31 * Math.cos(x * 0.023) + 65 * (rng() - 0.5),
          r = 24 + 55 * rng();
        c.globalAlpha = 0.21 * Math.sin((Math.PI * x) / 512);
        fill(
          [
            [0, 0.57],
            [0.5, 0.22],
            [1, 0],
          ],
          x,
          y,
          r,
        );
      }
    } else if (kind === 'branch') {
      c.lineCap = 'round';
      c.fillStyle = c.strokeStyle = '#1c2a32';
      c.shadowColor = '#1c2a32d1';
      c.shadowBlur = 6;
      for (let n = 0; n < 6; n++) {
        const x = 70 + 372 * rng(),
          y = 42 + 115 * rng();
        c.lineWidth = 2 + 5 * rng();
        c.beginPath();
        c.moveTo(240, -15);
        c.quadraticCurveTo(x, 16, x, y);
        c.stroke();
        for (let j = 0; j < 17; j++) {
          const a = rng() * TAU,
            r = 60 * rng();
          c.save();
          c.translate(x + r * Math.cos(a), y + r * Math.sin(a));
          c.rotate(a);
          c.globalAlpha = 0.6 + 0.4 * rng();
          c.beginPath();
          c.moveTo(-9, 0);
          c.quadraticCurveTo(2, -15, 25, 0);
          c.quadraticCurveTo(2, 14, -9, 0);
          c.fill();
          c.restore();
        }
      }
    } else if (kind === 'glassArc') {
      c.lineWidth = 5;
      for (let j = 0; j < 17; j++) {
        c.strokeStyle = ['#ff858245', '#ffdc6f36', '#8bffc432', '#63c9ff31', '#a48bff2d'][Math.floor(j / 3.5)];
        for (let k = 0; k < 32; k++) {
          c.globalAlpha = Math.sin((k * Math.PI) / 32) ** 2;
          c.beginPath();
          c.arc(256, 256, 176 + j * 3, 0.04 * k + 0.19, 0.04 * (k + 1) + 0.19);
          c.stroke();
        }
      }
    } else if (kind === 'filmGate' || kind === 'darkEdge') {
      const film = kind === 'filmGate';
      c.fillStyle = stops(
        c.createRadialGradient(256, 256, 42, 256, 256, 340),
        film
          ? [
              [0, '#ffca7726'],
              [0.48, '#f7985426'],
              [0.73, '#692e2377'],
              [1, '#201228fb'],
            ]
          : [
              [0, '#190f3200'],
              [0.45, '#0909291c'],
              [0.74, '#100f3b96'],
              [1, '#090817fb'],
            ],
      );
      c.fillRect(0, 0, 512, 512);
      if (film) {
        c.fillStyle = stops(c.createLinearGradient(0, 0, 100, 0), [
          [0, '#ff672681'],
          [0.4, '#ffab432d'],
          [1, '#da422100'],
        ]);
        c.fillRect(0, 0, 100, 512);
        for (let i = 0; i < 12000; i++) {
          c.fillStyle = i % 2 ? '#39192226' : '#fff9df26';
          c.fillRect(rng() * 512, rng() * 512, 1, 1);
        }
      }
    } else if (kind === 'scratch') {
      c.fillStyle = stops(c.createLinearGradient(0, 0, 0, 512), [
        [0, '#fff0'],
        [0.35, '#ffff'],
        [0.7, '#fffb'],
        [1, '#fff0'],
      ]);
      for (let i = 0; i < 512; i += 3) {
        c.globalAlpha = 0.3 + 0.7 * rng();
        c.fillRect(23 + rng(), i, 2, 3);
      }
    } else if (kind === 'filmDust') {
      for (let j = 0; j < 115; j++) {
        const x = rng() * 512,
          y = rng() * 512;
        c.fillStyle = c.strokeStyle = j % 2 ? '#281827c2' : '#fff6dfec';
        c.lineWidth = 0.6;
        if (j % 16 === 0) {
          c.beginPath();
          c.moveTo(x, y);
          c.bezierCurveTo(x + 5, y - 3, x - 7, y + 12, x + 5, y + 14);
          c.stroke();
        } else c.fillRect(x, y, 0.25 + 1.2 * rng(), 1.2 * rng());
      }
    } else if (kind === 'heart') {
      c.fillStyle = stops(c.createLinearGradient(30, 10, 90, 120), [
        [0, '#fff4e9'],
        [0.29, '#ff9bb9'],
        [0.69, '#fb407d'],
        [1, '#b61656'],
      ]);
      c.beginPath();
      c.moveTo(64, 114);
      c.bezierCurveTo(-42, 36, 38, -9, 64, 35);
      c.bezierCurveTo(90, -9, 170, 36, 64, 114);
      c.fill();
      c.strokeStyle = '#fff0e8';
      c.lineWidth = 3;
      c.stroke();
      c.lineWidth = 7;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(26, 43);
      c.quadraticCurveTo(30, 28, 42, 30);
      c.stroke();
    } else if (kind === 'spike' || kind === 'ink') {
      c.fillStyle =
        kind === 'spike'
          ? '#fff'
          : stops(c.createLinearGradient(0, 0, 512, 0), [
              [0, '#09062200'],
              [0.56, '#1b143a9c'],
              [1, '#070922'],
            ]);
      c.beginPath();
      c.moveTo(0, 32);
      c.lineTo(512, 5);
      c.lineTo(512, 59);
      c.fill();
    } else if (kind === 'scan') {
      for (let y = 0; y < 512; y += 3) {
        c.fillStyle = '#12203691';
        c.fillRect(0, y, 512, 1);
        c.fillStyle = '#8ef8ff30';
        c.fillRect(0, y + 1, 512, 1);
      }
    } else if (kind === 'tear') {
      for (let j = 0; j < 14; j++) {
        c.fillStyle = ['#18dde8c9', '#fd3773c4', '#151032cd', '#b2fbfeae'][j % 4];
        c.fillRect(10 + 31 * rng(), 9 * j, 43 + 44 * rng(), 1 + rng() * 14);
      }
    } else if (kind === 'crowd') {
      c.fillStyle = '#0b0a20';
      c.fillRect(0, 196, 512, 60);
      for (let i = 0; i < 26; i++) {
        const x = i * 21 + rng() * 8,
          y = 51 + rng() * 94;
        c.beginPath();
        c.ellipse(x, y, 9 + rng() * 6, 16 + rng() * 6, rng() - 0.5, 0, TAU);
        c.fill();
        c.beginPath();
        c.moveTo(x - 21, 218);
        c.quadraticCurveTo(x, y - 131, x + 27, 221);
        c.fill();
      }
    } else if (kind === 'stick') {
      c.fillStyle = stops(c.createLinearGradient(0, 0, 128, 0), [
        [0, '#fff0'],
        [0.29, '#fff2'],
        [0.43, '#fffc'],
        [0.5, '#fff'],
        [0.57, '#fffc'],
        [0.71, '#fff2'],
        [1, '#fff0'],
      ]);
      c.fillRect(0, 9, 128, 96);
      c.fillStyle = 'white';
      c.fillRect(57, 8, 14, 98);
      c.fillStyle = '#191727';
      c.fillRect(55, 104, 18, 24);
    }
    return Texture.from(canvas);
  }
  function createLayer(preset, foreground, opt) {
    if (preset.spectacle) return createSpectacleLayer(preset, foreground, opt);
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
      s.tint = opt?.tint ?? tint;
      s.blendMode = additive ? 1 : 0;
      container.addChild(s);
      return s;
    }
    const kind = preset.kind,
      front =
        {
          windowRain: 1,
          oldFilm: 1,
          pressure: 1,
          signal: 1,
          focusLines: 1,
          leafShade: 0.28,
          sunFlare: 0.4,
          fog: 0.31,
          penlights: 0.65,
          hearts: 0.32,
          confetti: 0.44,
          fireworks: 0.4,
          butterflies: 0.39,
          meteors: 0.26,
          petals: 0.39,
          leaves: 0.42,
        }[kind] ?? 0.5;
    const total = Math.round(preset.count * (opt?.density ?? 1)),
      near = Math.ceil(total * (opt?.front ?? front)),
      count = foreground ? near : total - near;
    const back = !foreground || opt?.front === 1,
      face = foreground || opt?.front === 0;
    const depth = foreground ? 1 : 0.62;
    if (kind === 'stardust' && back) beams.push({ s: sprite('dustBand', 0xffffff, true) });
    if (kind === 'embers' && back) beams.push({ s: sprite('haze', 0xff4a0c, true) });
    if (kind === 'hearts' && back) for (const x of [0.08, 0.92]) beams.push({ s: sprite('haze', 0xff438d, true), x });
    if (kind === 'sunDust' && back)
      for (let i = 0; i < 6; i++)
        beams.push({ s: sprite('beam', 0xffe1a2, true), x: 0.025 + i * 0.081, phase: random() * TAU });
    if (kind === 'sunFlare' && face)
      for (const name of ['haze', 'glow', 'streak', 'glassArc'])
        beams.push({
          s: sprite(name, name === 'glow' ? 0xfff1cb : name === 'glassArc' ? 0xffffff : 0xffac52, true),
          name,
        });
    if (kind === 'oldFilm' && face) for (const name of ['filmGate', 'filmDust']) beams.push({ s: sprite(name), name });
    if (kind === 'pressure' && face) beams.push({ s: sprite('darkEdge') });
    if (kind === 'signal' && face) beams.push({ s: sprite('scan') });
    if (kind === 'penlights') beams.push({ s: sprite('crowd', foreground ? 0xffffff : 0x9994e8) });
    const firstParticle = container.children.length;
    if (kind === 'fireworks') {
      for (let i = 0; i < count; i++) {
        const tint = [0xffb54c, 0xff668c, 0x58dcff, 0xff74c4, 0x8e96ff][(i + (foreground ? 3 : 0)) % 5],
          bits = [];
        for (let j = 0; j < 74; j++) {
          const inner = j >= 54,
            color = inner ? 0xffe6a6 : j % 6 ? tint : 0xffefdc,
            a = (inner ? (j - 54) / 20 : j / 54) * TAU + random() * 0.043;
          bits.push({
            s: sprite(j % 9 ? 'glow' : 'star', color, true),
            tail: sprite('comet', color, true),
            a,
            v: (inner ? 0.49 : 1) * (0.78 + random() * 0.26),
            size: 58 + random() * 48,
          });
        }
        bursts.push({
          bits,
          rocket: sprite('jet', 0xffdc76, true),
          flash: sprite('glow', tint, true),
          x: (foreground ? [0.14, 0.84][i] : [0.67, 0.34, 0.49][i]) ?? 0.1 + random() * 0.8,
          y: 0.17 + random() * 0.24,
          offset: (foreground ? 1.57 : 0) + i * (count > 3 ? 6.3 / count : 2.1),
          period: 6.3,
          radius: foreground ? 550 : 350 + random() * 160,
        });
      }
    } else {
      const shapes = {
        fireflies: 'firefly',
        sunDust: 'glow',
        dandelion: 'seed',
        leaves: 'leaf',
        butterflies: 'butterfly',
        petals: 'petal',
        bubbles: 'bubble',
        stardust: 'star',
        meteors: 'comet',
        embers: 'coal',
        confetti: 'paper',
        windowRain: 'glass',
        fog: 'mist',
        leafShade: 'branch',
        sunFlare: 'ghost',
        oldFilm: 'scratch',
        hearts: 'heart',
        pressure: 'ink',
        focusLines: 'spike',
        signal: 'tear',
        penlights: 'stick',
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
          i,
        };
        let tint = 0xffffff,
          add = false,
          shape = shapes[kind];
        if (kind === 'fireflies') {
          tint = [0xffc34a, 0xffed88, 0xb7ff80][i % 3];
          add = true;
          if (i % 4 === 0) p.halo = sprite('haze', tint, true);
        }
        if (kind === 'sunDust') {
          tint = i % 4 ? 0xffe6ae : 0xfff4d6;
          add = true;
          if (i % 10 === 0) shape = 'bokeh';
        }
        if (kind === 'leaves') {
          if (i % 3 === 0) shape = 'ginkgo';
          tint = [0xfffa6a, 0xff6436, 0xffbc65, 0xffce76, 0xe74432][i % 5];
        }
        if (kind === 'butterflies' && i % 3 === 1) tint = 0xc4cfff;
        if (kind === 'petals') tint = [0xff7c9d, 0xfff4f2, 0xff486e, 0xffbfdc][i % 4];
        if (kind === 'bubbles' && i % 3 === 0) p.halo = sprite('glint', 0xdeffff, true);
        if (kind === 'stardust') {
          shape = i % 5 === 0 ? 'glint' : i % 3 ? 'glow' : 'star';
          tint = [0x87eaff, 0xffdd87, 0xe3aaff, 0xffb7dc][i % 4];
          add = true;
        }
        if (kind === 'meteors') {
          tint = i % 3 ? 0xc7eaff : 0xffcd92;
          add = true;
          p.head = sprite('star', tint, true);
        }
        if (kind === 'embers') {
          tint = i % 3 ? 0xff641b : 0xffc14a;
          add = true;
          shape = i % 3 ? 'coal' : 'glow';
        }
        if (kind === 'confetti') {
          tint = colors[i % colors.length];
          if (i % 6 === 0) shape = 'curl';
        }
        if (kind === 'windowRain' && i % 8 === 0) p.tail = sprite('spindle');
        if (kind === 'fog') tint = foreground ? 0xeff4ff : 0xbed3e6;
        if (kind === 'sunFlare') {
          tint = [0xff9f48, 0x7feae1, 0xff7b53, 0x94a7fa][i % 4];
          add = true;
          if (i % 2) shape = 'bokeh';
        }
        if (kind === 'hearts' && i % 3 === 0) {
          shape = 'star';
          tint = 0xffc9a9;
          add = true;
        }
        if (kind === 'focusLines') tint = i % 6 === 0 ? 0xffffff : 0x191429;
        if (kind === 'penlights') {
          tint = [0xff427f, 0x48cbff, 0xe6a3ff, 0x42ffdf, 0xffaf54][i % 5];
          add = true;
          p.head = sprite('glow', tint, true);
        }
        p.s = sprite(shape, tint, add);
        particles.push(p);
      }
    }
    let elapsed = 0,
      destroyed = false;
    function render() {
      const w = opt?.angle ? 2 * container.pivot.x : Number(engine.stageWidth || api.stageSize?.width) || 2560,
        h = opt?.angle ? 2 * container.pivot.y : Number(engine.stageHeight || api.stageSize?.height) || 1440;
      const u = opt?.angle
          ? Math.min(
              (engine.stageWidth || api.stageSize?.width || 2560) / 2560,
              (engine.stageHeight || api.stageSize?.height || 1440) / 1440,
            )
          : Math.min(w / 2560, h / 1440),
        t = opt?.preview ? opt.time() : elapsed * (opt?.speed ?? 1);
      const intro = kind === 'focusLines' || kind === 'signal' ? 85 : 460;
      container.alpha =
        (opt ? opt.alpha(elapsed * 1000, intro) : clamp(t / (intro / 1000))) *
        (foreground ? 1 : kind === 'penlights' ? 0.98 : 0.81);
      const wind = Math.sin(t * 0.64) * 0.6 + Math.sin(1.39 * t) * 0.27,
        fx = w * (0.16 + 0.042 * Math.sin(0.29 * t)),
        fy = h * (0.14 + 0.05 * Math.sin(0.42 * t));
      const pulse = Math.exp(-7 * wrap(t, 1.42)) + 0.54 * Math.exp(-9 * wrap(t - 0.22, 1.42)),
        tick = Math.floor(t * 16 + 1e-6),
        tear = Math.pow(0.5 + 0.5 * Math.sin(t * 4.3), 7);
      for (const b of beams) {
        const s = b.s;
        if (kind === 'stardust') {
          s.position.set(w * 0.5, h * (0.5 + 0.047 * Math.sin(t * 0.42)));
          s.width = w * 1.12;
          s.height = h * 0.95;
          s.rotation = 0.077 * Math.cos(t * 0.31);
          s.alpha = 0.69 + 0.18 * wind;
        }
        if (kind === 'embers') {
          s.position.set(w * 0.38, h * 1.15);
          s.width = 1.58 * w;
          s.height = h * 1.3;
          s.alpha = 0.74 + 0.18 * wind;
        }
        if (kind === 'hearts') {
          s.position.set(w * b.x, h * 0.66);
          s.width = 0.57 * w;
          s.height = h * 1.44;
          s.alpha = 0.34 + 0.1 * pulse;
        }
        if (kind === 'sunDust') {
          s.position.set(w * b.x + Math.sin(t * 0.17 + b.phase) * 34 * u, h * 0.29);
          s.width = (355 + 157 * Math.cos(b.phase)) * u;
          s.height = 2290 * u;
          s.rotation = -0.46 - 0.016 * wind;
          s.alpha = 0.79 + 0.16 * Math.sin(t * 0.3 + b.phase);
        }
        if (kind === 'sunFlare') {
          s.position.set(fx, fy);
          const k = 0.86 + 0.14 * Math.sin(t * 1.4);
          if (b.name === 'haze') {
            s.width = s.height = 2110 * u;
            s.alpha = 0.81 * k;
          }
          if (b.name === 'glow') {
            s.width = s.height = 648 * u;
            s.alpha = 0.87 * k;
          }
          if (b.name === 'streak') {
            s.position.set(fx - 550 * u, fy);
            s.width = 1150 * u;
            s.height = 110 * u;
            s.alpha = 0.87 * k;
          }
          if (b.name === 'glassArc') {
            s.width = s.height = 1540 * u;
            s.rotation = -0.34 + 0.1 * wind;
            s.alpha = 0.51 * k;
          }
        }
        if (kind === 'oldFilm' || kind === 'pressure' || kind === 'signal') {
          s.position.set(w * 0.5, h * 0.5);
          s.width = w;
          s.height = h;
          if (b.name === 'filmDust') {
            s.position.set(w * (0.5 + 0.094 * Math.sin(77 * tick)), h * (0.5 + 0.09 * Math.cos(63 * tick)));
            s.width = 1.2 * w;
            s.height = 1.2 * h;
            s.alpha = 0.61;
          } else
            s.alpha =
              kind === 'oldFilm'
                ? 0.89 + 0.064 * Math.sin(tick * 77)
                : kind === 'pressure'
                ? 0.84 + 0.1 * pulse
                : 0.42 + tear * 0.39;
        }
        if (kind === 'penlights') {
          s.position.set(w * 0.5, h * (foreground ? 0.961 : 0.92));
          s.width = w;
          s.height = h * (foreground ? 0.22 : 0.29);
          s.alpha = foreground ? 0.98 : 0.84;
        }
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
          case 'fireflies': {
            const g = 0.5 + 0.5 * Math.sin(1.76 * t * p.speed + phase + Math.sin(t * 0.73 + p.a)),
              k = 0.5 + 0.5 * Math.sin(t * 0.62 + phase);
            x += u * (105 * Math.sin(t * 0.46 * p.speed + phase) + 22 * Math.cos(t * 1.46 + p.a));
            y =
              h * (0.12 + 0.84 * p.y) + u * (56 * Math.cos(t * 0.55 * p.speed + p.a) + 19 * Math.sin(t * 1.15 + phase));
            size = (53 + p.size * 88) * (0.86 + 0.25 * k);
            alpha = 0.21 + 0.78 * g * g;
            if (p.halo) {
              p.halo.position.set(x, y);
              p.halo.width = p.halo.height = size * z * 2.45;
              p.halo.alpha = alpha * 0.32;
            }
            break;
          }
          case 'sunDust': {
            const glow = 0.5 + 0.5 * Math.cos(t * 0.88 + phase);
            x = wrap(x + (t * 17 * p.speed + 46 * drift + 18 * wind) * u, w + 96 * u) - 48 * u;
            y = wrap(y + (35 * Math.sin(t * 0.33 + p.a) - t * 11 * p.speed) * u, h + 100 * u) - 50 * u;
            size = p.i % 10 ? 17 + 45 * p.size : 65 + 107 * p.size;
            alpha = p.i % 10 ? (0.24 + 0.68 * glow) * (0.48 + 0.52 * clamp(1.4 - x / w)) : 0.2 + 0.15 * glow;
            break;
          }
          case 'dandelion': {
            const sway = Math.sin(t * 0.92 + phase),
              lift = t * 21 * p.speed + 47 * Math.cos(t * 0.61 + p.a);
            x = wrap(x + (t * 69 * p.speed + 54 * wind + 41 * drift) * u, w + 190 * u) - 95 * u;
            y = wrap(y - lift * u, h + 160 * u) - 80 * u;
            size = 73 + 125 * p.size * p.size;
            rotation = 0.36 + 0.45 * sway + 0.19 * wind;
            flip = 0.74 + 0.26 * Math.sin(t * 0.63 + p.a) ** 2;
            alpha = 0.71 + 0.28 * p.size;
            break;
          }
          case 'leaves': {
            const a = t * 1.86 * p.speed + phase;
            x = wrap(x + u * (55 * t * p.speed + 137 * Math.sin(a * 0.66) + 68 * wind), w + 220 * u) - 110 * u;
            y = wrap(y + (t * 115 * p.speed + 38 * Math.sin(a * 1.31)) * u, h + 220 * u) - 110 * u;
            size = 61 + p.size ** 2 * 126;
            rotation = p.a + 0.74 * Math.cos(a * 0.66) + t * p.spin * 0.72 + 0.21 * wind;
            flip = 0.11 + 0.89 * Math.abs(Math.sin(a));
            alpha = 0.94;
            break;
          }
          case 'butterflies': {
            const a = phase + t * 1.11 * p.speed,
              wing = Math.cos(t * 13 * p.speed + phase + 1.8 * Math.sin(a));
            x = wrap(x + (78 * t * p.speed + 117 * Math.sin(a) + 44 * wind) * u, w + 210 * u) - 105 * u;
            y = wrap(y + (81 * Math.sin(a * 0.77 + p.a) - 28 * t * p.speed + 10 * wing) * u, h + 210 * u) - 105 * u;
            size = 72 + 93 * p.size;
            rotation = 0.28 + 0.47 * Math.cos(a) + 0.09 * wing;
            flip = 0.18 + 0.81 * (0.5 + 0.5 * wing) ** 0.66;
            alpha = 0.95;
            break;
          }
          case 'petals': {
            const a = t * 1.43 * p.speed + p.a;
            x = wrap(x + u * (t * 87 * p.speed + 84 * Math.sin(a) + 76 * wind), w + 200 * u) - 100 * u;
            y = wrap(y + u * (t * 102 * p.speed + 22 * Math.cos(2 * a) + 20 * wind), h + 190 * u) - 95 * u;
            size = 43 + p.size * p.size * 88;
            rotation = p.a + 1.12 * Math.sin(a) + t * p.spin;
            flip = 0.17 + 0.82 * Math.abs(Math.cos(a * 0.91));
            alpha = 0.96;
            break;
          }
          case 'bubbles': {
            const q = wrap(p.y + t * (0.043 + 0.036 * p.size) * p.speed, 1);
            x += u * (39 * Math.sin(5 * q + phase) + 17 * Math.sin(15 * q + p.a));
            y = h + 118 * u - q * (h + 236 * u);
            size = (43 + p.size ** 2 * 144) * (0.72 + 0.56 * q);
            alpha = (0.57 + 0.34 * p.size) * clamp(12 * q) * clamp((1 - q) * 14);
            rotation = 0.1 * drift;
            flip = 1 + 0.044 * Math.sin(t * 2.4 + p.a);
            if (p.halo) {
              p.halo.position.set(x - size * z * 0.27, y - size * z * 0.31);
              p.halo.width = p.halo.height = size * z * 0.52;
              p.halo.alpha = alpha * (0.5 + 0.5 * Math.sin(t * 3.1 + phase)) ** 3;
            }
            break;
          }
          case 'stardust': {
            const q = wrap(p.x + t * 0.038 * p.speed, 1),
              a = phase + t * 0.3;
            x = w * (1.14 * q - 0.07);
            y = h * (0.8 - 0.55 * q + 0.12 * Math.sin(q * 8 + t * 0.44) + 0.48 * (p.y - 0.5)) + 57 * u * Math.cos(a);
            size = p.i % 3 ? 43 + 85 * p.size : 75 + 118 * p.size;
            alpha =
              (0.29 + 0.71 * (0.5 + 0.5 * Math.sin(t * 2.1 * p.speed + phase)) ** 2) * Math.sin(q * Math.PI) ** 0.54;
            rotation = t * 0.24 + p.a;
            break;
          }
          case 'meteors': {
            const cycle = 3.92 + 1.3 * p.speed,
              q = wrap(t + p.y * cycle, cycle) / (1.77 + 0.67 * p.speed);
            alpha = q < 1 ? Math.sin(q * Math.PI) ** 0.8 : 0;
            s.visible = p.head.visible = alpha > 0;
            if (!s.visible) continue;
            x = (0.42 + p.x * 0.86 - q * 0.72) * w;
            y = (-0.14 + p.size * 0.27 + q * 0.58) * h;
            const length = (415 + p.size * 593) * z * (0.38 + 0.62 * alpha),
              angle = Math.atan2(h * 0.58, -w * 0.72);
            s.position.set(x - Math.cos(angle) * length * 0.49, y - Math.sin(angle) * length * 0.49);
            s.width = length;
            s.height = (37 + p.size * 53) * z;
            s.rotation = angle;
            s.alpha = alpha;
            p.head.position.set(x, y);
            p.head.width = p.head.height = (77 + 89 * p.size) * z;
            p.head.alpha = alpha;
            continue;
          }
          case 'embers': {
            const q = wrap(p.y + t * 0.111 * p.speed, 1);
            x = wrap(x + u * (t * 36 + 137 * wind * q + 99 * Math.cos(9 * q + phase)), w + 145 * u) - 72 * u;
            y = h * 1.04 - q * h * 1.11;
            size = (46 + 104 * p.size ** 2) * (1 - 0.42 * q);
            rotation = 0.42 * Math.cos(9 * q + phase) + 0.33 * wind;
            flip = 0.55 + 0.54 * p.size;
            alpha = (0.52 + 0.48 * Math.cos(t * 3.63 * p.speed + phase) ** 2) * clamp((1 - q) * 2.1);
            break;
          }
          case 'confetti': {
            const a = t * 3.6 * p.speed + phase;
            x = wrap(x + u * (t * 34 * p.speed + 92 * Math.sin(0.52 * a) + 46 * wind), w + 170 * u) - 85 * u;
            y = wrap(y + (t * 178 * p.speed + 19 * Math.sin(a)) * u, h + 180 * u) - 90 * u;
            size = (p.i % 6 ? 51 : 80) + 51 * p.size;
            rotation = p.a + t * p.spin * 2 + 0.4 * Math.sin(a * 0.56);
            flip = 0.1 + 0.89 * Math.abs(Math.cos(a));
            alpha = 0.94;
            break;
          }
          case 'windowRain': {
            const falling = !!p.tail,
              q = wrap(p.y + t * (falling ? 0.12 : 0.026) * p.speed, 1);
            const slide = q + 0.032 * Math.sin(q * TAU * 4 + p.a);
            x = w * p.x + u * (falling ? 4 * Math.sin(20 * slide + p.a) : 0);
            y = falling ? h * (1.24 * slide - 0.1) : p.y * h;
            size = falling ? 27 + 29 * p.size : 9 + 32 * p.size ** 3;
            alpha = falling ? 0.86 : 0.54 + 0.43 * p.size;
            flip = falling ? 0.67 : 0.8 + 0.18 * p.speed;
            if (falling) {
              const len = (125 + 420 * p.size) * u;
              p.tail.position.set(x, y - len * 0.5);
              p.tail.width = size * u * 1.49;
              p.tail.height = len;
              p.tail.alpha = 0.83;
            } else size *= 0.89 + 0.11 * Math.sin(0.73 * t + phase);
            break;
          }
          case 'fog': {
            const q = wrap(p.x + t * 0.038 * p.speed, 1);
            size = (0.61 + 0.52 * p.size) * w;
            x = q * (w + size) - size * 0.5;
            y = h * (0.34 + p.y * 0.67 + 0.088 * Math.cos(0.43 * t + phase));
            s.position.set(x, y);
            s.width = size;
            s.height = h * (0.29 + 0.46 * p.size);
            s.rotation = 0.08 * Math.sin(0.46 * t + p.a);
            s.alpha = (foreground ? 0.58 : 0.87) * (0.83 + 0.16 * drift);
            continue;
          }
          case 'leafShade': {
            const edge = p.i % 2 ? 1 : -1,
              side = Math.floor(p.i / 2),
              sway = Math.sin(1.25 * t + phase);
            x = w * (0.5 + edge * (0.14 + 0.16 * side)) + (23 * wind + 15 * sway) * u;
            y = h * (0.012 + 0.23 * p.y) + 12 * u * drift;
            s.position.set(x, y);
            s.width = w * (0.34 + 0.25 * p.size);
            s.height = h * (0.36 + 0.27 * p.size);
            s.rotation = -edge * (0.1 + 0.13 * side) + 0.035 * wind + 0.047 * sway;
            s.alpha = foreground ? 0.26 : 0.42;
            continue;
          }
          case 'sunFlare': {
            const k = 0.24 + 1.91 * p.x,
              glint = 0.81 + 0.19 * Math.cos(t * 0.75 + p.a);
            x = fx + (w * 0.5 - fx) * k;
            y = fy + (h * 0.5 - fy) * k;
            size = 47 + 478 * p.size ** 3;
            alpha = glint * (p.i % 2 ? 0.33 : 0.26);
            rotation = 0;
            break;
          }
          case 'oldFilm': {
            const frame = Math.floor((t * p.speed + p.a) * 9 + 1e-6),
              a = Math.sin(frame * 49.113 + p.a);
            s.position.set(p.x * w + 9 * u * a, h * (0.5 + 0.36 * Math.sin(frame * 17)));
            s.width = (15 + 37 * p.size) * u;
            s.height = h * (0.35 + p.y * 1.12);
            s.alpha = a > 0.76 ? 0.43 : 0;
            s.rotation = 0.003 * drift;
            continue;
          }
          case 'hearts': {
            const q = wrap(p.y + 0.088 * t * p.speed, 1),
              side = p.i % 2 ? -1 : 1;
            x = w * (0.5 + side * (0.198 + 0.246 * p.x)) + u * (67 * Math.sin(8 * q + phase) + 36 * wind);
            y = h * (1.11 - 1.23 * q);
            size = (82 + 132 * p.size ** 2) * (1 + 0.112 * Math.sin(4.61 * t + phase));
            rotation = 0.29 * Math.sin(7 * q + p.a);
            alpha = clamp(5 * q) * clamp(5 * (1 - q)) * (p.i % 3 ? 0.94 : 0.96);
            break;
          }
          case 'pressure': {
            const len = h * (0.17 + 0.58 * p.y ** 2 + 0.058 * Math.cos(1.9 * t + phase) + 0.086 * pulse);
            s.position.set(x, h * -0.05 + len * 0.5);
            s.rotation = -Math.PI / 2;
            s.width = len;
            s.height = (6 + 47 * p.size ** 3) * u;
            s.alpha = 0.5 + 0.47 * p.x;
            continue;
          }
          case 'focusLines': {
            const a = (TAU * (p.i + 0.86 * p.x)) / count,
              dx = Math.cos(a),
              dy = Math.sin(a),
              k = 0.5 + 0.5 * Math.sin(t * 18 * p.speed + p.a);
            const ex = dx * w,
              ey = dy * h,
              span = 1 - (0.186 + 0.185 * p.y + 0.056 * k);
            s.position.set(w * 0.5 + ex * (1 - span * 0.5), h * 0.45 + ey * (1 - span * 0.5));
            s.rotation = Math.atan2(ey, ex);
            s.width = Math.hypot(ex, ey) * span;
            s.height = u * (7 + 91 * p.size ** 3);
            s.alpha = 0.59 + 0.32 * k;
            continue;
          }
          case 'signal': {
            const q = 0.5 + 0.5 * Math.sin(tick * 0.93 + p.a * 27);
            s.position.set(x + Math.cos(tick * 9 + p.a) * 112 * u, h * wrap(p.y + tick * 0.057, 1));
            s.width = w * (0.19 + 1.42 * p.size);
            s.height = u * (3 + tear * p.y ** 3 * 125);
            s.alpha = q > 0.4 ? 0.13 + tear * 0.79 : 0;
            continue;
          }
          case 'penlights': {
            const a = 0.52 * Math.sin(4.04 * t + 4 * p.x + 0.46 * phase) + 0.19 * drift,
              up = 0.5 + 0.5 * Math.cos(4.04 * t + 2 * p.x + 0.3 * phase);
            const len = (118 + 91 * p.size) * z;
            x = (w * (p.i + p.x)) / count;
            y = h * ((foreground ? 0.994 : 0.873) - 0.045 * up - 0.042 * p.y);
            s.position.set(x + Math.sin(a) * len * 0.5, y - Math.cos(a) * len * 0.5);
            s.rotation = a;
            s.width = 0.38 * len;
            s.height = len;
            s.alpha = 0.97;
            p.head.position.set(x + Math.sin(a) * len * 0.89, y - Math.cos(a) * len * 0.89);
            p.head.width = p.head.height = 0.66 * len;
            p.head.alpha = 0.54 + 0.39 * up;
            continue;
          }
        }
        s.position.set(x, y);
        s.rotation = rotation;
        s.width = size * z * flip;
        s.height = size * z;
        s.alpha = alpha;
      }
      for (const b of bursts) {
        const age = wrap(t + b.offset, b.period),
          launch = 0.82,
          burst = 3.46;
        const x = b.x * w,
          y = b.y * h,
          rocket = b.rocket,
          v = clamp(age / launch);
        rocket.alpha = age < launch ? Math.sin(v * Math.PI) : 0;
        rocket.position.set(x + 9 * u * Math.sin(v * 5), h - (h - y) * (1 - (1 - v) ** 1.62) + 110 * u);
        rocket.rotation = -Math.PI / 2;
        rocket.width = 235 * u;
        rocket.height = 36 * u;
        const q = (age - launch) / burst,
          active = q >= 0 && q < 1;
        b.flash.position.set(x, y);
        b.flash.width = b.flash.height = 1170 * u;
        b.flash.alpha = active ? Math.exp(-q * 9) : 0;
        const spread = b.radius * u * (1 - Math.exp(-Math.max(q, 0) * 4.5));
        for (const bit of b.bits) {
          const s = bit.s,
            tail = bit.tail;
          s.visible = tail.visible = active;
          if (!active) continue;
          const dx = Math.cos(bit.a),
            dy = Math.sin(bit.a),
            mass = bit.v;
          s.position.set(x + dx * spread * mass + q * q * 120 * u, y + dy * spread * mass + q * q * 337 * u);
          s.width = s.height = bit.size * u * (1 - 0.5 * q);
          s.alpha = (1 - q) ** 0.74 * (0.62 + 0.38 * Math.sin(q * 46 + bit.a * 27) ** 2);
          const speed = b.radius * 4.5 * Math.exp(-q * 4.5) * mass,
            angle = Math.atan2(dy * speed + q * 674, dx * speed + 240 * q),
            length = u * (74 + q * 136 + 266 * Math.exp(-q * 5)) * mass * clamp(16 * q);
          tail.position.set(
            s.position.x - Math.cos(angle) * length * 0.49,
            s.position.y - Math.sin(angle) * length * 0.49,
          );
          tail.rotation = angle;
          tail.width = length;
          tail.height = 29 * u;
          tail.alpha = (1 - q) ** 1.15 * 0.97;
        }
      }
      if (opt && opt.size !== 1)
        for (let k = firstParticle; k < container.children.length; k++) {
          const sprite = container.children[k];
          if (sprite.visible) {
            sprite.scale.x *= opt.size;
            sprite.scale.y *= opt.size;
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
    if (opt) {
      const x = (engine.stageWidth || api.stageSize?.width || 2560) / 2,
        y = (engine.stageHeight || api.stageSize?.height || 1440) / 2;
      container.angle = opt.angle;
      container.position.set(x, y);
      const cs = Math.abs(Math.cos(container.rotation)),
        sn = Math.abs(Math.sin(container.rotation));
      container.pivot.set(x * cs + y * sn, x * sn + y * cs);
    }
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
  function createSpectacleLayer(preset, foreground, opt) {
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
    const total = Math.round(preset.count * (opt?.density ?? 1)),
      near = Math.ceil(total * (opt?.front ?? frontShare)),
      count = foreground ? near : total - near;
    const back = !foreground || opt?.front === 1;
    function sprite(shape, tint = 0xffffff, additive = true) {
      if (!textures.has(shape)) textures.set(shape, drawTexture(shape));
      const s = new Sprite(textures.get(shape));
      s.anchor.set(0.5);
      s.tint = opt?.tint ?? tint;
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
      decoration('haze', [0x5d26d6, 0xf0478c, 0x2f7be5], foreground ? 1 : 3, 'nebula');
      if (back) decoration('spiral', 0xffffff, 1, 'spiral');
      decoration('glow', foreground ? 0xffb070 : 0xffedef, 1, 'core');
    }
    if (kind === 'aurora' && back) {
      decoration('aurora', [0x96a2ff, 0xffffff, 0x69ffdd], 3, 'curtain');
      decoration('haze', [0x1eedcf, 0xa442ea], 2, 'horizon');
    }
    if (kind === 'magic') {
      if (back) {
        decoration('haze', 0x5245ff, 1, 'core');
        decoration('sigil', 0xffcf77, 1, 'sigil');
        decoration('dial', 0x93eaff, 1, 'dial');
      }
      decoration('ring', foreground ? 0xffd985 : 0xa581ff, 1, 'seal');
    }
    if (kind === 'thunder') {
      if (back) {
        decoration('boltA', 0xbcd6ff, 1, 'bolt');
        decoration('boltB', 0xe7c9ff, 1, 'fork');
      }
      decoration('haze', 0x9fb4ff, 1, 'flash');
    }
    if (kind === 'goldenStage') {
      if (back) {
        decoration('spotlight', [0xffc04b, 0xfff6c9], 7, 'spotlight');
        decoration('star', 0xffde80, 7, 'lamp');
      }
      decoration('haze', 0xff9b27, 2, 'footlight');
    }
    if (kind === 'prism') {
      decoration('haze', [0xff5465, 0x498aff, 0xa76aff], foreground ? 1 : 3, 'nebula');
      if (back) decoration('glassArc', 0xffffff, 2, 'prismArc');
    }
    if (kind === 'petalStorm' || kind === 'butterflyDream')
      decoration('haze', kind === 'petalStorm' ? [0xf11d5c, 0xff995f] : [0x2869ff, 0xbd36ff], 2, 'nebula');
    if (kind === 'warp') {
      if (back) decoration('ring', [0x65cfff, 0xaa68ff, 0x2c7fff], 4, 'warpRing');
      decoration('glow', 0x7dcfff, 1, 'core');
    }
    const firstParticle = container.children.length;
    for (let i = 0; i < count; i++) {
      const p = { x: rng(), y: rng(), z: rng(), phase: rng() * TAU, speed: 0.65 + rng() * 0.7, i };
      let shape = 'glow',
        tint = colors[2 + (i % 4)],
        add = true;
      if (kind === 'galaxy') {
        shape = i % 13 === 0 ? 'star' : 'glow';
        tint = [0xa5eaff, 0xf0dcff, 0xffac71, 0x8b82ff][i % 4];
      }
      if (kind === 'aurora') {
        shape = i % 9 === 0 ? 'star' : 'glow';
        tint = i % 3 ? 0xcbfffb : 0xcfa2ff;
      }
      if (kind === 'magic') {
        shape = i % 5 ? 'glow' : 'glint';
        tint = i % 3 ? 0xffca52 : 0x97f4ff;
      }
      if (kind === 'downpour2') {
        p.depth = foreground ? 0.46 + 0.54 * p.z : 0.06 + 0.39 * p.z;
        shape = foreground ? (p.depth > 0.92 ? 'rainNear' : 'rainDrop') : 'rainThread';
        tint = foreground ? 0xf1f9ff : 0xe3f0f6;
        add = false;
      }
      if (kind === 'downpour') {
        shape = 'trail';
        tint = foreground ? 0xe1eff8 : 0xadc1d0;
        add = false;
      }
      if (kind === 'thunder') {
        shape = 'rainThread';
        tint = 0xcadfff;
        add = false;
      }
      if (kind === 'goldenStage') {
        shape = i % 4 ? (i % 3 ? 'paper' : 'glow') : 'star';
        tint = [0xffca40, 0xffe7a0, 0xff9518, 0xfff1bf][i % 4];
        add = i % 4 === 0 || i % 3 === 0;
      }
      if (kind === 'meteorStorm' || kind === 'warp') {
        shape = kind === 'warp' ? 'jet' : 'skyLine';
        tint = (kind === 'warp' ? [0x41bfff, 0xf36aff, 0x95f9ff, 0x6a67ff] : [0x73bdff, 0xffbaa1, 0xb499ff, 0x96fff2])[
          i % 4
        ];
        p.head = sprite(i % 5 ? 'glow' : 'star', tint);
      }
      if (kind === 'prism') {
        shape = i % 4 ? 'bokeh' : 'glint';
        tint = [0xff929a, 0xffbb6b, 0x5defff, 0x7396ff, 0xf89cff][i % 5];
        if (i % 5 === 0) p.halo = sprite('haze', tint);
      }
      if (kind === 'petalStorm') {
        shape = i % 7 ? 'petal' : 'glint';
        tint = [0xff5594, 0xffe8df, 0xfb274f, 0xffafb9][i % 4];
        add = i % 7 === 0;
      }
      if (kind === 'butterflyDream') {
        shape = i % 4 ? (i % 3 ? 'moth' : 'butterfly') : 'star';
        tint = i % 4 ? 0xffffff : 0xbbf9ff;
        add = i % 4 === 0;
        if (i % 4) p.halo = sprite('glow', i % 3 ? 0xff52e0 : 0x3cbaff);
      }
      p.s = sprite(shape, tint, add);
      particles.push(p);
    }
    // Integral of the crosswind, so rain and impact points agree at any frame rate.
    const rainWind = (t) => 0.23 * t + 0.13 * (1 - Math.cos(t * 0.83)) + 0.02 * Math.sin(t * 1.7);
    let elapsed = 0,
      destroyed = false;
    function render() {
      const w = opt?.angle ? 2 * container.pivot.x : Number(engine.stageWidth || api.stageSize?.width) || 2560,
        h = opt?.angle ? 2 * container.pivot.y : Number(engine.stageHeight || api.stageSize?.height) || 1440,
        u = opt?.angle
          ? Math.min(
              (engine.stageWidth || api.stageSize?.width || 2560) / 2560,
              (engine.stageHeight || api.stageSize?.height || 1440) / 1440,
            )
          : Math.min(w / 2560, h / 1440),
        t = opt?.preview ? opt.time() : elapsed * (opt?.speed ?? 1);
      const cx = w * 0.5,
        cy = h * 0.46,
        depth = foreground ? 1 : 0.72;
      const wind = kind === 'downpour' || kind === 'downpour2' ? rainWind(t) : 0;
      const rainSlope = kind === 'downpour2' ? 0.23 + 0.1079 * Math.sin(t * 0.83) + 0.034 * Math.cos(t * 1.7) : 0;
      const rainAngle =
        kind === 'downpour'
          ? Math.PI / 2 + Math.atan(0.23 + 0.1079 * Math.sin(t * 0.83) + 0.034 * Math.cos(t * 1.7))
          : 0;
      container.alpha =
        (opt ? opt.alpha(elapsed * 1000, 650) : clamp(t / 0.65)) *
        (foreground ? 1 : kind === 'downpour2' ? 0.94 : 0.65);
      for (const d of decor) {
        const s = d.s,
          i = d.i,
          phase = d.phase;
        switch (d.role) {
          case 'nebula': {
            const a = phase + t * 0.16;
            s.position.set(cx + Math.sin(a) * w * 0.39, cy + Math.cos(a * 0.87) * h * 0.34);
            s.width = w * 0.79;
            s.height = h * 0.96;
            s.rotation = 0.18 * Math.sin(phase + t * 0.11);
            s.alpha = (foreground ? 0.11 : 0.31) + 0.04 * Math.cos(a);
            break;
          }
          case 'core':
            s.position.set(cx, cy);
            s.width = s.height = (kind === 'galaxy' ? 1320 : kind === 'warp' ? 1060 : 1860) * u;
            s.alpha = kind === 'magic' ? 0.42 : foreground ? 0.25 : 0.72;
            break;
          case 'spiral':
            s.position.set(cx, cy);
            s.width = s.height = 2260 * u;
            s.rotation = t * 0.135;
            s.alpha = 0.81;
            break;
          case 'curtain': {
            s.position.set(cx + Math.sin(t * 0.22 + phase) * w * 0.093, h * (0.048 + i * 0.109));
            s.width = w * 1.41;
            s.height = h * (0.78 + i * 0.051 + 0.074 * Math.cos(0.35 * t + phase));
            s.rotation = 0.13 * Math.sin(t * 0.18 + phase) + (i - 1) * 0.08;
            s.alpha = 0.69 + 0.17 * Math.sin(t * 0.42 + phase);
            break;
          }
          case 'horizon':
            s.position.set(w * (0.18 + i * 0.62), h * (0.27 + 0.07 * Math.cos(t * 0.42 + phase)));
            s.width = w * 0.93;
            s.height = h * 0.77;
            s.alpha = 0.36;
            break;
          case 'sigil':
          case 'dial': {
            const q = clamp((t - (d.role === 'dial' ? 0.19 : 0)) / 0.97),
              k = 1 - (1 - q) ** 3;
            s.position.set(cx, cy);
            s.width = s.height = (d.role === 'dial' ? 1540 : 1270) * u * (0.15 + 0.85 * k);
            s.rotation = (d.role === 'dial' ? -1 : 1) * (0.12 * t + k * 1.32);
            s.alpha = 0.79 + 0.15 * Math.cos(t * 2.15);
            break;
          }
          case 'seal': {
            const q = clamp((t - 0.11) / 0.94);
            s.position.set(cx, h * 0.845);
            s.width = (foreground ? 1730 : 1900) * u * (1 - (1 - q) ** 3);
            s.height = s.width * 0.216;
            s.alpha = (foreground ? 0.57 : 0.87) * q;
            break;
          }
          case 'rainMist':
            s.position.set(
              (w * (i + 0.5)) / 5 + w * 0.09 * Math.sin(t * 0.48 + phase),
              h * (0.89 + 0.06 * Math.sin(t * 0.32 + phase)),
            );
            s.width = w * (0.55 + i * 0.04);
            s.height = h * (0.21 + 0.04 * Math.cos(t * 0.6 + phase));
            s.alpha = 0.23;
            break;
          case 'bolt':
          case 'fork':
          case 'flash': {
            const time = t + 0.5,
              strike = Math.floor(time / 4.4),
              q = wrap(time, 4.4),
              left = strike % 2 === 0,
              side = left ? 1 : -1;
            const power =
              clamp((q - 0.84) * 24) * Math.exp(-4.5 * Math.max(0, q - 0.94)) +
              0.59 * clamp((q - 1.17) * 34) * Math.exp(-8 * Math.max(0, q - 1.22));
            const x = w * ((left ? 0.22 : 0.78) + 0.064 * Math.sin(strike * 13));
            if (d.role === 'flash') {
              s.position.set(x, h * 0.24);
              s.width = 1.44 * w;
              s.height = h * 1.82;
              s.alpha = power * (foreground ? 0.23 : 0.77);
              break;
            }
            const fork = d.role === 'fork';
            s.position.set(x + (fork ? side * 0.12 * w : 0), h * (fork ? 0.24 : 0.34));
            s.height = h * (fork ? 0.68 : 0.91);
            s.width = s.height * 0.69;
            s.rotation = (fork ? -0.19 : 0.12) * side;
            s.alpha = power * (fork ? 0.61 : 1);
            break;
          }
          case 'lamp':
          case 'spotlight': {
            const k = i - 3,
              a = 0.09 * k + 0.48 * Math.sin(t * 1.16 + i * 1.27),
              lamp = d.role === 'lamp';
            s.anchor.set(0.5, lamp ? 0.5 : 0);
            s.position.set(w * (0.5 + k * 0.144), h * (0.052 + 0.017 * Math.abs(k)));
            s.width = lamp ? 280 * u : 811 * u;
            s.height = lamp ? 310 * u : 2240 * u;
            s.rotation = lamp ? t * 0.25 : a;
            s.alpha = lamp ? 0.89 : 0.55 + 0.135 * Math.sin(i + t * 2);
            break;
          }
          case 'footlight':
            s.position.set(w * (0.11 + i * 0.78), h * 0.94);
            s.width = 1360 * u;
            s.height = 1120 * u;
            s.alpha = foreground ? 0.21 : 0.51;
            break;
          case 'prismArc':
            s.position.set(w * (i ? 0.11 : 0.92), h * (i ? 0.12 : 0.79));
            s.width = s.height = u * (1550 + 240 * Math.sin(0.26 * t + phase));
            s.rotation = (i ? 0 : Math.PI) + 0.27 * Math.sin(0.43 * t);
            s.alpha = 0.75;
            break;
          case 'warpRing': {
            const q = wrap(t * 0.39 + i * 0.25, 1);
            s.position.set(cx, cy);
            s.width = (75 + q ** 3 * 3360) * u;
            s.height = s.width * 0.76;
            s.rotation = 0.37 * t + 0.07 * Math.sin(t * 0.6);
            s.alpha = 0.53 * Math.sin(q * Math.PI);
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
            const q = 0.06 + 0.94 * p.x,
              r = (65 + 1120 * q) * u,
              a = (TAU * (p.i % 3)) / 3 - 4.2 * q + t * 0.135 + (p.y - 0.5) * (0.58 + q * 1.12);
            x = cx + r * Math.cos(a);
            y = cy + r * Math.sin(a);
            size = (p.i % 13 ? 16 : 54) + p.z ** 2 * 54;
            alpha = (0.34 + 0.63 * Math.sin(t * 1.71 + phase) ** 2) * clamp(q * 6);
            rotation = 0.13 * t + p.phase;
            break;
          }
          case 'aurora': {
            const q = wrap(p.y + 0.012 * t * p.speed, 1);
            x += Math.sin(0.36 * t + phase) * 36 * u;
            y = (0.83 - q) * h;
            size = 14 + 53 * p.z ** 2;
            alpha = (0.31 + 0.68 * Math.sin(1.37 * t + phase) ** 2) * clamp(4 * q);
            rotation = 0.21 * t;
            break;
          }
          case 'magic': {
            const q = wrap(p.x + t * 0.141 * p.speed, 1),
              a = phase + t * 0.25 + q * 0.6,
              r = (534 + 326 * p.y) * u * (1 - 0.34 * q);
            x = cx + Math.cos(a) * r;
            y = h * 0.846 + Math.sin(a) * r * 0.21 - q * h * 0.87;
            size = 24 + p.z ** 2 * 71;
            alpha = Math.sin(q * Math.PI) ** 0.74;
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
            const q = wrap(p.y + t * (foreground ? 1.1 : 0.79) * p.speed, 1),
              gust = 0.51 + 0.15 * Math.sin(0.92 * t);
            x = wrap(x - q * h * gust + 95 * u * Math.sin(t * 0.9), w + 160 * u) - 80 * u;
            y = q * (h + 300 * u) - 150 * u;
            s.position.set(x, y);
            s.width = (83 + p.z * 163) * u * depth;
            s.height = (4 + 7 * p.z) * u * depth;
            s.rotation = Math.PI / 2 + Math.atan((gust * h) / (h + 300 * u));
            s.alpha = 0.44 + p.z * 0.34;
            continue;
          }
          case 'goldenStage': {
            const flake = p.i % 4 && p.i % 3,
              q = wrap(p.y + t * (flake ? 0.124 : 0.081) * p.speed, 1),
              a = t * 2.8 * p.speed + phase;
            x += u * (91 * Math.sin(a * 0.54) + 46 * Math.sin(t * 0.88));
            y = h * (flake ? 1.16 * q - 0.08 : 1.08 - 1.16 * q);
            size = flake ? 31 + p.z * 47 : 26 + 89 * p.z ** 2;
            alpha = 0.47 + 0.52 * Math.sin(a) ** 2;
            rotation = flake ? phase + t * p.speed : 0.31 * t;
            flip = flake ? 0.15 + 0.85 * Math.abs(Math.sin(a)) : 1;
            break;
          }
          case 'meteorStorm': {
            const q = wrap(p.y + t * (0.43 + 0.29 * p.z), 1),
              dx = -0.79 * w,
              dy = h * (1.28 + 0.18 * p.x);
            x = (0.02 + p.x * 1.81) * w + dx * q;
            y = -0.24 * h + dy * q;
            alpha = clamp(5 * q) * clamp((1 - q) * 6);
            const angle = Math.atan2(dy, dx),
              length = (370 + p.z ** 2 * 948) * u * depth;
            s.position.set(x - Math.cos(angle) * length * 0.49, y - Math.sin(angle) * length * 0.49);
            s.width = length;
            s.height = (27 + p.z ** 2 * 49) * u * depth;
            s.rotation = angle;
            s.alpha = alpha;
            p.head.position.set(x, y);
            p.head.width = p.head.height = (59 + p.z * 119) * u * depth;
            p.head.alpha = alpha;
            continue;
          }
          case 'prism': {
            const q = wrap(p.y + t * 0.071 * p.speed, 1),
              k = 0.5 + 0.5 * Math.cos(0.84 * t + phase);
            x = w * (0.5 + (p.i % 2 ? 1 : -1) * (0.14 + 0.43 * p.x)) + 112 * u * Math.sin(0.57 * t + phase);
            y = h * (1.22 - 1.44 * q);
            size = (p.i % 4 ? 96 + p.z ** 2 * 451 : 33 + p.z * 66) * (0.75 + 0.34 * k);
            alpha = (p.i % 4 ? 0.22 + 0.27 * k : 0.51 + 0.43 * k) * Math.sin(Math.PI * q) ** 0.65;
            rotation = t * 0.28 + phase;
            if (p.halo) {
              p.halo.position.set(x, y);
              p.halo.width = p.halo.height = size * u * depth * 2.1;
              p.halo.alpha = alpha * 0.5;
            }
            break;
          }
          case 'petalStorm': {
            const q = wrap(p.x + t * 0.115 * p.speed, 1),
              a = ((p.i % 3) * TAU) / 3 + q * 6.4 + t * 0.51 + (p.y - 0.5) * 0.94,
              r = (420 + 1020 * q + 100 * Math.sin(3 * a)) * u;
            x = cx + Math.cos(a) * r;
            y = cy + Math.sin(a) * r * 0.61 + u * (p.z - 0.5) * 370;
            size = (38 + q * q * 125) * (0.59 + 0.75 * p.z);
            alpha = clamp(q * 7) * clamp((1 - q) * 5);
            rotation = a + t * p.speed;
            flip = 0.16 + 0.84 * Math.abs(Math.cos(t * 3.63 + phase));
            break;
          }
          case 'butterflyDream': {
            const q = wrap(p.x + t * 0.062 * p.speed, 1),
              a = phase + t * 1.38,
              wing = 0.5 + 0.5 * Math.cos(11 * t * p.speed + phase + 0.75 * Math.sin(a));
            x =
              w * (0.5 + (p.i % 2 ? 1 : -1) * (0.138 + 0.33 * p.y + 0.094 * Math.sin(7 * q + phase))) +
              78 * u * Math.sin(a);
            y = h * (1.12 - 1.31 * q) + u * (94 * Math.cos(a * 0.83) + 14 * wing);
            size = (p.i % 4 ? 40 : 18) + p.z ** 2 * 114;
            rotation = 0.44 * Math.sin(a);
            flip = p.i % 4 ? 0.18 + 0.82 * wing ** 0.74 : 1;
            alpha = clamp(6 * q) * clamp(6 * (1 - q));
            if (p.halo) {
              p.halo.position.set(x, y);
              p.halo.width = p.halo.height = size * u * depth * 2.6;
              p.halo.alpha = alpha * (0.39 + 0.34 * wing);
            }
            break;
          }
          case 'warp': {
            const q = wrap(p.x + t * 0.49 * p.speed, 1),
              a = phase + t * 0.141,
              r = (62 + q ** 3 * 1930) * u,
              dx = Math.cos(a),
              dy = Math.sin(a) * 0.76;
            x = cx + dx * r;
            y = cy + dy * r;
            const angle = Math.atan2(dy, dx),
              length = (6 + q ** 4 * 1160) * u;
            alpha = clamp(q * 3) * clamp((1 - q) * 7);
            s.position.set(x - dx * length * 0.49, y - dy * length * 0.49);
            s.width = length * Math.hypot(dx, dy);
            s.height = (6 + q * q * 51) * u;
            s.rotation = angle;
            s.alpha = alpha;
            p.head.position.set(x, y);
            p.head.width = p.head.height = (17 + q * q * 85) * u;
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
      if (opt && opt.size !== 1)
        for (let k = firstParticle; k < container.children.length; k++) {
          const sprite = container.children[k];
          if (sprite.visible) {
            sprite.scale.x *= opt.size;
            sprite.scale.y *= opt.size;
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
      for (const texture of textures.values()) texture.destroy(true);
      textures.clear();
      particles.length = 0;
      decor.length = 0;
    };
    if (opt) {
      const x = (engine.stageWidth || api.stageSize?.width || 2560) / 2,
        y = (engine.stageHeight || api.stageSize?.height || 1440) / 2;
      container.angle = opt.angle;
      container.position.set(x, y);
      const cs = Math.abs(Math.cos(container.rotation)),
        sn = Math.abs(Math.sin(container.rotation));
      container.pivot.set(x * cs + y * sn, x * sn + y * cs);
    }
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
    register(preset.id, { fg: (o) => createLayer(preset, true, o), bg: (o) => createLayer(preset, false, o) });
}

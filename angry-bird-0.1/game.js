(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const ui = Object.fromEntries(['game', 'overlay', 'sound', 'pause', 'restart', 'shop-open', 'shop-close', 'shop', 'shop-grid',
    'shop-wallet', 'shop-status', 'wallet', 'score', 'levelname', 'birdsleft', 'hint', 'notice', 'fatal',
    'panel-menu', 'panel-levels', 'panel-result', 'panel-paused', 'play', 'open-levels', 'level-grid', 'result-title',
    'result-stars', 'result-detail', 'result-next', 'result-retry', 'result-levels', 'resume', 'paused-levels', 'levels-back',
  ].map(id => [id, $(id)]));

  function fatal(error) {
    ui.fatal.hidden = false;
    if (error) console.error(error);
  }

  if (!window.AngryLevels || !window.Phaser) {
    fatal(new Error(!window.AngryLevels ? 'Angry Bird level data failed to load' : 'Phaser failed to load'));
    return;
  }
  const { WORLD, SLING, MATERIALS, BIRDS, PIG, LEVEL_COUNT, buildLevel, starsFor } = window.AngryLevels;

  const STORAGE_KEY = 'gry_angry_bird_0_1';
  const DAMAGE = { threshold: 3, scale: 3 };
  const BOOST_SPEED = 20;
  const BLAST = { radius: 100, damage: 140, push: 9 };
  const GRAVITY_STEP = 0.001 * (1000 / 60) ** 2;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const debugMode = new URLSearchParams(location.search).has('test');

  const SKINS = [
    { id: 'classic', name: 'Classic', price: 0, hat: 'none', trail: 0xffffff },
    { id: 'cap', name: 'Blue Cap', price: 15, hat: 'cap', trail: 0x6bb3ff },
    { id: 'headband', name: 'Headband', price: 20, hat: 'headband', trail: 0xff7a7a },
    { id: 'party', name: 'Party Hat', price: 30, hat: 'party', trail: 0xff7ad9 },
    { id: 'shades', name: 'Cool Shades', price: 40, hat: 'shades', trail: 0x9be37a },
    { id: 'tophat', name: 'Top Hat', price: 60, hat: 'tophat', trail: 0xc9c9c9 },
    { id: 'halo', name: 'Halo', price: 80, hat: 'halo', trail: 0xfff2a0 },
    { id: 'crown', name: 'Crown', price: 120, hat: 'crown', trail: 0xffd34d },
  ];

  const clamp = Phaser.Math.Clamp;

  // ---------- persistence ----------
  const store = {
    data: { coins: 0, owned: ['classic'], skin: 'classic', sound: true, levels: {} },
    warned: false,
    load() {
      try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
        if (!saved || typeof saved !== 'object') return;
        const ids = SKINS.map(skin => skin.id);
        const d = this.data;
        if (Number.isFinite(saved.coins) && saved.coins >= 0) d.coins = Math.floor(saved.coins);
        if (Array.isArray(saved.owned)) d.owned = ['classic', ...saved.owned.filter(id => ids.includes(id) && id !== 'classic')];
        if (d.owned.includes(saved.skin)) d.skin = saved.skin;
        if (typeof saved.sound === 'boolean') d.sound = saved.sound;
        if (saved.levels && typeof saved.levels === 'object') {
          for (let i = 0; i < LEVEL_COUNT; i += 1) {
            const entry = saved.levels[i];
            if (entry && Number.isFinite(entry.stars) && entry.stars >= 1) {
              d.levels[i] = { stars: clamp(Math.floor(entry.stars), 1, 3), best: Number.isFinite(entry.best) ? Math.max(0, Math.floor(entry.best)) : 0 };
            }
          }
        }
      } catch (error) {
        this.warn(error);
      }
    },
    save() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
      } catch (error) {
        this.warn(error);
      }
    },
    warn(error) {
      if (this.warned) return;
      this.warned = true;
      notify(`Progress cannot be saved in this browser (${error.name || 'storage error'}). The game still works.`);
    },
    unlocked(index) {
      return index === 0 || Boolean(this.data.levels[index - 1]);
    },
    firstOpenLevel() {
      for (let i = 0; i < LEVEL_COUNT; i += 1) if (!this.data.levels[i]) return i;
      return LEVEL_COUNT - 1;
    },
  };

  function notify(message) {
    ui.notice.textContent = message;
    ui.notice.hidden = false;
  }

  // ---------- audio ----------
  const audio = {
    ctx: null,
    ensure() {
      if (!store.data.sound) return null;
      try {
        if (!this.ctx) {
          const Context = window.AudioContext || window.webkitAudioContext;
          if (!Context) return null;
          this.ctx = new Context();
        }
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return this.ctx;
      } catch (error) {
        return null;
      }
    },
    tone(ctx, from, to, duration, type, volume, delay = 0) {
      const start = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(from, start);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + duration);
      gain.gain.setValueAtTime(volume, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    },
    noise(ctx, duration, volume) {
      const length = Math.floor(ctx.sampleRate * duration);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      gain.gain.value = volume;
      source.buffer = buffer;
      source.connect(gain).connect(ctx.destination);
      source.start();
    },
    play(name) {
      const ctx = this.ensure();
      if (!ctx) return;
      if (name === 'launch') this.tone(ctx, 220, 620, 0.18, 'triangle', 0.12);
      else if (name === 'ability') this.tone(ctx, 500, 1100, 0.14, 'square', 0.06);
      else if (name === 'thud') { this.noise(ctx, 0.08, 0.1); this.tone(ctx, 140, 60, 0.08, 'sine', 0.12); }
      else if (name === 'break') { this.noise(ctx, 0.18, 0.14); this.tone(ctx, 320, 90, 0.16, 'sawtooth', 0.05); }
      else if (name === 'pig') { this.tone(ctx, 420, 120, 0.22, 'square', 0.08); this.noise(ctx, 0.1, 0.06); }
      else if (name === 'boom') { this.noise(ctx, 0.45, 0.22); this.tone(ctx, 120, 35, 0.4, 'sine', 0.2); }
      else if (name === 'win') [523, 659, 784, 1047].forEach((f, i) => this.tone(ctx, f, f, 0.2, 'square', 0.06, i * 0.12));
      else if (name === 'lose') [392, 330, 262].forEach((f, i) => this.tone(ctx, f, f * 0.97, 0.28, 'triangle', 0.1, i * 0.2));
    },
  };

  // ---------- drawing ----------
  function shade(color, factor) {
    const r = clamp(Math.round(((color >> 16) & 255) * factor), 0, 255);
    const g = clamp(Math.round(((color >> 8) & 255) * factor), 0, 255);
    const b = clamp(Math.round((color & 255) * factor), 0, 255);
    return (r << 16) | (g << 8) | b;
  }

  function withGraphics(scene, key, width, height, draw) {
    if (scene.textures.exists(key)) return key;
    const g = scene.make.graphics({ x: 0, y: 0, add: false });
    draw(g);
    g.generateTexture(key, width, height);
    g.destroy();
    return key;
  }

  function drawHat(g, hat, cx, cy, r) {
    const top = cy - r * 0.85;
    if (hat === 'cap') {
      g.fillStyle(0x2f6fd0, 1);
      g.beginPath(); g.arc(cx, top + r * 0.35, r * 0.82, Math.PI, 0, false); g.closePath(); g.fillPath();
      g.fillRect(cx - r * 0.2, top + r * 0.3, r * 1.2, r * 0.16);
    } else if (hat === 'headband') {
      g.lineStyle(r * 0.22, 0xffffff, 1);
      g.beginPath(); g.arc(cx, cy, r * 0.82, Math.PI * 1.12, Math.PI * 1.88, false); g.strokePath();
    } else if (hat === 'party') {
      g.fillStyle(0xe63fb5, 1);
      g.fillTriangle(cx - r * 0.45, top + r * 0.2, cx + r * 0.45, top + r * 0.2, cx, top - r * 0.85);
      g.fillStyle(0xffe45c, 1);
      g.fillCircle(cx, top - r * 0.85, r * 0.14);
    } else if (hat === 'shades') {
      g.fillStyle(0x15151a, 1);
      g.fillRect(cx - r * 0.2, cy - r * 0.4, r * 1.15, r * 0.4);
    } else if (hat === 'tophat') {
      g.fillStyle(0x1b1b22, 1);
      g.fillRect(cx - r * 0.5, top - r * 0.75, r, r * 0.85);
      g.fillRect(cx - r * 0.85, top + r * 0.05, r * 1.7, r * 0.2);
      g.fillStyle(0xc63a3a, 1);
      g.fillRect(cx - r * 0.5, top - r * 0.05, r, r * 0.15);
    } else if (hat === 'halo') {
      g.lineStyle(r * 0.14, 0xffe45c, 1);
      g.strokeEllipse(cx, top - r * 0.35, r * 1.1, r * 0.34);
    } else if (hat === 'crown') {
      g.fillStyle(0xffd23d, 1);
      g.fillPoints([
        new Phaser.Geom.Point(cx - r * 0.6, top + r * 0.2), new Phaser.Geom.Point(cx - r * 0.6, top - r * 0.45),
        new Phaser.Geom.Point(cx - r * 0.3, top - r * 0.1), new Phaser.Geom.Point(cx, top - r * 0.6),
        new Phaser.Geom.Point(cx + r * 0.3, top - r * 0.1), new Phaser.Geom.Point(cx + r * 0.6, top - r * 0.45),
        new Phaser.Geom.Point(cx + r * 0.6, top + r * 0.2),
      ], true);
      g.fillStyle(0xd13b3b, 1);
      g.fillCircle(cx, top - r * 0.05, r * 0.1);
    }
  }

  function drawBird(g, type, skin, r) {
    const cx = r * 2;
    const cy = r * 2;
    const base = BIRDS[type].color;
    const outline = shade(base, 0.5);
    g.fillStyle(outline, 1);
    if (type === 'red') {
      g.fillTriangle(cx - r * 0.35, cy - r * 0.8, cx - r * 0.05, cy - r * 1.4, cx + r * 0.1, cy - r * 0.85);
      g.fillTriangle(cx - r * 0.05, cy - r * 0.9, cx + r * 0.3, cy - r * 1.5, cx + r * 0.45, cy - r * 0.8);
    } else if (type === 'blue') {
      g.fillTriangle(cx - r * 0.2, cy - r * 0.85, cx + r * 0.05, cy - r * 1.35, cx + r * 0.3, cy - r * 0.85);
    } else if (type === 'yellow') {
      g.fillStyle(base, 1);
      g.fillTriangle(cx - r * 0.95, cy - r * 0.2, cx - r * 0.55, cy - r * 1.35, cx + r * 0.5, cy - r * 0.8);
    } else {
      g.lineStyle(r * 0.12, 0x6b4a2a, 1);
      g.lineBetween(cx - r * 0.1, cy - r * 0.9, cx - r * 0.3, cy - r * 1.35);
      g.fillStyle(0xffa133, 1);
      g.fillCircle(cx - r * 0.3, cy - r * 1.4, r * 0.18);
    }
    g.fillStyle(base, 1);
    g.fillCircle(cx, cy, r);
    g.lineStyle(Math.max(2, r * 0.1), outline, 1);
    g.strokeCircle(cx, cy, r);
    g.fillStyle(shade(base, type === 'black' ? 2.2 : 1.4), 1);
    g.fillEllipse(cx - r * 0.05, cy + r * 0.5, r * 1.15, r * 0.55);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(cx + r * 0.15, cy - r * 0.12, r * 0.27);
    g.fillCircle(cx + r * 0.58, cy - r * 0.12, r * 0.24);
    g.fillStyle(0x111111, 1);
    g.fillCircle(cx + r * 0.22, cy - r * 0.1, r * 0.1);
    g.fillCircle(cx + r * 0.62, cy - r * 0.1, r * 0.1);
    g.lineStyle(r * 0.16, 0x111111, 1);
    g.lineBetween(cx - r * 0.1, cy - r * 0.55, cx + r * 0.4, cy - r * 0.3);
    g.lineBetween(cx + r * 0.95, cy - r * 0.5, cx + r * 0.4, cy - r * 0.3);
    g.fillStyle(0xf5a31a, 1);
    g.fillTriangle(cx + r * 0.5, cy + r * 0.02, cx + r * 1.1, cy + r * 0.2, cx + r * 0.5, cy + r * 0.42);
    drawHat(g, skin.hat, cx, cy, r);
  }

  function birdTexture(scene, type, skinId, r) {
    const skin = SKINS.find(item => item.id === skinId) || SKINS[0];
    return withGraphics(scene, `bird-${type}-${skin.id}-${r}`, r * 4, r * 4, g => drawBird(g, type, skin, r));
  }

  function pigTexture(scene, big, hurt) {
    const r = big ? PIG.bigRadius : PIG.radius;
    const size = r * 3;
    return withGraphics(scene, `pig-${big ? 'big' : 'small'}-${hurt ? 'hurt' : 'ok'}`, size, size, g => {
      const c = size / 2;
      const body = hurt ? 0x7fb15b : 0x8fd35f;
      g.fillStyle(shade(body, 0.7), 1);
      g.fillCircle(c - r * 0.65, c - r * 0.85, r * 0.3);
      g.fillCircle(c + r * 0.65, c - r * 0.85, r * 0.3);
      g.fillStyle(body, 1);
      g.fillCircle(c, c, r);
      g.lineStyle(Math.max(2, r * 0.1), shade(body, 0.55), 1);
      g.strokeCircle(c, c, r);
      g.fillStyle(0xffffff, 1);
      g.fillCircle(c - r * 0.35, c - r * 0.25, r * 0.24);
      g.fillCircle(c + r * 0.35, c - r * 0.25, r * 0.24);
      g.fillStyle(0x111111, 1);
      if (hurt) {
        g.lineStyle(r * 0.1, 0x111111, 1);
        [-0.35, 0.35].forEach(dx => {
          g.lineBetween(c + r * (dx - 0.12), c - r * 0.37, c + r * (dx + 0.12), c - r * 0.13);
          g.lineBetween(c + r * (dx + 0.12), c - r * 0.37, c + r * (dx - 0.12), c - r * 0.13);
        });
      } else {
        g.fillCircle(c - r * 0.35, c - r * 0.22, r * 0.1);
        g.fillCircle(c + r * 0.35, c - r * 0.22, r * 0.1);
      }
      g.fillStyle(shade(body, 1.15), 1);
      g.fillEllipse(c, c + r * 0.3, r * 0.85, r * 0.55);
      g.fillStyle(shade(body, 0.45), 1);
      g.fillCircle(c - r * 0.17, c + r * 0.3, r * 0.08);
      g.fillCircle(c + r * 0.17, c + r * 0.3, r * 0.08);
      if (big) {
        g.fillStyle(0xffd23d, 1);
        g.fillTriangle(c - r * 0.5, c - r * 0.95, c - r * 0.5, c - r * 1.4, c - r * 0.2, c - r * 1.1);
        g.fillTriangle(c - r * 0.2, c - r * 1.0, c, c - r * 1.5, c + r * 0.2, c - r * 1.0);
        g.fillTriangle(c + r * 0.5, c - r * 0.95, c + r * 0.5, c - r * 1.4, c + r * 0.2, c - r * 1.1);
        g.fillRect(c - r * 0.5, c - r * 1.0, r, r * 0.16);
      }
    });
  }

  function blockTexture(scene, material, w, h, cracked) {
    return withGraphics(scene, `block-${material}-${w}-${h}-${cracked ? 'c' : 'n'}`, w, h, g => {
      const spec = MATERIALS[material];
      g.fillStyle(spec.color, material === 'glass' ? 0.8 : 1);
      g.fillRect(0, 0, w, h);
      g.lineStyle(3, spec.edge, 1);
      g.strokeRect(1.5, 1.5, w - 3, h - 3);
      if (material === 'wood') {
        g.lineStyle(1, shade(spec.color, 0.75), 1);
        const long = w >= h;
        for (let p = 7; p < (long ? h : w) - 3; p += 7) long ? g.lineBetween(4, p, w - 4, p) : g.lineBetween(p, 4, p, h - 4);
      } else if (material === 'stone') {
        g.fillStyle(shade(spec.color, 0.8), 1);
        for (let i = 0; i < Math.max(3, (w * h) / 350); i += 1) g.fillRect(6 + ((i * 37) % Math.max(1, w - 12)), 5 + ((i * 53) % Math.max(1, h - 10)), 3, 3);
      } else {
        g.lineStyle(2, 0xffffff, 0.8);
        g.lineBetween(w * 0.2, h * 0.85, w * 0.45, h * 0.15);
        g.lineBetween(w * 0.5, h * 0.9, w * 0.62, h * 0.55);
      }
      if (cracked) {
        g.lineStyle(2, 0x2b2b2b, 0.9);
        g.beginPath();
        g.moveTo(w * 0.3, 2); g.lineTo(w * 0.42, h * 0.4); g.lineTo(w * 0.28, h * 0.62); g.lineTo(w * 0.5, h - 2);
        g.strokePath();
      }
    });
  }

  // ---------- scene ----------
  class AngryScene extends Phaser.Scene {
    constructor() {
      super('angry');
      this.state = 'menu';
      this.paused = false;
    }

    create() {
      this.M = Phaser.Physics.Matter.Matter;
      this.items = [];
      this.pigs = [];
      this.blocks = [];
      this.flying = [];
      this.queue = [];
      this.dirty = new Set();
      this.queueIcons = [];
      this.effects = [];
      this.lastThud = 0;
      this.trailClock = 0;
      this.buildBackdrop();
      this.matter.add.rectangle(WORLD.width / 2, WORLD.ground + 40, WORLD.width * 4, 80, { isStatic: true, friction: 1, label: 'ground' });
      this.aim = this.add.graphics().setDepth(7);
      this.matter.world.on('collisionstart', event => this.onCollision(event));
      this.input.on('pointerdown', pointer => this.onDown(pointer));
      this.input.on('pointermove', pointer => this.onMove(pointer));
      this.input.on('pointerup', () => this.onUp());
      this.input.on('pointerupoutside', () => this.onUp());
      this.game.events.on(Phaser.Core.Events.BLUR, () => controller.autoPause());
      controller.sceneReady(this);
    }

    buildBackdrop() {
      const sky = this.add.graphics().setDepth(0);
      sky.fillGradientStyle(0x6ec6ff, 0x6ec6ff, 0xd9f2ff, 0xd9f2ff, 1);
      sky.fillRect(0, 0, WORLD.width, WORLD.ground);
      sky.fillStyle(0x9ad98c, 1);
      sky.fillCircle(260, WORLD.ground + 60, 240);
      sky.fillCircle(700, WORLD.ground + 90, 300);
      sky.fillStyle(0x7cc872, 1);
      sky.fillCircle(520, WORLD.ground + 110, 220);
      sky.fillStyle(0xffffff, 0.9);
      [[120, 90, 1], [420, 60, 0.8], [760, 110, 1.1], [900, 50, 0.7]].forEach(([x, y, s]) => {
        sky.fillCircle(x, y, 24 * s); sky.fillCircle(x + 26 * s, y + 6 * s, 20 * s); sky.fillCircle(x - 26 * s, y + 8 * s, 18 * s);
      });
      const ground = this.add.graphics().setDepth(1);
      ground.fillStyle(0x5f9c3f, 1);
      ground.fillRect(0, WORLD.ground, WORLD.width, 14);
      ground.fillStyle(0x7a5230, 1);
      ground.fillRect(0, WORLD.ground + 14, WORLD.width, WORLD.height - WORLD.ground - 14);
      const sling = this.add.graphics().setDepth(2);
      sling.lineStyle(10, 0x6d4421, 1);
      sling.lineBetween(SLING.x, WORLD.ground, SLING.x, SLING.y + 40);
      sling.lineBetween(SLING.x, SLING.y + 40, SLING.x - 16, SLING.y - 6);
      this.add.graphics().setDepth(8).lineStyle(10, 0x8a5a2d, 1).lineBetween(SLING.x, SLING.y + 40, SLING.x + 16, SLING.y - 6);
    }

    clearLevel() {
      this.tweens.killAll();
      this.items.forEach(item => item.destroy());
      this.flying.forEach(bird => bird.destroy());
      this.queueIcons.forEach(icon => icon.destroy());
      this.effects.forEach(effect => effect.destroy());
      if (this.aimBird) this.aimBird.destroy();
      this.items = [];
      this.pigs = [];
      this.blocks = [];
      this.flying = [];
      this.queueIcons = [];
      this.effects = [];
      this.aimBird = null;
      this.dirty.clear();
      this.dragging = false;
      this.aim.clear();
      if (this.endTimer) this.endTimer.remove(false);
      this.endTimer = null;
    }

    loadLevel(index) {
      this.clearLevel();
      const data = buildLevel(index);
      this.levelIndex = index;
      this.levelName = data.name;
      this.queue = data.birds.slice();
      this.birdTotal = data.birds.length;
      this.score = 0;
      this.pigsTotal = data.pigs.length;
      this.ending = false;
      this.settleTime = 0;
      this.calmTime = 0;
      data.blocks.forEach(block => this.addBlock(block));
      data.pigs.forEach(pig => this.addPig(pig));
      this.state = 'menu';
      this.paused = false;
      this.scene.resume();
      this.showNextBird();
      this.state = 'menu';
      controller.updateHud(this);
    }

    addBlock(spec) {
      const material = MATERIALS[spec.m];
      const key = blockTexture(this, spec.m, spec.w, spec.h, false);
      const block = this.matter.add.image(spec.x, spec.y, key, undefined, {
        density: material.density, friction: material.friction, restitution: material.restitution, label: 'block',
      });
      block.setDepth(4);
      Object.assign(block, { kind: 'block', material: spec.m, hp: material.hp, maxHp: material.hp, size: [spec.w, spec.h], cracked: false });
      this.items.push(block);
      this.blocks.push(block);
    }

    addPig(spec) {
      const key = pigTexture(this, spec.big, false);
      const pig = this.matter.add.image(spec.x, spec.y, key, undefined, {
        shape: { type: 'circle', radius: spec.r }, density: PIG.density, friction: 0.6, restitution: 0.1, label: 'pig',
      });
      pig.setDepth(5);
      const hp = spec.big ? PIG.bigHp : PIG.hp;
      Object.assign(pig, { kind: 'pig', hp, maxHp: hp, big: spec.big, cracked: false });
      this.items.push(pig);
      this.pigs.push(pig);
    }

    showNextBird() {
      this.queueIcons.forEach(icon => icon.destroy());
      this.queueIcons = [];
      const type = this.queue.shift();
      if (!type) return;
      const skin = store.data.skin;
      const radius = BIRDS[type].radius;
      this.aimBird = this.add.image(SLING.x, SLING.y, birdTexture(this, type, skin, radius)).setDepth(6);
      this.aimBird.birdType = type;
      this.state = 'aiming';
      this.queue.forEach((next, slot) => {
        const r = BIRDS[next].radius;
        this.queueIcons.push(this.add.image(60 + slot * 34, WORLD.ground - r, birdTexture(this, next, skin, r)).setDepth(3));
      });
      controller.updateHud(this);
    }

    begin() {
      if (this.state === 'menu') this.state = this.aimBird ? 'aiming' : 'menu';
    }

    onDown(pointer) {
      if (this.paused || this.ending) return;
      if (this.state === 'aiming' && this.aimBird) {
        if (Phaser.Math.Distance.Between(pointer.worldX, pointer.worldY, this.aimBird.x, this.aimBird.y) < 70) {
          this.dragging = true;
          controller.hideHint();
          this.onMove(pointer);
        }
      } else if (this.state === 'flying') {
        this.useAbility();
      }
    }

    onMove(pointer) {
      if (!this.dragging || !this.aimBird) return;
      const radius = BIRDS[this.aimBird.birdType].radius;
      let dx = pointer.worldX - SLING.x;
      let dy = pointer.worldY - SLING.y;
      const length = Math.hypot(dx, dy);
      if (length > SLING.maxPull) { dx = (dx / length) * SLING.maxPull; dy = (dy / length) * SLING.maxPull; }
      const y = Math.min(SLING.y + dy, WORLD.ground - radius);
      this.aimBird.setPosition(SLING.x + dx, y);
      this.drawAim();
    }

    drawAim() {
      const bird = this.aimBird;
      const g = this.aim;
      g.clear();
      g.lineStyle(7, 0x3b2314, 1);
      g.lineBetween(SLING.x - 16, SLING.y - 6, bird.x - 6, bird.y);
      g.lineBetween(SLING.x + 16, SLING.y - 6, bird.x - 6, bird.y);
      let x = bird.x;
      let y = bird.y;
      let vx = (SLING.x - bird.x) * SLING.power;
      let vy = (SLING.y - bird.y) * SLING.power;
      for (let step = 1; step <= 60; step += 1) {
        vy += GRAVITY_STEP;
        x += vx;
        y += vy;
        if (step % 4 === 0 && step <= 36) {
          g.fillStyle(0xffffff, 1 - step / 48);
          g.fillCircle(x, y, 3.5);
        }
      }
    }

    onUp() {
      if (this.paused || this.ending || !this.dragging || !this.aimBird) return;
      this.dragging = false;
      const bird = this.aimBird;
      const dx = SLING.x - bird.x;
      const dy = SLING.y - bird.y;
      this.aim.clear();
      if (Math.hypot(dx, dy) < 22) {
        bird.setPosition(SLING.x, SLING.y);
        return;
      }
      this.launch(bird, dx * SLING.power, dy * SLING.power);
    }

    launch(aimBird, vx, vy) {
      const type = aimBird.birdType;
      const x = aimBird.x;
      const y = aimBird.y;
      aimBird.destroy();
      this.aimBird = null;
      this.flying = [this.spawnBird(type, x, y, vx, vy)];
      this.state = 'flying';
      this.settleTime = 0;
      this.calmTime = 0;
      audio.play('launch');
      controller.hideHint();
    }

    spawnBird(type, x, y, vx, vy, used = false) {
      const info = BIRDS[type];
      const key = birdTexture(this, type, store.data.skin, info.radius);
      const bird = this.matter.add.image(x, y, key, undefined, {
        shape: { type: 'circle', radius: info.radius }, density: info.density, friction: 0.6, frictionAir: 0, restitution: 0.25,
        collisionFilter: { group: -1 }, label: 'bird',
      });
      bird.setDepth(6);
      bird.setVelocity(vx, vy);
      Object.assign(bird, { kind: 'bird', birdType: type, used, age: 0, still: 0 });
      return bird;
    }

    useAbility() {
      const lead = this.flying.find(bird => !bird.used && bird.active);
      if (!lead) return;
      lead.used = true;
      const { x: vx, y: vy } = lead.body.velocity;
      if (lead.birdType === 'blue') {
        [-0.24, 0.24].forEach(angle => {
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          this.flying.push(this.spawnBird('blue', lead.x, lead.y, vx * cos - vy * sin, vx * sin + vy * cos, true));
        });
        audio.play('ability');
      } else if (lead.birdType === 'yellow') {
        const speed = Math.hypot(vx, vy) || 1;
        const target = Math.min(BOOST_SPEED, speed * 2.1);
        lead.setVelocity((vx / speed) * target, (vy / speed) * target);
        audio.play('ability');
      } else if (lead.birdType === 'black') {
        this.explode(lead);
      }
    }

    explode(bird) {
      const { x, y } = bird;
      this.flying = this.flying.filter(item => item !== bird);
      bird.destroy();
      audio.play('boom');
      this.flash(x, y, BLAST.radius, 0xffb347);
      if (!reducedMotion.matches) this.cameras.main.shake(180, 0.006);
      this.items.slice().forEach(item => {
        const distance = Phaser.Math.Distance.Between(x, y, item.x, item.y);
        if (distance > BLAST.radius + 20) return;
        const falloff = 1 - Math.min(1, distance / (BLAST.radius + 20));
        const length = distance || 1;
        const body = item.body;
        this.M.Sleeping.set(body, false);
        this.M.Body.setVelocity(body, {
          x: body.velocity.x + ((item.x - x) / length) * BLAST.push * falloff,
          y: body.velocity.y + ((item.y - y) / length) * BLAST.push * falloff - 2 * falloff,
        });
        this.hurt(item, BLAST.damage * falloff);
      });
    }

    flash(x, y, radius, color) {
      const ring = this.add.circle(x, y, 10, color, 0.7).setDepth(9);
      this.effects.push(ring);
      this.tweens.add({ targets: ring, radius, alpha: 0, duration: 320, onComplete: () => this.dropEffect(ring) });
    }

    dropEffect(effect) {
      this.effects = this.effects.filter(item => item !== effect);
      effect.destroy();
    }

    onCollision(event) {
      let loud = 0;
      event.pairs.forEach(({ bodyA, bodyB }) => {
        const a = bodyA.gameObject;
        const b = bodyB.gameObject;
        const rvx = bodyA.velocity.x - bodyB.velocity.x;
        const rvy = bodyA.velocity.y - bodyB.velocity.y;
        const speed = Math.hypot(rvx, rvy);
        const massA = bodyA.isStatic ? Infinity : bodyA.mass;
        const massB = bodyB.isStatic ? Infinity : bodyB.mass;
        const reduced = Number.isFinite(massA) && Number.isFinite(massB) ? (massA * massB) / (massA + massB) : Math.min(massA, massB);
        const impulse = speed * reduced;
        loud = Math.max(loud, impulse);
        [a, b].forEach(object => {
          if (object && object.kind === 'bird') object.body.frictionAir = 0.02;
        });
        const damage = (impulse - DAMAGE.threshold) * DAMAGE.scale;
        if (damage > 0) {
          if (a && a.hp !== undefined) this.hurt(a, damage);
          if (b && b.hp !== undefined) this.hurt(b, damage);
        }
      });
      if (loud > 6 && this.time.now - this.lastThud > 90) {
        this.lastThud = this.time.now;
        audio.play('thud');
      }
    }

    hurt(item, amount) {
      if (!item.active || item.dead || amount <= 0) return;
      item.hp -= amount;
      this.dirty.add(item);
    }

    processDirty() {
      this.dirty.forEach(item => {
        if (!item.active || item.dead) return;
        if (item.hp <= 0) {
          this.destroyItem(item);
        } else if (!item.cracked && item.hp < item.maxHp * 0.5) {
          item.cracked = true;
          item.setTexture(item.kind === 'pig' ? pigTexture(this, item.big, true) : blockTexture(this, item.material, item.size[0], item.size[1], true));
        }
      });
      this.dirty.clear();
    }

    destroyItem(item) {
      item.dead = true;
      const { x, y } = item;
      if (item.kind === 'pig') {
        this.pigs = this.pigs.filter(pig => pig !== item);
        this.addScore(item.big ? 10000 : 5000, x, y);
        this.puff(x, y, 0x8fd35f);
        audio.play('pig');
      } else {
        this.blocks = this.blocks.filter(block => block !== item);
        this.addScore(item.material === 'stone' ? 800 : 500, x, y);
        this.puff(x, y, MATERIALS[item.material].color);
        audio.play('break');
      }
      this.items = this.items.filter(other => other !== item);
      item.destroy();
    }

    addScore(points, x, y) {
      this.score += points;
      const label = this.add.text(x, y - 10, `+${points}`, { fontFamily: 'monospace', fontSize: '18px', color: '#fff7d6', stroke: '#2c2c2c', strokeThickness: 4 })
        .setOrigin(0.5).setDepth(10);
      this.effects.push(label);
      this.tweens.add({ targets: label, y: y - 50, alpha: 0, duration: 900, onComplete: () => this.dropEffect(label) });
      controller.updateHud(this);
    }

    puff(x, y, color) {
      for (let i = 0; i < 7; i += 1) {
        const angle = (Math.PI * 2 * i) / 7;
        const piece = this.add.circle(x, y, 4 + (i % 3), color, 1).setDepth(9);
        this.effects.push(piece);
        this.tweens.add({
          targets: piece, x: x + Math.cos(angle) * 34, y: y + Math.sin(angle) * 34, alpha: 0, duration: 450,
          onComplete: () => this.dropEffect(piece),
        });
      }
    }

    retireBird(bird) {
      this.flying = this.flying.filter(item => item !== bird);
      this.effects.push(bird);
      this.tweens.add({ targets: bird, alpha: 0, duration: 300, onComplete: () => this.dropEffect(bird) });
      bird.setSensor(true);
      bird.setStatic(true);
    }

    advance(delta) {
      if (this.state === 'menu' || this.paused) return;
      this.processDirty();
      if (!this.ending && this.pigs.length === 0 && ['aiming', 'flying', 'settling'].includes(this.state)) {
        this.ending = true;
        this.dragging = false;
        this.endTimer = this.time.delayedCall(1400, () => this.finish(true));
      }
      if (this.state === 'flying' || this.state === 'settling') {
        this.trailClock += delta;
        this.flying.slice().forEach(bird => {
          bird.age += delta;
          const out = bird.x < -60 || bird.x > WORLD.width + 140 || bird.y > WORLD.height + 120;
          bird.still = bird.age > 800 && bird.body.speed < 0.4 ? bird.still + delta : 0;
          if (this.trailClock > 70 && bird.body.speed > 2) this.addTrail(bird);
          if (out || bird.still > 1200 || bird.age > 9000) this.retireBird(bird);
        });
        if (this.trailClock > 70) this.trailClock = 0;
        if (this.state === 'flying' && this.flying.length === 0) {
          this.state = 'settling';
          this.settleTime = 0;
          this.calmTime = 0;
        }
        if (this.state === 'settling' && !this.ending) {
          this.settleTime += delta;
          const calm = this.items.every(item => item.body.speed < 0.2 && Math.abs(item.body.angularSpeed) < 0.02);
          this.calmTime = calm ? this.calmTime + delta : 0;
          if (this.calmTime > 700 || this.settleTime > 5000) {
            if (this.queue.length) this.showNextBird();
            else this.finish(false);
          }
        }
      }
    }

    addTrail(bird) {
      const skin = SKINS.find(item => item.id === store.data.skin) || SKINS[0];
      const dot = this.add.circle(bird.x, bird.y, 3, skin.trail, 0.8).setDepth(3);
      this.effects.push(dot);
      this.tweens.add({ targets: dot, alpha: 0, duration: 700, onComplete: () => this.dropEffect(dot) });
    }

    finish(win) {
      if (this.state === 'won' || this.state === 'lost') return;
      this.ending = true;
      this.state = win ? 'won' : 'lost';
      const birdsLeft = this.queue.length + (this.aimBird ? 1 : 0);
      if (win) this.score += birdsLeft * 10000;
      audio.play(win ? 'win' : 'lose');
      controller.onResult({
        win, score: this.score, stars: win ? starsFor(birdsLeft, this.birdTotal) : 0, pigs: this.pigsTotal, level: this.levelIndex,
      });
    }

    update(time, delta) {
      this.advance(Math.min(delta, 50));
    }

    setPaused(value) {
      this.paused = value;
      if (value) this.scene.pause();
      else this.scene.resume();
    }
  }

  // ---------- controller / DOM ----------
  const controller = {
    scene: null,
    level: 0,
    shopFilter: null,
    sceneReady(scene) {
      this.scene = scene;
      ui['shop-open'].disabled = false;
      scene.loadLevel(this.level);
      this.updateWallet();
      if (debugMode) window.angryBird = { scene, controller, store, SKINS };
    },
    showPanel(name) {
      ui.overlay.hidden = name === null;
      ['menu', 'levels', 'result', 'paused'].forEach(panel => { ui[`panel-${panel}`].hidden = panel !== name; });
      if (name) {
        const target = ui[`panel-${name}`].querySelector('button:not([disabled]):not([hidden])');
        if (target) target.focus({ preventScroll: true });
      }
    },
    start(index) {
      this.level = index;
      this.scene.loadLevel(index);
      this.showPanel(null);
      ui.hint.hidden = false;
      ui.pause.disabled = false;
      ui.pause.setAttribute('aria-pressed', 'false');
      this.scene.begin();
      ui.game.focus({ preventScroll: true });
    },
    hideHint() { ui.hint.hidden = true; },
    updateHud(scene) {
      ui.levelname.textContent = `${scene.levelIndex + 1}. ${scene.levelName}`;
      ui.score.textContent = scene.score.toLocaleString('en-GB');
      const left = scene.queue.length + (scene.aimBird ? 1 : 0) + scene.flying.length;
      ui.birdsleft.textContent = String(left);
    },
    updateWallet() {
      ui.wallet.textContent = store.data.coins;
      ui['shop-wallet'].textContent = store.data.coins;
    },
    onResult(result) {
      const record = store.data.levels[result.level];
      let coins = 0;
      if (result.win) {
        const first = !record;
        coins = result.pigs * 4 + result.stars * 5 + (first ? 10 : 0);
        store.data.coins += coins;
        store.data.levels[result.level] = {
          stars: Math.max(record ? record.stars : 0, result.stars), best: Math.max(record ? record.best : 0, result.score),
        };
        store.save();
        this.updateWallet();
      }
      ui['result-title'].textContent = result.win ? 'Level cleared!' : 'The pigs survived';
      ui['result-stars'].textContent = result.win ? '\u2605'.repeat(result.stars) + '\u2606'.repeat(3 - result.stars) : '';
      ui['result-stars'].setAttribute('aria-label', `${result.stars} of 3 stars`);
      ui['result-detail'].textContent = result.win ? `Score ${result.score.toLocaleString('en-GB')} · +${coins} coins` : 'Out of birds. Try a different angle or bird.';
      ui['result-next'].hidden = !(result.win && result.level < LEVEL_COUNT - 1);
      ui.pause.disabled = true;
      this.hideHint();
      this.showPanel('result');
      this.level = result.level;
    },
    buildLevelGrid() {
      ui['level-grid'].textContent = '';
      for (let i = 0; i < LEVEL_COUNT; i += 1) {
        const button = document.createElement('button');
        const entry = store.data.levels[i];
        button.type = 'button';
        button.className = 'level-btn';
        button.disabled = !store.unlocked(i);
        button.setAttribute('aria-label', `Level ${i + 1}${button.disabled ? ', locked' : `, ${entry ? entry.stars : 0} stars`}`);
        const number = document.createElement('b');
        number.textContent = String(i + 1);
        const stars = document.createElement('span');
        stars.setAttribute('aria-hidden', 'true');
        stars.textContent = button.disabled ? '\u{1F512}' : '\u2605'.repeat(entry ? entry.stars : 0) + '\u2606'.repeat(3 - (entry ? entry.stars : 0));
        button.append(number, stars);
        button.addEventListener('click', () => this.start(i));
        ui['level-grid'].append(button);
      }
    },
    openLevels() {
      this.buildLevelGrid();
      this.showPanel('levels');
    },
    levelsFromPause() {
      const scene = this.scene;
      scene.state = 'menu';
      scene.dragging = false;
      if (scene.endTimer) scene.endTimer.remove(false);
      scene.endTimer = null;
      ui.pause.disabled = true;
      ui.pause.setAttribute('aria-pressed', 'false');
      this.hideHint();
      this.openLevels();
    },
    togglePause() {
      const scene = this.scene;
      if (!scene || !['aiming', 'flying', 'settling'].includes(scene.state)) return;
      if (scene.paused) {
        scene.setPaused(false);
        this.showPanel(null);
      } else {
        scene.setPaused(true);
        this.showPanel('paused');
      }
      ui.pause.setAttribute('aria-pressed', String(scene.paused));
    },
    autoPause() {
      if (this.scene && !this.scene.paused && ['aiming', 'flying', 'settling'].includes(this.scene.state)) this.togglePause();
    },
    restart() {
      if (!this.scene || this.scene.state === 'menu') return;
      this.scene.setPaused(false);
      ui.pause.setAttribute('aria-pressed', 'false');
      this.start(this.scene.levelIndex);
    },
    toggleSound() {
      store.data.sound = !store.data.sound;
      store.save();
      ui.sound.setAttribute('aria-pressed', String(store.data.sound));
      if (store.data.sound) audio.play('ability');
    },
    openShop() {
      if (!this.scene || ui.shop.open) return;
      this.wasPaused = this.scene.paused;
      if (!this.scene.paused && ['aiming', 'flying', 'settling'].includes(this.scene.state)) {
        this.scene.setPaused(true);
        this.shopPaused = true;
      }
      this.renderShop();
      ui.shop.showModal();
    },
    renderShop(status = '') {
      ui['shop-grid'].textContent = '';
      ui['shop-status'].textContent = status;
      this.updateWallet();
      SKINS.forEach(skin => {
        const owned = store.data.owned.includes(skin.id);
        const card = document.createElement('div');
        card.className = `skin-card${store.data.skin === skin.id ? ' selected' : ''}`;
        const canvas = document.createElement('canvas');
        canvas.width = 96;
        canvas.height = 96;
        canvas.setAttribute('aria-hidden', 'true');
        const key = birdTexture(this.scene, 'red', skin.id, 24);
        canvas.getContext('2d').drawImage(this.scene.textures.get(key).getSourceImage(), 0, 0, 96, 96);
        const title = document.createElement('h3');
        title.textContent = skin.name;
        const price = document.createElement('div');
        price.className = 'skin-price';
        price.textContent = owned ? 'Owned' : `${skin.price} coins`;
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = store.data.skin === skin.id ? 'Equipped' : owned ? 'Equip' : 'Buy';
        button.disabled = store.data.skin === skin.id || (!owned && store.data.coins < skin.price);
        button.addEventListener('click', () => this.chooseSkin(skin));
        card.append(canvas, title, price, button);
        ui['shop-grid'].append(card);
      });
    },
    chooseSkin(skin) {
      const data = store.data;
      if (!data.owned.includes(skin.id)) {
        if (data.coins < skin.price) return;
        data.coins -= skin.price;
        data.owned.push(skin.id);
      }
      data.skin = skin.id;
      store.save();
      const scene = this.scene;
      if (scene.aimBird) {
        const type = scene.aimBird.birdType;
        scene.aimBird.setTexture(birdTexture(scene, type, skin.id, BIRDS[type].radius));
      }
      this.renderShop(`${skin.name} equipped.`);
    },
    closeShop() {
      if (this.shopPaused) {
        this.shopPaused = false;
        if (!this.wasPaused) {
          this.scene.setPaused(false);
        }
      }
    },
  };

  function wire() {
    ui.play.addEventListener('click', () => controller.start(controller.level));
    ui['open-levels'].addEventListener('click', () => controller.openLevels());
    ui['levels-back'].addEventListener('click', () => controller.showPanel('menu'));
    ui['result-next'].addEventListener('click', () => controller.start(controller.level + 1));
    ui['result-retry'].addEventListener('click', () => controller.start(controller.level));
    ui['result-levels'].addEventListener('click', () => controller.openLevels());
    ui.resume.addEventListener('click', () => controller.togglePause());
    ui['paused-levels'].addEventListener('click', () => controller.levelsFromPause());
    ui.pause.addEventListener('click', () => { controller.togglePause(); ui.pause.blur(); });
    ui.restart.addEventListener('click', () => { controller.restart(); ui.restart.blur(); });
    ui.sound.addEventListener('click', () => { controller.toggleSound(); ui.sound.blur(); });
    ui['shop-open'].addEventListener('click', () => controller.openShop());
    ui['shop-close'].addEventListener('click', () => ui.shop.close());
    ui.shop.addEventListener('close', () => controller.closeShop());
    ui.shop.addEventListener('click', event => { if (event.target === ui.shop) ui.shop.close(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) controller.autoPause(); });
    document.addEventListener('keydown', event => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (ui.shop.open) return;
      const key = event.key.toLowerCase();
      const scene = controller.scene;
      const gameplayKey = key.startsWith('arrow') || key === ' ';
      if (gameplayKey && scene && !scene.paused && !scene.ending && ui.overlay.hidden &&
          !event.target.closest('button, a, input, select, textarea, [contenteditable="true"]')) {
        if (scene.state === 'aiming' && scene.aimBird && key.startsWith('arrow')) {
          event.preventDefault();
          scene.dragging = true;
          const dx = key === 'arrowleft' ? -8 : key === 'arrowright' ? 8 : 0;
          const dy = key === 'arrowup' ? -8 : key === 'arrowdown' ? 8 : 0;
          scene.onMove({ worldX: scene.aimBird.x + dx, worldY: scene.aimBird.y + dy });
        } else if (key === ' ' && ['aiming', 'flying'].includes(scene.state)) {
          event.preventDefault();
          if (!event.repeat) {
            if (scene.state === 'aiming') scene.onUp();
            else scene.useAbility();
          }
        }
      } else if (key === 'p') controller.togglePause();
      else if (key === 's') controller.toggleSound();
      else if (key === 'b') controller.openShop();
      else if (key === 'r') controller.restart();
      else if (key === 'h' || key === 'escape') window.location.href = '../index.html';
    });
    ui.sound.setAttribute('aria-pressed', String(store.data.sound));
  }

  store.load();
  wire();
  controller.level = store.firstOpenLevel();
  ui.pause.disabled = true;
  ui['shop-open'].disabled = true;
  controller.showPanel('menu');

  try {
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: 'game',
      width: WORLD.width,
      height: WORLD.height,
      backgroundColor: '#6ec6ff',
      scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
      physics: { default: 'matter', matter: { gravity: { y: 1 }, positionIterations: 8, velocityIterations: 6, enableSleeping: true } },
      scene: AngryScene,
    });
    game.events.once(Phaser.Core.Events.READY, () => { ui.fatal.hidden = true; });
  } catch (error) {
    fatal(error);
  }
})();

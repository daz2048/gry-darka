const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const levels = require('../angry-bird-0.1/levels.js');
const { WORLD, LEVEL_COUNT, BIRDS, buildLevel, starsFor } = levels;

const left = item => item.x - item.w / 2;
const right = item => item.x + item.w / 2;
const top = item => item.y - item.h / 2;
const bottom = item => item.y + item.h / 2;

test('the game ships 20 levels', () => {
  assert.equal(LEVEL_COUNT, 20);
});

test('every level has pigs, known birds and objects inside the world', () => {
  for (let i = 0; i < LEVEL_COUNT; i += 1) {
    const level = buildLevel(i);
    assert.ok(level.pigs.length > 0, `level ${i + 1} has no pigs`);
    assert.ok(level.birds.length >= 3, `level ${i + 1} has too few birds`);
    level.birds.forEach(type => assert.ok(BIRDS[type], `level ${i + 1}: unknown bird ${type}`));
    for (const item of [...level.blocks, ...level.pigs]) {
      assert.ok(left(item) >= 400 && right(item) <= WORLD.width, `level ${i + 1}: object outside play area`);
      assert.ok(top(item) >= 0 && bottom(item) <= WORLD.ground + 0.001, `level ${i + 1}: object below ground`);
    }
  }
});

test('no two objects overlap when a level is built', () => {
  for (let i = 0; i < LEVEL_COUNT; i += 1) {
    const items = [...buildLevel(i).blocks, ...buildLevel(i).pigs];
    for (let a = 0; a < items.length; a += 1) {
      for (let b = a + 1; b < items.length; b += 1) {
        const overlapX = Math.min(right(items[a]), right(items[b])) - Math.max(left(items[a]), left(items[b]));
        const overlapY = Math.min(bottom(items[a]), bottom(items[b])) - Math.max(top(items[a]), top(items[b]));
        // Circles use their bounding box, so allow a small corner overlap.
        assert.ok(overlapX <= 8 || overlapY <= 8, `level ${i + 1}: objects ${a} and ${b} overlap`);
      }
    }
  }
});

test('stars reward leftover birds', () => {
  assert.equal(starsFor(0, 3), 1);
  assert.equal(starsFor(1, 3), 2);
  assert.equal(starsFor(2, 3), 3);
  assert.equal(starsFor(2, 6), 2);
  assert.equal(starsFor(3, 6), 3);
});

test('requesting a missing level throws', () => {
  assert.throws(() => buildLevel(LEVEL_COUNT), RangeError);
});

const gameSource = fs.readFileSync(path.join(__dirname, '../angry-bird-0.1/game.js'), 'utf8');

function gameHarness({ missing } = {}) {
  const elements = new Map();
  const listeners = {};
  const errors = [];
  let active;
  function element(id) {
    if (!elements.has(id)) {
      elements.set(id, {
        id, hidden: false, disabled: false, children: [], listeners: {},
        focus() { active = this.id; },
        setAttribute(name, value) { this[name] = value; },
        addEventListener(name, fn) { this.listeners[name] = fn; },
        append(...children) { this.children.push(...children); },
        querySelector() {
          if (id === 'panel-result') return [element('result-next'), element('result-retry'), element('result-levels')]
            .find(button => !button.disabled && !button.hidden);
          return null;
        },
      });
    }
    return elements.get(id);
  }
  const document = {
    getElementById: element,
    createElement: () => element(`created-${elements.size}`),
    addEventListener(name, fn) { listeners[name] = fn; },
  };
  element('fatal').hidden = true;
  let Scene;
  const Phaser = {
    Scene: class {},
    Math: { Clamp: (n, low, high) => Math.min(high, Math.max(low, n)), Distance: { Between: (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1) } },
    Core: { Events: { READY: 'ready', BLUR: 'blur' } },
    Scale: { FIT: 1, CENTER_BOTH: 2 },
    Game: class {
      constructor(config) { Scene = config.scene; this.events = { once() {} }; }
    },
  };
  const window = {
    AngryLevels: missing === 'levels' ? undefined : levels,
    Phaser: missing === 'phaser' ? undefined : Phaser,
    matchMedia: () => ({ matches: true }),
  };
  const context = {
    window, document, Phaser: window.Phaser, location: { search: '?test' }, URLSearchParams,
    localStorage: { getItem: () => null, setItem() {} }, console: { error: error => errors.push(error.message) },
  };
  vm.runInNewContext(gameSource, context);
  if (!Scene) return { element, errors };
  const scene = new Scene();
  Object.assign(scene, {
    buildBackdrop() {},
    loadLevel() {},
    matter: { add: { rectangle() {} }, world: { on() {} } },
    add: { graphics: () => ({ setDepth() { return this; } }) },
    input: { on() {} },
    game: { events: { on() {} } },
    scene: { pause() {}, resume() {} },
  });
  window.Phaser.Physics = { Matter: { Matter: {} } };
  scene.create();
  window.angryBird.store.data.sound = false;
  return { scene, controller: window.angryBird.controller, element, listeners, errors, active: () => active };
}

test('missing startup scripts show and report the fatal error', () => {
  for (const [missing, message] of [['levels', 'level data'], ['phaser', 'Phaser']]) {
    const app = gameHarness({ missing });
    assert.equal(app.element('fatal').hidden, false);
    assert.match(app.errors[0], new RegExp(message));
  }
});

test('keyboard aims, launches and activates power without stealing button keys', () => {
  const { scene, element, listeners } = gameHarness();
  element('overlay').hidden = true;
  scene.state = 'aiming';
  scene.ending = false;
  scene.aimBird = { x: 150, y: 372, birdType: 'red', setPosition(x, y) { this.x = x; this.y = y; } };
  scene.drawAim = () => {};
  let launched = false;
  scene.launch = () => { launched = true; scene.state = 'flying'; };
  scene.aim = { clear() {} };
  const key = (name, interactive = false) => {
    let prevented = false;
    listeners.keydown({ key: name, target: { closest: () => interactive }, preventDefault() { prevented = true; } });
    return prevented;
  };
  assert.equal(key('ArrowLeft', true), false);
  for (let i = 0; i < 3; i += 1) assert.equal(key('ArrowLeft'), true);
  assert.equal(key(' '), true);
  assert.equal(launched, true);
  let used = false;
  scene.useAbility = () => { used = true; };
  assert.equal(key(' '), true);
  assert.equal(used, true);
});

test('explosion wakes sleeping blocks and pigs before imparting velocity', () => {
  const { scene } = gameHarness();
  const calls = [];
  scene.M = {
    Sleeping: { set(body, value) { calls.push(`wake:${body.id}:${value}`); body.isSleeping = value; } },
    Body: { setVelocity(body, velocity) { assert.equal(body.isSleeping, false); calls.push(`velocity:${body.id}`); body.velocity = velocity; } },
  };
  scene.items = ['block', 'pig'].map((id, i) => ({ x: 10 + i, y: 0, body: { id, isSleeping: true, velocity: { x: 0, y: 0 } } }));
  scene.flying = [];
  scene.flash = () => {};
  scene.hurt = () => {};
  scene.explode({ x: 0, y: 0, destroy() {} });
  assert.deepEqual(calls, ['wake:block:false', 'velocity:block', 'wake:pig:false', 'velocity:pig']);
});

test('late victory counts the bird already on the sling', () => {
  const { scene, element } = gameHarness();
  let callback;
  scene.time = { delayedCall(ms, fn) { callback = fn; return {}; } };
  scene.state = 'aiming';
  scene.ending = false;
  scene.pigs = [];
  scene.processDirty = () => {};
  scene.queue = ['red'];
  scene.aimBird = {};
  scene.birdTotal = 3;
  scene.pigsTotal = 1;
  scene.levelIndex = 0;
  scene.score = 5000;
  scene.advance(16);
  assert.equal(scene.ending, true);
  callback();
  assert.equal(scene.score, 25000);
  assert.equal(element('result-stars')['aria-label'], '3 of 3 stars');
});

test('result focus skips hidden next button and paused levels cancel the timer', () => {
  const { scene, controller, element, active } = gameHarness();
  for (const result of [{ win: false, level: 0 }, { win: true, level: LEVEL_COUNT - 1 }]) {
    controller.onResult({ ...result, stars: 1, pigs: 1, score: 0 });
    assert.equal(active(), 'result-retry');
  }
  let removed = false;
  scene.state = 'flying';
  scene.paused = true;
  scene.endTimer = { remove() { removed = true; } };
  controller.levelsFromPause();
  assert.equal(scene.state, 'menu');
  assert.equal(scene.paused, true);
  assert.equal(scene.endTimer, null);
  assert.equal(removed, true);
  assert.equal(element('pause').disabled, true);
});

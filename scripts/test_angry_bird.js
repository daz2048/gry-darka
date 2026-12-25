const assert = require('node:assert/strict');
const test = require('node:test');
const { WORLD, LEVEL_COUNT, BIRDS, buildLevel, starsFor } = require('../angry-bird-0.1/levels.js');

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

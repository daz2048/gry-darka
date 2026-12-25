(function (root) {
  'use strict';

  const WORLD = { width: 960, height: 540, ground: 480 };
  const SLING = { x: 150, y: 372, maxPull: 90, power: 0.17 };

  const MATERIALS = {
    wood: { hp: 70, density: 0.0016, friction: 0.6, restitution: 0.1, color: 0xc98a45, edge: 0x6d4421 },
    stone: { hp: 220, density: 0.004, friction: 0.7, restitution: 0.05, color: 0x9ba3a8, edge: 0x4b5258 },
    glass: { hp: 28, density: 0.0009, friction: 0.3, restitution: 0.1, color: 0xa8e6f2, edge: 0x4a9bb0 },
  };

  const BIRDS = {
    red: { name: 'Red', radius: 16, density: 0.004, color: 0xd9412f, ability: 'None' },
    blue: { name: 'Blue', radius: 12, density: 0.004, color: 0x3a8bd8, ability: 'Tap to split in three' },
    yellow: { name: 'Yellow', radius: 15, density: 0.004, color: 0xf2c230, ability: 'Tap for a speed boost' },
    black: { name: 'Black', radius: 19, density: 0.005, color: 0x2e2f36, ability: 'Tap to explode' },
  };

  const PIG = { hp: 25, bigHp: 100, density: 0.0012, radius: 22, bigRadius: 32 };

  class Builder {
    constructor() {
      this.blocks = [];
      this.pigs = [];
    }

    // Lowest (largest y) surface that something placed at this x range can rest on.
    top(left, right) {
      let top = WORLD.ground;
      for (const item of this.blocks.concat(this.pigs)) {
        const half = item.w / 2;
        if (item.x + half > left && item.x - half < right) top = Math.min(top, item.y - item.h / 2);
      }
      return top;
    }

    block(material, x, w, h) {
      const y = this.top(x - w / 2, x + w / 2) - h / 2;
      this.blocks.push({ m: material, x, y, w, h });
      return this;
    }

    post(material, x, h = 80) { return this.block(material, x, 20, h); }
    beam(material, x, w = 100) { return this.block(material, x, w, 20); }
    cube(material, x, size = 40) { return this.block(material, x, size, size); }

    pig(x, big = false) {
      const r = big ? PIG.bigRadius : PIG.radius;
      const y = this.top(x - r, x + r) - r;
      this.pigs.push({ x, y, r, w: r * 2, h: r * 2, big });
      return this;
    }
  }

  const LEVELS = [
    { name: 'First Flight', birds: ['red', 'red', 'red'], build: L => {
      L.pig(700).cube('wood', 780);
    } },
    { name: 'Wooden Porch', birds: ['red', 'red', 'red'], build: L => {
      L.post('wood', 660).post('wood', 740).beam('wood', 700, 110).pig(700);
    } },
    { name: 'Two Neighbours', birds: ['red', 'red', 'red'], build: L => {
      L.pig(620).cube('wood', 690).pig(760);
    } },
    { name: 'Crate Tower', birds: ['red', 'red', 'red'], build: L => {
      L.cube('wood', 740).cube('wood', 740).cube('wood', 740).pig(740);
    } },
    { name: 'Glass House', birds: ['red', 'blue', 'red'], build: L => {
      L.post('glass', 640).post('glass', 760).pig(700).beam('glass', 700, 150).pig(700);
    } },
    { name: 'Split Decision', birds: ['red', 'blue', 'blue'], build: L => {
      L.pig(620).pig(740).pig(860).post('wood', 680, 60).post('wood', 800, 60);
    } },
    { name: 'Stone Shield', birds: ['red', 'yellow', 'yellow'], build: L => {
      L.post('stone', 640, 120).post('wood', 700, 80).post('wood', 800, 80).pig(750)
        .beam('wood', 750, 140).pig(900);
    } },
    { name: 'Rickety Bridge', birds: ['red', 'yellow', 'blue'], build: L => {
      L.pig(660).pig(840).post('wood', 700, 100).post('wood', 800, 100).beam('wood', 750, 140).pig(750);
    } },
    { name: 'Crate Pyramid', birds: ['red', 'red', 'yellow', 'blue'], build: L => {
      L.cube('wood', 700).cube('wood', 740).cube('wood', 780).cube('wood', 820)
        .cube('wood', 720).cube('wood', 760).cube('wood', 800).cube('wood', 740).cube('wood', 780)
        .pig(760).pig(640).pig(900);
    } },
    { name: 'The Little Fortress', birds: ['red', 'blue', 'yellow', 'black'], build: L => {
      L.post('stone', 650, 140).post('stone', 680, 140).post('wood', 720, 100).post('wood', 840, 100)
        .pig(780, true).beam('wood', 780, 160).pig(780);
    } },
    { name: 'Double Decker', birds: ['red', 'red', 'blue', 'yellow'], build: L => {
      L.post('wood', 660).post('wood', 780).pig(720).beam('wood', 720, 160)
        .post('wood', 680, 70).post('wood', 760, 70).pig(720).beam('wood', 720, 120);
    } },
    { name: 'Glass Cathedral', birds: ['yellow', 'blue', 'blue', 'black'], build: L => {
      L.post('glass', 640, 120).post('glass', 720, 120).post('glass', 800, 120).post('glass', 880, 120)
        .pig(680).pig(840).beam('glass', 680, 100).beam('glass', 840, 100).beam('glass', 760, 280).pig(760);
    } },
    { name: 'Stone Age', birds: ['black', 'yellow', 'red', 'red'], build: L => {
      L.post('stone', 700, 100).post('stone', 800, 100).pig(750).beam('stone', 750, 130).cube('wood', 750)
        .pig(750).pig(880);
    } },
    { name: 'Bunker Buster', birds: ['black', 'black', 'yellow', 'blue'], build: L => {
      L.cube('stone', 640, 60).cube('stone', 640, 60).post('stone', 820, 120).pig(730, true)
        .beam('stone', 730, 200).pig(730).cube('wood', 900).pig(900);
    } },
    { name: 'Pig Skyscraper', birds: ['red', 'yellow', 'yellow', 'black', 'blue'], build: L => {
      L.post('wood', 740, 100).post('wood', 820, 100).beam('wood', 780, 140)
        .post('wood', 740, 100).post('wood', 820, 100).pig(780).beam('wood', 780, 140)
        .pig(780, true).pig(640).pig(900);
    } },
    { name: 'Triple Trouble', birds: ['blue', 'blue', 'red', 'yellow', 'black'], build: L => {
      L.post('wood', 620, 90).post('wood', 700, 90).beam('wood', 660, 120).pig(660)
        .post('glass', 760, 90).post('glass', 840, 90).beam('glass', 800, 120).pig(800)
        .cube('stone', 900).pig(900);
    } },
    { name: 'Moat of Stone', birds: ['black', 'black', 'yellow', 'red', 'blue'], build: L => {
      L.post('stone', 640, 160).post('stone', 680, 160).pig(760).pig(840)
        .post('wood', 720, 70).post('wood', 880, 70).beam('wood', 800, 220).pig(800, true);
    } },
    { name: 'Wobbly Tower', birds: ['red', 'yellow', 'black', 'blue', 'red'], build: L => {
      L.cube('wood', 800).cube('glass', 800).cube('wood', 800).cube('glass', 800).cube('wood', 800)
        .pig(800).pig(700).post('stone', 740, 90).pig(900);
    } },
    { name: 'Hog Castle', birds: ['black', 'black', 'yellow', 'yellow', 'blue'], build: L => {
      L.post('stone', 660, 140).post('stone', 760, 140).post('stone', 860, 140)
        .pig(710).pig(810).beam('stone', 710, 100).beam('wood', 810, 100)
        .post('wood', 710, 80).post('wood', 810, 80).pig(760, true).beam('wood', 760, 220);
    } },
    { name: 'King Pig', birds: ['black', 'black', 'blue', 'yellow', 'red', 'red'], build: L => {
      L.post('stone', 640, 120).pig(700).post('stone', 760, 120)
        .post('stone', 820, 120).pig(880).post('stone', 940, 120)
        .beam('stone', 700, 160).beam('stone', 880, 140)
        .post('wood', 700, 80).post('wood', 880, 80).beam('wood', 790, 340).pig(740, true).pig(840, true);
    } },
  ];

  function buildLevel(index) {
    const level = LEVELS[index];
    if (!level) throw new RangeError(`No level ${index}`);
    const builder = new Builder();
    level.build(builder);
    return { index, name: level.name, birds: level.birds.slice(), blocks: builder.blocks, pigs: builder.pigs };
  }

  function starsFor(birdsLeft, birdsTotal) {
    if (birdsLeft * 2 >= birdsTotal) return 3;
    return birdsLeft >= 1 ? 2 : 1;
  }

  const api = { WORLD, SLING, MATERIALS, BIRDS, PIG, LEVEL_COUNT: LEVELS.length, buildLevel, starsFor };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AngryLevels = api;
}(typeof globalThis === 'object' ? globalThis : this));

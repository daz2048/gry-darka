# Angry Bird 0.1

Slingshot physics puzzle from Ekipa spod Lipy. Pull back the sling, launch the birds and topple the pigs' towers. All artwork and sounds are original; no Angry Birds assets are used.

## Play

Open this directory's `index.html` in a browser with the full repository present, or visit http://localhost:8765/angry-bird-0.1/ after starting the repository game server:

```sh
python3 scripts/game-server.py start
```

Drag the bird back and release. A dotted path previews the first part of the flight. Tap or click during flight to use the bird's power.
Alternatively, use the arrow keys to pull the bird and Space to launch; press Space again during flight to use its power. Click the playfield if focus has moved to a toolbar button.

- **Red:** no power. **Blue:** splits into three. **Yellow:** speed boost. **Black:** explodes and pushes nearby blocks and pigs.
- Wood, stone and glass have different strength and weight. Pigs break from impacts and falls; big pigs with crowns are tougher.
- Stars depend on birds left: 3 stars with at least half of the birds unused, 2 with at least one, otherwise 1. A level unlocks when the previous one is cleared.
- **P** pause, **R** restart, **S** sound, **B** skin shop, **H** / **Esc** games menu. Switching tabs pauses automatically.

## Coins and skins

Clearing a level pays 4 coins per pig and 5 per star, plus 10 on the first clear. Eight cosmetic skins (hats, shades, halo, crown) cost 15 to 120 coins. Skins also change the trail colour and never change physics.

## Technology

Phaser 3 with Matter physics from the shared `../mario-0.3/vendor/phaser.min.js` (see its `PHASER-LICENSE.txt`); keep that path available when deploying. No build step, backend or external scripts. Level layouts live in `levels.js`: each object rests on whatever is below it, so layouts stay valid when sizes change. Sound effects are synthesised with the Web Audio API and start only after interaction. Reduced-motion settings disable screen shake.

Progress, coins, skins and the sound setting use `localStorage/gry_angry_bird_0_1`. Invalid saved data is ignored; storage errors show a warning and do not stop play.

## Tests

```sh
node --test scripts/test_angry_bird.js
```

The tests cover level data, star rules and key gameplay and UI regressions. Physics and rendering can also be checked by playing in a browser.

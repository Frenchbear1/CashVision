# CashVision

**[Open the app](https://frenchbear1.github.io/CashVision/)** (early version: always check the total yourself)

Point your phone at a handful of cash and it counts it. Fan bills, spread them, shuffle them, or pour
change on the floor. Each bill and coin gets its own outline and its own identity, so moving things
around does not count them twice.

- Bills: $1, $5, $10, $20, $50, $100. Coins: penny, nickel, dime, quarter.
- Runs entirely on the phone. Pictures are never uploaded, and it works offline after the first visit.
- Anything it cannot read stays out of the total until you say what it is.

## How accurate is it?

Not accurate enough to trust with a total yet. Measured on December 24, 2026.

**Rendered videos**, 24 of each kind, five seconds long, run through the app's own counting code:

| Video | Total exactly right |
|---|---|
| Bills spread out | 24 of 24 |
| Bills shown one at a time (*It is done* setting) | 24 of 24 |
| Bills fanned out | 22 of 24 |
| Bills shuffled in the hand | 22 of 24 |
| Coins that all fit in view | 22 of 24 |
| Sweeping the camera over coins on a floor | 19 of 24 |

6 of the 11 wrong totals gave no warning. The cash in these videos is computer generated from the same
scans the model was trained on, and some counting settings were chosen with them, so real cash does worse.

**Real cash** is much harder:

- 7 hand-counted public photos: 2 exactly right at video resolution. Close-ups and mixed coins are the weak spots.
- 21 private photos of 37 heaped or fanned bills, many of them mostly hidden: about 20 counted in a heap and
  10 in a fan. Across all 21, 5 bills were definitely extra.
  Bills it can see but not read are listed for you to fill in.
- 3 private videos of the same bills being handled: none exactly right. Each missed 5 to 10 bills
  and counted 1 or 2 too many of some value.
- Real coins on a floor have not been tested. Neither has a physical phone.


## Run it

```sh
cd app
npm install
npm run dev
```

Phones only allow the camera on `https` pages. `npm run build:site` writes the site to `live/`, which GitHub
Pages serves. Tested only in desktop Chromium so far, including at phone size.

## Using it

| You have | Do this |
|---|---|
| A handful of bills | Fan them so a strip of each one shows. Move until every outline is green. |
| Bills on a table | Lay them out and sweep the camera across. |
| Change on the floor | Spread it one layer deep. Sweep, or choose *Tap to scan* in Settings. |
| A thick stack | Settings → *It is done*, then deal bills past the camera one by one. |

Green is counted, blue is recognized again, yellow needs your eye, red is overlapping too much to read.

## What it cannot do

- Count bills it cannot see: straps, rolls and squared-up stacks.
- Tell two identical bills apart if they are never both in view (see [the counting rules](docs/ARCHITECTURE.md)).
- Tell genuine money from counterfeit.
- Recognize $2 bills, half dollars, dollar coins, or bills from before about 1990.

## Train the model

Run the **Train model** workflow in the Actions tab, then **Continue training** to build on its result and
**Evaluate counting** to measure it. Or locally:

```sh
cd training
pip install -r requirements.txt
node fetch_sources.mjs data && node fetch_backgrounds.mjs data
python generate.py data data/val 400 999 && python generate.py data data/train 14000
python train.py data/train run --minutes 150 --val data/val
python export.py run/ema.pt ../app/public/models/cashnet-usd.onnx
```

Reference scans come from Wikimedia Commons and backgrounds from Poly Haven (CC0). They are
downloaded, not stored here.

## Tests

```sh
cd app && npm test                  # identity, counting rules, coin sizing
cd training
python clips.py data clips 10       # rendered video with known truth
python infer_clips.py ../app/public/models/cashnet-usd.onnx clips
cd ../app && CLIPS=../training/clips npx vitest run --config tests/eval.config.ts
```

[How it works](docs/ARCHITECTURE.md)

# How CashVision works

```
camera frame ─► detector (worker) ─► coin size solver ─► tracker ─► count ─► screen
                 network + decode      relative size       identity    money
```

Everything runs on the phone. The page downloads once and then works with no connection.

## Is this feasible?

| Question | Answer |
|---|---|
| Spread or fanned bills, each partly visible | Yes. This is what the app is built for. |
| Coins spread in one layer, wider than one picture | Yes. Sweep the camera; coins keep their place on the floor. |
| A squared-up stack, a strap, a roll, a coin pile | **No.** Hidden bills give off no signal. No camera can count them. |
| Proving a reappearing $20 is the same $20 | Only sometimes. Two $20s look alike and serial numbers are too small to read at arm's length. The user picks the rule instead (see below). |
| Counterfeit detection | No, and the app says so. |

## Why a web app

It installs from a link on both iPhone and Android, needs no store review, and runs one
codebase. The cost is a slower path to the hardware than native code and, on iPhone, no
vibration and usually no torch control. The vision code in `app/src/vision` does not touch the
page, so a native shell can reuse it.

## The hard problems

**1. Bills that overlap almost completely.** Ordinary detectors draw a box round each object and
delete boxes that overlap. In a fan every box overlaps, so bills vanish. CashNet instead
marks the *most interior visible point* of each bill. Two bills can share 90% of their area and
still have separate visible slivers, so their points stay apart and nothing needs deleting.
From that point it predicts all four true corners, including covered ones.

**2. Labels.** Nobody can hand-label the hidden corners of a fan. `training/scenes.py` composites
scenes from flat scans, so the exact corners, denomination and visible share of every bill are known.

**3. Counting once.** The total belongs to identities, not detections (`tracker.ts`).
A detection may only move, strengthen or create an identity. Denomination evidence builds up over frames,
and an identity carries money only after several agreeing looks. An identity that has been read
clearly can never slide onto a neighbour of another value.

**4. Things that leave and return.** The user chooses what is true of their cash:

- *It may come back* (default): a familiar denomination that reappears is taken to be the bill that
  vanished. It never counts one bill twice. If two identical bills are never visible at the
  same moment, it can count one too few.
- *It is done*: every new arrival is a new bill. For dealing bills past the camera.

When most items move together, the camera is panning. Items off screen then keep their place in
the world, so a sweep across a floor and back does not recount.

**5. Coins that look alike.** Worn nickels, dimes and quarters are grey discs. `coinsize.ts` finds the
one pixels-per-millimetre plane that explains all coins at once, tilt included, and uses it to settle
the unclear ones.

**6. Knowing what it does not know.** Uncertain items are drawn yellow, stay out of the total, and wait for one tap.

## Choices and tradeoffs

| Considered | Decision |
|---|---|
| YOLO segmentation | Overlap suppression fights the main use case, and the usual implementation is AGPL. Not benchmarked against CashNet. |
| ByteTrack | Adopted its best idea: weak detections may keep an identity alive but never create one. |
| BoT-SORT | Adopted camera-motion compensation. Dropped appearance embeddings: two $20s have the same appearance. |
| Optical flow | Left out. The overlay predicts motion between looks, at a fraction of the cost. |

## Code map

| Path | Job |
|---|---|
| `app/src/vision/detector.worker.ts` | Runs the network (WebGPU, else WebAssembly); tiled close look for stills |
| `app/src/vision/decode.ts` | Network output to detections |
| `app/src/vision/tracker.ts` | Identity, evidence, counting rules |
| `app/src/vision/coinsize.ts` | Relative-size solver |
| `app/src/vision/money.ts` | Currency tables; a new currency starts here |
| `app/src/session.ts` | One count from start to save |
| `training/` | Scene generator, network, training, export, evaluation |

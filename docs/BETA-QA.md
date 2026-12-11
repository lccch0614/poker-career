# Poker Career Sprint 05 — Beta Release Readiness

Candidate: 40.0.0-beta.1 (local working tree, not released).
Base published release: `66047d9137485fc2bf052c1535d3ddd3ff9b3e37` (Sprint 03–04).
Original local branch: `stitch-portrait`, HEAD `d885068`, with previously released changes still uncommitted in that checkout. No user changes have been reverted or committed.

## Reproduce

From `stitch-mobile/` using Node 22.13+:

```sh
npm ci
npm test                  # all top-level CJS and TS test files, discovered separately
npm run typecheck
npm run test:stress       # 10,000 Hold'em stress hands + 1,000 actual AOF hands + 30 MTTs
npm run build
npm run verify:build      # relative, nonempty entry assets
npm run test:browser      # local Chrome CDP; CHROME_BIN can override installed path
npm run test:performance
```

GitHub Pages now gates deployment on clean install, both test suites, typecheck,
deterministic engine/tournament stress, build, and asset verification. The workflow is not deployed by this sprint; its next authorized invocation must succeed.

## Remediation and evidence

- Unified Node test script, using the already locked TypeScript compiler with a
  CJS test registration harness; no new runtime dependency.
- Reproduced invalid all-in raise: a covering player facing the last live opponent's
  shove was offered a raise although no other player could respond. Fixed raise
  eligibility in the shared engine; illegal raise requests safely become calls.
  Regression assertion initially failed and now passes.
- Required runtime fields of imported/restored games are validated before use;
  malformed AOF state, invalid cards/turns, missing stack arrays and damaged ledger
  mode/kind/signup transitions are rejected. Existing v1 optional fields remain
  compatible; missing session statistics use existing empty-stat defaults.
- Notification identity is scoped to the first stable paid transaction ID in a
  career. Initial hydration is a baseline; unrelated or truncated ledgers do not
  replay notifications. Resetting uses a new namespace when the first new session
  starts.
- Optional, bounded historical session metadata retains confirmed tournament
  place, entrants, field completion state and available hand count. Old saves
  without metadata are supported and explicitly mark unavailable fields; prizes,
  buy-ins, cash-outs and rewards are always calculated from the authoritative ledger.

## Deterministic stress protocol

Hold'em seeds: base 41705, step 7919, 10,000 hands, 2–8 seats, cash/STT plus
4-seat short-stack/ante configurations. Tests validate chip conservation, legal
turns and action order, short raises, deck/card integrity, all-in runouts up to
three boards, contested layers, split awards and refunds. Separate actual AOF
wrapper: 500 standard and 500 three-life hands using seeds 42606 and 42607;
checks settlement, presentation idempotence, repeated runs and chip conservation.

MTT seeds: base 1007, step 7919, 30 independent 200-player fields; three speeds,
three AI difficulties, 15 bounty and 15 ordinary. Each field reaches one winner,
valid competition ranks (including ties), conserved tournament chips, unique
players and bounties, legal table balancing, final table and payout reconciliation
within existing currency rounding. The simulator uses synchronized simulated
rounds, not measured human playing time.

## Recorded candidate results

- Node 22.24.0 and Node 24.20.0: 64 CJS test entries + 43 TS tests, zero failures; typecheck and build passed. Browser suites all exited 0 on both the workspace build and clean locked-dependency build.
- Final Node 22 engine workload: 10,000 hands / 73,446 actions; 8,869 showdowns, 790 split outcomes, 5,608 refund outcomes, 1,298 multi-runout hands, 8,540 multi-layer showdowns, 2,640 short raises. Separate 1,000 actual AOF hands / 3,456 actions / 137 restarts. Duration 36.159 seconds, concurrent with MTT testing.
- Final Node 22 MTT workload: 30/30 completed; 29,709 simulated table hands, 336,419 decisions, 4,156 synchronized rounds; 115–161 rounds to winner; 42.185 seconds runtime. 15 bounty tournaments, each 199 unique eliminated-player bounty events. Each theoretical 20 C entry prize pool totaled 3,999.99 C after independent cent rounding.
- Standard last-opponent all-in restriction applies only to ordinary Hold'em. AOF's established full shove/refund path is expressly preserved; existing AOF tests are unchanged.
- An independent clean `npm ci` completed: 504 packages, ~9 minutes on this registry connection. After copying the exact final source into that clean checkout, Node 22.24.0 passed all 107 tests, typecheck, build and asset check. Clean build: JS 476,879 B (152.43 KB gzip), CSS 180,662 B (37.15 KB gzip), favicon 712 B. Existing shared-dependency build CSS was 179,717 B; the clean locked-dependency result is authoritative for release.
- Headless Chrome: 31 rAF samples over 513.9 ms (max gap 16.8 ms); cinematic 16 samples over 264.3 ms (max gap 16.7 ms). Web Audio API start latency 0.4–1.0 ms; measured peak 2 voices in ordinary-action samples (configured cap 6, unit-tested). One AudioContext/page.
- 20-hand isolated Quick Fold workload on the clean build: elapsed 13.938 s, post-GC heap sample 9,683,096 B → 4,182,596 B, 0 flight nodes sampled (Quick Fold reconciles quickly). Separate normal deal regression observed 16 simultaneous card-destination animation nodes. Local navigation DOMContentLoaded 13.6 ms; 46,561 B save and mean JSON serialization 0.078 ms over 50 iterations.
- Synthetic large save: 2,000 ledger transactions and 100 hand records, 1,240,479 B; mean stringify 2.01 ms, parse + ledger verify 2.55 ms over 100 iterations. These are local observations, not iPhone timings.
- Evidence: sibling `sprint05-evidence/` contains JSON stress output, Chrome/WebKit/Node 22 logs and real fixture screenshots.

## Save and browser validation

Isolated profiles only; no real player save touched. Automated storage tests
cover quota failures, stale revisions/cross-tab conflicts, backup integrity,
imports/exports, reset recovery and failed writes. Real Chromium integration
covers reloading preflop/flop/turn/river, AI actions, legacy v1, settlement and
River Squeeze, corrupted runtime fields, frozen/resumed table, historical
placement after starting a new game and a fresh achievement after actual reset.
Prior animation/audio/Career suites cover responsive controls, side pots,
multi-runout, reduced motion, Quick Fold, mute, deduplication and cancellation.

Viewport coverage: 430×932, 390×844, 360×780 (and 360×740 in animation tests),
932×430 landscape, 1440×900 desktop. macOS WKWebView 430×932 checked Career,
bounty/AOF summary, final-table, decision readiness and both manual Rivers.
No physical iPhone Safari test has been performed.

## Remaining issue register and release gates

- P2: physical iPhone 15 Pro Max Safari, audio gesture and haptics, iOS interruption
  and home-screen safe-area verification remain a manual release gate.
- P3: older historical sessions can lack rank and detailed statistics; UI labels
  unavailable records instead of inventing results.
- P3: independent currency rounding of theoretical MTT prizes can leave a cent
  discrepancy over the full field; the hero's actual posted transaction is exact.
  No payout rule or reward amount was altered to redistribute rounding.
- P3: the long-session heap/animation sample is limited to 20 hands and does not
  establish absence of leaks. Additional real-device endurance coverage is needed.
- P3: CI workflow changes still need a successful authorized GitHub run. Local clean installation passed with existing dependency deprecation/install-script warnings; the Linux GitHub Actions environment has not yet been invoked.

Beta recommendation is **CONDITIONAL GO** for an internal test candidate,
not automatic public release; complete the physical device and actual CI checks
first. No commit, push, deployment or player-data reset was authorized.

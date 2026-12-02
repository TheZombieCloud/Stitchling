# Stitchling: development notes

The spec is `docs/SPEC.md`; Devvit findings for its section 9 are in `docs/VERIFY.md`.

## Before it can run: config

Every tunable value is in `src/shared/config.ts`. Values left as `TODO_SET` make the server throw at startup, naming each one. Set them all (the developer's call, not the code's). `DAY_TIMEZONE` (UTC), `LAB_GRID_SIZE` (32) and `MAX_PLAYER_CHANNELS` (4) are set; the rest are still `TODO_SET`. `USER_ACTIONS_APPROVED` is a switch, off by default: turn it on only after Reddit approves the app to act as the player. Also set `dev.subreddit` in `devvit.json`.

## Layout

| Path | What it is |
| --- | --- |
| `src/shared/config.ts` | The section 8 values and their checks. |
| `src/shared/channel.ts` | Channels: the main show's fixed slots and player channels' pitched parts as one SlotSpec type; compose, zones, drawing checks, pitch validation. |
| `src/shared/paint.ts` | Lab tools: brush sizes, line interpolation, mirror, fill, picker. |
| `src/shared/slots.ts` | Slot order, draw order, season length (derived), Lab targets. |
| `src/shared/art.ts` | The 16-colour palette and how drawings are stored (one character per cell, then the drawing's own hex colours if it uses any), the Hall recolours, the four code-drawn bodies (the starter library's bodies, and the body of every player show), where each slot goes and its paintable shape, drawing validation. The art is laid out for a 32 grid and rendered at whatever `LAB_GRID_SIZE` is. |
| `src/shared/draw.ts`, `starter.ts` | A small shape toolkit the art is drawn with, and the starter library: three parts for each slot. |
| `src/shared/rules.ts` | Pure rules: seeded hashes for tie-breaks, vote shares, streaks, flair text, library retirement, time helpers. |
| `src/server/core/store.ts` | The Redis key map (documented at the top). Spec "lists" are sorted sets and `labUp` is a hash: Devvit Redis has no lists or plain sets. |
| `src/server/core/game.ts` | `GET /api/state` and voting (one transaction per vote). |
| `src/server/core/season.ts` | Start season, Lab cutoff and the idempotent resolve for every channel on air; casting calls; finale, Hall, next season or off air; launching pitches into free channels. |
| `src/server/core/channels.ts`, `pitches.ts` | The channel registry and the pitch queue (submit, approve, upvote, top pitch). |
| `src/server/core/lab.ts` | What the Lab draws for, submit (a drawing becomes a Reddit post and goes into the vote for its part), and the moderators' list of show ideas. |
| `src/server/core/board.ts`, `journey.ts` | The leaderboard (top artists, longest live streaks) and the Join action; Devvit Journeys events for the voting and drawing loops. |
| `src/server/core/flair.ts`, `stats.ts`, `parts.ts`, `users.ts` | Automatic streak flair, analytics, parts and the library, viewer/mod/account age. |
| `src/client/splash.tsx` | The feed card (inline, taps only): daily, closed, finale, Hall and drawing posts. Each state shows one line of context, one question and one action; the rest is behind "How it works". |
| `src/client/lab.tsx`, `paintgrid.tsx`, `colourpicker.tsx` | The Lab (expanded): draw (palette, any-colour picker, tools), upvote, Shows (ideas and the tap-to-place pitch maker), review. `review.html` opens it on Review and `shows.html` on Shows. |
| `src/client/pixels.tsx` | The one renderer (creature, part preview, timelapse). |

## Resolve is idempotent

A day's resolve is keyed by (season, day, round); round goes up when a zero-vote day rolls over. Each step writes itself to `resolveStep:{s}:{d}:{r}` before the next starts, a lock stops two runs overlapping, and `resolved:{s}:{d}:{r}` makes a second full run return "already resolved".

## Tests

```sh
npm run test:unit   # rules, masks, and a whole simulated season through the real server code
```

`src/server/season.test.ts` runs the server against an in-memory fake of `@devvit/web/server` (`tools/fake-devvit.ts`, wired in by `tools/test-loader.mjs`). `src/server/channels.test.ts` runs a pitched channel from pitch to off air. The season test covers days 1–8 and season 2 day 1, the wait between votes, the account-age gate, the starter library filling an empty vote, a removed drawing staying out, a zero-vote rollover, resolve running twice, the Hall and badges, and that no count reaches the client. `src/server/manyvote.test.ts` puts five drawings in one vote: the order, the standing bars, votes spent on different drawings, and the winner. Its config values are test values only.

## Look

```sh
npm run art         # contact sheets of the creature art in recordings/art (no browser needed)
npm run shots       # demo build with a mock backend (demo/mock.ts), stills of every screen in recordings/shots
```

The creature stands side-on, facing right. The body wears a plain head until the main show's head part is chosen, so the creature never looks unfinished. Drawings use 16 palette colours (the spec's six, a darker partner for each, plus green, purple and two greys) and up to 45 colours of their own, picked on a shade pad or typed as hex; the developer chose this and the 32 grid over the spec's fixed palette and mockup values.

## Channels on the post

Every show on air is a channel in the row at the top of a daily post, the main show as channel 1 and player shows from 2. Tapping one asks `GET /api/state?c=<id>` and shows that show's day today in place; a vote then goes to `POST /api/vote` with `c`. The server remembers which show a viewer flipped to on which post (`tuned:{user}`, a few hours), so the Lab opened from that post draws for the same show; the Lab has the same row (`GET /api/lab?c=<id>`).

## Run it

Requires Node 24+. Keep every `@devvit/*` package on 0.15.3 (`npm ls @devvit/server` must list one version).

```sh
npm install
npm run login
npm run dev         # devvit playtest in dev.subreddit
npm run deploy      # type-check + lint + devvit upload (hackathon: upload only, don't publish)
```

# Pushover: Devpost submission

Each of the sections below is one Devpost field. Paste in the contents not the section title.

---

## Field: Elevator pitch

A daily puzzle in which you have to push every other slime off the floating island in a few turns.

---

## Field: About the project (paste everything between the lines)

---

## Inspiration

This game was inspired by a pvp game I'd seen (the idea was that you tried to knock the other player off the platform). I decided to go ahead and do a daily pve version of it.

## What it does

The bulk of the game is the daily island. Each day a new island is released (usually 2-5 slimes on it). You then have to push as many of those slimes off the island as you can in 4 or 5 turns. There are 4 types of slime: chasers (they charge at you), dodgers (they run away), mirrors (they do the opposite of what you do) and sleepers (they don't move at all). On each turn you can see an arrow for the move that each slime is about to make and once you've pushed all of them they all move at the same time. If you fall off the island the run is over but you keep your score.

You can also build an island in the editor and then post it once you've beaten it. There's a leaderboard for each island, a replay of the best run, a daily streak and a button to post the result as a comment. The islands get progressively harder throughout the week with boulders on Wednesday and ice on Friday.

## How we built it

I built this as a Devvit web app using React, Hono and Redis. All the pixel art is drawn in code on a canvas. The daily islands are drawn from a pool of 364 that a solver has already checked can be cleared. Each run is then replayed on the server to get the score.

## Challenges we ran into

The initial attempt had slimes that just went through a fixed list of moves which I felt was all down to luck. I therefore gave each slime a kind that you can learn.

The game was also far too difficult. I was scoring zero on most of my first attempts and it took me about 8 attempts to clear an island. I changed falling off so that you keep your score and made your slime 1.25 times heavier. I also wrote a bot that plays like a first time player to check, and it went from scoring 0 on its first run 53%-95% of the time to 13%-21%.

## Accomplishments that we're proud of

I'm proud that the game is fair. None of the slimes will ever move off the island by themselves and all 364 islands can be fully cleared, so when a run goes badly it's always something I could have seen coming. I'm also pleased with how the editor turned out, as you have to beat your own island before you can post it so nobody can post an impossible one.

## What we learned

I found that I couldn't judge whether the game was too hard myself as I already knew how the slimes move, which is why I needed the bot.

## What's next for Pushover

After the hackathon I'll be releasing the game.

---

## Field: Built with (tags)

devvit, reddit, typescript, react, tailwindcss, vite, hono, redis, node.js, canvas

---

## Field: "Try it out" links

1. The newest daily on r/PushoverGame (TODO: paste the post link before submitting)
2. https://www.reddit.com/r/PushoverGame/
3. https://developers.reddit.com/apps/pushover-game
4. https://github.com/TheZombieCloud/Pushover

---

## Field: Image gallery

Upload these four in order. Each is 3:2 and shows three screens of the app (recorded from the demo build so the players in them are sample data).

1. docs/gallery/1-how-to-play.png: the title screen, aiming a push, the who's who of slimes
2. docs/gallery/2-the-week.png: a boulder day, a frozen day, and Sunday with both
3. docs/gallery/3-results.png: the result, the leaderboard, watching your best run again
4. docs/gallery/4-build-your-own.png: shaping an island, picking a slime's kind, ready to post

To rebuild them after a change: npm run record, then npm run gallery.

---

## Field: Video demo link

A YouTube link (unlisted is fine). Upload docs/gallery/demo-video.mp4: 51 second run with captions going through each step, then the leaderboard and the island editor.

To rebuild it: `npm run record -- demo`, then copy recordings/demo-captioned.mp4 over it.
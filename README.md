# Stitchling

Player-drawn parts go head-to-head. A subreddit builds one shared pixel creature: each day every drawing players made for one part of it goes to a vote, and the one with the most votes is stitched on for good.

## How it works

- **A season is 9 days.** Days 1 to 8 each decide one part, in order: body, tail, back, head, eyes, mouth, accessory, aura. Day 9 is the finale.
- **The vote.** On the daily post, every drawing for today's part is in a strip you swipe sideways, leaders first. The creature tries on whichever drawing is in the middle, and one button votes for it. You get a vote every 5 minutes (`VOTE_COOLDOWN_MINUTES`) and can spend each on any drawing except your own, with no daily cap. Most votes at midnight UTC wins; on equal votes a player's drawing beats a starter part. Bars show who is ahead; vote counts are never shown.
- **Drawing.** In **the Lab** (open it from the post) you draw a part on a 32×32 pixel grid, in 16 colours or any colour from the picker. You can draw tomorrow's part, or today's: a drawing for today's part joins the live vote at once. Submitting posts the drawing to the subreddit, made by the app and crediting you.
- **The body is drawn too.** It is painted on a double-size grid over a guide that shows where the other parts will go. The next creature's body is drawn during the last two days of the current one.
- **Starter parts.** The app comes with a few parts for every slot, so a vote always has at least two things in it. Players' drawings always come first.
- **The finale.** The finished creature gets a name. Players suggest names (one each) and vote on them the same way. The finished creature whose finale drew the most voters holds **the crown**: it is shown in gold, every other finished creature in stone, and every artist with a part on a creature that takes the crown gets a crown (⭐) on their flair.
- **Hall of Fame.** Each finished creature gets its own post that replays how it was built, with credits. All of them are also on the Hall of Fame tab of the pinned post.

## Shows

The main show is always on, as channel 1. Every daily post has a row of channels at the top, one for each show on air: tapping one flips the post to that show, so players can vote on every show from any post.

Players can pitch their own shows in the Lab (Shows tab): what the creature is, and 3 to 7 parts, each with a name, a box placed and resized on the body, and whether it sits in front of or behind the body, in the order they are voted on. Players upvote ideas, and the most-upvoted one goes on air at midnight when one of the player channels is free (`MAX_PLAYER_CHANNELS`, 4). There is no approval step; players can report an idea, which keeps it off air until a moderator decides.

A player show runs once, one part a day plus a finale, then goes into the Hall of Fame. Player shows use a code-drawn body and have no starter parts, so a part with fewer than two drawings has no vote yet: the post asks everyone to draw it, and voting starts once there are two.

## For moderators

1. Install the app, then pick **Stitchling: start season** from the subreddit menu. It makes the day 1 post and the pinned Leaderboard and Hall of Fame post. After that a new post appears each day at midnight UTC; today's main-show post is pinned and yesterday's unpinned.
2. Every drawing is a post in the subreddit, so you moderate drawings with Reddit's own tools: remove a drawing's post and the drawing drops out of the vote within a few minutes.
3. **Stitchling: review show ideas** (or the Review link on a daily post) lists show ideas and the names suggested in an open finale. Keep or Remove a reported idea; Remove a name.
4. **Stitchling: stats** shows voters, drawings, names and moderator time for the season.
5. **Stitchling: advance to the next day (testing)** resolves today immediately, for trying out a whole season in a test subreddit.
6. **Stitchling: reset everything (testing)** deletes every post the app made, removes the flair it gave players, and wipes the game. It asks you to type RESET.

## Flair

Voting sets the player's user flair to a rank plus their streak 🔥, winning drawings 🏆 and crowns ⭐ (one for each creature with a part of theirs that took the crown), for example "Tailor 🔥7 🏆2 ⭐1". Anything at zero is left out. The rank goes by days voted in all (Thread, Stitcher at 3, Tailor at 7, Weaver at 14, Legend at 30), each a brighter colour than the last. It never replaces a flair the player or a moderator chose.

Every post the app makes is flaired by what it is: "Day 4 · Head", "Finale", "Drawing · Head", "Hall of Fame", "Leaderboard". A daily post's flair changes to "Ended" when its day closes.

## Sharing

A drawing's post, a finished creature's post and the screen after submitting a drawing each have a Share link that copies a line of text with the post's link.

## What the app does as the player

Only **Join r/…**, which subscribes the player to the subreddit, and only once Reddit has approved the app to act as the player (`USER_ACTIONS_APPROVED` in `src/shared/config.ts`). Until then the button is hidden, because the action would come from the app's own account.

## Data

The app stores votes, streaks, days voted, artist wins, crowns, drawings and suggested names in the subreddit's own app storage. Anyone can remove their stats and their flair with **Stitchling: delete my data** in the subreddit menu.

Notes on the code are in DEVELOPMENT.md.

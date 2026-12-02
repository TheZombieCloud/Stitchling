# Stitchling

Player-drawn parts go head-to-head. A subreddit raises one shared pixel creature: each day every part players drew for one body slot goes to a vote, and the one with the most votes is stitched onto the creature for good.

## How it works

- A season lasts 9 days. Days 1 to 8 each fill one slot, in order: body, tail, back, head, eyes, mouth, accessory, aura. The body is drawn by players too: it is painted on a double-size grid over a guide that shows where the other parts will go, and the next creature's body is drawn during the last two days of the current one. Day 9 is the finale, where everyone chooses to **Fossilize** the creature (stone, in the Hall of Creatures) or **Ascend** it (gold, and a badge for every artist whose part won).
- On the daily post, every drawing for today's part is in a strip you swipe sideways, leaders first. The creature tries on whichever drawing is in the middle, and one button votes for it. You get a vote every few minutes (`VOTE_COOLDOWN_MINUTES`, 5) and can spend each one on any drawing, with no daily cap. The drawing with the most votes at midnight wins. Bars show who is ahead; vote counts are never shown.
- In **the Lab** (open it from the post) you draw a part for an upcoming slot on a 32×32 pixel grid, in 16 colours or any colour from the picker (a shade pad, a hue strip and a hex code box). Submitting it posts it to the subreddit, made by the app and crediting you. Every drawing goes into the vote for its part; if nobody has drawn enough, the main show fills in from its starter library.
- New accounts can watch but can't vote or upvote until they reach a minimum age.

## Channels

The main show is always on, as channel 1. Every daily post has a row of channels at the top, one for each show on air: tapping one flips the post to that show, so players can vote on every show from any post. Players can also pitch their own shows in the Lab (Shows tab): a prompt like "a deep-sea creature" and 3 to 7 parts, each with a name (what to draw), a box tapped onto the body (where it goes), and in front of or behind the body, in the order they air. Players upvote ideas, and the most-upvoted one goes on air at midnight when one of the player channels is free. There is no approval step and no minimum number of upvotes; players can report an idea, which keeps it off air until a moderator decides. A player channel runs one season, one part a day plus a finale, then goes into the Hall of Fame. Because player channels have no starter parts, a part with fewer than two approved drawings has no vote yet: the post asks everyone to draw it, and voting starts once two are ready.

## For moderators

1. Install the app, then pick **Stitchling: start season** from the subreddit menu. It makes the day 1 post. After that a new post appears each day at midnight UTC.
2. Every drawing is a post in the subreddit, so you moderate drawings with Reddit's own tools: remove a drawing's post and the drawing is out of the contest. Show ideas appear at once and the most-upvoted one goes on air without your approval; open **Review** on the daily post to **Keep** a reported idea (it can't go on air until you do) or **Remove** any idea.
3. **Stitchling: stats** shows voters, artists, drawings and moderator time for the season.
4. **Stitchling: advance to the next day (testing)** closes the Lab and resolves today immediately, for trying out a whole season in a test subreddit.

## What the app does as the player

Only when the player presses the button, and only once Reddit has approved the app to act as the player (`USER_ACTIONS_APPROVED` in `src/shared/config.ts`; until then these buttons are hidden, because the action would come from the app's own account):

- **Join r/…** subscribes the player to the subreddit.
- **Post my reason as a comment** posts the drawing's one-line reason (why it should win) as a comment from the player's account.
- **Post my drawing** makes a post with the drawing from the player's account.

After every vote the post also points players to the comments, where the app's stickied comment asks the day's question and names the artists (up to three), and to joining the subreddit. A **Leaderboard** link shows the artists with the most parts stitched on and the longest voting streaks. The same leaderboard is also one pinned post at the top of the subreddit, made when the first season starts.

## Flair

Voting sets the player's user flair to their badges, streak and wins (for example "Stitchling · 1 badge · 4-day streak · 2 wins"). It never replaces a flair the player or a moderator chose.

## Data

The app stores votes, streaks, artist wins, badges and drawings in the subreddit's own app storage. Anyone can remove their stats with **Stitchling: delete my data** in the subreddit menu.

Notes on the code are in DEVELOPMENT.md.

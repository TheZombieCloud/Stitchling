import './index.css';
import { StrictMode, useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { navigateTo, requestExpandedMode, showToast } from '@devvit/web/client';
import type { BoardResponse, BoardRow, DayState, HallEntry, PartView, ShowLink, Snapshot, StateResponse, VoteResponse } from '../shared/api';
import { finaleDay, MAIN, partForDay, specFor, type ChannelDef } from '../shared/channel';
import { getConfig } from '../shared/config';
import { NAME_MAX, tidyName } from '../shared/rules';
import { call, copyToShare } from './api';
import { appReady, interact, journeyEnded, journeyHeaders, startJourney } from './journey';
import { Creature, PartPreview, partsOf, Timelapse, type Parts } from './pixels';

/*
 * The post in the feed (inline, at most 512 px tall). Each state shows one line that says
 * what is going on, one question, a scrolling ticker of news, and one thing to do.
 * Everything else is behind "How it works". A day with no drawings yet has no vote: its
 * one button opens the Lab.
 *
 * Every drawing for today's part is in the vote. They sit in a strip you swipe sideways,
 * leaders first; the creature tries on whichever one is in the middle, and the one button
 * votes for it (greyed out, counting down, while they wait). A player gets a vote every few
 * minutes and can spend each on any drawing but their own.
 *
 * The finale works the same way, with names in place of drawings: players suggest names for
 * the finished creature and vote on them. The finished creature whose finale drew the most
 * voters holds the crown.
 * The drawing with the most votes is stitched on.
 *
 * Every show on air is a channel in the row under the top bar, the main show as channel 1:
 * tapping one flips this post to that show, to vote on it right here.
 */

/** Time left in plain words: "5h 12m", "12m", "45s". */
const useCountdown = (ms: number) => {
  const [start] = useState(() => Date.now());
  const [now, setNow] = useState(start);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const s = Math.floor(Math.max(0, ms - (now - start)) / 1000);
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor(s / 60) % 60}m`;
  return s >= 60 ? `${Math.floor(s / 60)}m` : `${s}s`;
};

/** The current time, refreshed every second, for waits that count down on screen. */
const useNow = () => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return now;
};

const BUG_LABEL = { ended: 'Ended', hall: 'Hall of Fame', drawing: 'Player drawing', soon: 'Coming soon', wanted: 'Drawings wanted', board: 'Leaderboard' } as const;
const channelName = (def: ChannelDef | null) => (!def || def.id === MAIN ? 'Stitchling TV' : `CH ${def.number}`);

const Bug = ({ mode, day, note, def, brand = true }: { mode: 'live' | keyof typeof BUG_LABEL; day?: string; note?: string; def?: ChannelDef | null; brand?: boolean }) => (
  <div className="bug">
    {mode === 'live' ? <span className="on">Live</span> : <span className={mode === 'wanted' ? 'cast' : 'off'}>{BUG_LABEL[mode]}</span>}
    {day && <span className="ep">{day}</span>}
    {note && <span className="clock">{note}</span>}
    <span className="grow" />
    {brand && <span className="channel clip">{channelName(def ?? null)}</span>}
  </div>
);

/**
 * Every show on air as a row of channels, the main show first. Tapping one flips the post to
 * it; a tick marks the ones you've voted on today. The last key opens the Shows screen to pitch a new one.
 */
const Channels = ({ lineup, current, votedHere, onTune }: { lineup: ShowLink[]; current: string; votedHere: boolean; onTune: (id: string) => void }) => (
  <div className="chans" role="tablist" aria-label="Shows on now">
    {lineup.map((l) => {
      const on = l.id === current;
      const voted = on ? votedHere : l.voted;
      return (
        <button key={l.id} role="tab" aria-selected={on} className={`chan ${on ? 'on' : ''}`} onClick={() => !on && (interact('flip_channel', l.id), onTune(l.id))} aria-label={`Channel ${l.number}: ${l.title}${voted ? ', voted' : ''}`}>
          <b>{l.number}</b>
          <span className="t clip">{l.title}</span>
          {voted && (
            <i aria-hidden="true" title="Voted">
              ✓
            </i>
          )}
        </button>
      );
    })}
    <button
      className="chan new"
      onClick={(e) => {
        interact('pitch_show');
        requestExpandedMode(e.nativeEvent, 'shows');
      }}
      aria-label="Pitch a new show"
    >
      + New
    </button>
  </div>
);

const dayLabel = (def: ChannelDef, day: number) => (day === finaleDay(def) ? 'Finale' : `Day ${day} of ${finaleDay(def)}`);

const Ticker = ({ items }: { items: ReactNode[] }) => (
  <div className="ticker" aria-label="News ticker">
    {/* Two copies side by side, moved by half their width: a seamless loop that starts full. */}
    <span className="run" style={{ animationDuration: `${Math.max(14, items.length * 7)}s` }}>
      {[0, 1].map((copy) => (
        <span key={copy} aria-hidden={copy === 1}>
          {items.map((it, i) => (
            <span key={i}>
              {it}
              <i>•</i>
            </span>
          ))}
        </span>
      ))}
    </span>
  </div>
);

/** The lower third: one line of context, the headline, then the scrolling ticker (news on a vote, credits on a finished creature). */
const Third = ({ kicker, headline, credits }: { kicker: string; headline: ReactNode; credits?: ReactNode[] }) => (
  <div className="third">
    <span className="kicker clip">{kicker}</span>
    <div className="headline">{headline}</div>
    {credits && credits.length > 0 && <Ticker items={credits} />}
  </div>
);

const who = (p: PartView | undefined) => (!p ? '' : p.artist ? `u/${p.artist}` : 'the starter library');

/** A player show names itself; the main show says what the game is. */
const showLine = (def: ChannelDef) => (def.id === MAIN ? 'The sub builds one creature, a part a day' : `Player show: ${def.title}`);

/** The ticker on a vote: yesterday, what's next, what else is on, and where to go from here. */
const newsItems = (st: DayState): ReactNode[] => {
  const items: ReactNode[] = [];
  const prevSpec = partForDay(st.def, st.day - 1);
  const prev = prevSpec ? st.parts[st.creature[prevSpec.key] ?? ''] : undefined;
  if (st.def.id !== MAIN && st.def.author) items.push(<>A show pitched by <b>u/{st.def.author}</b></>);
  if (prev && prevSpec)
    items.push(
      <>
        Yesterday: <b>{prev.name}</b> by {who(prev)} won the {prevSpec.name}
      </>
    );
  if (st.yesterday) items.push(<>Your pick {st.yesterday.won ? 'won' : 'lost'} yesterday</>);
  const t = st.labTarget;
  if (t)
    items.push(
      <>
        Next up: the {t.name}. <b>Draw yours</b> and it&apos;s in the vote
      </>
    );
  for (const l of st.lineup)
    if (l.id !== st.def.id)
      items.push(
        <>
          Also on: <b>CH {l.number} {l.title}</b>, {l.casting ? 'drawings wanted' : l.day >= l.days ? 'finale today' : `day ${l.day}`}
        </>
      );
  if (st.slotName && st.labTarget) items.push(<>Think you can do better? <b>Draw a {st.slotName}</b> in the Lab and it joins this vote</>);
  items.push(<>Got an idea for a creature? Tap <b>+ New</b></>);
  return items;
};

const creditItems = (def: ChannelDef, history: Snapshot[], parts: Record<string, PartView>): ReactNode[] =>
  history.map((h) => {
    const p = h.winner ? parts[h.winner] : undefined;
    return (
      <>
        {partForDay(def, h.day)?.name}: <b>{p?.name}</b> by {who(p)}, {h.share}%
      </>
    );
  });

/** When a day ends, in words: "midnight UTC". */
const dayEnd = () => {
  const zone = getConfig().DAY_TIMEZONE;
  return zone === 'UTC' ? 'midnight UTC' : `midnight (${zone})`;
};

/** The three things a new player needs to know, on top of the post until dismissed. */
const Help = ({ onClose }: { onClose: () => void }) => (
  <div className="help" role="dialog" aria-label="How it works">
    <h2>How it works</h2>
    <ol>
      <li>
        <b>Vote.</b> Swipe through today&apos;s drawings and vote for the one you like. You get a new vote every {getConfig().VOTE_COOLDOWN_MINUTES} minutes, but not for your own drawing. Whichever has the most at {dayEnd()} gets stitched on for good.
      </li>
      <li>
        <b>Draw.</b> Players draw the parts. Draw today&apos;s or tomorrow&apos;s in the Lab and it goes into that vote.
      </li>
      <li>
        <b>Finish.</b> Once the last part is on, the sub names the creature. The one whose naming day gets the most voters holds the crown. Then a new one starts.
      </li>
    </ol>
    <p className="soft small">Your flair here shows your streak 🔥, winning drawings 🏆 and crowns ⭐. The more days you vote, the higher its rank and the brighter its colour.</p>
    <button className="cta" onClick={onClose}>
      Got it
    </button>
  </div>
);

const Rows = ({ title, unit, rows, empty }: { title: string; unit: (n: number) => string; rows: BoardRow[]; empty: string }) => (
  <div className="rank">
    <h3>{title}</h3>
    {rows.length === 0 ? (
      <p className="soft small">{empty}</p>
    ) : (
      <ol>
        {rows.map((r) => (
          <li key={r.name}>
            <span className="clip">u/{r.name}</span>
            <b>{unit(r.value)}</b>
          </li>
        ))}
      </ol>
    )}
  </div>
);

/** The leaderboard, over the post: the artists with the most parts stitched on, and the longest streaks. */
const Board = ({ onClose }: { onClose: () => void }) => {
  const [board, setBoard] = useState<BoardResponse | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    call<BoardResponse>('board')
      .then(setBoard)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Couldn’t load'));
  }, []);
  return (
    <div className="help board" role="dialog" aria-label="Leaderboard">
      <h2>Leaderboard</h2>
      {error && <div className="err">{error}</div>}
      {!board && !error && <p className="soft small">Loading…</p>}
      {board && (
        <>
          <div className="ranks">
            <Rows title="Top artists" unit={(n) => `${n} ${n === 1 ? 'part' : 'parts'}`} rows={board.artists} empty="No drawing has won yet. Today’s winner will be first." />
            <Rows title="Longest streaks" unit={(n) => `${n} ${n === 1 ? 'day' : 'days'}`} rows={board.streaks} empty="No streaks yet. Vote today to start one." />
          </div>
          {board.me && (
            <p className="you">
              You: <b>{board.me.wins}</b> {board.me.wins === 1 ? 'part' : 'parts'} stitched on · <b>{board.me.streak}</b>-day streak
            </p>
          )}
        </>
      )}
      <button className="cta" onClick={onClose}>
        Back to the vote
      </button>
    </div>
  );
};

/** The small links under the main action. */
const Links = ({ st, children }: { st: DayState; children?: ReactNode }) => {
  const [panel, setPanel] = useState<'help' | 'board' | null>(null);
  const open = (which: 'help' | 'board') => {
    interact(which === 'help' ? 'how_it_works' : 'leaderboard');
    setPanel(which);
  };
  return (
    <>
      <div className="links">
        {children}
        <button className="link" onClick={() => open('board')}>
          Leaderboard
        </button>
        <button className="link" onClick={() => open('help')}>
          How it works
        </button>
        {st.me.isMod && (
          <button className="link" onClick={(e) => requestExpandedMode(e.nativeEvent, 'review')}>
            Review{st.queue ? ` (${st.queue})` : ''}
          </button>
        )}
      </div>
      {panel === 'help' && <Help onClose={() => setPanel(null)} />}
      {panel === 'board' && <Board onClose={() => setPanel(null)} />}
    </>
  );
};

/** m:ss, for the wait before the next vote. */
const mmss = (ms: number) => {
  const sec = Math.ceil(ms / 1000);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};

const labLabel = (st: DayState) => {
  const t = st.labTarget;
  if (!t) return '';
  if (t.nextSeason) return `Draw the next creature's ${t.name}`;
  return st.casting ? `Draw the ${t.name}` : `Draw tomorrow's ${t.name}`;
};

const openLab = (e: MouseEvent, what: string) => {
  interact('open_lab', what);
  requestExpandedMode(e.nativeEvent, 'lab');
};

/** A day with no options yet: the part needs drawings before there can be a vote. */
const CastingDay = ({ st, onTune }: { st: DayState; onTune: (id: string) => void }) => (
  <div className="tv">
    <Bug mode="wanted" day={dayLabel(st.def, st.day)} brand={false} />
    <Channels lineup={st.lineup} current={st.def.id} votedHere={false} onTune={onTune} />
    <div className="stage">
      <Creature def={st.def} n={st.n} base={st.base} parts={partsOf(st.creature, st.parts)} size={192} outlineSlot={st.slot} />
    </div>
    <Third kicker={showLine(st.def)} headline={`Draw the ${st.slotName}`} />
    <div className="hint">No vote yet. This part needs two drawings first, and yours could be one.</div>
    <button className="cta" onClick={(e) => openLab(e, 'drawings_wanted')}>
      Draw the {st.slotName} →
    </button>
    <Links st={st} />
  </div>
);

/** The finale: suggest a name for the finished creature. It joins the vote at once. */
const NamePanel = ({ show, onClose, onDone }: { show: string; onClose: () => void; onDone: () => void }) => {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const tidy = tidyName(name);
  const send = async () => {
    setBusy(true);
    setError('');
    try {
      interact('suggest_name');
      await call('name', { name: tidy, c: show });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Try again');
      setBusy(false);
    }
  };
  return (
    <div className="help" role="dialog" aria-label="Suggest a name">
      <h2>Name it</h2>
      <p className="soft">One name each, up to {NAME_MAX} letters. It goes into today&apos;s vote straight away, and you can&apos;t vote for your own.</p>
      <div className="field">
        <label htmlFor="creature-name">Your name for the creature</label>
        <input id="creature-name" maxLength={NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sir Wobbles" autoComplete="off" />
      </div>
      {error && <div className="err">{error}</div>}
      <span className="grow" />
      <button className="cta" disabled={!tidy || busy} onClick={() => void send()}>
        {tidy ? `Suggest “${tidy}”` : 'Type a name'}
      </button>
      <div className="links">
        <button className="link" onClick={onClose}>
          Back to the vote
        </button>
      </div>
    </div>
  );
};

const OpenDay = ({ st, onTune, onReload }: { st: DayState; onTune: (id: string) => void; onReload: () => void }) => {
  const [order, setOrder] = useState(st.options);
  const [standing, setStanding] = useState(st.standing);
  const [focus, setFocus] = useState(st.me.last ?? st.options[0] ?? '');
  const [votes, setVotes] = useState(st.me.votes);
  // when this player may vote again
  const [readyAt, setReadyAt] = useState(() => Date.now() + st.me.voteIn);
  const [streak, setStreak] = useState(st.me.streak);
  const [crown, setCrown] = useState(st.crown);
  const [naming, setNaming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [joined, setJoined] = useState(st.me.joined);
  const strip = useRef<HTMLDivElement>(null);
  const clock = useCountdown(st.closesIn);
  const now = useNow();
  const finale = st.slot === null;
  const canVote = st.me.loggedIn && st.me.tooYoungDays === null;
  const wait = Math.max(0, readyAt - now);
  // (the Lab closes a few minutes before the day ends; the vote stays open until it does)
  const ready = canVote && wait === 0 && st.status !== 'closed';

  const nameOf = (id: string) => st.parts[id]?.name ?? '';

  // Whichever card sits in the middle of the strip is the one the creature tries on.
  const onScroll = () => {
    const el = strip.current;
    if (!el) return;
    const mid = el.scrollLeft + el.clientWidth / 2;
    let best = focus;
    let gap = Infinity;
    for (const card of el.querySelectorAll<HTMLElement>('[data-id]')) {
      const d = Math.abs(card.offsetLeft + card.offsetWidth / 2 - mid);
      if (d < gap) {
        gap = d;
        best = card.dataset.id ?? best;
      }
    }
    if (best !== focus) setFocus(best);
  };
  // Moves only the strip (never the Reddit page around the post).
  const centre = useCallback((id: string, smooth: boolean) => {
    const el = strip.current;
    const card = el?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
    if (el && card) el.scrollTo({ left: card.offsetLeft + card.offsetWidth / 2 - el.clientWidth / 2, behavior: smooth ? 'smooth' : 'auto' });
  }, []);
  // On arrival, and whenever a vote changes the order, keep the same drawing in the middle.
  const focusRef = useRef(focus);
  useEffect(() => {
    focusRef.current = focus;
  }, [focus]);
  useEffect(() => {
    centre(focusRef.current, false);
  }, [order, centre]);

  const cast = async () => {
    if (!ready || !focus) return;
    setBusy(true);
    setError('');
    try {
      // The first vote on this show today is one journey; later ones are interactions.
      const first = votes === 0;
      if (first) await startJourney();
      else interact('vote_again');
      const r = await call<VoteResponse>('vote', { option: focus, c: st.def.id }, first ? journeyHeaders() : {});
      if (first) journeyEnded();
      setVotes(r.votes);
      setReadyAt(Date.now() + r.voteIn);
      setStreak(r.streak);
      setStanding(r.standing);
      setOrder(r.options);
      setCrown(r.crown);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Try again');
    } finally {
      setBusy(false);
    }
  };

  // The player's own Join button; it only exists once the app may act as the player.
  const join = async () => {
    interact('join');
    try {
      await call('join', {});
      setJoined(true);
      showToast({ text: `You joined r/${st.subreddit}`, appearance: 'success' });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Try again');
    }
  };

  const base = partsOf(st.creature, st.parts);
  const tried = st.parts[focus];
  const stageParts: Parts = !finale && st.slot && tried ? { ...base, [st.slot]: tried.pixels } : base;

  // One line of context: how many drawings there are, or (once you've voted) that it counted.
  // On the finale that line is the crown: how many have voted, and how many it takes to win it.
  const crownLine = !crown ? '' : crown.holder ? `${crown.voters} voted · more than ${crown.toBeat} takes the crown from ${crown.holder}` : `${crown.voters} voted · the first finished creature takes the crown`;
  const kicker = finale && crown ? crownLine : votes > 0 ? `${votes} ${votes === 1 ? 'vote' : 'votes'} from you today${streak > 1 ? ` · ${streak}-day streak` : ''}` : order.length > 2 ? `${order.length} drawings · swipe to see them all` : showLine(st.def);
  const headline = finale ? 'Name it' : `Pick its ${st.slotName}`;
  // After a vote, drawing gets a button of its own next to the vote button.
  const drawBeside = canVote && votes > 0 && !!st.labTarget;
  // a player can't vote for their own drawing
  const mine = st.me.own.includes(focus);

  return (
    <div className="tv">
      <Bug mode="live" day={dayLabel(st.def, st.day)} note={`${clock} left`} brand={false} />
      <Channels lineup={st.lineup} current={st.def.id} votedHere={votes > 0} onTune={onTune} />
      <div className="stage">
        <Creature def={st.def} n={st.n} base={st.base} parts={stageParts} size={192} />
        {tried && <span className="tag gold">{finale ? `“${tried.name}”` : `Trying on: ${tried.name}`}</span>}
      </div>
      <Third kicker={kicker} headline={headline} credits={finale ? creditItems(st.def, st.history, st.parts) : newsItems(st)} />
      <div className={`strip ${order.length <= 2 ? 'few' : ''}`} ref={strip} onScroll={onScroll}>
        {order.map((id, i) => {
          const part = st.parts[id];
          const own = st.me.own.includes(id);
          return (
            <button key={id} data-id={id} className={`pick ${id === focus ? 'on' : ''}`} onClick={() => (setFocus(id), centre(id, true))} aria-label={`${nameOf(id)}${part && !finale ? ` by ${who(part)}` : ''}, place ${i + 1}`} aria-pressed={id === focus}>
              <span className="place">{i + 1}</span>
              {/* a name has no picture */}
              {!finale && <span className="thumb">{part && <PartPreview spec={specFor(st.def, part.slot)} part={part} size={40} tight />}</span>}
              <span className="txt">
                <span className="nm clip">{nameOf(id)}</span>
                <span className="by clip">{finale ? (own ? 'Your name' : part?.artist ? `u/${part.artist}` : 'a starter name') : own ? 'Your drawing' : who(part)}</span>
                <span className="share">
                  <i style={{ width: `${Math.max(6, (standing[id] ?? 0) * 100)}%` }} />
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {/*
        While the player waits for their next vote the button stays put, greyed out, counting
        down. Once they have voted, a Draw button sits beside it: gold while they wait (it is
        the thing to do next), outlined once they can vote again.
      */}
      <div className={drawBeside ? 'duo' : undefined}>
        <button className="cta" disabled={!ready || busy || mine} onClick={() => void cast()}>
          {!st.me.loggedIn ? 'Log in to vote' : !canVote ? `Accounts need to be ${st.me.minAgeDays} days old` : wait > 0 ? `Vote again in ${mmss(wait)}` : st.status === 'closed' ? 'Voting has closed' : mine ? 'That one’s yours. Pick another' : `Vote for ${finale ? `“${nameOf(focus)}”` : nameOf(focus)}`}
        </button>
        {drawBeside && (
          <button className={`cta ${wait > 0 ? '' : 'alt'}`} onClick={(e) => openLab(e, 'after_vote')}>
            {labLabel(st)}
          </button>
        )}
      </div>
      {error && <div className="err">{error}</div>}
      <Links st={st}>
        {finale && canVote && !st.me.named && st.status === 'open' && (
          <button className="link" onClick={() => setNaming(true)}>
            Suggest a name
          </button>
        )}
        {!drawBeside && st.labTarget && (
          <button className="link" onClick={(e) => openLab(e, canVote ? 'before_vote' : 'cannot_vote')}>
            {labLabel(st)}
          </button>
        )}
        {votes > 0 && st.userActions && !joined && (
          <button className="link" onClick={() => void join()}>
            Join r/{st.subreddit}
          </button>
        )}
      </Links>
      {naming && <NamePanel show={st.def.id} onClose={() => setNaming(false)} onDone={onReload} />}
    </div>
  );
};

const ClosedDay = ({ st }: { st: DayState }) => {
  const r = st.result;
  const finale = st.slot === null;
  const w = r && !r.rolledOver ? r.winner : null;
  const nameOf = (id: string) => st.parts[id]?.name ?? '';
  const crown = finale && w ? st.crown : null;
  return (
    <div className="tv">
      <Bug mode="ended" day={dayLabel(st.def, st.day)} def={st.def} />
      <div className="stage">
        <Creature def={st.def} n={st.n} base={st.base} parts={partsOf(st.creature, st.parts)} size={192} tint={crown ? (crown.took ? 'gold' : 'stone') : 'none'} />
      </div>
      <Third
        kicker={crown ? (crown.took ? `${crown.voters} voted · it takes the crown` : `${crown.voters} voted · ${crown.holder ?? 'the champion'} keeps the crown`) : st.def.id === MAIN ? `Day ${st.day} result` : `${st.def.title} · day ${st.day} result`}
        headline={st.casting ? 'The drawings are in' : !w ? 'Nobody voted, so it ran again' : finale ? `It’s named “${nameOf(w)}”` : `${nameOf(w)} won the ${st.slotName}`}
        {...(finale ? { credits: creditItems(st.def, st.history, st.parts) } : {})}
      />
      {w && r && (
        <ol className="podium" aria-label="Final standings">
          {r.top.map((t, i) => (
            <li key={t.id} className={t.id === w ? 'won' : ''}>
              <span className="place">{i + 1}</span>
              <span className="nm clip">{nameOf(t.id)}</span>
              <span className="by clip">{finale ? (st.parts[t.id]?.artist ? `u/${st.parts[t.id]?.artist}` : 'a starter name') : who(st.parts[t.id])}</span>
              <b>{t.share}%</b>
            </li>
          ))}
        </ol>
      )}
      {st.todayUrl ? (
        <button className="cta" onClick={() => navigateTo(st.todayUrl!)}>
          Go to today&apos;s vote →
        </button>
      ) : (
        <div className="hint">This show has ended.</div>
      )}
    </div>
  );
};

const HallView = ({ st }: { st: Extract<StateResponse, { kind: 'hall' }> }) => {
  const e: HallEntry | undefined = st.entries[0];
  const credits: ReactNode[] = e
    ? e.credits.map((c) => (
        <>
          {c.name}: <b>{st.parts[c.part]?.name}</b> by {c.artist ? `u/${c.artist}` : 'the starter library'}, {c.share}%
        </>
      ))
    : [];
  return (
    <div className="tv">
      <Bug mode="hall" def={e?.def ?? null} />
      <div className="stage">
        {e ? (
          <Timelapse def={e.def} n={st.n} base={e.base} frames={e.history.map((h) => h.creature)} parts={st.parts} size={192} tint={e.crowned ? 'gold' : 'stone'} />
        ) : (
          <div className="note">No creature is finished yet.</div>
        )}
      </div>
      <Third
        kicker={e ? `${e.crowned ? 'Holds the crown' : e.def.id === MAIN ? `Season ${e.season}` : e.def.title} · ${e.voters} voted on its name` : 'Hall of Fame'}
        headline={e ? e.name || (e.def.id === MAIN ? `Season ${e.season} creature` : e.def.title) : 'Nothing here yet'}
        credits={credits}
      />
      {st.todayUrl && (
        <button className="cta" onClick={() => navigateTo(st.todayUrl!)}>
          Go to today&apos;s vote →
        </button>
      )}
      {e && st.url && (
        <div className="links">
          <button
            className="link"
            onClick={() => {
              interact('share', 'hall');
              void copyToShare(`r/${st.subreddit} built ${e.name ? `“${e.name}”` : 'this creature'} one drawing at a time: ${st.url}`);
            }}
          >
            Share this creature
          </button>
        </div>
      )}
    </div>
  );
};

/** What a drawing's post says about where the drawing stands. */
const DRAWING_LINE = {
  today: 'It’s in today’s vote. If it gets the most votes, it’s stitched on.',
  next: 'It’s in the next vote for its part. If it gets the most votes, it’s stitched on.',
  won: 'It won its vote, and it’s stitched on for good.',
  lost: 'It was in the vote for its part, and another drawing won.',
  gone: 'It’s no longer in the vote.',
} as const;

const DrawingView = ({ st }: { st: Extract<StateResponse, { kind: 'drawing' }> }) => {
  const spec = st.part ? specFor(st.def, st.part.slot) : null;
  const shareLine = st.where === 'won' ? 'won its vote on' : st.where === 'today' || st.where === 'next' ? 'is up for the vote on' : 'was drawn for';
  return (
    <div className="tv">
      <Bug mode="drawing" def={st.def} />
      <div className="stage">{st.part ? <PartPreview spec={spec} part={st.part} size={176} /> : <div className="note">This drawing was removed</div>}</div>
      <Third kicker={st.part?.artist ? `${spec ? `${spec.name} · ` : ''}drawn by u/${st.part.artist}` : 'No longer in the vote'} headline={st.part ? st.part.name : 'A drawing for the creature'} />
      <div className="hint">{DRAWING_LINE[st.where]}</div>
      {st.todayUrl && (
        <button className="cta" onClick={() => navigateTo(st.todayUrl!)}>
          {st.where === 'today' ? 'Vote on it →' : 'Go to today’s vote →'}
        </button>
      )}
      {st.part && st.url && st.where !== 'gone' && (
        <div className="links">
          <button
            className="link"
            onClick={() => {
              interact('share', 'drawing');
              void copyToShare(`“${st.part?.name}”${st.part?.artist ? ` by u/${st.part.artist}` : ''} ${shareLine} r/${st.subreddit}’s creature: ${st.url}`);
            }}
          >
            Share this drawing
          </button>
        </div>
      )}
    </div>
  );
};

/**
 * The pinned post: the leaderboard (with room for more rows than the panel on a daily post)
 * and, on its second tab, the Hall of Fame: every finished creature, newest first, the one
 * that holds the crown in gold and the rest in stone.
 */
const BoardView = ({ st }: { st: Extract<StateResponse, { kind: 'board' }> }) => {
  const [tab, setTab] = useState<'board' | 'hall'>('board');
  return (
    <div className="tv">
      <Bug mode="board" />
      <div className="seg" role="tablist">
        <button role="tab" aria-selected={tab === 'board'} className={tab === 'board' ? 'on' : ''} onClick={() => setTab('board')}>
          Leaderboard
        </button>
        <button role="tab" aria-selected={tab === 'hall'} className={tab === 'hall' ? 'on' : ''} onClick={() => (interact('hall_of_fame'), setTab('hall'))}>
          Hall of Fame{st.hall.length ? ` (${st.hall.length})` : ''}
        </button>
      </div>
      {tab === 'board' ? (
        <>
          <Third kicker={`r/${st.subreddit} builds creatures together`} headline="Who’s on top" />
          <div className="board standing">
            <div className="ranks">
              <Rows title="Top artists" unit={(n) => `${n} ${n === 1 ? 'part' : 'parts'}`} rows={st.board.artists} empty="No drawing has won yet. Today’s winner will be first." />
              <Rows title="Longest streaks" unit={(n) => `${n} ${n === 1 ? 'day' : 'days'}`} rows={st.board.streaks} empty="No streaks yet. Vote today to start one." />
            </div>
            {st.board.me && (
              <p className="you">
                You: <b>{st.board.me.wins}</b> {st.board.me.wins === 1 ? 'part' : 'parts'} stitched on · <b>{st.board.me.streak}</b>-day streak
              </p>
            )}
          </div>
          <div className="hint">To climb, win a vote with your drawing or keep your streak going.</div>
        </>
      ) : (
        <>
          <Third kicker={`Finished by r/${st.subreddit}`} headline={st.hall.length === 0 ? 'Nothing here yet' : `${st.hall.length} ${st.hall.length === 1 ? 'creature' : 'creatures'} so far`} />
          {st.hall.length === 0 ? (
            <div className="fame empty">
              <div className="note">The first creature shows up here once its finale is over.</div>
            </div>
          ) : (
            <div className="fame">
              {st.hall.map((e) => (
                <div key={`${e.def.id}:${e.season}`} className={`famed ${e.crowned ? 'crowned' : ''}`}>
                  <Creature def={e.def} n={st.n} base={e.base} parts={partsOf(e.creature, st.parts)} size={144} tint={e.crowned ? 'gold' : 'stone'} />
                  <b className="clip">{e.name || (e.def.id === MAIN ? `Season ${e.season}` : e.def.title)}</b>
                  <span>{e.crowned ? `Holds the crown · ${e.voters} voted` : `${e.def.id === MAIN ? `Season ${e.season}` : e.def.title} · ${e.voters} voted`}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {st.todayUrl && (
        <button className="cta" onClick={() => navigateTo(st.todayUrl!)}>
          Go to today&apos;s vote →
        </button>
      )}
    </div>
  );
};

const App = () => {
  const [st, setSt] = useState<StateResponse | null>(null);
  const [error, setError] = useState('');
  // `show` asks for another show on air instead of the post's own (flipping channels).
  const load = useCallback((show?: string) => {
    call<StateResponse>(show ? `state?c=${encodeURIComponent(show)}` : 'state')
      .then(setSt)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Couldn’t load'));
  }, []);
  useEffect(() => load(), [load]);
  // bumped to start the day's screen afresh after something changed what is in the vote
  const [rev, setRev] = useState(0);
  const ready = !!st;
  useEffect(() => {
    if (ready) appReady();
  }, [ready]);

  if (error)
    return (
      <div className="tv">
        <div className="note">{error}</div>
      </div>
    );
  if (!st)
    return (
      <div className="tv">
        <Bug mode="soon" />
        <div className="note">Loading…</div>
      </div>
    );
  if (st.kind === 'none')
    return (
      <div className="tv">
        <Bug mode="soon" />
        <div className="stage" />
        <Third kicker="The sub builds one creature, a part a day" headline="A creature starts here soon" />
        <div className="hint">{st.isMod ? 'Mods: start it from the subreddit menu.' : 'Every day, the sub votes one player-drawn part onto it.'}</div>
      </div>
    );
  if (st.kind === 'board') return <BoardView st={st} />;
  if (st.kind === 'hall') return <HallView st={st} />;
  if (st.kind === 'drawing') return <DrawingView st={st} />;
  if (st.status === 'closed') return <ClosedDay st={st} />;
  // keyed by show and day, so flipping channels starts each one fresh
  const key = `${st.def.id}:${st.season}:${st.day}:${rev}:${st.options.length}`;
  const reload = () => {
    setRev((r) => r + 1);
    load(st.def.id);
  };
  return st.casting ? <CastingDay key={key} st={st} onTune={load} /> : <OpenDay key={key} st={st} onTune={load} onReload={reload} />;
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

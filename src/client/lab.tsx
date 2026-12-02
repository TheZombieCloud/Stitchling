import './index.css';
import { StrictMode, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { navigateTo, showToast } from '@devvit/web/client';
import type { LabResponse, LabWhen, ModQueueResponse, PitchesResponse, PitchView, ShowLink, SubmitResponse } from '../shared/api';
import { basePixels, geometry, hasPaint, PALETTE, type BasePattern } from '../shared/art';
import { compose, emptyFor, maskOf, MAX_PARTS, minBox, MIN_PARTS, PART_NAME_MAX, specFor, TITLE_MAX, type ChannelDef } from '../shared/channel';
import { tidy } from '../shared/paint';
import { call, copyToShare } from './api';
import { appReady, interact, journeyEnded, journeyHeaders, startJourney } from './journey';
import { Grid, Toolbar, usePaint } from './paintgrid';
import { Creature, PartPreview, partsOf } from './pixels';

/*
 * The Lab, in expanded mode: draw a part for a show (submitting it posts it to the subreddit,
 * and puts it in the vote for its part), upvote or pitch new shows, and
 * (moderators) review show ideas. Each tab starts
 * with one heading and one line that says what it is for; the thing you act on comes next,
 * and what happens afterwards is only explained once you have done it.
 */

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Try again');
/** Drawing a body: where the parts that attach to it will go, each in its own colour. */
const GUIDE: Record<string, number> = { tail: 0xff8a3d, back: 0x4ab3ff, head: 0xffcf2e, accessory: 0xe2557a };
const AREA_TINTS = ['rgba(255,138,61,0.55)', 'rgba(74,179,255,0.55)', 'rgba(255,207,46,0.55)', 'rgba(226,85,122,0.55)', 'rgba(130,230,160,0.55)', 'rgba(190,140,255,0.55)', 'rgba(255,255,255,0.45)'];

/** A tab's heading: the title (its last word or two in gold) and one line under it. */
const Heading = ({ title, em, lead }: { title: string; em?: string; lead: string }) => (
  <div className="heading">
    <h1>
      {em && title.endsWith(em) ? (
        <>
          {title.slice(0, title.length - em.length)}
          <em>{em}</em>
        </>
      ) : (
        title
      )}
    </h1>
    <p className="lead">{lead}</p>
  </div>
);

/** What happens after you send something, as a short numbered list. */
const Next = ({ items }: { items: string[] }) => (
  <ol className="next">
    {items.map((s) => (
      <li key={s}>{s}</li>
    ))}
  </ol>
);

// ---------------------------------------------------------------- draw a part

const Draw = ({ lab, onSent, onWhen }: { lab: LabResponse; onSent: () => void; onWhen: (when: LabWhen) => void }) => {
  const spec = lab.target ? specFor(lab.def, lab.target.slot) : null;
  const mask = useMemo(() => (spec ? maskOf(spec) : []), [spec]);
  const paint = usePaint(spec?.w ?? 1, mask, spec ? emptyFor(spec) : '0');
  const [name, setName] = useState('');
  const [library, setLibrary] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<SubmitResponse | null>(null);
  // The creature as it stands, seen through this part's grid, shown faintly under the paint.
  const underlay = useMemo(() => {
    if (!spec) return undefined;
    const size = geometry(lab.n).size;
    const now = compose(lab.def, lab.n, lab.base, partsOf(lab.creature, lab.parts));
    const out = new Int32Array(spec.w * spec.h).fill(-1);
    const guide = spec.key === 'body' ? lab.def.parts.filter((g) => g.key in GUIDE) : [];
    for (let y = 0; y < spec.h; y++)
      for (let x = 0; x < spec.w; x++) {
        const px = spec.x + x * spec.scale + (spec.scale >> 1);
        const py = spec.y + y * spec.scale + (spec.scale >> 1);
        if (px >= size || py >= size) continue;
        out[y * spec.w + x] = now[py * size + px] ?? -1;
        for (const g of guide) {
          const gx = Math.floor((px - g.x) / g.scale);
          const gy = Math.floor((py - g.y) / g.scale);
          if (gx >= 0 && gy >= 0 && gx < g.w && gy < g.h && g.mask[gy * g.w + gx] === '1') out[y * spec.w + x] = GUIDE[g.key] ?? -1;
        }
      }
    return out;
  }, [spec, lab.def, lab.n, lab.base, lab.creature, lab.parts]);

  if (!spec || !lab.target)
    return (
      <>
        <Heading title="Nothing to draw" lead="Nothing to draw on this show right now. You can still pitch your own in the Shows tab." />
      </>
    );
  const when = lab.when === 'today' ? "today's vote" : lab.casting ? 'the vote' : lab.target.nextSeason ? "the next creature's first vote" : "tomorrow's vote";
  // The two things that can be drawn right now: today's part (it joins the vote at once) and the next one.
  const other = lab.other;
  const choice = other && (
    <div className="seg" role="group" aria-label="Which part to draw">
      {(lab.when === 'today' ? [{ when: lab.when, label: lab.label }, other] : [other, { when: lab.when, label: lab.label }]).map((o) => (
        <button key={o.when} className={o.when === lab.when ? 'on' : ''} aria-pressed={o.when === lab.when} onClick={() => o.when !== lab.when && onWhen(o.when)}>
          {o.label.replace(/^Draw /, '')}
        </button>
      ))}
    </div>
  );
  const heading = <Heading title={lab.label} em={lab.target.name} lead={lab.casting ? 'This part needs two drawings before voting starts.' : lab.when === 'today' ? 'Your drawing becomes a post and joins today’s vote right away.' : `Your drawing becomes a post and goes into ${when}.`} />;
  if (lab.closed)
    return (
      <>
        {heading}
        <div className="note">The Lab is closed for today. It opens again with tomorrow&apos;s post.</div>
      </>
    );
  if (!lab.loggedIn)
    return (
      <>
        {heading}
        <div className="note">Log in to draw.</div>
      </>
    );

  const pixels = paint.pixels;
  const painted = hasPaint(pixels);
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      // A drawing is one journey: it starts when you submit your first strokes and the server ends it.
      await startJourney();
      setSent(await call<SubmitResponse>('lab/submit', { name, pixels: tidy(pixels), library, when: lab.when }, journeyHeaders()));
      journeyEnded();
      onSent();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  if (sent) {
    const preview = { id: sent.id, name, slot: spec.key, artist: null, isLibrary: library, pixels };
    return (
      <>
        <Heading title={library ? `“${name}” is in the library` : `“${name}” is posted`} lead={library ? 'It fills in when players haven’t drawn enough.' : `It’s on the subreddit now, and it’s in ${when}.`} />
        <div className="panel sent">
          <PartPreview spec={spec} part={preview} size={96} />
          {!library && <Next items={[`Your drawing is in ${when}${lab.when === 'today' ? ', at the end of the line until it gets votes' : ''}.`, 'Players get a new vote every few minutes.', 'Most votes gets stitched on for good.']} />}
        </div>
        {sent.url && (
          <button
            className="cta"
            onClick={() => {
              interact('open_drawing_post');
              navigateTo(sent.url);
            }}
          >
            See your post →
          </button>
        )}
        {error && <div className="err">{error}</div>}
        <div className="links">
          {sent.url && (
            <button
              className="link"
              onClick={() => {
                interact('share', 'my_drawing');
                void copyToShare(`I drew “${name}” for the Stitchling creature. Vote for it: ${sent.url}`);
              }}
            >
              Share it
            </button>
          )}
          <button
            className="link"
            onClick={() => {
              setSent(null);
              paint.setPixels(emptyFor(spec));
              setName('');
            }}
          >
            Draw another
          </button>
        </div>
      </>
    );
  }

  const parts = { ...partsOf(lab.creature, lab.parts), [spec.key]: pixels };
  return (
    <>
      {heading}
      {choice}
      {spec.key === 'body' ? (
        <div className="caption">
          Paint anywhere. The colours show where the{' '}
          {Object.entries(GUIDE).map(([k, rgb], i, list) => (
            <span key={k}>
              <b style={{ color: `#${rgb.toString(16).padStart(6, '0')}` }}>{k}</b>
              {i < list.length - 2 ? ', ' : i === list.length - 2 ? ' and ' : ''}
            </span>
          ))}{' '}
          will go. A head drawn here is swapped for the one that wins the head vote.
        </div>
      ) : (
        <div className="caption">Paint inside the dotted line. {lab.leadBody ? 'The faint picture is the body in the lead, which could still change.' : 'The faint picture is the creature so far.'}</div>
      )}
      <div className="frame">
        <Grid crop w={spec.w} h={spec.h} mask={mask} pixels={pixels} mirror={paint.mirror} underlay={underlay} onDown={paint.onDown} onDrag={paint.onDrag} label={`Drawing grid for the ${spec.name}`} />
      </div>
      <Toolbar paint={paint} empty={emptyFor(spec)} />
      <div className="previewrow">
        <div className="monitor">
          <Creature def={lab.def} n={lab.n} base={lab.base} parts={parts} size={144} />
        </div>
        <div className="field">
          <label htmlFor="name">Name your {spec.name}</label>
          <input id="name" maxLength={24} value={name} onChange={(e) => setName(e.target.value)} placeholder={spec.key === 'body' ? 'e.g. Round Boy' : 'e.g. Comet Tail'} />
        </div>
      </div>
      {lab.isDev && lab.def.id === 'main' && (
        <label className="check small">
          <input type="checkbox" checked={library} onChange={(e) => setLibrary(e.target.checked)} /> Add to the starter library (developer)
        </label>
      )}
      {error && <div className="err">{error}</div>}
      {painted && name.trim() ? (
        <button className="cta" disabled={busy} onClick={() => void submit()}>
          Submit “{name.trim()}”
        </button>
      ) : (
        <div className="cta-hint">{painted ? 'Now give it a name' : `Paint your ${spec.name} to start`}</div>
      )}
    </>
  );
};

// ---------------------------------------------------------------- shows: upvote and pitch new creatures

/** The body with each part's area tinted, numbered in airing order. */
const AreaPreview = ({ n, egg, areas, size, active }: { n: number; egg: BasePattern; areas: string[]; size: number; active?: number }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const key = areas.join('|');
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const g = geometry(n);
    const cell = Math.max(1, Math.floor((size * (window.devicePixelRatio || 1)) / g.size));
    c.width = g.size * cell;
    c.height = g.size * cell;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const body = basePixels(egg, n);
    for (let i = 0; i < body.length; i++) {
      const col = PALETTE[body[i] ?? 0];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect((i % g.size) * cell, Math.floor(i / g.size) * cell, cell, cell);
    }
    areas.forEach((a, k) => {
      ctx.fillStyle = AREA_TINTS[k % AREA_TINTS.length]!;
      if (active !== undefined && active !== k) ctx.globalAlpha = 0.45;
      for (let i = 0; i < a.length; i++) if (a[i] === '1') ctx.fillRect((i % g.size) * cell, Math.floor(i / g.size) * cell, cell, cell);
      ctx.globalAlpha = 1;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n, egg, key, size, active]);
  const g = geometry(n);
  const css = Math.floor(size / g.size) * g.size || size;
  return <canvas ref={ref} className="px" style={{ width: css, height: css, background: 'rgba(0,0,0,0.3)' }} aria-hidden="true" />;
};

/** Areas of a channel def, as whole-canvas strings (for previews). */
const areasOf = (def: ChannelDef, n: number): string[] => {
  const size = geometry(n).size;
  return def.parts.map((p) => {
    const out = new Array<string>(size * size).fill('0');
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (p.mask[y * p.w + x] === '1') out[(p.y + y) * size + p.x + x] = '1';
    return out.join('');
  });
};

/** A part's box on the creature canvas, in canvas pixels. */
type Box = { x: number; y: number; w: number; h: number };
/** How close to a box's lower right corner a press has to be to resize it, in canvas pixels. */
const GRIP = 8;
type Draft = { name: string; at: Box | null; behind: boolean };

/**
 * The creature with each part's box on it. Tapping or dragging places the selected part's
 * box; dragging its lower right corner resizes it.
 */
const Placer = ({ n, egg, boxes, sel, onPlace }: { n: number; egg: BasePattern; boxes: (Box | null)[]; sel: number; onPlace: (b: Box) => void }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const down = useRef<'move' | 'size' | null>(null);
  const size = geometry(n).size;
  const scale = Math.max(1, Math.floor(Math.min(320, window.innerWidth - 76) / size));
  const key = JSON.stringify(boxes);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const k = scale * dpr;
    c.width = size * k;
    c.height = size * k;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#1b1538';
    ctx.fillRect(0, 0, c.width, c.height);
    const body = basePixels(egg, n);
    for (let i = 0; i < body.length; i++) {
      const col = PALETTE[body[i] ?? 0];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect((i % size) * k, Math.floor(i / size) * k, k, k);
    }
    ctx.font = `800 ${14 * dpr}px "Barlow Condensed", sans-serif`;
    boxes.forEach((b, i) => {
      if (!b) return;
      const on = i === sel;
      ctx.globalAlpha = on ? 1 : 0.55;
      ctx.fillStyle = AREA_TINTS[i % AREA_TINTS.length]!;
      ctx.fillRect(b.x * k, b.y * k, b.w * k, b.h * k);
      ctx.strokeStyle = on ? '#ffcf2e' : 'rgba(255,255,255,0.6)';
      ctx.lineWidth = (on ? 2 : 1) * dpr;
      ctx.setLineDash(on ? [5 * dpr, 4 * dpr] : []);
      ctx.strokeRect(b.x * k + dpr, b.y * k + dpr, b.w * k - 2 * dpr, b.h * k - 2 * dpr);
      ctx.setLineDash([]);
      ctx.fillStyle = '#fff';
      ctx.fillText(String(i + 1), b.x * k + 5 * dpr, b.y * k + 15 * dpr);
      ctx.globalAlpha = 1;
      if (on) {
        // the grip to drag for a bigger or smaller box
        const g = 5 * k;
        ctx.fillStyle = '#ffcf2e';
        ctx.fillRect((b.x + b.w) * k - g, (b.y + b.h) * k - g, g, g);
        ctx.strokeStyle = '#1b1538';
        ctx.lineWidth = dpr;
        ctx.strokeRect((b.x + b.w) * k - g + dpr / 2, (b.y + b.h) * k - g + dpr / 2, g - dpr, g - dpr);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n, egg, key, sel, scale, size]);
  const cur = boxes[sel] ?? null;
  /** Where the pointer is, in canvas pixels. */
  const at = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { ax: ((e.clientX - r.left) / r.width) * size, ay: ((e.clientY - r.top) / r.height) * size };
  };
  const place = (e: PointerEvent<HTMLCanvasElement>) => {
    const { ax, ay } = at(e);
    if (down.current === 'size' && cur) {
      const side = (v: number, from: number) => Math.max(minBox(n), Math.min(size - from, Math.round(v - from)));
      onPlace({ ...cur, w: side(ax, cur.x), h: side(ay, cur.y) });
      return;
    }
    const w = cur?.w ?? n;
    const h = cur?.h ?? n;
    const fit = (v: number, box: number) => Math.max(0, Math.min(size - box, Math.round(v - box / 2)));
    onPlace({ x: fit(ax, w), y: fit(ay, h), w, h });
  };
  return (
    <canvas
      ref={ref}
      className="px"
      aria-label="Tap where this part goes; drag its corner to resize it"
      style={{ width: size * scale, height: size * scale, touchAction: 'none' }}
      onPointerDown={(e) => {
        const { ax, ay } = at(e);
        const onGrip = !!cur && Math.abs(ax - (cur.x + cur.w)) <= GRIP && Math.abs(ay - (cur.y + cur.h)) <= GRIP;
        down.current = onGrip ? 'size' : 'move';
        e.currentTarget.setPointerCapture(e.pointerId);
        if (!onGrip) place(e);
      }}
      onPointerMove={(e) => down.current && place(e)}
      onPointerUp={() => (down.current = null)}
      onPointerCancel={() => (down.current = null)}
    />
  );
};

const PitchMaker = ({ n, egg, onDone }: { n: number; egg: BasePattern; onDone: () => void }) => {
  const [title, setTitle] = useState('');
  const [parts, setParts] = useState<Draft[]>([
    { name: '', at: null, behind: false },
    { name: '', at: null, behind: false },
    { name: '', at: null, behind: false },
  ]);
  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const update = (i: number, patch: Partial<Draft>) => setParts((ps) => ps.map((p, k) => (k === i ? { ...p, ...patch } : p)));
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= parts.length) return;
    const next = [...parts];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setParts(next);
    setSel(j);
  };
  const add = () => {
    if (parts.length >= MAX_PARTS) return;
    setParts([...parts, { name: '', at: null, behind: false }]);
    setSel(parts.length);
  };
  const remove = (i: number) => {
    if (parts.length <= MIN_PARTS) return;
    const next = parts.filter((_, k) => k !== i);
    setParts(next);
    setSel(Math.min(sel, next.length - 1));
  };
  const ready = title.trim() && parts.every((p) => p.name.trim() && p.at);
  const selected = parts[sel]!;
  const selectedName = selected.name.trim() || `part ${sel + 1}`;

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await call('pitch', { title, parts: parts.map((p) => ({ name: p.name, x: p.at?.x, y: p.at?.y, w: p.at?.w, h: p.at?.h, behind: p.behind })) });
      setDone(true);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  if (done)
    return (
      <>
        <Heading title={`“${title.trim()}” is pitched`} lead="Players can see it and upvote it right now." />
        <div className="panel">
          <Next items={['Players upvote it in the Shows tab.', 'The most-upvoted idea starts at midnight when a slot is free.']} />
        </div>
        <button className="cta" onClick={onDone}>
          See all shows →
        </button>
      </>
    );

  return (
    <>
      <Heading title="Pitch a show" em="show" lead="Invent a creature. Name 3 to 7 parts, then tap where each one goes and drag its corner to size it. If it starts, players draw and vote on one part a day." />
      <div className="field">
        <label htmlFor="title">What creature is it?</label>
        <input id="title" maxLength={TITLE_MAX} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. A deep-sea creature" />
      </div>
      <div className="field">
        <label>Its parts, in the order they&apos;re voted on</label>
        <div className="partlist">
          {parts.map((p, i) => (
            <div key={i} className={`partrow ${i === sel ? 'on' : ''}`}>
              <button className="dot" style={{ background: AREA_TINTS[i % AREA_TINTS.length] }} onClick={() => setSel(i)} aria-label={`Place part ${i + 1}`}>
                {i + 1}
              </button>
              <input aria-label={`Part ${i + 1} name`} maxLength={PART_NAME_MAX} value={p.name} onFocus={() => setSel(i)} onChange={(e) => update(i, { name: e.target.value })} placeholder={['e.g. lantern', 'e.g. fins', 'e.g. teeth', 'part', 'part', 'part', 'part'][i]} />
              {parts.length > MIN_PARTS && (
                <button className="tool small" onClick={() => remove(i)} aria-label={`Remove part ${i + 1}`}>
                  ✕
                </button>
              )}
            </div>
          ))}
          {parts.length < MAX_PARTS && (
            <button className="btn ghost" onClick={add}>
              + Add a part
            </button>
          )}
        </div>
      </div>
      <div className="editor">
        <div className="caption">
          {selected.at ? 'Drag the box to move the ' : 'Tap where the '}
          <b>{selectedName}</b>
          {selected.at ? ', or drag its yellow corner to resize it' : ' goes'}
        </div>
        <div className="frame">
          <Placer n={n} egg={egg} boxes={parts.map((p) => p.at)} sel={sel} onPlace={(at) => update(sel, { at })} />
        </div>
        <div className="seg" role="group" aria-label={`Is the ${selectedName} in front of the body or behind it?`}>
          <button className={selected.behind ? '' : 'on'} aria-pressed={!selected.behind} onClick={() => update(sel, { behind: false })}>
            In front of the body
          </button>
          <button className={selected.behind ? 'on' : ''} aria-pressed={selected.behind} onClick={() => update(sel, { behind: true })}>
            Behind the body
          </button>
        </div>
        <div className="links">
          <button className="link" disabled={sel === 0} onClick={() => move(sel, -1)}>
            ↑ Vote on it earlier
          </button>
          <button className="link" disabled={sel === parts.length - 1} onClick={() => move(sel, 1)}>
            ↓ Vote on it later
          </button>
        </div>
      </div>
      {error && <div className="err">{error}</div>}
      {ready ? (
        <button className="cta" disabled={busy} onClick={() => void submit()}>
          Pitch “{title.trim()}”
        </button>
      ) : (
        <div className="cta-hint">{!title.trim() ? 'Say what creature it is' : 'Name every part and tap where it goes'}</div>
      )}
    </>
  );
};

const Shows = ({ n, onDraw }: { n: number; onDraw: (show: string) => void }) => {
  const [data, setData] = useState<PitchesResponse | null>(null);
  const [making, setMaking] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    call<PitchesResponse>('pitches').then(setData).catch((e: unknown) => setError(errText(e)));
  }, []);
  useEffect(load, [load]);
  const toggle = async (p: PitchView) => {
    try {
      const r = await call<{ upvoted: boolean }>('pitch/upvote', { id: p.id });
      setData((d) => (d ? { ...d, pitches: d.pitches.map((x) => (x.id === p.id ? { ...x, upvoted: r.upvoted } : x)) } : d));
    } catch (e) {
      setError(errText(e));
    }
  };
  // Reporting hides the idea for you straight away and keeps it off air until a moderator decides.
  const report = async (p: PitchView) => {
    try {
      interact('report_show');
      await call('pitch/report', { id: p.id });
      setData((d) => (d ? { ...d, pitches: d.pitches.filter((x) => x.id !== p.id) } : d));
      showToast({ text: 'Reported. A moderator will look at it.', appearance: 'success' });
    } catch (e) {
      setError(errText(e));
    }
  };
  if (error) return <div className="note">{error}</div>;
  if (!data) return <div className="note">Loading the shows…</div>;
  if (making)
    return (
      <PitchMaker
        n={data.n}
        egg={data.egg}
        onDone={() => {
          setMaking(false);
          load();
        }}
      />
    );
  const card = (p: PitchView) => (
    <div key={p.id} className="panel show">
      <AreaPreview n={n} egg={data.egg} areas={areasOf(p.def, n)} size={96} />
      <div className="show-txt">
        <b className="nm">{p.title}</b>
        <span className="soft small">by u/{p.author}</span>
        <span className="small">{p.def.parts.map((x, i) => `${i + 1}. ${x.name}`).join('  ')}</span>
        {p.mine ? (
          <span className="badge">Yours · up for upvotes</span>
        ) : (
          <div className="row">
            <button className={`btn ${p.upvoted ? 'gold' : 'ghost'}`} disabled={data.tooYoungDays !== null || !data.loggedIn} onClick={() => void toggle(p)}>
              {p.upvoted ? '▲ Upvoted' : '▲ Upvote'}
            </button>
            {data.loggedIn && (
              <button className="link report" onClick={() => void report(p)} aria-label={`Report ${p.title}`}>
                Report
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
  const onAir = (l: ShowLink) => (
    <div key={l.id} className="panel onnow">
      <b className="num">{l.number}</b>
      <div className="show-txt">
        <b className="nm">{l.title}</b>
        <span className="soft small">{l.day >= l.days ? 'Finale today' : `Day ${l.day} of ${l.days}`}{l.casting ? ' · drawings wanted' : ''}</span>
      </div>
      <button className="btn ghost" onClick={() => onDraw(l.id)}>
        Draw for it
      </button>
    </div>
  );
  const ideas = data.pitches;
  return (
    <>
      <Heading title="More shows" em="shows" lead="Every show builds a different creature, one part a day. Upvote the idea you want next, or pitch your own." />
      <h2>On now</h2>
      {data.onNow.map(onAir)}
      <h2>Ideas</h2>
      <div className="soft small">
        {data.slotsFree === 0 ? 'Every slot is taken. When a show finishes, the most-upvoted idea takes its place.' : `The most-upvoted idea starts at midnight. ${data.slotsFree} ${data.slotsFree === 1 ? 'slot is' : 'slots are'} free.`}
      </div>
      {ideas.length === 0 && <div className="note">No ideas yet. Pitch the first.</div>}
      {ideas.map(card)}
      <button className="cta" disabled={!data.loggedIn} onClick={() => setMaking(true)}>
        Pitch your own show →
      </button>
    </>
  );
};

// ---------------------------------------------------------------- review (moderators)

const Review = ({ n, egg }: { n: number; egg: BasePattern }) => {
  const [q, setQ] = useState<ModQueueResponse | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    call<ModQueueResponse>('mod/queue').then(setQ).catch((e: unknown) => setError(errText(e)));
  }, []);
  useEffect(load, [load]);

  // Moderator time, for the analytics: one session per open, then 30 s heartbeats.
  useEffect(() => {
    void call('mod/session', { opened: true, seconds: 0 }).catch(() => undefined);
    const t = window.setInterval(() => document.visibilityState === 'visible' && void call('mod/session', { seconds: 30 }).catch(() => undefined), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const actPitch = async (id: string, action: 'approve' | 'reject') => {
    try {
      await call('mod/pitch', { id, action });
      load();
    } catch (e) {
      setError(errText(e));
    }
  };

  const dropName = async (id: string) => {
    try {
      await call('mod/name', { id });
      load();
    } catch (e) {
      setError(errText(e));
    }
  };

  const heading = <Heading title="Review" lead="Moderators only. Drawings are normal posts, so remove one like any other post and it’s out of the vote. Show ideas and suggested names are reviewed here." />;
  if (error)
    return (
      <>
        {heading}
        <div className="note">{error}</div>
      </>
    );
  if (!q)
    return (
      <>
        {heading}
        <div className="note">Loading the queue…</div>
      </>
    );
  return (
    <>
      {heading}
      {q.names.length > 0 && (
        <>
          <h2>Names in a finale vote ({q.names.length})</h2>
          {q.names.map((x) => (
            <div key={x.id} className="panel onnow">
              <div className="show-txt">
                <b className="nm">“{x.name}”</b>
                <span className="soft small">
                  by u/{x.author} · {x.show}
                </span>
              </div>
              <button className="btn ghost" onClick={() => void dropName(x.id)}>
                Remove
              </button>
            </div>
          ))}
        </>
      )}
      <h2>Show ideas ({q.pitches.length})</h2>
      {q.pitches.length === 0 && <div className="note">No ideas waiting to go on air.</div>}
      {q.pitches.map((p) => (
        <div key={p.id} className="panel show">
          <AreaPreview n={n} egg={egg} areas={areasOf(p.def, n)} size={80} />
          <div className="show-txt">
            <b className="nm">{p.title}</b>
            <span className="soft small">by u/{p.author}</span>
            <span className="small">{p.def.parts.map((x, i) => `${i + 1}. ${x.name}`).join('  ')}</span>
            {(p.reports ?? 0) > 0 && (
              <span className="small" style={{ color: 'var(--live)' }}>
                Reported by {p.reports} {p.reports === 1 ? 'player' : 'players'}: it can’t go on air until you keep it
              </span>
            )}
            <div className="row">
              {(p.reports ?? 0) > 0 && (
                <button className="btn gold" onClick={() => void actPitch(p.id, 'approve')}>
                  Keep
                </button>
              )}
              <button className="btn ghost" onClick={() => void actPitch(p.id, 'reject')}>
                Remove
              </button>
            </div>
          </div>
        </div>
      ))}
    </>
  );
};

// ---------------------------------------------------------------- shell

type Tab = 'draw' | 'shows' | 'review';

const App = () => {
  const mode = document.body.dataset.mode;
  // review.html opens on Review and shows.html on Shows (so does a #tab=shows link on the demo page).
  const asked = new URLSearchParams(location.hash.slice(1)).get('tab');
  const [tab, setTab] = useState<Tab>(mode === 'review' ? 'review' : mode === 'shows' || asked === 'shows' ? 'shows' : 'draw');
  const [lab, setLab] = useState<LabResponse | null>(null);
  const [error, setError] = useState('');
  // `show` switches which show the Lab is for; without it the server keeps the one you were on.
  const load = useCallback((show?: string, when?: LabWhen) => {
    const query = [show ? `c=${encodeURIComponent(show)}` : '', when ? `when=${when}` : ''].filter(Boolean).join('&');
    call<LabResponse>(query ? `lab?${query}` : 'lab')
      .then(setLab)
      .catch((e: unknown) => setError(errText(e)));
  }, []);
  useEffect(() => load(), [load]);
  const ready = !!lab;
  useEffect(() => {
    if (ready) appReady();
  }, [ready]);

  if (error)
    return (
      <div className="lab">
        <div className="note">{error}</div>
      </div>
    );
  if (!lab)
    return (
      <div className="lab">
        <div className="note">Opening the Lab…</div>
      </div>
    );
  return (
    <div className="lab">
      <div className="bug">
        <span className={lab.closed ? 'off' : 'on'}>{lab.closed ? 'Lab closed' : 'The Lab'}</span>
        <span className="grow" />
        <span className="channel clip">Stitchling TV</span>
      </div>
      {lab.lineup.length > 1 && tab !== 'shows' && tab !== 'review' && (
        <div className="chans" role="tablist" aria-label="Which show you are drawing for">
          {lab.lineup.map((l) => (
            <button key={l.id} role="tab" aria-selected={l.id === lab.def.id} className={`chan ${l.id === lab.def.id ? 'on' : ''}`} onClick={() => l.id !== lab.def.id && load(l.id)} aria-label={`Channel ${l.number}: ${l.title}`}>
              <b>{l.number}</b>
              <span className="t clip">{l.title}</span>
            </button>
          ))}
        </div>
      )}
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'draw'} className={tab === 'draw' ? 'on' : ''} onClick={() => setTab('draw')}>
          Draw
        </button>
        <button role="tab" aria-selected={tab === 'shows'} className={tab === 'shows' ? 'on' : ''} onClick={() => setTab('shows')}>
          Shows
        </button>
        {lab.isMod && (
          <button role="tab" aria-selected={tab === 'review'} className={tab === 'review' ? 'on' : ''} onClick={() => setTab('review')}>
            Review
          </button>
        )}
      </div>
      {tab === 'draw' && <Draw key={`${lab.def.id}:${lab.target?.slot ?? 'none'}:${lab.when}`} lab={lab} onSent={() => load(undefined, lab.when)} onWhen={(when) => load(undefined, when)} />}
      {tab === 'shows' && <Shows n={lab.n} onDraw={(show) => (load(show), setTab('draw'))} />}
      {tab === 'review' && lab.isMod && <Review n={lab.n} egg={lab.egg} />}
      {tab === 'review' && !lab.isMod && <div className="note">Moderators only.</div>}
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

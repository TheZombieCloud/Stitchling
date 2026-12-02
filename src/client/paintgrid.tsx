import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { colourOf, coloursOf, cssOf, hasPaint, hexOf, MAX_OWN_COLOURS, ownColours, PALETTE, PALETTE_NAMES, SWATCHES } from '../shared/art';
import { brushCells, colourAt, fillAt, indexFor, lineCells, PALETTE_HEX, paintCells, type Cell } from '../shared/paint';
import { ColourPicker } from './colourpicker';

/*
 * The paintable grid and its tools, for drawing a part in the Lab. Tools never touch cells
 * outside `mask`.
 */

export type Tool = 'brush' | 'eraser' | 'fill' | 'picker';
const TOOLS: { id: Tool; label: string; glyph: string }[] = [
  { id: 'brush', label: 'Brush', glyph: '✎' },
  { id: 'eraser', label: 'Eraser', glyph: '⌫' },
  { id: 'fill', label: 'Fill', glyph: '◧' },
  { id: 'picker', label: 'Pick', glyph: '⊙' },
];

export const Grid = ({
  w,
  h,
  mask,
  pixels,
  mirror,
  maxPx = 340,
  underlay,
  crop = false,
  onDown,
  onDrag,
  label,
}: {
  w: number;
  h: number;
  mask: readonly boolean[];
  pixels: string;
  mirror: boolean;
  maxPx?: number;
  /** Colours (0xRRGGBB, -1 for nothing) drawn dimly underneath: the creature, so you can see what you're painting onto. */
  underlay?: ArrayLike<number> | undefined;
  /** Show only the mask's bounding box, so a small part fills the drawing box. */
  crop?: boolean;
  onDown: (c: Cell) => void;
  onDrag: (c: Cell) => void;
  label: string;
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const down = useRef(false);
  const last = useRef(-1);
  const view = useMemo(() => {
    if (!crop) return { x0: 0, y0: 0, vw: w, vh: h };
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let i = 0; i < w * h; i++)
      if (mask[i]) {
        const x = i % w;
        const y = Math.floor(i / w);
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
    return x1 < 0 ? { x0: 0, y0: 0, vw: w, vh: h } : { x0, y0, vw: x1 - x0 + 1, vh: y1 - y0 + 1 };
  }, [crop, w, h, mask]);
  const { x0, y0, vw, vh } = view;
  const cell = Math.max(4, Math.floor(Math.min(maxPx, window.innerWidth - 56) / Math.max(vw, vh)));
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = vw * cell * dpr;
    c.height = vh * cell * dpr;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x];
    const colours = coloursOf(pixels);
    for (let i = 0; i < w * h; i++) {
      const gx = (i % w) - x0;
      const gy = Math.floor(i / w) - y0;
      if (gx < 0 || gy < 0 || gx >= vw || gy >= vh) continue;
      const x = gx * cell;
      const y = gy * cell;
      ctx.fillStyle = !mask[i] ? '#0d0a1c' : ((i % w) + Math.floor(i / w)) % 2 ? '#241d47' : '#29214f';
      ctx.fillRect(x, y, cell, cell);
      const u = underlay ? (underlay[i] ?? -1) : -1;
      if (u >= 0) {
        ctx.globalAlpha = mask[i] ? 0.55 : 0.22;
        ctx.fillStyle = cssOf(u);
        ctx.fillRect(x, y, cell, cell);
        ctx.globalAlpha = 1;
      }
      if (!mask[i]) continue;
      const v = colours[colourOf(pixels, i)];
      if (v !== undefined && v >= 0) {
        ctx.fillStyle = cssOf(v);
        ctx.fillRect(x, y, cell, cell);
      }
    }
    // the paintable shape, outlined
    ctx.strokeStyle = '#ffcf2e';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    for (let gy = y0; gy < y0 + vh; gy++)
      for (let gx = x0; gx < x0 + vw; gx++) {
        if (!inside(gx, gy)) continue;
        const x = (gx - x0) * cell;
        const y = (gy - y0) * cell;
        const seg = (x0: number, y0: number, x1: number, y1: number) => {
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
        };
        if (!inside(gx, gy - 1)) seg(x, y, x + cell, y);
        if (!inside(gx, gy + 1)) seg(x, y + cell, x + cell, y + cell);
        if (!inside(gx - 1, gy)) seg(x, y, x, y + cell);
        if (!inside(gx + 1, gy)) seg(x + cell, y, x + cell, y + cell);
      }
    ctx.stroke();
    const mx = (w / 2 - x0) * cell;
    if (mirror && mx > 0 && mx < vw * cell) {
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(mx, 0);
      ctx.lineTo(mx, vh * cell);
      ctx.stroke();
    }
  }, [w, h, x0, y0, vw, vh, cell, mask, pixels, mirror, underlay]);
  const cellOf = (e: PointerEvent): Cell | null => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = x0 + Math.floor(((e.clientX - r.left) / r.width) * vw);
    const y = y0 + Math.floor(((e.clientY - r.top) / r.height) * vh);
    return x >= 0 && y >= 0 && x < w && y < h ? { x, y } : null;
  };
  return (
    <canvas
      ref={ref}
      className="px"
      aria-label={label}
      style={{ width: vw * cell, height: vh * cell, touchAction: 'none' }}
      onPointerDown={(e) => {
        const c = cellOf(e);
        if (!c) return;
        down.current = true;
        last.current = c.y * w + c.x;
        e.currentTarget.setPointerCapture(e.pointerId);
        onDown(c);
      }}
      onPointerMove={(e) => {
        if (!down.current) return;
        const c = cellOf(e);
        if (!c || c.y * w + c.x === last.current) return;
        last.current = c.y * w + c.x;
        onDrag(c);
      }}
      onPointerUp={() => (down.current = false)}
      onPointerCancel={() => (down.current = false)}
    />
  );
};

/** Drawing state and tools for one grid: brush sizes, eraser, fill, picker, mirror, undo/redo. The colour in hand is 'rrggbb'. */
export const usePaint = (w: number, mask: readonly boolean[], initial: string) => {
  const [pixels, setPixels] = useState(initial);
  const [colour, setColour] = useState(PALETTE_HEX[1] ?? '000000');
  const [tool, setTool] = useState<Tool>('brush');
  const [size, setSize] = useState(1);
  const [mirror, setMirror] = useState(false);
  const [undo, setUndo] = useState<string[]>([]);
  const [redo, setRedo] = useState<string[]>([]);
  const lastCell = useRef<Cell | null>(null);
  // True when the colour in hand is new and the drawing has no room for another of its own.
  const full = tool !== 'eraser' && indexFor(pixels, colour) === null;

  const remember = useCallback((before: string) => {
    setUndo((u) => [...u.slice(-49), before]);
    setRedo([]);
  }, []);
  // Grids may be wider than tall; the paint helpers take the row width.
  const stroke = (from: Cell, to: Cell, p: string) => {
    const ink = tool === 'eraser' ? { pixels: p, index: 0 } : indexFor(p, colour);
    if (!ink) return p;
    const cells = lineCells(from, to).flatMap((c) => brushCells(w, c.x, c.y, size)).filter((c) => c.y * w + c.x < mask.length);
    return paintCells(ink.pixels, w, cells, ink.index, mask, mirror);
  };
  const flood = (at: Cell, p: string) => {
    const ink = indexFor(p, colour);
    return ink ? fillAt(ink.pixels, w, at, ink.index, mask, mirror) : p;
  };
  const onDown = (c: Cell) => {
    lastCell.current = c;
    if (tool === 'picker') {
      const picked = coloursOf(pixels)[colourAt(pixels, w, c)];
      if (picked !== undefined && picked >= 0) setColour(hexOf(picked));
      setTool('brush');
      return;
    }
    if (full) return;
    remember(pixels);
    setPixels((p) => (tool === 'fill' ? flood(c, p) : stroke(c, c, p)));
  };
  const onDrag = (c: Cell) => {
    if (tool !== 'brush' && tool !== 'eraser') return;
    const from = lastCell.current ?? c;
    lastCell.current = c;
    setPixels((p) => stroke(from, c, p));
  };
  const step = (back: boolean) => {
    const from = back ? undo : redo;
    const prev = from[from.length - 1];
    if (prev === undefined) return;
    (back ? setUndo : setRedo)(from.slice(0, -1));
    (back ? setRedo : setUndo)((s) => [...s, pixels]);
    setPixels(prev);
  };
  const reset = (to: string) => {
    remember(pixels);
    setPixels(to);
  };
  return { pixels, setPixels, colour, setColour, tool, setTool, size, setSize, mirror, setMirror, undo, redo, step, reset, onDown, onDrag, full, own: ownColours(pixels) };
};

export type Paint = ReturnType<typeof usePaint>;

/** The tools under the grid: colours first (the palette, and any colour by pad or hex code), then what to do with them. */
export const Toolbar = ({ paint, empty }: { paint: Paint; empty: string }) => {
  const [picking, setPicking] = useState(false);
  const inPalette = PALETTE_HEX.includes(paint.colour);
  const take = (hex: string) => {
    paint.setColour(hex);
    if (paint.tool === 'eraser' || paint.tool === 'picker') paint.setTool('brush');
  };
  return (
    <>
      <div className="palette" role="group" aria-label="Colours">
        <button
          className={`swatch any ${!inPalette && paint.tool !== 'eraser' ? 'on' : ''}`}
          aria-label="Any colour"
          aria-expanded={picking}
          title="Any colour"
          style={inPalette ? undefined : { background: `#${paint.colour}` }}
          onClick={() => setPicking((o) => !o)}
        >
          <span aria-hidden="true">#</span>
        </button>
        {SWATCHES.map((i) => (
          <button
            key={i}
            className={`swatch ${paint.colour === PALETTE_HEX[i] && paint.tool !== 'eraser' ? 'on' : ''}`}
            aria-label={PALETTE_NAMES[i]}
            aria-pressed={paint.colour === PALETTE_HEX[i]}
            title={PALETTE_NAMES[i]}
            style={{ background: PALETTE[i] ?? undefined }}
            onClick={() => take(PALETTE_HEX[i] ?? '000000')}
          />
        ))}
      </div>
      {picking && <ColourPicker value={paint.colour} own={paint.own} onChange={take} onClose={() => setPicking(false)} />}
      {paint.full && <div className="err">This drawing already has {MAX_OWN_COLOURS} colours of its own. Erase one to use a new one.</div>}
      <div className="tools" role="toolbar" aria-label="Drawing tools">
        {TOOLS.map((t) => (
          <button key={t.id} className={`tool ${paint.tool === t.id ? 'on' : ''}`} aria-pressed={paint.tool === t.id} onClick={() => paint.setTool(t.id)} title={t.label}>
            <span className="glyph" aria-hidden="true">
              {t.glyph}
            </span>
            {t.label}
          </button>
        ))}
      </div>
      <div className="tools">
        <span className="sizes" role="group" aria-label="Brush size">
          {[1, 2, 3].map((s) => (
            <button
              key={s}
              className={`tool size ${paint.size === s ? 'on' : ''}`}
              aria-pressed={paint.size === s}
              aria-label={`Brush size ${s}`}
              onClick={() => paint.setSize(s)}
              disabled={paint.tool === 'fill' || paint.tool === 'picker'}
            >
              <i style={{ width: 4 + s * 4, height: 4 + s * 4 }} />
            </button>
          ))}
        </span>
        <button className={`tool ${paint.mirror ? 'on' : ''}`} aria-pressed={paint.mirror} onClick={() => paint.setMirror((m) => !m)} title="Mirror">
          <span className="glyph" aria-hidden="true">
            ⇹
          </span>
          Mirror
        </button>
        <button className="tool" disabled={!paint.undo.length} onClick={() => paint.step(true)} aria-label="Undo">
          <span className="glyph" aria-hidden="true">
            ↶
          </span>
        </button>
        <button className="tool" disabled={!paint.redo.length} onClick={() => paint.step(false)} aria-label="Redo">
          <span className="glyph" aria-hidden="true">
            ↷
          </span>
        </button>
        <button className="tool" disabled={!hasPaint(paint.pixels)} onClick={() => paint.reset(empty)}>
          Clear
        </button>
      </div>
    </>
  );
};

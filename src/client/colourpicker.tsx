import { useEffect, useRef, useState, type PointerEvent } from 'react';

/*
 * Any colour: a pad for shade (left to right: washed out to vivid; top to bottom: light to
 * dark), a strip for hue, and a box to type or paste a hex code. Colours are 'rrggbb'.
 */

type Hsv = { h: number; s: number; v: number };

const toHex = ({ h, s, v }: Hsv): string => {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))))
      .toString(16)
      .padStart(2, '0');
  };
  return f(5) + f(3) + f(1);
};

const toHsv = (hex: string): Hsv => {
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
};

/** Pointer handlers that report where on the element (0 to 1, each way) a press or drag is. */
const usePad = (on: (x: number, y: number) => void) => {
  const down = useRef(false);
  const at = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    on(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)));
  };
  return {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      down.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      at(e);
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      if (down.current) at(e);
    },
    onPointerUp: () => (down.current = false),
    onPointerCancel: () => (down.current = false),
  };
};

export const ColourPicker = ({ value, own, onChange, onClose }: { value: string; own: string[]; onChange: (hex: string) => void; onClose: () => void }) => {
  const [hsv, setHsv] = useState<Hsv>(() => toHsv(value));
  const [text, setText] = useState(value);
  // The colour this picker last sent out; anything else arriving came from a swatch or the eyedropper.
  const sent = useRef(value);
  useEffect(() => {
    if (value === sent.current) return;
    sent.current = value;
    setHsv(toHsv(value));
    setText(value);
  }, [value]);

  const pick = (next: Hsv) => {
    const hex = toHex(next);
    sent.current = hex;
    setHsv(next);
    setText(hex);
    onChange(hex);
  };
  const typed = (raw: string) => {
    const t = raw.replace(/[^0-9a-fA-F]/g, '').slice(0, 6).toLowerCase();
    setText(t);
    if (t.length !== 6) return;
    sent.current = t;
    setHsv(toHsv(t));
    onChange(t);
  };
  const shade = usePad((x, y) => pick({ ...hsv, s: x, v: 1 - y }));
  const hue = usePad((x) => pick({ ...hsv, h: Math.min(359.9, x * 360) }));

  return (
    <div className="picker" role="group" aria-label="Pick any colour">
      <div className="shade" aria-label="Shade" style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))` }} {...shade}>
        <i style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: `#${toHex(hsv)}` }} />
      </div>
      <div className="hue" aria-label="Hue" {...hue}>
        <i style={{ left: `${(hsv.h / 360) * 100}%` }} />
      </div>
      <div className="hexrow">
        <span className="chip" style={{ background: `#${toHex(hsv)}` }} aria-hidden="true" />
        <label htmlFor="hex">Hex</label>
        <div className="hexbox">
          <span aria-hidden="true">#</span>
          <input id="hex" value={text} onChange={(e) => typed(e.target.value)} maxLength={7} spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off" aria-label="Hex colour code" />
        </div>
        <button className="btn ghost" onClick={onClose}>
          Done
        </button>
      </div>
      {own.length > 0 && (
        <div className="ownrow">
          <span className="soft small">In this drawing</span>
          {own.map((hex) => (
            <button key={hex} className={`mini ${hex === value ? 'on' : ''}`} style={{ background: `#${hex}` }} aria-label={`#${hex}`} title={`#${hex}`} onClick={() => typed(hex)} />
          ))}
        </div>
      )}
    </div>
  );
};

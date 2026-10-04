"use client";

// Phones-only rooms: every phone carries a small copy of the TV ("the room
// screen"). It's the real TV layout rendered in a fixed-size frame and scaled to
// fit, so every game works without a phone-specific results screen. Tap it to
// fill the phone sideways.

import { useEffect, useRef, useState } from "react";

const W = 1024;
const H = 640;
const HIDDEN_KEY = "cp.roomScreenHidden";

export function RoomScreen({ code, inline = true }: { code: string; inline?: boolean }) {
  const box = useRef<HTMLButtonElement>(null);
  const [width, setWidth] = useState(0);
  const [full, setFull] = useState(false);
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HIDDEN_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [viewport, setViewport] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [hidden]);

  useEffect(() => {
    const update = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);

  const toggleHidden = () => {
    const next = !hidden;
    setHidden(next);
    try {
      localStorage.setItem(HIDDEN_KEY, next ? "1" : "0");
    } catch {}
  };

  // Games that already draw their own board on the phone (golf, pool) only get a
  // button; an inline copy would push the controls over the board.
  if (!inline && !full)
    return (
      <button className="btn btn-ghost min-h-11 w-full text-base" onClick={() => setFull(true)}>
        📺 Watch the room screen
      </button>
    );

  if (hidden && inline)
    return (
      <button className="btn btn-ghost min-h-11 w-full text-base" onClick={toggleHidden}>
        📺 Show the room screen
      </button>
    );

  // Full screen: fill the phone sideways. In portrait we rotate the frame so
  // people just turn their phone.
  const portrait = viewport.h > viewport.w;
  const long = Math.max(viewport.w, viewport.h);
  const short = Math.min(viewport.w, viewport.h);
  const fullScale = Math.min(long / W, short / H);
  const inlineScale = width / W;

  const frame = (
    <iframe
      src={`/tv/${code}?screen`}
      title="Room screen"
      className="pointer-events-none block border-0"
      style={{ width: W, height: H, transformOrigin: "0 0", transform: `scale(${full ? fullScale : inlineScale})` }}
    />
  );

  return (
    <>
      {inline && !hidden && (
      <section className="flex flex-col gap-2" aria-label="Room screen">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-bold uppercase tracking-[0.18em] text-muted">📺 Room screen</span>
          <button className="text-sm font-semibold text-muted underline-offset-4 hover:underline" onClick={toggleHidden}>
            Hide
          </button>
        </div>
        <button
          ref={box}
          className="relative w-full overflow-hidden rounded-2xl border border-line bg-bg shadow-xl"
          style={{ height: (width * H) / W || undefined, aspectRatio: width ? undefined : `${W} / ${H}` }}
          onClick={() => setFull(true)}
          aria-label="Open the room screen full size"
        >
          {!full && width > 0 && frame}
          <span className="absolute right-2 bottom-2 rounded-full bg-black/70 px-3 py-1 text-xs font-bold text-white">
            ⤢ Tap to enlarge
          </span>
        </button>
      </section>
      )}
      {full && (
        <div className="fixed inset-0 z-[60] overflow-hidden bg-black" role="dialog" aria-modal="true" aria-label="Room screen">
          <div
            className="absolute top-1/2 left-1/2"
            style={{
              width: W * fullScale,
              height: H * fullScale,
              transform: `translate(-50%, -50%) ${portrait ? "rotate(90deg)" : ""}`,
            }}
          >
            {frame}
          </div>
          <button
            className="absolute top-3 right-3 z-10 rounded-full bg-white/90 px-4 py-2 font-bold text-black shadow-xl"
            onClick={() => setFull(false)}
          >
            ✕ Close
          </button>
        </div>
      )}
    </>
  );
}

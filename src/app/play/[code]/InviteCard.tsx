"use client";

import { useEffect, useRef, useState } from "react";
import { QR } from "@/components/ui";
import { spectatorPath, spectatorUrl } from "@/lib/client/spectator";

/** Shareable invite link, code, QR code, and optional read-only second-screen spectator link. */
export function Invite({
  code,
  compact = false,
  spectatorToken = null,
}: {
  code: string;
  compact?: boolean;
  spectatorToken?: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const [bigScreenCopied, setBigScreenCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bigScreenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const host = typeof window !== "undefined" ? window.location.host : "";
  const url = origin ? `${origin}/play/${code}` : "";
  const bigScreenPath = spectatorToken ? spectatorPath(code, spectatorToken) : null;
  const bigScreenUrl = origin && spectatorToken ? spectatorUrl(origin, code, spectatorToken) : "";

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (bigScreenTimerRef.current) clearTimeout(bigScreenTimerRef.current);
    };
  }, []);

  const share = async () => {
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({ title: "Join my Couch Party", text: `Join my game with code ${code}`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const shareBigScreen = async () => {
    if (!bigScreenUrl) return;
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({
          title: "Couch Party big screen",
          text: `Open the big screen for room ${code} (view-only)`,
          url: bigScreenUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(bigScreenUrl);
      setBigScreenCopied(true);
      if (bigScreenTimerRef.current) clearTimeout(bigScreenTimerRef.current);
      bigScreenTimerRef.current = setTimeout(() => setBigScreenCopied(false), 2000);
    } catch {}
  };

  const bigScreenRow = bigScreenPath ? (
    <div className="flex w-full items-center gap-2">
      <button
        type="button"
        className="btn min-h-11 flex-1 px-3 py-2 text-sm"
        onClick={() => void shareBigScreen()}
      >
        {bigScreenCopied ? "✓ Big-screen link copied" : "📺 Open big screen on another device"}
      </button>
      <a
        href={bigScreenPath}
        target="_blank"
        rel="noopener noreferrer"
        className="btn btn-ghost min-h-11 shrink-0 px-3 py-2 text-sm"
        aria-label="Open big screen in new tab"
      >
        Open ↗
      </a>
    </div>
  ) : null;

  if (compact) {
    return (
      <section className="panel flex flex-col gap-3 p-3" aria-label="Invite friends">
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn btn-primary min-h-11 flex-1 px-3 py-2 text-sm"
            onClick={() => void share()}
          >
            {copied ? "✓ Link copied" : `📤 Share invite link (${code})`}
          </button>
          <button
            type="button"
            className="btn min-h-11 shrink-0 px-3 py-2 text-sm"
            aria-expanded={showQr}
            onClick={() => setShowQr((v) => !v)}
          >
            {showQr ? "Hide QR" : "QR code"}
          </button>
        </div>
        {bigScreenRow}
        {showQr && (
          <div className="flex flex-col items-center gap-2 pt-1 text-center">
            <div className="rounded-2xl bg-white p-2">
              <QR value={url} size={168} />
            </div>
            <p className="text-xs text-muted">
              Scan or enter <span className="font-display font-bold tracking-widest text-ink">{code}</span>
              {host ? ` at ${host}` : ""}
            </p>
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="panel flex flex-col items-center gap-4 p-5 text-center" aria-label="Invite friends">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-muted">Invite friends</p>
      <div className="rounded-2xl bg-white p-2">
        <QR value={url} size={168} />
      </div>
      <div>
        <p className="text-sm text-muted">or enter this code at {host}</p>
        <p className="font-display text-5xl font-extrabold tracking-[0.25em]">{code}</p>
      </div>
      <button type="button" className="btn btn-primary w-full" onClick={() => void share()}>
        {copied ? "✓ Link copied" : "📤 Share invite link"}
      </button>
      {bigScreenRow}
    </section>
  );
}

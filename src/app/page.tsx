"use client";

// Zero-touch hosting: open the site on the TV and a room appears with its QR
// code. Reloading resumes the same room. Phones are sent to /join instead.

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/ui";
import { displays, houseKey, lastDisplay } from "@/lib/client/storage";

const RETRY_MS = 5000;

function isPhone() {
  return window.matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 820;
}

async function resumable(): Promise<string | null> {
  const code = lastDisplay.get();
  const token = code ? displays.get(code) : null;
  if (!code || !token) return null;
  try {
    const res = await fetch(`/api/rooms/${code}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
    return res.ok ? code : null;
  } catch {
    return null;
  }
}

export default function Home() {
  const router = useRouter();
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (isPhone()) {
      router.replace("/join");
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const start = async () => {
      const existing = await resumable();
      if (cancelled) return;
      if (existing) {
        router.replace(`/tv/${existing}`);
        return;
      }
      try {
        const res = await fetch("/api/rooms", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ houseKey: houseKey() }),
        });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error);
        if (cancelled) return;
        displays.set(body.code, body.displayToken);
        lastDisplay.set(body.code);
        router.replace(`/tv/${body.code}`);
      } catch (e) {
        if (cancelled) return;
        // Keep trying on our own: nobody should have to touch the TV.
        setProblem(e instanceof Error && e.message ? e.message : "Can't reach the server.");
        timer = setTimeout(start, RETRY_MS);
      }
    };
    void start();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [router]);

  return (
    <main className="stage stage-blobs flex min-h-dvh flex-col items-center justify-center px-6 text-center">
      <div className="anim-float">
        <Logo animate className="block text-8xl md:text-[10rem]" />
      </div>
      <p className="mt-6 text-2xl text-muted">
        {problem ? (
          <>
            {problem} <span className="waiting-dots">Retrying</span>
          </>
        ) : (
          <span className="waiting-dots">Setting up your room</span>
        )}
      </p>
      <p className="mt-16 text-sm text-muted/70">
        On a phone? Go to <span className="font-semibold">/join</span> and enter the code from the big screen.
      </p>
    </main>
  );
}

"use client";

// Creates (or resumes) a room and sends this screen to its QR lobby, retrying
// on its own so nobody has to touch the TV.

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/ui";
import { forgetTv } from "@/lib/client/device";
import { displays, houseKey, lastDisplay } from "@/lib/client/storage";

const RETRY_MS = 5000;

type ResumeResult =
  | { status: "resume"; code: string }
  | { status: "none" }
  | { status: "retry"; message: string };

async function resumable(): Promise<ResumeResult> {
  const code = lastDisplay.get();
  const token = code ? displays.get(code) : null;
  if (!code || !token) return { status: "none" };
  try {
    const res = await fetch(`/api/rooms/${code}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
    if (res.ok) return { status: "resume", code };
    if (res.status === 404 || res.status === 401 || res.status === 403) return { status: "none" };
    return { status: "retry", message: "Can't reach the server." };
  } catch {
    return { status: "retry", message: "Can't reach the server." };
  }
}

export function AutoHost() {
  const router = useRouter();
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const start = async () => {
      const existing = await resumable();
      if (cancelled) return;
      if (existing.status === "resume") {
        router.replace(`/tv/${existing.code}`);
        return;
      }
      if (existing.status === "retry") {
        setProblem(existing.message);
        timer = setTimeout(start, RETRY_MS);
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
        <Logo text="Couch Party" animate className="block text-8xl md:text-[10rem]" />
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
      <button
        type="button"
        className="btn btn-ghost mt-8 min-h-0 px-4 py-2 text-sm text-muted"
        onClick={() => {
          forgetTv();
          router.push("/join");
        }}
      >
        📱 Join a game instead
      </button>
    </main>
  );
}

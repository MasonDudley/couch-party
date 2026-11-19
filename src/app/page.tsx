// Server-rendered landing page: zero blank flash on phones or laptops, shows
// all three play setups and previews all 20 games before starting or joining.
// Smart TVs and devices that previously hosted auto-launch the TV lobby.

import Link from "next/link";
import { GAMES } from "@/games/catalog";
import { GameCatalogPreview, LandingShell } from "@/components/Landing";

const SETUPS = [
  {
    icon: "📺",
    title: "Living-room TV",
    accent: "border-accent/50",
    body: "Open Couch Party on a TV, tablet, or laptop. Everyone scans the QR code and uses their phone as a private controller.",
  },
  {
    icon: "📱",
    title: "Phones-only",
    accent: "border-side-b/50",
    body: "Out to dinner or no TV handy? Start a room right on your phone — every player gets both their controller and the shared room screen.",
  },
  {
    icon: "🌍",
    title: "Remote with friends",
    accent: "border-good/50",
    body: "Send an invite link over text or Discord. Play from anywhere, and optionally open a shared screen on a laptop or TV.",
  },
] as const;

export default function Home() {
  return (
    <LandingShell>
      <section aria-labelledby="setups-heading" className="flex flex-col gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-side-b">Three ways to play</p>
          <h2 id="setups-heading" className="font-display text-3xl font-extrabold sm:text-4xl">
            Works wherever your group is
          </h2>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {SETUPS.map((setup) => (
            <div key={setup.title} className={`panel flex flex-col gap-2 p-5 ${setup.accent}`}>
              <div className="flex items-center gap-2.5">
                <span className="text-2xl" aria-hidden>
                  {setup.icon}
                </span>
                <h3 className="font-display text-xl font-extrabold">{setup.title}</h3>
              </div>
              <p className="text-sm leading-relaxed text-muted">{setup.body}</p>
            </div>
          ))}
        </div>
      </section>

      <GameCatalogPreview games={GAMES} />

      <footer className="panel flex flex-col items-center justify-between gap-4 p-6 text-center sm:flex-row sm:text-left">
        <div>
          <h2 className="font-display text-2xl font-extrabold">Already have a room code?</h2>
          <p className="text-sm text-muted">Jump straight into the join screen, or manage your saved house deck.</p>
        </div>
        <div className="flex flex-wrap justify-center gap-3">
          <Link className="btn btn-primary" href="/join">
            Go to Join screen
          </Link>
          <Link className="btn btn-ghost" href="/deck">
            🗃️ House deck
          </Link>
        </div>
      </footer>
    </LandingShell>
  );
}

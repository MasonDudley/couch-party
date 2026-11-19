"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { houseKey, readHouseKey, setHouseKey, useStored } from "@/lib/client/storage";
import { HouseDeckList } from "@/components/HouseDeck";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Logo, QR } from "@/components/ui";

/**
 * Standalone house deck manager for this device's deck. During a game, the host
 * manages the TV's deck from their phone instead (see HostLobby).
 */
export default function DeckPage() {
  const key = useStored(readHouseKey);
  const [share, setShare] = useState(false);
  const [pendingKey, setPendingKey] = useState<string | null>(null);

  // Adopt a deck shared via link, or create this device's key on first visit.
  useEffect(() => {
    const fromLink = new URLSearchParams(window.location.hash.slice(1)).get("key");
    if (fromLink) {
      history.replaceState(null, "", "/deck");
      if (fromLink !== readHouseKey()) {
        queueMicrotask(() => setPendingKey(fromLink));
        return;
      }
    }
    houseKey();
  }, []);

  const shareUrl = key ? `${window.location.origin}/deck#key=${key}` : "";

  return (
    <main className="stage min-h-dvh px-5 py-8">
      <div className="mx-auto flex max-w-3xl flex-col gap-6">
        <header className="flex items-center gap-4">
          <Link href="/join" aria-label="Home">
            <Logo className="text-4xl" />
          </Link>
          <h1 className="font-display text-3xl font-bold">House deck</h1>
          <button className="btn ml-auto" onClick={() => setShare(!share)}>
            {share ? "Hide link" : "📱 Manage on phone"}
          </button>
        </header>
        <p className="text-muted">
          Cards your group voted to keep. This deck belongs to this device. Rooms created here can play from it.
        </p>
        {share && (
          <div className="panel flex flex-col items-center gap-3 p-6 text-center">
            <QR value={shareUrl} size={220} />
            <p className="text-sm text-muted">
              Anyone with this link can edit this house deck. Only share it with people you trust.
            </p>
          </div>
        )}
        {key && <HouseDeckList endpoint="/api/house" token={key} />}
      </div>
      <ConfirmDialog
        dialog={
          pendingKey
            ? {
                kind: "confirm",
                title: "Switch house deck?",
                message: "Use the shared house deck on this device? This device will switch to that deck.",
                onConfirm: () => {
                  setHouseKey(pendingKey);
                },
                onCancel: () => {
                  houseKey();
                },
              }
            : null
        }
        onClose={() => setPendingKey(null)}
      />
    </main>
  );
}

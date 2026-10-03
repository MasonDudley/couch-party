"use client";

// Open the site on a TV and a room appears with its QR code. Phones and tablets
// are sent to /join (which has a "This is the TV" button in case we guess wrong).

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AutoHost } from "@/components/AutoHost";
import { shouldJoin } from "@/lib/client/device";

export default function Home() {
  const router = useRouter();
  const [host, setHost] = useState(false);
  useEffect(() => {
    if (shouldJoin()) router.replace("/join");
    else queueMicrotask(() => setHost(true));
  }, [router]);
  return host ? <AutoHost /> : <main className="stage min-h-dvh" />;
}

"use client";

// debate-party.vercel.app/tv always hosts, whatever the browser claims to be,
// and remembers this device as the TV for next time.

import { useEffect } from "react";
import { AutoHost } from "@/components/AutoHost";
import { rememberTv } from "@/lib/client/device";

export default function TvHome() {
  useEffect(() => rememberTv(), []);
  return <AutoHost />;
}

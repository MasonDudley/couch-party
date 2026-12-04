"use client";

import { useEffect } from "react";
import { AutoHost } from "@/components/AutoHost";
import { rememberTv } from "@/lib/client/device";

export default function TvHome() {
  useEffect(() => rememberTv(), []);
  return <AutoHost />;
}

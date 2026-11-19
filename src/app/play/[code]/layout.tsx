import type { Metadata } from "next";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  const title = clean ? `Join room ${clean} · Couch Party` : "Join a room · Couch Party";
  const description = clean
    ? `Tap to join Couch Party room ${clean} on your phone — play together on TV, phones-only, or remote.`
    : "Tap to join Couch Party on your phone — 20 party games for TV, phones-only, or remote play.";

  return {
    title,
    description,
    openGraph: {
      type: "website",
      siteName: "Couch Party",
      title,
      description,
      images: [
        {
          url: "/og-image.png",
          width: 1200,
          height: 630,
          alt: "Couch Party — 20 party games for living-room TV, phones-only, and remote play",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/og-image.png"],
    },
  };
}

export default function PlayRoomLayout({ children }: { children: React.ReactNode }) {
  return children;
}

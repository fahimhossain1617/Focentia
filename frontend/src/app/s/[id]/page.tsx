import type { Metadata } from "next";
import SharedStudyNoteViewer from "../../../features/study-pages/SharedStudyNoteViewer";
import { buildPublicMetadata } from "../../../lib/siteMetadata";

export function generateStaticParams() {
  return [{ id: "_" }];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const safeId = /^[A-Za-z0-9_-]{1,64}$/.test(id || "") ? id : "_";
  // Generic E2EE metadata: NEVER reads note title, content, or fragment key on the server
  return buildPublicMetadata({
    title: "A note was shared with you on Focentia",
    description:
      "Open this link to view the note. Private and end-to-end encrypted.",
    path: `/s/${safeId}`,
    absoluteTitle: true,
    index: false,
    follow: false,
  });
}

export default async function SharedStudyNotePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <SharedStudyNoteViewer routeId={id} />;
}

import SharedStudyNoteViewer from "../../../features/study-pages/SharedStudyNoteViewer";

export function generateStaticParams() {
  return [{ id: "_" }];
}

export default async function SharedStudyNotePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <SharedStudyNoteViewer routeId={id} />;
}

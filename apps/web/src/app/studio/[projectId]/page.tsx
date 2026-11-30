import { StudioLoader } from "@/features/studio/StudioLoader";

export default async function Page({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <StudioLoader key={projectId} projectId={projectId} />;
}

import { NewRoomPage } from "@/features/projects/NewRoomPage";

export default async function Page({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { from } = await searchParams;
  return <NewRoomPage fromPhotos={from === "photos"} />;
}

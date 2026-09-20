import { ChatThread } from "@/components/chat/chat-thread";

export const dynamic = "force-dynamic";

export const metadata = { title: "Messages · NOWWW" };

export default async function ChatThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ChatThread conversationId={id} />;
}

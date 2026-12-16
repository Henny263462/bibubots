"use client";

import { useParams } from "next/navigation";
import { ChatView } from "@/components/chat/chat-view";

export function Conversation() {
  const params = useParams<{ conversationId: string }>();
  const id = decodeURIComponent(params.conversationId);
  return <ChatView key={id} conversationId={id} />;
}

import { Suspense } from "react";
import { Conversation } from "./conversation";

// The chat is rendered on the client from the live store; the route param is
// read client-side, so it sits behind its own Suspense boundary to keep the
// segment's static shell instant.
export default function ConversationPage() {
  return (
    <Suspense fallback={null}>
      <Conversation />
    </Suspense>
  );
}

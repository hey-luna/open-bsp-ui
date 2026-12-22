import {
  type ConversationRow,
  type MessageRow,
  supabase,
} from "@/supabase/client";
import useBoundStore from "@/stores/useBoundStore";
import { useEffect } from "react";
import { fetchConversationsByIds } from "@/utils/latestConversations";

export const useRealtimeSubscription = () => {
  const activeOrgId = useBoundStore((state) => state.ui.activeOrgId);

  const pushConversations = useBoundStore(
    (state) => state.chat.pushConversations,
  );
  const pushMessages = useBoundStore((state) => state.chat.pushMessages);

  useEffect(() => {
    if (!activeOrgId) return;

    // Conversations outside the loaded list that just got a new message.
    // Collected briefly so a burst of messages costs one query.
    const unknownIds = new Set<string>();
    let timer: number | undefined;

    const loadUnknownConversations = async () => {
      timer = undefined;
      const { conversations } = useBoundStore.getState().chat;
      const ids = [...unknownIds].filter((id) => !conversations.has(id));
      unknownIds.clear();
      try {
        pushConversations(await fetchConversationsByIds(activeOrgId, ids));
      } catch (err) {
        console.error(err);
      }
    };

    const filter = `organization_id=eq.${activeOrgId}`;

    const channel = supabase
      .channel("rialtaim")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "conversations",
          filter,
        },
        (payload) => {
          // TODO: https://github.com/supabase/supabase/issues/32817
          if (payload.table !== "conversations") return;

          const conversation = payload.new as ConversationRow;

          pushConversations([conversation]);
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "messages",
          filter,
        },
        (payload) => {
          // TODO: https://github.com/supabase/supabase/issues/32817
          if (payload.table !== "messages") return;

          const message = payload.new as MessageRow;

          if (
            !useBoundStore
              .getState()
              .chat.conversations.has(message.conversation_id)
          ) {
            // Status updates of chats that are not loaded are irrelevant here.
            if (payload.eventType !== "INSERT") return;
            unknownIds.add(message.conversation_id);
            timer ??= window.setTimeout(loadUnknownConversations, 1000);
          }

          pushMessages([message]);

          //updateMessagesCache([message]);
        },
      );

    channel.subscribe();

    // Cleanup subscription on unmount
    return () => {
      window.clearTimeout(timer);
      channel.unsubscribe();
    };
  }, [activeOrgId]);
};

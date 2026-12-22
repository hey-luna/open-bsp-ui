import { supabase } from "@/supabase/client";
import useBoundStore from "@/stores/useBoundStore";
import { useEffect } from "react";
import { loadLatestConversations } from "@/utils/latestConversations";

/** Ignore quick tab switches: realtime covers them. */
const MIN_HIDDEN_MS = 30_000;
const MISSED_MESSAGES_LIMIT = 200;

/** Messages the open chat may have missed while the tab was hidden. */
async function loadMissedMessages(conversationId: string, since: Date) {
  const { data } = await supabase
    .from("messages")
    .select()
    .eq("conversation_id", conversationId)
    .gt("updated_at", since.toISOString())
    .order("timestamp", { ascending: false })
    .limit(MISSED_MESSAGES_LIMIT)
    .throwOnError();

  useBoundStore.getState().chat.pushMessages(data);
}

export const useInitialDataFetch = () => {
  const activeOrgId = useBoundStore((state) => state.ui.activeOrgId);

  useEffect(() => {
    if (!activeOrgId) return;

    loadLatestConversations(activeOrgId).catch(console.error);

    let hiddenAt: Date | null =
      document.visibilityState === "hidden" ? new Date() : null;

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = new Date();
        return;
      }

      const since = hiddenAt;
      hiddenAt = null;
      if (!since || Date.now() - since.getTime() < MIN_HIDDEN_MS) return;

      loadLatestConversations(activeOrgId).catch(console.error);

      const { activeConvId } = useBoundStore.getState().ui;
      if (activeConvId) {
        loadMissedMessages(activeConvId, since).catch(console.error);
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, [activeOrgId]);
};

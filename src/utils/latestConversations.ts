import { supabase } from "@/supabase/client";
import type { ConversationRow, MessageRow } from "@/supabase/client";
import useBoundStore from "@/stores/useBoundStore";

/** How many conversations the inbox shows when nothing is being searched. */
export const LATEST_CONVERSATIONS_LIMIT = 20;

/**
 * Newest messages to read in order to find the latest conversations. The second
 * size is only used when a few busy chats fill the first page.
 */
const MESSAGE_WINDOWS = [100, 500];

export async function fetchConversationsByIds(
  organizationId: string,
  ids: string[],
): Promise<ConversationRow[]> {
  if (!ids.length) return [];
  const { data } = await supabase
    .from("conversations")
    .select()
    .eq("organization_id", organizationId)
    .in("id", ids)
    .throwOnError();
  return data;
}

/**
 * Load the most recently active conversations with their previews.
 *
 * Reads a small, fixed number of the newest messages by index instead of
 * scanning every conversation, so the cost does not grow with the inbox.
 */
export async function loadLatestConversations(
  organizationId: string,
): Promise<void> {
  let messages: MessageRow[] = [];
  let ids: string[] = [];

  for (const limit of MESSAGE_WINDOWS) {
    const { data } = await supabase
      .from("messages")
      .select()
      .eq("organization_id", organizationId)
      .lte("timestamp", new Date().toISOString()) // skip scheduled messages
      .order("timestamp", { ascending: false })
      .limit(limit)
      .throwOnError();

    messages = data;
    ids = [...new Set(data.map((m) => m.conversation_id))];
    if (ids.length >= LATEST_CONVERSATIONS_LIMIT || data.length < limit) break;
  }

  const latestIds = new Set(ids.slice(0, LATEST_CONVERSATIONS_LIMIT));
  const conversations = await fetchConversationsByIds(organizationId, [
    ...latestIds,
  ]);

  // The user may have switched organization while this was loading.
  if (useBoundStore.getState().ui.activeOrgId !== organizationId) return;

  const { pushConversations, pushMessages } = useBoundStore.getState().chat;
  pushConversations(conversations);
  pushMessages(messages.filter((m) => latestIds.has(m.conversation_id)));
}

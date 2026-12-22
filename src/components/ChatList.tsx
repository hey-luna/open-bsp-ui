import { useMemo } from "react";
import useBoundStore from "@/stores/useBoundStore";
import ChatListItem from "./ChatListItem";
import { type ConversationRow, type MessageRow } from "@/supabase/client";
import { timestampDescending } from "@/stores/chatSlice";
import { isArchived } from "@/stores/uiSlice";
import { useTranslation } from "@/hooks/useTranslation";
import { useConversationSearch } from "@/hooks/useConversationSearch";
import {
  lookupConversationContact,
  useConversationContactIndex,
} from "@/hooks/useConversationContactIndex";
import { conversationMatchesSearch } from "@/utils/conversationSearch";
import { LATEST_CONVERSATIONS_LIMIT } from "@/utils/latestConversations";

export type ConvMetadata = {
  convId: string;
  conv: ConversationRow;
  alias?: string;
  mostRecentMsg?: MessageRow;
};

function pinnedAscending(a: ConversationRow, b: ConversationRow) {
  const aPin = a.extra?.pinned;
  const bPin = b.extra?.pinned;

  if (!aPin && !bPin) {
    return 0;
  }

  if (aPin && bPin) {
    return +new Date(aPin) > +new Date(bPin) ? 1 : -1;
  }

  return aPin && !bPin ? -1 : 1;
}

/**
 * The latest conversations, or the ones matching the search. Older chats are
 * only loaded by searching for them (see useConversationSearch).
 */
const ChatList = () => {
  const { translate: t } = useTranslation();
  const activeOrgId = useBoundStore((state) => state.ui.activeOrgId);
  const conversations = useBoundStore((state) => state.chat.conversations);
  const messages = useBoundStore((state) => state.chat.messages);
  const searchPattern = useBoundStore((state) => state.ui.searchPattern);
  const setSearchPattern = useBoundStore((state) => state.ui.setSearchPattern);
  const conversationAliases = useBoundStore(
    (state) => state.ui.conversationAliases,
  );
  const isSearching = Boolean(searchPattern.trim());

  useConversationSearch(searchPattern);
  const contactIndex = useConversationContactIndex(
    activeOrgId,
    conversations,
    isSearching,
  );

  const itemIds = useMemo(() => {
    let items: ConvMetadata[] = [...conversations]
      .map(([convId, conv]) => ({
        convId,
        conv,
        alias: conversationAliases?.[convId],
        mostRecentMsg: messages.get(convId)?.values().next().value,
      }))
      .filter(
        (a) =>
          a.conv.organization_id === activeOrgId &&
          a.mostRecentMsg &&
          !isArchived(a.conv, a.mostRecentMsg),
      );

    if (isSearching) {
      items = items.filter((item) => {
        const info = lookupConversationContact(contactIndex, item.conv);
        return conversationMatchesSearch(
          {
            alias: item.alias,
            name: item.conv.name,
            contactName: info?.name,
            extraName: info?.extraName,
            username: info?.username,
            contactAddress: item.conv.contact_address,
            groupAddress: item.conv.group_address,
          },
          searchPattern,
        );
      });
    }

    items.sort((a, b) => timestampDescending(a.mostRecentMsg, b.mostRecentMsg));
    if (!isSearching) items = items.slice(0, LATEST_CONVERSATIONS_LIMIT);

    // Stable sort: pinned chats first, the rest stay newest first.
    return items
      .sort((a, b) => pinnedAscending(a.conv, b.conv))
      .map((a) => a.convId);
  }, [
    activeOrgId,
    contactIndex,
    conversationAliases,
    conversations,
    isSearching,
    messages,
    searchPattern,
  ]);

  return (
    <div className="flex-1 min-h-0 w-full overflow-y-auto [overflow-anchor:none] [scrollbar-gutter:stable] pt-[10px] px-[10px]">
      {itemIds.length ? (
        <div className="flex flex-col gap-[4px]">
          {itemIds.map((key) => (
            <ChatListItem key={key} itemId={key} />
          ))}
        </div>
      ) : (
        <div className="h-full flex items-center justify-center flex-col text-foreground text-[15px] mt-[-24px]">
          {t("Nada por aquí")}
          {searchPattern && (
            <button
              className="text-[13px] text-primary"
              onClick={() => setSearchPattern("")}
            >
              {t("remover filtros...")}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default ChatList;

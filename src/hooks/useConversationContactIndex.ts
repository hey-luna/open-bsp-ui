import { useMemo } from "react";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { supabase } from "@/supabase/client";
import type { ContactAddressExtra, ConversationRow } from "@/supabase/client";
import { queryKeys } from "@/queries/queryKeys";

export type ConversationContactInfo = {
  name?: string;
  extraName?: string;
  username?: string;
};

function mergeInfo(
  into: Map<string, ConversationContactInfo>,
  key: string,
  info: ConversationContactInfo,
) {
  if (!key) return;
  const prev = into.get(key);
  into.set(key, {
    name: info.name || prev?.name,
    extraName: info.extraName || prev?.extraName,
    username: info.username || prev?.username,
  });
}

function infoFromExtra(
  extra: ContactAddressExtra | null | undefined,
): ConversationContactInfo {
  return {
    extraName: extra?.name,
    username: extra && "username" in extra ? extra.username : undefined,
  };
}

type AddressRow = {
  address: string;
  service: string;
  extra: ContactAddressExtra | null;
  contact: { name: string | null } | null;
};

function addAddressRow(
  into: Map<string, ConversationContactInfo>,
  row: AddressRow,
) {
  const info: ConversationContactInfo = {
    name: row.contact?.name || undefined,
    ...infoFromExtra(row.extra),
  };
  mergeInfo(into, row.address, info);
  mergeInfo(into, `${row.service}:${row.address}`, info);
}

const PAGE = 200;
const FRESH_MS = 60_000;

/**
 * Recent lookups by `orgId:address`, also those still running. The address list
 * changes with every new conversation, and only the new addresses need a read.
 */
const lookups = new Map<string, { at: number; page: Promise<AddressRow[]> }>();

async function fetchPage(orgId: string, addresses: string[]) {
  const { data } = await supabase
    .from("contacts_addresses")
    .select("address, service, extra, contact:contacts(name)")
    .eq("organization_id", orgId)
    .in("address", addresses)
    .throwOnError();
  return (data ?? []) as AddressRow[];
}

async function fetchAddressRows(orgId: string, addresses: string[]) {
  const now = Date.now();
  const key = (address: string) => `${orgId}:${address}`;
  const missing = addresses.filter((address) => {
    const known = lookups.get(key(address));
    return !known || now - known.at > FRESH_MS;
  });

  for (let i = 0; i < missing.length; i += PAGE) {
    const chunk = missing.slice(i, i + PAGE);
    const entry = { at: now, page: fetchPage(orgId, chunk) };
    for (const address of chunk) lookups.set(key(address), entry);
    entry.page.catch(() => {
      for (const address of chunk) {
        if (lookups.get(key(address)) === entry) lookups.delete(key(address));
      }
    });
  }

  const pages = new Set(addresses.map((a) => lookups.get(key(a))!.page));
  const wanted = new Set(addresses);
  return (await Promise.all(pages))
    .flat()
    .filter((row) => wanted.has(row.address));
}

/**
 * Names as shown in the chat list: contact name / WhatsApp-IG display name /
 * username, keyed by address and by `service:address`.
 */
export function useConversationContactIndex(
  orgId: string | null,
  conversations: Map<string, ConversationRow>,
  enabled: boolean,
) {
  const queryClient = useQueryClient();

  const addresses = useMemo(() => {
    const unique = new Set<string>();
    for (const conv of conversations.values()) {
      if (orgId && conv.organization_id !== orgId) continue;
      if (conv.contact_address) unique.add(conv.contact_address);
    }
    return [...unique].sort();
  }, [conversations, orgId]);

  const { data: fetched } = useQuery({
    queryKey: queryKeys.contacts.conversationSearchIndex(orgId, addresses),
    queryFn: () => fetchAddressRows(orgId!, addresses),
    enabled: enabled && !!orgId && addresses.length > 0,
    staleTime: FRESH_MS,
    // Keep the names on screen while a new conversation is looked up.
    placeholderData: keepPreviousData,
  });

  return useMemo(() => {
    const map = new Map<string, ConversationContactInfo>();

    for (const conv of conversations.values()) {
      if (!conv.contact_address) continue;
      const cached = queryClient.getQueryData(
        queryKeys.contacts.byAddress(orgId, conv.service, conv.contact_address),
      ) as
        | {
            data?: {
              extra?: ContactAddressExtra | null;
              contact?: { name?: string | null };
            };
          }
        | { name?: string | null }
        | undefined;

      if (cached && "name" in cached && cached.name) {
        mergeInfo(map, conv.contact_address, { name: cached.name });
        mergeInfo(map, `${conv.service}:${conv.contact_address}`, {
          name: cached.name,
        });
      } else if (cached && "data" in cached) {
        const row = cached.data;
        addAddressRow(map, {
          address: conv.contact_address,
          service: conv.service,
          extra: row?.extra ?? null,
          contact: row?.contact ? { name: row.contact.name ?? null } : null,
        });
      }
    }

    for (const row of fetched ?? []) addAddressRow(map, row);

    return map;
  }, [conversations, fetched, orgId, queryClient]);
}

export function lookupConversationContact(
  index: Map<string, ConversationContactInfo>,
  conv: ConversationRow,
): ConversationContactInfo | undefined {
  if (!conv.contact_address) return undefined;
  return (
    index.get(`${conv.service}:${conv.contact_address}`) ||
    index.get(conv.contact_address)
  );
}

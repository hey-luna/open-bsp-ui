import { formatPhoneNumber, isIncludedIn } from "@/utils/FormatUtils";

export type ConversationSearchFields = {
  alias?: string;
  name?: string | null;
  contactName?: string;
  extraName?: string;
  username?: string;
  contactAddress?: string | null;
  groupAddress?: string | null;
};

export function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

/**
 * Digits to look for in a stored (international) number. Drops leading zeros so
 * a locally written number matches: 054-795 finds 97254795....
 */
export function phoneSearchDigits(query: string): string {
  return digitsOnly(query).replace(/^0+/, "");
}

/** The query is a (partial) phone number rather than a name. */
export function isPhoneQuery(query: string): boolean {
  return /^[\d\s()+.-]+$/.test(query) && /\d/.test(query);
}

/** Fewest digits that are worth a phone search. */
export const MIN_PHONE_DIGITS = 3;

/** Strip PostgREST `or`/`ilike` metacharacters so the pattern is literal. */
export function sanitizeIlikeTerm(value: string): string {
  return value
    .replace(/[%_,.()\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Match a conversation the way the list shows it: nickname, contact/chat name,
 * username, and phone (raw, formatted, or a digit substring).
 */
export function conversationMatchesSearch(
  fields: ConversationSearchFields,
  query: string,
): boolean {
  const q = query.trim();
  if (!q) return true;

  const nameFields = [
    fields.alias,
    fields.name,
    fields.contactName,
    fields.extraName,
    fields.username,
    fields.groupAddress,
  ];
  if (nameFields.some((field) => field && isIncludedIn(q, field))) {
    return true;
  }

  const address = fields.contactAddress;
  if (!address) return false;

  if (isIncludedIn(q, address)) return true;

  const formatted = formatPhoneNumber(address);
  if (formatted && isIncludedIn(q, formatted)) return true;

  const qDigits = phoneSearchDigits(q);
  return (
    qDigits.length >= MIN_PHONE_DIGITS && digitsOnly(address).includes(qDigits)
  );
}

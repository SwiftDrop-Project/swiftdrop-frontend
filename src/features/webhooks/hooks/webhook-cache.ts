import type { Webhook } from "../types";

/**
 * The last list of webhooks loaded, kept in memory only (never in localStorage), so a webhook's page can show its
 * title and buttons at once when opened from the list. It is tagged with the user it belongs to and only given back
 * to that user, so logging in as someone else never shows the previous user's webhooks; a full page load empties it.
 * It is only for display: the backend still checks every request, so a stale copy can't reveal anything more.
 */
let cached: { ownerId: string; webhooks: Webhook[] } | null = null;

/** The cached list of this user, or undefined when there is none. */
export function readCachedWebhooks(ownerId: string): Webhook[] | undefined {
  return cached?.ownerId === ownerId ? cached.webhooks : undefined;
}

/** Stores this user's list, without secrets (a create or rotate response carries one). */
export function writeCachedWebhooks(ownerId: string, webhooks: readonly Webhook[]): void {
  cached = { ownerId, webhooks: webhooks.map(toWebhook) };
}

export function clearCachedWebhooks(): void {
  cached = null;
}

/** Drops the secret if a create/rotate response is passed in: it must never stay in the list's state. */
export function toWebhook(webhook: Webhook): Webhook {
  const { id, url, eventTypes, active, createdAt, updatedAt } = webhook;
  return { id, url, eventTypes, active, createdAt, updatedAt };
}

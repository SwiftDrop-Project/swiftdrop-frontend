"use client";

import * as React from "react";
import { isApiError } from "@/lib/api";
import { webhooksApi } from "../api";
import type { Webhook } from "../types";
import { readCachedWebhooks, toWebhook, writeCachedWebhooks } from "./webhook-cache";

const UNKNOWN_ERROR = "Something went wrong. Try again in a moment.";

type State =
  | { status: "loading"; webhooks: undefined; error: undefined }
  | { status: "ready"; webhooks: Webhook[]; error: undefined }
  | { status: "error"; webhooks: undefined; error: string };

/**
 * The merchant's webhooks. Changes made in dialogs update the list in place (`upsert`), so the table never flashes
 * back to a loading state after an action; `reload` fetches the list again from the server.
 *
 * With `ownerId` (the logged-in user's id) the list is also kept in memory for that user (see webhook-cache): the
 * next page that needs it starts from that copy straight away and loads the latest in the background, keeping the
 * copy on screen if that fails.
 */
export function useWebhooks(ownerId?: string) {
  const [attempt, setAttempt] = React.useState(0);
  const [state, setState] = React.useState<State>(() => {
    const cached = ownerId ? readCachedWebhooks(ownerId) : undefined;
    return cached
      ? { status: "ready", webhooks: cached, error: undefined }
      : { status: "loading", webhooks: undefined, error: undefined };
  });

  React.useEffect(() => {
    const controller = new AbortController();
    webhooksApi
      .list(controller.signal)
      .then((webhooks) => setState({ status: "ready", webhooks, error: undefined }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const message = isApiError(error) ? error.message : UNKNOWN_ERROR;
        // a failed background refresh keeps the rows already on screen
        setState((current) =>
          current.status === "ready" ? current : { status: "error", webhooks: undefined, error: message },
        );
      });
    return () => controller.abort();
  }, [attempt]);

  // every change (load, refresh, upsert) is copied to the cache, so the list and a webhook's page always agree
  React.useEffect(() => {
    if (ownerId && state.status === "ready") writeCachedWebhooks(ownerId, state.webhooks);
  }, [ownerId, state]);

  const reload = React.useCallback(() => {
    setState({ status: "loading", webhooks: undefined, error: undefined });
    setAttempt((value) => value + 1);
  }, []);

  /** Fetches the list again but keeps the rows on screen until the answer arrives (e.g. after 409 WEBHOOK_CHANGED). */
  const refresh = React.useCallback(() => setAttempt((value) => value + 1), []);

  /** Adds a new webhook at the top (newest first) or replaces the one with the same id. */
  const upsert = React.useCallback((webhook: Webhook) => {
    setState((current) => {
      if (current.status !== "ready") return current;
      const exists = current.webhooks.some((item) => item.id === webhook.id);
      const webhooks = exists
        ? current.webhooks.map((item) => (item.id === webhook.id ? toWebhook(webhook) : item))
        : [toWebhook(webhook), ...current.webhooks];
      return { ...current, webhooks };
    });
  }, []);

  return { ...state, reload, refresh, upsert };
}

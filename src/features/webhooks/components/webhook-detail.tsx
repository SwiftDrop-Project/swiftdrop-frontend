"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ChevronDown, ChevronUp, Copy, RotateCw, Send } from "lucide-react";
import * as React from "react";
import { DetailPage } from "@/components/layout/detail-page";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { InlineNotice } from "@/components/ui/inline-notice";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { useCurrentUser } from "@/features/identity";
import { formatDateTime } from "@/lib/format";
import { useCooldown } from "../hooks/use-cooldown";
import { useWebhooks } from "../hooks/use-webhooks";
import { WEBHOOK_EVENT_LABEL } from "../labels";
import { WEBHOOKS_HREF } from "../routes";
import type { Webhook } from "../types";
import { ActiveBadge } from "./active-badge";
import { DeliveryHistory } from "./delivery-history";
import { SetupGuide } from "./setup-guide";
import { WebhookActions, hostOf, sendTestPing, testCooldownKey } from "./webhook-actions";

/** The Details card, which "See details" under the title opens. */
const DETAILS_ID = "webhook-details";

/**
 * /merchant/webhooks/[id]: one webhook with its delivery history (filter, retry, live refresh while something is
 * about to be sent) and the setup guide. There is no "get one" endpoint, so it is found in the merchant's list
 * (at most a handful); another merchant's id or an unknown one shows "not found".
 *
 * The deliveries load at the same time as the list, from the id in the address (the backend answers 404 for a
 * webhook that isn't this merchant's, so nothing else is shown). Coming from the list, the list kept in memory
 * shows the title and buttons at once while the latest loads in the background.
 */
export function WebhookDetail({ id: idProp }: { id?: string }) {
  const params = useParams<{ id?: string }>();
  const id = idProp ?? params.id ?? "";
  const user = useCurrentUser();
  const webhooks = useWebhooks(user?.id);
  const [refreshSignal, setRefreshSignal] = React.useState(0);
  const [sending, setSending] = React.useState(false);
  const [showDetails, setShowDetails] = React.useState(false);

  const refreshHistory = React.useCallback(() => setRefreshSignal((value) => value + 1), []);

  // Same element type and child positions as the page below, so DeliveryHistory stays mounted (and doesn't load
  // again) when the list arrives.
  if (webhooks.status === "loading") {
    return (
      <DetailPage
        title="Webhook"
        backHref={WEBHOOKS_HREF}
        backLabel="Webhooks"
      >
        {null}
        {null}
        <WebhookTabs webhookId={id} refreshSignal={refreshSignal} />
      </DetailPage>
    );
  }

  if (webhooks.status === "error") {
    return (
      <DetailPage title="Webhook" backHref={WEBHOOKS_HREF} backLabel="Webhooks">
        <InlineNotice tone="error" title="We couldn't load this webhook">
          <p>{webhooks.error}</p>
          <Button variant="secondary" className="mt-3" onClick={webhooks.reload}>
            <RotateCw aria-hidden="true" />
            Try again
          </Button>
        </InlineNotice>
      </DetailPage>
    );
  }

  const webhook = webhooks.webhooks.find((item) => item.id === id);
  if (!webhook) {
    return (
      <DetailPage title="Webhook not found" backHref={WEBHOOKS_HREF} backLabel="Webhooks">
        <InlineNotice title="This webhook doesn't exist or isn't yours">
          <p>Check the link, or open it from your list of webhooks.</p>
          <Button asChild variant="secondary" className="mt-3">
            <Link href={WEBHOOKS_HREF}>Go to webhooks</Link>
          </Button>
        </InlineNotice>
      </DetailPage>
    );
  }

  async function sendTest(target: Webhook) {
    setSending(true);
    try {
      if (await sendTestPing(target)) refreshHistory();
    } finally {
      setSending(false);
    }
  }

  return (
    <DetailPage
      title={hostOf(webhook.url)}
      description={
        <>
          <Button
            type="button"
            variant="link"
            aria-expanded={showDetails}
            aria-controls={DETAILS_ID}
            onClick={() => setShowDetails((open) => !open)}
          >
            {showDetails ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
            {showDetails ? "Hide details" : "See details"}
          </Button>
        </>
      }
      backHref={WEBHOOKS_HREF}
      backLabel="Webhooks"
      status={<ActiveBadge active={webhook.active} />}
      actions={
        <div className="flex items-center gap-2">
          <SendTestButton webhook={webhook} sending={sending} onSend={() => sendTest(webhook)} />
          <WebhookActions
            webhook={webhook}
            onChange={webhooks.upsert}
            onStale={webhooks.refresh}
            onTestSent={refreshHistory}
            existing={webhooks.webhooks}
          />
        </div>
      }
    >
      {showDetails ? <WebhookSummary webhook={webhook} onHide={() => setShowDetails(false)} /> : null}
      {!webhook.active ? (
        <InlineNotice title="This webhook is turned off">
          It gets no new parcel events, and deliveries still waiting aren&apos;t sent. A test ping is still sent,
          so you can check the address before you turn it on again.
        </InlineNotice>
      ) : null}
      <WebhookTabs webhookId={webhook.id} refreshSignal={refreshSignal} />
    </DetailPage>
  );
}

/** Deliveries and the setup guide. Needs only the id, so it can start loading before the list arrives. */
function WebhookTabs({ webhookId, refreshSignal }: { webhookId: string; refreshSignal: number }) {
  return (
    <Tabs defaultValue="deliveries">
      <TabsList aria-label="Webhook sections">
        <TabsTrigger value="deliveries">Deliveries</TabsTrigger>
        <TabsTrigger value="guide">Setup guide</TabsTrigger>
      </TabsList>
      <TabsContent value="deliveries">
        <DeliveryHistory webhookId={webhookId} refreshSignal={refreshSignal} />
      </TabsContent>
      <TabsContent value="guide">
        <SetupGuide />
      </TabsContent>
    </Tabs>
  );
}

/** "Send test", counting down the wait before the next test ("Send test (8 s)"), shared with the ⋯ menu. */
function SendTestButton({ webhook, sending, onSend }: { webhook: Webhook; sending: boolean; onSend: () => void }) {
  const wait = useCooldown(testCooldownKey(webhook.id));
  return (
    <Button variant="secondary" onClick={onSend} loading={sending} disabled={wait > 0}>
      <Send aria-hidden="true" />
      {wait > 0 ? `Send test (${wait} s)` : "Send test"}
    </Button>
  );
}

/**
 * The full address, every event, dates and the id. Hidden until "See details" under the title is pressed, so the
 * deliveries get the whole width; "Hide details" (here or under the title) closes it again.
 */
function WebhookSummary({ webhook, onHide }: { webhook: Webhook; onHide: () => void }) {
  async function copy(value: string, what: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast({ tone: "success", title: `${what} copied` });
    } catch {
      toast({ tone: "error", title: "We couldn't copy it", description: "Select the text and copy it yourself." });
    }
  }

  return (
    <Card id={DETAILS_ID} aria-labelledby="webhook-summary-heading">
      <CardHeader
        title="Details"
        titleId="webhook-summary-heading"
        aside={
          <Button type="button" variant="tertiary" aria-controls={DETAILS_ID} aria-expanded onClick={onHide}>
            <ChevronUp aria-hidden="true" />
            Hide details
          </Button>
        }
      />
      <CardContent>
        <dl className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1 sm:col-span-2">
            <dt className="text-caption text-grey-600">Endpoint</dt>
            <dd className="flex items-start justify-between gap-2">
              <span className="min-w-0 text-body-sm break-all text-grey-900">{webhook.url}</span>
              <Button type="button" variant="link" onClick={() => copy(webhook.url, "Address")}>
                <Copy aria-hidden="true" />
                Copy
              </Button>
            </dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-caption text-grey-600">Events ({webhook.eventTypes.length})</dt>
            <dd>
              <ul className="flex flex-col gap-1 text-body-sm text-grey-900">
                {webhook.eventTypes.map((type) => (
                  <li key={type}>{WEBHOOK_EVENT_LABEL[type]}</li>
                ))}
              </ul>
            </dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-caption text-grey-600">Added</dt>
            <dd className="text-body-sm text-grey-900 tabular-nums">{formatDateTime(webhook.createdAt)}</dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-caption text-grey-600">Last changed</dt>
            <dd className="text-body-sm text-grey-900 tabular-nums">{formatDateTime(webhook.updatedAt)}</dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-caption text-grey-600">Webhook ID</dt>
            <dd className="font-mono text-caption break-all text-grey-700">{webhook.id}</dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  );
}

/**
 * The webhook page before anything is known: shown by the route's loading.tsx while the page's code loads, and
 * while the logged-in user is loading.
 */
export function WebhookDetailSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading webhook">
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-64 max-w-full" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <Card className="p-6">
        <div className="flex flex-col gap-3">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-40 w-full" />
        </div>
      </Card>
    </div>
  );
}

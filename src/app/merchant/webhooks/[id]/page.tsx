import type { Metadata } from "next";
import { RequireCurrentUser } from "@/features/identity";
import { WebhookDetail, WebhookDetailSkeleton } from "@/features/webhooks";

export const metadata: Metadata = { title: "Webhook" };

export default function Page() {
  return (
    <RequireCurrentUser fallback={<WebhookDetailSkeleton />}>
      <WebhookDetail />
    </RequireCurrentUser>
  );
}

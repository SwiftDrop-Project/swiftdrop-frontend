import type { Metadata } from "next";
import { PageLoadingFallback } from "@/components/layout/page-loading-fallback";
import { RequireCurrentUser } from "@/features/identity";
import { OrdersWithWebhookMessages } from "@/features/webhooks";

export const metadata: Metadata = { title: "Orders" };

export default function Page() {
  return (
    <RequireCurrentUser fallback={<PageLoadingFallback label="Loading orders" />}>
      <OrdersWithWebhookMessages />
    </RequireCurrentUser>
  );
}

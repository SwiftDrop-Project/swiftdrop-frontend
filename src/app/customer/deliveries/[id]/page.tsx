import type { Metadata } from "next";
import { PageLoadingFallback } from "@/components/layout/page-loading-fallback";
import { DeliveryDetailRoute } from "@/features/delivery";
import { RequireCurrentUser } from "@/features/identity";

export const metadata: Metadata = { title: "Delivery" };

export default function DeliveryPage() {
  return (
    <RequireCurrentUser fallback={<PageLoadingFallback label="Loading delivery" />}>
      <DeliveryDetailRoute />
    </RequireCurrentUser>
  );
}

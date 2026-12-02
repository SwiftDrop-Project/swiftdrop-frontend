import type { Metadata } from "next";
import { PageLoadingFallback } from "@/components/layout/page-loading-fallback";
import { RequireCurrentUser } from "@/features/identity";
import { CreateOrderForm } from "@/features/merchants";

export const metadata: Metadata = { title: "Create order" };

export default function Page() {
  return (
    <RequireCurrentUser fallback={<PageLoadingFallback label="Loading order form" />}>
      <CreateOrderForm />
    </RequireCurrentUser>
  );
}

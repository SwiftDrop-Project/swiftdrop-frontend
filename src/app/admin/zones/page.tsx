import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { PageLoadingFallback } from "@/components/layout/page-loading-fallback";
import { RequireCurrentUser } from "@/features/identity";
import { ZonesPricing } from "@/features/pricing";

export const metadata: Metadata = { title: "Zones & Pricing" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Zones & Pricing"
        description="Branches, distances between them and the rate card every delivery fee comes from."
      />
      <RequireCurrentUser fallback={<PageLoadingFallback label="Loading zones and pricing" />}>
        <ZonesPricing />
      </RequireCurrentUser>
    </>
  );
}

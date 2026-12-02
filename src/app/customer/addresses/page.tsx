import type { Metadata } from "next";
import { ListPage } from "@/components/layout/list-page";
import { PageLoadingFallback } from "@/components/layout/page-loading-fallback";
import { CustomerAddresses } from "@/features/customer";
import { RequireCurrentUser } from "@/features/identity";

export const metadata: Metadata = { title: "Addresses" };

export default function Page() {
  return (
    <ListPage
      title="Addresses"
      description="Save pickup and drop-off addresses once and reuse them when you create a delivery."
    >
      <RequireCurrentUser fallback={<PageLoadingFallback label="Loading addresses" />}>
        <CustomerAddresses />
      </RequireCurrentUser>
    </ListPage>
  );
}

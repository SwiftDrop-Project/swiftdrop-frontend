import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { PageLoadingFallback } from "@/components/layout/page-loading-fallback";
import { CustomerProfileView } from "@/features/customer";
import { RequireCurrentUser } from "@/features/identity";

export const metadata: Metadata = { title: "Profile" };

/** docs/design/Profile.png */
export default function CustomerProfilePage() {
  return (
    <>
      <PageHeader
        title="Profile"
        description="Your account details and delivery preferences."
      />
      <RequireCurrentUser fallback={<PageLoadingFallback label="Loading profile" />}>
        <CustomerProfileView />
      </RequireCurrentUser>
    </>
  );
}

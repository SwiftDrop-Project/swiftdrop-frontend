import type { Metadata } from "next";
import { PageLoadingFallback } from "@/components/layout/page-loading-fallback";
import { RequireCurrentUser } from "@/features/identity";
import { ApiKeysManager } from "@/features/merchants";

export const metadata: Metadata = { title: "API keys" };

export default function Page() {
  return (
    <RequireCurrentUser fallback={<PageLoadingFallback label="Loading API keys" />}>
      <ApiKeysManager />
    </RequireCurrentUser>
  );
}

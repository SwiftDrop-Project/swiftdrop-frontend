import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Non-sensitive structural placeholder shown by protected pages while RequireCurrentUser
 * waits for GET /auth/me to verify the session.
 */
export function PageLoadingFallback({ label }: { label: string }) {
  return (
    <Card className="p-6" aria-busy="true" aria-label={label}>
      <div className="flex flex-col gap-3">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-72 max-w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    </Card>
  );
}

"use client";

import { useParams } from "next/navigation";
import { DeliveryDetail } from "./delivery-detail";

/**
 * Reads the dynamic `[id]` segment on the client so `/customer/deliveries/[id]` stays a
 * synchronous Server Component compatible with instant-navigation prerendering.
 */
export function DeliveryDetailRoute() {
  const params = useParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? (params.id[0] ?? "") : (params.id ?? "");
  return <DeliveryDetail id={id} />;
}

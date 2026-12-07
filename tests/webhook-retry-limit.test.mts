import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";

/*
 * Merchant webhook retry limit (API.md "Webhooks", "Limits"): a merchant may retry one failed delivery up to 3 times;
 * automatic and admin retries don't count. Covers the label helpers and what the delivery list shows to merchants
 * and admins at each allowance. Fixtures follow API.md "Delivery (response)".
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_ROOT = path.resolve(__dirname, "..");
const SRC_ROOT = path.join(FRONTEND_ROOT, "src");
const nodeRequire = createRequire(import.meta.url);
const moduleCache = new Map<string, { exports: Record<string, unknown> }>();

/** Loads a src/ TypeScript module, transpiled to CommonJS; one instance per file for the whole test run. */
function loadTsModule<T>(specifier: string, fromDir = SRC_ROOT): T {
  let base: string | null = null;
  if (specifier.startsWith("@/")) base = path.join(SRC_ROOT, specifier.slice(2));
  else if (specifier.startsWith("./") || specifier.startsWith("../")) base = path.resolve(fromDir, specifier);
  const targetPath = base
    ? [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")].find(
        (candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile(),
      )
    : undefined;
  if (!targetPath) return nodeRequire(specifier) as T;

  const cached = moduleCache.get(targetPath);
  if (cached) return cached.exports as T;
  const { outputText } = ts.transpileModule(fs.readFileSync(targetPath, "utf8"), {
    fileName: targetPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} as Record<string, unknown> };
  moduleCache.set(targetPath, mod);
  const dirname = path.dirname(targetPath);
  const run = vm.runInThisContext(`(function (exports, require, module, __filename, __dirname) { ${outputText}\n})`, {
    filename: targetPath,
  }) as (e: object, r: (id: string) => unknown, m: object, f: string, d: string) => void;
  run(mod.exports, (child) => loadTsModule(child, dirname), mod, targetPath, dirname);
  return mod.exports as T;
}

type Delivery = import("../src/features/webhooks/types").WebhookDelivery;
type AdminDelivery = import("../src/features/webhooks/types").AdminWebhookDelivery;

const labels = loadTsModule<typeof import("../src/features/webhooks/labels")>("@/features/webhooks/labels");
const { canRetry, retriesText, retriesLeftAfterRetry, MERCHANT_RETRY_LIMIT } = labels;
const { DeliveryList, attemptsText } = loadTsModule<typeof import("../src/features/webhooks/components/delivery-parts")>(
  "@/features/webhooks/components/delivery-parts",
);
const React = nodeRequire("react") as typeof import("react");
const { renderToStaticMarkup } = nodeRequire("react-dom/server") as typeof import("react-dom/server");

const MERCHANT_ID = "7b1d3f0e-2c4a-4e8b-9f6d-1a2b3c4d5e6f";

/** A parcel event that failed after all 6 attempts, which the merchant hasn't retried yet. */
function delivery(overrides: Partial<Delivery> = {}): Delivery {
  return {
    id: "d1f0c2a4-5b6e-4c7d-8e9f-0a1b2c3d4e5f",
    subscriptionId: "5e6f7a8b-9c0d-4e1f-a2b3-c4d5e6f7a8b9",
    eventId: "e0a1b2c3-d4e5-4f60-8172-839405162738",
    eventType: "parcel.delivered",
    trackingNumber: "SD2611004817",
    merchantOrderRef: "ORD-1042",
    status: "FAILED",
    attempts: 6,
    totalAttempts: 6,
    merchantRetries: 0,
    merchantRetriesLeft: 3,
    lastStatusCode: 503,
    lastError: "HTTP_503",
    nextAttemptAt: null,
    createdAt: "2026-12-05T04:30:00Z",
    deliveredAt: null,
    ...overrides,
  };
}

/** n merchant retries used: the backend sends both numbers. */
function used(n: number, overrides: Partial<Delivery> = {}): Delivery {
  return delivery({ merchantRetries: n, merchantRetriesLeft: MERCHANT_RETRY_LIMIT - n, ...overrides });
}

function renderList(audience: "merchant" | "admin", items: Delivery[]): string {
  const content: AdminDelivery[] = items.map((item) => ({ ...item, merchantId: MERCHANT_ID }));
  return renderToStaticMarkup(
    React.createElement(DeliveryList<AdminDelivery>, {
      deliveries: {
        status: "ready",
        data: { content, page: 0, size: 20, totalElements: content.length, totalPages: 1 },
        error: undefined,
        reload: () => {},
      },
      audience,
      emptyTitle: "No webhook deliveries yet",
      emptyText: "",
      onRetry: async () => content[0],
      onPageChange: () => {},
    }),
  );
}

/** "Retry" buttons in the markup (the phone card and the table each render one per delivery). */
function retryButtons(html: string): number {
  return (html.match(/>Retry</g) ?? []).length;
}

function count(html: string, text: string): number {
  return html.split(text).length - 1;
}

test("the merchant's limit matches the backend", () => {
  assert.equal(MERCHANT_RETRY_LIMIT, 3);
});

test("a merchant can retry a failed delivery only while retries are left", () => {
  assert.equal(canRetry(used(0), "merchant"), true);
  assert.equal(canRetry(used(2), "merchant"), true);
  assert.equal(canRetry(used(3), "merchant"), false);
});

test("an admin can always retry a failed delivery, even after the merchant used all retries", () => {
  assert.equal(canRetry(used(0), "admin"), true);
  assert.equal(canRetry(used(3), "admin"), true);
});

test("nobody retries a delivery that isn't failed", () => {
  for (const status of ["PENDING", "SUCCEEDED"] as const) {
    assert.equal(canRetry(used(0, { status }), "merchant"), false);
    assert.equal(canRetry(used(0, { status }), "admin"), false);
  }
});

test("merchants see how many retries they have left", () => {
  assert.equal(retriesText(used(0), "merchant"), "3 of 3 retries left");
  assert.equal(retriesText(used(1), "merchant"), "2 of 3 retries left");
  assert.equal(retriesText(used(2), "merchant"), "1 of 3 retries left");
  assert.equal(retriesText(used(3), "merchant"), "No retries left");
});

test("admins see how many retries the merchant used, and nothing before the first one", () => {
  assert.equal(retriesText(used(0), "admin"), null);
  assert.equal(retriesText(used(1), "admin"), "Merchant used 1 of 3 retries");
  assert.equal(retriesText(used(3), "admin"), "Merchant used 3 of 3 retries");
});

test("the toast after a retry says what is left", () => {
  assert.equal(retriesLeftAfterRetry(2), "2 retries left.");
  assert.equal(retriesLeftAfterRetry(1), "1 retry left.");
  assert.equal(retriesLeftAfterRetry(0), "That was your last retry.");
  assert.equal(retriesLeftAfterRetry(-1), "That was your last retry.");
});

test("a merchant with retries left gets Retry and the count under it", () => {
  const html = renderList("merchant", [used(1)]);
  assert.equal(retryButtons(html), 2);
  assert.equal(count(html, "2 of 3 retries left"), 2);
  assert.doesNotMatch(html, /Contact support/);
});

test("a merchant with no retries left gets no Retry button, and is told to contact support", () => {
  const html = renderList("merchant", [used(3)]);
  assert.equal(retryButtons(html), 0);
  assert.equal(count(html, "No retries left"), 2);
  assert.equal(count(html, "Contact support if it still fails."), 2);
});

test("an admin still gets Retry when the merchant has none left, with how many they used", () => {
  const html = renderList("admin", [used(3)]);
  assert.equal(retryButtons(html), 2);
  assert.equal(count(html, "Merchant used 3 of 3 retries"), 2);
  assert.doesNotMatch(html, /No retries left/);
});

test("an admin sees no retry count before the merchant's first retry", () => {
  const html = renderList("admin", [used(0)]);
  assert.equal(retryButtons(html), 2);
  assert.doesNotMatch(html, /Merchant used/);
});

test("deliveries that aren't failed show neither Retry nor a retry count", () => {
  const html = renderList("merchant", [
    used(1, { id: "a1", status: "SUCCEEDED", deliveredAt: "2026-12-05T04:31:00Z", lastStatusCode: 200, lastError: null }),
    used(0, { id: "a2", status: "PENDING", attempts: 2, nextAttemptAt: "2026-12-05T04:50:00Z" }),
  ]);
  assert.equal(retryButtons(html), 0);
  assert.doesNotMatch(html, /retries left|No retries left/);
});

test("the table's Action column shows a dash when there is nothing to do", () => {
  const html = renderList("merchant", [
    used(0, { id: "b1", status: "SUCCEEDED", deliveredAt: "2026-12-05T04:31:00Z", lastStatusCode: 200, lastError: null }),
    used(1, { id: "b2" }),
  ]);
  assert.match(html, /<th[^>]*>Action<\/th>/);
  assert.equal(count(html, ">—<"), 1, "only the succeeded delivery");
  assert.equal(retryButtons(html), 2, "the failed one still gets Retry on phones and in the table");
});

// ---------- attempts: the current round, and every try once a retry started a new one ----------

const PING = "webhook.ping" as const;

test("before any retry the attempts read as they always did", () => {
  assert.equal(attemptsText({ eventType: "parcel.delivered", attempts: 0, totalAttempts: 0 }), "0 of 6");
  assert.equal(attemptsText({ eventType: "parcel.delivered", attempts: 3, totalAttempts: 3 }), "3 of 6");
  assert.equal(attemptsText({ eventType: PING, attempts: 0, totalAttempts: 0 }), "0 attempts");
  assert.equal(attemptsText({ eventType: PING, attempts: 1, totalAttempts: 1 }), "1 attempt");
});

test("right after a retry it says it is queued, with the tries so far, instead of 0", () => {
  assert.equal(attemptsText({ eventType: "parcel.delivered", attempts: 0, totalAttempts: 6 }), "Queued again · 6 so far");
  assert.equal(attemptsText({ eventType: PING, attempts: 0, totalAttempts: 1 }), "Queued again · 1 so far");
});

test("after a retry the new round shows every try in all", () => {
  assert.equal(attemptsText({ eventType: "parcel.delivered", attempts: 1, totalAttempts: 7 }), "1 of 6 · 7 in all");
  assert.equal(attemptsText({ eventType: "parcel.delivered", attempts: 6, totalAttempts: 24 }), "6 of 6 · 24 in all");
  assert.equal(attemptsText({ eventType: PING, attempts: 1, totalAttempts: 2 }), "1 attempt · 2 in all");
  assert.equal(attemptsText({ eventType: PING, attempts: 1, totalAttempts: 4 }), "1 attempt · 4 in all");
});

test("the lists show the total of a retried delivery on phones and in the table", () => {
  const html = renderList("merchant", [used(1, { status: "PENDING", attempts: 1, totalAttempts: 7 })]);
  assert.equal(count(html, "1 of 6 · 7 in all"), 2);
});

// ---------- filters: one webhook's own history has no search box ----------

const { DeliveryFilters } = loadTsModule<typeof import("../src/features/webhooks/components/delivery-filters")>(
  "@/features/webhooks/components/delivery-filters",
);

function renderFilters(props: { hideSearch?: boolean; clearButton?: string }): string {
  return renderToStaticMarkup(
    React.createElement(DeliveryFilters, {
      idPrefix: "test",
      filters: { status: "", eventType: "", search: "", from: "", to: "" },
      searchText: "",
      onSearchTextChange: () => {},
      onChange: () => {},
      clearButton: props.clearButton ?? null,
      hideSearch: props.hideSearch,
    }),
  );
}

test("the filters show the search box unless it is hidden", () => {
  assert.match(renderFilters({}), /type="search"/);
  const hidden = renderFilters({ hideSearch: true });
  assert.doesNotMatch(hidden, /type="search"|Search tracking number/);
  assert.match(hidden, /All events/, "the other filters stay");
});

test("without the search box the clear button still shows while a filter is set", () => {
  assert.match(renderFilters({ hideSearch: true, clearButton: "Clear filters" }), /Clear filters/);
});

/* ---------------------------------------------------------------- Opening a webhook's page quickly */

type CacheModule = typeof import("../src/features/webhooks/hooks/webhook-cache");
const webhookCache = loadTsModule<CacheModule>("@/features/webhooks/hooks/webhook-cache");
type Webhook = import("../src/features/webhooks/types").Webhook;

const WEBHOOK: Webhook = {
  id: "8d2f1c4e-0000-4000-8000-000000000001",
  url: "https://shop.example.com/hooks/swiftdrop",
  eventTypes: ["parcel.created"],
  active: true,
  createdAt: "2026-11-14T08:00:00Z",
  updatedAt: "2026-11-14T08:00:00Z",
} as Webhook;

function readSrc(relative: string): string {
  return fs.readFileSync(path.join(SRC_ROOT, relative), "utf8");
}

test("the kept list of webhooks is only given back to the user it belongs to", () => {
  webhookCache.clearCachedWebhooks();
  assert.equal(webhookCache.readCachedWebhooks("merchant-a"), undefined);

  webhookCache.writeCachedWebhooks("merchant-a", [WEBHOOK]);
  assert.deepEqual(webhookCache.readCachedWebhooks("merchant-a"), [WEBHOOK]);
  assert.equal(webhookCache.readCachedWebhooks("merchant-b"), undefined);

  webhookCache.writeCachedWebhooks("merchant-b", []);
  assert.equal(webhookCache.readCachedWebhooks("merchant-a"), undefined, "another user's list replaces it");

  webhookCache.clearCachedWebhooks();
  assert.equal(webhookCache.readCachedWebhooks("merchant-b"), undefined);
});

test("the kept list never holds a secret", () => {
  webhookCache.clearCachedWebhooks();
  webhookCache.writeCachedWebhooks("merchant-a", [{ ...WEBHOOK, secret: "whsec_do_not_keep" } as Webhook]);
  const [kept] = webhookCache.readCachedWebhooks("merchant-a") ?? [];
  assert.deepEqual(kept, WEBHOOK);
  assert.equal(JSON.stringify(kept).includes("whsec_"), false);
  webhookCache.clearCachedWebhooks();
});

test("useWebhooks starts from the user's kept list and keeps it up to date", () => {
  const source = readSrc("features/webhooks/hooks/use-webhooks.ts");
  assert.match(source, /export function useWebhooks\(ownerId\?: string\)/);
  assert.match(source, /readCachedWebhooks\(ownerId\)/);
  assert.match(source, /if \(ownerId && state\.status === "ready"\) writeCachedWebhooks\(ownerId, state\.webhooks\)/);
  assert.match(readSrc("features/webhooks/components/webhook-list.tsx"), /useWebhooks\(user\?\.id\)/);
  assert.match(readSrc("features/webhooks/components/webhook-detail.tsx"), /useWebhooks\(user\?\.id\)/);
});

test("a webhook's deliveries start loading from the id in the address, before the list arrives", () => {
  const source = readSrc("features/webhooks/components/webhook-detail.tsx");
  const loading = source.slice(source.indexOf('if (webhooks.status === "loading")'), source.indexOf('if (webhooks.status === "error")'));
  assert.match(loading, /<WebhookTabs webhookId=\{id\} refreshSignal=\{refreshSignal\} \/>/);
  // the same place in the page once loaded, so the deliveries aren't loaded twice
  assert.match(source, /\) : null\}\s*<WebhookTabs webhookId=\{webhook\.id\} refreshSignal=\{refreshSignal\} \/>\s*<\/DetailPage>/);
  assert.equal((source.match(/<DeliveryHistory /g) ?? []).length, 1, "DeliveryHistory is only rendered by WebhookTabs");
});

test("a click on a webhook shows its skeleton at once", () => {
  const loading = readSrc("app/merchant/webhooks/[id]/loading.tsx");
  assert.match(loading, /return <WebhookDetailSkeleton \/>/);
  assert.match(readSrc("app/merchant/webhooks/[id]/page.tsx"), /fallback=\{<WebhookDetailSkeleton \/>\}/);
});

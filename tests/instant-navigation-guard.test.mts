import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, "..");
const SRC_ROOT = path.join(FRONTEND_ROOT, "src");
const nodeRequire = createRequire(import.meta.url);

const PROTECTED_AREAS = ["admin", "courier", "dispatcher", "customer", "merchant"] as const;

function walkFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

test("AppShell keeps protected layout children mounted while loading so Next.js instant-navigation validation sees the active segment", () => {
  const appShellPath = path.join(SRC_ROOT, "components", "layout", "app-shell.tsx");
  const source = fs.readFileSync(appShellPath, "utf8");

  assert.match(
    source,
    /\{state\.status\s*!==\s*"error"\s*\?\s*children\s*:\s*null\}/,
    "ShellContent must keep children mounted while state.status is 'loading' or 'ready'",
  );
  assert.doesNotMatch(
    source,
    /state\.status\s*===\s*"loading"/,
    "ShellContent must not render a duplicate loading skeleton alongside page-level RequireCurrentUser fallbacks",
  );
  assert.match(
    source,
    /\{state\.status\s*===\s*"error"\s*\?/,
    "ShellContent must unmount children and show error notice when state.status === 'error'",
  );
});

test("Every protected role layout and page preserves instant-navigation validation without server-side data fetches or unguarded content", () => {
  const allSrcFiles = walkFiles(SRC_ROOT).filter((file) => /\.(ts|tsx)$/.test(file));

  // 1. No instant = false suppression anywhere in src/
  for (const file of allSrcFiles) {
    const content = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(
      content,
      /export\s+const\s+instant\s*=\s*false/,
      `Found forbidden instant = false opt-out in ${path.relative(FRONTEND_ROOT, file)}`,
    );
  }

  // 2. Every protected role layout mounts AppShell with its matching area
  for (const area of PROTECTED_AREAS) {
    const layoutPath = path.join(SRC_ROOT, "app", area, "layout.tsx");
    const layoutSource = fs.readFileSync(layoutPath, "utf8");
    assert.match(
      layoutSource,
      new RegExp(`<AppShell\\s+area="${area.toUpperCase()}"`),
      `Expected ${area}/layout.tsx to mount <AppShell area="${area.toUpperCase()}">`,
    );
  }

  // 3. Every protected page either guards directly with RequireCurrentUser, delegates to a guarded component,
  // or is one of the two verified legacy admin redirect aliases pointing strictly to the guarded /admin/webhooks page.
  const guardedDelegates = [
    "ComingSoon",
    "AccountSettings",
    "AdminOverview",
    "CourierManagement",
    "CourierDetailView",
    "DispatcherManagement",
    "DispatcherDetailView",
    "UserDetailView",
    "UserManagement",
  ];

  const legacyAdminWebhookRedirects = new Set([
    path.normalize("src/app/admin/merchant/webhook-logs/page.tsx"),
    path.normalize("src/app/admin/merchant/webhooks/page.tsx"),
  ]);

  const adminWebhooksPagePath = path.join(SRC_ROOT, "app", "admin", "webhooks", "page.tsx");
  assert.ok(fs.existsSync(adminWebhooksPagePath), "Expected guarded destination src/app/admin/webhooks/page.tsx");
  assert.match(
    fs.readFileSync(adminWebhooksPagePath, "utf8"),
    /<RequireCurrentUser\b/,
    "Redirect destination src/app/admin/webhooks/page.tsx must remain guarded by <RequireCurrentUser>",
  );

  const protectedPages = PROTECTED_AREAS.flatMap((area) =>
    walkFiles(path.join(SRC_ROOT, "app", area)).filter((file) => file.endsWith("page.tsx")),
  );

  assert.ok(protectedPages.length >= 65, `Expected at least 65 protected pages, found ${protectedPages.length}`);

  for (const pageFile of protectedPages) {
    const source = fs.readFileSync(pageFile, "utf8");
    const rel = path.relative(FRONTEND_ROOT, pageFile);

    // Must not perform server-side fetches or dynamic server cookie/header reads
    assert.doesNotMatch(source, /\bfetch\s*\(/, `Unexpected server fetch() in ${rel}`);
    assert.doesNotMatch(source, /\bcookies\s*\(/, `Unexpected cookies() call in ${rel}`);
    assert.doesNotMatch(source, /\bheaders\s*\(/, `Unexpected headers() call in ${rel}`);

    if (legacyAdminWebhookRedirects.has(path.normalize(rel))) {
      assert.match(
        source,
        /import\s*\{\s*redirect\s*\}\s*from\s*["']next\/navigation["']/,
        `Legacy alias ${rel} must import redirect from next/navigation`,
      );
      assert.match(
        source,
        /redirect\(\s*["']\/admin\/webhooks["']\s*\)/,
        `Legacy alias ${rel} must redirect strictly to /admin/webhooks`,
      );
      assert.doesNotMatch(
        source,
        /<[A-Za-z]/,
        `Legacy redirect alias ${rel} must not render JSX`,
      );
      continue;
    }

    const usesDirectGuard = source.includes("<RequireCurrentUser");
    const usesGuardedDelegate = guardedDelegates.some((name) => new RegExp(`<${name}\\b`).test(source));
    assert.ok(
      usesDirectGuard || usesGuardedDelegate,
      `Protected page ${rel} must render <RequireCurrentUser> or a guarded component`,
    );
  }

  // 4. Every guarded delegate component itself uses <RequireCurrentUser>
  const delegateFiles = [
    "src/components/layout/coming-soon.tsx",
    "src/features/identity/components/account-settings.tsx",
    "src/features/identity/components/admin-overview.tsx",
    "src/features/identity/components/courier-management.tsx",
    "src/features/identity/components/courier-detail-view.tsx",
    "src/features/identity/components/dispatcher-management.tsx",
    "src/features/identity/components/dispatcher-detail-view.tsx",
    "src/features/identity/components/user-detail-view.tsx",
    "src/features/identity/components/user-management.tsx",
  ];

  for (const relFile of delegateFiles) {
    const content = fs.readFileSync(path.join(FRONTEND_ROOT, relFile), "utf8");
    assert.match(
      content,
      /<RequireCurrentUser\b/,
      `Expected ${relFile} to wrap protected UI and data hooks in <RequireCurrentUser>`,
    );
  }

  // 5. All 12 feature pages wrapped directly in RequireCurrentUser place their feature component inside the guard
  const guardedFeaturePages: Array<[string, string]> = [
    ["src/app/admin/rates/page.tsx", "DeliveryRates"],
    ["src/app/admin/reports/page.tsx", "ReportsAnalytics"],
    ["src/app/admin/zones/page.tsx", "ZonesPricing"],
    ["src/app/customer/addresses/page.tsx", "CustomerAddresses"],
    ["src/app/customer/deliveries/page.tsx", "MyDeliveries"],
    ["src/app/customer/deliveries/new/page.tsx", "CreateDelivery"],
    ["src/app/customer/deliveries/[id]/page.tsx", "DeliveryDetailRoute"],
    ["src/app/customer/payments/page.tsx", "CustomerPayments"],
    ["src/app/customer/profile/page.tsx", "CustomerProfileView"],
    ["src/app/merchant/api-keys/page.tsx", "ApiKeysManager"],
    ["src/app/merchant/orders/page.tsx", "OrdersWithWebhookMessages"],
    ["src/app/merchant/orders/new/page.tsx", "CreateOrderForm"],
  ];

  for (const [relPage, featureComponent] of guardedFeaturePages) {
    const content = fs.readFileSync(path.join(FRONTEND_ROOT, relPage), "utf8");
    assert.match(
      content,
      new RegExp(`<RequireCurrentUser\\b[\\s\\S]*<${featureComponent}\\b[\\s\\S]*</RequireCurrentUser>`),
      `Expected ${relPage} to mount <${featureComponent}> inside <RequireCurrentUser>...</RequireCurrentUser>`,
    );
  }

  // Customer delivery detail page stays a synchronous Server Component without async/props.params
  const deliveryDetailPage = fs.readFileSync(
    path.join(SRC_ROOT, "app", "customer", "deliveries", "[id]", "page.tsx"),
    "utf8",
  );
  assert.doesNotMatch(
    deliveryDetailPage,
    /\basync\s+function\b/,
    "src/app/customer/deliveries/[id]/page.tsx should stay synchronous and delegate dynamic id reading to DeliveryDetailRoute",
  );
});

test("RequireCurrentUser renders fallback when user is null and mounts children only after authentication resolves", () => {
  const React = nodeRequire("react") as typeof import("react");
  const { renderToStaticMarkup } = nodeRequire("react-dom/server") as typeof import("react-dom/server");

  const reqUserPath = path.join(SRC_ROOT, "features", "identity", "components", "require-current-user.tsx");
  const source = fs.readFileSync(reqUserPath, "utf8");
  const transpiled = ts.transpileModule(source, {
    fileName: reqUserPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  });

  let mockUser: { id: string; fullName: string; role: string } | null = null;
  const mod = { exports: {} as Record<string, unknown> };
  const customRequire = (specifier: string) => {
    if (specifier === "./current-user") {
      return { useCurrentUser: () => mockUser };
    }
    return nodeRequire(specifier);
  };

  const wrapper = vm.runInThisContext(
    `(function (exports, require, module, __filename, __dirname) { ${transpiled.outputText}\n})`,
    { filename: reqUserPath },
  ) as (
    exportsObj: Record<string, unknown>,
    req: (id: string) => unknown,
    modObj: { exports: Record<string, unknown> },
    file: string,
    dir: string,
  ) => void;
  wrapper(mod.exports, customRequire, mod, reqUserPath, path.dirname(reqUserPath));

  const RequireCurrentUser = mod.exports.RequireCurrentUser as (props: {
    fallback: React.ReactNode;
    children: React.ReactNode | ((user: { fullName: string }) => React.ReactNode);
  }) => React.ReactElement;

  let protectedMountCount = 0;
  function ProtectedProbe() {
    protectedMountCount += 1;
    return React.createElement("div", null, "SECRET_ADMIN_DATA");
  }

  // While user is null (GET /auth/me loading): fallback renders and ProtectedProbe never mounts
  mockUser = null;
  const loadingHtml = renderToStaticMarkup(
    RequireCurrentUser({
      fallback: React.createElement("div", null, "LOADING_SKELETON"),
      children: React.createElement(ProtectedProbe),
    }),
  );
  assert.equal(loadingHtml, "<div>LOADING_SKELETON</div>");
  assert.equal(protectedMountCount, 0);

  // Once user resolves: ProtectedProbe mounts and render-prop receives verified user
  mockUser = { id: "u-1", fullName: "Ayesha Admin", role: "ADMIN" };
  const readyHtml = renderToStaticMarkup(
    RequireCurrentUser({
      fallback: React.createElement("div", null, "LOADING_SKELETON"),
      children: (user: { fullName: string }) => React.createElement("div", null, `Hello ${user.fullName}`),
    }),
  );
  assert.equal(readyHtml, "<div>Hello Ayesha Admin</div>");
});

test("DeliveryDetailRoute reads the dynamic id via useParams and mounts DeliveryDetail only after auth resolves", () => {
  const React = nodeRequire("react") as typeof import("react");
  const { renderToStaticMarkup } = nodeRequire("react-dom/server") as typeof import("react-dom/server");

  const transpileAndLoad = (
    filePath: string,
    customRequire: (specifier: string) => unknown,
  ): Record<string, unknown> => {
    const source = fs.readFileSync(filePath, "utf8");
    const transpiled = ts.transpileModule(source, {
      fileName: filePath,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    });
    const mod = { exports: {} as Record<string, unknown> };
    const wrapper = vm.runInThisContext(
      `(function (exports, require, module, __filename, __dirname) { ${transpiled.outputText}\n})`,
      { filename: filePath },
    ) as (
      exportsObj: Record<string, unknown>,
      req: (id: string) => unknown,
      modObj: { exports: Record<string, unknown> },
      file: string,
      dir: string,
    ) => void;
    wrapper(mod.exports, customRequire, mod, filePath, path.dirname(filePath));
    return mod.exports;
  };

  let mockUser: { id: string; fullName: string; role: string } | null = null;
  const reqUserMod = transpileAndLoad(
    path.join(SRC_ROOT, "features", "identity", "components", "require-current-user.tsx"),
    (specifier) => (specifier === "./current-user" ? { useCurrentUser: () => mockUser } : nodeRequire(specifier)),
  );
  const RequireCurrentUser = reqUserMod.RequireCurrentUser as React.FC<{
    fallback: React.ReactNode;
    children?: React.ReactNode;
  }>;

  const observedIds: string[] = [];
  let mockParams: { id?: string | string[] } = { id: "parcel-uuid-42" };
  const routeMod = transpileAndLoad(
    path.join(SRC_ROOT, "features", "delivery", "components", "delivery-detail-route.tsx"),
    (specifier) => {
      if (specifier === "next/navigation") {
        return { useParams: () => mockParams };
      }
      if (specifier === "./delivery-detail") {
        return {
          DeliveryDetail: ({ id }: { id: string }) => {
            observedIds.push(id);
            return React.createElement("section", null, `DELIVERY:${id}`);
          },
        };
      }
      return nodeRequire(specifier);
    },
  );
  const DeliveryDetailRoute = routeMod.DeliveryDetailRoute as React.FC;

  // Pending auth: fallback renders; DeliveryDetail never mounts and no delivery hook can start
  mockUser = null;
  const pendingHtml = renderToStaticMarkup(
    React.createElement(
      RequireCurrentUser,
      { fallback: React.createElement("div", null, "LOADING_DELIVERY") },
      React.createElement(DeliveryDetailRoute),
    ),
  );
  assert.equal(pendingHtml, "<div>LOADING_DELIVERY</div>");
  assert.deepEqual(observedIds, []);

  // Verified customer: DeliveryDetail mounts with exact dynamic id from useParams
  mockUser = { id: "cust-1", fullName: "Nimali Perera", role: "CUSTOMER" };
  const verifiedHtml = renderToStaticMarkup(
    React.createElement(
      RequireCurrentUser,
      { fallback: React.createElement("div", null, "LOADING_DELIVERY") },
      React.createElement(DeliveryDetailRoute),
    ),
  );
  assert.equal(verifiedHtml, "<section>DELIVERY:parcel-uuid-42</section>");
  assert.deepEqual(observedIds, ["parcel-uuid-42"]);

  // Direct refresh with a different dynamic id forwards the new id cleanly
  mockParams = { id: "parcel-uuid-99" };
  const refreshedHtml = renderToStaticMarkup(
    React.createElement(
      RequireCurrentUser,
      { fallback: React.createElement("div", null, "LOADING_DELIVERY") },
      React.createElement(DeliveryDetailRoute),
    ),
  );
  assert.equal(refreshedHtml, "<section>DELIVERY:parcel-uuid-99</section>");
  assert.deepEqual(observedIds, ["parcel-uuid-42", "parcel-uuid-99"]);
});


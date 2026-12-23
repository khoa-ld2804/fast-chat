import assert from "node:assert/strict";
import test from "node:test";
import {
  createVerifiedUser,
  expectError,
  expectOk,
  harness,
  loginSession,
  MIN,
} from "../helpers.ts";

test("passkeys: add, remove, login (MFA satisfied), step-up, and last-method guard", () => {
  const h = harness();
  createVerifiedUser(h);
  loginSession(h);
  const added = expectOk(h.client.addPasskey("  Work laptop  "));
  assert.equal(added.name, "Work laptop");
  assert.equal(added.transports[0], "internal");
  assert.equal(expectOk(h.client.getSecurityOverview()).passkeys.length, 1);
  expectError(h.client.addPasskey(""), "invalid_passkey_name");

  h.client.logout();
  const passkeyOutcome = h.client.loginWithPasskey();
  const passkeyValue = expectOk(passkeyOutcome);
  assert.equal(passkeyValue.kind, "session");
  if (passkeyValue.kind === "session") {
    assert.equal(passkeyValue.grant.authMethod, "passkey");
    assert.equal(passkeyValue.grant.mfaVerified, true);
  }
  const overview = expectOk(h.client.getSecurityOverview());
  assert.equal(overview.passkeys[0].lastUsedAt, h.clock.t);

  h.clock.t += 6 * MIN;
  expectError(h.client.removePasskey(added.id), "step_up_required");
  const stepped = expectOk(h.client.stepUpWithPasskey());
  assert.ok(stepped.stepUpExpiresAt > h.clock.t);
  assert.ok((h.client.getSnapshot().stepUpExpiresAt ?? 0) > h.clock.t);
  expectError(h.client.removePasskey("pk_missing"), "not_found");
  expectOk(h.client.removePasskey(added.id));
  assert.equal(expectOk(h.client.getSecurityOverview()).passkeys.length, 0);

  // OIDC-only account cannot unlink its last way in.
  h.client.logout();
  const provider = h.client.backend.listOidcProviders()[0];
  const auth = expectOk(h.client.backend.beginOidcAuth(provider.id, "login"));
  const params = new URLSearchParams(auth.authorizeUrl.split("#")[1]);
  const exchange = expectOk(
    h.client.exchangeOidcCallback(
      params.get("code") ?? "",
      params.get("state") ?? "",
    ),
  );
  assert.equal(exchange.kind, "session");
  if (exchange.kind !== "session") throw new Error("expected session");
  const oidcEmail = exchange.grant.user.email;
  assert.equal(oidcEmail, `${provider.id}.member@sso.fast.chat`);
  assert.equal(exchange.grant.authMethod, "oidc");
  expectError(
    h.client.exchangeOidcCallback("cta_reused", params.get("state") ?? ""),
    "invalid_grant",
  );
  const before = expectOk(h.client.getSecurityOverview());
  assert.equal(before.identities.length, 1);
  assert.equal(before.hasPassword, false);
  expectError(h.client.unlinkOidc("northstar"), "last_auth_method");
  // Add a passkey, then unlink is allowed since passkey remains.
  expectOk(h.client.addPasskey("Laptop"));
  expectOk(h.client.unlinkOidc("northstar"));
  assert.equal(expectOk(h.client.getSecurityOverview()).identities.length, 0);
});

test("OIDC link flow handles new link, conflict, callback reuse and state errors", () => {
  const h = harness();
  createVerifiedUser(h);
  loginSession(h);
  const before = expectOk(h.client.getSecurityOverview());
  assert.equal(before.providers.length, 2);
  assert.equal(before.identities.length, 0);

  const link = expectOk(h.client.linkOidc("northstar"));
  assert.match(link.startUrl, /^\/auth\/callback\/#/);
  const params = new URLSearchParams(link.startUrl.split("#")[1]);
  assert.equal(params.get("intent"), "link");
  const linked = expectOk(
    h.client.exchangeOidcCallback(
      params.get("code") ?? "",
      params.get("state") ?? "",
    ),
  );
  assert.equal(linked.kind, "linked");
  assert.equal(
    expectOk(h.client.getSecurityOverview()).identities[0].provider,
    "northstar",
  );

  // Can't link the same provider twice.
  expectError(h.client.linkOidc("northstar"), "identity_linked_elsewhere");
  // Reusing the one-time code fails.
  expectError(
    h.client.exchangeOidcCallback(
      params.get("code") ?? "",
      params.get("state") ?? "",
    ),
    "invalid_grant",
  );
  // Unknown provider.
  expectError(h.client.linkOidc("unknown-idp"), "oidc_provider_unavailable");
  // Tampered state fails, and a fresh link for the second provider works.
  const link2 = expectOk(h.client.linkOidc("campus"));
  const params2 = new URLSearchParams(link2.startUrl.split("#")[1]);
  expectError(
    h.client.exchangeOidcCallback(params2.get("code") ?? "", "cts_wrong"),
    "invalid_grant",
  );
  // The failed exchange consumed nothing usable; a fresh link completes.
  const link3 = expectOk(h.client.linkOidc("campus"));
  const params3 = new URLSearchParams(link3.startUrl.split("#")[1]);
  const linked3 = expectOk(
    h.client.exchangeOidcCallback(
      params3.get("code") ?? "",
      params3.get("state") ?? "",
    ),
  );
  assert.equal(linked3.kind, "linked");
  if (linked3.kind === "linked") assert.equal(linked3.provider, "campus");

  // Unlink works with password fallback.
  expectOk(h.client.unlinkOidc("northstar"));
  expectError(h.client.unlinkOidc("northstar"), "identity_not_linked");
  expectOk(h.client.unlinkOidc("campus"));
  expectError(h.client.unlinkOidc("campus"), "identity_not_linked");

  // Logged-out link start is unauthenticated.
  h.client.logout();
  expectError(h.client.linkOidc("northstar"), "unauthenticated");
});

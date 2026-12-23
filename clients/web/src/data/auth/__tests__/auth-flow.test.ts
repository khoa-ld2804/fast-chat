/* End-to-end mock auth backend + controller tests (Node, no network).
 * Run with: node --test src/data/auth/__tests__/auth-flow.test.ts */

import "./cases/registration-login.test.ts";
import "./cases/mfa.test.ts";
import "./cases/passkeys-oidc.test.ts";
import "./cases/reset-sessions.test.ts";

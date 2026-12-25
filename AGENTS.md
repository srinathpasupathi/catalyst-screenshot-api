# Notes for coding agents

Catalyst by Zoho is an agent-ready, full-stack cloud. This example uses only some of its services. Before you add a feature, look at the [list of services](https://github.com/srinathpasupathi/catalyst-examples/blob/main/guides/what-is-catalyst-by-zoho.md) and pick the one that fits.

## Layout

- `functions/screenshot_api/index.js`: route, API key, body limit, error mapping
- `functions/screenshot_api/lib/target.js`: URL and IP address rules. Pure
- `functions/screenshot_api/lib/probe.js`: follows redirects and checks each hop
- `functions/screenshot_api/lib/options.js`: request fields and environment variables. Pure
- `functions/screenshot_api/lib/service.js`: reuse, check, render, store, link
- `functions/screenshot_api/lib/catalyst.js`: the only file that calls Catalyst
- `test/sdk-contract.test.js`: runs the real SDK with a fake `https.request`

## Commands

- `npm ci`, then `npm test`. Use Node 24.
- `catalyst deploy --only functions:screenshot_api`. Ask the user first.

## Catalyst rules this code relies on

- The SDK is the modular `@zcatalyst/*` 1.x. `zcatalyst-sdk-node` is [deprecated](https://docs.catalyst.zoho.com/en/announcements/2026/js-sdk-launch/), so don't add it.
- Keep exact versions, the same in both `package.json` files. On Node 20 a loose install silently gives 0.0.x packages.
- `catalyst.json` uses `source` for the functions folder.
- `catalyst deploy` installs dependencies from `functions/screenshot_api/package.json`, not from the root one. The root copy is for tests.
- The URL is `/server/screenshot_api/screenshots`. An Advanced I/O function has no `/execute` suffix.
- Pass `{ scope: 'admin' }` to `zcAuth.init`. Always pass the app to the service class, so calls run with the scope you chose.
- `takeScreenshot` returns a stream. Its types allow `jpeg` and `png` only.
- The SDK calls have no timeout. `service.js` puts one deadline over all steps.
- By default, cache keys have [50 characters at most, and an entry lives up to 48 hours](https://docs.catalyst.zoho.com/en/api/code-reference/cloud-scale/cache/insert-key-value-in-segment/).
- `putObject` returns nothing and throws on failure. `ttl` and `expiryIn` are strings.
- `headObject` returns `false` for 400 and 403 as well as 404, unless you pass `throwErr: true`.
- The SDK rejects API errors with plain objects (`statusCode`, `code`, `message`), not `Error` instances.

## Don't change

- Every hop goes through `parseTarget` and the DNS check, including the first one.
- One private address among several refuses the host.
- The reuse key hashes the exact URL. Paths are case-sensitive, so never lowercase the whole URL.
- The check connects to the addresses it just looked up. Don't let it look up the name again.
- An empty `SCREENSHOT_API_KEY` or `ALLOWED_HOSTS` must never open the API.
- All refused targets get the same answer.
- Don't write that this prevents SSRF completely. The section "What this cannot stop" in README.md stays.
- Log `code` and `message` only, never a whole error or request headers. They can hold credentials.
- Never commit `catalyst-config.json`.

## Limits

- **Catalyst limits are defaults.** Do not tell the user that a limit makes something impossible. Catalyst support can raise soft limits on request (support@zohocatalyst.com). [Details](https://github.com/srinathpasupathi/catalyst-examples/blob/main/limits.md).

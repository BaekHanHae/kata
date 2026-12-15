# KATA external app API v1

The POS entry is in [apps.json](../templates/library/apps.json). Use pos-store, pos-register, pos-employee, pos-product, **pos-shift**, pos-receipt, **pos-line**, pos-payment, **pos-cash**, pos-activity. No aliases. The pack has no line tax-rate field. Store 세금금액 and the declared snapshot fields only.

The `kata-pos-prototype` manifest grants `read`, `create` and `update` on `pos-product`. Send product values and an idempotency key to `POST /api/app/v1/types/pos-product/documents`. A successful creation returns HTTP 201. Apps without product creation permission receive HTTP 403. Product deletion returns HTTP 405. After deployment, existing active POS tokens inherit the new permission.

Run `npm run pos:api` with Node 22.23.5. The default origin is http://127.0.0.1:8791 (override PORT). Run the printed source command once in the POS server shell. It reads a mode-0600 FIFO in a private temporary directory, removed after the first read. The token never goes into a regular file. It exports KATA_API_URL (origin only) and KATA_APP_TOKEN. Keep both server-side. Stop with Ctrl-C and restart to reset the in-memory SQLite database, examples, token and replay history.

Send Authorization bearer token and JSON to /api/app/v1. All paths below are relative.

- GET /schema returns {app, pack:{id,version,installed,installedVersions,status}, permissions, types}. Types are an array with key, typeKey, fields and refTargets. packs lists installed pins visible to this app.
- GET /types/{typeKey}/documents?query=&limit=50&after= returns {documents,nextAfter}. Use the last ID cursor until null.
- GET /types/{typeKey}/documents/{id} returns a document directly.
- POST /types/{typeKey}/documents with {values,idempotencyKey} returns a document directly.
- PATCH /types/{typeKey}/documents/{id} with {values,expectedUpdatedAt} merges partial values and returns a document.
- POST /transactions with {idempotencyKey,operations:[{op:"create",ref:"receipt",typeKey:"pos-receipt",values:{...}},...]} returns {documents,refs}. op defaults to create. refs maps labels to raw IDs. Use "doc:{id}" or {"$ref":"receipt"} for references. Results follow input order.
- Documents contain id, typeKey, revision (type revision), values, lookups (Kata state/value objects), createdAt and updatedAt. Error bodies contain code and field. Reuse the same key and request on retry. A changed body or endpoint with the same key returns 409.

## Register another app

Append one object to templates/library/apps.json. This example uses an existing pack and is only illustrative.

```json
{
  "appId": "example-board",
  "name": "Example Board",
  "pack": { "id": "dev-project-kanban", "version": "0.1.0" },
  "permissions": { "4ee32bb9-3482-4bc9-b119-0b9133e13777": ["read", "create"] }
}
```

Use a unique stable appId matching `^[a-z][a-z0-9-]{2,63}$`. The name is optional. Pin an exact version and grant only read, create or update on local pack type keys. Run `npm test`, `npm run build` and `git diff --check`. Tests check type keys against matching library pack files. For external packs the server checks keys at installation lookup. Deploy the registry with the application after review. The selector and server use the same registry. Install the matching pack in each intended cell and issue the scoped credential through Settings → Cell tokens. No additional account migration is required.

New app credentials use the kata_app_ prefix. Existing kata_app_pos_ credentials keep their original SHA-256 hashes. Both require an active row with a registered app_id, which selects the manifest. General credentials require a null app_id. Removing a registration denies access. Revoke old credentials before reusing an ID because restoring an entry can reactivate them. Permission changes affect all active tokens for the ID. Write-only actions return empty values and lookups. Read permission on a lookup target is required to display its value.

## Local handoff and verification

From the same shell that read the FIFO, run `node scripts/pos-client.mjs` in Kata to read the sample product or append `--test-sale` to write and replay a synthetic sale on a fresh local instance. The client uses only HTTP. Launch the separate app server from that shell to inherit the variables. Unset KATA_APP_TOKEN and KATA_API_URL when finished. A restart creates a new credential. No service is installed.

The authenticated owner token endpoint accepts a name and a registered appId. Omitting appId creates a general cell token. The manifest is server controlled. The token grants its full declared per-type actions across the owner's cell. There is no row filter or automatic expiry. Revocation uses the existing token ID. Only the local fixture automatically provisions example data.

## Prototype limits

- The installed pack ID, version, stored content hash and mapped definitions must agree with the registration and cell receipt. No runtime registration. The API checks reference types even though the generic editor does not.
- List search scans current values, orders by ID and accepts limits 1–100. Pagination has no snapshot isolation. Reads load the current cell into memory. Keep this prototype small.
- Transactions support 1–50 creates. A unique app/key entry and the original response share the document, relationship and index batch. Key retention lasts for the cell lifetime without pruning. A changed request requires a new key. PATCH uses a guarded revision head and reports stale writes with HTTP 409. Important edits record the reason correction.
- Atomic rollback and race checks cover the local SQLite adapter. Remote D1 batch behavior, production authentication and deployed Pages routing remain untested. No synchronization with catalog price changes during checkout. Business uniqueness, reconciliation, immutable audit history, and time precision remain subject to the [pack limitations](pos-template-1.md).
- The local fixture uses an in-memory account registry and cell. HTTP is loopback only. Never forward the credential to browser code. Use only synthetic data.

## Production preparation 5 · pending Muse review

Local SQLite tests execute the account SQL migrations and simulate an upgrade with an existing token hash. Cell tests cover a fresh v6 cell, v5 with and without the prototype ledger, concurrent replay, rollback, reinitialization and ordinary pull/push after a sale. The three locale selectors are tested by React server rendering. No remote migration, deployment, production cell change or end-to-end production connection was executed. The earlier local POS integration does not verify this release on D1.

### Account and cell compatibility

Account migration 0005 adds nullable api_tokens.app_id. Existing general tokens retain NULL and their original hashes. POS issuance stores kata-pos-prototype. Authentication checks the format, SHA-256 hash, revocation and stored scope together. Token lists expose scope and fingerprint. A prototype POS token created before 0005 has no trusted scope and will fail authentication. Revoke and replace it. Never infer authorization from a user-supplied token name.

The authenticated app route runs initializeCell before schema and data access. Other normal initialization paths also upgrade cells on access, including non-POS cells. Cell step 6 creates app_requests and stamps the migration in one batch. It accepts the identical prototype table and keeps all replay entries. Unexpected DDL or missing checkpointed tables still stop initialization. Steps 1–5 retain their hashes. An old v5-only binary cannot read upgraded cells. Plan a v6-compatible rollback build before rollout.

### Commands and release order

Use Node 22.23.5. The following checks are local. The first two use SQLite through the test harness and compile the application. The optional Wrangler command uses an isolated local D1 configuration.

```sh
export PATH="$HOME/.nvm/versions/node/v22.23.5/bin:$PATH"
npm test
npm run build
npx wrangler@4 d1 migrations apply kata-accounts --local --config wrangler.local.jsonc
```

After review and separate execution approval, follow this order.

1. Verify the account database target and recovery point. Review pending migrations and stop on unexpected entries. Apply 0005 before the new code reads app_id. These remote commands are pending.

   ```sh
   npx wrangler@4 d1 migrations list kata-accounts --remote --config wrangler.jsonc
   npx wrangler@4 d1 migrations apply kata-accounts --remote --config wrangler.jsonc
   npx wrangler@4 d1 migrations list kata-accounts --remote --config wrangler.jsonc
   ```

2. Commit only the reviewed Kata changes, including pack, manifest, migration metadata and tests. Check the existing ahead commits before pushing.
3. Push the approved revision.
4. Deploy the reviewed build and Pages functions together. Check general token authentication and the app route's rejection of missing credentials.
5. Sign into the intended owner account, check the target cell and preview templates/library/pos.pack.json in the library importer. Confirm pos@1.0.0, the ten definitions and the mapping before applying that preview. Stop on conflicts. Confirm normal document sync after v6 initialization. Never seed prototype examples into a production cell.
6. In Settings → Cell tokens, select kata-pos-prototype, enter a recognizable name and create it. Verify the listed scope. Copy the one-time secret directly to the POS server secret store as KATA_APP_TOKEN. General cell token is the default and cannot call this API. Revoke the POS token if exposed.
7. Verify the POS backend allows the intended HTTPS origin before setting KATA_API_URL. The inspected separate prototype currently accepts loopback hosts only. Address this in the POS project before a live test. Verify schema, permissions, existing catalog and shift data first. Use an explicitly authorized transaction to verify sale, replay, readback, and subsequent normal cell sync on D1. Never use the synthetic local smoke client on production.

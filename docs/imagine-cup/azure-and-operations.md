# Local operation and private Azure deployment

The checked-in configuration describes a private pilot server. It creates a Container App only when a separately authorized administrator runs an ARM deployment. It references an existing environment, registry, database, identity and vault. No subscription, managed database, AI deployment, public endpoint or billing arrangement is included.

### Local modes

Use Node 24, the lockfile and the repository root. For a shared local test server, run `npm ci`, `npm run db:up`, `npm run db:setup`, `npm run build` and `npm start`. The Compose defaults are development-only. The built server answers `GET /api/health`. For a read-only archive, use `npm run build:pages`, `npm run check:pages` and `npm run preview:pages`. Enter the displayed base-path URL. Shared case handling and credentialled AI use the server mode. [Institutional accounts and permissions](institutional-access.md)

### Container image

The [image check workflow](../../.github/workflows/container-check.yml) builds and starts this image against disposable PostGIS on a pull request touching its packaging. It exercises database seeding, non-root startup, readiness and the archived demo. It has read-only repository permission and does not publish the image.

From the repository root, build the image on a Docker host with access to Docker Hub and the npm registry or an approved mirror. Dependencies and map packs are built into the image. The allowlist in the Dockerfile-specific ignore file excludes local credentials, logs, backups and generated caches. Never put private field evidence into tracked public data directories.

```sh
docker build -f deploy/azure/Dockerfile -t townshipgo:pilot .
```

Use an injected test `DATABASE_URL` pointing at a test database reachable *from the container*. A host loopback address resolves to the container itself. With the Compose database and an already approved environment file outside the repo:

```sh
docker run --rm --network townshipgo_default --env-file /secure/path/test-migrator.env townshipgo:pilot npm run db:setup
docker run --rm --network townshipgo_default --env-file /secure/path/test-runtime.env -p 127.0.0.1:3000:3000 townshipgo:pilot
```

In this Compose network the database hostname is `db`. Use a schema-owning test role for migration and a less privileged role for the running app. Build once for server mode, tag the exact commit, scan the image and pin its immutable registry digest when promoting revisions. Keep a copy of required third-party notices alongside distributed builds.

### Azure components and decisions

| Component | Use and configuration |
| --- | --- |
| Container Apps | The [ARM template](../../deploy/azure/container-app.json) selects internal HTTPS ingress, a non-root runtime, startup/liveness probes and database readiness. One replica limits pilot cost exposure and avoids assuming shared per-process state. A zero minimum allows cold starts. Hosting and related resources can incur charges even at low traffic. |
| Azure Database for PostgreSQL Flexible Server | Use a compatible PostgreSQL release, private DNS/networking, TLS certificate validation, encrypted storage and restricted DB roles. Allowlist the `postgis` extension at server level, then have the authorized database admin install it in the target DB. Run versioned app migrations against the intended DB. [Azure extension support](https://learn.microsoft.com/azure/postgresql/extensions/how-to-allow-extensions) |
| User-assigned managed identity, Azure Container Registry and Key Vault | The template uses identity-based registry pulls and Key Vault *references*. Give the identity pull permission on the image repository and read permission on only the referenced secrets. The app receives secrets as server-side variables. Keep the migrator credential separate. [Container Apps Key Vault references](https://learn.microsoft.com/azure/container-apps/manage-secrets) |
| Microsoft Foundry | Optional consented photo assistance for an authorized server user. Set `foundry` with `endpoint`, `deployment` and `keySecretUri` only for an approved multimodal deployment and region. Validate allowed endpoints, quotas and provider data terms before sending any real evidence. |
| Azure AI Speech | Optional authorized voice input. Set `speech` with `region` and `keySecretUri` only after reviewing language support, consent and processing policies. Manual entry remains available. [AI operation and evaluation](ai-auditor.md) |
| Blob Storage | Deferred. There is no institutional photo archive adapter in this template. If retaining private evidence becomes necessary, obtain explicit rights, use a private container, per-case grants, automatic expiry, redaction and access auditing. |
| Functions and Service Bus | Deferred. The pilot performs on-demand, bounded work. Add background jobs only after measuring queue demand. Design idempotency and replay handling against the case and dataset version before accepting duplicate delivery. |
| API Management | Deferred until an institution needs a contractual API and federated clients. The app must still enforce scope, roles and resource ownership. |
| Azure Monitor | The environment can send platform metrics and selected sanitized logs to the institution's monitoring destination. Configure alerts for prolonged readiness failure, error rate, DB connections and provider failures. Set retention and quota. Exclude report text, images, audio, real locations, accounts and authorization headers from telemetry. |

### Configuration review and release

1. The institution chooses the Azure region, data processor terms, network boundary, resource budget and billing owner. The app must be able to resolve the private PostgreSQL hostname and reach its port. The Container Apps identity must have network and identity access to the existing registry and vault. Keep TLS verification enabled. Supply `DATABASE_URL` from a vault secret with verified TLS, for example `postgresql://APP_ROLE:URL_ENCODED_SECRET@HOST:5432/DB?sslmode=verify-full`. Prefer a PostgreSQL client service file or secret injection for administrative tools.
2. Install PostGIS as an approved database admin, then apply `npm run db:setup` using the exact new image under a migrator credential in the approved network. On an existing graph, take a backup, test the additive migration on a restored copy and confirm map release and target identity before rollout. Provision an individual pilot-scoped account through the administrative CLI. The web runtime should have the table and sequence privileges needed by its API, with no schema ownership or database creation privilege. Never reuse the integration-test role.
3. Fill a private copy of the [example parameters](../../deploy/azure/parameters.example.json) with resource IDs, vault secret URIs and the image digest. An optional `foundry` or `speech` parameter has ARM shape `{"value":{...}}`. Omitting both disables the cloud adapters. If an approved gateway rewrites the request host or scheme, set the optional `publicOrigin` to the exact HTTPS origin that staff use, with no trailing slash. This value matches the server-side same-origin check. No API key belongs in a parameters file or a `NEXT_PUBLIC_` variable. With an authorized Azure CLI session in the appropriate tenant, use a non-deploying preview:

```sh
az deployment group what-if --resource-group "$PILOT_RESOURCE_GROUP" \
  --template-file deploy/azure/container-app.json --parameters @/secure/path/pilot.parameters.json
```

4. Review the provider output, resource changes, possible charges, image, access permissions and rollback plan. Only an authorized administrator may submit the reviewed template. There is no deployment workflow attached to this repository template.
5. Test with a private client inside the selected network. Check `/api/health`, read the pilot graph, plan a known journey, test one authorized and one out-of-scope action against test records and confirm private AI calls require consent. Verify the chosen institutional roles. Expose any future public ingress only after a separate access and data-handling review. Record the image digest, graph fingerprint, DB migration revision, rollback revision and test results.

### Backups, recovery and retention

Managed PostgreSQL point-in-time recovery supports recovery to a separate server within the configured retention window. Confirm the actual retention period, encryption, backup region, deletion process and restore rights with the campus. Test restore time before promising an RTO/RPO. For a portable logical backup, authorized DBAs can use a current PostgreSQL client, an encrypted destination and named private service credentials.

```sh
pg_dump --dbname=service=townshipgo_backup --format=custom --no-owner --file=/secure/backup/townshipgo.dump
pg_restore --list /secure/backup/townshipgo.dump
pg_restore --dbname=service=townshipgo_restore_test --single-transaction --no-owner --no-privileges /secure/backup/townshipgo.dump
```

Restore only into a new empty test DB with compatible PostGIS available and the intended schema owner. Reapply the reviewed runtime grants when ownership or privileges were excluded. Confirm source hashes, an agreed count of open/closed cases and observations, a role-scope denial, a known journey and an authorized work-order history. Treat the restored DB as sensitive. Revoke restored sessions and review credentials before any production cutover. Record elapsed time and recovery point, and destroy the test copy under the campus retention policy after the drill.

For suspected compromise, restrict access to the affected pilot, revoke the individual identity or server secret, identify affected cases using audit records, restore service against a tested snapshot and recheck any potentially altered observations. Rotate affected vault secrets and verify the app has picked up their new versions. Do not republish private backups or case exports in Pages. The data steward must document retention, withdrawal and deletion responsibility for study materials, session records and operational history, including expiry of backups that contain them.

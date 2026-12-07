# Individual staff access and institutional operations

Residents can plan routes, view public conditions and submit reports without creating an account. Staff use an individual high-entropy credential issued by the operator. Browsers exchange it for an eight-hour HttpOnly, SameSite=Strict session cookie. The cookie is Secure in production. Revoking or rotating an individual credential invalidates existing sessions. A credential expires in at most 90 days. PostgreSQL holds token digests and account details. Each privileged request checks the live account, its role and the institution managing the selected area.

| Role | Permitted work in the managing institution's pilots |
| --- | --- |
| Resident | Public map and shared community intake |
| Surveyor | Inspection data and provisional field observations |
| Verification reviewer | Survey work, authoritative field checks, review and publish community contributions, add mapped facilities |
| Maintenance operator | Read inspection and case data, assign ownership and work orders, record work completion |
| Institutional administrator | All staff actions, plus the recent staff access ledger for the selected pilot |

An institution can manage several named pilots. A pilot can be claimed by one institution. Independent organizations that need private records on the same pilot require separate databases/deployments or a future explicit organization dimension on all domain tables. Publicly released facts and moderated guides remain available to residents citywide.

## Set up a local staff workspace

Start the existing PostGIS development database and run `npm run db:setup`. On an existing imported database, `npm run db:migrate` applies the additive schema. The old shared review key no longer grants access. Use separate least-privilege runtime and migration database accounts in production.

With authorized database access, run the following from the repository root. The institution and alias here are example identifiers.

```sh
node scripts/staff-access.mjs claim campus-example um-campus
node scripts/staff-access.mjs issue campus-example surveyor-01 surveyor 7 /tmp/townshipgo-surveyor-01.secret
```

The last argument must be a new file path in a private directory outside the source tree. The CLI opens it exclusively with mode 0600 and never prints its contents. Deliver it directly to the intended person through the institution's secure credential channel, then remove the temporary copy. Each person needs a distinct alias. Choose a publishable alias because moderated local guides and reviewed cases can display it. People should enter incident and field notes without names, contact details or personal routines.

Open the server's verification page or dashboard, select the claimed pilot, and sign in. Configure HTTPS for deployment. When a reverse proxy rewrites the hostname or scheme, set server-only `TOWNSHIP_PUBLIC_ORIGIN` to the canonical public HTTPS origin without a trailing slash. API clients can supply their individual credential as a Bearer token on approved endpoints. UI session state is represented by an HttpOnly cookie. An institutional administrator can inspect the latest 50 authorized write/export and administration requests using **View recent staff access**. The ledger records permission granted for the request, including requests whose payload later fails validation. Domain record histories establish committed changes.

Reissue for the same institution and alias using a new output path to rotate the token immediately or change the role. Keep previously used aliases assigned to the same person to preserve audit history.

```sh
node scripts/staff-access.mjs revoke campus-example surveyor-01
node scripts/staff-access.mjs cleanup
```

Run cleanup daily to remove expired sessions and short-lived rate-limit counters. Cookies and personal credentials stop authorizing requests when their deadlines pass, independently of cleanup. Publish internal staff aliases, delegation procedures and a responsible revocation contact to your facilities team. Institutional SSO, MFA and account provisioning through a campus identity provider still require integration and pilot approval.

## Data handling and operations

- Validate records server-side. Public walking-data queries expose condition values, dates, expiry and status. Staff-only reads can include source notes and staff attribution. Institutional targets and casework are scoped to the selected pilot. The static export uses archived public inputs and has no staff API.
- Public intake and staff sign-in have atomic, shared 15-minute database rate windows. A private ingress can additionally enforce a smaller per-client limit when it overwrites a configured single-IP header on every request and direct application ingress is blocked. Leave `TOWNSHIP_CLIENT_IP_HEADER` unset otherwise. The application stores a keyed digest of that address for a short window. It never trusts client-supplied forwarding headers by default. A coarse bucket limits each intake across the whole service. Monitor 429s at the gateway and tune before larger rollout. These counters provide load control alongside human moderation.
- Keep tokens outside URLs, analytics, build arguments and client-side settings. Use Azure Key Vault or a deployment secret reference for the database URL. Configure monitoring for `/api/health`, database availability, request latency and HTTP status counts. Exclude request bodies, cookies, Authorization headers and exact resident coordinates from infrastructure logs.
- Define an institution-approved retention period for incident narratives, private evidence, access logs and backups before collection. The supplied cleanup handles transient access records. Preserve the integrity of time-bound field observations and case history. Restrict exports to authorized staff. Review expiring tokens, staff departures, backup access and access-log retention at least monthly.
- Take an encrypted, access-controlled PostgreSQL/PostGIS backup with the managed backup service or `pg_dump --format=custom`. Use a connection service or protected credentials file to avoid putting secrets in shell history. Capture the matching graph release manifest and source checksums. Record the backup time, PostgreSQL/PostGIS version, recovery owner and retention expiry.
- Perform a restore drill in a separate empty database with a compatible PostGIS version. Restore with `pg_restore --exit-on-error --no-owner`, apply the matching app revision's migration and compare area/dataset IDs, counts of cases, verification history, staff area ownership and representative routes. Revoke or rotate recovered staff credentials and sessions before enabling staff access to a restored service. Confirm health and staff isolation before a controlled cutover. No restore or deletion is performed by the application.

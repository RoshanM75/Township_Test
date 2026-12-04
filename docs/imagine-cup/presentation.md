# Presentation and evidence guide

### Six-slide pitch

| Slide | Point to make | What to show |
| --- | --- | --- |
| 1. One everyday journey | “Could I get to the clinic through this entrance today?” Show the constraints the person selected. | One real archived route and its evidence state. Introduce the walker as an illustrative scenario. |
| 2. The missing operational decision | A facilities team has a fixed budget and several candidate repairs. Fixing either half of an inaccessible connection may unlock nothing. | Two candidate projects, their mapped targets, an operator-supplied cost and the shared destinations they affect. |
| 3. The product | A specific gap creates a site inspection. A report is reviewed, assigned, physically rechecked and reflected in routing. | The queue, the target and its history. Label hypothetical and observed values on every slide. |
| 4. Technical contribution | The optimizer recomputes reachability on a changed graph for the selected profile and origin. Photo assistance generates an editable draft. | Before/after, exact or approximate search label, independent photo evaluation requirements and current unknowns. |
| 5. Who buys | Campus facilities and accessibility teams would pay for decisions, verification and accountability. Resident navigation stays free. | A named customer *role*, acquisition assumptions and the questions still to test about pricing and fieldwork costs. |
| 6. The ask | Support an authorized corridor study, label a held-out photo set and measure one real repair before expanding. | Future targets, supervision, work-order owner, evidence required and proposed use of funds. Use actual quotations to justify an amount. |

### Two-minute-thirty-second demonstration

Use the local archived demonstration. Verify it once in the actual presentation build, and keep the release ID visible. Paths below are relative to the app base (the GitHub Pages prefix is `/Township_Test`).

| Time | Action and narration |
| --- | --- |
| 0:00–0:25 | Open `/demonstration`. Select the mapped baseline. “We are in Bangsar in the archived Central KL graph. This wheelchair-profile calculation starts at a mapped point at noon MYT on 25 November 2026 and allows ten minutes. Look at the barrier and the baseline list.” |
| 0:25–0:50 | Open the linked reporting or verification flow for mapped segment `7332149513152`. “The report points to this exact connection. A user can describe it manually or review a photo suggestion. A photograph cannot supply a measured gradient.” Keep the form a draft. Use an authorized, non-identifying image only if the audience and media permissions allow it. |
| 0:50–1:10 | Show `/verification?area=um-campus#survey`. “This separate campus workspace directs a surveyor to a particular field on an important journey. The reviewer records the source, date, measurement and expiry.” Explain the area switch explicitly. |
| 1:10–1:55 | Return to the Bangsar comparison. Toggle the hypothetical step-free alternative. “This archive goes from 11 to 14 reachable places. Klinik Pergigian Bandar is one of the three additions.” Point to the clinic in the result list. Open `/dashboard?area=pasar-seni&demo=bangsar&section=impact`. Show a package comparison. If a cost is unknown, leave it out of ranking or enter an explicitly labelled exercise budget and cost. “These are scenario assumptions. The campus must establish feasibility and obtain a quote.” |
| 1:55–2:20 | Show `/dashboard?area=um-campus&view=repairs` on a server with an authorized review session if available. Explain the case timeline, assignment, completion and reinspection. If it contains zero cases, show that state and identify what evidence is missing. |
| 2:20–2:30 | Close with the decision the sponsor can make and what remains to prove. “Our next milestone is a measured repair and a repeat journey with consenting users.” |

The static demonstration can run without a shared database. Save a recording of your own rehearsal with the archive release and environment identified if the live server will be unavailable. Never stage real reports in an institutional system just for a presentation.

### Judge questions

| Likely question | Concise answer | Evidence to have ready |
| --- | --- | --- |
| Why wouldn’t a campus just use Google Maps and a ticketing system? | They handle navigation and work orders. Our decision links a measured barrier to the particular destinations it disconnects, compares packages, and can be repeated after the work. | Real target ID, matched graph, case history and a named campus decision maker when authorized |
| How do you avoid double-counting? | Run the graph again with the whole eligible package. A destination accessible by two repaired paths remains one destination for the same profile and starting point. | Overlap and joint-dependency regression results and the per-profile/per-origin table |
| Could you optimize for the busiest, most mapped neighbourhood and ignore everyone else? | Compare the outcomes for each selected profile and origin. Show who still gains nothing. Include an underserved corridor in the same decision and test sensitivity to weights. | Scoring rule, inputs, unsupported fields and distribution of gains |
| Are the simulated gains proof of social impact? | A gain is a change in network reachability under declared inputs. We need current measurements, completed works and consented repeat journeys to report improvement in people's experience. | Separate scenario and observation records, archive version, matched pre/post results |
| What if someone reports a false obstruction or the AI is confident and wrong? | The draft is editable and can abstain. The operator can review duplicates and request a field check. Verification is a separate human action for a specific field. | Wrong or ambiguous image test, review history, expiry and example of manual fallback |
| What is the AI accuracy? | Real-world accuracy remains to be established on independently labelled, authorized photographs held out by site. Show measured precision, recall, missed hazards and abstentions when that study is complete. | Model revision, label guide, test manifest, per-class counts and uncertainty intervals |
| How much does a kerb ramp cost? | It depends on the design, site and procurement record. An unknown price stays unknown. The operator can supply a dated estimate or actual cost and rerun the comparison. | Source, date, scope, feasibility and sensitivity to cost changes |
| How can this be defensible with open-map data? | Open geometry helps a new campus get started. The recurring operating relationship, fresh inspections, history of repairs and measured consequences are the assets that take time to reproduce. | Retention of participating operators, evidence freshness, repeat inspections and future renewal evidence |
| What role does Microsoft technology play? | The app can run in a private Container Apps environment with PostGIS, and an institution can opt into a Foundry photo assessment and Speech. The local workflow remains available. | Deployable template and adapter, access and consent flow. A real Azure test requires approved resources and credentials. |
| Does this meet this year's eligibility rules? | The team must check the current official rules for its members, entry and technology requirements. This repository provides engineering and evaluation material. | Dated official rules and actual configuration and usage evidence from an authorized team |
| What would justify the next investment? | One signed site, repeatable field checks, a costed infrastructure decision and one independently rechecked journey improvement would make a stronger case than download counts. | Pilot agreement, budget owner, work orders and actual measured results. [Pilot framework](pilot-protocol.md) |

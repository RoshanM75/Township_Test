# Campus pilot protocol and blank instruments

**Research question.** Within one authorized UM corridor, can residents identify a usable journey or a specific gap in the evidence, and can facilities staff choose and recheck a repair that improves everyday access?

### Proposed targets

These are targets for a future, mentor-supervised pilot. Record achieved counts and withdrawals separately.

| Target | Counting rule and evidence |
| --- | --- |
| One confirmed institutional pilot | Written authorization naming site, team, responsibilities, permitted activities, decision dates and data steward |
| 15–25 consenting participants | Counts of participants who chose each task. Keep identity and consent records with the authorized coordinator. |
| 30 representative journey scenarios | Unique pre-registered origin, destination, time, requirements and return condition. Record incomplete, disconnected and no-match outcomes. |
| 200 or more critical observations | Distinct target–field–time records with source, reviewer and valid interval. Publish separately the number of unique targets and current fields. |
| 200 or more independently labelled photographs | Licensed, consented images with independent reference labels. Document overlap by site and repeated views, and the held-out test count. |
| At least one real before/after improvement | Linked work order, timely measurement of the same field before and after, and a consented matched journey or a recorded reason why a repeat was infeasible |

### Start with the UM worklist

Open `/verification?area=um-campus#survey`, choose a mapped starting point and request the ranked survey visits. The analysis considers a bounded sample of nearby essential-service types and replays mobility-constrained journeys. Inspect the actual paths and fields associated with a priority, export the selected geometry or worklist, and assign it to authorized staff. When an employee completes a check, record the method and review the expiry. Keep unassessed fields outside the calculation denominator, and report how the sample was selected. A popular origin or an incomplete map can conceal an underserved corridor.

### Authorization record

Copy these fields into the institution's approved research system. Keep identifiable information and raw evidence out of the public repository.

| Field | Complete before collection |
| --- | --- |
| Institution, sponsor, facilities owner, accessibility representative and supervising mentor | |
| Corridor boundary, target IDs, permitted visit times and site access restrictions | |
| Research or ethics approval reference, contact for concerns and withdrawal | |
| Tasks approved for participants and staff, accessibility accommodations and stop conditions | |
| Permission to observe infrastructure, authorization for photographs and permitted uses | |
| Data controller, access roles, storage location, retention end date and deletion responsibility | |
| Consent procedure, including additional permissions required by the institution for minors | |
| Account revocation, incident response, who can authorize actual repair work | |

### Matched journeys

1. With the facilities team, identify representative origins and essential destinations. Sample different entrances, ordinary and busy hours, weather exposure, rest requirements, step-free needs and disconnected paths. Keep several scenarios in which an honest “unknown” or “no matching route” is the correct result.
2. Freeze graph release, simulation date, profile, origin, departure, time limit and entrance target. Record field conditions and which requirements are hard. Avoid collecting home addresses, regular travel histories or diagnoses.
3. Ask participants to plan a journey and explain what they understand about the access information. Offer a desk-based walkthrough, accessible format, an accompanying person and the option to skip questions or stop. A trained site lead decides which physical routes are suitable. Never use a participant to discover whether an unsafe section is passable.
4. Before funding a project, save the simulation inputs and proposed gains, actual cost source, alternatives and uncertainty. Only a facilities team acting under its normal approval process may carry out works.
5. After work completion, record a new, dated field observation and match the original scenario. Record unrelated closures, weather, changed hours, memory and learning effects, source release changes and differences in participant requirements. If the route gained access in a model only, label the result accordingly.
6. Report totals and reasons for missing data. Avoid treating multiple journeys by one person as independent participants. Share aggregate results with accessibility representatives for interpretation and document corrections.

**Blank journey record**

```csv
scenario_code,release_id,origin_target,destination_entrance,profile_requirements,departure_myt,time_limit_min,return_required,period,case_id,model_result,critical_unknowns,consented_attempt,observed_result,assistance_requested,elapsed_min,changes_or_reason_missing
```

**Blank field card**

| Capture | Details to check on site |
| --- | --- |
| Record identity | Area, graph version, target type and ID, exact point, direction of travel, Malaysia local time and source reference |
| Path and kerb | Surface, obstruction, measured clear width in metres, longitudinal gradient in percent, kerb height in the recorded unit, landing and step count if applicable |
| Crossing | Actual movement and both kerb ends, tactile continuity and condition, audible signal observed during a complete cycle, wait or phase timing only when measured |
| Building, entrance or lift | Door and level, step-free continuity to the public path, threshold or width if measured, opening conditions, actual service status at the time of inspection |
| Rest and shelter | Anchor on the path, approach, public access terms, seat availability, armrests/backrest, hours and whether roof cover was observed at the spot |
| Evidence quality | Instrument and unit, measurement or observation method, ambiguity, separate unmeasured fields, time and valid-until, authorized reviewer and recheck owner |
| Completion | Work order and before/after evidence references when applicable; screen sensitive images before any authorized transfer |

Take instrument readings only where staff have permission and appropriate conditions. A staff member who cannot observe a field can mark it unknown with a reason. Never derive dimensions from an ordinary photograph. Separate public evidence IDs from staff contact details and restrict raw files to the approved evidence store.

### Participant questionnaire

Ask after the task, offer English or Bahasa Melayu and allow free-text or spoken responses. Use anonymous study codes. For scale questions offer 1 (strongly disagree) through 5 (strongly agree) and “prefer to skip.”

1. Which destination and entrance did you expect to reach? Could you tell where your walk would start?
2. Which part of the suggested journey had current evidence? Which condition would you want checked before setting out?
3. “I could tell whether the route met my selected requirements.” Score and optional explanation.
4. “I could report a barrier at the correct location.” Score. Which control or word was difficult?
5. If there was no matching route, what did the explanation tell you? What did you do next?
6. Did the text size, contrast, screen reader, language, map controls or resting options make the task easier or harder?
7. What happened during the walk, if you chose to attempt it? What surprised you? Would you use this for this particular journey again?
8. What should the campus change first? What is one thing the application could show more clearly?

### Measures and reporting

| Measure | Denominator or comparison |
| --- | --- |
| Independent planning success | Participants completing the assigned task without facilitator intervention / attempts. Include failures and timeouts. |
| Evidence comprehension | Participants who correctly identified one checked condition and one unknown / participants given that scenario. State the scoring rubric in advance. |
| Current inspection coverage | Current field-verified target–field pairs / requested target–field pairs in the frozen pilot scope, by essential journey and requirement |
| Report processing | Median and range for report-to-first-confirmed-check and check-to-repair-completion, with eligible case count. Report unresolved cases and their ages separately. |
| Journey outcome | Same-profile essential targets newly reachable in the model; separately, observed successful attempts / agreed attempts before and after. Report the denominator for each profile and origin. |
| AI audit | Per-class accuracy breakdown and abstentions on a held-out, independently labelled set. Review failure clusters and underserved sites. [AI protocol](ai-auditor.md) |

Record unintended results, including increased detours, disagreement about labels, insufficient data and people whose preferred route became ineligible. One corridor or a successful rewalk cannot establish citywide validity.

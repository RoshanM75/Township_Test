# From a report to a measured change

Open **Operator workspace → Queue** for real cases. **Repair optimizer** is the separate place to compare proposals. Shared case history requires the server application and an authorized staff account for the selected area.

## Field workflow

1. A resident reports a condition on a mapped path, crossing or facility. Staff can link an unreviewed repeat to an older open case for the same issue at the same target. The original remains visible to residents and routing.
2. A reviewer opens **Case evidence → Open field observation form**. Record the adverse condition, observation time, expiry, field sheet reference and a verified site visit on the exact target. Return to the case to mark it checked. Staff can dismiss unsupported reports with a review note. Free-text report descriptions and review notes are visible in the authorized workspace.
3. Assign responsibility, a deadline and, when available, a work order. A budget scenario uses operator-supplied costs. Newly reported physical problems start with an unknown cost. Historical example estimates may still appear in older records.
4. Before work is recorded as complete, an authorized reviewer can log a baseline journey under **Case evidence → Witnessed journeys**. Select two public mapped places, the walking profile and time budget. Log the observed outcome and an anonymous field sheet reference. An observer can record an impassable barrier without attempting it.
5. A maintenance operator logs completion. The timestamp and staff account are saved. The verified hazard continues to affect routing while awaiting reinspection.
6. A reviewer records a new, current, verified site visit covering the same target and condition after work completion. In Queue, **Accept site reinspection** binds the observation, closes the case and clears its hazard in one transaction. An unresolved or unrelated observation, an expired check, a community report or a photograph alone cannot release the restriction. Other open reports on the same target continue to apply.
7. Under **Closed cases and witnessed outcomes**, repeat the baseline journey after the accepted site reinspection. Activity displays changes for paired walks and the number of distinct destinations newly reached. Any change in profile, endpoints or time budget requires a separate comparison.

| Infrastructure issue | Required on-site condition before work | Required on-site condition after work |
| --- | --- | --- |
| Blocked walkway or access point | Path closed or facility unavailable | Same path open or facility available |
| Missing kerb ramp | Ramp missing at a mapped path kerb, or access point lacks step-free entry | Ramp present or access point step-free |
| Lift outage | Lift unavailable at the entrance | Lift available at that entrance |
| Broken pavement | Uneven or broken surface on the reported target | Smooth surface on that target |
| Faulty light | Reported light inoperative | Reported light working |
| Missing shade | Direct sun at observation time | Shade at the target within one hour of the original time of day |

A shade-map correction and a field-check request retain their information-review workflows. A correction updates only the recorded condition. A checked field request may be resolved without a physical work order.

## Reading the outcomes

Activity reports a median from report creation to the first linked adverse field observation, and a median from that field observation to logged work completion. Each has its own sample size and selects cases by the ending event in the requested period. A separate count records accepted reinspections. Historical cases closed before linked site checks were introduced retain their original history and are excluded from the paired field metrics.

A matched field walk uses the same case, origin, destination, profile and time budget in both phases. Staff can record one observation per phase for those settings. Matching ignores participant identity. Count gains and losses separately and state the number of pairs. A single newly reached destination may occur in several journeys. Time of day, weather, effort and intervening works may also affect the observed outcome. These records describe the witnessed journeys. A causal claim or an estimate of residents served needs additional study.

Use the pilot consent and supervision protocol. Store the anonymous field sheet reference, outcome and public endpoints only. Keep names, medical details, private home coordinates and identifying photos outside the form. The database integration tests use synthetic cases and participants are never recruited by the test suite.

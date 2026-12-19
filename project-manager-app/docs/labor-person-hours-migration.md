# Labor contract: person-hours as the canonical unit

Two independent analyses (local work and an external review) found the same defect and proposed compatible contracts; this document describes the merged result.

## The defect
`estimateLabor()` used `baseHours` as total effort for the schedule (`days = ceil(hours / (8 × crew))`) but as per-member hours for the cost (`hours × crew × rate`). Both cannot be right; one of the two was wrong for every trade.

## Contract (`packages/tools/src/core/labor-engine.ts`)
`hourUnit` states what `baseHours` means:

| hourUnit | baseHours is | personHours | elapsedHours | days |
|---|---|---|---|---|
| `person` (default) | total effort | hours | hours / (crew × productivity) | ceil(elapsed / 8) |
| `crew` | elapsed time of the whole crew | hours × crew | hours | ceil(hours / 8) |
| `legacy-crew` | like `crew`, hours never calibrated; adds a "sin calibrar" note | hours × crew | hours | ceil(hours / 8) |

`laborCost = paid person-hours × individual rate`, never multiplied by crew again. `productivityFactor` (0, 1], default 1, applies to `person` only. Invalid input (non-finite amounts, negative rate, unknown unit) throws `RangeError`.

Check: 2 workers at $28/h, 16 person-hours = $448 and 1 day; 16 crew-hours = $896 and 2 days.

## Audit of the 24 callers
| Engine | Unit | Basis |
|---|---|---|
| `labor`, `project-manager` | `crew` | hours are shift / travel / cleanup time and crewSize is an input: elapsed crew time (verified from the formula) |
| `siding` | `crew` | the engine's own description (external review) |
| `cleaning` | `crew` | the code describes the crew finishing in `estimatedHours`; **unresolved**: the crew size is derived from the same hours, which points to effort. Legacy cost kept (the higher-cost reading); needs field calibration |
| 18 other trades | `legacy-crew` | formulas built from area × production rates that are not documented as per-person or per-crew; cost kept, duration is now elapsed time, flagged uncalibrated |
| `concrete` | inline formula, not routed through `estimateLabor` | unchanged; still to migrate |

A warning note does not block publishing by itself. `legacy-crew` trades must not be used to promise dates or prices until calibrated.

## Consequence
The unit of each trade is a calibration question, not something the code can prove. Until production rates are measured (finished units per person-hour with the people who did the work), durations from these engines are tentative.

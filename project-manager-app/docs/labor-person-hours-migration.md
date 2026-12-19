# Labor contract: person-hours as the canonical unit

Status: contract added, **one trade migrated (cleaning)**. All other trades keep their legacy numbers until their hour formula is verified.

## The problem

`estimateLabor()` (`packages/tools/src/core/labor-engine.ts`) used one input, `baseHours`, in two incompatible ways:

| Output | Formula | Treats `baseHours` as |
|---|---|---|
| `days` | `ceil(hours / (8 × crewSize))` | total effort (person-hours) |
| `totalCost` | `hours × crewSize × rate` | hours **per crew member** |

If `baseHours` is total effort, the cost is multiplied by `crewSize` twice (once inside the hours, once in the formula). If it is per-member hours, the schedule divides by `crewSize` twice. Both cannot be right.

## The contract

Canonical unit: **person-hours**.

```
personHours   = total labor effort
elapsedHours  = personHours / (crewSize × productivityFactor)
laborCost     = (personHours / productivityFactor) × hourlyRate
```

`productivityFactor` is in (0, 1]; **1 = proportional productivity** (the default), where the user-approved formulas hold exactly: `elapsedHours = personHours / crewSize`, `laborCost = personHours × hourlyRate`. A factor below 1 models diminishing returns (longer elapsed time, more paid person-hours). Invalid values fall back to 1.

`LaborEstimate` gained optional fields `hoursBasis`, `personHours`, `elapsedHours`, `laborCost`, `productivityFactor`. Existing fields (`hours`, `crewSize`, `days`, `ratePerHour`, `totalCost`) keep their names.

## Compatibility

`LaborProfile.hoursBasis` selects the unit of `baseHours`:

- omitted / `"per_crew_member"` (**default, legacy**): `hours`, `days` and `totalCost` are byte-identical to before. The new fields are filled to describe what the legacy cost actually pays for (`personHours = hours × crew`).
- `"person_hours"`: canonical behaviour. `hours` = person-hours; `totalCost = laborCost`.

Only degenerate input differs: a non-finite `baseHours` now yields 0 instead of NaN.

## Audit of consumers (units verified before changing anything)

The shared function is called by 24 trade engines; `concrete` re-implements the same formula inline. Hours are declared nowhere, so the unit was inferred from how each formula is built.

| Engine | `baseHours` is built from | Crew size is | Verdict |
|---|---|---|---|
| **cleaning** | area, rooms, add-ons (no crew) | **derived from the hours** (>8 h → 3, >4 h → 2) | **person-hours: migrated** |
| `labor`, `project-manager` | `shiftHours`, `cleanupHours`, `travelMinutes`, … per shift | an **input** | **per-member hours: legacy is correct. Do NOT migrate** |
| deck, drywall, fencing, flooring, insulation, landscaping, masonry, painting, tile, windows-doors, roofing, solar, demolition, carpentry | area / production-rate formulas | derived from area | probably person-hours; production rates not declared → **unverified, not migrated** |
| bathroom, kitchen, siding, hvac, plumbing, electrical | task-hour sums | scope / input flags | **unverified, not migrated** |
| concrete | area formulas (inline cost formula, bypasses `estimateLabor`) | derived from area | **unverified, not migrated** |

Why not migrate the rest now: the `labor` and `project-manager` engines are the counter-example (hours are per shift, per worker), so a blanket change would under-price them by a factor of `crewSize`. For the area-driven trades, the sensitivity is a factor of `1 / crewSize` (2–4× lower labor) on every quote; that is a pricing decision that needs a production-rate source, not a refactor.

To migrate a trade: confirm its production rates are per person, add `hoursBasis: "person_hours"` to its `estimateLabor` call, update its expected numbers in tests, run `packages/tools` tests, compare before/after with a sweep of the engine over the same input grid.

## Cleaning: measured effect (same 3,840-input grid before and after)

| | Before (hours × crew) | After (person-hours) |
|---|---|---|
| Critical (net revenue or price below direct cost) | 1,623 (42.3 %) | 34 (0.9 %) |
| Below full cost | 721 | 26 |
| Margin below target | 632 | 230 |
| Acceptable | 864 | 3,550 |

The quoted price (`costs.total`) is unchanged for every input: only the direct-cost reference moved. The remaining 34 critical cases are real: small `standard` / `commercial` jobs whose minimum hours cost more than the per-sqft service charge.

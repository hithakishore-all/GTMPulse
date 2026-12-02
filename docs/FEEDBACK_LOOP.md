# Feedback Loop

**Everyone retrains quietly. Feedback Loop proposes every change with the buyer evidence behind it, a person approves it, and a holdout proves it worked.**

Feedback Loop is the learning half of GTM Pulse. It reads what Pulse measured (buyer signals, seller overrides with their reasons, play results) and proposes small, capped changes to how the toolkit recommends:

| Target | Setting | Learns from | Owner |
| --- | --- | --- | --- |
| Account Focus | Priority weight per industry | Positive-reply rate of outreach sent | RevOps (Jordan Blake, `R01`) |
| Buying Group Intelligence | Persona weight (per industry or all) | Positive replies per contact recommended, buyers asking for that persona in GTM Pulse, "Wrong persona" overrides | RevOps (`R01`) |
| SalesLore | Play weight per industry | Meeting rate per play used | Enablement (Nora Quinn, `R02`) |
| GTM Orbit | Follow-up cadence | Canary results only | RevOps (`R01`) |

## The loop

1. **Measure.** GTM Pulse records each recommendation's outcome. Holdout (shadow-mode) observations are left out of the learning.
2. **Propose.** For each setting, compare its rate with the baseline of its peers. A change is proposed only when the 80% interval clears the baseline. The step is damped (×0.25) and **capped at ±20%**. The card shows the uncapped value too.
3. **Stop instead of guessing.**
   - Under 20 recommendations → **needs more data**, with how many more.
   - A protected segment (strategic named accounts) → **blocked**, and its floor holds.
   - Fewer than 3 evidence IDs → **blocked**.
   - Stale contacts clustered on one data provider → a **data fix** for BGI, not a persona change.
4. **Approve.** Only the owner of that product's settings can approve, edit or dismiss (with a reason). Nothing changes on a schedule.
5. **Canary.** An approved change becomes a hand-off with `canary: 0.5`: it applies to half of new recommendations.
6. **Keep or roll back.** After 21 days Pulse compares treated with control. If the 80% interval of the difference is above zero → **keep**. Otherwise → **roll back** to the previous value.

Evidence is shown on every card: the rate vs baseline with counts, buyer quotes with evidence IDs (including GTM Pulse signals such as Northwind's request for its VP of Operations), seller override reasons, and **counter-evidence**. For example, a buyer asking for the persona that's being demoted is shown so the owner can weigh it.

## Demo records

| # | What you'll see | What it proves |
| --- | --- | --- |
| FL-P01 | Promote **VP of Operations in Logistics** 1.00 → 1.18; evidence includes Northwind's reply (EV-REPLY-RP0068) | Buyer words become learning |
| FL-P02 | Demote **Head of Procurement** 1.00 → 0.80 (capped from −25%); 14× "Wrong persona" overrides; one buyer quote shown as counter-evidence | Seller override reasons become learning, honestly |
| FL-P03 | Promote **Energy accounts** 1.00 → 1.07 | A small, uncapped step |
| FL-P04 | Promote **Biotech accounts** 1.00 → 1.20 (capped from +26%) | The cap |
| FL-P05 | Promote the **"Security-first discovery" play in Healthcare** 1.00 → 1.14 (owned by enablement) | Plays, and a second owner |
| Needs more data | **Education accounts**: 5 outreach, 14 more recommendations needed | Stop rule |
| Blocked | **Insurance accounts** would drop below the strategic floor | Protected segment |
| FL-D01 | 19 of 23 "Contact left the company" overrides came from **Provider B** | Fix the data, don't learn from it |
| C-07 canary | CFO in Financial services: treated 29.0% vs control 15.5% → **keep** | Proof with a control |
| C-09 canary | Follow-up cadence 3 → 2 days: treated 14.3% vs control 16.7% → **roll back** | Changes that don't help come out |

## Where to use it

- **Web console:** the **Feedback loop** tab. Set **Viewing as** to *Jordan Blake (RevOps lead)* or *Nora Quinn (Enablement lead)* to approve.
- **Slack:** `/pulse loop`. Map your Slack user to `R01` or `R02` in `PULSE_SLACK_OWNERS` to get buttons.
- **Claude:** the `feedback_loop` tool in the GTM Pulse extension ("why is VP of Operations being promoted?", "did the cadence change work?").
- **Postgres:** `gtm_pulse.v_loop_proposals` (latest proposals with evidence) and `gtm_pulse.v_policy_changes` (every approved change, keep, rollback and data fix). Both are readable by the app role and by Claude's read-only role.

## Rules (in `config.loop_policy.rules`)

| Rule | Default | Meaning |
| --- | --- | --- |
| `max_step` | 0.20 | Largest change per proposal |
| `damping` | 0.25 | Share of the observed relative difference turned into a step |
| `min_sample` | 20 | Recommendations needed before any proposal |
| `min_evidence` | 3 | Evidence IDs needed on a proposal |
| `z` | 1.28 | 80% intervals (Wilson for rates, normal for canary differences) |
| `canary_share` | 0.5 | Share of new recommendations that get an approved change |
| `canary_min_days` | 21 | Days before a canary is reviewed |

All values are proposals to confirm in a pilot. The data is synthetic and fictional.

# Architecture decision records

Significant decisions, one file each, numbered in order. The initial decisions are summarised
in [PLAN.md §11](../PLAN.md#11-decision-log); new ones are recorded here.

| ADR                                           | Decision                        | Status   |
| --------------------------------------------- | ------------------------------- | -------- |
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions   | Accepted |
| [0002](0002-http-api-conventions.md)          | HTTP API conventions            | Accepted |
| [0003](0003-job-protocol.md)                  | Job protocol (core ↔ engine)    | Accepted |
| [0004](0004-engine-install.md)                | Installing the engine on demand | Accepted |
| [0005](0005-audio-model.md)                   | The audio model and fusion      | Accepted |
| [0006](0006-beats-and-sections.md)            | Beats, bars and sections        | Accepted |

## Template

```markdown
# NNNN. Title

- Status: proposed | accepted | superseded by NNNN
- Date: YYYY-MM-DD

## Context

What forces the decision: the problem, constraints and options considered.

## Decision

What we chose.

## Consequences

What becomes easier or harder, and what we will need to revisit.
```

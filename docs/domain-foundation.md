# Wealthsync Phase A Domain Foundation

This project starts with backend truth. The schema in `prisma/schema.prisma`
defines the core entities and the relationships that later services, APIs, jobs,
and UI screens must use.

## Core Rules

- One email maps to one `User` through `User.email @unique`.
- A user has at most one active joint workspace through `User.activeJointWorkspaceId`.
- A joint workspace is limited to two active users by the workspace service using
  `WorkspaceMember.status`.
- Active users in the same joint workspace can read all workspace records.
- Shared debts and investments are editable by both active joint users.
- Personal debts and investments are editable by the owner unless `accessMode`
  is `UNLOCKED`.
- Payment planning is per `PaymentCycle`; the split lives in `PaymentPlan` and
  `PaymentContribution`, not on `Debt`.
- Debts and investments store original currency values and workspace base
  currency values.
- `Workspace.baseCurrency` is the currency for totals, graphs, and projections.

## Service-Level Constraints

Some invariants depend on status-filtered uniqueness and are intentionally
enforced in services because portable Prisma schema constraints cannot express
partial unique indexes across all supported databases:

- Only one active joint workspace per user.
- Maximum two active members for a joint workspace.
- Pending invite idempotency for the same workspace and email.
- Permission checks for personal versus shared records.

These are not optional business rules. Phase B services must enforce them before
exposing write APIs.

# money-wise-backend

## Roles
- **Admin** – manages config (`PUT /api/config`), manages users (`/api/admin/users…`), can edit/delete any expense.
- **User** – adds expenses; can edit/delete only their own. Everyone sees all expenses.
- Public registration is **disabled**; admins create users via `POST /api/admin/users`.
- Each expense records `createdBy` / `createdByName` server-side (never taken from the request body).
- Deactivated users (`isActive: false`) are logged out immediately and cannot log in; their expenses keep their name.

## Admin API (`/api/admin`, admin only)
| Method | Path | Body |
| --- | --- | --- |
| GET | `/users` | |
| POST | `/users` | `{ name, password (min 8), relation, isAdmin? }` |
| PATCH | `/users/:id` | `{ relation?, isAdmin?, isActive? }` |
| POST | `/users/:id/reset-password` | `{ password }` |

Also: `PUT /api/expenses/:id` (author or admin), `GET /api/auth/me`.

Profile (own account): `PUT /api/auth/avatar` `{ avatar: "data:image/jpeg;base64,…" }` (JPEG/PNG/WebP, ≤ ~60 KB), `DELETE /api/auth/avatar`, `POST /api/auth/change-password` `{ currentPassword, newPassword }`.
`GET /api/users` returns `{ id, name, avatar }` for everyone (used to show who added an expense).

## One-off scripts (production rollout)
Back up the database first (Atlas snapshot or `mongodump`). Scripts read `MONGODB_URI` from `.env`.

```bash

node scripts/migrate-legacy-expenses.js Mahendar         # DRY RUN: counts only
node scripts/migrate-legacy-expenses.js Mahendar --apply # attribute old expenses to Mahendar
```
The migration only touches expenses without `createdBy`, is safe to re-run, and does not change `updatedAt`.

> Do not run `seed.js` against a real database: it deletes all expenses and config.

# ITI Room Reservation — Node.js Backend (Vercel Ready)

## Tech Stack
- **Runtime:** Node.js (ESM) on Vercel Functions (Fluid Compute)
- **Framework:** Express 5 (`server/app.js`, exported at `api/index.js`)
- **Database:**
  - **Production / Vercel:** PostgreSQL (`pg` + `@vercel/functions` `attachDatabasePool`) via `DATABASE_URL` or `POSTGRES_URL` (Neon Postgres, Prisma Postgres, or Supabase Postgres)
  - **Local Development:** Built-in `node:sqlite` (`server/local.db`) automatically when `DATABASE_URL` is not set
- **Authentication:** Email & Password with `bcryptjs` + JWT (`jsonwebtoken`)
- **Roles:** `Admin`, `Staff`, `Student`
- **Email (Optional):** `nodemailer` SMTP when `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` are configured

## Endpoints
- `GET /api/health`
- `/api/Auth/*` (`register`, `login`, `confirm-email`, `me`, `logout`, `users`, `users/:userId/role`)
- `/api/Room/*` (`Get_All_Rooms`, `Get_Room_By_Id`, `Get_Rooms_By_Type`, `Create_Room`, `Update_Room`, `Delete_Room`, `ToggleStatus/:id`)
- `/api/Reservation/*` (`POST /`, `PUT /:id`, `DELETE /:id`, `approve/:id`, `reject/:id`, `pending`, `rejected`, `me`)
- `/api/Notification/*` (`GET /`, `PUT /:id/read`, `PUT /mark-all-read`)
- `/api/Reports/*` (`reservations_report`, `room_usage_report`)

# Local development setup

Everything runs on your own machine against your own empty Postgres. You don't need anyone
else's database credentials: `docker-compose up` creates the local database with the user and
password already in `docker-compose.yml`.

## 1. Configure

```bash
cp .env.example .env
```

In `.env`, set `JWT_SECRET` to a random value (for example `openssl rand -base64 48`).
Set `INTERNAL_SERVICE_KEY` to a separate random value generated with `openssl rand -hex 32`. Compose requires both settings.

Leave `RESEND_API_KEY` blank. With no key, the app logs and skips every email instead of
sending it. That matters once you import real member data.

## 2. Start the backend

```bash
docker-compose up -d
```

On the first start, Postgres builds the schema by running every file in `database/migrations`
in order. If an earlier attempt failed partway through, wipe the half-built database and
start again:

```bash
docker-compose down -v
docker-compose up -d
```

## 3. Start the frontend

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. It talks to the gateway on http://localhost:8000.

## 4. Make yourself an admin

A fresh database has no users. Sign up at http://localhost:5173/referee/signup, then grant
that account ADMIN. Set both the role row and the legacy `users.role` column, because the
frontend reads both:

```bash
docker exec -it obhl-postgres psql -U obhl_admin -d obhl_db -c "
  INSERT INTO user_roles (user_id, role_id)
  SELECT u.id, r.id FROM users u JOIN roles r ON r.name = 'ADMIN'
  WHERE lower(u.email) = lower('you@example.com')
  ON CONFLICT DO NOTHING;
  UPDATE users SET role = 'ADMIN' WHERE lower(email) = lower('you@example.com');"
```

Log out and back in to pick up the new role.

## 5. Load data

- **Season:** Admin → Seasons. Create one and make it active.
- **Registration export:** Admin → Draft. The upload accepts `.xlsx` only, so open a CSV
  export in Excel and save it as `.xlsx` first. Column names are matched loosely. The Draft
  page has a template download that shows the expected columns.
- **Goalies:** Admin → Users → Generate Users → Import Goalies (CSV). Takes DaySmart's goalie report as it is.

## Useful commands

```bash
docker-compose logs -f api-gateway     # follow one service's logs
docker exec -it obhl-postgres psql -U obhl_admin -d obhl_db   # SQL shell
docker-compose down                    # stop, keeping the data
docker-compose down -v                 # stop and delete the local database
```

# SkillForge backend

The backend is a FastAPI service with an async SQLAlchemy data layer, Alembic
migrations, JWT authentication, and an OpenAI-compatible profile assistant.

All command blocks below start from the repository root. Backend blocks use
`Push-Location backend` and `Pop-Location` explicitly because Pydantic must load
`backend/.env`, Alembic must use `backend/alembic.ini`, and application imports
must resolve from `backend/`.

## Configuration

From the repository root, create the local configuration:

```powershell
Copy-Item backend/.env.example backend/.env
```

`backend/.env` is ignored by Git. It contains:

- `DATABASE_URL` — async SQLAlchemy PostgreSQL URL. The example matches the
  root Compose service.
- `JWT_SECRET` — required secret of at least 32 characters used to sign tokens.
- `FRONTEND_ORIGIN` — allowed browser origin for CORS.
- `LLM_BASE_URL` — base URL of the OpenAI-compatible model provider.
- `LLM_API_KEY` — required provider credential.
- `LLM_MODEL` — model name sent to the provider.

Replace all placeholder secrets before starting the service. Production and
any request containing real credentials or data require an HTTPS
`LLM_BASE_URL`. Plain HTTP is acceptable only for a localhost or trusted,
disposable development model service carrying no sensitive credential or
data. Do not commit `.env`, access tokens, API keys, or non-local database
credentials.

## Install and run

From the repository root, start PostgreSQL:

```powershell
docker compose up -d
```

Then create the virtual environment, install the backend, migrate the database,
and start the API:

```powershell
python -m venv backend/.venv
Push-Location backend
& .\.venv\Scripts\python.exe -m pip install -e ".[test]"
& .\.venv\Scripts\python.exe -m alembic upgrade head
& .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
Pop-Location
```

On Windows, the backend can also be started from the repository root by
double-clicking `scripts/start_backend.cmd`. The script prefers
`backend/.venv` when FastAPI and Uvicorn are installed, otherwise it falls
back to the `skillforge` Conda environment. Set `SKILLFORGE_PORT` before
running it when another port is needed.

`Pop-Location` runs after you stop Uvicorn with Ctrl+C. Activating the virtual
environment is optional; every command above calls its interpreter directly.

URLs:

- API: `http://localhost:8000`
- OpenAPI UI: `http://localhost:8000/docs`
- Health: `http://localhost:8000/api/v1/health`

The main API groups are `/api/v1/auth` and `/api/v1/profile`.

## Tests and migrations

From the repository root, run the complete backend test suite:

```powershell
Push-Location backend
& .\.venv\Scripts\python.exe -m pytest -q
Pop-Location
```

Apply every migration to the configured database:

```powershell
Push-Location backend
& .\.venv\Scripts\python.exe -m alembic upgrade head
Pop-Location
```

Create a migration only after changing the SQLAlchemy models. From the
repository root, generate it, review the generated file, and apply it:

```powershell
Push-Location backend
& .\.venv\Scripts\python.exe -m alembic revision --autogenerate -m "describe change"
& .\.venv\Scripts\python.exe -m alembic upgrade head
Pop-Location
```

## Resetting the local Compose database

> **Warning:** This permanently deletes the local PostgreSQL Docker volume and
> every user, profile, conversation, and message stored in it.

Run the destructive Compose command only from the repository root and only for
a disposable local database:

```powershell
docker compose down -v
docker compose up -d
Push-Location backend
& .\.venv\Scripts\python.exe -m alembic upgrade head
Pop-Location
```

Never run this procedure for a shared or production database.

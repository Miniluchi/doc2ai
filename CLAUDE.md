# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development Commands

### Quick Start (Recommended)

- **Complete startup script**: `./start.sh`
  - Stops existing containers
  - Rebuilds without cache
  - Starts in background
  - Shows real-time logs

### Docker (Containerized - Main Configuration)

- **Quick start**: `./start.sh` (equivalent to the complete sequence below)
- **Start**: `docker compose up -d`
- **Rebuild**: `docker compose up --build`
- **Stop**: `docker compose down`
- **Real-time logs**: `docker compose logs -f`
- **Complete rebuild without cache**: `docker compose build --no-cache`

### Local Development (if needed)

#### Backend (Bun/Express)

- **Install**: `cd backend && bun install`
- **Development**: `cd backend && bun run dev` (uses bun --watch)
- **Production**: `cd backend && bun run start`
- **Build**: `cd backend && bun run build` (tsc, outputs to dist/)
- **Database**:
  - `cd backend && bun run db:generate` (generate Drizzle migration)
  - `cd backend && bun run db:migrate` (apply pending migrations)
  - `cd backend && bun run db:studio` (database GUI)
  - `cd backend && bun run db:push` (push schema directly, dev only)
- **Linting**: `cd backend && bun run lint`
- **Testing**: `cd backend && bun test`

#### Frontend (React + TypeScript + Vite)

- **Install**: `cd frontend && bun install`
- **Development**: `cd frontend && bun run dev`
- **Build**: `cd frontend && bun run build` (includes TypeScript compilation)
- **Linting**: `cd frontend && bun run lint`
- **Preview**: `cd frontend && bun run preview`

## Architecture Overview

### Backend Architecture

The backend follows a layered architecture pattern:

- **`src/controllers/`** - HTTP request handlers and response formatting
- **`src/services/`** - Business logic and orchestration layer
- **`src/integrations/`** - External platform connectors (Google Drive, SharePoint)
  - Factory pattern: `DriveConnectorFactory` creates appropriate connectors
  - Base class: `DriveConnector` defines common interface
- **`src/converters/`** - Document conversion engines
  - Factory pattern: `ConverterFactory` selects converter by file type
  - Base class: `BaseConverter` defines conversion interface
  - Supports: DOCX/DOC → Markdown, PDF → Markdown
- **`src/middleware/`** - Express middleware (auth, validation, error handling)
- **`src/routes/`** - API route definitions
- **`src/config/`** - Configuration and database setup

### Frontend Architecture

React SPA using modern TypeScript patterns:

- **`src/components/ui/`** - shadcn/ui reusable components
- **`src/components/`** - Application-specific components
- **`src/hooks/`** - Custom React hooks for data fetching and state
- **`src/services/`** - API client and external service integrations
- **`src/types/`** - TypeScript type definitions
- **`src/pages/`** - Page components (AuthCallback)

### Key Data Flow

1. **OAuth Integration**: Users authenticate with cloud providers (Google/Microsoft)
2. **Source Management**: Connected drives are stored as `Source` entities
3. **Monitoring Service**: Polls sources for changes, creates `ConversionJob`s
4. **Conversion Pipeline**: Jobs processed through appropriate converter
5. **Storage**: Converted markdown stored locally, tracked in `ConvertedFile`

### Database Schema (Drizzle ORM)

Schema defined in `backend/src/db/schema.ts`. Migrations in `backend/drizzle/`.

- **Source**: Cloud drive configurations and credentials (encrypted)
- **ConversionJob**: Async conversion tasks with status tracking
- **SyncLog**: Audit trail of synchronization activities
- **ConvertedFile**: Index of successfully converted documents

## Integration Patterns

### Adding New Cloud Platform

1. Create connector in `backend/src/integrations/[platform]/`
2. Extend `DriveConnectorFactory` to handle new platform type
3. Implement OAuth flow in frontend with new auth button component
4. Add platform validation in `middleware/validation.js`

### Adding New Document Format

1. Create converter in `backend/src/converters/[format]Converter.js`
2. Extend `ConverterFactory` to map file extensions to converter
3. Implement `BaseConverter` interface with `convert()` method
4. Add format validation and MIME type handling

## Docker Architecture

### Services Stack

- **Backend**: Node.js/Express API (Port 3000)
- **Frontend**: React/Vite served by Nginx (Port 5173)
- **Redis**: Cache and job queue (Port 6379)
- **Database**: SQLite embedded in backend container

### Docker Features

- **Multi-stage build** for frontend (build → nginx)
- **Auto-migration** of DB on backend startup (Drizzle `migrate()` called in `initializeDatabase()`)
- **Persistent volumes** for storage, temp files and database
- **Network isolation** with `doc2ai-network`

## Environment Configuration

Configuration is centralized in `.env` at project root:

### Main Variables

```env
# Ports
BACKEND_PORT=3000
FRONTEND_PORT=5173

# Database (local dev — Docker containers use file:/app/data/dev.db)
DATABASE_URL="file:./dev.db"

# Security
OWNER_EMAIL="you@gmail.com"
# The only Google account allowed to sign in (single-user instance)
ENCRYPTION_KEY="your-32-char-key"
# For encrypting OAuth credentials (openssl rand -hex 16)

# Microsoft Graph API
MICROSOFT_CLIENT_ID="..."
MICROSOFT_CLIENT_SECRET="..."
MICROSOFT_TENANT_ID="..."

# Google Drive API
GOOGLE_CLIENT_ID="..."
GOOGLE_CLIENT_SECRET="..."
GOOGLE_REDIRECT_URI="http://localhost:3000/api/auth/google/callback"

# Redis
REDIS_URL="redis://redis:6379"

# Monitoring
SYNC_INTERVAL_MINUTES=15
LOG_LEVEL=info

# File Export
EXPORT_PATH="./exports"
# Dossier racine accessible pour l'export - les sous-dossiers sont choisis dans l'UI
# Exemples: /Users/dev/Documents, C:\Users\dev\Documents
```

## Testing Strategy

### Feature Testing Workflow

- **Complete environment**: `./start.sh` (takes approximately 30 seconds to fully launch)
  - Rebuilds all containers without cache
  - Starts all services in background
  - Shows real-time logs during startup
- **Monitor specific container logs**: `docker compose logs -f [service_name]`
  - Backend: `docker compose logs -f backend`
  - Frontend: `docker compose logs -f frontend`
  - Redis: `docker compose logs -f redis`
- **View recent logs**: `docker compose logs backend --tail 50`

### Docker Workflow (Recommended)

- **Development**: Use `./start.sh` for complete environment
- **Container tests**: `docker compose exec backend npm test`
- **Container linting**:
  - Backend: `docker compose exec backend npm run lint`
  - Frontend: `docker compose exec frontend bun run lint`
- **Database operations**: `docker compose exec backend bun run db:studio`

### Local Development

- Backend: Jest for unit tests (`npm test` in backend/)
- Always run linting before committing: `npm run lint` (backend) and `bun run lint` (frontend)
- Database changes require running `bun run db:migrate` in backend/
- Frontend builds must pass TypeScript compilation: `bun run build`

### Pre-commit Validation

1. `./start.sh` to verify everything starts correctly (wait ~30 seconds for full startup)
2. Check logs with `docker compose logs -f` to monitor service health
3. Test main API endpoints
4. Validate user interface on http://localhost:5173

## Key Services

### MonitoringService

- Auto-starts in production mode
- Polls connected sources for document changes
- Creates conversion jobs for new/modified files
- Manual control via `/api/monitoring/start|stop`

### ConversionService

- Handles async document processing
- Manages job queue and status updates
- Cleans up temporary files after conversion
- Supports progress tracking for large files

### Security model

Full description: `docs/SECURITE.md`. The rules that code changes must keep true:

- **Deny by default**: every `/api` route requires a session, except the four in
  `PUBLIC_ROUTES` (`routes/index.ts`). `routes/access.test.ts` fails if a route is
  reachable without a session and missing from that list.
- **Sessions**: opaque token in an `HttpOnly`, `SameSite=Strict` cookie; only its SHA-256 is
  stored (`sessions` table). Only the `OWNER_EMAIL` account can sign in.
- **Ownership**: sources carry `ownerId`; controllers scope every query with
  `services/ownership.ts`. Another account's source answers 404.
- **Google tokens never reach the browser**: stored once, encrypted, in `accounts`;
  sources borrow them through `resolveConnectorConfig`. Never put a secret in a `VITE_*` variable.
- **CSRF**: `verifyOrigin` refuses state-changing requests from a foreign `Origin`.
- **Logs**: never log cookies or tokens; `config/logger.ts` redacts them.
- **Network**: ports published on `127.0.0.1` only; Redis not published.

## Development Notes

### Project Specifics

- **French user interface**: The application uses French content in the UI
- **Containerized workflow**: Development is primarily done via Docker
- **Startup script**: `./start.sh` automates the complete rebuild/restart cycle
- **Centralized configuration**: Single `.env` file at root for all services

### File Export Configuration

- **Export Path Architecture**: `EXPORT_PATH` définit le **dossier racine** accessible par Docker
- **Interface utilisateur**: Dans `AddSourceDialog.tsx`, l'utilisateur choisit des **sous-dossiers spécifiques**
- **Exemple de workflow**:
  - Configuration: `EXPORT_PATH=/Users/dev/Documents`
  - Formulaire: L'utilisateur saisit `mes-projets/doc2ai/exports`
  - Résultat: Fichiers sauvés dans `/Users/dev/Documents/mes-projets/doc2ai/exports`

- **Configurations recommandées**:
  - **Développement**: `./exports` (dossier dans le projet)
  - **Production**: `/Users/username/Documents` (accès complet au dossier Documents)
  - **Équipe**: `/workspace/shared` (dossier partagé)

- **Docker volume**: Le chemin est automatiquement monté comme volume bind mount
- **Sécurité**: L'application n'a accès qu'au dossier configuré et ses sous-dossiers

### Development URLs

- **Frontend**: http://localhost:5173
- **Backend API**: http://localhost:3000/api
- **Drizzle Studio**: Accessible via `bun run db:studio` in backend/
- **Redis**: not published; `docker compose exec redis redis-cli` if direct access is needed

### Debugging

- **Real-time logs**: `docker compose logs -f [service_name]`
- **Shell access**: `docker compose exec [service_name] sh`
- **Database inspection**: `bun run db:studio` in backend/

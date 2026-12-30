# Limitrausch

[![CI](https://github.com/Spreekatze/limitrausch/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/Spreekatze/limitrausch/actions/workflows/ci.yml)

Limitrausch is a web platform for the German-speaking **Final Fantasy XIV** community. It brings events from different Discord communities together in a shared calendar, making it easier for players to discover activities without having to browse individual servers and channels.

The long-term goal is to support cross-community event discovery and organization while allowing each community to manage its own events, and to provide written guides and resources for players.

**Website:** [limitrausch.de](https://limitrausch.de)

> [!IMPORTANT]
> Limitrausch is under active development. Event visibility restrictions are not enforced yet. Use a test database and non-sensitive event data when running a development instance.

## Features

- Centralized event calendar with monthly and weekly views and a responsive list view
- Event details, including descriptions, schedules, organizers, and imported sign-ups
- FFXIV-specific event types, difficulty levels, and job information
- Light and dark themes and partial German/English localization
- Discord OAuth2 login and server membership integration
- Creation, editing, and deletion of website events with server-specific event manager checks
- Server-specific event management roles and searchable event management lists
- Weekly calendar image export for event managers (currently using an Ætheris-themed layout)
- RaidHelper server event import, with a temporary Ætheris-specific import button
- RaidHelper event creation, update, and deletion webhook handlers

RaidHelper integration is currently one-way. Website event changes are not yet sent back to RaidHelper.

## Planned Features

- Event visibility based on Discord server membership and public partner Discord servers
- Calendar filters and improved search (the calendar filter UI is currently disabled)
- More flexible RaidHelper import workflows as well as user-bound import
- Event sign-ups and participation permissions
- Personalized event views, favorites, and Discord reminders
- Written FFXIV guides and gear-related resources

## Technology Stack

| Area                     | Technologies                                                 |
| ------------------------ | ------------------------------------------------------------ |
| Frontend                 | Vue 3, Quasar, Pinia, Vue Router, Vue I18n, TypeScript, SCSS |
| Backend                  | Node.js, Express, TypeScript, express-session, Pino          |
| Database                 | PostgreSQL, node-pg-migrate                                  |
| Shared contracts         | Zod, TypeScript                                              |
| Integrations             | Discord OAuth2, Discord.js, RaidHelper                       |
| Testing and code quality | Vitest, Vue Test Utils, ESLint, Prettier                     |
| Tooling                  | npm workspaces, Docker Compose, GitHub Actions               |

## Project Structure

The project is organized as an npm workspace monorepo.

| Directory    | Purpose                                                             |
| ------------ | ------------------------------------------------------------------- |
| `frontend/`  | Quasar web application                                              |
| `backend/`   | Express API, database access, migrations, and external integrations |
| `contracts/` | Shared Zod schemas, TypeScript types, and API contracts             |

## Getting Started

### Prerequisites

- Node.js 26 or newer, with npm
- Docker with Docker Compose
- Git
- A Discord application and bot for running the backend

### 1. Install dependencies

```bash
git clone https://github.com/Spreekatze/limitrausch.git
cd limitrausch
npm ci
```

### 2. Configure the environment

Copy the example files to their corresponding local environment files:

| Template                                         | Destination     |
| ------------------------------------------------ | --------------- |
| [`.env.example`](.env.example)                   | `.env`          |
| [`backend/.env.example`](backend/.env.example)   | `backend/.env`  |
| [`frontend/.env.example`](frontend/.env.example) | `frontend/.env` |

Follow the [configuration guide](docs/configuration.md) to set up PostgreSQL, Discord OAuth2, and the Discord bot. RaidHelper credentials are only needed for the corresponding integration features.

Never commit real credentials or session secrets.

### 3. Start PostgreSQL and apply migrations

```bash
docker compose up -d --wait
npm run migrate --workspace=backend
```

PostgreSQL uses a persistent Docker volume. Stop the database with `docker compose down` when it is no longer needed.

### 4. Start the application

```bash
npm run dev
```

- Frontend: <http://localhost:9000>
- Backend: <http://localhost:3000>
- Backend health endpoint: <http://localhost:3000/status/health>

The Quasar development server proxies requests under `/api` to the backend.

Open <http://localhost:9000/dashboard> to sign in with Discord.

## Development Commands

Run these commands from the repository root.

| Command                 | Description                              |
| ----------------------- | ---------------------------------------- |
| `npm run dev`           | Start the frontend and backend           |
| `npm run typecheck`     | Type-check all workspaces                |
| `npm run lint`          | Check formatting and lint rules          |
| `npm run lint:fix`      | Fix supported formatting and lint issues |
| `npm test`              | Run all workspace tests                  |
| `npm run test:coverage` | Run tests and generate coverage reports  |
| `npm run build`         | Build all workspaces                     |

To work on a single application, use `npm run dev --workspace=frontend` or `npm run dev --workspace=backend`.

Tests run with Vitest across all three workspaces. Frontend component tests use jsdom, while backend route integration tests use local HTTP servers with mocked external dependencies. The automated test suite does not require Discord credentials or a running PostgreSQL instance.

Coverage reports are generated in `coverage/`.

## Database Migrations

Database migrations use node-pg-migrate and live in [`backend/migrations/`](backend/migrations/).

```bash
# Create a migration
npm run create-migration --workspace=backend -- <migration-name>

# Preview pending migrations
npm run migrate-dry --workspace=backend

# Apply pending migrations
npm run migrate --workspace=backend
```

Migration scripts read the root `.env` file. Keep `DATABASE_URL` consistent with the backend PostgreSQL settings.

## Continuous Integration

GitHub Actions runs on pushes, pull requests, and manual workflow dispatches:

- **Quality checks:** dependency installation, type checking, tests with coverage, linting, and builds.
- **Security audit:** independent audit of production dependencies with a high severity threshold.

Coverage reports are uploaded as workflow artifacts and retained for 14 days.

## Contributing

Use [GitHub Issues](https://github.com/Spreekatze/limitrausch/issues) to report bugs or suggest features.

Create a focused branch, follow the existing code style, add or update relevant tests, and run the quality checks before opening a pull request.

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

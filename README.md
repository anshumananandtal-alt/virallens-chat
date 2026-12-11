# ViralLens — Chat With Your Documents

ViralLens is a private document Q&A application. Users can register, upload PDF/TXT files, and ask questions answered from retrieved passages with page citations. Its client and API are separate TypeScript applications.

## Stack

- **Client:** Next.js App Router, React, TypeScript, Tailwind CSS
- **API:** Express, TypeScript, PostgreSQL, pgvector
- **Authentication:** bcrypt password hashes and signed JWT in an HttpOnly cookie
- **RAG:** page-aware PDF/TXT extraction, chunking, Ollama embeddings and chat generation, pgvector cosine retrieval
- **Local deployment:** Docker Compose

Read [Architecture.md](./Architecture.md) for the architecture and [complete-plan.md](./complete-plan.md) for requirements and implementation phases.

## Run locally with Docker Compose

Requirements: Docker Desktop / Docker Engine with Compose.

1. Install Ollama and pull the configured models:

   ```sh
   ollama pull gpt-oss
   ollama pull qwen3-embedding:4b
   ```

2. Copy `.env.example` to `.env`. For a local server, use `OLLAMA_BASE_URL=http://localhost:11434/v1`.
3. Run:

   ```sh
   docker compose up --build
   ```

4. Open `http://localhost:3000`. The Express API health endpoint is `http://localhost:8080/health`.

Compose starts PostgreSQL with pgvector, waits for database health, applies the SQL migration, and persists database and private upload data in named volumes. Inside Compose, Ollama runs on the host, so the API defaults to `http://host.docker.internal:11434/v1`. Set `OLLAMA_DOCKER_BASE_URL` if Ollama is hosted elsewhere. The development JWT fallback is only for local use; always set a strong `JWT_SECRET` before deployment.

## Run without Docker

Use Node.js 22+ and a PostgreSQL instance with pgvector enabled. From the repository root, copy `.env.example` to `.env`, change `DATABASE_URL` to a host reachable from your machine (usually `localhost`), and install/start each app:

```sh
cd server
npm install
npm run dev
```

In another terminal:

```sh
cd client
npm install
npm run dev
```

The client uses `NEXT_PUBLIC_API_URL` (default `http://localhost:8080`). The server reads its environment from `server/.env` or the repository-root `.env`. For a production build, run `npm run build` in each workspace and `npm start` in `server` / `npm run start` in `client`.

## Environment

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | Runtime environment |
| `PORT` | Express listen port (default `8080`) |
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | At least 32 characters; server-only |
| `OLLAMA_KEY` | API key passed to the OpenAI-compatible Ollama client (local Ollama ignores it; default `ollama`) |
| `OLLAMA_BASE_URL` | Ollama OpenAI-compatible endpoint (default `http://localhost:11434/v1`) |
| `OLLAMA_MODEL` | Chat generation model (default `gpt-oss`) |
| `OLLAMA_EMBEDDING_MODEL` | Embedding model (default `qwen3-embedding:4b`; must support 1536 dimensions) |
| `OLLAMA_DOCKER_BASE_URL` | Ollama endpoint reachable from the API container (default `http://host.docker.internal:11434/v1`) |
| `UPLOAD_DIR` | Private server-side file directory |
| `MAX_UPLOAD_MB` | Upload limit (default `20`) |
| `CLIENT_ORIGIN` | Exact browser origin allowed by CORS |
| `NEXT_PUBLIC_API_URL` | Browser-visible API base URL (baked into the client at image build time) |

The pgvector schema requires 1536-dimensional embeddings. Keep the configured Ollama embedding model and its requested output dimensions compatible with that schema. Never put server credentials in a `NEXT_PUBLIC_` variable or commit `.env` files.

## Implemented behavior and limits

- Signup, login, logout, and `/api/auth/me`; password hashes use bcrypt and access tokens are HttpOnly cookies.
- Authenticated PDF/TXT upload and listing; files use generated private storage keys with size, extension, PDF signature, and UTF-8 checks.
- PDF text extraction retains page numbers; TXT is treated as page 1. Chunks and embeddings are stored in pgvector. New versions only become active after extraction, embedding, and database persistence succeed; failed versions do not replace the active version.
- Chats are owner-scoped and persistent. Retrieval filters by authenticated user, selected owned documents, and active versions. Generated citation IDs are checked against retrieved chunks; citation metadata and excerpts come from trusted database records.
- Questions with no retrieved evidence, or answers without validated source IDs, receive an explicit insufficient-evidence response.
- Document deletion removes private originals, versions, chunks, selected-document associations, and messages from affected chats. If file cleanup fails, the document remains hidden in a retryable `DELETING` state.
- Scanned-PDF OCR is not implemented. Complex table reconstruction, background jobs, hybrid retrieval/reranking, streaming, SSO, sharing, billing, and cloud object storage are not implemented. PDF text layout is preserved as extracted text, but table fidelity depends on the source PDF.
- Indexing runs synchronously in the API request for this MVP; large/complex files and provider outages can make requests slow or fail. A failed document/version is reported rather than silently marked ready.

The similarity threshold is currently a conservative fixed starting point (`0.2` cosine similarity), not a corpus-calibrated value. Evaluate it against representative documents before production use.

## API overview

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/signup` | Create account |
| `POST` | `/api/auth/login` | Sign in |
| `POST` | `/api/auth/logout` | Clear session cookie |
| `GET` | `/api/auth/me` | Current user |
| `GET`, `POST` | `/api/documents` | List or upload |
| `GET`, `DELETE` | `/api/documents/:documentId` | Details or delete |
| `POST` | `/api/documents/:documentId/versions` | Upload a new version |
| `GET`, `POST` | `/api/chats` | List or create a chat |
| `GET`, `DELETE` | `/api/chats/:chatId` | Get or delete a chat |
| `GET`, `POST` | `/api/chats/:chatId/messages` | Read history or ask a question |

Protected routes derive the user ID from the verified JWT, never from request data. Cross-user resource access is reported as not found.

## Checks

```sh
cd server
npm run typecheck
npm test
npm run build

cd ../client
npm run typecheck
npm run build
```

The focused server test covers chunk/page metadata. End-to-end tests for ownership isolation, version lifecycle, deletion, and RAG behavior still need to be added before treating this as production-ready.

## AI-assisted development note

During implementation, a first draft of document deletion would have removed messages from every chat owned by that user. Reviewing the deletion path caught the overbroad SQL before validation; it was narrowed to messages belonging only to chats associated with the deleted document.

## Main risks / next work

Before production: add integration tests for tenant isolation, chat ownership, failed version replacement, cleanup retries, citations and prompt injection; move ingestion to a durable worker; calibrate retrieval thresholds; add observability and deployment-specific cookie/CSRF controls. The app does not promise erasure from external provider logs or database backups.

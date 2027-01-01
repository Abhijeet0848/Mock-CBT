# MockSetu Exam Simulator

General exam/mock-test simulator (upload PDF question paper, parse questions, take timed test, review results). Uses MongoDB for storage.

## Local setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Create env file:
   ```bash
   copy .env.example .env
   ```
   Set `MONGODB_URI` to your MongoDB connection string.
3. Run dev (API + web):
   ```bash
   npm run dev
   ```

## Production deploy

1. Set environment variables:
   - `MONGODB_URI` (required)
   - `MONGODB_DB` (optional, default: `exam_simulator`)
   - `PORT` (optional, platform-provided)
   - `API_ACCESS_KEY` (recommended) + `VITE_APP_API_KEY` (same value) to protect API
   - `CORS_ORIGINS` (recommended, comma-separated trusted origins)
   - `TRUST_PROXY=true` when behind a reverse proxy/load balancer
   - `ENABLE_DEBUG_API=false` (keep off in production)

2. Build and start:
   ```bash
   npm install
   npm run build
   npm start
   ```

The server serves the built frontend from `dist/` and exposes API routes under `/api/*`.

## Security notes
- Login/signup is enabled; exam data is stored per user in MongoDB.
- Set a strong `JWT_SECRET` in production (required in production mode).
- API debug endpoints are disabled by default; enable only with `ENABLE_DEBUG_API=true` and admin key.
- State writes are restricted to allowlisted keys and basic payload validation is enforced.
- Rate limiting and security headers are enabled.
- If a MongoDB URI/password was ever exposed, rotate it before deployment.

## Deployment checks
- Health: `GET /api/health`
- Readiness (DB ping): `GET /api/ready`
- Before deploy: set `MONGODB_URI`, `JWT_SECRET`, and recommended `CORS_ORIGINS`/`API_ACCESS_KEY`/`VITE_APP_API_KEY`.

## Notes
- For scanned PDFs, enable OCR in the upload screen. Use **English + Hindi** only when needed (slower).
- Parse large scanned papers in page batches for reliability.

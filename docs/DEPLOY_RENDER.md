# Deploying the backend on Render (Live mode with the real Claude API)

Render serves the API **and** the workspace from one URL, so no CORS or second site is needed.
Netlify is optional (static, Local Simulation only).

## Why there is an access code

A public URL plus an API key means anyone with the link could start billed runs. The server therefore:

- requires `ATLAS_ACCESS_TOKEN` to listen on a public host (it refuses to start otherwise);
- answers every `/api` call except a minimal `/api/health` with 401 unless the `X-Atlas-Token` header matches;
- caps billed runs per process (`ATLAS_MAX_PAID_RUNS`, default 30);
- still asks the operator to authorise **each** real Claude run in the UI.

Also set a **monthly spend limit** for the key in the Anthropic Console. That is the real ceiling.

## Steps (about 10 minutes)

1. Render dashboard → **New → Blueprint** → pick the GitHub repo `apogeoconsara/avantiicoproject` and the branch that holds `render.yaml` (`main` once the change is merged, or `claude/confident-hopper-uuc07t` before that). Render reads `render.yaml`.
2. When asked for `ANTHROPIC_API_KEY`, paste the key there (the dashboard, never chat, never git).
3. Create the service. After the first deploy open **Environment** and copy the generated `ATLAS_ACCESS_TOKEN`: this is the access code for the UI.
4. Open the service URL (`https://atlas-agent-xxxx.onrender.com`). The top bar shows **Claude: locked**. Click **Live AI Agent**, enter the access code. The bar then shows **Claude: key set · claude-sonnet-5-5**.
5. Run a scenario: the UI asks you to authorise the billed run, then everything works as locally.

## Things to know

- **Free plan sleeps after ~15 min idle** and takes up to a minute to wake. Open the URL 10 minutes before the interview and run one scenario. A paid instance does not sleep.
- **The database is ephemeral** on the free plan: a restart or redeploy resets it to the seed. That is fine for a demo.
- "Claude key set" means a key is configured. It is verified by the first real call (the UI never claims more).
- Rotate the key and the access code after the interview if you shared the link.
- Plan B: run it on your own computer (`python -m backend`). No cold start, no public exposure.

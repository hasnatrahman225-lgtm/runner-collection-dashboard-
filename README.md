# Runner Collection & Recovery Dashboard

Interactive collection monitoring dashboard for Runner Credit Sales Management System (`rml.singularitybd.co`), designed to be hosted on **GitHub Pages** and auto-updated daily at **8:00 AM BDT** via **GitHub Actions**.

## Setup on GitHub (Pages + Daily 8:00 AM Auto-Sync)

1. **Create a GitHub repository** (e.g., `runner-collection-dashboard`) and upload/push all files in this folder (including `.github/workflows/sync-dashboard.yml`).
2. **Add Runner Credentials as GitHub Secrets**:
   - Go to **Settings → Secrets and variables → Actions → New repository secret**.
   - Add `RUNNER_EMPLOYEE_ID` (your Runner Employee ID).
   - Add `RUNNER_PASSWORD` (your Runner Password).
3. **Enable GitHub Pages**:
   - Go to **Settings → Pages**.
   - Under **Source**, choose **Deploy from a branch** → Branch: `main` / `/ (root)` → **Save**.
   - Your shareable dashboard URL will be `https://<your-username>.github.io/runner-collection-dashboard/`.
4. **Test Manual Sync**:
   - Go to **Actions → Sync Runner Collection Dashboard → Run workflow** to trigger an immediate sync.

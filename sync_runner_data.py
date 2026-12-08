"""Runner Portal Data Sync Script.

Fetches authenticated collection & schedule data from https://rml.singularitybd.co
and updates data/dashboard_data.json for the Runner Collection Dashboard.

Usage:
  set RUNNER_EMPLOYEE_ID=your_id
  set RUNNER_PASSWORD=your_password
  python sync_runner_data.py
"""

from __future__ import annotations

import json
import os
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import requests
from bs4 import BeautifulSoup

BASE_URL = "https://rml.singularitybd.co"
DATA_PATH = Path(__file__).parent / "data" / "dashboard_data.json"
BDT_TZ = timezone(timedelta(hours=6))


def parse_bdt(text: str) -> float:
    cleaned = re.sub(r"[^\d.]", "", text or "")
    return float(cleaned) if cleaned else 0.0


def login(session: requests.Session, emp_id: str, password: str) -> None:
    resp = session.get(f"{BASE_URL}/", timeout=30)
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "html.parser")
    token_el = soup.find("input", {"name": "_token"})
    csrf_token = token_el["value"] if token_el else ""

    payload = {
        "_token": csrf_token,
        "employee_id": emp_id,
        "password": password,
    }
    post_resp = session.post(f"{BASE_URL}/login", data=payload, timeout=30)
    post_resp.raise_for_status()
    if "/administrative/dashboard" not in post_resp.url and "Welcome Back" not in post_resp.text:
        raise RuntimeError("Login failed or redirected unexpectedly. Check credentials / login route.")


def fetch_dashboard_kpis(session: requests.Session) -> dict[str, Any]:
    resp = session.get(f"{BASE_URL}/administrative/dashboard", timeout=30)
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "html.parser")
    text = soup.get_text("\n", strip=True)

    def extract_before(label: str) -> float:
        m = re.search(rf"([\d,]+(?:\.\d+)?)\s+BDT\s+{re.escape(label)}", text, re.I)
        return parse_bdt(m.group(1)) if m else 0.0

    today_coll = extract_before("Today Collection")
    daily_coll = extract_before("Daily Collectable")
    return {
        "lastMonthCollection": extract_before("Last Month"),
        "thisMonthCollection": extract_before("This Month"),
        "yesterdayCollectedAmount": extract_before("Last Day"),
        "todayDashboardCardAmount": today_coll,
        "todayCollectionAmount": today_coll,
        "todayCollectableRemaining": daily_coll,
        "todayScheduledAmount": today_coll + daily_coll,
    }


def main() -> None:
    emp_id = os.environ.get("RUNNER_EMPLOYEE_ID", "").strip()
    password = os.environ.get("RUNNER_PASSWORD", "").strip()
    if not emp_id or not password:
        raise SystemExit("Set RUNNER_EMPLOYEE_ID and RUNNER_PASSWORD environment variables first.")

    with requests.Session() as session:
        login(session, emp_id, password)
        kpis = fetch_dashboard_kpis(session)

    existing = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    now = datetime.now(BDT_TZ)
    next_8am = (now + timedelta(days=1)).replace(hour=8, minute=0, second=0, microsecond=0)

    existing["meta"]["lastUpdated"] = now.isoformat()
    existing["meta"]["nextScheduledSync"] = next_8am.isoformat()
    existing["summary"].update(kpis)
    existing["summary"]["todayDate"] = now.strftime("%Y-%m-%d")
    existing["summary"]["yesterdayDate"] = (now - timedelta(days=1)).strftime("%Y-%m-%d")

    DATA_PATH.write_text(json.dumps(existing, indent=2), encoding="utf-8")
    print(f"Updated {DATA_PATH} at {now.isoformat()}")


if __name__ == "__main__":
    main()

"""Runner Portal Full Data Sync Script.

Fetches live authenticated data from https://rml.singularitybd.co:
1. /administrative/target/download (Full Target Sheet Excel: 4,200+ files with
   Arrear Target, Current Target, Market Receivable, Total Target, Last EMI Date)
2. /administrative/dashboard (Monthly & Last Month totals)
3. /administrative/credit-sales-organogram (Full Zone / Area / Unit hierarchy)
4. /administrative/today-collection-details (Daily collections per unit & customer)
5. /administrative/daily-collectable-details (Full month 1..31 scheduled & pending dues)

Allocates every payment against Target Sheet (Arrear -> Current -> Advance)
and exports unit-level, daily-level, and customer-level payment details.
"""

from __future__ import annotations

import base64
import calendar
import io
import json
import os
import re
import secrets
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import openpyxl
import requests
from bs4 import BeautifulSoup
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

BASE_URL = "https://rml.singularitybd.co"
DATA_PATH = Path(__file__).parent / "data" / "dashboard_data.json"
MONTHLY_TREND_PATH = Path(__file__).parent / "data" / "monthly_trend.json"
SCOPES_DIR = Path(__file__).parent / "data" / "scopes"
SCOPES_MANIFEST_PATH = Path(__file__).parent / "data" / "scopes_manifest.json"
LOCAL_PASSWORDS_PATH = Path(__file__).parent / "scope_passwords.json"
ORG_MAP_PATH = Path(__file__).parent / "data" / "org_mapping.json"
BDT_TZ = timezone(timedelta(hours=6))


def encrypt_payload(payload: dict[str, Any], password: str) -> dict[str, Any]:
    """Encrypt JSON payload using PBKDF2-HMAC-SHA256 + AES-256-GCM (WebCrypto compatible)."""
    salt = secrets.token_bytes(16)
    iv = secrets.token_bytes(12)
    kdf = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=100_000)
    key = kdf.derive(password.encode("utf-8"))
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    ct = AESGCM(key).encrypt(iv, raw, None)
    return {
        "v": 1,
        "salt": base64.b64encode(salt).decode("ascii"),
        "iv": base64.b64encode(iv).decode("ascii"),
        "ct": base64.b64encode(ct).decode("ascii"),
    }


def load_scope_passwords() -> dict[str, str]:
    raw_env = os.environ.get("SCOPE_PASSWORDS_JSON", "").strip()
    if raw_env:
        return json.loads(raw_env)
    if LOCAL_PASSWORDS_PATH.exists():
        return json.loads(LOCAL_PASSWORDS_PATH.read_text(encoding="utf-8"))
    return {}


def build_scoped_payload(full_data: dict[str, Any], scope_name: str) -> dict[str, Any]:
    """Build an isolated data payload for HOD (All) or a specific Division/Zone."""
    if scope_name == "HOD":
        scoped = dict(full_data)
        scoped["meta"] = {**full_data["meta"], "scope": "HOD"}
        return scoped

    s_units = [u for u in full_data["units"] if u["division"] == scope_name]
    s_cust = [p for p in full_data["customerPayments"] if p["division"] == scope_name]
    s_adv = [a for a in full_data["advancePayments"] if a["division"] == scope_name]
    s_sched = [s for s in full_data.get("todaySchedule", []) if s["division"] == scope_name]
    s_risk = [r for r in full_data.get("riskFiles", []) if r["division"] == scope_name]

    # Recompute dailyTrend strictly from this division's payments
    by_day: dict[str, dict[str, Any]] = defaultdict(lambda: {
        "collectedAmount": 0.0, "currentCollected": 0.0, "arrearCollected": 0.0,
        "advanceCollected": 0.0, "paidCustomers": 0,
    })
    for p in s_cust:
        d = by_day[p["date"]]
        d["collectedAmount"] += p.get("totalAmount", 0)
        d["currentCollected"] += p.get("currentAmount", 0)
        d["arrearCollected"] += p.get("arrearAmount", 0)
        d["advanceCollected"] += p.get("advanceAmount", 0)
        d["paidCustomers"] += 1

    s_daily = []
    for dt_row in full_data["dailyTrend"]:
        d_str = dt_row["date"]
        d = by_day[d_str]
        s_daily.append({
            "date": d_str,
            "scheduledAmount": round(d["collectedAmount"], 2),
            "collectedAmount": round(d["collectedAmount"], 2),
            "currentCollected": round(d["currentCollected"], 2),
            "arrearCollected": round(d["arrearCollected"], 2),
            "advanceCollected": round(d["advanceCollected"], 2),
            "scheduledCustomers": d["paidCustomers"],
            "paidCustomers": d["paidCustomers"],
        })

    today_coll = round(sum(u["todayCollectedAmount"] for u in s_units), 2)
    today_sched = round(sum(u["todayScheduledAmount"] for u in s_units), 2)
    today_paid = sum(u["todayPaidCustomers"] for u in s_units)
    today_sched_c = sum(u["todayScheduledCustomers"] for u in s_units)
    yest_coll = round(sum(u["yesterdayCollectedAmount"] for u in s_units), 2)
    yest_sched = round(sum(u.get("yesterdayScheduledAmount", 0.0) for u in s_units), 2)
    yest_paid = sum(u["yesterdayPaidCustomers"] for u in s_units)
    yest_sched_c = sum(u["yesterdayScheduledCustomers"] for u in s_units)
    month_tgt = round(sum(u["monthTarget"] for u in s_units), 2)
    month_coll = round(sum(u["monthCollected"] for u in s_units), 2)

    return {
        "meta": {**full_data["meta"], "scope": scope_name},
        "summary": {
            "todayDate": full_data["summary"]["todayDate"],
            "yesterdayDate": full_data["summary"]["yesterdayDate"],
            "todayCollectionAmount": today_coll,
            "todayDashboardCardAmount": today_coll,
            "todayCollectableRemaining": round(max(0.0, today_sched - today_coll), 2),
            "todayScheduledAmount": today_sched,
            "todayScheduledCustomers": today_sched_c,
            "todayPaidCustomers": today_paid,
            "todayPendingCustomers": max(0, today_sched_c - today_paid),
            "yesterdayScheduledAmount": yest_sched or yest_coll,
            "yesterdayCollectedAmount": yest_coll,
            "yesterdayDashboardCardAmount": yest_coll,
            "yesterdayScheduledCustomers": yest_sched_c,
            "yesterdayPaidCustomers": yest_paid,
            "thisMonthCollection": month_coll,
            "lastMonthCollection": 0.0,
            "monthlyTarget": month_tgt,
        },
        "monthlyTrend": full_data.get("monthlyTrend", []),
        "recoveryMix": {
            "monthCurrentCollected": round(sum(u["monthCurrentCollected"] for u in s_units), 2),
            "monthCurrentTarget": round(sum(u["currentTarget"] for u in s_units), 2),
            "monthArrearCollected": round(sum(u["monthArrearCollected"] for u in s_units), 2),
            "monthArrearTarget": round(sum(u["arrearDue"] for u in s_units), 2),
            "monthAdvanceCollected": round(sum(u["monthAdvanceCollected"] for u in s_units), 2),
            "todayCurrentCollected": round(sum(u["todayCurrentCollected"] for u in s_units), 2),
            "todayArrearCollected": round(sum(u["todayArrearCollected"] for u in s_units), 2),
            "todayAdvanceCollected": round(sum(u["todayAdvanceCollected"] for u in s_units), 2),
        },
        "todaySchedule": s_sched,
        "riskFiles": s_risk,
        "advancePayments": s_adv,
        "customerPayments": s_cust,
        "dailyTrend": s_daily,
        "units": s_units,
    }


def parse_bdt(text: Any) -> float:
    if isinstance(text, (int, float)):
        return float(text)
    cleaned = re.sub(r"[^\d.]", "", str(text or ""))
    return float(cleaned) if cleaned else 0.0


def classify_segment(zone: str, area: str, unit: str) -> str:
    z = (zone or "").strip().upper()
    u = (unit or "").strip().upper()
    a = (area or "").strip().upper()
    if z.startswith("DIV-") or z == "SHOD" or u.startswith("S") or a.startswith("AREA-S"):
        return "Sales"
    return "Credit Sales"


def login_and_get_csrf(session: requests.Session, emp_id: str, password: str) -> str:
    resp = session.get(f"{BASE_URL}/", timeout=30)
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "html.parser")
    token_el = soup.find("input", {"name": "_token"})
    csrf_token = token_el["value"] if token_el else ""

    post_resp = session.post(
        f"{BASE_URL}/login",
        data={"_token": csrf_token, "employee_id": emp_id, "password": password},
        timeout=30,
    )
    post_resp.raise_for_status()
    if "/administrative/dashboard" not in post_resp.url and "Welcome Back" not in post_resp.text:
        raise RuntimeError("Login failed. Verify RUNNER_EMPLOYEE_ID and RUNNER_PASSWORD.")

    dash_soup = BeautifulSoup(post_resp.text, "html.parser")
    meta_csrf = dash_soup.find("meta", {"name": "csrf-token"})
    return meta_csrf["content"] if meta_csrf else csrf_token


def fetch_dashboard_kpis(session: requests.Session) -> dict[str, float]:
    resp = session.get(f"{BASE_URL}/administrative/dashboard", timeout=30)
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "html.parser")
    text = soup.get_text("\n", strip=True)

    def extract_before(label: str) -> float:
        m = re.search(rf"([\d,]+(?:\.\d+)?)\s+BDT\s+{re.escape(label)}", text, re.I)
        return parse_bdt(m.group(1)) if m else 0.0

    return {
        "lastMonthCollection": extract_before("Last Month"),
        "thisMonthCollection": extract_before("This Month"),
        "yesterdayDashboardCardAmount": extract_before("Last Day"),
        "todayDashboardCardAmount": extract_before("Today Collection"),
        "todayCollectableCardAmount": extract_before("Daily Collectable"),
    }


def fetch_organogram_units(session: requests.Session) -> dict[str, dict[str, Any]]:
    resp = session.get(f"{BASE_URL}/administrative/credit-sales-organogram", timeout=30)
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "html.parser")
    units: dict[str, dict[str, Any]] = {}

    table = soup.find("table")
    if not table:
        return units

    for tr in table.find_all("tr")[1:]:
        tds = [td.get_text(" ", strip=True) for td in tr.find_all("td")]
        if len(tds) < 3:
            continue
        area, zone, unit = tds[0].strip(), tds[1].strip(), tds[2].strip()
        if not unit or unit.lower() == "vacant":
            continue
        if unit not in units:
            units[unit] = {
                "zone": zone or "Unknown",
                "area": area or "Unknown",
                "unit": unit,
                "segment": classify_segment(zone, area, unit),
            }
    return units


def load_org_mapping() -> dict[str, dict[str, str]]:
    if ORG_MAP_PATH.exists():
        return json.loads(ORG_MAP_PATH.read_text(encoding="utf-8"))
    return {}


def resolve_unit_name(raw_unit: str, _org_units: dict[str, dict[str, Any]]) -> str:
    return (raw_unit or "").strip() or "Unknown"


def parse_excel_date(val: Any) -> datetime | None:
    if val is None:
        return None
    if isinstance(val, datetime):
        return val
    s = str(val).strip()
    if not s:
        return None
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%Y/%m/%d", "%m/%d/%Y"):
        try:
            return datetime.strptime(s[:10], fmt)
        except ValueError:
            continue
    return None


def fetch_target_sheet_rows(session: requests.Session) -> tuple[list[str], list[tuple[Any, ...]]]:
    try:
        resp = session.get(f"{BASE_URL}/administrative/target/download", timeout=90)
        resp.raise_for_status()
        wb = openpyxl.load_workbook(io.BytesIO(resp.content), read_only=True)
        ws = wb.active
        all_rows = list(ws.iter_rows(values_only=True))
        headers = [str(c or "").strip() for c in all_rows[0]] if all_rows else []
        return headers, all_rows[1:]
    except Exception:
        local_files = sorted(Path(__file__).parent.glob("*target_sheet.xlsx"), reverse=True)
        if local_files:
            wb = openpyxl.load_workbook(local_files[0], read_only=True)
            ws = wb.active
            all_rows = list(ws.iter_rows(values_only=True))
            headers = [str(c or "").strip() for c in all_rows[0]] if all_rows else []
            return headers, all_rows[1:]
        raise


def post_datatable(
    cookies: requests.cookies.RequestsCookieJar,
    csrf: str,
    endpoint: str,
    date_str: str,
) -> dict[str, Any]:
    headers = {
        "X-Requested-With": "XMLHttpRequest",
        "X-CSRF-TOKEN": csrf,
        "Accept": "application/json",
    }
    payload = {
        "_token": csrf,
        "date": date_str,
        "draw": 1,
        "start": 0,
        "length": 5000,
    }
    for attempt in range(3):
        try:
            resp = requests.post(
                f"{BASE_URL}{endpoint}",
                data=payload,
                headers=headers,
                cookies=cookies,
                timeout=60,
            )
            resp.raise_for_status()
            return resp.json()
        except requests.RequestException:
            if attempt == 2:
                raise
            time.sleep(2 * (attempt + 1))
    return {}


def main() -> None:
    emp_id = os.environ.get("RUNNER_EMPLOYEE_ID", "").strip()
    password = os.environ.get("RUNNER_PASSWORD", "").strip()
    if not emp_id or not password:
        raise SystemExit("Set RUNNER_EMPLOYEE_ID and RUNNER_PASSWORD environment variables first.")

    if DATA_PATH.exists():
        existing = json.loads(DATA_PATH.read_text(encoding="utf-8"))
        if "monthlyTrend" in existing and not MONTHLY_TREND_PATH.exists():
            MONTHLY_TREND_PATH.write_text(json.dumps(existing["monthlyTrend"], indent=2), encoding="utf-8")
    else:
        monthly_trend = json.loads(MONTHLY_TREND_PATH.read_text(encoding="utf-8")) if MONTHLY_TREND_PATH.exists() else []
        existing = {
            "meta": {
                "source": f"{BASE_URL}/administrative/dashboard",
                "currency": "BDT",
            },
            "monthlyTrend": monthly_trend,
        }
    now = datetime.now(BDT_TZ)
    today_str = now.strftime("%Y-%m-%d")
    yesterday_str = (now - timedelta(days=1)).strftime("%Y-%m-%d")
    next_8am = (now + timedelta(days=1)).replace(hour=8, minute=0, second=0, microsecond=0)

    with requests.Session() as session:
        csrf = login_and_get_csrf(session, emp_id, password)
        dash_kpis = fetch_dashboard_kpis(session)
        org_units = fetch_organogram_units(session)
        target_headers, target_rows = fetch_target_sheet_rows(session)
        cookies = session.cookies

    days_in_month = calendar.monthrange(now.year, now.month)[1]
    day_results: dict[int, tuple[list[dict[str, Any]], list[dict[str, Any]]]] = {}

    def fetch_day(day_num: int) -> tuple[int, list[dict[str, Any]], list[dict[str, Any]]]:
        d_str = now.replace(day=day_num).strftime("%Y-%m-%d")
        coll_rows = (
            post_datatable(cookies, csrf, "/administrative/today-collection-details", d_str).get("data", [])
            if day_num <= now.day
            else []
        )
        pend_rows = post_datatable(cookies, csrf, "/administrative/daily-collectable-details", d_str).get("data", [])
        return day_num, coll_rows, pend_rows

    with ThreadPoolExecutor(max_workers=3) as pool:
        futures = [pool.submit(fetch_day, d) for d in range(1, days_in_month + 1)]
        for fut in as_completed(futures):
            d_num, c_rows, p_rows = fut.result()
            day_results[d_num] = (c_rows, p_rows)

    unit_stats: dict[str, dict[str, Any]] = {}
    static_org = load_org_mapping()

    def ensure_unit(zone: str, area: str, unit_name: str) -> dict[str, Any]:
        u_name = resolve_unit_name(unit_name, org_units)
        if u_name not in unit_stats:
            st = static_org.get(u_name, {})
            org = org_units.get(u_name, {})
            z = (st.get("division") or zone or org.get("zone") or "Unknown").strip()
            a = (st.get("area") or area or org.get("area") or "Unknown").strip()
            dist = (st.get("district") or a).strip()
            seg = st.get("segment") or classify_segment(z, a, u_name)
            unit_stats[u_name] = {
                "year": now.year,
                "month": now.month,
                "segment": seg,
                "division": z,
                "district": dist,
                "area": a,
                "unit": u_name,
                "empId": str(st.get("empId") or "").strip(),
                "officerName": str(st.get("officerName") or "").strip(),
                "subUnits": [],
                "totalFiles": 0,
                "monthPaidCustomers": 0,
                "todayScheduledAmount": 0.0,
                "todayCollectedAmount": 0.0,
                "todayScheduledCustomers": 0,
                "todayPaidCustomers": 0,
                "yesterdayScheduledCustomers": 0,
                "yesterdayPaidCustomers": 0,
                "yesterdayScheduledAmount": 0.0,
                "yesterdayCollectedAmount": 0.0,
                "monthTarget": 0.0,
                "currentTarget": 0.0,
                "monthCollected": 0.0,
                "monthCurrentCollected": 0.0,
                "monthArrearCollected": 0.0,
                "monthAdvanceCollected": 0.0,
                "todayCurrentCollected": 0.0,
                "todayArrearCollected": 0.0,
                "todayAdvanceCollected": 0.0,
                "totalReceivable": 0.0,
                "arrearDue": 0.0,
                "maturedFiles": 0,
                "maturedArrear": 0.0,
                "overdueUpTo1": 0,
                "overdue1Plus": 0,
                "overdue2Plus": 0,
                "overdue3Plus": 0,
                "_paid_orders": set(),
            }
        return unit_stats[u_name]

    for u_name, info in org_units.items():
        ensure_unit(info["zone"], info["area"], u_name)

    # 1. Process all 4,269+ rows from Target Sheet Excel & build order_targets lookup
    col_idx = {h.lower(): i for i, h in enumerate(target_headers)}
    idx_order = col_idx.get("order no", 0)
    idx_cust = col_idx.get("customer name", 1)
    idx_arr = col_idx.get("arrear target", 2)
    idx_curr = col_idx.get("current target", 3)
    idx_recv = col_idx.get("market receivable", 4)
    idx_tot = col_idx.get("total target", 5)
    idx_unit = col_idx.get("unit name", 6)
    idx_last_emi = col_idx.get("last emi date", 9)
    today_date = now.date()

    order_remaining_targets: dict[str, dict[str, float]] = {}
    order_last_emi: dict[str, datetime] = {}
    risk_files: list[dict[str, Any]] = []
    for row in target_rows:
        if len(row) <= max(idx_order, idx_arr, idx_curr, idx_recv, idx_tot, idx_unit):
            continue
        ord_no = str(row[idx_order] or "").strip()
        cust_name_t = str(row[idx_cust] or "Customer").strip() if idx_cust < len(row) else "Customer"
        arr_t = parse_bdt(row[idx_arr])
        curr_t = parse_bdt(row[idx_curr])
        recv = parse_bdt(row[idx_recv])
        tot_t = parse_bdt(row[idx_tot])
        raw_unit = str(row[idx_unit] or "")
        last_emi_dt = parse_excel_date(row[idx_last_emi]) if idx_last_emi < len(row) else None

        if ord_no:
            order_remaining_targets[ord_no] = {"arrear": arr_t, "current": curr_t}
            if last_emi_dt:
                order_last_emi[ord_no] = last_emi_dt

        u = ensure_unit("", "", raw_unit)
        u["totalFiles"] += 1
        u["arrearDue"] += arr_t
        u["currentTarget"] += curr_t
        u["monthTarget"] += tot_t
        u["totalReceivable"] += recv

        if arr_t > 0 and curr_t > 0 and arr_t <= curr_t:
            u["overdueUpTo1"] += 1
        if arr_t > 0:
            u["overdue1Plus"] += 1
        if curr_t > 0 and arr_t >= 2 * curr_t:
            u["overdue2Plus"] += 1
        if curr_t > 0 and arr_t >= 3 * curr_t:
            u["overdue3Plus"] += 1

        is_matured = bool(last_emi_dt and last_emi_dt.date() < today_date and (arr_t > 0 or recv > 0))
        if is_matured:
            u["maturedFiles"] += 1
            u["maturedArrear"] += arr_t if arr_t > 0 else recv

        if arr_t > 0 or is_matured:
            risk_files.append({
                "orderNo": ord_no,
                "customerName": cust_name_t,
                "unit": u["unit"],
                "empId": u["empId"],
                "officerName": u["officerName"],
                "division": u["division"],
                "area": u["area"],
                "segment": u["segment"],
                "arrearTarget": round(arr_t, 2),
                "currentTarget": round(curr_t, 2),
                "receivable": round(recv, 2),
                "lastEmiDate": last_emi_dt.strftime("%Y-%m-%d") if last_emi_dt else "",
                "matured": is_matured,
            })

    # Pre-collect running installment (inst_id, e.g. EMI_7 -> 7) across all month's daily collectable rows
    order_running_kisti: dict[str, int] = {}
    for d_num in range(1, days_in_month + 1):
        _, p_rows = day_results[d_num]
        for r in p_rows:
            o_no = str(r.get("ord_no") or r.get("order_no") or "").strip()
            inst_raw = str(r.get("inst_id") or "").strip()
            m_inst = re.match(r"^(?:EMI[_\-\s]*)?(\d+)$", inst_raw, re.I)
            if o_no and m_inst and o_no not in order_running_kisti:
                k_val = int(m_inst.group(1))
                if 1 <= k_val <= 84:
                    order_running_kisti[o_no] = k_val

    def get_kisti_info(o_no: str) -> tuple[Any, Any]:
        run_k = order_running_kisti.get(o_no)
        last_dt = order_last_emi.get(o_no)
        tot_k: Any = ""
        run_disp: Any = run_k if run_k is not None else ""
        if run_k is not None and last_dt is not None:
            rem_m = max(0, (last_dt.year - now.year) * 12 + (last_dt.month - now.month))
            tot_k = run_k + rem_m
        elif last_dt is not None and last_dt.date() < today_date:
            run_disp = "Matured"
        return tot_k, run_disp

    # 2. Process Daily Trend, Today/Yesterday & Customer-Wise Payments
    daily_trend: list[dict[str, Any]] = []
    customer_payments: list[dict[str, Any]] = []
    advance_payments: list[dict[str, Any]] = []
    today_schedule: list[dict[str, Any]] = []

    today_coll_total = 0.0
    today_pend_total = 0.0
    today_paid_cust = 0
    today_pend_cust = 0
    yest_coll_total = 0.0
    yest_pend_total = 0.0
    yest_paid_cust = 0
    yest_pend_cust = 0

    for day_num in range(1, days_in_month + 1):
        d_str = now.replace(day=day_num).strftime("%Y-%m-%d")
        coll_rows, pend_rows = day_results[day_num]

        day_coll_amt = sum(parse_bdt(r.get("total_collection") or r.get("collection_amount")) for r in coll_rows)
        day_pend_amt = sum(parse_bdt(r.get("total_collectable") or r.get("target_total")) for r in pend_rows)
        day_paid_cnt = len(coll_rows)
        day_pend_cnt = len(pend_rows)

        day_curr_amt = 0.0
        day_arr_amt = 0.0
        day_adv_amt = 0.0

        for r in coll_rows:
            raw_u = r.get("sub_unit_name") or r.get("unit_name", "")
            u = ensure_unit(r.get("zone_name", ""), r.get("area_name", ""), raw_u)
            coll_only = parse_bdt(r.get("collection_amount"))
            penalty = parse_bdt(r.get("collection_penalty"))
            tot_amt = parse_bdt(r.get("total_collection")) or (coll_only + penalty)
            ord_no = str(r.get("order_no") or "").strip()
            cust_name = str(r.get("customer_name") or "Customer").split(",")[0].strip()

            # Allocate payment: Arrear -> Current -> Advance
            rem = coll_only if coll_only > 0 else tot_amt
            t_info = order_remaining_targets.get(ord_no)
            p_arr = 0.0
            p_curr = 0.0
            p_adv = 0.0
            if t_info:
                if t_info["arrear"] > 0 and rem > 0:
                    take = min(rem, t_info["arrear"])
                    p_arr += take
                    t_info["arrear"] -= take
                    rem -= take
                if t_info["current"] > 0 and rem > 0:
                    take = min(rem, t_info["current"])
                    p_curr += take
                    t_info["current"] -= take
                    rem -= take
                if rem > 0:
                    p_adv += rem
            else:
                p_adv = rem

            if p_adv > 0 and p_arr == 0 and p_curr == 0:
                p_type = "Advance"
            elif p_arr > 0 and p_curr == 0 and p_adv == 0:
                p_type = "Arrear"
            elif p_curr > 0 and p_arr == 0 and p_adv == 0:
                p_type = "Current"
            else:
                p_type = "Mixed"

            day_curr_amt += p_curr
            day_arr_amt += p_arr
            day_adv_amt += p_adv

            u["monthCollected"] += tot_amt
            u["monthCurrentCollected"] += p_curr
            u["monthArrearCollected"] += p_arr
            u["monthAdvanceCollected"] += p_adv
            if ord_no:
                u["_paid_orders"].add(ord_no)

            if d_str == today_str:
                u["todayCollectedAmount"] += tot_amt
                u["todayScheduledAmount"] += tot_amt
                u["todayPaidCustomers"] += 1
                u["todayScheduledCustomers"] += 1
                u["todayCurrentCollected"] += p_curr
                u["todayArrearCollected"] += p_arr
                u["todayAdvanceCollected"] += p_adv
                tot_k, run_k = get_kisti_info(ord_no)
                today_schedule.append({
                    "orderNo": ord_no,
                    "customerName": cust_name,
                    "unit": u["unit"],
                    "empId": u["empId"],
                    "officerName": u["officerName"],
                    "area": u["area"],
                    "division": u["division"],
                    "segment": u["segment"],
                    "totalKisti": tot_k,
                    "runningKisti": run_k,
                    "scheduledAmount": round(tot_amt, 2),
                    "paidAmount": round(tot_amt, 2),
                    "status": "Paid",
                })
            elif d_str == yesterday_str:
                u["yesterdayCollectedAmount"] += tot_amt
                u["yesterdayScheduledAmount"] += tot_amt
                u["yesterdayPaidCustomers"] += 1
                u["yesterdayScheduledCustomers"] += 1

            tot_k_p, run_k_p = get_kisti_info(ord_no)
            customer_payments.append({
                "date": d_str,
                "orderNo": ord_no,
                "customerName": cust_name,
                "unit": u["unit"],
                "empId": u["empId"],
                "officerName": u["officerName"],
                "division": u["division"],
                "area": u["area"],
                "segment": u["segment"],
                "totalKisti": tot_k_p,
                "runningKisti": run_k_p,
                "collectionAmount": round(coll_only, 2),
                "penalty": round(penalty, 2),
                "totalAmount": round(tot_amt, 2),
                "currentAmount": round(p_curr, 2),
                "arrearAmount": round(p_arr, 2),
                "advanceAmount": round(p_adv, 2),
                "type": p_type,
            })

            if p_adv > 0:
                advance_payments.append({
                    "date": d_str,
                    "customerName": cust_name,
                    "orderNo": ord_no,
                    "unit": u["unit"],
                    "division": u["division"],
                    "area": u["area"],
                    "segment": u["segment"],
                    "amount": round(p_adv, 2),
                })

        for r in pend_rows:
            raw_u = r.get("sub_unit_name") or r.get("unit_name", "")
            u = ensure_unit(r.get("zone_name", ""), r.get("area_name", ""), raw_u)
            amt = parse_bdt(r.get("total_collectable") or r.get("target_total"))
            if d_str == today_str:
                u["todayScheduledAmount"] += amt
                u["todayScheduledCustomers"] += 1
                ord_no = str(r.get("order_no") or r.get("ord_no") or "").strip()
                cust_name = str(r.get("customer_name") or r.get("cutomer_name") or "Customer").split(",")[0].strip()
                tot_k_s, run_k_s = get_kisti_info(ord_no)
                today_schedule.append({
                    "orderNo": ord_no,
                    "customerName": cust_name,
                    "unit": u["unit"],
                    "empId": u["empId"],
                    "officerName": u["officerName"],
                    "area": u["area"],
                    "division": u["division"],
                    "segment": u["segment"],
                    "totalKisti": tot_k_s,
                    "runningKisti": run_k_s,
                    "scheduledAmount": round(amt, 2),
                    "paidAmount": 0.0,
                    "status": "Pending",
                })
            elif d_str == yesterday_str:
                u["yesterdayScheduledAmount"] += amt
                u["yesterdayScheduledCustomers"] += 1

        daily_trend.append({
            "date": d_str,
            "scheduledAmount": round(day_coll_amt + day_pend_amt, 2),
            "collectedAmount": round(day_coll_amt, 2),
            "currentCollected": round(day_curr_amt, 2),
            "arrearCollected": round(day_arr_amt, 2),
            "advanceCollected": round(day_adv_amt, 2),
            "scheduledCustomers": day_paid_cnt + day_pend_cnt,
            "paidCustomers": day_paid_cnt,
        })

        if d_str == today_str:
            today_coll_total = day_coll_amt
            today_pend_total = day_pend_amt
            today_paid_cust = day_paid_cnt
            today_pend_cust = day_pend_cnt
        elif d_str == yesterday_str:
            yest_coll_total = day_coll_amt
            yest_pend_total = day_pend_amt
            yest_paid_cust = day_paid_cnt
            yest_pend_cust = day_pend_cnt

    final_units: list[dict[str, Any]] = []
    for u in unit_stats.values():
        paid_set = u.pop("_paid_orders")
        u["monthPaidCustomers"] = len(paid_set)
        # Skip empty placeholder Unknown unit if it has zero activity
        if u["unit"] == "Unknown" and u["totalFiles"] == 0 and u["monthCollected"] == 0:
            continue
        for k in [
            "monthTarget", "currentTarget", "totalReceivable", "arrearDue", "maturedArrear",
            "todayScheduledAmount", "todayCollectedAmount", "yesterdayScheduledAmount", "yesterdayCollectedAmount",
            "monthCollected", "monthCurrentCollected", "monthArrearCollected", "monthAdvanceCollected",
            "todayCurrentCollected", "todayArrearCollected", "todayAdvanceCollected",
        ]:
            u[k] = round(u[k], 2)
        final_units.append(u)

    final_units.sort(key=lambda x: (x["segment"], x["division"], x["unit"]))
    customer_payments.sort(key=lambda x: x["date"], reverse=True)
    advance_payments.sort(key=lambda x: x["date"], reverse=True)

    total_month_target = round(sum(u["monthTarget"] for u in final_units), 2)
    total_curr_target = round(sum(u["currentTarget"] for u in final_units), 2)
    total_arrear_due = round(sum(u["arrearDue"] for u in final_units), 2)

    existing["meta"]["lastUpdated"] = now.isoformat()
    existing["meta"]["nextScheduledSync"] = next_8am.isoformat()
    existing["meta"]["note"] = (
        f"Live synced from Runner Target Sheet ({len(target_rows)} files) & daily APIs on "
        f"{now.strftime('%d %b %Y %H:%M BDT')}: {len(final_units)} units, {len(customer_payments)} customer payments."
    )

    existing["summary"] = {
        "todayDate": today_str,
        "yesterdayDate": yesterday_str,
        "todayCollectionAmount": round(today_coll_total, 2),
        "todayDashboardCardAmount": dash_kpis["todayDashboardCardAmount"],
        "todayCollectableRemaining": round(today_pend_total, 2),
        "todayScheduledAmount": round(today_coll_total + today_pend_total, 2),
        "todayScheduledCustomers": today_paid_cust + today_pend_cust,
        "todayPaidCustomers": today_paid_cust,
        "todayPendingCustomers": today_pend_cust,
        "yesterdayScheduledAmount": round(yest_coll_total + yest_pend_total, 2),
        "yesterdayCollectedAmount": round(yest_coll_total, 2),
        "yesterdayDashboardCardAmount": dash_kpis["yesterdayDashboardCardAmount"],
        "yesterdayScheduledCustomers": yest_paid_cust + yest_pend_cust,
        "yesterdayPaidCustomers": yest_paid_cust,
        "thisMonthCollection": dash_kpis["thisMonthCollection"],
        "lastMonthCollection": dash_kpis["lastMonthCollection"],
        "monthlyTarget": total_month_target,
    }
    existing["recoveryMix"] = {
        "monthCurrentCollected": round(sum(u["monthCurrentCollected"] for u in final_units), 2),
        "monthCurrentTarget": total_curr_target,
        "monthArrearCollected": round(sum(u["monthArrearCollected"] for u in final_units), 2),
        "monthArrearTarget": total_arrear_due,
        "monthAdvanceCollected": round(sum(u["monthAdvanceCollected"] for u in final_units), 2),
        "todayCurrentCollected": round(sum(u["todayCurrentCollected"] for u in final_units), 2),
        "todayArrearCollected": round(sum(u["todayArrearCollected"] for u in final_units), 2),
        "todayAdvanceCollected": round(sum(u["todayAdvanceCollected"] for u in final_units), 2),
    }
    today_schedule.sort(key=lambda x: (0 if x["status"] == "Pending" else 1, -x["scheduledAmount"]))
    risk_files.sort(key=lambda x: (-x["arrearTarget"], -x["receivable"]))
    existing["todaySchedule"] = today_schedule
    existing["riskFiles"] = risk_files
    existing["advancePayments"] = advance_payments
    existing["customerPayments"] = customer_payments
    existing["dailyTrend"] = daily_trend
    existing["units"] = final_units

    DATA_PATH.write_text(json.dumps(existing, indent=2), encoding="utf-8")

    # Generate AES-256-GCM encrypted files per scope (HOD + each Division/Zone)
    scope_passwords = load_scope_passwords()
    if scope_passwords:
        SCOPES_DIR.mkdir(parents=True, exist_ok=True)
        manifest_scopes = []
        for scope_name, pwd in scope_passwords.items():
            if not pwd:
                continue
            slug = re.sub(r"[^a-zA-Z0-9_-]", "_", scope_name)
            scoped_payload = build_scoped_payload(existing, scope_name)
            enc = encrypt_payload(scoped_payload, pwd)
            enc_path = SCOPES_DIR / f"{slug}.enc.json"
            enc_path.write_text(json.dumps(enc, separators=(",", ":")), encoding="utf-8")
            manifest_scopes.append({
                "id": scope_name,
                "slug": slug,
                "file": f"data/scopes/{slug}.enc.json",
            })
        SCOPES_MANIFEST_PATH.write_text(
            json.dumps({"lastUpdated": now.isoformat(), "scopes": manifest_scopes}, indent=2),
            encoding="utf-8",
        )
        print(f"Encrypted {len(manifest_scopes)} scope files into {SCOPES_DIR}")

    print(
        f"Synced {len(target_rows)} files, {len(final_units)} units, "
        f"{len(customer_payments)} customer payments, {len(advance_payments)} advance payments, "
        f"{len(today_schedule)} today schedule rows"
    )


if __name__ == "__main__":
    main()

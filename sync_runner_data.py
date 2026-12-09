"""Runner Portal Full Data Sync Script.

Fetches live authenticated data from https://rml.singularitybd.co:
1. /administrative/target/download (Full Target Sheet Excel: 4,200+ files with
   Arrear Target, Current Target, Market Receivable, Total Target, Last EMI Date)
2. /administrative/dashboard (Monthly & Last Month totals)
3. /administrative/credit-sales-organogram (Full Zone / Area / Unit hierarchy)
4. /administrative/today-collection-details (Daily collections per unit & customer)
5. /administrative/daily-collectable-details (Full month 1..31 scheduled & pending dues)
6. /administrative/reports/data/final-collection (Current, Arrear, and Advance breakdown)

Updates data/dashboard_data.json with complete, gap-free daily and unit-level data.
"""

from __future__ import annotations

import calendar
import io
import json
import os
import re
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import openpyxl
import requests
from bs4 import BeautifulSoup

BASE_URL = "https://rml.singularitybd.co"
DATA_PATH = Path(__file__).parent / "data" / "dashboard_data.json"
ORG_MAP_PATH = Path(__file__).parent / "data" / "org_mapping.json"
BDT_TZ = timezone(timedelta(hours=6))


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
    """Keep individual sub-unit codes (e.g. SM1-3, SB3-5, A1-1) intact."""
    return (raw_unit or "").strip() or "Unknown"


def fetch_target_sheet_rows(session: requests.Session) -> list[tuple[Any, ...]]:
    """Download Target Sheet Excel from /administrative/target/download (fallback to local file)."""
    try:
        resp = session.get(f"{BASE_URL}/administrative/target/download", timeout=90)
        resp.raise_for_status()
        wb = openpyxl.load_workbook(io.BytesIO(resp.content), read_only=True)
        ws = wb.active
        return list(ws.iter_rows(values_only=True))[1:]
    except Exception:
        local_files = sorted(Path(__file__).parent.glob("*target_sheet.xlsx"), reverse=True)
        if local_files:
            wb = openpyxl.load_workbook(local_files[0], read_only=True)
            ws = wb.active
            return list(ws.iter_rows(values_only=True))[1:]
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


def fetch_final_collection_month(
    session: requests.Session,
    year_month_prefix: str,
) -> list[dict[str, Any]]:
    headers = {"X-Requested-With": "XMLHttpRequest", "Accept": "application/json"}
    resp = session.get(
        f"{BASE_URL}/administrative/reports/data/final-collection",
        params={"draw": 1, "start": 0, "length": 2000},
        headers=headers,
        timeout=45,
    )
    resp.raise_for_status()
    rows = resp.json().get("data", [])
    return [r for r in rows if str(r.get("created_at", "")).startswith(year_month_prefix)]


def main() -> None:
    emp_id = os.environ.get("RUNNER_EMPLOYEE_ID", "").strip()
    password = os.environ.get("RUNNER_PASSWORD", "").strip()
    if not emp_id or not password:
        raise SystemExit("Set RUNNER_EMPLOYEE_ID and RUNNER_PASSWORD environment variables first.")

    existing = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    now = datetime.now(BDT_TZ)
    today_str = now.strftime("%Y-%m-%d")
    yesterday_str = (now - timedelta(days=1)).strftime("%Y-%m-%d")
    ym_prefix = now.strftime("%Y-%m")
    next_8am = (now + timedelta(days=1)).replace(hour=8, minute=0, second=0, microsecond=0)

    with requests.Session() as session:
        csrf = login_and_get_csrf(session, emp_id, password)
        dash_kpis = fetch_dashboard_kpis(session)
        org_units = fetch_organogram_units(session)
        target_rows = fetch_target_sheet_rows(session)
        final_rows = fetch_final_collection_month(session, ym_prefix)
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
                "subUnits": [],
                "totalFiles": 0,
                "todayScheduledAmount": 0.0,
                "todayCollectedAmount": 0.0,
                "todayScheduledCustomers": 0,
                "todayPaidCustomers": 0,
                "yesterdayScheduledCustomers": 0,
                "yesterdayPaidCustomers": 0,
                "yesterdayCollectedAmount": 0.0,
                "monthTarget": 0.0,
                "currentTarget": 0.0,
                "monthCollected": 0.0,
                "totalReceivable": 0.0,
                "arrearDue": 0.0,
                "maturedFiles": 0,
                "maturedArrear": 0.0,
                "overdue1Plus": 0,
                "overdue2Plus": 0,
                "overdue3Plus": 0,
            }
        return unit_stats[u_name]

    for u_name, info in org_units.items():
        ensure_unit(info["zone"], info["area"], u_name)

    # 1. Process all 4,269+ rows from Target Sheet Excel
    # Header: Order No, Customer Name, Arrear Target, Current Target, Inst Due Date, Market Receivable, Total Target, Unit Name, Last EMI Date
    for row in target_rows:
        if len(row) < 9:
            continue
        arr_t = float(row[2] or 0)
        curr_t = float(row[3] or 0)
        recv = float(row[5] or 0)
        tot_t = float(row[6] or 0)
        raw_unit = str(row[7] or "")
        last_emi = str(row[8] or "")[:10]

        u = ensure_unit("", "", raw_unit)
        u["totalFiles"] += 1
        u["arrearDue"] += arr_t
        u["currentTarget"] += curr_t
        u["monthTarget"] += tot_t
        u["totalReceivable"] += recv

        if arr_t > 0:
            u["overdue1Plus"] += 1
        if curr_t > 0 and arr_t >= 2 * curr_t:
            u["overdue2Plus"] += 1
        if curr_t > 0 and arr_t >= 3 * curr_t:
            u["overdue3Plus"] += 1

        if last_emi and last_emi < today_str and (arr_t > 0 or recv > 0):
            u["maturedFiles"] += 1
            u["maturedArrear"] += arr_t if arr_t > 0 else recv

    # 2. Process Daily Trend & Today/Yesterday actual collections + dues
    daily_trend: list[dict[str, Any]] = []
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

        daily_trend.append({
            "date": d_str,
            "scheduledAmount": round(day_coll_amt + day_pend_amt, 2),
            "collectedAmount": round(day_coll_amt, 2),
            "scheduledCustomers": day_paid_cnt + day_pend_cnt,
            "paidCustomers": day_paid_cnt,
        })

        for r in coll_rows:
            u = ensure_unit(r.get("zone_name", ""), r.get("area_name", ""), r.get("sub_unit_name") or r.get("unit_name", ""))
            amt = parse_bdt(r.get("total_collection") or r.get("collection_amount"))
            u["monthCollected"] += amt
            if d_str == today_str:
                u["todayCollectedAmount"] += amt
                u["todayScheduledAmount"] += amt
                u["todayPaidCustomers"] += 1
                u["todayScheduledCustomers"] += 1
            elif d_str == yesterday_str:
                u["yesterdayCollectedAmount"] += amt
                u["yesterdayPaidCustomers"] += 1
                u["yesterdayScheduledCustomers"] += 1

        for r in pend_rows:
            u = ensure_unit(r.get("zone_name", ""), r.get("area_name", ""), r.get("sub_unit_name") or r.get("unit_name", ""))
            amt = parse_bdt(r.get("total_collectable") or r.get("target_total"))
            if d_str == today_str:
                u["todayScheduledAmount"] += amt
                u["todayScheduledCustomers"] += 1
            elif d_str == yesterday_str:
                u["yesterdayScheduledCustomers"] += 1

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

    # 3. Process Current / Arrear / Advance from final-collection
    month_curr_coll = 0.0
    month_arr_coll = 0.0
    today_curr_coll = 0.0
    today_arr_coll = 0.0
    advance_payments: list[dict[str, Any]] = []

    for r in final_rows:
        c_date = str(r.get("created_at", ""))[:10]
        curr = parse_bdt(r.get("current_amount"))
        arr = parse_bdt(r.get("areer_amount"))
        adv = parse_bdt(r.get("advanced_collection"))
        month_curr_coll += curr
        month_arr_coll += arr
        if c_date == today_str:
            today_curr_coll += curr
            today_arr_coll += arr
        if adv > 0:
            raw_unit = str(r.get("unit_id") or "")
            u_name = resolve_unit_name(raw_unit, org_units)
            org = org_units.get(u_name, {})
            z = org.get("zone", "Unknown")
            a = org.get("area", "Unknown")
            advance_payments.append({
                "date": c_date,
                "customerName": r.get("customer_name") or r.get("employee_name") or "Customer",
                "orderNo": r.get("order_no") or "",
                "unit": u_name,
                "division": z,
                "area": a,
                "segment": classify_segment(z, a, u_name),
                "amount": round(adv, 2),
            })

    final_units: list[dict[str, Any]] = []
    for u in unit_stats.values():
        u["monthTarget"] = round(u["monthTarget"], 2)
        u["currentTarget"] = round(u["currentTarget"], 2)
        u["totalReceivable"] = round(u["totalReceivable"], 2)
        u["arrearDue"] = round(u["arrearDue"], 2)
        u["maturedArrear"] = round(u["maturedArrear"], 2)
        u["todayScheduledAmount"] = round(u["todayScheduledAmount"], 2)
        u["todayCollectedAmount"] = round(u["todayCollectedAmount"], 2)
        u["yesterdayCollectedAmount"] = round(u["yesterdayCollectedAmount"], 2)
        u["monthCollected"] = round(u["monthCollected"], 2)
        final_units.append(u)

    final_units.sort(key=lambda x: (x["segment"], x["division"], x["unit"]))

    total_month_target = round(sum(u["monthTarget"] for u in final_units), 2)
    total_curr_target = round(sum(u["currentTarget"] for u in final_units), 2)
    total_arrear_due = round(sum(u["arrearDue"] for u in final_units), 2)

    existing["meta"]["lastUpdated"] = now.isoformat()
    existing["meta"]["nextScheduledSync"] = next_8am.isoformat()
    existing["meta"]["note"] = (
        f"Live synced from Runner Target Sheet ({len(target_rows)} files) & daily APIs on "
        f"{now.strftime('%d %b %Y %H:%M BDT')}: {len(final_units)} units."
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
        "monthCurrentCollected": round(month_curr_coll, 2),
        "monthCurrentTarget": total_curr_target,
        "monthArrearCollected": round(month_arr_coll, 2),
        "monthArrearTarget": total_arrear_due,
        "todayCurrentCollected": round(today_curr_coll, 2),
        "todayArrearCollected": round(today_arr_coll, 2),
    }
    existing["advancePayments"] = advance_payments
    existing["dailyTrend"] = daily_trend
    existing["units"] = final_units

    DATA_PATH.write_text(json.dumps(existing, indent=2), encoding="utf-8")
    print(
        f"Synced {len(target_rows)} files across {len(final_units)} units, "
        f"{len(daily_trend)} days at {now.isoformat()}"
    )


if __name__ == "__main__":
    main()

// Runner Collection & Recovery Dashboard Logic (Compact, Editable & Customizable)

const STORAGE_KEY = 'runner_dashboard_custom_v1';

const WIDGET_LABELS = {
  banner: 'National Arrear Banner',
  kpis: 'KPI Summary Cards',
  mix: 'Current/Arrear/Advance Mix',
  dailyChart: 'Daily Chart',
  monthlyChart: 'Yearly Monthly Chart',
  insights: 'Top & Risk Units',
  breakdown: 'Breakdown Table',
  riskDetails: 'Matured & Overdue Files',
  todaySchedule: "Today's Payment Schedule",
  customerDetails: 'Customer Payment Details',
};

const AUTH_SESSION_KEY = 'runner_dash_auth_v1';

const state = {
  data: null,
  authScope: null,
  authPassword: null,
  scopesManifest: [],
  segment: 'All',
  year: '2026',
  month: '12',
  division: [],
  district: [],
  area: [],
  unit: [],
  activeTab: 'unit',
  tableSearch: '',
  schedSearch: '',
  schedStatus: 'All',
  riskCategory: 'matured',
  riskSearch: '',
  custSearch: '',
  custType: 'All',
  custDate: 'All',
  custGroupByOrder: true,
  editMode: false,
  custom: loadCustomState(),
  charts: { daily: null, monthly: null },
};

function loadCustomState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        hiddenWidgets: parsed.hiddenWidgets || [],
        unitEdits: parsed.unitEdits || {},
        customColumns: parsed.customColumns || [],
        customTables: parsed.customTables || [],
      };
    }
  } catch (e) {}
  return { hiddenWidgets: [], unitEdits: {}, customColumns: [], customTables: [] };
}

function saveCustomState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.custom));
  } catch (e) {}
}

const fmtBDT = (num) => '৳' + Math.round(Number(num) || 0).toLocaleString('en-IN');
const fmtNum = (num) => (Number(num) || 0).toLocaleString('en-IN');
const pct = (part, total) => (!total || total <= 0 ? 0 : Math.round((part / total) * 1000) / 10);

const achvBadge = (val) => {
  if (val >= 80) return 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300';
  if (val >= 50) return 'bg-amber-100 text-amber-800 ring-1 ring-amber-300';
  return 'bg-rose-100 text-rose-800 ring-1 ring-rose-300';
};

const typeBadge = (t) => {
  if (t === 'Current') return 'bg-blue-100 text-blue-800';
  if (t === 'Arrear') return 'bg-orange-100 text-orange-800';
  if (t === 'Advance') return 'bg-cyan-100 text-cyan-800';
  return 'bg-purple-100 text-purple-800';
};

function b64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function decryptPayload(encObj, password) {
  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const aesKey = await window.crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64ToBytes(encObj.salt), iterations: 100000, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  const plainBuf = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64ToBytes(encObj.iv) },
    aesKey,
    b64ToBytes(encObj.ct)
  );
  return JSON.parse(new TextDecoder().decode(plainBuf));
}

function getAuthParamsFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return {
    scope: (params.get('div') || params.get('scope') || '').trim(),
    key: (params.get('k') || params.get('key') || '').trim(),
  };
}

async function initAuthAndManifest() {
  try {
    const res = await fetch('data/scopes_manifest.json?t=' + Date.now());
    if (!res.ok) throw new Error('Manifest HTTP ' + res.status);
    const manifest = await res.json();
    state.scopesManifest = manifest.scopes || [];
  } catch (err) {
    console.warn('Scopes manifest not found, falling back:', err);
    state.scopesManifest = [];
  }

  const { scope: urlScope, key: urlKey } = getAuthParamsFromUrl();
  if (urlScope && urlKey) {
    const match = state.scopesManifest.find((s) => s.id.toLowerCase() === urlScope.toLowerCase());
    if (match) {
      document.getElementById('loginScopeSubtitle').textContent = `Loading ${match.id} Dashboard...`;
      const ok = await unlockScope(match.id, urlKey, false);
      if (ok) return;
    } else {
      const errEl = document.getElementById('loginErrorMsg');
      errEl.textContent = `Unknown division: ${urlScope}`;
      errEl.classList.remove('hidden');
      return;
    }
  }

  try {
    const saved = JSON.parse(sessionStorage.getItem(AUTH_SESSION_KEY) || 'null');
    if (saved && saved.scope && saved.password) {
      if (!urlScope || saved.scope.toLowerCase() === urlScope.toLowerCase()) {
        const ok = await unlockScope(saved.scope, saved.password, true);
        if (ok) return;
      }
    }
  } catch (e) {}

  document.getElementById('loginScopeSubtitle').textContent = 'Private Dashboard';
  const errEl = document.getElementById('loginErrorMsg');
  errEl.textContent = 'Please open this dashboard using your assigned Division or HOD link.';
  errEl.classList.remove('hidden');
}

async function unlockScope(scopeId, password, silent = false) {
  const errEl = document.getElementById('loginErrorMsg');
  errEl.classList.add('hidden');
  const scopeInfo = state.scopesManifest.find((s) => s.id === scopeId);
  if (!scopeInfo) {
    if (!silent) {
      errEl.textContent = 'Invalid division scope selected.';
      errEl.classList.remove('hidden');
    }
    return false;
  }

  try {
    const res = await fetch(`${scopeInfo.file}?t=${Date.now()}`);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const encObj = await res.json();
    const decrypted = await decryptPayload(encObj, password);

    state.authScope = scopeId;
    state.authPassword = password;
    state.data = decrypted;
    sessionStorage.setItem(AUTH_SESSION_KEY, JSON.stringify({ scope: scopeId, password }));

    document.getElementById('loginGateOverlay').classList.add('hidden');
    const badge = document.getElementById('activeScopeBadge');
    badge.textContent = scopeId === 'HOD' ? 'HOD (All)' : scopeId;
    badge.classList.remove('hidden');

    document.getElementById('lastUpdatedText').textContent = new Date(
      state.data.meta.lastUpdated
    ).toLocaleString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
    populateMultiSelects();
    populateCustomerDates();
    renderAll();
    return true;
  } catch (err) {
    if (!silent) {
      errEl.textContent = 'Incorrect password for ' + scopeId + '. Please try again.';
      errEl.classList.remove('hidden');
    }
    sessionStorage.removeItem(AUTH_SESSION_KEY);
    return false;
  }
}

async function loadData() {
  if (!state.authScope || !state.authPassword) return;
  await unlockScope(state.authScope, state.authPassword, true);
}

function getEffectiveUnits() {
  if (!state.data) return [];
  return state.data.units.map((u) => {
    const ed = state.custom.unitEdits[u.unit];
    return ed ? { ...u, ...ed } : u;
  });
}

function getFilteredUnits() {
  return getEffectiveUnits().filter((u) => {
    if (state.segment !== 'All' && u.segment !== state.segment) return false;
    if (state.division.length && !state.division.includes(u.division)) return false;
    if (state.district.length && !state.district.includes(u.district)) return false;
    if (state.area.length && !state.area.includes(u.area)) return false;
    if (state.unit.length && !state.unit.includes(u.unit)) return false;
    return true;
  });
}

function renderMultiDropdown(key, values, allLabel) {
  const container = document.querySelector(`[data-multi="${key}"]`);
  const btnLabel = container.querySelector('.multi-label');
  const dropdown = container.querySelector('.multi-dropdown');
  const unique = [...new Set(values)].sort();

  state[key] = state[key].filter((v) => unique.includes(v));
  const selected = state[key];

  btnLabel.textContent = selected.length === 0 ? allLabel : selected.length === 1 ? selected[0] : `${selected[0]} +${selected.length - 1}`;

  dropdown.innerHTML = `
    <div class="mb-1.5 flex items-center justify-between border-b border-slate-100 pb-1.5">
      <button type="button" data-action="all" class="text-[11px] font-bold text-indigo-600 hover:underline">Select All</button>
      <button type="button" data-action="clear" class="text-[11px] font-bold text-rose-600 hover:underline">Clear</button>
    </div>
    <div class="multi-panel space-y-1">
      ${unique.map((v) => `
        <label class="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-xs hover:bg-indigo-50">
          <input type="checkbox" value="${v}" ${selected.includes(v) ? 'checked' : ''} class="rounded border-slate-300 text-indigo-600" />
          <span class="truncate font-medium text-slate-700">${v}</span>
        </label>
      `).join('')}
    </div>
  `;

  dropdown.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.addEventListener('change', () => {
      state[key] = [...dropdown.querySelectorAll('input:checked')].map((i) => i.value);
      if (['division', 'district', 'area'].includes(key)) populateMultiSelects();
      else renderMultiDropdown(key, unique, allLabel);
      renderAll();
    });
  });
  dropdown.querySelector('[data-action="all"]').addEventListener('click', () => {
    state[key] = [...unique];
    populateMultiSelects();
    renderAll();
  });
  dropdown.querySelector('[data-action="clear"]').addEventListener('click', () => {
    state[key] = [];
    populateMultiSelects();
    renderAll();
  });
}

function populateMultiSelects() {
  const segUnits = getEffectiveUnits().filter((u) => state.segment === 'All' || u.segment === state.segment);
  renderMultiDropdown('division', segUnits.map((u) => u.division), 'All Divisions');

  const divUnits = segUnits.filter((u) => !state.division.length || state.division.includes(u.division));
  renderMultiDropdown('district', divUnits.map((u) => u.district), 'All Districts');

  const distUnits = divUnits.filter((u) => !state.district.length || state.district.includes(u.district));
  renderMultiDropdown('area', distUnits.map((u) => u.area), 'All Areas');

  const areaUnits = distUnits.filter((u) => !state.area.length || state.area.includes(u.area));
  renderMultiDropdown('unit', areaUnits.map((u) => u.unit), 'All Units');
}

function populateCustomerDates() {
  const sel = document.getElementById('custDateFilter');
  const dates = [...new Set((state.data.customerPayments || []).map((p) => p.date))].sort().reverse();
  sel.innerHTML = '<option value="All">All Dates</option>';
  dates.forEach((d) => {
    const opt = document.createElement('option');
    opt.value = d;
    opt.textContent = d;
    sel.appendChild(opt);
  });
}

function getFilteredAdvanceList() {
  return (state.data?.advancePayments || []).filter((a) => {
    if (state.segment !== 'All' && a.segment !== state.segment) return false;
    if (state.division.length && !state.division.includes(a.division)) return false;
    if (state.area.length && !state.area.includes(a.area)) return false;
    if (state.unit.length && !state.unit.includes(a.unit)) return false;
    return true;
  });
}

function renderKPIs(units) {
  const isUnfilteredAll =
    state.segment === 'All' && !state.division.length && !state.district.length && !state.area.length && !state.unit.length &&
    Object.keys(state.custom.unitEdits).length === 0;

  const sum = (key) => units.reduce((acc, u) => acc + (Number(u[key]) || 0), 0);

  const todayCollected = isUnfilteredAll ? state.data.summary.todayCollectionAmount : sum('todayCollectedAmount');
  const todayScheduled = isUnfilteredAll ? state.data.summary.todayScheduledAmount : sum('todayScheduledAmount');
  const todayPaidCust = isUnfilteredAll ? state.data.summary.todayPaidCustomers : sum('todayPaidCustomers');
  const todaySchedCust = isUnfilteredAll ? state.data.summary.todayScheduledCustomers : sum('todayScheduledCustomers');

  const yestCollected = isUnfilteredAll ? state.data.summary.yesterdayCollectedAmount : sum('yesterdayCollectedAmount');
  const yestScheduled = isUnfilteredAll ? state.data.summary.yesterdayScheduledAmount : sum('yesterdayScheduledAmount');
  const yestPaidCust = isUnfilteredAll ? state.data.summary.yesterdayPaidCustomers : sum('yesterdayPaidCustomers');
  const yestSchedCust = isUnfilteredAll ? state.data.summary.yesterdayScheduledCustomers : sum('yesterdayScheduledCustomers');

  const todayPct = pct(todayCollected, todayScheduled);
  document.getElementById('kpiTodayCollected').textContent = fmtBDT(todayCollected);
  document.getElementById('kpiTodayScheduled').textContent = fmtBDT(todayScheduled);
  document.getElementById('todayPctBadge').textContent = `${todayPct}%`;
  document.getElementById('todayProgressBar').style.width = `${Math.min(todayPct, 100)}%`;
  document.getElementById('kpiTodayCustomers').textContent = `${fmtNum(todayPaidCust)} / ${fmtNum(todaySchedCust)}`;

  const yestPct = pct(yestCollected, yestScheduled);
  document.getElementById('kpiYesterdayCollected').textContent = fmtBDT(yestCollected);
  document.getElementById('kpiYesterdayScheduled').textContent = fmtBDT(yestScheduled);
  document.getElementById('yesterdayPctBadge').textContent = `${yestPct}%`;
  document.getElementById('yesterdayProgressBar').style.width = `${Math.min(yestPct, 100)}%`;
  document.getElementById('kpiYesterdayCustomers').textContent = `${fmtNum(yestPaidCust)} / ${fmtNum(yestSchedCust)}`;

  let monthCollected = sum('monthCollected');
  let monthTarget = sum('monthTarget');
  let periodLabel = 'Dec 2026 Achievement';

  if (state.month === 'All') {
    periodLabel = `Full Year (${state.year}) Achievement`;
    monthCollected = state.data.monthlyTrend.reduce((acc, m) => acc + (state.segment === 'Sales' ? m.salesCollected : state.segment === 'Credit Sales' ? m.creditCollected : m.salesCollected + m.creditCollected), 0);
    monthTarget = state.data.monthlyTrend.reduce((acc, m) => acc + (state.segment === 'Sales' ? m.salesTarget : state.segment === 'Credit Sales' ? m.creditTarget : m.salesTarget + m.creditTarget), 0);
  } else if (state.month !== '12') {
    const mObj = state.data.monthlyTrend.find((m) => String(m.month) === state.month);
    if (mObj) {
      periodLabel = `${mObj.label} ${state.year} Achievement`;
      monthCollected = state.segment === 'Sales' ? mObj.salesCollected : state.segment === 'Credit Sales' ? mObj.creditCollected : mObj.salesCollected + mObj.creditCollected;
      monthTarget = state.segment === 'Sales' ? mObj.salesTarget : state.segment === 'Credit Sales' ? mObj.creditTarget : mObj.salesTarget + mObj.creditTarget;
    }
  } else if (isUnfilteredAll) {
    monthCollected = sum('monthCollected');
    monthTarget = sum('monthTarget');
  }

  const mPct = pct(monthCollected, monthTarget);
  const gap = Math.max(0, monthTarget - monthCollected);
  const monthPaidCust = sum('monthPaidCustomers');
  document.getElementById('periodLabel').textContent = periodLabel;
  document.getElementById('kpiMonthCollected').textContent = fmtBDT(monthCollected);
  document.getElementById('kpiMonthTarget').textContent = fmtBDT(monthTarget);
  document.getElementById('kpiMonthRemaining').textContent = fmtBDT(gap);
  document.getElementById('monthPctBadge').textContent = `${mPct}%`;
  document.getElementById('monthProgressBar').style.width = `${Math.min(mPct, 100)}%`;
  document.getElementById('kpiMonthPaidCust').textContent = `${fmtNum(monthPaidCust)} cust`;
  document.getElementById('kpiLastMonth').textContent = fmtBDT(state.data.summary.lastMonthCollection);

  const totalFiles = sum('totalFiles');
  document.getElementById('kpiOverdueLe1').textContent = fmtNum(sum('overdueUpTo1'));
  document.getElementById('kpiOverdue1').textContent = fmtNum(sum('overdue1Plus'));
  document.getElementById('kpiOverdue2').textContent = fmtNum(sum('overdue2Plus'));
  document.getElementById('kpiOverdue3').textContent = fmtNum(sum('overdue3Plus'));
  document.getElementById('kpiTotalFiles').textContent = fmtNum(totalFiles);
  document.getElementById('kpiUnitCount').textContent = fmtNum(units.length);

  const advList = getFilteredAdvanceList();
  const todayStr = state.data.summary.todayDate;
  const todayAdv = advList.filter((a) => a.date === todayStr);
  const totalAdvAmt = sum('monthAdvanceCollected') || advList.reduce((acc, a) => acc + (a.amount || 0), 0);
  const todayAdvAmt = sum('todayAdvanceCollected') || todayAdv.reduce((acc, a) => acc + (a.amount || 0), 0);
  document.getElementById('kpiAdvanceTotal').textContent = fmtBDT(totalAdvAmt);
  document.getElementById('kpiTodayAdvance').textContent = fmtBDT(todayAdvAmt);
  document.getElementById('kpiTodayAdvanceCust').textContent = fmtNum(todayAdv.length);
  document.getElementById('kpiAdvanceTotalCust').textContent = fmtNum(advList.length);

  const currColl = sum('monthCurrentCollected');
  const currTarget = sum('currentTarget');
  const arrColl = sum('monthArrearCollected');
  const arrTarget = sum('arrearDue');
  const todayCurr = sum('todayCurrentCollected');
  const todayArr = sum('todayArrearCollected');

  const yestStr = state.data.summary.yesterdayDate;
  const yestPayments = (state.data.customerPayments || []).filter((p) => {
    if (p.date !== yestStr) return false;
    if (state.segment !== 'All' && p.segment !== state.segment) return false;
    if (state.division.length && !state.division.includes(p.division)) return false;
    if (state.area.length && !state.area.includes(p.area)) return false;
    if (state.unit.length && !state.unit.includes(p.unit)) return false;
    return true;
  });
  const yestCurr = yestPayments.reduce((acc, p) => acc + (p.currentAmount || 0), 0);
  const yestArr = yestPayments.reduce((acc, p) => acc + (p.arrearAmount || 0), 0);

  document.getElementById('kpiTodayCardCurr').textContent = fmtBDT(todayCurr);
  document.getElementById('kpiTodayCardArr').textContent = fmtBDT(todayArr);
  document.getElementById('kpiYestCardCurr').textContent = fmtBDT(yestCurr);
  document.getElementById('kpiYestCardArr').textContent = fmtBDT(yestArr);
  document.getElementById('kpiMonthCardCurr').textContent = fmtBDT(currColl);
  document.getElementById('kpiMonthCardArr').textContent = fmtBDT(arrColl);

  document.getElementById('kpiCurrentColl').textContent = fmtBDT(currColl);
  document.getElementById('kpiCurrentTarget').textContent = fmtBDT(currTarget);
  document.getElementById('currentPctBadge').textContent = `${pct(currColl, currTarget)}%`;
  document.getElementById('kpiTodayCurrent').textContent = fmtBDT(todayCurr);

  document.getElementById('kpiArrearColl').textContent = fmtBDT(arrColl);
  document.getElementById('kpiArrearTarget').textContent = fmtBDT(arrTarget);
  document.getElementById('arrearPctBadge').textContent = `${pct(arrColl, arrTarget)}%`;
  document.getElementById('kpiTodayArrear').textContent = fmtBDT(todayArr);

  document.getElementById('kpiAdvMixTotal').textContent = fmtBDT(totalAdvAmt);
  document.getElementById('kpiAdvMixCust').textContent = fmtNum(advList.length);
  document.getElementById('kpiTodayAdvMix').textContent = fmtBDT(todayAdvAmt);

  const totalRecv = units.reduce((acc, u) => acc + (Number(u.totalReceivable) || Number(u.monthTarget) || 0), 0);
  const totalArr = sum('arrearDue');
  const maturedFiles = sum('maturedFiles');
  const maturedArrear = sum('maturedArrear');
  document.getElementById('natTotalFiles').textContent = fmtNum(totalFiles);
  document.getElementById('natPaidCustomers').textContent = fmtNum(monthPaidCust);
  document.getElementById('natTotalReceivable').textContent = fmtBDT(totalRecv);
  document.getElementById('natTotalArrear').textContent = fmtBDT(totalArr);
  document.getElementById('natArrearPct').textContent = `${pct(totalArr, totalRecv)}%`;
  document.getElementById('natMaturedFiles').textContent = fmtNum(maturedFiles);
  document.getElementById('natMaturedArrear').textContent = fmtBDT(maturedArrear);
}

function renderCharts() {
  const dailyCtx = document.getElementById('dailyChart').getContext('2d');
  const monthlyCtx = document.getElementById('monthlyChart').getContext('2d');
  if (state.charts.daily) state.charts.daily.destroy();
  if (state.charts.monthly) state.charts.monthly.destroy();

  const dLabels = state.data.dailyTrend.map((d) => d.date.slice(5));
  const dScheduled = state.data.dailyTrend.map((d) => Math.round(d.scheduledAmount / 100000) / 10);
  const dCollected = state.data.dailyTrend.map((d) => Math.round(d.collectedAmount / 100000) / 10);

  state.charts.daily = new Chart(dailyCtx, {
    type: 'bar',
    data: {
      labels: dLabels,
      datasets: [
        { label: 'Collected (M BDT)', data: dCollected, backgroundColor: '#10b981', borderRadius: 5 },
        { label: 'Scheduled Target (M BDT)', data: dScheduled, backgroundColor: '#6366f1', borderRadius: 5 },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      onClick: (_evt, elements) => {
        if (!elements || !elements.length) return;
        const idx = elements[0].index;
        const dObj = state.data?.dailyTrend?.[idx];
        if (dObj?.date) drillToCustomerPayments({ date: dObj.date, type: 'All' });
      },
      onHover: (evt, elements) => {
        if (evt?.native?.target) evt.native.target.style.cursor = elements.length ? 'pointer' : 'default';
      },
      plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11, weight: '600' } } } },
      scales: { y: { beginAtZero: true, grid: { color: '#f1f5f9' } }, x: { grid: { display: false } } },
    },
  });

  const mLabels = state.data.monthlyTrend.map((m) => m.label);
  const mSales = state.data.monthlyTrend.map((m) => Math.round(m.salesCollected / 1000000));
  const mCredit = state.data.monthlyTrend.map((m) => Math.round(m.creditCollected / 1000000));
  const mTarget = state.data.monthlyTrend.map((m) => Math.round((state.segment === 'Sales' ? m.salesTarget : state.segment === 'Credit Sales' ? m.creditTarget : m.salesTarget + m.creditTarget) / 1000000));

  const datasets = [
    { type: 'line', label: 'Monthly Target (M)', data: mTarget, borderColor: '#f59e0b', backgroundColor: '#f59e0b', borderWidth: 2, borderDash: [5, 4], pointRadius: 2.5, tension: 0.25, order: 0 },
  ];
  if (state.segment === 'All' || state.segment === 'Sales') datasets.push({ label: 'Sales (S)', data: mSales, backgroundColor: '#0ea5e9', borderRadius: 4, order: 1 });
  if (state.segment === 'All' || state.segment === 'Credit Sales') datasets.push({ label: 'Credit Sales', data: mCredit, backgroundColor: '#8b5cf6', borderRadius: 4, order: 2 });

  state.charts.monthly = new Chart(monthlyCtx, {
    type: 'bar',
    data: { labels: mLabels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11, weight: '600' } } } },
      scales: { y: { beginAtZero: true, stacked: true, grid: { color: '#f1f5f9' } }, x: { stacked: true, grid: { display: false } } },
    },
  });
}

function renderInsights(units) {
  const topEl = document.getElementById('topUnitsList');
  const riskEl = document.getElementById('riskUnitsList');

  const sortedTop = [...units]
    .filter((u) => u.todayScheduledCustomers > 0)
    .sort((a, b) => pct(b.todayPaidCustomers, b.todayScheduledCustomers) - pct(a.todayPaidCustomers, a.todayScheduledCustomers))
    .slice(0, 4);

  topEl.innerHTML = sortedTop.length
    ? sortedTop.map((u) => `
      <div class="flex items-center justify-between py-2">
        <div>
          <div class="flex items-center gap-1.5">
            <span class="font-bold text-slate-900 text-xs">${u.unit}</span>
            <span class="rounded-full px-1.5 py-0.5 text-[10px] font-bold ${u.segment === 'Sales' ? 'bg-sky-100 text-sky-800' : 'bg-violet-100 text-violet-800'}">${u.segment === 'Sales' ? 'S' : 'CR'}</span>
          </div>
          <div class="text-[11px] text-slate-500">${u.division} &bull; ${u.area} &bull; ${u.totalFiles || 0} files</div>
        </div>
        <div class="text-right">
          <div class="text-xs font-extrabold text-emerald-600 tabular-nums">${pct(u.todayPaidCustomers, u.todayScheduledCustomers)}% Paid</div>
          <div class="text-[11px] font-semibold text-indigo-600 tabular-nums">Month: ${pct(u.monthCollected, u.monthTarget)}%</div>
        </div>
      </div>
    `).join('')
    : '<p class="py-3 text-xs text-slate-400">No scheduled collections for today in current filter.</p>';

  const sortedRisk = [...units].sort((a, b) => b.overdue3Plus - a.overdue3Plus).slice(0, 4);
  riskEl.innerHTML = sortedRisk.length
    ? sortedRisk.map((u) => `
      <div class="flex items-center justify-between py-2">
        <div>
          <div class="flex items-center gap-1.5">
            <span class="font-bold text-slate-900 text-xs">${u.unit}</span>
            <span class="rounded-full px-1.5 py-0.5 text-[10px] font-bold ${u.segment === 'Sales' ? 'bg-sky-100 text-sky-800' : 'bg-violet-100 text-violet-800'}">${u.segment === 'Sales' ? 'S' : 'CR'}</span>
          </div>
          <div class="text-[11px] text-slate-500">${u.division} &bull; ${u.district} &bull; ${u.totalFiles || 0} files</div>
        </div>
        <div class="flex items-center gap-1 text-[11px] tabular-nums">
          <span class="rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-800">1+: ${u.overdue1Plus}</span>
          <span class="rounded bg-orange-100 px-1.5 py-0.5 font-bold text-orange-800">2+: ${u.overdue2Plus}</span>
          <span class="rounded bg-rose-600 px-1.5 py-0.5 font-bold text-white">3+: ${u.overdue3Plus}</span>
        </div>
      </div>
    `).join('')
    : '<p class="py-3 text-xs text-slate-400">No units match current filter.</p>';
}

function aggregateBy(units, key) {
  const map = new Map();
  units.forEach((u) => {
    const k = u[key];
    if (!map.has(k)) {
      map.set(k, {
        label: k, segment: u.segment, division: u.division,
        totalFiles: 0, monthPaidCustomers: 0, todayScheduledAmount: 0, todayCollectedAmount: 0,
        todayScheduledCustomers: 0, todayPaidCustomers: 0, monthTarget: 0, monthCollected: 0,
        totalReceivable: 0, arrearDue: 0, overdue1Plus: 0, overdue2Plus: 0, overdue3Plus: 0,
      });
    }
    const row = map.get(k);
    row.totalFiles += (Number(u.totalFiles) || 0);
    row.monthPaidCustomers += (Number(u.monthPaidCustomers) || 0);
    row.todayScheduledAmount += Number(u.todayScheduledAmount) || 0;
    row.todayCollectedAmount += Number(u.todayCollectedAmount) || 0;
    row.todayScheduledCustomers += Number(u.todayScheduledCustomers) || 0;
    row.todayPaidCustomers += Number(u.todayPaidCustomers) || 0;
    row.monthTarget += Number(u.monthTarget) || 0;
    row.monthCollected += Number(u.monthCollected) || 0;
    row.totalReceivable += Number(u.totalReceivable || u.monthTarget) || 0;
    row.arrearDue += Number(u.arrearDue) || 0;
    row.overdueUpTo1 = (row.overdueUpTo1 || 0) + (Number(u.overdueUpTo1) || 0);
    row.overdue1Plus += Number(u.overdue1Plus) || 0;
    row.overdue2Plus += Number(u.overdue2Plus) || 0;
    row.overdue3Plus += Number(u.overdue3Plus) || 0;
  });
  return [...map.values()];
}

function renderTable(units) {
  const head = document.getElementById('breakdownHead');
  const body = document.getElementById('breakdownBody');
  const q = state.tableSearch.trim().toLowerCase();

  if (state.activeTab === 'advance') {
    const advList = getFilteredAdvanceList().filter((a) => !q || `${a.customerName} ${a.orderNo} ${a.unit} ${a.division}`.toLowerCase().includes(q));
    head.innerHTML = `<tr><th class="px-2 py-2">Date</th><th class="px-2 py-2">Customer</th><th class="px-2 py-2">Order</th><th class="px-2 py-2">Unit</th><th class="px-2 py-2">Div / Area</th><th class="px-2 py-2">Seg</th><th class="px-2 py-2 text-right">Advance</th></tr>`;
    body.innerHTML = advList.length
      ? advList.map((a, idx) => `
        <tr class="${idx % 2 === 0 ? 'bg-white' : 'bg-cyan-50/30'} hover:bg-cyan-50/70">
          <td class="px-2 py-1.5 font-semibold">${a.date}</td>
          <td class="px-2 py-1.5 font-bold">${a.customerName}</td>
          <td class="px-2 py-1.5 font-mono text-slate-600">${a.orderNo}</td>
          <td class="px-2 py-1.5 font-semibold text-indigo-700">${a.unit}</td>
          <td class="px-2 py-1.5 text-slate-500">${a.division} &bull; ${a.area}</td>
          <td class="px-2 py-1.5"><span class="rounded-full px-1.5 py-0.5 text-[10px] font-bold ${a.segment === 'Sales' ? 'bg-sky-100 text-sky-800' : 'bg-violet-100 text-violet-800'}">${a.segment === 'Sales' ? 'S' : 'CR'}</span></td>
          <td class="px-2 py-1.5 text-right font-extrabold text-cyan-700 tabular-nums">${fmtBDT(a.amount)}</td>
        </tr>
      `).join('')
      : `<tr><td colspan="7" class="px-3 py-5 text-center text-slate-400">No advance payments found.</td></tr>`;
    return;
  }

  if (state.activeTab === 'daily') {
    head.innerHTML = `<tr><th class="px-2 py-2">Date</th><th class="px-2 py-2 text-right">Sched. Tgt</th><th class="px-2 py-2 text-right">Collected</th><th class="px-2 py-2 text-right">Current</th><th class="px-2 py-2 text-right">Arrear</th><th class="px-2 py-2 text-right">Advance</th><th class="px-2 py-2 text-center">Achv%</th><th class="px-2 py-2 text-center">Cust</th></tr>`;
    body.innerHTML = [...state.data.dailyTrend].filter((d) => !q || d.date.includes(q)).reverse().map((d, idx) => {
      const amtRate = pct(d.collectedAmount, d.scheduledAmount);
      return `
        <tr class="${idx % 2 === 0 ? 'bg-white' : 'bg-indigo-50/30'} hover:bg-indigo-50/70">
          <td class="px-2 py-1.5 font-bold text-slate-900">${d.date}</td>
          <td class="px-2 py-1.5 text-right tabular-nums">${fmtBDT(d.scheduledAmount)}</td>
          <td class="px-2 py-1.5 text-right font-bold text-emerald-700 tabular-nums">${fmtBDT(d.collectedAmount)}</td>
          <td class="px-2 py-1.5 text-right tabular-nums text-blue-700">${fmtBDT(d.currentCollected || 0)}</td>
          <td class="px-2 py-1.5 text-right tabular-nums text-orange-700">${fmtBDT(d.arrearCollected || 0)}</td>
          <td class="px-2 py-1.5 text-right tabular-nums text-cyan-700">${fmtBDT(d.advanceCollected || 0)}</td>
          <td class="px-2 py-1.5 text-center"><span class="rounded-full px-1.5 py-0.5 text-[10px] font-bold ${achvBadge(amtRate)}">${amtRate}%</span></td>
          <td class="px-2 py-1.5 text-center font-semibold tabular-nums">${d.paidCustomers}/${d.scheduledCustomers}</td>
        </tr>
      `;
    }).join('');
    return;
  }

  let rows = state.activeTab === 'division' ? aggregateBy(units, 'division') : state.activeTab === 'area' ? aggregateBy(units, 'area') : units.map((u) => ({ ...u, label: u.unit }));
  const firstColTitle = state.activeTab === 'division' ? 'Division' : state.activeTab === 'area' ? 'Area' : 'Unit';
  if (q) rows = rows.filter((r) => `${r.label} ${r.empId || ''} ${r.officerName || ''} ${r.division || ''} ${r.district || ''} ${r.segment}`.toLowerCase().includes(q));

  const extraCols = state.custom.customColumns || [];
  const isUnitEdit = state.editMode && state.activeTab === 'unit';

  head.innerHTML = `
    <tr>
      <th class="px-2 py-2">${firstColTitle}</th>
      ${state.activeTab === 'unit' ? '<th class="px-1.5 py-2">Emp ID</th><th class="px-2 py-2">Officer Name</th>' : ''}
      <th class="px-1.5 py-2">Seg</th>
      <th class="px-1.5 py-2 text-center">Files</th>
      <th class="px-1.5 py-2 text-center">Paid</th>
      <th class="px-2 py-2 text-right">Today Tgt</th>
      <th class="px-2 py-2 text-right">Today Coll</th>
      <th class="px-2 py-2 text-right">Mo. Tgt</th>
      <th class="px-2 py-2 text-right">Mo. Coll</th>
      <th class="px-1.5 py-2 text-center">Achv%</th>
      <th class="px-2 py-2 text-right">Recv.</th>
      <th class="px-2 py-2 text-right">Arrear</th>
      <th class="px-1.5 py-2 text-center">Arr%</th>
      <th class="px-1.5 py-2 text-center">&le;1/1+/2+/3+</th>
      ${extraCols.map((c) => `<th class="px-2 py-2">${c} ${state.editMode ? `<button type="button" data-del-col="${c}" class="ml-1 text-rose-200 hover:text-white">×</button>` : ''}</th>`).join('')}
      ${state.activeTab === 'unit' ? '<th class="px-1.5 py-2 text-center">Act</th>' : ''}
    </tr>
  `;

  const cellAttr = (unit, field) => (isUnitEdit ? `contenteditable="true" data-unit="${unit}" data-field="${field}" class="editable-cell"` : '');

  body.innerHTML = rows.length
    ? rows.map((r, idx) => {
        const mAchv = pct(r.monthCollected, r.monthTarget);
        const recv = r.totalReceivable || r.monthTarget || 0;
        const arr = r.arrearDue || 0;
        const arrPct = pct(arr, recv);
        return `
          <tr class="${idx % 2 === 0 ? 'bg-white' : 'bg-indigo-50/30'} hover:bg-indigo-50/70 transition">
            <td class="px-2 py-1.5 font-bold text-slate-900 whitespace-nowrap">
              ${r.label}
              ${state.activeTab === 'unit' ? `<span class="ml-1 text-[10px] font-normal text-slate-400">(${r.division})</span>` : ''}
            </td>
            ${state.activeTab === 'unit' ? `<td class="px-1.5 py-1.5 font-mono text-[10px] font-semibold text-slate-600">${r.empId || '-'}</td><td class="px-2 py-1.5 font-semibold text-slate-800">${r.officerName || '-'}</td>` : ''}
            <td class="px-1.5 py-1.5"><span class="rounded-full px-1.5 py-0.5 text-[10px] font-bold ${r.segment === 'Sales' ? 'bg-sky-100 text-sky-800' : 'bg-violet-100 text-violet-800'}">${r.segment === 'Sales' ? 'S' : 'CR'}</span></td>
            <td class="px-1.5 py-1.5 text-center font-bold tabular-nums"><span ${cellAttr(r.label, 'totalFiles')}>${fmtNum(r.totalFiles || 0)}</span></td>
            <td class="px-1.5 py-1.5 text-center font-bold text-indigo-700 tabular-nums">${fmtNum(r.monthPaidCustomers || 0)}</td>
            <td class="px-2 py-1.5 text-right tabular-nums whitespace-nowrap"><span ${cellAttr(r.label, 'todayScheduledAmount')}>${fmtBDT(r.todayScheduledAmount)}</span></td>
            <td class="px-2 py-1.5 text-right font-bold text-indigo-700 tabular-nums whitespace-nowrap"><span ${cellAttr(r.label, 'todayCollectedAmount')}>${fmtBDT(r.todayCollectedAmount)}</span></td>
            <td class="px-2 py-1.5 text-right tabular-nums text-slate-600 whitespace-nowrap"><span ${cellAttr(r.label, 'monthTarget')}>${fmtBDT(r.monthTarget)}</span></td>
            <td class="px-2 py-1.5 text-right font-bold text-emerald-700 tabular-nums whitespace-nowrap"><span ${cellAttr(r.label, 'monthCollected')}>${fmtBDT(r.monthCollected)}</span></td>
            <td class="px-1.5 py-1.5 text-center"><span class="rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${achvBadge(mAchv)}">${mAchv}%</span></td>
            <td class="px-2 py-1.5 text-right tabular-nums text-slate-600 whitespace-nowrap"><span ${cellAttr(r.label, 'totalReceivable')}>${fmtBDT(recv)}</span></td>
            <td class="px-2 py-1.5 text-right font-semibold text-orange-700 tabular-nums whitespace-nowrap"><span ${cellAttr(r.label, 'arrearDue')}>${fmtBDT(arr)}</span></td>
            <td class="px-1.5 py-1.5 text-center"><span class="rounded-full bg-orange-100 px-1.5 py-0.5 text-[10px] font-extrabold text-orange-800">${arrPct}%</span></td>
            <td class="px-1.5 py-1.5 text-center tabular-nums whitespace-nowrap">
              <span class="rounded bg-sky-100 px-1 py-0.5 font-bold text-sky-800">${r.overdueUpTo1 || 0}</span>
              <span class="rounded bg-amber-100 px-1 py-0.5 font-bold text-amber-800">${r.overdue1Plus}</span>
              <span class="rounded bg-orange-100 px-1 py-0.5 font-bold text-orange-800">${r.overdue2Plus}</span>
              <span class="rounded bg-rose-600 px-1 py-0.5 font-bold text-white">${r.overdue3Plus}</span>
            </td>
            ${extraCols.map((c) => {
              const val = (state.custom.unitEdits[r.label]?.[`_col_${c}`]) || '-';
              return `<td class="px-2 py-1.5"><span ${state.editMode && state.activeTab === 'unit' ? `contenteditable="true" data-unit="${r.label}" data-field="_col_${c}" class="editable-cell"` : ''}>${val}</span></td>`;
            }).join('')}
            ${state.activeTab === 'unit' ? `<td class="px-1.5 py-1.5 text-center"><button type="button" data-unit-details="${r.label}" class="unit-details-btn rounded bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700 hover:bg-indigo-200">Details</button></td>` : ''}
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="15" class="px-3 py-5 text-center text-slate-400">No records match the selected filters.</td></tr>`;

  document.querySelectorAll('[data-del-col]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.custom.customColumns = state.custom.customColumns.filter((c) => c !== btn.dataset.delCol);
      saveCustomState();
      renderTable(getFilteredUnits());
    });
  });

  document.querySelectorAll('.editable-cell').forEach((cell) => {
    cell.addEventListener('blur', () => {
      const unit = cell.dataset.unit;
      const field = cell.dataset.field;
      const raw = cell.textContent.trim();
      if (!state.custom.unitEdits[unit]) state.custom.unitEdits[unit] = {};
      if (field.startsWith('_col_')) {
        state.custom.unitEdits[unit][field] = raw;
      } else {
        const num = Number(raw.replace(/[^\d.-]/g, ''));
        if (!Number.isNaN(num)) state.custom.unitEdits[unit][field] = num;
      }
      saveCustomState();
      renderKPIs(getFilteredUnits());
      renderTable(getFilteredUnits());
    });
  });

  document.querySelectorAll('.unit-details-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('custSearchInput').value = btn.dataset.unitDetails;
      state.custSearch = btn.dataset.unitDetails;
      renderCustomerDetails();
      document.getElementById('customerDetailsSection').scrollIntoView({ behavior: 'smooth' });
    });
  });
}

function renderCustomTables() {
  const wrap = document.getElementById('customTablesContainer');
  const tables = state.custom.customTables || [];
  wrap.innerHTML = tables.map((tbl, tIdx) => `
    <section class="overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-sm">
      <div class="flex items-center justify-between border-b border-emerald-100 bg-gradient-to-r from-emerald-50 to-teal-50 px-4 py-3">
        <h3 class="text-sm font-extrabold text-emerald-900" ${state.editMode ? `contenteditable="true" data-ct-title="${tIdx}"` : ''}>${tbl.title}</h3>
        <div class="flex items-center gap-2">
          <button type="button" data-ct-add-row="${tIdx}" class="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700">+ Row</button>
          <button type="button" data-ct-del="${tIdx}" class="rounded-lg bg-rose-100 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-200">Remove Table ×</button>
        </div>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full table-auto divide-y divide-slate-200 text-left text-xs">
          <thead class="bg-emerald-700 text-[11px] font-bold uppercase text-white">
            <tr>
              ${tbl.cols.map((c, cIdx) => `<th class="px-3 py-2" contenteditable="true" data-ct-col="${tIdx}:${cIdx}">${c}</th>`).join('')}
              <th class="px-2 py-2 text-center">Del</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${tbl.rows.map((row, rIdx) => `
              <tr>
                ${row.map((val, cIdx) => `<td class="px-3 py-2" contenteditable="true" data-ct-cell="${tIdx}:${rIdx}:${cIdx}">${val}</td>`).join('')}
                <td class="px-2 py-2 text-center"><button type="button" data-ct-del-row="${tIdx}:${rIdx}" class="text-rose-600 font-bold">×</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </section>
  `).join('');

  wrap.querySelectorAll('[data-ct-del]').forEach((b) => b.addEventListener('click', () => {
    state.custom.customTables.splice(Number(b.dataset.ctDel), 1);
    saveCustomState();
    renderCustomTables();
  }));
  wrap.querySelectorAll('[data-ct-add-row]').forEach((b) => b.addEventListener('click', () => {
    const t = state.custom.customTables[Number(b.dataset.ctAddRow)];
    t.rows.push(t.cols.map(() => '-'));
    saveCustomState();
    renderCustomTables();
  }));
  wrap.querySelectorAll('[data-ct-del-row]').forEach((b) => b.addEventListener('click', () => {
    const [ti, ri] = b.dataset.ctDelRow.split(':').map(Number);
    state.custom.customTables[ti].rows.splice(ri, 1);
    saveCustomState();
    renderCustomTables();
  }));
  wrap.querySelectorAll('[data-ct-cell]').forEach((c) => c.addEventListener('blur', () => {
    const [ti, ri, ci] = c.dataset.ctCell.split(':').map(Number);
    state.custom.customTables[ti].rows[ri][ci] = c.textContent.trim();
    saveCustomState();
  }));
  wrap.querySelectorAll('[data-ct-col]').forEach((c) => c.addEventListener('blur', () => {
    const [ti, ci] = c.dataset.ctCol.split(':').map(Number);
    state.custom.customTables[ti].cols[ci] = c.textContent.trim();
    saveCustomState();
  }));
  wrap.querySelectorAll('[data-ct-title]').forEach((el) => el.addEventListener('blur', () => {
    state.custom.customTables[Number(el.dataset.ctTitle)].title = el.textContent.trim();
    saveCustomState();
  }));
}

function renderRiskDetails() {
  const list = state.data?.riskFiles || [];
  const offMap = getUnitOfficerMap();
  const q = state.riskSearch.trim().toLowerCase();
  const cat = state.riskCategory || 'matured';

  const filtered = list.filter((r) => {
    if (state.segment !== 'All' && r.segment !== state.segment) return false;
    if (state.division.length && !state.division.includes(r.division)) return false;
    if (state.area.length && !state.area.includes(r.area)) return false;
    if (state.unit.length && !state.unit.includes(r.unit)) return false;
    const arr = Number(r.arrearTarget) || 0;
    const curr = Number(r.currentTarget) || 0;
    if (cat === 'matured' && !r.matured) return false;
    if (cat === 'le1' && !(arr > 0 && curr > 0 && arr <= curr)) return false;
    if (cat === '1plus' && !(arr > 0)) return false;
    if (cat === '2plus' && !(curr > 0 && arr >= 2 * curr)) return false;
    if (cat === '3plus' && !(curr > 0 && arr >= 3 * curr)) return false;
    const off = offMap.get(r.unit) || {};
    const empId = r.empId || off.empId || '';
    const officerName = r.officerName || off.officerName || '';
    if (q && !`${r.customerName} ${r.orderNo} ${r.unit} ${empId} ${officerName} ${r.division} ${r.area}`.toLowerCase().includes(q)) return false;
    return true;
  });

  document.getElementById('riskDetailsCount').textContent = fmtNum(filtered.length);
  document.getElementById('riskDetailsArrear').textContent = fmtBDT(filtered.reduce((acc, r) => acc + (r.arrearTarget || 0), 0));
  document.getElementById('riskDetailsRecv').textContent = fmtBDT(filtered.reduce((acc, r) => acc + (r.receivable || 0), 0));

  const body = document.getElementById('riskDetailsBody');
  const shown = filtered.slice(0, 400);
  body.innerHTML = shown.length
    ? shown.map((r, idx) => {
      const off = offMap.get(r.unit) || {};
      const empId = r.empId || off.empId || '-';
      const officerName = r.officerName || off.officerName || '-';
      const arr = Number(r.arrearTarget) || 0;
      const curr = Number(r.currentTarget) || 0;
      const badges = [];
      if (r.matured) badges.push('<span class="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">Matured</span>');
      if (curr > 0 && arr >= 3 * curr) badges.push('<span class="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">3+</span>');
      else if (curr > 0 && arr >= 2 * curr) badges.push('<span class="rounded-full bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold text-orange-800">2+</span>');
      else if (arr > 0 && curr > 0 && arr <= curr) badges.push('<span class="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">&le;1</span>');
      else if (arr > 0) badges.push('<span class="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">1+</span>');
      return `
      <tr class="${idx % 2 === 0 ? 'bg-white' : 'bg-rose-50/25'} hover:bg-rose-50/70">
        <td class="px-2 py-1.5 font-mono font-semibold text-indigo-700">${r.orderNo}</td>
        <td class="px-2 py-1.5 font-bold text-slate-900">${r.customerName}</td>
        <td class="px-2 py-1.5 font-semibold text-slate-800">${r.unit}</td>
        <td class="px-2 py-1.5 font-mono text-[10px] font-semibold text-slate-600">${empId}</td>
        <td class="px-2 py-1.5 font-semibold text-slate-800">${officerName}</td>
        <td class="px-2 py-1.5 text-slate-500">${r.division} &bull; ${r.area}</td>
        <td class="px-2 py-1.5 font-semibold whitespace-nowrap">${r.lastEmiDate || '-'}</td>
        <td class="px-2 py-1.5 space-x-1">${badges.join('')}</td>
        <td class="px-2 py-1.5 text-right tabular-nums text-blue-700">${fmtBDT(curr)}</td>
        <td class="px-2 py-1.5 text-right font-extrabold text-rose-700 tabular-nums">${fmtBDT(arr)}</td>
        <td class="px-2 py-1.5 text-right font-semibold text-slate-700 tabular-nums">${fmtBDT(r.receivable)}</td>
      </tr>
    `; }).join('')
    : `<tr><td colspan="11" class="px-3 py-5 text-center text-slate-400">No matured or overdue files match your filter.</td></tr>`;
}

function drillToRisk(category) {
  state.riskCategory = category;
  const sel = document.getElementById('riskCategoryFilter');
  if (sel) sel.value = category;
  if (state.custom.hiddenWidgets.includes('riskDetails')) {
    state.custom.hiddenWidgets = state.custom.hiddenWidgets.filter((x) => x !== 'riskDetails');
    saveCustomState();
    applyWidgetVisibility();
  }
  renderRiskDetails();
  document.getElementById('riskDetailsSection')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function drillToCustomerPayments({ date = 'All', type = 'All' } = {}) {
  state.custDate = date;
  state.custType = type;
  const dSel = document.getElementById('custDateFilter');
  const tSel = document.getElementById('custTypeFilter');
  if (dSel) {
    if (date !== 'All' && ![...dSel.options].some((o) => o.value === date)) {
      const opt = document.createElement('option');
      opt.value = date;
      opt.textContent = date;
      dSel.appendChild(opt);
    }
    dSel.value = date;
  }
  if (tSel) tSel.value = type;
  if (state.custom.hiddenWidgets.includes('customerDetails')) {
    state.custom.hiddenWidgets = state.custom.hiddenWidgets.filter((x) => x !== 'customerDetails');
    saveCustomState();
    applyWidgetVisibility();
  }
  renderCustomerDetails();
  document.getElementById('customerDetailsSection')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function getUnitOfficerMap() {
  const m = new Map();
  (state.data?.units || []).forEach((u) => {
    m.set(u.unit, { empId: u.empId || '', officerName: u.officerName || '' });
  });
  return m;
}

function renderTodaySchedule() {
  const list = state.data?.todaySchedule || [];
  const offMap = getUnitOfficerMap();
  const q = state.schedSearch.trim().toLowerCase();
  const baseFiltered = list.filter((s) => {
    if (state.segment !== 'All' && s.segment !== state.segment) return false;
    if (state.division.length && !state.division.includes(s.division)) return false;
    if (state.area.length && !state.area.includes(s.area)) return false;
    if (state.unit.length && !state.unit.includes(s.unit)) return false;
    return true;
  });

  const paidRows = baseFiltered.filter((s) => s.status === 'Paid');
  const pendRows = baseFiltered.filter((s) => s.status === 'Pending');
  const totalAmt = baseFiltered.reduce((acc, s) => acc + (s.scheduledAmount || 0), 0);
  const paidAmt = paidRows.reduce((acc, s) => acc + (s.paidAmount || 0), 0);
  const pendAmt = pendRows.reduce((acc, s) => acc + (s.scheduledAmount || 0), 0);

  document.getElementById('schedTotalCount').textContent = fmtNum(baseFiltered.length);
  document.getElementById('schedTotalAmt').textContent = fmtBDT(totalAmt);
  document.getElementById('schedPaidCount').textContent = fmtNum(paidRows.length);
  document.getElementById('schedPaidAmt').textContent = fmtBDT(paidAmt);
  document.getElementById('schedPendingCount').textContent = fmtNum(pendRows.length);
  document.getElementById('schedPendingAmt').textContent = fmtBDT(pendAmt);

  const filtered = baseFiltered.filter((s) => {
    if (state.schedStatus !== 'All' && s.status !== state.schedStatus) return false;
    const off = offMap.get(s.unit) || {};
    const empId = s.empId || off.empId || '';
    const officerName = s.officerName || off.officerName || '';
    if (q && !`${s.customerName} ${s.orderNo} ${s.unit} ${empId} ${officerName} ${s.division} ${s.area}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const body = document.getElementById('todayScheduleBody');
  const shown = filtered.slice(0, 400);
  body.innerHTML = shown.length
    ? shown.map((s, idx) => {
      const off = offMap.get(s.unit) || {};
      const empId = s.empId || off.empId || '-';
      const officerName = s.officerName || off.officerName || '-';
      return `
      <tr class="${idx % 2 === 0 ? 'bg-white' : 'bg-amber-50/25'} hover:bg-amber-50/70">
        <td class="px-2 py-1.5 font-mono font-semibold text-indigo-700">${s.orderNo}</td>
        <td class="px-2 py-1.5 font-bold text-slate-900">${s.customerName}</td>
        <td class="px-2 py-1.5 font-semibold text-slate-800">${s.unit}</td>
        <td class="px-2 py-1.5 font-mono text-[10px] font-semibold text-slate-600">${empId}</td>
        <td class="px-2 py-1.5 font-semibold text-slate-800">${officerName}</td>
        <td class="px-2 py-1.5 text-center font-bold text-slate-700 tabular-nums">${s.totalKisti || '-'}</td>
        <td class="px-2 py-1.5 text-center font-bold text-indigo-700 tabular-nums">${s.runningKisti || '-'}</td>
        <td class="px-2 py-1.5 text-slate-500">${s.division} &bull; ${s.area}</td>
        <td class="px-2 py-1.5">
          <span class="rounded-full px-2 py-0.5 text-[10px] font-bold ${s.status === 'Paid' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}">${s.status}</span>
        </td>
        <td class="px-2 py-1.5 text-right font-bold text-slate-800 tabular-nums">${fmtBDT(s.scheduledAmount)}</td>
        <td class="px-2 py-1.5 text-right font-extrabold text-emerald-700 tabular-nums">${fmtBDT(s.paidAmount)}</td>
      </tr>
    `; }).join('')
    : `<tr><td colspan="11" class="px-3 py-5 text-center text-slate-400">No payment schedules due today for the selected filter.</td></tr>`;
}

function renderCustomerDetails() {
  const list = state.data?.customerPayments || [];
  const offMap = getUnitOfficerMap();
  const q = state.custSearch.trim().toLowerCase();
  const filtered = list.filter((p) => {
    if (state.segment !== 'All' && p.segment !== state.segment) return false;
    if (state.division.length && !state.division.includes(p.division)) return false;
    if (state.area.length && !state.area.includes(p.area)) return false;
    if (state.unit.length && !state.unit.includes(p.unit)) return false;
    if (state.custType !== 'All' && p.type !== state.custType) return false;
    if (state.custDate !== 'All' && p.date !== state.custDate) return false;
    const off = offMap.get(p.unit) || {};
    const empId = p.empId || off.empId || '';
    const officerName = p.officerName || off.officerName || '';
    if (q && !`${p.customerName} ${p.orderNo} ${p.unit} ${empId} ${officerName} ${p.division} ${p.area}`.toLowerCase().includes(q)) return false;
    return true;
  });

  let rowsToRender = filtered;
  if (state.custGroupByOrder) {
    const byOrder = new Map();
    filtered.forEach((p) => {
      const key = p.orderNo || `${p.customerName}_${p.unit}`;
      if (!byOrder.has(key)) {
        byOrder.set(key, { ...p, _count: 1, _types: new Set([p.type]) });
      } else {
        const g = byOrder.get(key);
        g._count += 1;
        g._types.add(p.type);
        if (p.date > g.date) g.date = p.date;
        g.currentAmount = (g.currentAmount || 0) + (p.currentAmount || 0);
        g.arrearAmount = (g.arrearAmount || 0) + (p.arrearAmount || 0);
        g.advanceAmount = (g.advanceAmount || 0) + (p.advanceAmount || 0);
        g.penalty = (g.penalty || 0) + (p.penalty || 0);
        g.totalAmount = (g.totalAmount || 0) + (p.totalAmount || 0);
        if (!g.totalKisti && p.totalKisti) g.totalKisti = p.totalKisti;
        if (!g.runningKisti && p.runningKisti) g.runningKisti = p.runningKisti;
      }
    });
    rowsToRender = [...byOrder.values()].map((g) => ({
      ...g,
      type: g._types.size === 1 ? [...g._types][0] : 'Mixed',
    }));
  }

  document.getElementById('custDetailsCount').textContent = state.custGroupByOrder
    ? `${fmtNum(rowsToRender.length)} orders (${fmtNum(filtered.length)} slips)`
    : fmtNum(filtered.length);
  document.getElementById('custDetailsTotal').textContent = fmtBDT(filtered.reduce((acc, p) => acc + (p.totalAmount || 0), 0));

  const grpBtn = document.getElementById('custGroupBtn');
  if (grpBtn) {
    grpBtn.textContent = state.custGroupByOrder ? 'Grouped by Order ✓' : 'Group by Order';
    grpBtn.className = `rounded-lg px-2.5 py-1 text-xs font-bold transition ${state.custGroupByOrder ? 'bg-indigo-600 text-white shadow-sm hover:bg-indigo-700' : 'bg-white text-indigo-700 ring-1 ring-indigo-300 hover:bg-indigo-50'}`;
  }

  const body = document.getElementById('custDetailsBody');
  const shown = rowsToRender.slice(0, 300);
  body.innerHTML = shown.length
    ? shown.map((p, idx) => {
      const off = offMap.get(p.unit) || {};
      const empId = p.empId || off.empId || '-';
      const officerName = p.officerName || off.officerName || '-';
      const slipBadge = p._count > 1 ? ` <span class="ml-1 rounded bg-indigo-100 px-1 py-0.5 text-[9px] font-bold text-indigo-700">${p._count}x</span>` : '';
      return `
      <tr class="${idx % 2 === 0 ? 'bg-white' : 'bg-cyan-50/20'} hover:bg-cyan-50/60">
        <td class="px-2 py-1.5 font-semibold whitespace-nowrap">${p.date}${slipBadge}</td>
        <td class="px-2 py-1.5 font-mono font-semibold text-indigo-700">${p.orderNo}</td>
        <td class="px-2 py-1.5 font-bold text-slate-900">${p.customerName}</td>
        <td class="px-2 py-1.5 font-semibold text-slate-800">${p.unit}</td>
        <td class="px-2 py-1.5 font-mono text-[10px] font-semibold text-slate-600">${empId}</td>
        <td class="px-2 py-1.5 font-semibold text-slate-800">${officerName}</td>
        <td class="px-2 py-1.5 text-center font-bold text-slate-700 tabular-nums">${p.totalKisti || '-'}</td>
        <td class="px-2 py-1.5 text-center font-bold text-indigo-700 tabular-nums">${p.runningKisti || '-'}</td>
        <td class="px-2 py-1.5 text-slate-500">${p.division} &bull; ${p.area}</td>
        <td class="px-2 py-1.5"><span class="rounded-full px-1.5 py-0.5 text-[10px] font-bold ${typeBadge(p.type)}">${p.type}</span></td>
        <td class="px-2 py-1.5 text-right tabular-nums text-blue-700">${fmtBDT(p.currentAmount)}</td>
        <td class="px-2 py-1.5 text-right tabular-nums text-orange-700">${fmtBDT(p.arrearAmount)}</td>
        <td class="px-2 py-1.5 text-right tabular-nums text-cyan-700">${fmtBDT(p.advanceAmount)}</td>
        <td class="px-2 py-1.5 text-right tabular-nums text-slate-500">${fmtBDT(p.penalty)}</td>
        <td class="px-2 py-1.5 text-right font-extrabold text-emerald-700 tabular-nums">${fmtBDT(p.totalAmount)}</td>
      </tr>
    `; }).join('')
    : `<tr><td colspan="15" class="px-3 py-5 text-center text-slate-400">No customer payments match your filter.</td></tr>`;
}

function applyWidgetVisibility() {
  const hidden = new Set(state.custom.hiddenWidgets || []);
  document.querySelectorAll('.widget-section').forEach((sec) => {
    sec.classList.toggle('hidden', hidden.has(sec.dataset.widget));
  });
  document.querySelectorAll('.edit-only').forEach((el) => {
    el.classList.toggle('hidden', !state.editMode);
  });

  const list = document.getElementById('widgetTogglesList');
  list.innerHTML = Object.entries(WIDGET_LABELS).map(([k, label]) => {
    const isShown = !hidden.has(k);
    return `
      <button type="button" data-toggle-widget="${k}" class="rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${isShown ? 'bg-white text-indigo-800 shadow-sm' : 'bg-white/20 text-white/70 line-through'}">
        ${isShown ? '✓ ' : '+ '}${label}
      </button>
    `;
  }).join('');

  list.querySelectorAll('[data-toggle-widget]').forEach((b) => {
    b.addEventListener('click', () => {
      const w = b.dataset.toggleWidget;
      if (hidden.has(w)) state.custom.hiddenWidgets = state.custom.hiddenWidgets.filter((x) => x !== w);
      else state.custom.hiddenWidgets.push(w);
      saveCustomState();
      applyWidgetVisibility();
    });
  });
}

function updateActiveButtons() {
  document.querySelectorAll('.segment-btn').forEach((btn) => {
    const active = btn.dataset.segment === state.segment;
    btn.className = `segment-btn rounded-lg px-2.5 py-1 text-xs font-bold transition ${active ? 'bg-white text-indigo-700 shadow-sm' : 'text-indigo-100 hover:bg-white/10'}`;
  });
  document.querySelectorAll('.table-tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === state.activeTab;
    btn.className = `table-tab-btn rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${active ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:text-indigo-700'}`;
  });
  const editBtn = document.getElementById('toggleEditBtn');
  editBtn.className = `inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold transition ${state.editMode ? 'bg-emerald-400 text-slate-900 shadow' : 'bg-white/15 text-white ring-1 ring-white/30 hover:bg-white/25'}`;
  editBtn.textContent = state.editMode ? 'Done Editing ✓' : 'Edit / Customize';
}

function renderAll() {
  updateActiveButtons();
  applyWidgetVisibility();
  const units = getFilteredUnits();
  renderKPIs(units);
  renderCharts();
  renderInsights(units);
  renderTable(units);
  renderCustomTables();
  renderRiskDetails();
  renderTodaySchedule();
  renderCustomerDetails();
}

function downloadCsvRows(filename, headers, rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.map(esc).join(',')];
  rows.forEach((r) => lines.push(r.map(esc).join(',')));
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function getFilteredRiskRows() {
  const list = state.data?.riskFiles || [];
  const offMap = getUnitOfficerMap();
  const q = state.riskSearch.trim().toLowerCase();
  const cat = state.riskCategory || 'matured';
  return list.filter((r) => {
    if (state.segment !== 'All' && r.segment !== state.segment) return false;
    if (state.division.length && !state.division.includes(r.division)) return false;
    if (state.area.length && !state.area.includes(r.area)) return false;
    if (state.unit.length && !state.unit.includes(r.unit)) return false;
    const arr = Number(r.arrearTarget) || 0;
    const curr = Number(r.currentTarget) || 0;
    if (cat === 'matured' && !r.matured) return false;
    if (cat === 'le1' && !(arr > 0 && curr > 0 && arr <= curr)) return false;
    if (cat === '1plus' && !(arr > 0)) return false;
    if (cat === '2plus' && !(curr > 0 && arr >= 2 * curr)) return false;
    if (cat === '3plus' && !(curr > 0 && arr >= 3 * curr)) return false;
    const off = offMap.get(r.unit) || {};
    const empId = r.empId || off.empId || '';
    const officerName = r.officerName || off.officerName || '';
    if (q && !`${r.customerName} ${r.orderNo} ${r.unit} ${empId} ${officerName} ${r.division} ${r.area}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

function getFilteredScheduleRows() {
  const list = state.data?.todaySchedule || [];
  const offMap = getUnitOfficerMap();
  const q = state.schedSearch.trim().toLowerCase();
  const baseFiltered = list.filter((s) => {
    if (state.segment !== 'All' && s.segment !== state.segment) return false;
    if (state.division.length && !state.division.includes(s.division)) return false;
    if (state.area.length && !state.area.includes(s.area)) return false;
    if (state.unit.length && !state.unit.includes(s.unit)) return false;
    return true;
  });
  const filtered = baseFiltered.filter((s) => {
    if (state.schedStatus !== 'All' && s.status !== state.schedStatus) return false;
    const off = offMap.get(s.unit) || {};
    const empId = s.empId || off.empId || '';
    const officerName = s.officerName || off.officerName || '';
    if (q && !`${s.customerName} ${s.orderNo} ${s.unit} ${empId} ${officerName} ${s.division} ${s.area}`.toLowerCase().includes(q)) return false;
    return true;
  });
  return { baseFiltered, filtered };
}

function getFilteredCustomerRows() {
  const list = state.data?.customerPayments || [];
  const offMap = getUnitOfficerMap();
  const q = state.custSearch.trim().toLowerCase();
  const filtered = list.filter((p) => {
    if (state.segment !== 'All' && p.segment !== state.segment) return false;
    if (state.division.length && !state.division.includes(p.division)) return false;
    if (state.area.length && !state.area.includes(p.area)) return false;
    if (state.unit.length && !state.unit.includes(p.unit)) return false;
    if (state.custType !== 'All' && p.type !== state.custType) return false;
    if (state.custDate !== 'All' && p.date !== state.custDate) return false;
    const off = offMap.get(p.unit) || {};
    const empId = p.empId || off.empId || '';
    const officerName = p.officerName || off.officerName || '';
    if (q && !`${p.customerName} ${p.orderNo} ${p.unit} ${empId} ${officerName} ${p.division} ${p.area}`.toLowerCase().includes(q)) return false;
    return true;
  });
  let rowsToRender = filtered;
  if (state.custGroupByOrder) {
    const byOrder = new Map();
    filtered.forEach((p) => {
      const key = p.orderNo || `${p.customerName}_${p.unit}`;
      if (!byOrder.has(key)) {
        byOrder.set(key, { ...p, _count: 1, _types: new Set([p.type]) });
      } else {
        const g = byOrder.get(key);
        g._count += 1;
        g._types.add(p.type);
        if (p.date > g.date) g.date = p.date;
        g.currentAmount = (g.currentAmount || 0) + (p.currentAmount || 0);
        g.arrearAmount = (g.arrearAmount || 0) + (p.arrearAmount || 0);
        g.advanceAmount = (g.advanceAmount || 0) + (p.advanceAmount || 0);
        g.penalty = (g.penalty || 0) + (p.penalty || 0);
        g.totalAmount = (g.totalAmount || 0) + (p.totalAmount || 0);
        if (!g.totalKisti && p.totalKisti) g.totalKisti = p.totalKisti;
        if (!g.runningKisti && p.runningKisti) g.runningKisti = p.runningKisti;
      }
    });
    rowsToRender = [...byOrder.values()].map((g) => ({
      ...g,
      type: g._types.size === 1 ? [...g._types][0] : 'Mixed',
    }));
  }
  return { filtered, rowsToRender };
}

function exportCSV() {
  const units = getFilteredUnits();
  const dt = state.data?.summary?.todayDate || 'export';
  if (state.activeTab === 'advance') {
    const q = state.tableSearch.trim().toLowerCase();
    const advList = getFilteredAdvanceList().filter((a) => !q || `${a.customerName} ${a.orderNo} ${a.unit} ${a.division}`.toLowerCase().includes(q));
    downloadCsvRows(`runner-advance-${dt}.csv`, ['Date', 'Customer', 'Order', 'Unit', 'Division', 'Area', 'Segment', 'Advance'], advList.map((a) => [a.date, a.customerName, a.orderNo, a.unit, a.division, a.area, a.segment, a.amount]));
    return;
  }
  if (state.activeTab === 'daily') {
    const q = state.tableSearch.trim().toLowerCase();
    const rows = [...state.data.dailyTrend].filter((d) => !q || d.date.includes(q)).reverse();
    downloadCsvRows(`runner-daily-${dt}.csv`, ['Date', 'ScheduledTarget', 'Collected', 'Current', 'Arrear', 'Advance', 'PaidCustomers', 'ScheduledCustomers'], rows.map((d) => [d.date, d.scheduledAmount, d.collectedAmount, d.currentCollected || 0, d.arrearCollected || 0, d.advanceCollected || 0, d.paidCustomers, d.scheduledCustomers]));
    return;
  }
  const aggRows = state.activeTab === 'division' ? aggregateBy(units, 'division') : state.activeTab === 'area' ? aggregateBy(units, 'area') : units.map((u) => ({ ...u, label: u.unit }));
  const headers = ['Segment', 'Division', 'District', 'Area', 'Unit', 'EmpID', 'OfficerName', 'TotalFiles', 'MonthPaidCustomers', 'TodayScheduledAmount', 'TodayCollectedAmount', 'MonthTarget', 'MonthCollected', 'TotalReceivable', 'ArrearDue', 'OverdueUpTo1', 'Overdue1Plus', 'Overdue2Plus', 'Overdue3Plus'];
  downloadCsvRows(`runner-${state.activeTab}-${dt}.csv`, headers, aggRows.map((u) => [u.segment, u.division || u.label, u.district || '', u.area || u.label, u.unit || u.label, u.empId || '', u.officerName || '', u.totalFiles || 0, u.monthPaidCustomers || 0, u.todayScheduledAmount, u.todayCollectedAmount, u.monthTarget, u.monthCollected, u.totalReceivable || 0, u.arrearDue || 0, u.overdueUpTo1 || 0, u.overdue1Plus, u.overdue2Plus, u.overdue3Plus]));
}

function exportRiskCSV() {
  const rows = getFilteredRiskRows();
  const offMap = getUnitOfficerMap();
  const dt = state.data?.summary?.todayDate || 'export';
  const headers = ['OrderNo', 'CustomerName', 'Unit', 'EmpID', 'OfficerName', 'Division', 'Area', 'Segment', 'LastEMIDate', 'Matured', 'CurrentTarget', 'ArrearDue', 'Receivable'];
  downloadCsvRows(`runner-risk-${state.riskCategory}-${dt}.csv`, headers, rows.map((r) => {
    const off = offMap.get(r.unit) || {};
    return [r.orderNo, r.customerName, r.unit, r.empId || off.empId || '', r.officerName || off.officerName || '', r.division, r.area, r.segment, r.lastEmiDate || '', r.matured ? 'Yes' : 'No', r.currentTarget || 0, r.arrearTarget || 0, r.receivable || 0];
  }));
}

function exportScheduleCSV() {
  const { filtered } = getFilteredScheduleRows();
  const offMap = getUnitOfficerMap();
  const dt = state.data?.summary?.todayDate || 'export';
  const headers = ['OrderNo', 'CustomerName', 'Unit', 'EmpID', 'OfficerName', 'TotalKisti', 'RunningKisti', 'Division', 'Area', 'Segment', 'Status', 'ScheduledDue', 'PaidToday'];
  downloadCsvRows(`runner-today-schedule-${dt}.csv`, headers, filtered.map((s) => {
    const off = offMap.get(s.unit) || {};
    return [s.orderNo, s.customerName, s.unit, s.empId || off.empId || '', s.officerName || off.officerName || '', s.totalKisti || '', s.runningKisti || '', s.division, s.area, s.segment, s.status, s.scheduledAmount || 0, s.paidAmount || 0];
  }));
}

function exportCustomerCSV() {
  const { rowsToRender } = getFilteredCustomerRows();
  const offMap = getUnitOfficerMap();
  const dt = state.data?.summary?.todayDate || 'export';
  const headers = ['Date', 'Slips', 'OrderNo', 'CustomerName', 'Unit', 'EmpID', 'OfficerName', 'TotalKisti', 'RunningKisti', 'Division', 'Area', 'Segment', 'Type', 'Current', 'Arrear', 'Advance', 'Penalty', 'TotalPaid'];
  downloadCsvRows(`runner-customer-payments-${dt}.csv`, headers, rowsToRender.map((p) => {
    const off = offMap.get(p.unit) || {};
    return [p.date, p._count || 1, p.orderNo, p.customerName, p.unit, p.empId || off.empId || '', p.officerName || off.officerName || '', p.totalKisti || '', p.runningKisti || '', p.division, p.area, p.segment, p.type, p.currentAmount || 0, p.arrearAmount || 0, p.advanceAmount || 0, p.penalty || 0, p.totalAmount || 0];
  }));
}

// Multi-select dropdown toggle
document.querySelectorAll('[data-multi]').forEach((wrap) => {
  wrap.querySelector('.multi-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    const dd = wrap.querySelector('.multi-dropdown');
    document.querySelectorAll('.multi-dropdown').forEach((other) => { if (other !== dd) other.classList.add('hidden'); });
    dd.classList.toggle('hidden');
  });
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-multi]')) document.querySelectorAll('.multi-dropdown').forEach((dd) => dd.classList.add('hidden'));
});

document.querySelectorAll('.segment-btn').forEach((btn) => btn.addEventListener('click', () => {
  state.segment = btn.dataset.segment;
  populateMultiSelects();
  renderAll();
}));
document.querySelectorAll('.table-tab-btn').forEach((btn) => btn.addEventListener('click', () => {
  state.activeTab = btn.dataset.tab;
  renderAll();
}));
['filterYear', 'filterMonth'].forEach((id) => document.getElementById(id).addEventListener('change', (e) => {
  state[id.replace('filter', '').toLowerCase()] = e.target.value;
  renderAll();
}));

function clearAllFilters() {
  state.segment = 'All';
  state.year = '2026';
  state.month = '12';
  state.division = [];
  state.district = [];
  state.area = [];
  state.unit = [];
  state.tableSearch = '';
  state.riskSearch = '';
  state.riskCategory = 'matured';
  state.schedSearch = '';
  state.schedStatus = 'All';
  state.custSearch = '';
  state.custType = 'All';
  state.custDate = 'All';

  document.getElementById('filterYear').value = '2026';
  document.getElementById('filterMonth').value = '12';
  document.getElementById('tableSearchInput').value = '';
  document.getElementById('riskSearchInput').value = '';
  document.getElementById('riskCategoryFilter').value = 'matured';
  document.getElementById('schedSearchInput').value = '';
  document.getElementById('schedStatusFilter').value = 'All';
  document.getElementById('custSearchInput').value = '';
  document.getElementById('custTypeFilter').value = 'All';
  document.getElementById('custDateFilter').value = 'All';

  populateMultiSelects();
  renderAll();
}

document.getElementById('resetFiltersBtn').addEventListener('click', clearAllFilters);
document.getElementById('globalClearFiltersBtn').addEventListener('click', clearAllFilters);

document.getElementById('toggleEditBtn').addEventListener('click', () => {
  state.editMode = !state.editMode;
  renderAll();
});
document.getElementById('manageWidgetsBtn').addEventListener('click', () => {
  document.getElementById('widgetManagerBar').classList.toggle('hidden');
});
document.querySelectorAll('[data-hide-widget]').forEach((btn) => btn.addEventListener('click', () => {
  const w = btn.dataset.hideWidget;
  if (!state.custom.hiddenWidgets.includes(w)) state.custom.hiddenWidgets.push(w);
  saveCustomState();
  applyWidgetVisibility();
}));
document.getElementById('addColumnBtn').addEventListener('click', () => {
  const name = prompt('Enter new parameter / column name (e.g. Remarks, Officer):');
  if (name && name.trim()) {
    if (!state.custom.customColumns.includes(name.trim())) state.custom.customColumns.push(name.trim());
    saveCustomState();
    renderTable(getFilteredUnits());
  }
});
document.getElementById('addCustomTableBtn').addEventListener('click', () => {
  const title = prompt('New Table Title:', 'Custom Collection Notes');
  if (!title) return;
  const colsRaw = prompt('Column names (comma separated):', 'Unit, Target Note, Status, Remarks');
  const cols = (colsRaw || 'Item, Value, Note').split(',').map((s) => s.trim()).filter(Boolean);
  state.custom.customTables.push({ title: title.trim(), cols, rows: [cols.map(() => '-')] });
  saveCustomState();
  renderCustomTables();
});
document.getElementById('resetLayoutBtn').addEventListener('click', () => {
  state.custom = { hiddenWidgets: [], unitEdits: {}, customColumns: [], customTables: [] };
  saveCustomState();
  populateMultiSelects();
  renderAll();
});

document.getElementById('tableSearchInput').addEventListener('input', (e) => {
  state.tableSearch = e.target.value;
  renderTable(getFilteredUnits());
});
document.getElementById('custSearchInput').addEventListener('input', (e) => {
  state.custSearch = e.target.value;
  renderCustomerDetails();
});
document.getElementById('custTypeFilter').addEventListener('change', (e) => {
  state.custType = e.target.value;
  renderCustomerDetails();
});
document.getElementById('custDateFilter').addEventListener('change', (e) => {
  state.custDate = e.target.value;
  renderCustomerDetails();
});
document.getElementById('custGroupBtn').addEventListener('click', () => {
  state.custGroupByOrder = !state.custGroupByOrder;
  renderCustomerDetails();
});
document.getElementById('custResetBtn').addEventListener('click', () => {
  state.custSearch = ''; state.custType = 'All'; state.custDate = 'All';
  document.getElementById('custSearchInput').value = '';
  document.getElementById('custTypeFilter').value = 'All';
  document.getElementById('custDateFilter').value = 'All';
  renderCustomerDetails();
});

document.getElementById('schedSearchInput').addEventListener('input', (e) => {
  state.schedSearch = e.target.value;
  renderTodaySchedule();
});
document.getElementById('schedStatusFilter').addEventListener('change', (e) => {
  state.schedStatus = e.target.value;
  renderTodaySchedule();
});

document.getElementById('riskSearchInput').addEventListener('input', (e) => {
  state.riskSearch = e.target.value;
  renderRiskDetails();
});
document.getElementById('riskCategoryFilter').addEventListener('change', (e) => {
  state.riskCategory = e.target.value;
  renderRiskDetails();
});
document.getElementById('riskResetBtn').addEventListener('click', () => {
  state.riskSearch = ''; state.riskCategory = 'matured';
  document.getElementById('riskSearchInput').value = '';
  document.getElementById('riskCategoryFilter').value = 'matured';
  renderRiskDetails();
});

// Interactive drill-down clicks on KPI Cards, Banner & Mix cards
document.getElementById('bannerMaturedBtn').addEventListener('click', () => drillToRisk('matured'));
document.getElementById('btnOverdueLe1').addEventListener('click', (e) => { e.stopPropagation(); drillToRisk('le1'); });
document.getElementById('btnOverdue1').addEventListener('click', (e) => { e.stopPropagation(); drillToRisk('1plus'); });
document.getElementById('btnOverdue2').addEventListener('click', (e) => { e.stopPropagation(); drillToRisk('2plus'); });
document.getElementById('btnOverdue3').addEventListener('click', (e) => { e.stopPropagation(); drillToRisk('3plus'); });

document.getElementById('cardTodayCollection').addEventListener('click', () => {
  drillToCustomerPayments({ date: state.data?.summary?.todayDate || 'All', type: 'All' });
});
document.getElementById('cardYesterdayCollection').addEventListener('click', () => {
  drillToCustomerPayments({ date: state.data?.summary?.yesterdayDate || 'All', type: 'All' });
});
document.getElementById('cardMonthCollection').addEventListener('click', () => {
  drillToCustomerPayments({ date: 'All', type: 'All' });
});
document.getElementById('cardAdvanceCollection').addEventListener('click', () => {
  drillToCustomerPayments({ date: 'All', type: 'Advance' });
});
document.getElementById('cardMixCurrent').addEventListener('click', () => {
  drillToCustomerPayments({ date: 'All', type: 'Current' });
});
document.getElementById('cardMixArrear').addEventListener('click', () => {
  drillToCustomerPayments({ date: 'All', type: 'Arrear' });
});
document.getElementById('cardMixAdvance').addEventListener('click', () => {
  drillToCustomerPayments({ date: 'All', type: 'Advance' });
});

document.getElementById('refreshBtn').addEventListener('click', loadData);
document.getElementById('exportCsvBtn').addEventListener('click', exportCSV);
document.getElementById('exportBreakdownBtn').addEventListener('click', exportCSV);
document.getElementById('exportRiskBtn').addEventListener('click', exportRiskCSV);
document.getElementById('exportScheduleBtn').addEventListener('click', exportScheduleCSV);
document.getElementById('exportCustBtn').addEventListener('click', exportCustomerCSV);

initAuthAndManifest();
setInterval(loadData, 5 * 60 * 1000);

// Runner Collection & Recovery Dashboard Logic

const state = {
  data: null,
  segment: 'All', // 'All' | 'Sales' | 'Credit Sales'
  year: '2026',
  month: '12',
  // Multi-select arrays (empty array = All)
  division: [],
  district: [],
  area: [],
  unit: [],
  activeTab: 'unit', // 'division' | 'area' | 'unit' | 'daily' | 'advance'
  tableSearch: '',
  custSearch: '',
  custType: 'All',
  custDate: 'All',
  custUnitPin: 'All',
  charts: {
    daily: null,
    monthly: null,
  },
};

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

async function loadData() {
  try {
    const res = await fetch('data/dashboard_data.json?t=' + Date.now());
    if (!res.ok) throw new Error('HTTP ' + res.status);
    state.data = await res.json();
    document.getElementById('lastUpdatedText').textContent = new Date(
      state.data.meta.lastUpdated
    ).toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    populateMultiSelects();
    populateCustomerDates();
    renderAll();
  } catch (err) {
    console.error('Failed to load dashboard_data.json:', err);
    document.getElementById('dataStatusBadge').textContent = 'Load Error';
  }
}

function getFilteredUnits() {
  if (!state.data) return [];
  return state.data.units.filter((u) => {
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

  if (selected.length === 0) {
    btnLabel.textContent = allLabel;
  } else if (selected.length === 1) {
    btnLabel.textContent = selected[0];
  } else {
    btnLabel.textContent = `${selected[0]} +${selected.length - 1}`;
  }

  dropdown.innerHTML = `
    <div class="mb-1.5 flex items-center justify-between border-b border-slate-100 pb-1.5">
      <button type="button" data-action="all" class="text-[11px] font-bold text-indigo-600 hover:underline">Select All</button>
      <button type="button" data-action="clear" class="text-[11px] font-bold text-rose-600 hover:underline">Clear</button>
    </div>
    <div class="multi-panel space-y-1">
      ${unique
        .map(
          (v) => `
        <label class="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-xs hover:bg-indigo-50">
          <input type="checkbox" value="${v}" ${selected.includes(v) ? 'checked' : ''} class="rounded border-slate-300 text-indigo-600" />
          <span class="truncate font-medium text-slate-700">${v}</span>
        </label>
      `
        )
        .join('')}
    </div>
  `;

  dropdown.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const checked = [...dropdown.querySelectorAll('input:checked')].map((i) => i.value);
      state[key] = checked;
      if (['division', 'district', 'area'].includes(key)) {
        populateMultiSelects();
      } else {
        renderMultiDropdown(key, unique, allLabel);
      }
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
  const segUnits = state.data.units.filter(
    (u) => state.segment === 'All' || u.segment === state.segment
  );
  renderMultiDropdown('division', segUnits.map((u) => u.division), 'All Divisions');

  const divUnits = segUnits.filter(
    (u) => !state.division.length || state.division.includes(u.division)
  );
  renderMultiDropdown('district', divUnits.map((u) => u.district), 'All Districts');

  const distUnits = divUnits.filter(
    (u) => !state.district.length || state.district.includes(u.district)
  );
  renderMultiDropdown('area', distUnits.map((u) => u.area), 'All Areas');

  const areaUnits = distUnits.filter(
    (u) => !state.area.length || state.area.includes(u.area)
  );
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
  const list = state.data?.advancePayments || [];
  return list.filter((a) => {
    if (state.segment !== 'All' && a.segment !== state.segment) return false;
    if (state.division.length && !state.division.includes(a.division)) return false;
    if (state.area.length && !state.area.includes(a.area)) return false;
    if (state.unit.length && !state.unit.includes(a.unit)) return false;
    return true;
  });
}

function renderKPIs(units) {
  const isUnfilteredAll =
    state.segment === 'All' &&
    !state.division.length &&
    !state.district.length &&
    !state.area.length &&
    !state.unit.length;

  const sum = (key) => units.reduce((acc, u) => acc + (u[key] || 0), 0);

  const todayCollected = isUnfilteredAll ? state.data.summary.todayCollectionAmount : sum('todayCollectedAmount');
  const todayScheduled = isUnfilteredAll ? state.data.summary.todayScheduledAmount : sum('todayScheduledAmount');
  const todayPaidCust = isUnfilteredAll ? state.data.summary.todayPaidCustomers : sum('todayPaidCustomers');
  const todaySchedCust = isUnfilteredAll ? state.data.summary.todayScheduledCustomers : sum('todayScheduledCustomers');

  const yestCollected = isUnfilteredAll ? state.data.summary.yesterdayCollectedAmount : sum('yesterdayCollectedAmount');
  const yestPaidCust = isUnfilteredAll ? state.data.summary.yesterdayPaidCustomers : sum('yesterdayPaidCustomers');
  const yestSchedCust = isUnfilteredAll ? state.data.summary.yesterdayScheduledCustomers : sum('yesterdayScheduledCustomers');

  const todayPct = pct(todayCollected, todayScheduled);
  document.getElementById('kpiTodayCollected').textContent = fmtBDT(todayCollected);
  document.getElementById('kpiTodayScheduled').textContent = fmtBDT(todayScheduled);
  document.getElementById('todayPctBadge').textContent = `${todayPct}%`;
  document.getElementById('todayProgressBar').style.width = `${Math.min(todayPct, 100)}%`;
  document.getElementById('kpiTodayCustomers').textContent = `${fmtNum(todayPaidCust)} / ${fmtNum(todaySchedCust)}`;

  const yestCustPct = pct(yestPaidCust, yestSchedCust);
  document.getElementById('kpiYesterdayCollected').textContent = fmtBDT(yestCollected);
  document.getElementById('kpiYesterdayCustPct').textContent = `${yestCustPct}%`;
  document.getElementById('yesterdayPctBadge').textContent = `${yestCustPct}%`;
  document.getElementById('yesterdayProgressBar').style.width = `${Math.min(yestCustPct, 100)}%`;
  document.getElementById('kpiYesterdayCustomers').textContent = `${fmtNum(yestPaidCust)} / ${fmtNum(yestSchedCust)}`;

  // Monthly / Full Year
  let monthCollected = sum('monthCollected');
  let monthTarget = sum('monthTarget');
  let periodLabel = 'Dec 2026 Achievement';

  if (state.month === 'All') {
    periodLabel = `Full Year (${state.year}) Achievement`;
    monthCollected = state.data.monthlyTrend.reduce((acc, m) => {
      if (state.segment === 'Sales') return acc + m.salesCollected;
      if (state.segment === 'Credit Sales') return acc + m.creditCollected;
      return acc + m.salesCollected + m.creditCollected;
    }, 0);
    monthTarget = state.data.monthlyTrend.reduce((acc, m) => {
      if (state.segment === 'Sales') return acc + m.salesTarget;
      if (state.segment === 'Credit Sales') return acc + m.creditTarget;
      return acc + m.salesTarget + m.creditTarget;
    }, 0);
  } else if (state.month !== '12') {
    const mObj = state.data.monthlyTrend.find((m) => String(m.month) === state.month);
    if (mObj) {
      periodLabel = `${mObj.label} ${state.year} Achievement`;
      if (state.segment === 'Sales') {
        monthCollected = mObj.salesCollected;
        monthTarget = mObj.salesTarget;
      } else if (state.segment === 'Credit Sales') {
        monthCollected = mObj.creditCollected;
        monthTarget = mObj.creditTarget;
      } else {
        monthCollected = mObj.salesCollected + mObj.creditCollected;
        monthTarget = mObj.salesTarget + mObj.creditTarget;
      }
    }
  } else if (isUnfilteredAll) {
    monthCollected = state.data.summary.thisMonthCollection || monthCollected;
    monthTarget = state.data.summary.monthlyTarget;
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

  // Overdue & Total Files
  const totalFiles = sum('totalFiles');
  document.getElementById('kpiOverdue1').textContent = fmtNum(sum('overdue1Plus'));
  document.getElementById('kpiOverdue2').textContent = fmtNum(sum('overdue2Plus'));
  document.getElementById('kpiOverdue3').textContent = fmtNum(sum('overdue3Plus'));
  document.getElementById('kpiTotalFiles').textContent = fmtNum(totalFiles);
  document.getElementById('kpiUnitCount').textContent = fmtNum(units.length);

  // Advance collection
  const advList = getFilteredAdvanceList();
  const todayStr = state.data.summary.todayDate;
  const todayAdv = advList.filter((a) => a.date === todayStr);
  const totalAdvAmt = sum('monthAdvanceCollected') || advList.reduce((acc, a) => acc + (a.amount || 0), 0);
  const todayAdvAmt = sum('todayAdvanceCollected') || todayAdv.reduce((acc, a) => acc + (a.amount || 0), 0);
  document.getElementById('kpiAdvanceTotal').textContent = fmtBDT(totalAdvAmt);
  document.getElementById('kpiTodayAdvance').textContent = fmtBDT(todayAdvAmt);
  document.getElementById('kpiTodayAdvanceCust').textContent = fmtNum(todayAdv.length);
  document.getElementById('kpiAdvanceTotalCust').textContent = fmtNum(advList.length);

  // Current / Arrear / Advance Recovery Mix (filtered dynamically by units + customerPayments)
  const currColl = sum('monthCurrentCollected');
  const currTarget = sum('currentTarget');
  const arrColl = sum('monthArrearCollected');
  const arrTarget = sum('arrearDue');
  const todayCurr = sum('todayCurrentCollected');
  const todayArr = sum('todayArrearCollected');

  const yestStr = state.data.summary.yesterdayDate;
  const filteredPayments = (state.data.customerPayments || []).filter((p) => {
    if (state.segment !== 'All' && p.segment !== state.segment) return false;
    if (state.division.length && !state.division.includes(p.division)) return false;
    if (state.area.length && !state.area.includes(p.area)) return false;
    if (state.unit.length && !state.unit.includes(p.unit)) return false;
    return true;
  });
  const yestPayments = filteredPayments.filter((p) => p.date === yestStr);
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

  // National Portfolio Banner
  const totalRecv = units.reduce((acc, u) => acc + (u.totalReceivable || u.monthTarget || 0), 0);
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
        { label: 'Collected (M BDT)', data: dCollected, backgroundColor: '#10b981', borderRadius: 6 },
        { label: 'Scheduled Target (M BDT)', data: dScheduled, backgroundColor: '#6366f1', borderRadius: 6 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11, weight: '600' } } } },
      scales: {
        y: { beginAtZero: true, grid: { color: '#f1f5f9' }, ticks: { font: { size: 11 } } },
        x: { grid: { display: false }, ticks: { font: { size: 11 } } },
      },
    },
  });

  const mLabels = state.data.monthlyTrend.map((m) => m.label);
  const mSales = state.data.monthlyTrend.map((m) => Math.round(m.salesCollected / 1000000));
  const mCredit = state.data.monthlyTrend.map((m) => Math.round(m.creditCollected / 1000000));
  const mTarget = state.data.monthlyTrend.map((m) => {
    if (state.segment === 'Sales') return Math.round(m.salesTarget / 1000000);
    if (state.segment === 'Credit Sales') return Math.round(m.creditTarget / 1000000);
    return Math.round((m.salesTarget + m.creditTarget) / 1000000);
  });

  const datasets = [
    {
      type: 'line',
      label: 'Monthly Target (M BDT)',
      data: mTarget,
      borderColor: '#f59e0b',
      backgroundColor: '#f59e0b',
      borderWidth: 2.5,
      borderDash: [5, 4],
      pointRadius: 3,
      tension: 0.25,
      order: 0,
    },
  ];
  if (state.segment === 'All' || state.segment === 'Sales') {
    datasets.push({ label: 'Sales (S) - M BDT', data: mSales, backgroundColor: '#0ea5e9', borderRadius: 5, order: 1 });
  }
  if (state.segment === 'All' || state.segment === 'Credit Sales') {
    datasets.push({ label: 'Credit Sales - M BDT', data: mCredit, backgroundColor: '#8b5cf6', borderRadius: 5, order: 2 });
  }

  state.charts.monthly = new Chart(monthlyCtx, {
    type: 'bar',
    data: { labels: mLabels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11, weight: '600' } } } },
      scales: {
        y: { beginAtZero: true, stacked: true, grid: { color: '#f1f5f9' }, ticks: { font: { size: 11 } } },
        x: { stacked: true, grid: { display: false }, ticks: { font: { size: 11 } } },
      },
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
    ? sortedTop
        .map((u) => {
          const rate = pct(u.todayPaidCustomers, u.todayScheduledCustomers);
          const mRate = pct(u.monthCollected, u.monthTarget);
          return `
            <div class="flex items-center justify-between py-2.5">
              <div>
                <div class="flex items-center gap-2">
                  <span class="font-bold text-slate-900 text-xs">${u.unit}</span>
                  <span class="rounded-full px-2 py-0.5 text-[10px] font-bold ${u.segment === 'Sales' ? 'bg-sky-100 text-sky-800' : 'bg-violet-100 text-violet-800'}">${u.segment === 'Sales' ? 'S' : 'CR'}</span>
                </div>
                <div class="text-[11px] text-slate-500">${u.division} &bull; ${u.area} &bull; ${u.totalFiles || 0} files</div>
              </div>
              <div class="text-right">
                <div class="text-xs font-extrabold text-emerald-600 tabular-nums">${rate}% Paid <span class="text-slate-400 font-normal">(${u.todayPaidCustomers}/${u.todayScheduledCustomers})</span></div>
                <div class="text-[11px] font-semibold text-indigo-600 tabular-nums">Month Achv: ${mRate}%</div>
              </div>
            </div>
          `;
        })
        .join('')
    : '<p class="py-4 text-xs text-slate-400">No scheduled collections for today in current filter.</p>';

  const sortedRisk = [...units].sort((a, b) => b.overdue3Plus - a.overdue3Plus).slice(0, 4);

  riskEl.innerHTML = sortedRisk.length
    ? sortedRisk
        .map((u) => `
          <div class="flex items-center justify-between py-2.5">
            <div>
              <div class="flex items-center gap-2">
                <span class="font-bold text-slate-900 text-xs">${u.unit}</span>
                <span class="rounded-full px-2 py-0.5 text-[10px] font-bold ${u.segment === 'Sales' ? 'bg-sky-100 text-sky-800' : 'bg-violet-100 text-violet-800'}">${u.segment === 'Sales' ? 'S' : 'CR'}</span>
              </div>
              <div class="text-[11px] text-slate-500">${u.division} &bull; ${u.district} &bull; ${u.totalFiles || 0} files</div>
            </div>
            <div class="flex items-center gap-1.5 text-xs tabular-nums">
              <span class="rounded-md bg-amber-100 px-2 py-0.5 font-bold text-amber-800">1+: ${u.overdue1Plus}</span>
              <span class="rounded-md bg-orange-100 px-2 py-0.5 font-bold text-orange-800">2+: ${u.overdue2Plus}</span>
              <span class="rounded-md bg-rose-600 px-2 py-0.5 font-bold text-white">3+: ${u.overdue3Plus}</span>
            </div>
          </div>
        `)
        .join('')
    : '<p class="py-4 text-xs text-slate-400">No units match current filter.</p>';
}

function aggregateBy(units, key) {
  const map = new Map();
  units.forEach((u) => {
    const k = u[key];
    if (!map.has(k)) {
      map.set(k, {
        label: k,
        segment: u.segment,
        division: u.division,
        totalFiles: 0,
        monthPaidCustomers: 0,
        todayScheduledAmount: 0,
        todayCollectedAmount: 0,
        todayScheduledCustomers: 0,
        todayPaidCustomers: 0,
        monthTarget: 0,
        monthCollected: 0,
        totalReceivable: 0,
        arrearDue: 0,
        overdue1Plus: 0,
        overdue2Plus: 0,
        overdue3Plus: 0,
      });
    }
    const row = map.get(k);
    row.totalFiles += (u.totalFiles || 0);
    row.monthPaidCustomers += (u.monthPaidCustomers || 0);
    row.todayScheduledAmount += u.todayScheduledAmount;
    row.todayCollectedAmount += u.todayCollectedAmount;
    row.todayScheduledCustomers += u.todayScheduledCustomers;
    row.todayPaidCustomers += u.todayPaidCustomers;
    row.monthTarget += u.monthTarget;
    row.monthCollected += u.monthCollected;
    row.totalReceivable += (u.totalReceivable || u.monthTarget || 0);
    row.arrearDue += (u.arrearDue || 0);
    row.overdue1Plus += u.overdue1Plus;
    row.overdue2Plus += u.overdue2Plus;
    row.overdue3Plus += u.overdue3Plus;
  });
  return [...map.values()];
}

function renderTable(units) {
  const head = document.getElementById('breakdownHead');
  const body = document.getElementById('breakdownBody');
  const q = state.tableSearch.trim().toLowerCase();

  if (state.activeTab === 'advance') {
    const advList = getFilteredAdvanceList().filter(
      (a) => !q || `${a.customerName} ${a.orderNo} ${a.unit} ${a.division}`.toLowerCase().includes(q)
    );
    head.innerHTML = `
      <tr>
        <th class="px-4 py-3.5">Date</th>
        <th class="px-4 py-3.5">Customer Name</th>
        <th class="px-4 py-3.5">Order No</th>
        <th class="px-4 py-3.5">Unit</th>
        <th class="px-4 py-3.5">Division / Area</th>
        <th class="px-4 py-3.5">Segment</th>
        <th class="px-4 py-3.5 text-right">Advance Amount</th>
      </tr>
    `;
    body.innerHTML = advList.length
      ? advList
          .map((a, idx) => `
          <tr class="${idx % 2 === 0 ? 'bg-white' : 'bg-cyan-50/30'} hover:bg-cyan-50/70 transition">
            <td class="px-4 py-3 font-semibold text-slate-900">${a.date}</td>
            <td class="px-4 py-3 font-bold text-slate-900">${a.customerName}</td>
            <td class="px-4 py-3 font-mono text-slate-600">${a.orderNo}</td>
            <td class="px-4 py-3 font-semibold text-indigo-700">${a.unit}</td>
            <td class="px-4 py-3 text-slate-500">${a.division} &bull; ${a.area}</td>
            <td class="px-4 py-3"><span class="rounded-full px-2.5 py-0.5 text-[11px] font-bold ${a.segment === 'Sales' ? 'bg-sky-100 text-sky-800' : 'bg-violet-100 text-violet-800'}">${a.segment}</span></td>
            <td class="px-4 py-3 text-right font-extrabold text-cyan-700 tabular-nums">${fmtBDT(a.amount)}</td>
          </tr>
        `)
          .join('')
      : `<tr><td colspan="7" class="px-4 py-6 text-center text-slate-400">No advance payments found.</td></tr>`;
    return;
  }

  if (state.activeTab === 'daily') {
    head.innerHTML = `
      <tr>
        <th class="px-4 py-3.5">Date</th>
        <th class="px-4 py-3.5 text-right">Scheduled Target</th>
        <th class="px-4 py-3.5 text-right">Collected</th>
        <th class="px-4 py-3.5 text-right">Current</th>
        <th class="px-4 py-3.5 text-right">Arrear</th>
        <th class="px-4 py-3.5 text-right">Advance</th>
        <th class="px-4 py-3.5 text-center">Achv %</th>
        <th class="px-4 py-3.5 text-center">Cust (P/S)</th>
      </tr>
    `;
    body.innerHTML = [...state.data.dailyTrend]
      .filter((d) => !q || d.date.includes(q))
      .reverse()
      .map((d, idx) => {
        const amtRate = pct(d.collectedAmount, d.scheduledAmount);
        return `
        <tr class="${idx % 2 === 0 ? 'bg-white' : 'bg-indigo-50/30'} hover:bg-indigo-50/70 transition">
          <td class="px-4 py-3 font-bold text-slate-900">${d.date}</td>
          <td class="px-4 py-3 text-right tabular-nums text-slate-700">${fmtBDT(d.scheduledAmount)}</td>
          <td class="px-4 py-3 text-right font-bold text-emerald-700 tabular-nums">${fmtBDT(d.collectedAmount)}</td>
          <td class="px-4 py-3 text-right tabular-nums text-blue-700">${fmtBDT(d.currentCollected || 0)}</td>
          <td class="px-4 py-3 text-right tabular-nums text-orange-700">${fmtBDT(d.arrearCollected || 0)}</td>
          <td class="px-4 py-3 text-right tabular-nums text-cyan-700">${fmtBDT(d.advanceCollected || 0)}</td>
          <td class="px-4 py-3 text-center"><span class="rounded-full px-2.5 py-0.5 text-[11px] font-bold ${achvBadge(amtRate)}">${amtRate}%</span></td>
          <td class="px-4 py-3 text-center font-semibold tabular-nums">${d.paidCustomers} / ${d.scheduledCustomers}</td>
        </tr>
      `;
      })
      .join('');
    return;
  }

  let rows = [];
  let firstColTitle = 'Unit';
  if (state.activeTab === 'division') {
    rows = aggregateBy(units, 'division');
    firstColTitle = 'Division / Zone';
  } else if (state.activeTab === 'area') {
    rows = aggregateBy(units, 'area');
    firstColTitle = 'Area';
  } else {
    rows = units.map((u) => ({ ...u, label: u.unit }));
    firstColTitle = 'Unit';
  }

  if (q) {
    rows = rows.filter((r) =>
      `${r.label} ${r.division || ''} ${r.district || ''} ${r.segment}`.toLowerCase().includes(q)
    );
  }

  head.innerHTML = `
    <tr>
      <th class="px-4 py-3.5">${firstColTitle}</th>
      <th class="px-4 py-3.5">Segment</th>
      <th class="px-4 py-3.5 text-center">Files</th>
      <th class="px-4 py-3.5 text-center">Paid Cust</th>
      <th class="px-4 py-3.5 text-right">Today Target</th>
      <th class="px-4 py-3.5 text-right">Today Coll.</th>
      <th class="px-4 py-3.5 text-right">Month Target</th>
      <th class="px-4 py-3.5 text-right">Month Coll.</th>
      <th class="px-4 py-3.5 text-center">Achv %</th>
      <th class="px-4 py-3.5 text-right">Total Recv.</th>
      <th class="px-4 py-3.5 text-right">Arrear</th>
      <th class="px-4 py-3.5 text-center">Arrear %</th>
      <th class="px-4 py-3.5 text-center">1+ / 2+ / 3+</th>
      ${state.activeTab === 'unit' ? '<th class="px-4 py-3.5 text-center">Action</th>' : ''}
    </tr>
  `;

  body.innerHTML = rows.length
    ? rows
        .map((r, idx) => {
          const mAchv = pct(r.monthCollected, r.monthTarget);
          const recv = r.totalReceivable || r.monthTarget || 0;
          const arr = r.arrearDue || 0;
          const arrPct = pct(arr, recv);
          return `
          <tr class="${idx % 2 === 0 ? 'bg-white' : 'bg-indigo-50/30'} hover:bg-indigo-50/70 transition">
            <td class="px-4 py-3 font-bold text-slate-900">
              ${r.label}
              ${state.activeTab === 'unit' ? `<span class="block text-[11px] font-normal text-slate-500">${r.division} &bull; ${r.district}</span>` : ''}
            </td>
            <td class="px-4 py-3">
              <span class="rounded-full px-2.5 py-0.5 text-[11px] font-bold ${r.segment === 'Sales' ? 'bg-sky-100 text-sky-800' : 'bg-violet-100 text-violet-800'}">
                ${r.segment}
              </span>
            </td>
            <td class="px-4 py-3 text-center font-bold text-slate-800 tabular-nums">${fmtNum(r.totalFiles || 0)}</td>
            <td class="px-4 py-3 text-center font-bold text-indigo-700 tabular-nums">${fmtNum(r.monthPaidCustomers || 0)}</td>
            <td class="px-4 py-3 text-right tabular-nums">${fmtBDT(r.todayScheduledAmount)}</td>
            <td class="px-4 py-3 text-right font-bold text-indigo-700 tabular-nums">${fmtBDT(r.todayCollectedAmount)}</td>
            <td class="px-4 py-3 text-right tabular-nums text-slate-600">${fmtBDT(r.monthTarget)}</td>
            <td class="px-4 py-3 text-right font-bold text-emerald-700 tabular-nums">${fmtBDT(r.monthCollected)}</td>
            <td class="px-4 py-3 text-center"><span class="rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${achvBadge(mAchv)}">${mAchv}%</span></td>
            <td class="px-4 py-3 text-right tabular-nums text-slate-600">${fmtBDT(recv)}</td>
            <td class="px-4 py-3 text-right font-semibold text-orange-700 tabular-nums">${fmtBDT(arr)}</td>
            <td class="px-4 py-3 text-center"><span class="rounded-full bg-orange-100 px-2.5 py-0.5 text-[11px] font-extrabold text-orange-800">${arrPct}%</span></td>
            <td class="px-4 py-3 text-center tabular-nums whitespace-nowrap">
              <span class="rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-800">${r.overdue1Plus}</span>
              <span class="rounded bg-orange-100 px-1.5 py-0.5 font-bold text-orange-800">${r.overdue2Plus}</span>
              <span class="rounded bg-rose-600 px-1.5 py-0.5 font-bold text-white">${r.overdue3Plus}</span>
            </td>
            ${
              state.activeTab === 'unit'
                ? `<td class="px-4 py-3 text-center"><button type="button" data-unit-details="${r.label}" class="unit-details-btn rounded-lg bg-indigo-100 px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-200 transition">Details</button></td>`
                : ''
            }
          </tr>
        `;
        })
        .join('')
    : `<tr><td colspan="14" class="px-4 py-6 text-center text-slate-400">No records match the selected filters.</td></tr>`;

  document.querySelectorAll('.unit-details-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.custUnitPin = btn.dataset.unitDetails;
      document.getElementById('custSearchInput').value = state.custUnitPin;
      state.custSearch = state.custUnitPin;
      renderCustomerDetails();
      document.getElementById('customerDetailsSection').scrollIntoView({ behavior: 'smooth' });
    });
  });
}

function renderCustomerDetails() {
  const list = state.data?.customerPayments || [];
  const q = state.custSearch.trim().toLowerCase();

  const filtered = list.filter((p) => {
    if (state.segment !== 'All' && p.segment !== state.segment) return false;
    if (state.division.length && !state.division.includes(p.division)) return false;
    if (state.area.length && !state.area.includes(p.area)) return false;
    if (state.unit.length && !state.unit.includes(p.unit)) return false;
    if (state.custType !== 'All' && p.type !== state.custType) return false;
    if (state.custDate !== 'All' && p.date !== state.custDate) return false;
    if (q && !`${p.customerName} ${p.orderNo} ${p.unit} ${p.division} ${p.area}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const totalPaid = filtered.reduce((acc, p) => acc + (p.totalAmount || 0), 0);
  document.getElementById('custDetailsCount').textContent = fmtNum(filtered.length);
  document.getElementById('custDetailsTotal').textContent = fmtBDT(totalPaid);

  const body = document.getElementById('custDetailsBody');
  const shown = filtered.slice(0, 300);
  body.innerHTML = shown.length
    ? shown
        .map(
          (p, idx) => `
        <tr class="${idx % 2 === 0 ? 'bg-white' : 'bg-cyan-50/20'} hover:bg-cyan-50/60 transition">
          <td class="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">${p.date}</td>
          <td class="px-4 py-2.5 font-mono font-semibold text-indigo-700">${p.orderNo}</td>
          <td class="px-4 py-2.5 font-bold text-slate-900">${p.customerName}</td>
          <td class="px-4 py-2.5 font-semibold text-slate-800">${p.unit}</td>
          <td class="px-4 py-2.5 text-slate-500">${p.division} &bull; ${p.area}</td>
          <td class="px-4 py-2.5"><span class="rounded-full px-2 py-0.5 text-[10px] font-bold ${typeBadge(p.type)}">${p.type}</span></td>
          <td class="px-4 py-2.5 text-right tabular-nums text-blue-700">${fmtBDT(p.currentAmount)}</td>
          <td class="px-4 py-2.5 text-right tabular-nums text-orange-700">${fmtBDT(p.arrearAmount)}</td>
          <td class="px-4 py-2.5 text-right tabular-nums text-cyan-700">${fmtBDT(p.advanceAmount)}</td>
          <td class="px-4 py-2.5 text-right tabular-nums text-slate-500">${fmtBDT(p.penalty)}</td>
          <td class="px-4 py-2.5 text-right font-extrabold text-emerald-700 tabular-nums">${fmtBDT(p.totalAmount)}</td>
        </tr>
      `
        )
        .join('')
    : `<tr><td colspan="11" class="px-4 py-6 text-center text-slate-400">No customer payments match your filter.</td></tr>`;
}

function updateActiveButtons() {
  document.querySelectorAll('.segment-btn').forEach((btn) => {
    const active = btn.dataset.segment === state.segment;
    btn.className = `segment-btn rounded-lg px-3 py-1.5 text-xs font-bold transition ${
      active ? 'bg-white text-indigo-700 shadow-sm' : 'text-indigo-100 hover:bg-white/10'
    }`;
  });
  document.querySelectorAll('.table-tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === state.activeTab;
    btn.className = `table-tab-btn rounded-lg px-3 py-1.5 text-xs font-bold transition ${
      active ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:text-indigo-700'
    }`;
  });
}

function renderAll() {
  updateActiveButtons();
  const units = getFilteredUnits();
  renderKPIs(units);
  renderCharts();
  renderInsights(units);
  renderTable(units);
  renderCustomerDetails();
}

function exportCSV() {
  const units = getFilteredUnits();
  const headers = [
    'Segment', 'Division', 'District', 'Area', 'Unit', 'TotalFiles', 'MonthPaidCustomers',
    'TodayScheduledAmount', 'TodayCollectedAmount', 'MonthTarget', 'MonthCollected',
    'TotalReceivable', 'ArrearDue', 'Overdue1Plus', 'Overdue2Plus', 'Overdue3Plus',
  ];
  const lines = [headers.join(',')];
  units.forEach((u) => {
    lines.push([
      `"${u.segment}"`, `"${u.division}"`, `"${u.district}"`, `"${u.area}"`, `"${u.unit}"`,
      u.totalFiles || 0, u.monthPaidCustomers || 0,
      u.todayScheduledAmount, u.todayCollectedAmount, u.monthTarget, u.monthCollected,
      u.totalReceivable || 0, u.arrearDue || 0, u.overdue1Plus, u.overdue2Plus, u.overdue3Plus,
    ].join(','));
  });
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `runner-collection-${state.data.summary.todayDate}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// Multi-select dropdown toggle & outside-click close
document.querySelectorAll('[data-multi]').forEach((wrap) => {
  const btn = wrap.querySelector('.multi-btn');
  const dd = wrap.querySelector('.multi-dropdown');
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    document.querySelectorAll('.multi-dropdown').forEach((other) => {
      if (other !== dd) other.classList.add('hidden');
    });
    dd.classList.toggle('hidden');
  });
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-multi]')) {
    document.querySelectorAll('.multi-dropdown').forEach((dd) => dd.classList.add('hidden'));
  }
});

// Event Listeners
document.querySelectorAll('.segment-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.segment = btn.dataset.segment;
    populateMultiSelects();
    renderAll();
  });
});

document.querySelectorAll('.table-tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.activeTab = btn.dataset.tab;
    renderAll();
  });
});

['filterYear', 'filterMonth'].forEach((id) => {
  document.getElementById(id).addEventListener('change', (e) => {
    state[id.replace('filter', '').toLowerCase()] = e.target.value;
    renderAll();
  });
});

document.getElementById('resetFiltersBtn').addEventListener('click', () => {
  state.segment = 'All';
  state.year = '2026';
  state.month = '12';
  state.division = [];
  state.district = [];
  state.area = [];
  state.unit = [];
  state.tableSearch = '';
  document.getElementById('filterYear').value = '2026';
  document.getElementById('filterMonth').value = '12';
  document.getElementById('tableSearchInput').value = '';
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
document.getElementById('custResetBtn').addEventListener('click', () => {
  state.custSearch = '';
  state.custType = 'All';
  state.custDate = 'All';
  document.getElementById('custSearchInput').value = '';
  document.getElementById('custTypeFilter').value = 'All';
  document.getElementById('custDateFilter').value = 'All';
  renderCustomerDetails();
});

document.getElementById('refreshBtn').addEventListener('click', loadData);
document.getElementById('exportCsvBtn').addEventListener('click', exportCSV);

loadData();
// Auto-refresh dashboard view every 5 minutes to pick up 15-min server syncs
setInterval(loadData, 5 * 60 * 1000);

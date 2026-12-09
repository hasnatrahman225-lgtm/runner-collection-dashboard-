// Runner Collection & Recovery Dashboard Logic

const state = {
  data: null,
  segment: 'All', // 'All' | 'Sales' | 'Credit Sales'
  year: '2026',
  month: '12',
  division: 'All',
  district: 'All',
  area: 'All',
  unit: 'All',
  activeTab: 'unit', // 'division' | 'area' | 'unit' | 'daily'
  charts: {
    daily: null,
    monthly: null,
  },
};

const fmtBDT = (num) => {
  const n = Math.round(Number(num) || 0);
  return '৳' + n.toLocaleString('en-IN');
};

const fmtNum = (num) => (Number(num) || 0).toLocaleString('en-IN');

const pct = (part, total) => {
  if (!total || total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
};

const achvBadge = (val) => {
  if (val >= 80) return 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300';
  if (val >= 50) return 'bg-amber-100 text-amber-800 ring-1 ring-amber-300';
  return 'bg-rose-100 text-rose-800 ring-1 ring-rose-300';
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
    populateFilterOptions();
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
    if (state.division !== 'All' && u.division !== state.division) return false;
    if (state.district !== 'All' && u.district !== state.district) return false;
    if (state.area !== 'All' && u.area !== state.area) return false;
    if (state.unit !== 'All' && u.unit !== state.unit) return false;
    return true;
  });
}

function populateSelect(id, values, allLabel, currentVal) {
  const el = document.getElementById(id);
  const unique = [...new Set(values)].sort();
  el.innerHTML = `<option value="All">${allLabel}</option>`;
  unique.forEach((v) => {
    const opt = document.createElement('option');
    opt.value = v;
    opt.textContent = v;
    el.appendChild(opt);
  });
  el.value = unique.includes(currentVal) ? currentVal : 'All';
  return el.value;
}

function populateFilterOptions() {
  const segUnits = state.data.units.filter(
    (u) => state.segment === 'All' || u.segment === state.segment
  );

  state.division = populateSelect(
    'filterDivision',
    segUnits.map((u) => u.division),
    'All Divisions',
    state.division
  );

  const divUnits = segUnits.filter(
    (u) => state.division === 'All' || u.division === state.division
  );
  state.district = populateSelect(
    'filterDistrict',
    divUnits.map((u) => u.district),
    'All Districts',
    state.district
  );

  const distUnits = divUnits.filter(
    (u) => state.district === 'All' || u.district === state.district
  );
  state.area = populateSelect(
    'filterArea',
    distUnits.map((u) => u.area),
    'All Areas',
    state.area
  );

  const areaUnits = distUnits.filter(
    (u) => state.area === 'All' || u.area === state.area
  );
  state.unit = populateSelect(
    'filterUnit',
    areaUnits.map((u) => u.unit),
    'All Units',
    state.unit
  );
}

function renderKPIs(units) {
  const isUnfilteredAll =
    state.segment === 'All' &&
    state.division === 'All' &&
    state.district === 'All' &&
    state.area === 'All' &&
    state.unit === 'All';

  const sum = (key) => units.reduce((acc, u) => acc + (u[key] || 0), 0);

  const todayCollected = isUnfilteredAll
    ? state.data.summary.todayCollectionAmount
    : sum('todayCollectedAmount');
  const todayScheduled = isUnfilteredAll
    ? state.data.summary.todayScheduledAmount
    : sum('todayScheduledAmount');
  const todayPaidCust = isUnfilteredAll
    ? state.data.summary.todayPaidCustomers
    : sum('todayPaidCustomers');
  const todaySchedCust = isUnfilteredAll
    ? state.data.summary.todayScheduledCustomers
    : sum('todayScheduledCustomers');

  const yestCollected = isUnfilteredAll
    ? state.data.summary.yesterdayCollectedAmount
    : sum('yesterdayCollectedAmount');
  const yestPaidCust = isUnfilteredAll
    ? state.data.summary.yesterdayPaidCustomers
    : sum('yesterdayPaidCustomers');
  const yestSchedCust = isUnfilteredAll
    ? state.data.summary.yesterdayScheduledCustomers
    : sum('yesterdayScheduledCustomers');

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

  // Monthly or Full Year calculation
  let monthCollected = sum('monthCollected');
  let monthTarget = sum('monthTarget');
  let periodLabel = 'This Month Achievement';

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
    monthCollected = state.data.summary.thisMonthCollection;
    monthTarget = state.data.summary.monthlyTarget;
  }

  const mPct = pct(monthCollected, monthTarget);
  const gap = Math.max(0, monthTarget - monthCollected);
  document.getElementById('periodLabel').textContent = periodLabel;
  document.getElementById('kpiMonthCollected').textContent = fmtBDT(monthCollected);
  document.getElementById('kpiMonthTarget').textContent = fmtBDT(monthTarget);
  document.getElementById('kpiMonthRemaining').textContent = fmtBDT(gap);
  document.getElementById('monthPctBadge').textContent = `${mPct}%`;
  document.getElementById('monthProgressBar').style.width = `${Math.min(mPct, 100)}%`;
  document.getElementById('kpiLastMonth').textContent = fmtBDT(state.data.summary.lastMonthCollection);

  // Overdue counts
  document.getElementById('kpiOverdue1').textContent = fmtNum(sum('overdue1Plus'));
  document.getElementById('kpiOverdue2').textContent = fmtNum(sum('overdue2Plus'));
  document.getElementById('kpiOverdue3').textContent = fmtNum(sum('overdue3Plus'));
  document.getElementById('kpiUnitCount').textContent = fmtNum(units.length);

  // Advance collection (no target)
  const advList = getFilteredAdvanceList();
  const todayStr = state.data.summary.todayDate;
  const todayAdv = advList.filter((a) => a.date === todayStr);
  const totalAdvAmt = advList.reduce((acc, a) => acc + (a.amount || 0), 0);
  const todayAdvAmt = todayAdv.reduce((acc, a) => acc + (a.amount || 0), 0);
  document.getElementById('kpiAdvanceTotal').textContent = fmtBDT(totalAdvAmt);
  document.getElementById('kpiTodayAdvance').textContent = fmtBDT(todayAdvAmt);
  document.getElementById('kpiTodayAdvanceCust').textContent = fmtNum(todayAdv.length);
  document.getElementById('kpiAdvanceTotalCust').textContent = fmtNum(advList.length);

  // Current / Arrear / Advance Recovery Mix
  const mix = state.data.recoveryMix || {};
  const currColl = mix.monthCurrentCollected || 0;
  const currTarget = mix.monthCurrentTarget || monthTarget;
  const arrColl = mix.monthArrearCollected || 0;
  const arrTarget = mix.monthArrearTarget || 0;

  document.getElementById('kpiCurrentColl').textContent = fmtBDT(currColl);
  document.getElementById('kpiCurrentTarget').textContent = fmtBDT(currTarget);
  document.getElementById('currentPctBadge').textContent = `${pct(currColl, currTarget)}%`;
  document.getElementById('kpiTodayCurrent').textContent = fmtBDT(mix.todayCurrentCollected || 0);

  document.getElementById('kpiArrearColl').textContent = fmtBDT(arrColl);
  document.getElementById('kpiArrearTarget').textContent = fmtBDT(arrTarget);
  document.getElementById('arrearPctBadge').textContent = `${pct(arrColl, arrTarget)}%`;
  document.getElementById('kpiTodayArrear').textContent = fmtBDT(mix.todayArrearCollected || 0);

  document.getElementById('kpiAdvMixTotal').textContent = fmtBDT(totalAdvAmt);
  document.getElementById('kpiAdvMixCust').textContent = fmtNum(advList.length);
  document.getElementById('kpiTodayAdvMix').textContent = fmtBDT(todayAdvAmt);

  // National Arrear % & Matured Files Banner
  const totalRecv = units.reduce((acc, u) => acc + (u.totalReceivable || u.monthTarget || 0), 0);
  const totalArr = units.reduce((acc, u) => acc + (u.arrearDue || 0), 0);
  const maturedFiles = units.reduce((acc, u) => acc + (u.maturedFiles || 0), 0);
  const maturedArrear = units.reduce((acc, u) => acc + (u.maturedArrear || 0), 0);
  document.getElementById('natTotalReceivable').textContent = fmtBDT(totalRecv);
  document.getElementById('natTotalArrear').textContent = fmtBDT(totalArr);
  document.getElementById('natArrearPct').textContent = `${pct(totalArr, totalRecv)}%`;
  document.getElementById('natMaturedFiles').textContent = fmtNum(maturedFiles);
  document.getElementById('natMaturedArrear').textContent = fmtBDT(maturedArrear);
}

function getFilteredAdvanceList() {
  const list = state.data?.advancePayments || [];
  return list.filter((a) => {
    if (state.segment !== 'All' && a.segment !== state.segment) return false;
    if (state.division !== 'All' && a.division !== state.division) return false;
    if (state.area !== 'All' && a.area !== state.area) return false;
    if (state.unit !== 'All' && a.unit !== state.unit) return false;
    return true;
  });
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
        {
          label: 'Collected (M BDT)',
          data: dCollected,
          backgroundColor: '#10b981',
          borderRadius: 6,
        },
        {
          label: 'Scheduled Target (M BDT)',
          data: dScheduled,
          backgroundColor: '#6366f1',
          borderRadius: 6,
        },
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
    datasets.push({
      label: 'Sales (S) - M BDT',
      data: mSales,
      backgroundColor: '#0ea5e9',
      borderRadius: 5,
      order: 1,
    });
  }
  if (state.segment === 'All' || state.segment === 'Credit Sales') {
    datasets.push({
      label: 'Credit Sales - M BDT',
      data: mCredit,
      backgroundColor: '#8b5cf6',
      borderRadius: 5,
      order: 2,
    });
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
                <div class="text-[11px] text-slate-500">${u.division} &bull; ${u.area}</div>
              </div>
              <div class="text-right">
                <div class="text-xs font-extrabold text-emerald-600 tabular-nums">${rate}% Paid <span class="text-slate-400 font-normal">(${u.todayPaidCustomers}/${u.todayScheduledCustomers})</span></div>
                <div class="text-[11px] font-semibold text-indigo-600 tabular-nums">Month Achv: ${mRate}%</div>
              </div>
            </div>
          `;
        })
        .join('')
    : '<p class="py-4 text-xs text-slate-400">No units match current filter.</p>';

  const sortedRisk = [...units]
    .sort((a, b) => b.overdue3Plus - a.overdue3Plus)
    .slice(0, 4);

  riskEl.innerHTML = sortedRisk.length
    ? sortedRisk
        .map((u) => `
          <div class="flex items-center justify-between py-2.5">
            <div>
              <div class="flex items-center gap-2">
                <span class="font-bold text-slate-900 text-xs">${u.unit}</span>
                <span class="rounded-full px-2 py-0.5 text-[10px] font-bold ${u.segment === 'Sales' ? 'bg-sky-100 text-sky-800' : 'bg-violet-100 text-violet-800'}">${u.segment === 'Sales' ? 'S' : 'CR'}</span>
              </div>
              <div class="text-[11px] text-slate-500">${u.division} &bull; ${u.district}</div>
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
        todayScheduledAmount: 0,
        todayCollectedAmount: 0,
        todayScheduledCustomers: 0,
        todayPaidCustomers: 0,
        yesterdayScheduledCustomers: 0,
        yesterdayPaidCustomers: 0,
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
    row.todayScheduledAmount += u.todayScheduledAmount;
    row.todayCollectedAmount += u.todayCollectedAmount;
    row.todayScheduledCustomers += u.todayScheduledCustomers;
    row.todayPaidCustomers += u.todayPaidCustomers;
    row.yesterdayScheduledCustomers += u.yesterdayScheduledCustomers;
    row.yesterdayPaidCustomers += u.yesterdayPaidCustomers;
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

  if (state.activeTab === 'advance') {
    const advList = getFilteredAdvanceList();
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
            <td class="px-4 py-3">
              <span class="rounded-full px-2.5 py-0.5 text-[11px] font-bold ${a.segment === 'Sales' ? 'bg-sky-100 text-sky-800' : 'bg-violet-100 text-violet-800'}">
                ${a.segment}
              </span>
            </td>
            <td class="px-4 py-3 text-right font-extrabold text-cyan-700 tabular-nums">${fmtBDT(a.amount)}</td>
          </tr>
        `)
          .join('')
      : `<tr><td colspan="7" class="px-4 py-6 text-center text-slate-400">No advance payments recorded for the selected filters yet.</td></tr>`;
    return;
  }

  if (state.activeTab === 'daily') {
    head.innerHTML = `
      <tr>
        <th class="px-4 py-3.5">Date</th>
        <th class="px-4 py-3.5 text-right">Scheduled Target</th>
        <th class="px-4 py-3.5 text-right">Collected</th>
        <th class="px-4 py-3.5 text-center">Target Achv %</th>
        <th class="px-4 py-3.5 text-right">Sched. Customers</th>
        <th class="px-4 py-3.5 text-right">Paid Customers</th>
        <th class="px-4 py-3.5 text-center">Customer Rate</th>
      </tr>
    `;
    body.innerHTML = [...state.data.dailyTrend]
      .reverse()
      .map((d, idx) => {
        const amtRate = pct(d.collectedAmount, d.scheduledAmount);
        const custRate = pct(d.paidCustomers, d.scheduledCustomers);
        return `
        <tr class="${idx % 2 === 0 ? 'bg-white' : 'bg-indigo-50/30'} hover:bg-indigo-50/70 transition">
          <td class="px-4 py-3 font-bold text-slate-900">${d.date}</td>
          <td class="px-4 py-3 text-right tabular-nums text-slate-700">${fmtBDT(d.scheduledAmount)}</td>
          <td class="px-4 py-3 text-right font-bold text-emerald-700 tabular-nums">${fmtBDT(d.collectedAmount)}</td>
          <td class="px-4 py-3 text-center"><span class="rounded-full px-2.5 py-0.5 text-[11px] font-bold ${achvBadge(amtRate)}">${amtRate}%</span></td>
          <td class="px-4 py-3 text-right tabular-nums">${fmtNum(d.scheduledCustomers)}</td>
          <td class="px-4 py-3 text-right tabular-nums">${fmtNum(d.paidCustomers)}</td>
          <td class="px-4 py-3 text-center"><span class="rounded-full px-2.5 py-0.5 text-[11px] font-bold ${achvBadge(custRate)}">${custRate}%</span></td>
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

  head.innerHTML = `
    <tr>
      <th class="px-4 py-3.5">${firstColTitle}</th>
      <th class="px-4 py-3.5">Segment</th>
      <th class="px-4 py-3.5 text-right">Today Target</th>
      <th class="px-4 py-3.5 text-right">Today Coll.</th>
      <th class="px-4 py-3.5 text-right">Today Cust (P/S)</th>
      <th class="px-4 py-3.5 text-right">Month Target</th>
      <th class="px-4 py-3.5 text-right">Month Coll.</th>
      <th class="px-4 py-3.5 text-center">Achv %</th>
      <th class="px-4 py-3.5 text-right">Total Recv.</th>
      <th class="px-4 py-3.5 text-right">Arrear</th>
      <th class="px-4 py-3.5 text-center">Arrear %</th>
      <th class="px-4 py-3.5 text-center">1+</th>
      <th class="px-4 py-3.5 text-center">2+</th>
      <th class="px-4 py-3.5 text-center">3+</th>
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
            <td class="px-4 py-3 text-right tabular-nums">${fmtBDT(r.todayScheduledAmount)}</td>
            <td class="px-4 py-3 text-right font-bold text-indigo-700 tabular-nums">${fmtBDT(r.todayCollectedAmount)}</td>
            <td class="px-4 py-3 text-right font-semibold tabular-nums">${r.todayPaidCustomers} / ${r.todayScheduledCustomers}</td>
            <td class="px-4 py-3 text-right tabular-nums text-slate-600">${fmtBDT(r.monthTarget)}</td>
            <td class="px-4 py-3 text-right font-bold text-emerald-700 tabular-nums">${fmtBDT(r.monthCollected)}</td>
            <td class="px-4 py-3 text-center">
              <span class="rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${achvBadge(mAchv)}">${mAchv}%</span>
            </td>
            <td class="px-4 py-3 text-right tabular-nums text-slate-600">${fmtBDT(recv)}</td>
            <td class="px-4 py-3 text-right font-semibold text-orange-700 tabular-nums">${fmtBDT(arr)}</td>
            <td class="px-4 py-3 text-center">
              <span class="rounded-full bg-orange-100 px-2.5 py-0.5 text-[11px] font-extrabold text-orange-800">${arrPct}%</span>
            </td>
            <td class="px-4 py-3 text-center"><span class="rounded bg-amber-100 px-2 py-0.5 font-bold text-amber-800 tabular-nums">${r.overdue1Plus}</span></td>
            <td class="px-4 py-3 text-center"><span class="rounded bg-orange-100 px-2 py-0.5 font-bold text-orange-800 tabular-nums">${r.overdue2Plus}</span></td>
            <td class="px-4 py-3 text-center"><span class="rounded bg-rose-600 px-2 py-0.5 font-bold text-white tabular-nums">${r.overdue3Plus}</span></td>
          </tr>
        `;
        })
        .join('')
    : `<tr><td colspan="14" class="px-4 py-6 text-center text-slate-400">No records match the selected filters.</td></tr>`;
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
}

function exportCSV() {
  const units = getFilteredUnits();
  const headers = [
    'Segment', 'Division', 'District', 'Area', 'Unit',
    'TodayScheduledAmount', 'TodayCollectedAmount',
    'TodayScheduledCustomers', 'TodayPaidCustomers',
    'YesterdayScheduledCustomers', 'YesterdayPaidCustomers',
    'MonthTarget', 'MonthCollected', 'MonthAchvPct',
    'Overdue1Plus', 'Overdue2Plus', 'Overdue3Plus',
  ];
  const lines = [headers.join(',')];
  units.forEach((u) => {
    lines.push([
      `"${u.segment}"`, `"${u.division}"`, `"${u.district}"`, `"${u.area}"`, `"${u.unit}"`,
      u.todayScheduledAmount, u.todayCollectedAmount,
      u.todayScheduledCustomers, u.todayPaidCustomers,
      u.yesterdayScheduledCustomers, u.yesterdayPaidCustomers,
      u.monthTarget, u.monthCollected, pct(u.monthCollected, u.monthTarget),
      u.overdue1Plus, u.overdue2Plus, u.overdue3Plus,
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

// Event Listeners
document.querySelectorAll('.segment-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.segment = btn.dataset.segment;
    populateFilterOptions();
    renderAll();
  });
});

document.querySelectorAll('.table-tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.activeTab = btn.dataset.tab;
    renderAll();
  });
});

['filterYear', 'filterMonth', 'filterDivision', 'filterDistrict', 'filterArea', 'filterUnit'].forEach((id) => {
  document.getElementById(id).addEventListener('change', (e) => {
    const key = id.replace('filter', '').toLowerCase();
    state[key] = e.target.value;
    if (['division', 'district', 'area'].includes(key)) {
      populateFilterOptions();
    }
    renderAll();
  });
});

document.getElementById('resetFiltersBtn').addEventListener('click', () => {
  state.segment = 'All';
  state.year = '2026';
  state.month = '12';
  state.division = 'All';
  state.district = 'All';
  state.area = 'All';
  state.unit = 'All';
  document.getElementById('filterYear').value = '2026';
  document.getElementById('filterMonth').value = '12';
  populateFilterOptions();
  renderAll();
});

document.getElementById('refreshBtn').addEventListener('click', loadData);
document.getElementById('exportCsvBtn').addEventListener('click', exportCSV);

loadData();

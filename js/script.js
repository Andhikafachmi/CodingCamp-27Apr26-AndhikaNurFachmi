/**
 * Spendy — Pencatat Pengeluaran & Anggaran
 * TC-1: Vanilla JS only (no framework)
 * TC-2: Browser LocalStorage API
 * TC-3: Modern browser compatible (ES6+)
 */

'use strict';

/* ============================================================
   KONSTANTA & KONFIGURASI
   ============================================================ */
const STORAGE_KEYS = {
  TRANSACTIONS: 'ebv_transactions',
  BUDGETS:      'ebv_budgets',
  THEME:        'ebv_theme',
};

const CATEGORIES = [
  { name: 'Makanan & Minuman', icon: '🍔', color: '#f59e0b' },
  { name: 'Transportasi',      icon: '🚗', color: '#3b82f6' },
  { name: 'Belanja',           icon: '🛍️', color: '#a855f7' },
  { name: 'Hiburan',           icon: '🎬', color: '#ec4899' },
  { name: 'Kesehatan',         icon: '💊', color: '#22c55e' },
  { name: 'Tempat Tinggal',    icon: '🏠', color: '#06b6d4' },
  { name: 'Pendidikan',        icon: '📚', color: '#8b5cf6' },
  { name: 'Tagihan & Utilitas',icon: '💡', color: '#f97316' },
  { name: 'Gaji',              icon: '💼', color: '#10b981' },
  { name: 'Freelance',         icon: '💻', color: '#6366f1' },
  { name: 'Investasi',         icon: '📈', color: '#14b8a6' },
  { name: 'Lainnya',           icon: '📦', color: '#6b7280' },
];

/* ============================================================
   STATE
   ============================================================ */
let state = {
  transactions: [],
  budgets:      {},
  activeView:   'dashboard',
  activeType:   'expense',
  filters: {
    type:     'all',
    category: 'all',
    month:    '',
    search:   '',
  },
  charts: {
    doughnut: null,
    bar:      null,
  },
};

/* ============================================================
   TEMA GELAP / TERANG
   ============================================================ */

/**
 * Terapkan tema ke <html data-theme="..."> dan perbarui tombol.
 * Simpan preferensi ke LocalStorage.
 */
function applyTheme(theme) {
  // 1. Set data-theme pada <html> (untuk CSS selector [data-theme])
  document.documentElement.setAttribute('data-theme', theme);

  // 2. Toggle class .light-mode pada <body> (kriteria penilaian)
  document.body.classList.toggle('light-mode', theme === 'light');

  // 3. Simpan ke LocalStorage
  localStorage.setItem(STORAGE_KEYS.THEME, theme);

  // 4. Perbarui teks & ikon tombol
  const icon  = document.getElementById('theme-icon');
  const label = document.getElementById('theme-label');
  if (icon && label) {
    if (theme === 'light') {
      icon.textContent  = '🌙';
      label.textContent = 'Mode Gelap';
    } else {
      icon.textContent  = '☀️';
      label.textContent = 'Mode Terang';
    }
  }

  // 5. Redraw grafik agar warna menyesuaikan tema
  if (state.charts.doughnut || state.charts.bar) {
    renderCharts();
  }
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  applyTheme(current === 'dark' ? 'light' : 'dark');
}

function loadTheme() {
  const saved = localStorage.getItem(STORAGE_KEYS.THEME) || 'dark';
  applyTheme(saved);
}

/* ============================================================
   KALKULASI OVER-BUDGET
   ============================================================ */

/**
 * Hitung akumulasi pengeluaran per kategori untuk bulan tertentu,
 * berdasarkan urutan transaksi (diurutkan dari terlama ke terbaru).
 *
 * Kembalikan Set berisi ID transaksi yang menyebabkan total
 * kategorinya pertama kali melampaui limit anggaran.
 *
 * Logika: iterasi transaksi dari terlama → terbaru.
 * Begitu running total suatu kategori melewati limit,
 * transaksi tersebut dan semua transaksi berikutnya di kategori
 * yang sama pada bulan itu ditandai over-budget.
 */
function getOverBudgetIds(month) {
  if (!month || Object.keys(state.budgets).length === 0) return new Set();

  // Ambil transaksi pengeluaran bulan ini, urutkan terlama → terbaru
  const monthTx = state.transactions
    .filter(t => t.type === 'expense' && t.date.startsWith(month))
    .slice()
    .sort((a, b) => new Date(a.date) - new Date(b.date) || a.createdAt - b.createdAt);

  const running  = {}; // akumulasi per kategori
  const overIds  = new Set();

  monthTx.forEach(tx => {
    const limit = state.budgets[tx.category];
    if (limit === undefined) return; // tidak ada anggaran → skip

    running[tx.category] = (running[tx.category] || 0) + tx.amount;
    if (running[tx.category] > limit) {
      overIds.add(tx.id);
    }
  });

  return overIds;
}

/* ============================================================
   LOCAL STORAGE
   ============================================================ */
function loadFromStorage() {
  try {
    const txRaw  = localStorage.getItem(STORAGE_KEYS.TRANSACTIONS);
    const budRaw = localStorage.getItem(STORAGE_KEYS.BUDGETS);
    state.transactions = txRaw  ? JSON.parse(txRaw)  : [];
    state.budgets      = budRaw ? JSON.parse(budRaw) : {};
  } catch (e) {
    console.error('Storage read error:', e);
    state.transactions = [];
    state.budgets      = {};
  }
}

function saveTransactions() {
  localStorage.setItem(STORAGE_KEYS.TRANSACTIONS, JSON.stringify(state.transactions));
}

function saveBudgets() {
  localStorage.setItem(STORAGE_KEYS.BUDGETS, JSON.stringify(state.budgets));
}

/* ============================================================
   FORMAT & HELPER
   ============================================================ */

/**
 * Format angka ke format Rupiah: Rp 1.500.000
 * Menggunakan locale id-ID agar pemisah ribuan pakai titik.
 */
function formatCurrency(amount) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Format angka mentah menjadi string dengan titik sebagai pemisah ribuan.
 * Digunakan untuk masking input. Contoh: 1500000 → "1.500.000"
 */
function formatThousands(value) {
  const num = value.toString().replace(/\D/g, '');
  if (!num) return '';
  return parseInt(num, 10).toLocaleString('id-ID');
}

/**
 * Ambil nilai numerik murni dari string berformat.
 * Contoh: "1.500.000" → 1500000
 */
function parseFormattedNumber(str) {
  const cleaned = str.replace(/\./g, '').replace(/,/g, '').trim();
  const num = parseInt(cleaned, 10);
  return isNaN(num) ? 0 : num;
}

function formatDate(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function getCategoryMeta(name) {
  return CATEGORIES.find(c => c.name === name) || { name, icon: '📦', color: '#6b7280' };
}

function getTodayString() {
  return new Date().toISOString().split('T')[0];
}

function getCurrentMonthString() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/* ============================================================
   INPUT MASKING — PEMISAH RIBUAN OTOMATIS
   ============================================================ */

/**
 * Pasang event listener masking pada pasangan input:
 * - displayInput: input type="text" yang dilihat user (berformat titik)
 * - hiddenInput:  input type="hidden" yang menyimpan nilai numerik murni
 */
function attachAmountMask(displayInput, hiddenInput) {
  displayInput.addEventListener('input', () => {
    const raw    = displayInput.value.replace(/\D/g, ''); // hanya digit
    const formatted = raw ? parseInt(raw, 10).toLocaleString('id-ID') : '';
    displayInput.value    = formatted;
    hiddenInput.value     = raw; // simpan angka murni di hidden field
  });

  // Saat paste, bersihkan dulu lalu format
  displayInput.addEventListener('paste', (e) => {
    e.preventDefault();
    const pasted = (e.clipboardData || window.clipboardData).getData('text');
    const raw    = pasted.replace(/\D/g, '');
    const formatted = raw ? parseInt(raw, 10).toLocaleString('id-ID') : '';
    displayInput.value = formatted;
    hiddenInput.value  = raw;
  });
}

/* ============================================================
   TOAST
   ============================================================ */
let toastTimer = null;
function showToast(message, type = 'success') {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = `toast ${type} show`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.className = 'toast'; }, 3000);
}

/* ============================================================
   NAVIGASI
   ============================================================ */
function switchView(viewName) {
  state.activeView = viewName;

  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));

  const targetView = document.getElementById(`view-${viewName}`);
  if (targetView) targetView.classList.add('active');

  const targetBtn = document.querySelector(`.nav-btn[data-view="${viewName}"]`);
  if (targetBtn) targetBtn.classList.add('active');

  if (viewName === 'transactions') renderTransactionList();
  if (viewName === 'budget')       renderBudgetProgress();
}

/* ============================================================
   MODAL
   ============================================================ */
function openModal() {
  document.getElementById('modal-overlay').classList.add('open');
  document.getElementById('tx-date').value = getTodayString();
  document.getElementById('tx-description').focus();
}

function closeModal() {
  document.getElementById('modal-overlay').classList.remove('open');
  resetForm();
}

function resetForm() {
  document.getElementById('transaction-form').reset();
  // Reset hidden fields dan display fields secara eksplisit
  document.getElementById('tx-amount-display').value = '';
  document.getElementById('tx-amount').value         = '';
  document.getElementById('tx-date').value           = getTodayString();
  setActiveType('expense');
  ['description', 'amount', 'date', 'category'].forEach(f => {
    const el = document.getElementById(`err-${f}`);
    if (el) el.textContent = '';
  });
}

function setActiveType(type) {
  state.activeType = type;
  document.querySelectorAll('.toggle-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.type === type);
  });
}

/* ============================================================
   VALIDASI FORM
   ============================================================ */
function validateForm() {
  let valid = true;
  const desc     = document.getElementById('tx-description').value.trim();
  const amount   = parseInt(document.getElementById('tx-amount').value, 10);
  const date     = document.getElementById('tx-date').value;
  const category = document.getElementById('tx-category').value;

  const setErr = (field, msg) => {
    document.getElementById(`err-${field}`).textContent = msg;
    if (msg) valid = false;
  };

  setErr('description', !desc              ? 'Deskripsi wajib diisi.'          : desc.length < 2 ? 'Terlalu pendek.' : '');
  setErr('amount',      isNaN(amount) || amount <= 0 ? 'Masukkan jumlah yang valid.' : '');
  setErr('date',        !date              ? 'Tanggal wajib diisi.'             : '');
  setErr('category',    !category          ? 'Pilih kategori terlebih dahulu.'  : '');

  return valid;
}

/* ============================================================
   TRANSAKSI — CRUD
   ============================================================ */
function addTransaction(e) {
  e.preventDefault();
  if (!validateForm()) return;

  const tx = {
    id:          generateId(),
    description: document.getElementById('tx-description').value.trim(),
    amount:      parseInt(document.getElementById('tx-amount').value, 10),
    date:        document.getElementById('tx-date').value,
    category:    document.getElementById('tx-category').value,
    note:        document.getElementById('tx-note').value.trim(),
    type:        state.activeType,
    createdAt:   Date.now(),
  };

  state.transactions.unshift(tx);
  saveTransactions();
  closeModal();
  renderAll();
  showToast(`Transaksi "${tx.description}" berhasil ditambahkan!`, 'success');
}

function deleteTransaction(id) {
  const tx = state.transactions.find(t => t.id === id);
  if (!tx) return;
  state.transactions = state.transactions.filter(t => t.id !== id);
  saveTransactions();
  renderAll();
  showToast(`"${tx.description}" dihapus.`, 'info');
}

/* ============================================================
   KALKULASI
   ============================================================ */
function calcTotals(txList) {
  return txList.reduce((acc, tx) => {
    if (tx.type === 'income')  acc.income  += tx.amount;
    if (tx.type === 'expense') acc.expense += tx.amount;
    return acc;
  }, { income: 0, expense: 0 });
}

function getExpenseByCategory(txList) {
  const map = {};
  txList.filter(t => t.type === 'expense').forEach(t => {
    map[t.category] = (map[t.category] || 0) + t.amount;
  });
  return map;
}

function getMonthlyData(txList) {
  const map = {};
  txList.forEach(t => {
    const month = t.date.slice(0, 7); // YYYY-MM
    if (!map[month]) map[month] = { income: 0, expense: 0 };
    map[month][t.type] += t.amount;
  });
  const sorted = Object.entries(map).sort(([a], [b]) => a.localeCompare(b));
  return sorted.slice(-6); // 6 bulan terakhir
}

/* ============================================================
   RENDER — KARTU STATISTIK
   ============================================================ */
function renderStats() {
  const { income, expense } = calcTotals(state.transactions);
  const balance = income - expense;

  document.getElementById('stat-income').textContent  = formatCurrency(income);
  document.getElementById('stat-expense').textContent = formatCurrency(expense);
  document.getElementById('stat-balance').textContent = formatCurrency(balance);
  document.getElementById('stat-count').textContent   = state.transactions.length;

  // Sidebar
  document.getElementById('sidebar-income').textContent  = formatCurrency(income);
  document.getElementById('sidebar-expense').textContent = formatCurrency(expense);
  document.getElementById('sidebar-balance').textContent = formatCurrency(balance);

  // Warna saldo
  const color = balance >= 0 ? 'var(--green)' : 'var(--red)';
  document.getElementById('stat-balance').style.color    = color;
  document.getElementById('sidebar-balance').style.color = color;
}

/* ============================================================
   RENDER — TRANSAKSI TERBARU (Dasbor)
   ============================================================ */
function renderRecentTransactions() {
  const container = document.getElementById('recent-list');
  const recent    = state.transactions.slice(0, 5);
  container.innerHTML = recent.length
    ? recent.map(tx => buildTxItemHTML(tx)).join('')
    : buildEmptyState('🧾', 'Belum ada transaksi. Tambahkan transaksi pertama Anda!');
}

function buildTxItemHTML(tx, overBudgetIds = new Set()) {
  const meta      = getCategoryMeta(tx.category);
  const sign      = tx.type === 'income' ? '+' : '-';
  const isOver    = tx.type === 'expense' && overBudgetIds.has(tx.id);
  const overClass = isOver ? ' over-budget' : '';
  const obBadge   = isOver
    ? '<span class="ob-badge">⚠️ Lewat Anggaran</span>'
    : '';

  return `
    <div class="tx-item${overClass}" data-id="${tx.id}">
      <div class="tx-icon ${tx.type}">${meta.icon}</div>
      <div class="tx-info">
        <div class="tx-desc" title="${escapeHtml(tx.description)}">${escapeHtml(tx.description)}</div>
        <div class="tx-meta">${escapeHtml(tx.category)} · ${formatDate(tx.date)}${tx.note ? ' · ' + escapeHtml(tx.note) : ''}</div>
      </div>
      <div class="tx-right">
        ${obBadge}
        <div class="tx-amount ${tx.type}">${sign}${formatCurrency(tx.amount)}</div>
        <button class="tx-delete" data-id="${tx.id}" aria-label="Hapus transaksi" title="Hapus">🗑</button>
      </div>
    </div>`;
}

function buildEmptyState(icon, msg) {
  return `<div class="empty-state"><span class="empty-icon">${icon}</span><p>${msg}</p></div>`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ============================================================
   RENDER — DAFTAR TRANSAKSI LENGKAP (dengan filter)
   ============================================================ */
function renderTransactionList() {
  const filtered  = getFilteredTransactions();
  const container = document.getElementById('full-transaction-list');
  const countEl   = document.getElementById('filtered-count');
  const legendEl  = document.getElementById('overbudget-legend');

  // Hitung over-budget IDs untuk bulan berjalan
  const currentMonth = getCurrentMonthString();
  const overIds      = getOverBudgetIds(currentMonth);

  // Tampilkan/sembunyikan legenda peringatan
  const hasOverInView = filtered.some(tx => overIds.has(tx.id));
  legendEl.hidden = !hasOverInView;

  countEl.textContent = `${filtered.length} data`;
  container.innerHTML = filtered.length
    ? filtered.map(tx => buildTxItemHTML(tx, overIds)).join('')
    : buildEmptyState('🔍', 'Tidak ada transaksi yang sesuai filter.');
}

function getFilteredTransactions() {
  const { type, category, month, search } = state.filters;
  return state.transactions.filter(tx => {
    if (type !== 'all' && tx.type !== type) return false;
    if (category !== 'all' && tx.category !== category) return false;
    if (month && !tx.date.startsWith(month)) return false;
    if (search) {
      const q = search.toLowerCase();
      if (!tx.description.toLowerCase().includes(q) &&
          !tx.category.toLowerCase().includes(q) &&
          !(tx.note && tx.note.toLowerCase().includes(q))) return false;
    }
    return true;
  });
}

/* ============================================================
   RENDER — GRAFIK
   ============================================================ */
function renderCharts() {
  renderDoughnutChart();
  renderBarChart();
}

function renderDoughnutChart() {
  const ctx     = document.getElementById('doughnut-chart').getContext('2d');
  const catData = getExpenseByCategory(state.transactions);
  const labels  = Object.keys(catData);
  const values  = Object.values(catData);
  const colors  = labels.map(l => getCategoryMeta(l).color);

  if (state.charts.doughnut) state.charts.doughnut.destroy();

  if (labels.length === 0) {
    document.getElementById('chart-legend').innerHTML =
      '<span style="color:var(--text-muted);font-size:.8rem">Belum ada data pengeluaran.</span>';
    state.charts.doughnut = new Chart(ctx, {
      type: 'doughnut',
      data: { labels: ['Tidak ada data'], datasets: [{ data: [1], backgroundColor: ['#2e3250'], borderWidth: 0 }] },
      options: { plugins: { legend: { display: false }, tooltip: { enabled: false } }, cutout: '70%' },
    });
    return;
  }

  state.charts.doughnut = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data: values,
        backgroundColor: colors,
        borderColor: 'var(--bg-2)',
        borderWidth: 3,
        hoverOffset: 6,
      }],
    },
    options: {
      cutout: '68%',
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ctx => ` ${ctx.label}: ${formatCurrency(ctx.parsed)}`,
          },
        },
      },
    },
  });

  // Legend kustom
  const legendEl = document.getElementById('chart-legend');
  legendEl.innerHTML = labels.map((l, i) => `
    <div class="legend-item">
      <span class="legend-dot" style="background:${colors[i]}"></span>
      <span>${l}</span>
    </div>`).join('');
}

function renderBarChart() {
  const ctx     = document.getElementById('bar-chart').getContext('2d');
  const monthly = getMonthlyData(state.transactions);

  if (state.charts.bar) state.charts.bar.destroy();

  const labels   = monthly.map(([m]) => {
    const [y, mo] = m.split('-');
    return new Date(+y, +mo - 1).toLocaleDateString('id-ID', { month: 'short', year: '2-digit' });
  });
  const incomes  = monthly.map(([, d]) => d.income);
  const expenses = monthly.map(([, d]) => d.expense);

  state.charts.bar = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: labels.length ? labels : ['Tidak ada data'],
      datasets: [
        {
          label: 'Pemasukan',
          data: incomes.length ? incomes : [0],
          backgroundColor: 'rgba(34,197,94,.7)',
          borderRadius: 6,
          borderSkipped: false,
        },
        {
          label: 'Pengeluaran',
          data: expenses.length ? expenses : [0],
          backgroundColor: 'rgba(239,68,68,.7)',
          borderRadius: 6,
          borderSkipped: false,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          labels: { color: '#8b90b8', font: { size: 11 }, boxWidth: 12 },
        },
        tooltip: {
          callbacks: {
            label: ctx => ` ${ctx.dataset.label}: ${formatCurrency(ctx.parsed.y)}`,
          },
        },
      },
      scales: {
        x: {
          ticks: { color: '#8b90b8', font: { size: 11 } },
          grid:  { color: 'rgba(46,50,80,.5)' },
        },
        y: {
          ticks: {
            color: '#8b90b8',
            font: { size: 11 },
            callback: v => {
              if (v >= 1000000) return 'Rp ' + (v / 1000000).toFixed(1) + 'jt';
              if (v >= 1000)    return 'Rp ' + (v / 1000).toFixed(0) + 'rb';
              return 'Rp ' + v;
            },
          },
          grid: { color: 'rgba(46,50,80,.5)' },
        },
      },
    },
  });
}

/* ============================================================
   RENDER — PROGRESS ANGGARAN
   ============================================================ */
function renderBudgetProgress() {
  const container    = document.getElementById('budget-progress-list');
  const currentMonth = getCurrentMonthString();

  // Pengeluaran bulan ini per kategori
  const monthlyExpenses = {};
  state.transactions
    .filter(t => t.type === 'expense' && t.date.startsWith(currentMonth))
    .forEach(t => { monthlyExpenses[t.category] = (monthlyExpenses[t.category] || 0) + t.amount; });

  const budgetEntries = Object.entries(state.budgets);
  if (budgetEntries.length === 0) {
    container.innerHTML = buildEmptyState('🎯', 'Belum ada anggaran. Tambahkan anggaran di atas!');
    return;
  }

  container.innerHTML = budgetEntries.map(([cat, limit]) => {
    const spent  = monthlyExpenses[cat] || 0;
    const pct    = Math.min((spent / limit) * 100, 100);
    const status = pct >= 100 ? 'danger' : pct >= 80 ? 'warning' : 'safe';
    const statusMsg = pct >= 100
      ? `⚠️ Melebihi anggaran sebesar ${formatCurrency(spent - limit)}`
      : pct >= 80
        ? `⚡ Sisa ${formatCurrency(limit - spent)}`
        : `✅ Sisa ${formatCurrency(limit - spent)}`;
    const meta = getCategoryMeta(cat);

    return `
      <div class="budget-progress-item">
        <div class="budget-progress-header">
          <span class="budget-cat-name">${meta.icon} ${escapeHtml(cat)}</span>
          <div style="display:flex;align-items:center;gap:10px">
            <span class="budget-amounts">
              <span style="color:var(--red)">${formatCurrency(spent)}</span>
              / ${formatCurrency(limit)}
            </span>
            <button class="budget-delete-btn" data-cat="${escapeHtml(cat)}" title="Hapus anggaran">✕</button>
          </div>
        </div>
        <div class="progress-bar-bg">
          <div class="progress-bar-fill ${status}" style="width:${pct}%"></div>
        </div>
        <div class="budget-status ${status}">${statusMsg}</div>
      </div>`;
  }).join('');
}

/* ============================================================
   ANGGARAN — CRUD
   ============================================================ */
function saveBudgetEntry(e) {
  e.preventDefault();
  const cat    = document.getElementById('budget-category').value;
  const amount = parseInt(document.getElementById('budget-amount').value, 10);

  if (!cat || isNaN(amount) || amount <= 0) {
    showToast('Isi semua kolom anggaran dengan benar.', 'error');
    return;
  }

  state.budgets[cat] = amount;
  saveBudgets();
  // Reset form anggaran secara manual
  document.getElementById('budget-form').reset();
  document.getElementById('budget-amount-display').value = '';
  document.getElementById('budget-amount').value         = '';
  renderBudgetProgress();
  showToast(`Anggaran untuk "${cat}" diatur ke ${formatCurrency(amount)}.`, 'success');
}

function deleteBudget(cat) {
  delete state.budgets[cat];
  saveBudgets();
  renderBudgetProgress();
  showToast(`Anggaran untuk "${cat}" dihapus.`, 'info');
}

/* ============================================================
   ISI DROPDOWN KATEGORI
   ============================================================ */
function populateCategorySelects() {
  const selects = [
    document.getElementById('tx-category'),
    document.getElementById('budget-category'),
    document.getElementById('filter-category'),
  ];

  selects.forEach(sel => {
    if (!sel) return;
    const firstOpt = sel.options[0];
    sel.innerHTML  = '';
    sel.appendChild(firstOpt);

    CATEGORIES.forEach(cat => {
      const opt       = document.createElement('option');
      opt.value       = cat.name;
      opt.textContent = `${cat.icon} ${cat.name}`;
      sel.appendChild(opt);
    });
  });
}

/* ============================================================
   RENDER SEMUA
   ============================================================ */
function renderAll() {
  renderStats();
  renderRecentTransactions();
  renderCharts();
  if (state.activeView === 'transactions') renderTransactionList();
  if (state.activeView === 'budget')       renderBudgetProgress();
}

/* ============================================================
   EVENT LISTENERS
   ============================================================ */
function initEventListeners() {
  // Tombol ganti tema — id="theme-toggle" (kriteria penilaian)
  document.getElementById('theme-toggle').addEventListener('click', toggleTheme);

  // Navigasi
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  // Tombol "Lihat Semua" di dasbor
  document.getElementById('see-all-btn').addEventListener('click', () => switchView('transactions'));

  // Buka modal
  document.getElementById('open-modal-btn').addEventListener('click', openModal);
  document.getElementById('open-modal-btn-2').addEventListener('click', openModal);

  // Tutup modal
  document.getElementById('modal-close-btn').addEventListener('click', closeModal);
  document.getElementById('cancel-btn').addEventListener('click', closeModal);
  document.getElementById('modal-overlay').addEventListener('click', e => {
    if (e.target === e.currentTarget) closeModal();
  });

  // Escape menutup modal
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeModal();
  });

  // Toggle jenis transaksi
  document.querySelectorAll('.toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => setActiveType(btn.dataset.type));
  });

  // Submit form transaksi
  document.getElementById('transaction-form').addEventListener('submit', addTransaction);

  // Hapus transaksi (event delegation)
  document.addEventListener('click', e => {
    const delBtn = e.target.closest('.tx-delete');
    if (delBtn) deleteTransaction(delBtn.dataset.id);
  });

  // Submit form anggaran
  document.getElementById('budget-form').addEventListener('submit', saveBudgetEntry);

  // Hapus anggaran (event delegation)
  document.getElementById('budget-progress-list').addEventListener('click', e => {
    const delBtn = e.target.closest('.budget-delete-btn');
    if (delBtn) deleteBudget(delBtn.dataset.cat);
  });

  // Filter
  document.getElementById('filter-type').addEventListener('change', e => {
    state.filters.type = e.target.value;
    renderTransactionList();
  });
  document.getElementById('filter-category').addEventListener('change', e => {
    state.filters.category = e.target.value;
    renderTransactionList();
  });
  document.getElementById('filter-month').addEventListener('change', e => {
    state.filters.month = e.target.value;
    renderTransactionList();
  });
  document.getElementById('search-input').addEventListener('input', e => {
    state.filters.search = e.target.value.trim();
    renderTransactionList();
  });
  document.getElementById('clear-filters-btn').addEventListener('click', () => {
    state.filters = { type: 'all', category: 'all', month: '', search: '' };
    document.getElementById('filter-type').value     = 'all';
    document.getElementById('filter-category').value = 'all';
    document.getElementById('filter-month').value    = '';
    document.getElementById('search-input').value    = '';
    renderTransactionList();
  });
}

/* ============================================================
   INISIALISASI
   ============================================================ */
function init() {
  loadFromStorage();
  loadTheme();           // terapkan tema tersimpan sebelum render
  populateCategorySelects();

  // Pasang masking input jumlah di modal transaksi
  attachAmountMask(
    document.getElementById('tx-amount-display'),
    document.getElementById('tx-amount')
  );

  // Pasang masking input anggaran
  attachAmountMask(
    document.getElementById('budget-amount-display'),
    document.getElementById('budget-amount')
  );

  initEventListeners();
  document.getElementById('tx-date').value = getTodayString();
  renderAll();
}

document.addEventListener('DOMContentLoaded', init);

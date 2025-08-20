(() => {
    'use strict';

    // ---------- Utilities ----------
    const $ = (sel, scope = document) => scope.querySelector(sel);
    const $$ = (sel, scope = document) => Array.from(scope.querySelectorAll(sel));
    const formatCurrency = (num) => new Intl.NumberFormat(undefined, { style: 'currency', currency: guessCurrency() }).format(num || 0);
    const parseNumber = (val) => {
        const n = Number.parseFloat(val);
        return Number.isFinite(n) ? n : 0;
    };
    const todayISO = () => new Date().toISOString().slice(0, 10);
    const thisMonthRange = () => {
        const now = new Date();
        const start = new Date(now.getFullYear(), now.getMonth(), 1);
        const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
        return [start, end];
    };
    const toISODate = (d) => new Date(d).toISOString().slice(0, 10);
    const guessCurrency = () => {
        try {
            const region = Intl.DateTimeFormat().resolvedOptions().locale.split('-')[1];
            const mapping = { US: 'USD', GB: 'GBP', CA: 'CAD', AU: 'AUD', IN: 'INR', DE: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR' };
            return mapping[region] || 'USD';
        } catch { return 'USD'; }
    };

    // ---------- Storage ----------
    const STORAGE_KEY = 'expense-tracker:v1:expenses';
    const loadExpenses = () => {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch { return []; }
    };
    const saveExpenses = (items) => localStorage.setItem(STORAGE_KEY, JSON.stringify(items));

    // ---------- State ----------
    const state = {
        expenses: loadExpenses(),
        filters: { q: '', category: '', from: '', to: '', sortBy: 'date_desc' },
        editingId: null,
        chart: null
    };

    // ---------- Elements ----------
    const form = $('#expenseForm');
    const formError = $('#formError');
    const idInput = $('#expenseId');
    const descriptionInput = $('#description');
    const amountInput = $('#amount');
    const categoryInput = $('#category');
    const dateInput = $('#date');
    const submitBtn = $('#submitBtn');
    const resetBtn = $('#resetBtn');

    const searchInput = $('#search');
    const filterCategory = $('#filterCategory');
    const fromDate = $('#fromDate');
    const toDate = $('#toDate');
    const sortBy = $('#sortBy');
    const clearFiltersBtn = $('#clearFiltersBtn');
    const exportBtn = $('#exportBtn');
    const importInput = $('#importInput');

    const tbody = $('#expenseTbody');
    const emptyState = $('#emptyState');
    const visibleCount = $('#visibleCount');
    const totalSpent = $('#totalSpent');
    const totalThisMonth = $('#totalThisMonth');
    const chartCanvas = $('#categoryChart');

    // ---------- Initialization ----------
    dateInput.value = todayISO();
    searchInput.value = '';

    function validateForm() {
        formError.textContent = '';
        const description = descriptionInput.value.trim();
        const amount = parseNumber(amountInput.value);
        const category = categoryInput.value;
        const date = dateInput.value;

        if (!description) return setError('Please enter a description.');
        if (!(amount > 0)) return setError('Please enter a valid amount greater than 0.');
        if (!category) return setError('Please select a category.');
        if (!date) return setError('Please select a date.');
        return { description, amount: Number(amount.toFixed(2)), category, date };
    }

    function setError(msg) {
        formError.textContent = msg;
        return null;
    }

    function resetForm() {
        idInput.value = '';
        descriptionInput.value = '';
        amountInput.value = '';
        categoryInput.value = '';
        dateInput.value = todayISO();
        submitBtn.textContent = 'Add Expense';
        state.editingId = null;
        formError.textContent = '';
        descriptionInput.focus();
    }

    function upsertExpense(e) {
        e.preventDefault();
        const payload = validateForm();
        if (!payload) return;

        if (state.editingId) {
            const idx = state.expenses.findIndex(x => x.id === state.editingId);
            if (idx !== -1) state.expenses[idx] = { ...state.expenses[idx], ...payload };
        } else {
            state.expenses.unshift({ id: crypto.randomUUID(), ...payload, createdAt: Date.now() });
        }
        saveExpenses(state.expenses);
        resetForm();
        render();
    }

    function onEdit(id) {
        const item = state.expenses.find(x => x.id === id);
        if (!item) return;
        state.editingId = id;
        idInput.value = id;
        descriptionInput.value = item.description;
        amountInput.value = item.amount;
        categoryInput.value = item.category;
        dateInput.value = item.date;
        submitBtn.textContent = 'Update Expense';
        descriptionInput.focus();
    }

    function onDelete(id) {
        state.expenses = state.expenses.filter(x => x.id !== id);
        saveExpenses(state.expenses);
        render();
    }

    function applyFilters(expenses) {
        let list = [...expenses];
        const { q, category, from, to, sortBy } = state.filters;
        if (q) list = list.filter(x => x.description.toLowerCase().includes(q.toLowerCase()));
        if (category) list = list.filter(x => x.category === category);
        if (from) list = list.filter(x => x.date >= from);
        if (to) list = list.filter(x => x.date <= to);

        const by = {
            'date_desc': (a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt,
            'date_asc': (a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt,
            'amount_desc': (a, b) => b.amount - a.amount,
            'amount_asc': (a, b) => a.amount - b.amount,
            'desc_asc': (a, b) => a.description.localeCompare(b.description),
            'desc_desc': (a, b) => b.description.localeCompare(a.description)
        }[sortBy] || ((a, b) => b.createdAt - a.createdAt);
        list.sort(by);
        return list;
    }

    function renderTable(list) {
        tbody.innerHTML = '';
        if (list.length === 0) {
            emptyState.hidden = false;
            visibleCount.textContent = '';
            return;
        }
        emptyState.hidden = true;
        visibleCount.textContent = `${list.length} shown`;
        const frag = document.createDocumentFragment();
        for (const item of list) {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${escapeHtml(item.description)}</td>
                <td>${escapeHtml(item.category)}</td>
                <td>${escapeHtml(item.date)}</td>
                <td class="num">${formatCurrency(item.amount)}</td>
                <td>
                    <div class="row-actions">
                        <button class="icon-btn" data-edit="${item.id}">Edit</button>
                        <button class="icon-btn danger" data-delete="${item.id}">Delete</button>
                    </div>
                </td>`;
            frag.appendChild(tr);
        }
        tbody.appendChild(frag);
    }

    function escapeHtml(str) {
        return String(str).replace(/[&<>"]/g, s => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[s]));
    }

    function computeTotals() {
        const total = state.expenses.reduce((sum, x) => sum + x.amount, 0);
        totalSpent.textContent = formatCurrency(total);

        const [start, end] = thisMonthRange();
        const startISO = toISODate(start);
        const endISO = toISODate(end);
        const monthTotal = state.expenses
            .filter(x => x.date >= startISO && x.date <= endISO)
            .reduce((sum, x) => sum + x.amount, 0);
        totalThisMonth.textContent = formatCurrency(monthTotal);
    }

    function renderChart(list) {
        const grouped = list.reduce((acc, x) => {
            acc[x.category] = (acc[x.category] || 0) + x.amount;
            return acc;
        }, {});
        const labels = Object.keys(grouped);
        const data = Object.values(grouped);
        const colors = labels.map((_, i) => `hsl(${(i * 57) % 360} 70% 60%)`);

        if (!state.chart) {
            state.chart = new Chart(chartCanvas.getContext('2d'), {
                type: 'doughnut',
                data: { labels, datasets: [{ data, backgroundColor: colors, borderWidth: 0 }] },
                options: {
                    plugins: {
                        legend: { labels: { color: '#e7edf4' } },
                        tooltip: { callbacks: { label: ctx => `${ctx.label}: ${formatCurrency(ctx.parsed)}` } }
                    }
                }
            });
        } else {
            state.chart.data.labels = labels;
            state.chart.data.datasets[0].data = data;
            state.chart.data.datasets[0].backgroundColor = colors;
            state.chart.update();
        }
    }

    function render() {
        const filtered = applyFilters(state.expenses);
        renderTable(filtered);
        computeTotals();
        renderChart(filtered);
    }

    // ---------- Events ----------
    form.addEventListener('submit', upsertExpense);
    resetBtn.addEventListener('click', resetForm);

    tbody.addEventListener('click', (e) => {
        const editId = e.target.closest('[data-edit]')?.getAttribute('data-edit');
        const delId = e.target.closest('[data-delete]')?.getAttribute('data-delete');
        if (editId) onEdit(editId);
        if (delId) onDelete(delId);
    });

    function bindFilter(el, key) {
        el.addEventListener('input', () => { state.filters[key] = el.value; render(); });
        el.addEventListener('change', () => { state.filters[key] = el.value; render(); });
    }
    bindFilter(searchInput, 'q');
    bindFilter(filterCategory, 'category');
    bindFilter(fromDate, 'from');
    bindFilter(toDate, 'to');
    bindFilter(sortBy, 'sortBy');

    clearFiltersBtn.addEventListener('click', () => {
        searchInput.value = '';
        filterCategory.value = '';
        fromDate.value = '';
        toDate.value = '';
        sortBy.value = 'date_desc';
        state.filters = { q: '', category: '', from: '', to: '', sortBy: 'date_desc' };
        render();
    });

    exportBtn.addEventListener('click', () => {
        const blob = new Blob([JSON.stringify(state.expenses, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `expenses-${todayISO()}.json`;
        document.body.appendChild(a);
        a.click();
        URL.revokeObjectURL(a.href);
        a.remove();
    });

    importInput.addEventListener('change', async () => {
        const file = importInput.files?.[0];
        if (!file) return;
        try {
            const text = await file.text();
            const json = JSON.parse(text);
            if (!Array.isArray(json)) throw new Error('Invalid file');
            const normalized = json.map(x => ({
                id: x.id || crypto.randomUUID(),
                description: String(x.description || '').trim(),
                amount: Number(x.amount) || 0,
                category: String(x.category || 'Other'),
                date: toISODate(x.date || new Date())
            })).filter(x => x.description && x.amount > 0 && x.date);
            state.expenses = normalized.concat(state.expenses);
            saveExpenses(state.expenses);
            render();
        } catch (err) {
            alert('Failed to import: ' + err.message);
        } finally {
            importInput.value = '';
        }
    });

    // ---------- First render ----------
    render();
})();



const formatMoney = amount => amount.toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const budgetTimeZone = 'America/Guatemala';
const budgetCalendar = new Intl.DateTimeFormat('en-CA', {
    timeZone: budgetTimeZone, year: 'numeric', month: '2-digit', day: '2-digit',
});

function localDate(date = new Date()) {
    const parts = budgetCalendar.formatToParts(date);
    const [year, month, day] = ['year', 'month', 'day'].map(type => parts.find(part => part.type === type).value);
    return `${year}-${month}-${day}`;
}

const monthSelector = document.getElementById('monthSelector');
const todayButton = document.getElementById('todayButton');
let calendarMonth = localDate().slice(0, 7);
let currentMonth = calendarMonth;
monthSelector.value = currentMonth;

function chooseMonth(month) {
    monthSelector.value = month;
    changeMonth();
}

function stepMonth(delta) {
    const date = new Date(`${currentMonth}-01T00:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() + delta);
    const month = date.toISOString().slice(0, 7);
    if (monthPattern.test(month) && !month.startsWith('0000-')) chooseMonth(month);
}

function useCurrentMonth() {
    calendarMonth = localDate().slice(0, 7);
    chooseMonth(calendarMonth);
}

function checkCalendar() {
    const month = localDate().slice(0, 7);
    if (calendarMonth === month) return;
    const followingCurrentMonth = currentMonth === calendarMonth;
    calendarMonth = month;
    if (followingCurrentMonth) chooseMonth(calendarMonth);
    else todayButton.hidden = currentMonth === calendarMonth;
}

const defaultSchema = [
    { id: 'cat_debt', title: 'Deudas / Ahorros', color: 'blue', items: [ { id: 'cc_balance', label: 'Saldo Tarjeta de Crédito' }, { id: 'installments', label: 'Cuotas' } ]},
    { id: 'cat_fixed', title: 'Gastos Fijos', color: 'green', items: [ { id: 'university', label: 'Mensualidad Universidad' }, { id: 'house', label: 'Servicios de Casa' }]},
    { id: 'cat_trans', title: 'Transporte', color: 'yellow', items: [ { id: 'gasoline', label: 'Gasolina' }, { id: 'parking', label: 'Parqueo' }]},
    { id: 'cat_life', title: 'Estilo de Vida', color: 'red', items: [ { id: 'work_food', label: 'Comida del Trabajo' }]}
];

const newAccountSchema = [
    { id: 'cat_example_food', title: 'Comida (ejemplo)', color: 'orange', type: 'expense', icon: '🍽️', items: [] },
];

let schema;
let allValues;
let allActuals;
let allIncomes;
let budgetSession = 0;
let localLoadFailed = false;
let bankHistory;

function emptyBudget(categories = defaultSchema) {
    return { schema: structuredClone(categories), values: {}, actuals: {}, incomes: {} };
}

function setBudget(data) {
    closeCategorySheets();
    ({ schema, values: allValues, actuals: allActuals, incomes: allIncomes } = data);
    bankHistory = data.bankHistory;
    changeMonth();
}

function currentBudget() {
    return { schema, values: allValues, actuals: allActuals, incomes: allIncomes, ...(bankHistory ? { bankHistory } : {}) };
}

function loadLocalBudget() {
    const combined = localStorage.getItem('budget_bankWorkspace');
    if (combined) return parseBudget(JSON.parse(combined), defaultSchema);
    const stored = Object.fromEntries(budgetFields.map(key => [key, localStorage.getItem(`budget_${key}`)]));
    return Object.values(stored).some(value => value !== null) ? parseBudget(stored, defaultSchema) : emptyBudget();
}

function monthDate() {
    const today = localDate();
    return today.startsWith(currentMonth) ? today : `${currentMonth}-01`;
}

// ----------- NAVEGACIÓN -----------
const viewTitles = {
    home: 'Resumen', plan: 'Plan del mes', income: 'Ingresos', log: 'Gastos',
};

function switchTab(tabName, el = document.getElementById(`nav-${tabName}`)) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach(v => {
        v.classList.remove('active');
        v.removeAttribute('aria-current');
    });
    document.getElementById(`view-${tabName}`).classList.add('active');
    el?.classList.add('active');
    el?.setAttribute('aria-current', 'page');
    const profile = tabName === 'profile';
    document.getElementById('monthToolbar').hidden = profile;
    const profileButton = document.getElementById('profileButton');
    profileButton.toggleAttribute('aria-current', profile);
    if (profile) {
        profileButton.setAttribute('aria-current', 'page');
        document.getElementById('profileTitle').focus();
    } else {
        document.getElementById('viewTitle').textContent = viewTitles[tabName];
    }

    if(tabName === 'plan') renderPlanTab();
    if(tabName === 'income') {
        document.getElementById('incomeLogDate').value = monthDate();
        renderIncomeHistory();
    }
    if(tabName === 'log') {
        document.getElementById('logDate').value = monthDate();
        renderLogTab();
    }

    updateGlobalHeader();
}

function changeMonth() {
    if (!monthPattern.test(monthSelector.value)) monthSelector.value = currentMonth;
    currentMonth = monthSelector.value;
    todayButton.hidden = currentMonth === calendarMonth;
    document.getElementById('incomeLogDate').value = monthDate();
    document.getElementById('logDate').value = monthDate();
    renderPlanTab();
    renderIncomeHistory();
    renderLogTab();
    updateGlobalHeader();
}

// ----------- DATOS -----------
function getBudgetVal(id) {
    return allValues[currentMonth]?.[id] ?? 0;
}

function getActualsForMonth() {
    return allActuals[currentMonth] ?? [];
}

function getIncomesForMonth() {
    return allIncomes[currentMonth] ?? [];
}

function saveAll() {
    const data = currentBudget();
    if (window.saveBudgetToCloud) {
        window.saveBudgetToCloud(structuredClone(data));
    } else if (!localLoadFailed) {
        if (bankHistory) localStorage.setItem('budget_bankWorkspace', JSON.stringify(data));
        else {
            for (const key of budgetFields) localStorage.setItem(`budget_${key}`, JSON.stringify(data[key]));
            localStorage.removeItem('budget_bankWorkspace');
        }
    }
    updateGlobalHeader();
}

function openExpense(categoryId, itemId) {
    switchTab('log');
    if (categoryId) {
        document.getElementById('logCat').value = categoryId;
        updateLogItems();
        document.getElementById('logItem').value = itemId ?? '';
    }
    document.getElementById('logAmount').focus();
}

function expenseFromCategory() {
    const itemId = detailSubcategory.value;
    categoryDetail.close();
    openExpense(detailCategoryId, itemId);
}

// ----------- PESTAÑA: PLANIFICAR -----------
function renderPlanTab() {
    const container = document.getElementById('appContainer');
    let html = '';
    schema.filter(cat => cat.type !== 'income').forEach(cat => {
        html += `
        <div class="section ${budgetColor(cat.color)}-section">
            <div class="section-header">
                <div style="display: flex; align-items: center;"><span class="dot bg-${budgetColor(cat.color)}"></span> ${escapeHtml(cat.title)}</div>
                <div style="display:flex; align-items:center; gap:5px;">
                    <div id="total-${cat.id}" class="total-amount" style="margin-right: 10px;">Q 0</div>
                    <button class="icon-btn" style="font-size: 1rem;" data-action="editCategory" aria-label="Editar categoría" data-id="${cat.id}">${uiIcon('edit')}</button>
                    <button class="icon-btn" data-action="deleteCategory" aria-label="Eliminar categoría" data-id="${cat.id}">${uiIcon('close')}</button>
                </div>
            </div>
            <div class="grid">`;

        cat.items.forEach(item => {
            const val = getBudgetVal(item.id);
            const sliderMax = Math.max(3000, Math.ceil(val / 1000) * 1000);
            html += `
                <div>
                    <div class="item-label-row">
                        <div class="item-label">${escapeHtml(item.label)}</div>
                        <div style="display:flex; gap: 5px;">
                            <button class="icon-btn" style="width: 24px; height: 24px; font-size: 0.85rem;" data-action="editItem" data-id="${cat.id}" data-item="${item.id}">✏️</button>
                            <button class="icon-btn" style="width: 24px; height: 24px;" data-action="deleteItem" data-id="${cat.id}" data-item="${item.id}">×</button>
                        </div>
                    </div>
                    <div class="slider-row">
                        <input type="range" class="slider" aria-label="${escapeHtml(item.label)}" data-id="${item.id}" min="0" max="${sliderMax}" value="${val}">
                        <div class="input-prefix" style="width: 110px; flex-shrink: 0;">
                            <span>Q</span><input type="number" class="num-input" aria-label="Presupuesto de ${escapeHtml(item.label)}" data-id="${item.id}" min="0" step="0.01" value="${val}">
                        </div>
                    </div>
                </div>`;
        });
        html += `</div>
                <div style="text-align:center; margin-top:20px;">
                    <button class="icon-btn" style="width:auto; height:auto; border:1px solid #444; border-radius:8px; padding:8px 16px; font-size:0.95rem; margin:0 auto;" data-action="addItem" data-id="${cat.id}">+ Agregar subcategoría</button>
                </div>
        </div>`;
    });
    container.innerHTML = html;

    document.getElementById('incomeInput').value = getBudgetVal('income');

    document.getElementById('incomeInput').oninput = e => {
        (allValues[currentMonth] ??= {}).income = numericBudgetValue(e.target.value) ?? 0;
        saveAll();
    };

    document.querySelectorAll('.slider-row').forEach(group => {
        const slider = group.querySelector('.slider');
        const num = group.querySelector('.num-input');
        const id = num.getAttribute('data-id');
        const update = (val) => {
            (allValues[currentMonth] ??= {})[id] = numericBudgetValue(val) ?? 0;
            saveAll();
            updateCategoryTotals();
        };
        slider.addEventListener('input', (e) => { num.value = e.target.value; update(e.target.value); });
        num.addEventListener('input', (e) => {
            slider.value = e.target.value || 0;
            if (parseFloat(e.target.value) > parseFloat(slider.max)) slider.max = Math.ceil(e.target.value / 1000) * 1000;
            update(e.target.value);
        });
    });
    updateCategoryTotals();
}

function updateCategoryTotals() {
    schema.forEach(cat => {
        const catSum = categoryLimit(cat);
        const el = document.getElementById(`total-${cat.id}`);
        if(el) el.innerText = `Q ${formatMoney(catSum)}`;
    });
}

// ----------- PESTAÑA: INGRESOS -----------
function saveActualIncome() {
    const amount = parseFloat(document.getElementById('incomeLogAmount').value);
    const desc = document.getElementById('incomeLogDesc').value;
    const date = document.getElementById('incomeLogDate').value;

    if (!Number.isFinite(amount) || amount <= 0 || !validBudgetDate(date)) return reportBudgetAction("Ingresa un monto mayor que cero y una fecha.", true);

    const catId = document.getElementById('incomeLogCat').value;
    const newInc = { id: `inc_${crypto.randomUUID()}`, amount, desc: desc || 'Ingreso', date, ...(catId && { catId }) };
    recordMovement(allIncomes, newInc);

    document.getElementById('incomeLogAmount').value = '';
    document.getElementById('incomeLogDesc').value = '';
    renderIncomeHistory();
    reportBudgetAction('Ingreso registrado.');
}

function renderIncomeHistory() {
    const container = document.getElementById('incomeHistoryContainer');
    const incomes = getIncomesForMonth();
    const select = document.getElementById('incomeLogCat');
    const selection = select.value;
    select.innerHTML = '<option value="">Sin categoría</option>' + schema.filter(cat => cat.type === 'income')
        .map(cat => `<option value="${cat.id}">${escapeHtml(cat.title)}</option>`).join('');
    select.value = Array.from(select.options).some(option => option.value === selection) ? selection : '';
    if(incomes.length === 0) {
        container.innerHTML = '<div style="color:var(--text-muted); text-align:center; padding: 20px;">No hay ingresos registrados este mes.</div>';
        return;
    }
    let html = '';
    incomes.forEach(inc => {
        html += `
        <div class="log-item-card" style="border-left-color: var(--green)">
            <div class="log-info">
                <div class="log-desc">${escapeHtml(inc.desc)}</div>
                <div class="log-meta">${escapeHtml(schema.find(cat => cat.id === inc.catId)?.items.find(item => item.id === inc.itemId)?.label ?? schema.find(cat => cat.id === inc.catId)?.title ?? 'Ingreso')} · ${escapeHtml(inc.date)}</div>
            </div>
            <div style="display:flex; align-items:center; gap:10px;">
                <div class="log-amount" style="color: var(--green)">+ Q ${formatMoney(inc.amount)}</div>
                <button class="icon-btn" data-action="deleteIncome" data-id="${inc.id}">×</button>
            </div>
        </div>`;
    });
    container.innerHTML = html;
}

function deleteIncome(id) {
    allIncomes[currentMonth] = getIncomesForMonth().filter(i => i.id !== id);
    saveAll();
    renderIncomeHistory();
}

// ----------- PESTAÑA: GASTOS -----------
function renderLogTab() {
    const catSelect = document.getElementById('logCat');
    const selection = catSelect.value;
    catSelect.innerHTML = '<option value="">Selecciona una categoría</option>' + schema.filter(cat => cat.type !== 'income')
        .map(cat => `<option value="${cat.id}">${escapeHtml(cat.title)}</option>`).join('');
    catSelect.value = Array.from(catSelect.options).some(option => option.value === selection) ? selection : '';
    updateLogItems();
    renderLogHistory();
}

function updateLogItems() {
    const catId = document.getElementById('logCat').value;
    const itemSelect = document.getElementById('logItem');
    const cat = schema.find(c => c.id === catId);
    const hasItems = Boolean(cat?.items.length);
    const selection = itemSelect.value;
    itemSelect.disabled = !hasItems;
    itemSelect.required = hasItems;
    const placeholder = hasItems ? 'Selecciona una subcategoría' : 'Sin subcategoría';
    itemSelect.innerHTML = `<option value="">${placeholder}</option>` + itemOptions(cat);
    itemSelect.value = cat?.items.some(item => item.id === selection) ? selection : '';
    const hint = document.getElementById('logItemHint');
    hint.hidden = hasItems;
    hint.textContent = cat ? 'Puedes agregar subcategorías desde Plan.' : 'Selecciona una categoría primero.';
}

function itemOptions(category) {
    return (category?.items ?? []).map(item => `<option value="${item.id}">${escapeHtml(item.label)}</option>`).join('');
}

function saveActualExpense() {
    const amount = parseFloat(document.getElementById('logAmount').value);
    const desc = document.getElementById('logDesc').value;
    const catId = document.getElementById('logCat').value;
    const itemId = document.getElementById('logItem').value;
    const date = document.getElementById('logDate').value;

    const cat = schema.find(c => c.id === catId && c.type !== 'income');
    if (!Number.isFinite(amount) || amount <= 0 || !cat || !validBudgetDate(date)) return reportBudgetAction("Completa el monto, la categoría y la fecha antes de guardar.", true);
    if (cat.items.length && !cat.items.some(item => item.id === itemId)) return reportBudgetAction("Selecciona una subcategoría antes de guardar.", true);
    const newTx = { id: `tx_${crypto.randomUUID()}`, amount, desc: desc || 'Sin título', catId, itemId, date, color: budgetColor(cat.color) };
    recordMovement(allActuals, newTx);
    document.getElementById('logAmount').value = '';
    document.getElementById('logDesc').value = '';
    renderLogHistory();
    reportBudgetAction('Gasto registrado.');
}

function recordMovement(months, movement) {
    const month = movement.date.slice(0, 7);
    (months[month] ??= []).unshift(movement);
    saveAll();
    if (month !== currentMonth) {
        monthSelector.value = month;
        changeMonth();
    }
}

function renderLogHistory() {
    const container = document.getElementById('logHistoryContainer');
    const actuals = getActualsForMonth();
    if(actuals.length === 0) { container.innerHTML = '<div style="color:var(--text-muted); text-align:center; padding: 20px;">No hay gastos registrados este mes.</div>'; return; }
    let html = '';
    actuals.forEach(tx => {
        const cat = schema.find(c => c.id === tx.catId);
        const item = cat ? cat.items.find(i => i.id === tx.itemId) : null;
        const itemLabel = item?.label ?? (tx.itemId ? 'Subcategoría eliminada' : cat?.title ?? 'Categoría eliminada');
        const isWallet = tx.id.startsWith('tx_ap_');
        const moved = isWallet && tx.date.slice(0, 7) !== currentMonth;
        const destination = nextBudgetMonth(currentMonth);
        html += `
        <div class="log-item-card" style="border-left-color: var(--${budgetColor(tx.color)})">
            <div class="log-info">
                <div class="log-desc">${escapeHtml(tx.desc)}</div>
                <div class="log-meta">${escapeHtml(itemLabel)} ${tx.bankRefund ? '· Reembolso' : ''} • ${moved ? 'Compra del ' : ''}${escapeHtml(tx.date)}</div>
                ${isWallet && destination ? `<button type="button" class="log-move-button" data-action="moveWalletExpense" data-id="${tx.id}">Pasar a ${escapeHtml(monthLabel.format(new Date(destination + '-01')))}</button>` : ''}
            </div>
            <div style="display:flex; align-items:center; gap:10px;">
                <div class="log-amount">Q ${formatMoney(tx.amount)}</div>
                ${tx.id.startsWith('tx_ap_') && window.classifyBudgetWalletExpense
                    ? `<button type="button" class="icon-btn" data-action="reviewWalletExpense" data-id="${tx.id}" aria-label="Clasificar gasto de Apple Pay">${uiIcon('edit')}</button>` : ''}
                <button class="icon-btn" data-action="deleteActual" data-id="${tx.id}">×</button>
            </div>
        </div>`;
    });
    container.innerHTML = html;
}

function nextBudgetMonth(month) {
    const date = new Date(month + '-01T00:00:00Z');
    date.setUTCMonth(date.getUTCMonth() + 1);
    const next = date.toISOString().slice(0, 7);
    return monthPattern.test(next) ? next : null;
}

function moveWalletExpense(id) {
    const source = currentMonth;
    const destination = nextBudgetMonth(source);
    const expense = getActualsForMonth().find(entry => entry.id === id && entry.id.startsWith('tx_ap_'));
    if (!destination || !expense || localLoadFailed
        || allActuals[destination]?.some(entry => entry.id === id)) return;

    const label = monthLabel.format(new Date(destination + '-01'));
    if (!confirm(`¿Pasar ${expense.desc} (${money(expense.amount)}) al presupuesto de ${label}?`)) return;
    allActuals[source] = getActualsForMonth().filter(entry => entry.id !== id);
    (allActuals[destination] ??= []).unshift(expense);
    saveAll();
    chooseMonth(destination);
    reportBudgetAction('Gasto trasladado a ' + label + '.');
}

function deleteActual(txId) {
    allActuals[currentMonth] = getActualsForMonth().filter(tx => tx.id !== txId);
    saveAll();
    renderLogHistory();
}

// ----------- COMPARACIÓN Y ENCABEZADO -----------
function renderBudgetPrintReport() {
    const container = document.getElementById('compareContainer');
    const actuals = getActualsForMonth();
    const { limit: totalBudgeted, spent: totalActual, categories } = monthlySummary();
    let html = '';

    schema.filter(cat => cat.type !== 'income').forEach(cat => {
        const { limit: catBudget, amount: catActual } = categories.find(category => category.id === cat.id);
        let itemsHtml = '';
        cat.items.forEach(item => {
            const iBudget = getBudgetVal(item.id);
            const iActual = actuals.filter(tx => tx.catId === cat.id && tx.itemId === item.id).reduce((sum, tx) => sum + tx.amount, 0);
            if(iBudget > 0 || iActual > 0) {
                const iPct = iBudget > 0 ? Math.min((iActual / iBudget) * 100, 100) : 100;
                const isOver = iActual > iBudget;
                itemsHtml += `
                <div class="compare-row">
                    <div class="compare-labels">
                        <span>${escapeHtml(item.label)}</span>
                        <span class="text-muted" style="color: ${isOver ? 'var(--red)' : ''}">Q ${formatMoney(iActual)} / Q ${formatMoney(iBudget)}</span>
                    </div>
                    <div class="compare-bar-bg">
                        <div class="compare-bar-fill bg-${budgetColor(cat.color)} ${isOver ? 'over-budget' : ''}" style="width: ${iPct}%;"></div>
                    </div>
                </div>`;
            }
        });
        if (catBudget > 0 || catActual > 0) {
            html += `
            <div class="cat-compare-card">
                <div class="cat-compare-title"><span class="dot bg-${budgetColor(cat.color)}"></span> ${escapeHtml(cat.title)} <span class="text-muted" style="margin-left:auto; font-size:0.95rem; font-weight:normal;">Q ${formatMoney(catActual)} / Q ${formatMoney(catBudget)}</span></div>
                ${itemsHtml}
            </div>`;
        }
    });
    container.innerHTML = html;

    document.getElementById('overviewText').innerText = `Q ${formatMoney(totalActual)} Real / Q ${formatMoney(totalBudgeted)} Plan`;
    const overPct = totalBudgeted > 0 ? Math.min((totalActual / totalBudgeted) * 100, 100) : 0;
    const bar = document.getElementById('overviewBar');
    bar.style.width = `${overPct}%`;
    bar.className = `compare-bar-fill ${totalActual > totalBudgeted ? 'bg-red' : 'bg-blue'}`;
}

function categoryLimit(category) {
    return allValues[currentMonth]?.[category.id]
        ?? category.items.reduce((total, item) => total + getBudgetVal(item.id), 0);
}

function monthlySummary() {
    const expenses = getActualsForMonth();
    const incomes = getIncomesForMonth();
    const categories = schema.map(category => {
        const isIncome = category.type === 'income';
        return {
            ...category,
            limit: categoryLimit(category),
            amount: (isIncome ? incomes : expenses).filter(entry => entry.catId === category.id)
                .reduce((total, entry) => total + entry.amount, 0),
        };
    });
    return {
        categories,
        income: incomes.reduce((total, entry) => total + entry.amount, 0),
        spent: expenses.reduce((total, entry) => total + entry.amount, 0),
        limit: categories.filter(category => category.type !== 'income').reduce((total, category) => total + category.limit, 0),
    };
}

function updateGlobalHeader() {
    const { income, spent, limit, categories } = monthlySummary();
    const available = Math.round((income - spent) * 100) / 100;
    const [integer, decimals] = formatMoney(Math.abs(available)).split('.');
    const balance = document.getElementById('surplusDisplay');
    balance.innerHTML = `<span class="currency">${available < 0 ? '−Q' : 'Q'}</span><span>${integer}</span><span class="decimals">.${decimals}</span>`;
    balance.setAttribute('aria-label', `Q ${formatMoney(available)} disponibles`);
    balance.classList.toggle('negative', available < 0);
    document.getElementById('summaryIncome').textContent = money(income);
    document.getElementById('summaryExpense').textContent = money(spent);
    document.getElementById('summaryLimit').textContent = money(limit);
    const percent = limit > 0 ? Math.round(spent / limit * 100) : null;
    document.getElementById('budgetPercent').textContent = percent === null ? '—' : `${percent}%`;
    document.getElementById('budgetGaugeLabel').textContent = percent === null ? 'Sin límite definido' : 'utilizado';
    const progress = document.getElementById('homePlanProgress');
    progress.value = Math.min(100, percent ?? 0);
    progress.classList.toggle('over', percent > 100);
    renderCategoryTiles(categories);
    document.getElementById('recentMovements').innerHTML = movementList([
        ...getActualsForMonth().map(entry => ({ ...entry, type: 'expense' })),
        ...getIncomesForMonth().map(entry => ({ ...entry, type: 'income' })),
    ], 5);
    if (categoryDetail.open) renderCategoryDetail();
    document.dispatchEvent(new Event('budget-wallet-updated'));
}

function csvCell(value) {
    if (typeof value === 'number') return String(value);
    const text = String(value);
    const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(text) ? `'${text}` : text;
    return `"${safe.replaceAll('"', '""')}"`;
}

function downloadFile(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportToCSV() {
    const rows = [['Categoría', 'Ítem', 'Tipo', 'Monto (Q)', 'Fecha', 'Descripción']];
    for (const entry of getIncomesForMonth()) {
        rows.push([schema.find(category => category.id === entry.catId)?.title ?? 'Ingresos', 'Ingreso', 'Ingreso real', entry.amount, entry.date, entry.desc]);
    }
    for (const category of schema) {
        if (Object.hasOwn(allValues[currentMonth] ?? {}, category.id)) {
            rows.push([category.title, '', category.type === 'income' ? 'Meta de ingresos' : 'Límite de categoría', categoryLimit(category), '', '']);
        }
        for (const item of category.items) {
            rows.push([category.title, item.label, 'Límite presupuestado', getBudgetVal(item.id), '', '']);
        }
    }
    for (const entry of getActualsForMonth()) {
        const category = schema.find(item => item.id === entry.catId);
        const item = category?.items.find(item => item.id === entry.itemId);
        rows.push([category?.title ?? 'Categoría eliminada', item?.label ?? (entry.itemId ? 'Subcategoría eliminada' : ''), 'Gasto real', entry.amount, entry.date, entry.desc]);
    }
    const csv = rows.map(row => row.map(csvCell).join(',')).join('\r\n');
    downloadFile(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }), `Presupuesto_${currentMonth}.csv`);
}

function exportToPDF() {
    renderBudgetPrintReport();
    document.getElementById('budgetPrintTitle').textContent =
        `Resumen de gastos · ${monthLabel.format(new Date(`${currentMonth}-01`))}`;
    document.body.classList.add('print-budget-report');
    window.print();
}

window.addEventListener('afterprint', () => document.body.classList.remove('print-budget-report'));

// ----------- EDICIÓN DE CATEGORÍAS E ÍTEMS -----------
function addItem(catId) {
    const cat = schema.find(c => c.id === catId);
    const label = prompt("Nombre de la nueva subcategoría:")?.trim();
    if (!cat || !label) return;
    cat.items.push({ id: `item_${crypto.randomUUID()}`, label });
    refreshBudgetViews();
}

function editItem(catId, itemId) {
    const cat = schema.find(c => c.id === catId);
    if(!cat) return;
    const item = cat.items.find(i => i.id === itemId);
    if(!item) return;
    const newLabel = prompt("Editar nombre de la subcategoría:", item.label);
    if (newLabel && newLabel.trim() !== "") {
        item.label = newLabel.trim();
        refreshBudgetViews();
    }
}

function deleteItem(catId, itemId) {
    if(confirm("¿Eliminar esta subcategoría?")) {
        const cat = schema.find(c => c.id === catId);
        cat.items = cat.items.filter(i => i.id !== itemId);
        refreshBudgetViews();
    }
}

function exportBackup() {
    // Keep the serialized field format so an older version can also read the export.
    const snapshot = currentBudget();
    const data = Object.fromEntries(budgetFields.map(key => [
        key, localLoadFailed ? localStorage.getItem(`budget_${key}`) : JSON.stringify(snapshot[key]),
    ]));
    if (snapshot.bankHistory) data.bankHistory = snapshot.bankHistory;
    if (localLoadFailed) {
        const combined = localStorage.getItem('budget_bankWorkspace');
        if (combined) return downloadFile(new Blob([combined], { type: 'application/json' }), 'Presupuesto_Respaldo_' + localDate() + '.json');
    }
    downloadFile(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `Presupuesto_Respaldo_${localDate()}.json`);
}

async function importBackup(event, catalogOnly = false) {
    const input = event.target;
    const file = input.files[0];
    if (!file) return;
    const session = budgetSession;
    try {
        const raw = JSON.parse(await file.text());
        if (session !== budgetSession) return;
        if (catalogOnly) {
            if (localLoadFailed) throw new Error('Usa Importar Datos con un respaldo completo para recuperar el presupuesto local.');
            if (!isBudgetObject(raw) || raw.schema == null || raw.schema === 'null') {
                throw new Error('El respaldo no incluye un catálogo.');
            }
            const { schema: catalog } = parseBudget({ schema: raw.schema }, defaultSchema);
            recoverCatalog(catalog);
        } else {
            const data = parseBudget(raw, defaultSchema);
            if (!confirm('¿Reemplazar los datos de este presupuesto con los del respaldo?')) return;
            setBudget(data);
            localLoadFailed = false;
            if (!cloudConfigured) showLocalBudgetStatus();
            saveAll();
        }
    } catch (error) {
        alert(`No se pudo importar el archivo. ${error.message}`);
    } finally {
        input.value = '';
    }
}

function recoverCatalog(catalog) {
    const categories = new Map(schema.map(category => [category.id, category]));
    const existingItems = new Set(schema.flatMap(category => category.items.map(item => item.id)));
    const newCategories = catalog.filter(category => !categories.has(category.id));
    const recoveredItems = catalog.flatMap(category => category.items.filter(item => !existingItems.has(item.id))
        .map(item => ({ categoryId: category.id, item })));
    if (!newCategories.length && !recoveredItems.length) {
        alert('El respaldo no contiene categorías ni subcategorías adicionales.');
        return;
    }
    if (!confirm(`¿Recuperar ${newCategories.length} categorías y ${recoveredItems.length} subcategorías de este respaldo? Se conservarán los movimientos y límites actuales.`)) return;
    for (const category of newCategories) {
        const restored = { ...category, items: [] };
        schema.push(restored);
        categories.set(restored.id, restored);
    }
    for (const { categoryId, item } of recoveredItems) {
        categories.get(categoryId).items.push(item);
    }
    refreshBudgetViews();
}

function showLocalBudgetStatus() {
    const notice = document.getElementById('localBudgetStatus');
    notice.hidden = false;
    notice.classList.toggle('warning', localLoadFailed);
    notice.textContent = localLoadFailed
        ? 'No se pudo leer el presupuesto de este navegador. La copia original se conserva. Puedes exportarla o importar un respaldo completo desde Plan.'
        : 'Modo local · Los datos de esta vista están en este navegador. Para ver tu cuenta, abre la dirección habitual de tu app con Supabase.';
}

const categoryDetail = document.getElementById('categoryDetail');
const categoryEditor = document.getElementById('categoryEditor');
const categoryForm = document.getElementById('categoryForm');
const detailSearch = document.getElementById('detailSearch');
const detailPeriod = document.getElementById('detailPeriod');
const detailSubcategory = document.getElementById('detailSubcategory');
const categoryName = document.getElementById('categoryName');
const categoryLimitInput = document.getElementById('categoryLimit');
const categoryType = document.getElementById('categoryType');
const chooseCategoryIcon = document.getElementById('chooseCategoryIcon');
const categoryIcons = document.getElementById('categoryIcons');
const colorLabels = ['Azul', 'Verde', 'Amarillo', 'Rojo', 'Morado', 'Naranja'];
const monthLabel = new Intl.DateTimeFormat('es-GT', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const movementDate = new Intl.DateTimeFormat('es-GT', { day: 'numeric', month: 'short', timeZone: 'UTC' });
let detailCategoryId;
let editorCategoryId;
let editorMonth;
let editorIcon;

function uiIcon(name) {
    return `<svg class="icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
}

function money(amount) {
    return `Q ${formatMoney(amount)}`;
}

function categoryBadge(category) {
    return `<span class="category-icon tone-${budgetColor(category?.color)}" aria-hidden="true">${categoryIcon(category)}</span>`;
}

function renderCategoryTiles(categories) {
    document.getElementById('categorySummary').innerHTML = categories.map(category => {
        const percent = category.limit > 0 ? Math.round(category.amount / category.limit * 100) : null;
        const progress = percent === null ? '' : `<progress max="100" value="${Math.min(100, percent)}" class="${percent > 100 && category.type !== 'income' ? 'over' : ''}" aria-label="${percent}% ${category.type === 'income' ? 'de la meta' : 'del presupuesto'}"></progress>`;
        const type = category.type === 'income' ? 'Ingreso' : 'Gasto';
        return `<button type="button" class="category-tile tone-${category.color}" data-action="viewCategory" data-id="${category.id}">
            <span class="tile-top">${categoryBadge(category)}<span class="category-percent">${percent === null ? '' : `${percent}%`}</span></span>
            <strong class="tile-title">${escapeHtml(category.title)}</strong>
            <span class="tile-amount"><span class="visually-hidden">${type}, </span>${money(category.amount)}</span>
            ${progress}
        </button>`;
    }).join('') || '<p class="empty-state">Agrega una categoría para organizar tus movimientos.</p>';
}

function movementList(movements, maxRows = movements.length) {
    if (!movements.length) return '<p class="empty-state">No hay movimientos para mostrar.</p>';
    return movements.slice().sort((first, second) => second.date.localeCompare(first.date))
        .slice(0, maxRows).map(entry => {
            const isIncome = entry.type === 'income';
            const category = schema.find(cat => cat.id === entry.catId);
            const badge = category ? categoryBadge(category)
                : `<span class="category-icon tone-${isIncome ? 'green' : budgetColor(entry.color)}">${uiIcon(isIncome ? 'down' : 'wallet')}</span>`;
            const subcategory = category?.items.find(item => item.id === entry.itemId);
            const label = [category?.title ?? (isIncome ? 'Ingreso' : 'Categoría eliminada'), subcategory?.label]
                .filter(Boolean).join(' · ');
            const date = movementDate.format(new Date(entry.date));
            return `<div class="movement-row">
                ${badge}<div class="movement-text"><strong>${escapeHtml(entry.desc || label)}</strong>
                <small>${escapeHtml(label)} · ${escapeHtml(date)}</small></div>
                <strong class="movement-amount ${isIncome ? 'positive' : ''}">${isIncome ? '+' : '−'}${money(entry.amount)}</strong>
            </div>`;
        }).join('');
}

function openCategoryDetail(id) {
    if (!schema.some(cat => cat.id === id)) return;
    detailCategoryId = id;
    detailSearch.value = '';
    detailPeriod.value = 'month';
    detailSubcategory.value = '';
    renderCategoryDetail();
    categoryDetail.showModal();
}

function renderCategoryDetail() {
    const category = monthlySummary().categories.find(cat => cat.id === detailCategoryId);
    if (!category) {
        categoryDetail.close();
        return;
    }
    const income = category.type === 'income';
    const source = income ? allIncomes : allActuals;
    document.getElementById('detailSubcategories').hidden = income;
    detailSubcategory.hidden = !category.items.length;
    const itemFilter = category.items.some(item => item.id === detailSubcategory.value) ? detailSubcategory.value : '';
    detailSubcategory.innerHTML = '<option value="">Todas las subcategorías</option>' + itemOptions(category);
    detailSubcategory.value = itemFilter;
    const month = monthLabel.format(new Date(`${currentMonth}-01`));
    detailPeriod.options[0].textContent = month;
    const entries = detailPeriod.value === 'all' ? Object.values(source).flat() : source[currentMonth] ?? [];
    const selection = entries.filter(entry => entry.catId === category.id && (!itemFilter || entry.itemId === itemFilter));
    const query = detailSearch.value.trim().toLocaleLowerCase('es-GT');
    const movements = selection.filter(entry => {
        const item = category.items.find(candidate => candidate.id === entry.itemId);
        return `${entry.desc} ${item?.label ?? ''}`.toLocaleLowerCase('es-GT').includes(query);
    }).map(entry => ({ ...entry, type: category.type ?? 'expense' }));
    document.getElementById('detailTitle').textContent = category.title;
    const icon = document.getElementById('detailIcon');
    icon.textContent = categoryIcon(category);
    icon.className = `category-icon tone-${category.color}`;
    document.getElementById('detailEdit').dataset.id = category.id;
    const total = selection.reduce((sum, entry) => sum + entry.amount, 0);
    const limit = itemFilter ? getBudgetVal(itemFilter) : category.limit;
    const percent = limit > 0 ? Math.round(total / limit * 100) : 0;
    document.getElementById('detailMetrics').innerHTML = `
        <div><span>${income ? 'Ingresos' : 'Gastos'} registrados</span><strong>${money(total)}</strong></div>
        ${detailPeriod.value === 'month' ? `<div><span>${income ? 'Meta del mes' : 'Presupuesto del mes'}</span>
            <strong>${limit ? money(limit) : '—'}</strong></div>
        ${limit ? `<progress class="${!income && percent > 100 ? 'over' : ''}" max="100" value="${Math.min(100, percent)}" aria-label="${percent}% del límite"></progress>` : ''}` : ''}
    `;
    document.getElementById('detailMovements').innerHTML = movementList(movements);
}

function openCategoryEditor(id) {
    const category = schema.find(cat => cat.id === id);
    if (id && !category) return;
    editorCategoryId = id;
    editorMonth = currentMonth;
    categoryForm.reset();
    categoryName.value = category?.title ?? '';
    categoryName.setCustomValidity('');
    categoryLimitInput.value = category ? allValues[currentMonth]?.[category.id] ?? '' : '';
    document.getElementById('editorTitle').textContent = category ? 'Editar categoría' : 'Nueva categoría';
    categoryType.disabled = Boolean(category);
    categoryType.querySelector(`[value="${category?.type ?? 'expense'}"]`).checked = true;
    document.getElementById('limitHint').hidden = !category?.items.length;
    const remove = document.getElementById('editorDelete');
    remove.hidden = !category;
    remove.dataset.id = category?.id ?? '';
    categoryForm.querySelector(`[name="color"][value="${budgetColor(category?.color)}"]`).checked = true;
    setEditorIcon(categoryIcon(category));
    updateEditorType();
    categoryEditor.showModal();
}

function setEditorIcon(icon) {
    editorIcon = icon;
    chooseCategoryIcon.textContent = icon;
    categoryIcons.hidden = true;
    chooseCategoryIcon.setAttribute('aria-expanded', 'false');
}

function updateEditorType() {
    const income = categoryType.querySelector(':checked').value === 'income';
    const month = monthLabel.format(new Date(`${editorMonth}-01`));
    document.getElementById('categoryLimitLabel').textContent = `${income ? 'Meta' : 'Presupuesto'} · ${month}`;
}

function saveCategory(event) {
    event.preventDefault();
    const title = categoryName.value.trim();
    if (!title) {
        categoryName.setCustomValidity('Escribe un nombre para la categoría.');
        categoryName.reportValidity();
        return;
    }
    const color = categoryForm.querySelector('[name="color"]:checked').value;
    let category = schema.find(cat => cat.id === editorCategoryId);
    if (!category) {
        category = { id: `cat_${crypto.randomUUID()}`, type: categoryType.querySelector(':checked').value, items: [] };
        schema.push(category);
    }
    Object.assign(category, { title, color, icon: editorIcon });
    const values = (allValues[editorMonth] ??= {});
    if (categoryLimitInput.value === '') delete values[category.id];
    else values[category.id] = Number(categoryLimitInput.value);
    categoryEditor.close();
    refreshBudgetViews();
    reportBudgetAction('Categoría guardada.');
    const trigger = categoryDetail.open ? document.getElementById('detailEdit')
        : document.querySelector(`.category-tile[data-id="${category.id}"]`);
    if (trigger?.getClientRects().length) trigger.focus();
}

function deleteCategory(id) {
    if (!schema.some(cat => cat.id === id) || !confirm('¿Eliminar esta categoría? Los movimientos registrados se conservarán.')) return;
    closeCategorySheets();
    schema = schema.filter(cat => cat.id !== id);
    refreshBudgetViews();
}

function refreshBudgetViews() {
    saveAll();
    renderPlanTab();
    renderIncomeHistory();
    renderLogTab();
}

function closeCategorySheets() {
    if (categoryEditor.open) categoryEditor.close();
    if (categoryDetail.open) categoryDetail.close();
}

document.getElementById('categoryColors').insertAdjacentHTML('beforeend', budgetColors.map((color, i) =>
    `<label class="tone-${color}" title="${colorLabels[i]}"><input type="radio" name="color" value="${color}" aria-label="${colorLabels[i]}"><span></span></label>`
).join(''));
const iconNames = ['Compras', 'Tarjeta', 'Casa', 'Transporte', 'Comida', 'Trabajo', 'Estudios', 'Supermercado',
    'Servicios', 'Viajes', 'Regalos', 'Juegos', 'Tecnología', 'Facturas', 'Salud', 'Dinero'];
categoryIcons.innerHTML = budgetIcons.map((icon, i) =>
    `<button type="button" data-icon="${icon}" aria-label="${iconNames[i]}" title="${iconNames[i]}">${icon}</button>`
).join('');
chooseCategoryIcon.addEventListener('click', () => {
    categoryIcons.hidden = !categoryIcons.hidden;
    chooseCategoryIcon.setAttribute('aria-expanded', String(!categoryIcons.hidden));
});
categoryIcons.addEventListener('click', event => {
    const button = event.target.closest('button[data-icon]');
    if (!button) return;
    setEditorIcon(button.dataset.icon);
    chooseCategoryIcon.focus();
});
categoryType.addEventListener('change', updateEditorType);
categoryName.addEventListener('input', () => categoryName.setCustomValidity(''));
categoryForm.addEventListener('submit', saveCategory);
detailSearch.addEventListener('input', renderCategoryDetail);
detailPeriod.addEventListener('change', renderCategoryDetail);
detailSubcategory.addEventListener('change', renderCategoryDetail);

const setupGuide = document.getElementById('budgetSetupGuide');
let setupKey;
let setupVisible = false;
let walletSetupDone = false;
let actionStatusTimer;

function reportBudgetAction(message, error = false) {
    const status = document.getElementById('budgetActionStatus');
    status.dataset.level = error ? 'error' : 'success';
    status.textContent = message;
    clearTimeout(actionStatusTimer);
    actionStatusTimer = setTimeout(() => { status.textContent = ''; }, error ? 7000 : 4000);
}

function renderSetupGuide() {
    setupGuide.hidden = !setupVisible;
    if (!setupVisible) return;
    const hasCategory = schema.some(cat => cat.type !== 'income' && !['cat_example_food','cat_apple_pay'].includes(cat.id));
    const hasExpense = Object.values(allActuals).some(entries => entries.some(entry => !entry.id.startsWith('tx_ap_')));
    document.getElementById('setupCategoryButton').textContent = hasCategory ? '✓ Crear otra categoría' : 'Crear categoría';
    document.getElementById('setupExpenseButton').textContent = hasExpense ? '✓ Registrar otro gasto' : 'Registrar gasto';
    document.getElementById('setupWalletButton').textContent = walletSetupDone ? '✓ Ver Apple Pay' : 'Configurar Apple Pay';
    document.getElementById('setupWalletStep').hidden = !setupKey;
    document.getElementById('budgetSetupProgress').textContent = hasCategory && hasExpense
        ? 'Ya puedes usar tu presupuesto. Configura Apple Pay si quieres importar tus próximos pagos.'
        : 'Personaliza tu presupuesto y registra un gasto para ver cómo se actualiza el disponible.';
}

function showSetupGuide(visible) {
    setupVisible = visible;
    try {
        if (setupKey) localStorage.setItem(setupKey, visible ? 'shown' : 'hidden');
    } catch {
        // The guide is still usable when browser storage is unavailable.
    }
    if (visible) switchTab('home');
    renderSetupGuide();
    if (visible) document.getElementById('budgetSetupTitle').focus();
}

document.addEventListener('budget-wallet-session', event => {
    const nextKey = event.detail ? `budget-first-steps:${window.budgetSupabaseConfig?.url}:${event.detail}` : '';
    if (setupKey === nextKey) return;
    setupKey = nextKey;
    walletSetupDone = false;
    document.getElementById('budgetActionStatus').textContent = '';
    let saved = null;
    try {
        if (setupKey) saved = localStorage.getItem(setupKey);
    } catch {
        // Compute the initial state from the loaded budget.
    }
    const newBudget = schema.some(cat => cat.id === 'cat_example_food')
        && !Object.values(allActuals).some(entries => entries.length);
    setupVisible = Boolean(setupKey && (saved === 'shown' || (saved !== 'hidden' && newBudget)));
    if (setupVisible && setupKey) {
        try { localStorage.setItem(setupKey, 'shown'); } catch { /* The in-memory state is enough. */ }
    }
    renderSetupGuide();
});
document.addEventListener('budget-wallet-progress', event => {
    walletSetupDone = event.detail;
    renderSetupGuide();
});
document.addEventListener('budget-wallet-updated', renderSetupGuide);

const actions = {
    openExpense, expenseFromCategory, exportBackup,
    showSetupGuide: () => showSetupGuide(true),
    hideSetupGuide: () => showSetupGuide(false),
    setupCategory: () => openCategoryEditor(),
    openWalletSetup: () => window.openBudgetWalletSetup?.(),
    reviewWalletExpense: id => window.openBudgetWalletReview?.(id),
    moveWalletExpense,
    addCategory: () => openCategoryEditor(),
    editCategory: id => openCategoryEditor(id),
    viewCategory: openCategoryDetail,
    closeCategoryDetail: () => categoryDetail.close(),
    closeCategoryEditor: () => categoryEditor.close(),
    showIncome: () => switchTab('income'),
    showExpenses: () => switchTab('log'),
    showPlan: () => switchTab('plan'), saveActualIncome, saveActualExpense, exportToCSV, exportToPDF,
    chooseBackup: () => document.getElementById('importFile').click(),
    chooseCatalog: () => document.getElementById('catalogFile').click(),
    currentMonth: useCurrentMonth,
    previousMonth: () => stepMonth(-1),
    nextMonth: () => stepMonth(1),
    deleteCategory, addItem, editItem, deleteItem, deleteIncome, deleteActual,
};

document.getElementById('budgetApp').addEventListener('click', event => {
    const button = event.target.closest('button[data-action]');
    if (!button || !Object.hasOwn(actions, button.dataset.action)) return;
    actions[button.dataset.action](button.dataset.id, button.dataset.item);
});
document.getElementById('budgetNav').addEventListener('click', event => {
    const button = event.target.closest('button[data-tab]');
    if (button) switchTab(button.dataset.tab, button);
});
document.getElementById('brandHome').addEventListener('click', () => {
    if (!document.getElementById('budgetApp').hidden) switchTab('home');
});
document.getElementById('profileButton').addEventListener('click', () => switchTab('profile'));
document.getElementById('importFile').addEventListener('change', event => importBackup(event));
document.getElementById('catalogFile').addEventListener('change', event => importBackup(event, true));
document.getElementById('logCat').addEventListener('change', updateLogItems);
monthSelector.addEventListener('change', changeMonth);
window.addEventListener('pageshow', event => {
    if (event.persisted) checkCalendar();
    monthSelector.value = currentMonth;
});
document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkCalendar();
});
setInterval(checkCalendar, 60000);
window.addEventListener('load', () => {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js').catch(error => console.warn('No se pudo registrar el service worker.', error));
    }
});

const cloudConfigured = Boolean(window.budgetSupabaseConfig?.url || window.budgetSupabaseConfig?.publishableKey);
try {
    setBudget(cloudConfigured ? emptyBudget() : loadLocalBudget());
} catch {
    setBudget(emptyBudget());
    localLoadFailed = !cloudConfigured;
}

if (!cloudConfigured) {
    showLocalBudgetStatus();
    document.getElementById('budgetApp').hidden = false;
    document.getElementById('budgetDock').hidden = false;
    document.getElementById('budgetNav').hidden = false;
}

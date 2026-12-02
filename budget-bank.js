(() => {
    const byId = id => document.getElementById(id);
    const dialog = byId('bankDialog');
    const editor = byId('bankEditor');
    const list = byId('bankList');
    const fileInput = byId('bankFile');
    const commit = byId('bankCommit');
    const filters = ['bankSearch', 'bankMonth', 'bankAccount', 'bankCurrency', 'bankFilter'].map(byId);
    const labels = { pendiente: 'Pendiente', coincidencia: 'Coincidencia', listo: 'Listo', omitido: 'Omitido', importado: 'Registrado' };
    const actions = { gasto: 'Gasto', ingreso: 'Ingreso', reembolso: 'Reembolso de gasto', omitir: 'Omitir' };
    let page = 0;
    let view = 'groups';
    let selected;
    let busy = false;
    let visibleRows = [];
    const pageSize = 25;

    function notify(message) {
        byId('bankStatus').textContent = message;
    }

    function option(value, text, current = '') {
        return '<option value="' + escapeHtml(value) + '"' + (value === current ? ' selected' : '') + '>' + escapeHtml(text) + '</option>';
    }

    function fillFilter(select, items, label) {
        const current = select.value;
        select.innerHTML = option('', label, current) + items.map(([value, name]) => option(value, name, current)).join('');
    }

    function findResults() {
        if (!bankHistory) return [];
        const existing = bankExistingIndex(allActuals, allIncomes);
        return Object.values(bankHistory.rows)
            .sort((left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id))
            .map(row => ({ row, result: bankEntry(bankHistory, row, schema, existing) }));
    }

    function displayAmount(row) {
        return (row.currency === 'GTQ' ? 'Q ' : 'USD ') + formatMoney(row.amount / 100);
    }

    function searchKey(value) {
        return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    }

    function groupName(row) {
        return bankHistory.merchants[row.merchant]?.name || ('Abonos recurrentes · ' + bankHistory.accounts[row.account]);
    }

    function render() {
        if (!dialog.open) return;
        const results = findResults();
        byId('bankPanel').hidden = !results.length;
        const counts = Object.fromEntries(Object.keys(labels).map(status => [status, 0]));
        for (const { result } of results) counts[result.status]++;
        const ready = counts.listo;
        commit.textContent = ready ? 'Registrar ' + ready + ' movimientos listos' : 'Registrar movimientos listos';
        commit.disabled = busy || !ready;
        byId('bankChoose').disabled = busy;
        if (!results.length) return;
        byId('bankTotals').textContent = results.length + ' movimientos · ' + ready + ' listos · '
            + (counts.pendiente + counts.coincidencia) + ' por revisar · ' + counts.omitido + ' omitidos · ' + counts.importado + ' registrados';
        fillFilter(filters[1], [...new Set(results.map(({ row }) => row.date.slice(0, 7)))].map(month => [month, month]), 'Todos');
        fillFilter(filters[2], Object.entries(bankHistory.accounts), 'Todas');
        const [query, month, account, currency, status] = filters.map(input => input.value);
        const search = searchKey(query.trim());
        visibleRows = results.filter(({ row, result }) => (!onlyGroup || bankGroup(row) === onlyGroup) && (!month || row.date.startsWith(month)) && (!account || row.account === account)
            && (!currency || row.currency === currency) && (!status || result.status === status)
            && (!search || searchKey(row.desc + ' ' + (bankHistory.merchants[row.merchant]?.name || bankTypes[row.type])).includes(search)));
        byId('bankGroupFilter').hidden = !onlyGroup;
        const groups = new Map();
        for (const record of visibleRows) {
            const key = bankGroup(record.row);
            if (!key) continue;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(record);
        }
        const items = view === 'groups'
            ? [...groups.entries()].sort((a, b) => b[1].length - a[1].length || groupName(a[1][0].row).localeCompare(groupName(b[1][0].row)))
            : visibleRows;
        const lastPage = Math.max(0, Math.ceil(items.length / pageSize) - 1);
        page = Math.min(page, lastPage);
        const shown = items.slice(page * pageSize, (page + 1) * pageSize);
        list.innerHTML = shown.length ? shown.map(view === 'groups' ? groupCard : rowCard).join('')
            : '<p class="text-muted">Sin resultados. En Movimientos también aparecen las filas sin comercio.</p>';
        byId('bankPage').textContent = items.length ? (page + 1) + ' de ' + (lastPage + 1) + ' · ' + items.length + ' resultados' : '0 resultados';
        byId('bankPrev').disabled = page === 0;
        byId('bankNext').disabled = page === lastPage;
        if (selected) renderEditor(results);
    }

    function groupCard([id, records]) {
        const totals = new Map();
        for (const { row } of records) totals.set(row.currency, (totals.get(row.currency) || 0) + row.amount);
        const amount = [...totals].map(([currency, value]) => displayAmount({ currency, amount: value })).join(' · ');
        const category = Object.values(bankHistory.rules[id] || {}).map(rule => schema.find(cat => cat.id === rule.cat)?.title).filter(Boolean);
        return '<article class="bank-row"><div><strong>' + escapeHtml(groupName(records[0].row)) + '</strong><small>'
            + records.length + ' movimientos · ' + escapeHtml(amount) + (category.length ? ' · ' + escapeHtml(category.join(', ')) : '')
            + '</small></div><button class="secondary-btn" type="button" data-bank-group="' + escapeHtml(id) + '">Asignar</button></article>';
    }

    function rowCard({ row, result }) {
        return '<article class="bank-row"><div><strong>' + escapeHtml(row.desc) + '</strong><small>'
            + escapeHtml(row.date + ' · ' + bankHistory.accounts[row.account] + ' · ' + bankTypes[row.type]) + '</small><small>'
            + escapeHtml(displayAmount(row)) + ' · ' + labels[result.status] + (result.reason ? ' · ' + result.reason : '')
            + '</small></div><button class="secondary-btn" type="button" data-bank-row="' + row.id + '">'
            + (result.status === 'importado' ? 'Ver' : 'Revisar') + '</button></article>';
    }

    function categoryFields(action, current) {
        if (!['gasto', 'ingreso', 'reembolso'].includes(action)) return '';
        const cats = schema.filter(cat => (cat.type === 'income') === (action === 'ingreso'));
        const cat = cats.find(entry => entry.id === current?.cat);
        return '<div class="bank-filters"><label>Categoría<select name="cat">' + option('', 'Selecciona') +
            cats.map(entry => option(entry.id, entry.title, cat?.id)).join('') + '</select></label><label>Ítem<select name="item"' +
            (cat?.items.length ? '' : ' disabled') + '>' + option('', cat?.items.length ? 'Selecciona' : 'Sin ítem')
            + (cat?.items ?? []).map(item => option(item.id, item.label, current?.item)).join('') + '</select></label></div>'
            + (cats.length ? '' : '<p>Crea una categoría de ' + (action === 'ingreso' ? 'ingreso' : 'gasto') + ' desde Plan.</p>');
    }

    function renderEditor(results) {
        const { kind, id } = selected;
        const records = kind === 'group' ? results.filter(({ row }) => bankGroup(row) === id) : results.filter(({ row }) => row.id === id);
        if (!records.length) return closeEditor();
        const { row, result } = records[0];
        const group = kind === 'group';
        const review = bankHistory.reviews[row.id];
        const storedAction = group ? (row.merchant ? 'gasto' : 'ingreso') : bankAction(bankHistory, row);
        const action = selected.action ?? storedAction;
        const current = selected.assignment ?? (group ? bankHistory.rules[id]?.[action] : bankAssignment(bankHistory, row, action));
        const form = document.createElement('form');
        const done = !group && result.status === 'importado';
        const options = group ? [storedAction] : row.amount < 0 ? ['', 'gasto', 'omitir'] : row.amount > 0 ? ['', 'ingreso', 'reembolso', 'omitir'] : ['', 'omitir'];
        const title = group ? groupName(row) : row.desc;
        const aliases = group && row.merchant ? bankHistory.merchants[row.merchant]?.aliases ?? [] : [];
        const peers = !group && row.match ? results.filter(other => other.row.match === row.match && other.row.id !== row.id) : [];
        form.innerHTML = '<div class="sheet-toolbar"><h3>' + escapeHtml(title) +
            '</h3><button type="button" class="secondary-btn" data-bank-cancel>Cerrar detalle</button></div>' +
            (group ? '<p>La asignación se aplicará a los movimientos elegibles del grupo, incluidos los que queden fuera del filtro. Los abonos y devoluciones de comercios se revisan individualmente.</p>'
                : '<p>' + escapeHtml(row.date + ' · ' + bankHistory.accounts[row.account] + ' · ' + displayAmount(row)) + '</p>'
                    + (row.date !== row.posted ? '<p>Fecha contable: ' + escapeHtml(row.posted) + '</p>' : '')) +
            (aliases.length > 1 ? '<details><summary>Variantes del comercio (' + aliases.length + ')</summary><ul>' +
                aliases.map(alias => '<li>' + escapeHtml(alias) + '</li>').join('') + '</ul></details>' : '') +
            (peers.length ? '<p>También aparece en el lote:</p><ul>' + peers.map(({ row: peer }) => '<li>' +
                escapeHtml(peer.date + ' · ' + bankHistory.accounts[peer.account] + ' · ' + peer.desc) + '</li>').join('') + '</ul>' : '') +
            (row.note && !group ? '<p>' + escapeHtml(row.note) + '</p>' : '') +
            (row.linked && !group && bankHistory.rows[row.linked] ? '<p>Movimiento vinculado · ' +
                escapeHtml(bankHistory.accounts[bankHistory.rows[row.linked].account] + ' · ' + displayAmount(bankHistory.rows[row.linked]))
                + (row.confidence?.startsWith('probable') ? ' · Vínculo probable' : '') + '</p>' : '') +
            (done ? '<p>Ya registrado en el presupuesto.</p>' : '') +
            (group ? '<button type="button" class="secondary-btn" data-bank-browse>Ver movimientos del grupo</button>' : '') +
            (done ? '' : '<label>Registrar como<select name="action">' +
                options.map(value => option(value, actions[value] || 'Pendiente', action)).join('') + '</select></label>' +
                categoryFields(action, current) +
                (!group && row.currency === 'USD' && action && action !== 'omitir'
                    ? '<label>Importe equivalente en quetzales<input type="number" name="gtq" min="0.01" step="0.01" inputmode="decimal" value="' +
                        (selected.gtq ?? (review?.gtq ? review.gtq / 100 : '')) + '"></label>' : '') +
                (!group && (row.match || result.matches?.length || review?.allow) ? '<p>Hay un posible duplicado por monto y fecha.</p>'
                    + (result.matches ?? []).map(entry => '<p><small>' + escapeHtml((entry.id.startsWith('tx_ap_') ? 'Apple Pay · ' : '') + entry.date + ' · ' + entry.desc) + '</small></p>').join('')
                    + '<label class="bank-check"><input type="checkbox" name="allow"' + ((selected.allow ?? review?.allow) ? ' checked' : '') + '>Registrar como movimiento distinto</label>' : '') +
                '<button type="submit" class="primary-btn">Guardar decisión</button>');
        form.addEventListener('submit', event => {
            event.preventDefault();
            saveDecision(new FormData(form), group, row);
        });
        form.addEventListener('input', event => {
            if (event.target.name === 'gtq') selected.gtq = event.target.value;
            if (event.target.name === 'allow') selected.allow = event.target.checked;
        });
        form.addEventListener('change', event => {
            if (event.target.name === 'action') {
                selected.action = event.target.value;
                selected.assignment = bankAssignment(bankHistory, row, selected.action);
            } else if (event.target.name === 'cat' || event.target.name === 'item') {
                selected.assignment = { cat: form.elements.namedItem('cat').value, item: event.target.name === 'cat' ? '' : form.elements.namedItem('item').value };
            } else return;
            const field = event.target.name;
            renderEditor(results);
            editor.querySelector('[name="' + field + '"]')?.focus();
        });
        editor.replaceChildren(form);
        editor.hidden = false;
    }

    function saveDecision(fields, group, row) {
        if (busy) return;
        const action = fields.get('action');
        const cat = fields.get('cat') || '';
        const item = fields.get('item') || '';
        const category = schema.find(entry => entry.id === cat && (entry.type === 'income') === (action === 'ingreso'));
        if (action && action !== 'omitir' && (!category || (category.items.length && !category.items.some(entry => entry.id === item)))) {
            notify('Selecciona la categoría y su ítem antes de guardar.');
            return;
        }
        const updated = structuredClone(bankHistory);
        if (group) {
            (updated.rules[selected.id] ??= {})[action] = { cat, item };
        } else {
            const gtq = Math.round(Number(fields.get('gtq')) * 100);
            updated.reviews[row.id] = { action, cat, item, allow: fields.has('allow'), ...(gtq > 0 && Number.isSafeInteger(gtq) ? { gtq } : {}) };
        }
        if (saveState(updated)) {
            closeEditor();
            notify(group ? 'Asignación guardada para el grupo.' : 'Decisión guardada.');
        }
    }

    function saveState(history, actuals = allActuals, incomes = allIncomes) {
        const previous = { bankHistory, allActuals, allIncomes };
        bankHistory = history;
        allActuals = actuals;
        allIncomes = incomes;
        try {
            refreshBudgetViews();
            render();
            return true;
        } catch {
            ({ bankHistory, allActuals, allIncomes } = previous);
            notify('No se pudieron guardar los cambios. Revisa el espacio disponible o vuelve a intentar.');
            return false;
        }
    }

    function closeEditor() {
        selected = undefined;
        editor.replaceChildren();
        editor.hidden = true;
    }

    function setView(next) {
        view = next;
        page = 0;
        dialog.querySelectorAll('[data-bank-view]').forEach(button =>
            button.setAttribute('aria-pressed', String(button.dataset.bankView === next)));
    }

    let onlyGroup = '';
    function open() {
        if (localLoadFailed) return reportBudgetAction('Recupera el presupuesto local antes de importar uno bancario.', true);
        if (!dialog.open) dialog.showModal();
        render();
    }

    byId('bankOpenPlan').addEventListener('click', open);
    byId('bankOpenProfile').addEventListener('click', open);
    byId('bankClose').addEventListener('click', () => dialog.close());
    byId('bankChoose').addEventListener('click', () => fileInput.click());
    dialog.addEventListener('close', () => {
        closeEditor();
        onlyGroup = '';
        notify('');
    });
    document.addEventListener('budget-wallet-session', () => {
        if (dialog.open) dialog.close();
        closeEditor();
        filters.forEach(input => { input.value = ''; });
        setView('groups');
    });
    document.addEventListener('budget-wallet-updated', () => {
        if (dialog.open) render();
    });

    fileInput.addEventListener('change', async () => {
        const file = fileInput.files[0];
        const session = budgetSession;
        fileInput.value = '';
        if (!file || busy) return;
        if (file.size > 12 * 1024 * 1024) return notify('El archivo supera 12 MB. Divide la importación por períodos.');
        busy = true;
        render();
        try {
            const batch = parseBankFile(JSON.parse((await file.text()).replace(/^\uFEFF/, '')));
            if (session !== budgetSession || !dialog.open) return;
            const { history, added } = mergeBankHistory(bankHistory, batch);
            if (!added || saveState(history)) {
                notify(added ? added + ' movimientos cargados para revisión.' : 'Estos movimientos ya están en la revisión.');
            }
        } catch (error) {
            if (session === budgetSession && dialog.open) notify(error instanceof SyntaxError ? 'El archivo no es un JSON válido.' : error.message);
        } finally {
            busy = false;
            render();
        }
    });

    for (const input of filters) input.addEventListener(input.type === 'search' ? 'input' : 'change', () => {
        page = 0;
        closeEditor();
        render();
    });

    byId('bankPrev').addEventListener('click', () => { page--; render(); });
    byId('bankGroupFilter').addEventListener('click', () => { onlyGroup = ''; page = 0; closeEditor(); render(); });
    byId('bankNext').addEventListener('click', () => { page++; render(); });
    dialog.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        if (button.hasAttribute('data-bank-cancel')) return closeEditor();
        if (button.hasAttribute('data-bank-browse')) {
            onlyGroup = selected.id;
            closeEditor();
            setView('rows');
            filters.forEach(input => { input.value = ''; });
            return render();
        }
        if (button.dataset.bankView) {
            onlyGroup = '';
            setView(button.dataset.bankView);
            closeEditor();
            return render();
        }
        const { bankRow, bankGroup: group } = button.dataset;
        if (!bankRow && !group) return;
        selected = { kind: bankRow ? 'row' : 'group', id: bankRow || group };
        renderEditor(findResults());
        editor.scrollIntoView({ block: 'nearest' });
        editor.querySelector('select, button')?.focus();
    });

    commit.addEventListener('click', async () => {
        if (busy) return;
        const session = budgetSession;
        busy = true;
        render();
        try {
            if (window.prepareBudgetBankCommit) await window.prepareBudgetBankCommit();
            if (session !== budgetSession || !dialog.open) return;
            const ready = findResults().filter(({ result }) => result.status === 'listo');
            if (!ready.length) return notify('Ya no hay movimientos listos. Revisa las nuevas coincidencias.');
            if (!confirm('¿Registrar ' + ready.length + ' movimientos listos de todos los meses en tu presupuesto?')) return;
            const history = structuredClone(bankHistory);
            const actuals = structuredClone(allActuals);
            const incomes = structuredClone(allIncomes);
            for (const { row, result } of ready) {
                const entries = result.type === 'income' ? incomes : actuals;
                const month = row.date.slice(0, 7);
                (entries[month] ??= []).push(result.entry);
                history.reviews[row.id] = { ...history.reviews[row.id], done: true };
            }
            for (const months of [actuals, incomes]) {
                for (const entries of Object.values(months)) entries.sort((left, right) => right.date.localeCompare(left.date));
            }
            if (saveState(history, actuals, incomes)) {
                closeEditor();
                notify((ready.length === 1 ? '1 movimiento agregado.' : ready.length + ' movimientos agregados.') + (window.prepareBudgetBankCommit ? ' Consulta el estado de sincronización en Perfil.' : ''));
            }
        } catch (error) {
            if (session === budgetSession && dialog.open) notify(error.message);
        } finally {
            busy = false;
            render();
        }
    });
})();

const bankId = /^[a-f0-9]{32}$/;
const bankTypes = {
    compra: 'Compra', cargo_bancario: 'Cargo bancario', impuesto_o_tramite: 'Impuesto o trámite',
    seguro_o_asistencia: 'Seguro o asistencia', abono_recurrente_por_confirmar: 'Abono recurrente',
    entrada_por_verificar: 'Abono por confirmar', salida_por_verificar: 'Salida por confirmar',
    retiro_efectivo: 'Efectivo', devolucion: 'Devolución', reversion_bancaria: 'Reversión',
    credito_puntos: 'Crédito por puntos', transferencia_propia: 'Traspaso propio', pago_tarjeta: 'Pago de tarjeta',
    pago_tarjeta_probable: 'Posible pago de tarjeta', conversion_cuotas: 'Conversión a cuotas',
    cuota_financiamiento_por_verificar: 'Cuota por confirmar', sin_impacto: 'Sin impacto',
    ajuste_fraude_por_verificar: 'Ajuste por verificar',
};

function parseBankFile(file) {
    if (file?.formato !== 'mi-presupuesto.importacion-bancaria' || file.version !== 1 || !isBudgetObject(file.cuentas)
        || !Array.isArray(file.movimientos) || !file.movimientos.length || file.movimientos.length > 15000
        || !Array.isArray(file.comercios) || !validBudgetDate(file.periodo?.desde) || !validBudgetDate(file.periodo?.hasta)) {
        throw new Error('Selecciona un JSON de movimientos bancarios con versión 1.');
    }
    const accounts = Object.fromEntries(Object.entries(file.cuentas).filter(([id, name]) =>
        validBudgetId(id) && typeof name === 'string' && name.trim()).map(([id, name]) => [id, name.slice(0, 100)]));
    const merchants = Object.create(null);
    const rows = Object.create(null);
    for (const merchant of file.comercios) {
        const { id, nombre, aliases } = merchant ?? {};
        if (typeof id !== 'string' || !bankId.test(id) || merchants[id] || typeof nombre !== 'string' || !nombre.trim()
            || !Array.isArray(aliases) || aliases.some(value => typeof value !== 'string')) {
            throw new Error('El archivo contiene un comercio inválido o repetido.');
        }
        merchants[id] = { name: nombre.trim().slice(0, 180), aliases: aliases.map(value => value.slice(0, 300)) };
    }
    for (const row of file.movimientos) {
        const { id, cuenta, fecha, fecha_contable, moneda, importe_centavos, concepto, tipo, comercio_id, accion_propuesta } = row ?? {};
        if (typeof id !== 'string' || !bankId.test(id) || rows[id] || typeof cuenta !== 'string' || !Object.hasOwn(accounts, cuenta)
            || !validBudgetDate(fecha) || fecha < file.periodo.desde || fecha > file.periodo.hasta || !validBudgetDate(fecha_contable)
            || !['GTQ', 'USD'].includes(moneda) || !Number.isSafeInteger(importe_centavos)
            || typeof concepto !== 'string' || typeof tipo !== 'string' || !Object.hasOwn(bankTypes, tipo) || (comercio_id !== null && (typeof comercio_id !== 'string' || !merchants[comercio_id]))
            || !['gasto', 'revisar', 'excluir'].includes(accion_propuesta)) {
            throw new Error('El archivo contiene un movimiento inválido o repetido.');
        }
        rows[id] = {
            id, account: cuenta, date: fecha, posted: fecha_contable, currency: moneda, amount: importe_centavos,
            desc: concepto.slice(0, 300), type: tipo, merchant: comercio_id, proposal: accion_propuesta,
        };
        if (typeof row.confianza_vinculo === 'string') rows[id].confidence = row.confianza_vinculo.slice(0, 60);
        if (typeof row.nota === 'string') rows[id].note = row.nota.slice(0, 400);
        for (const [source, target] of [['vinculado_id', 'linked'], ['grupo_coincidencia', 'match']]) {
            if (typeof row[source] === 'string' && bankId.test(row[source])) rows[id][target] = row[source];
        }
        if (typeof row.fuente === 'string') rows[id].source = row.fuente.slice(0, 40);
        if (Number.isSafeInteger(row.fila_fuente)) rows[id].line = row.fila_fuente;
    }
    return { accounts, merchants, rows };
}

function readBankHistory(history) {
    const fields = ['accounts', 'merchants', 'rows', 'rules', 'reviews'];
    const valid = isBudgetObject(history) && fields.every(key => isBudgetObject(history[key]))
        && Object.entries(history.accounts).every(([id, name]) => validBudgetId(id) && typeof name === 'string')
        && Object.entries(history.merchants).every(([id, merchant]) => bankId.test(id) && typeof merchant?.name === 'string'
            && Array.isArray(merchant.aliases) && merchant.aliases.every(alias => typeof alias === 'string'))
        && Object.entries(history.rows).every(([id, row]) => bankId.test(id) && row?.id === id && typeof row.desc === 'string'
            && Object.hasOwn(history.accounts, row.account) && validBudgetDate(row.date) && validBudgetDate(row.posted)
            && ['GTQ', 'USD'].includes(row.currency) && Number.isSafeInteger(row.amount)
            && Object.hasOwn(bankTypes, row.type) && ['gasto', 'revisar', 'excluir'].includes(row.proposal)
            && (row.merchant === null || Object.hasOwn(history.merchants, row.merchant)))
        && Object.entries(history.rules).every(([id, rule]) => validBudgetId(id) && isBudgetObject(rule)
            && Object.entries(rule).every(([action, assignment]) => ['gasto', 'ingreso', 'reembolso'].includes(action)
                && validBudgetId(assignment?.cat) && (assignment.item === '' || validBudgetId(assignment.item))))
        && Object.entries(history.reviews).every(([id, review]) => Object.hasOwn(history.rows, id) && isBudgetObject(review)
            && (review.action === undefined || ['', 'gasto', 'ingreso', 'reembolso', 'omitir'].includes(review.action)));
    if (!valid) throw new Error('El historial de revisión bancaria contiene datos inválidos.');
    return history;
}

function mergeBankHistory(history, batch) {
    const existing = history ?? { accounts: {}, merchants: {}, rows: {}, rules: {}, reviews: {} };
    const rows = { ...existing.rows };
    let added = 0;
    for (const row of Object.values(batch.rows)) {
        if (rows[row.id]) continue;
        rows[row.id] = row;
        added++;
    }
    return {
        history: { ...existing, rows, accounts: { ...existing.accounts, ...batch.accounts }, merchants: { ...existing.merchants, ...batch.merchants } },
        added,
    };
}

function bankGroup(row) {
    return row.merchant || (row.type === 'abono_recurrente_por_confirmar' ? 'recurring-' + row.account : '');
}

function bankAssignment(history, row, action) {
    const review = history.reviews[row.id];
    return review?.action === action && review.cat ? review : (history.rules[bankGroup(row)]?.[action] || (action === 'reembolso' ? history.rules[bankGroup(row)]?.gasto : undefined));
}

function bankAction(history, row) {
    const explicit = history.reviews[row.id]?.action;
    if (explicit !== undefined) return explicit;
    if (row.proposal === 'gasto' && row.amount < 0) return 'gasto';
    if (row.type === 'abono_recurrente_por_confirmar' && history.rules[bankGroup(row)]?.ingreso) return 'ingreso';
    return row.proposal === 'excluir' ? 'omitir' : '';
}

function bankExistingIndex(actuals, incomes) {
    const all = [...Object.values(actuals).flat().map(entry => ({ ...entry, type: entry.amount < 0 ? 'reembolso' : 'gasto' })),
        ...Object.values(incomes).flat().map(entry => ({ ...entry, type: 'ingreso' }))];
    const ids = new Set(all.map(entry => entry.id));
    const byAmount = new Map();
    for (const entry of all) {
        const cents = Math.round(Math.abs(entry.amount) * 100);
        const entries = byAmount.get(cents) ?? [];
        entries.push(entry);
        byAmount.set(cents, entries);
    }
    return { ids, byAmount };
}

function bankEntry(history, row, categories, existing) {
    const review = history.reviews[row.id];
    const id = 'tx_bk_' + row.id;
    if (review?.done || existing.ids.has(id)) return { status: 'importado' };
    const action = bankAction(history, row);
    if (action === 'omitir') return { status: 'omitido' };
    if (!row.amount || !action) return { status: 'pendiente', reason: 'Confirma el tipo de registro.' };
    const assignment = bankAssignment(history, row, action);
    const type = action === 'ingreso' ? 'income' : 'expense';
    const category = categories.find(cat => cat.id === assignment?.cat && (cat.type || 'expense') === type);
    const itemId = assignment?.item || '';
    const cents = row.currency === 'GTQ' ? Math.abs(row.amount) : review?.gtq;
    const dates = [row.date, row.posted].map(date => Date.parse(date));
    const matches = (existing.byAmount.get(cents) ?? []).filter(entry => entry.type === action && dates.some(date =>
        Math.abs(Date.parse(entry.date) - date) <= (entry.id.startsWith('tx_ap_') ? 86400000 : 0)));
    if ((row.match || matches.length) && !review?.allow) return { status: 'coincidencia', matches };
    if (!category || (category.items.length && !category.items.some(item => item.id === itemId))) {
        return { status: 'pendiente', reason: 'Asigna categoría e ítem.' };
    }
    if (!Number.isSafeInteger(cents) || cents <= 0) return { status: 'pendiente', reason: 'Indica el equivalente en quetzales.' };
    if ((action === 'gasto') !== (row.amount < 0)) return { status: 'pendiente', reason: 'Revisa el signo del movimiento.' };
    return {
        status: 'listo', type, entry: {
            id, amount: action === 'reembolso' ? -cents / 100 : cents / 100,
            desc: row.desc || 'Movimiento bancario', date: row.date, catId: category.id,
            itemId: category.items.length ? itemId : '', color: category.color,
            ...(action === 'reembolso' ? { bankRefund: true } : {}),
        },
    };
}

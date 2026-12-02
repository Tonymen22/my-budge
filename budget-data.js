const budgetFields = ['schema', 'values', 'actuals', 'incomes'];
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
const budgetColors = ['blue', 'green', 'yellow', 'red', 'purple', 'orange'];
const budgetIcons = ['🛍️', '💳', '🏠', '🚙', '🍽️', '💼', '🎓', '🛒', '💡', '✈️', '🎁', '🎮', '📱', '🧾', '💊', '💸'];
const defaultCategoryIcons = new Map([
    ['cat_debt', '💳'], ['cat_fixed', '🏠'], ['cat_trans', '🚙'], ['cat_life', '🍽️'],
]);
const budgetColor = color => budgetColors.includes(color) ? color : 'purple';
const categoryIcon = category => budgetIcons.includes(category?.icon)
    ? category.icon : defaultCategoryIcons.get(category?.id) ?? '🛍️';
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

const isBudgetObject = value => value && typeof value === 'object' && !Array.isArray(value);
const validBudgetId = value => typeof value === 'string' && /^[\w-]+$/.test(value)
    && !Object.hasOwn(Object.prototype, value);
function validBudgetDate(value) {
    return typeof value === 'string' && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)
        && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

const textValue = value => typeof value === 'string' ? value : '';
function numericBudgetValue(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    const amount = Number(value);
    return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

function parseBudget(raw, defaultSchema) {
    if (!isBudgetObject(raw) || !budgetFields.some(key => Object.hasOwn(raw, key))) {
        throw new Error('El archivo no contiene un presupuesto válido.');
    }
    const fields = Object.fromEntries(budgetFields.map(key => {
        const value = raw[key];
        return [key, typeof value === 'string' ? JSON.parse(value) : value];
    }));
    let sourceSchema = fields.schema ?? defaultSchema;
    if (!Array.isArray(sourceSchema)) throw new Error('El catálogo de categorías no es válido.');
    // A first payment can create the cloud workspace before the app saves its starter catalog.
    if (raw.wallet_seeded === true) {
        sourceSchema = [...defaultSchema.filter(category => !sourceSchema.some(saved => saved?.id === category.id)), ...sourceSchema];
    }
    const seenCategories = new Set();
    const seenItems = new Set();
    const schema = sourceSchema.map(category => {
        if (!validBudgetId(category?.id) || seenCategories.has(category.id) || !Array.isArray(category.items)) {
            throw new Error('El catálogo contiene una categoría inválida o duplicada.');
        }
        seenCategories.add(category.id);
        const items = category.items.map(item => {
            if (!validBudgetId(item?.id) || seenItems.has(item.id)) {
                throw new Error('El catálogo contiene un ítem inválido o duplicado.');
            }
            seenItems.add(item.id);
            return { id: item.id, label: textValue(item.label) || 'Ítem' };
        });
        return {
            id: category.id, title: textValue(category.title) || 'Categoría', color: budgetColor(category.color),
            type: category.type === 'income' ? 'income' : 'expense', icon: categoryIcon(category), items,
        };
    });

    function readMonths(field, readMonth) {
        if (fields[field] == null) return {};
        if (!isBudgetObject(fields[field])) throw new Error('El historial por mes no es válido.');
        const months = {};
        for (const [month, entries] of Object.entries(fields[field])) {
            if (!monthPattern.test(month)) throw new Error('El presupuesto contiene un mes inválido.');
            months[month] = readMonth(entries);
        }
        return months;
    }

    function readMovements(entries, isExpense) {
        if (!Array.isArray(entries)) throw new Error('La lista de movimientos no es válida.');
        return entries.map(entry => {
            const refund = isExpense && entry?.bankRefund === true && /^tx_bk_[a-f0-9]{32}$/.test(entry.id)
                && typeof entry.amount === 'number' && Number.isFinite(entry.amount) && entry.amount < 0;
            const amount = refund ? entry.amount : numericBudgetValue(entry?.amount);
            const date = textValue(entry?.date);
            if (!validBudgetId(entry?.id) || !amount || !validBudgetDate(date)) {
                throw new Error('El historial contiene un movimiento inválido.');
            }
            const movement = { id: entry.id, amount, desc: textValue(entry.desc), date };
            if (validBudgetId(entry.catId)) movement.catId = entry.catId;
            if (refund) movement.bankRefund = true;
            if (isExpense || (entry.id.startsWith('tx_bk_') && validBudgetId(entry.itemId))) {
                movement.itemId = validBudgetId(entry.itemId) ? entry.itemId : '';
                movement.color = budgetColor(entry.color);
            }
            return movement;
        });
    }

    return {
        schema,
        values: readMonths('values', entries => {
            if (!isBudgetObject(entries)) throw new Error('El plan del mes no es válido.');
            return Object.fromEntries(Object.entries(entries).filter(([id]) => validBudgetId(id))
                .map(([id, value]) => [id, numericBudgetValue(value) ?? 0]));
        }),
        actuals: readMonths('actuals', entries => readMovements(entries, true)),
        incomes: readMonths('incomes', entries => readMovements(entries, false)),
        ...(raw.bankHistory ? { bankHistory: readBankHistory(raw.bankHistory) } : {}),
    };
}

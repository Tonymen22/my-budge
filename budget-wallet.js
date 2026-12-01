(() => {
    const config = window.budgetSupabaseConfig;
    if (!config?.url || !config.publishableKey) return;

    const byId = id => document.getElementById(id);
    const dialog = byId('walletSetup');
    const home = byId('walletHomeButton');
    const generate = byId('walletGenerate');
    const disconnect = byId('walletDisconnect');
    const token = byId('walletToken');
    const feedback = byId('walletFeedback');
    const endpoint = new URL('/rest/v1/rpc/wallet_shortcut_receive', config.url).href;
    const shortcutName = 'Mi Presupuesto · Apple Pay';
    const dateFormat = new Intl.DateTimeFormat('es-GT', {
        dateStyle: 'medium', timeStyle: 'short', timeZone: budgetTimeZone,
    });
    let connection;
    let pending = false;
    let generation = 0;
    let refreshedPayment;

    const review = byId('walletReview');
    const reviewForm = byId('walletReviewForm');
    const expenseSelect = byId('walletReviewExpense');
    const categorySelect = byId('walletReviewCategory');
    const itemSelect = byId('walletReviewItem');
    const remember = byId('walletRememberMerchant');
    const reviewFeedback = byId('walletReviewFeedback');
    const reviewButton = reviewForm.querySelector('[type="submit"]');
    let reviewExpenses = [];

    function walletExpenses() {
        return Object.entries(allActuals).flatMap(([month, entries]) => entries
            .filter(expense => expense.id.startsWith('tx_ap_'))
            .map(expense => ({ month, expense })))
            .sort((a, b) => b.expense.date.localeCompare(a.expense.date));
    }

    function needsCategory(expense) {
        return expense.catId === 'cat_apple_pay';
    }

    function renderWalletNotice() {
        const notice = byId('walletReviewNotice');
        const badge = byId('walletReviewBadge');
        if (home.hidden) {
            notice.hidden = true;
            badge.hidden = true;
            return;
        }
        const total = walletExpenses().filter(({ expense }) => needsCategory(expense)).length;
        notice.hidden = total === 0;
        badge.hidden = notice.hidden;
        badge.textContent = total > 99 ? '99+' : String(total);
        byId('walletReviewCount').textContent = total === 1 ? '1 gasto de Apple Pay por clasificar'
            : `${total} gastos de Apple Pay por clasificar`;
    }

    function updateReviewItems(itemId = '') {
        const category = schema.find(candidate => candidate.id === categorySelect.value);
        const items = category?.items ?? [];
        itemSelect.replaceChildren(new Option(items.length ? 'Selecciona una subcategoría' : 'Sin subcategoría', ''));
        for (const item of items) itemSelect.add(new Option(item.label, item.id));
        itemSelect.disabled = items.length === 0;
        itemSelect.required = items.length > 0;
        if (items.some(item => item.id === itemId)) itemSelect.value = itemId;
    }

    function showReviewExpense() {
        const entry = reviewExpenses[Number(expenseSelect.value)];
        categorySelect.replaceChildren(new Option('Selecciona una categoría', ''));
        for (const category of schema.filter(cat => cat.type !== 'income' && cat.id !== 'cat_apple_pay')) {
            categorySelect.add(new Option(category.title, category.id));
        }
        if (entry && Array.from(categorySelect.options).some(option => option.value === entry.expense.catId)) {
            categorySelect.value = entry.expense.catId;
        }
        updateReviewItems(entry?.expense.itemId);
        remember.checked = true;
        reviewFeedback.textContent = categorySelect.options.length === 1 ? 'Crea una categoría de gastos desde Plan.' : '';
        reviewButton.disabled = !entry || categorySelect.options.length === 1;
    }

    window.openBudgetWalletReview = id => {
        if (home.hidden || review.open) return;
        reviewExpenses = walletExpenses().filter(({ expense }) => needsCategory(expense) || expense.id === id);
        if (!reviewExpenses.length) return;
        expenseSelect.replaceChildren(...reviewExpenses.map(({ expense }, index) => new Option(
            `${expense.desc} · ${money(expense.amount)} · ${expense.date}`, String(index))));
        if (id) expenseSelect.value = String(reviewExpenses.findIndex(({ expense }) => expense.id === id));
        showReviewExpense();
        review.showModal();
    };

    byId('walletOpenReview').addEventListener('click', () => window.openBudgetWalletReview());
    byId('walletReviewClose').addEventListener('click', () => {
        if (!reviewForm.getAttribute('aria-busy')) review.close();
    });
    review.addEventListener('cancel', event => {
        if (reviewForm.getAttribute('aria-busy')) event.preventDefault();
    });
    expenseSelect.addEventListener('change', showReviewExpense);
    categorySelect.addEventListener('change', () => updateReviewItems());
    document.addEventListener('budget-wallet-updated', renderWalletNotice);
    reviewForm.addEventListener('submit', async event => {
        event.preventDefault();
        const entry = reviewExpenses[Number(expenseSelect.value)];
        if (!entry || reviewButton.disabled) return;
        reviewButton.disabled = true;
        reviewForm.setAttribute('aria-busy', 'true');
        reviewFeedback.textContent = 'Guardando…';
        try {
            const saved = await window.classifyBudgetWalletExpense({
                p_expense_id: entry.expense.id, p_month: entry.month, p_category_id: categorySelect.value,
                p_item_id: itemSelect.value, p_remember: remember.checked,
            });
            if (saved && review.open) {
                review.close();
                const target = byId('walletReviewNotice').hidden ? byId('nav-log') : byId('walletOpenReview');
                target.focus();
            }
        } catch (error) {
            const messages = {
                P0002: 'El gasto ya no está disponible. Cierra la revisión y vuelve a abrirla.',
                '22023': 'La categoría o la subcategoría cambió. Cierra la revisión y vuelve a intentarlo.',
                PGRST202: 'Primero aplica la migración de categorías de Apple Pay en Supabase.',
                '42883': 'Primero aplica la migración de categorías de Apple Pay en Supabase.',
            };
            reviewFeedback.textContent = messages[error.code]
                ?? (error instanceof Error ? error.message : 'No se pudo guardar la clasificación. Inténtalo de nuevo.');
        } finally {
            reviewForm.removeAttribute('aria-busy');
            reviewButton.disabled = false;
        }
    });

    const templateInput = byId('walletTemplateUrl');
    const templatePattern = /^https:\/\/www\.icloud\.com\/shortcuts\/[a-f0-9]{32}\/?$/i;
    const defaultTemplate = config.walletShortcutICloudLink ?? '';
    let templateStorageKey = '';
    let templateUrl = '';

    function applyTemplate(value) {
        templateUrl = templatePattern.test(value) ? value : '';
        const install = byId('walletInstall');
        const run = byId('walletRunTest');
        templateInput.value = templateUrl;
        install.hidden = !templateUrl;
        byId('walletShareTemplate').hidden = !templateUrl;
        byId('walletManual').open = !templateUrl;
        run.hidden = !templateUrl || templateUrl !== defaultTemplate;
        if (templateUrl) install.href = templateUrl;
        else install.removeAttribute('href');
        run.href = `shortcuts://run-shortcut?name=${encodeURIComponent(shortcutName)}&input=text&text=test`;
    }

    function loadTemplate(accountId) {
        templateStorageKey = accountId ? `budget-wallet-template:${config.url}:${accountId}` : '';
        let stored = null;
        try {
            if (templateStorageKey) stored = localStorage.getItem(templateStorageKey);
        } catch {
            // The default template remains usable when site storage is unavailable.
        }
        applyTemplate(accountId ? stored || defaultTemplate : '');
        byId('walletTemplateOptions').open = false;
    }

    byId('walletEndpoint').value = endpoint;
    byId('walletUseTemplate').addEventListener('click', () => {
        const value = templateInput.value.trim();
        if (!templatePattern.test(value)) {
            showFeedback('Pega un enlace de iCloud de Atajos que empiece con https://www.icloud.com/shortcuts/.');
            templateInput.focus();
            return;
        }
        applyTemplate(value);
        try {
            if (templateStorageKey) localStorage.setItem(templateStorageKey, templateUrl);
            showFeedback('Plantilla lista. Puedes agregarla o compartirla.');
        } catch {
            showFeedback('Plantilla lista durante esta sesión.');
        }
    });
    byId('walletShareTemplate').addEventListener('click', async () => {
        if (!templateUrl) return;
        const link = templateUrl;
        const appUrl = new URL(location.pathname, location.origin).href;
        const text = `Crea tu cuenta en Mi Presupuesto (${appUrl}). Abre Apple Pay, genera tu propio código e importa esta plantilla de Atajos.`;
        if (typeof navigator.share === 'function') {
            try {
                await navigator.share({ title: 'Plantilla de Apple Pay · Mi Presupuesto', text, url: link });
                return;
            } catch (error) {
                if (error.name === 'AbortError') return;
            }
        }
        await copy(`${text}\n${link}`, templateInput);
    });

    function showFeedback(message) {
        feedback.textContent = message;
        feedback.hidden = !message;
    }

    function revealToken(value = '') {
        token.type = 'password';
        token.value = value;
        byId('walletTokenField').hidden = !value;
        byId('walletCopyToken').hidden = !value;
    }

    function render() {
        const label = !connection ? 'Comprobando conexión…'
            : connection.last_payment_at ? 'Primer registro recibido'
            : connection.tested_at ? 'Conexión probada'
            : connection.configured ? 'Pendiente de prueba'
            : 'Sin configurar';
        byId('walletState').textContent = label;
        byId('walletStateDetail').textContent = connection?.last_payment_at
            ? `Último registro: ${dateFormat.format(new Date(connection.last_payment_at))}`
            : connection?.tested_at ? 'Listo para probar la automatización con el próximo pago compatible.'
            : connection?.configured ? 'Ejecuta la prueba en Atajos y vuelve a esta pantalla.' : '';
        byId('walletHomeLabel').textContent = connection?.configured ? label : 'Configurar registro automático';
        generate.textContent = connection?.configured ? 'Reemplazar código' : 'Generar código';
        generate.disabled = !connection || pending;
        disconnect.hidden = !connection?.configured;
        disconnect.disabled = pending;
        byId('walletRefresh').disabled = pending;
        byId('walletRefresh').textContent = pending ? 'Comprobando…' : 'Comprobar ahora';
        document.dispatchEvent(new CustomEvent('budget-wallet-progress', {
            detail: Boolean(connection?.tested_at || connection?.last_payment_at),
        }));
    }

    async function request(action = 'status', interactive = false) {
        if (pending || !window.budgetWalletRequest) return;
        const currentGeneration = generation;
        pending = true;
        render();
        if (interactive) showFeedback('');
        try {
            const next = await window.budgetWalletRequest(action);
            if (generation !== currentGeneration || !next) return;
            const { token: newToken, ...status } = next;
            connection = status;
            render();
            if (newToken && dialog.open) revealToken(newToken);
            if (action === 'revoke') revealToken();
            if (interactive) showFeedback(action === 'rotate' ? 'Copia el código antes de cerrar esta pantalla.'
                : action === 'revoke' ? 'Se revocó el código de conexión.' : status.last_payment_at ? 'Registro automático recibido.' : status.tested_at ? 'La prueba de conexión fue exitosa.' : 'Aún no recibimos una prueba del atajo.');
            if (status.last_payment_at && (interactive || status.last_payment_at !== refreshedPayment)) {
                const refreshed = await window.refreshBudgetFromCloud?.();
                if (generation === currentGeneration && refreshed) refreshedPayment = status.last_payment_at;
            }
        } catch (error) {
            if (generation !== currentGeneration) return;
            const missing = ['PGRST202', '42883'].includes(error?.code);
            if (!connection) byId('walletState').textContent = missing ? 'Configuración de Supabase pendiente' : 'No se pudo verificar';
            showFeedback(missing ? 'Aplica la migración de Apple Pay en Supabase y vuelve a comprobar.'
                : 'Revisa la conexión y vuelve a intentar.');
        } finally {
            if (generation === currentGeneration) {
                pending = false;
                generate.disabled = !connection;
                disconnect.disabled = false;
                byId('walletRefresh').disabled = false;
                byId('walletRefresh').textContent = 'Comprobar ahora';
            }
        }
    }

    async function copy(text, fallback) {
        if (!text) return;
        try {
            await navigator.clipboard.writeText(text);
            showFeedback('Copiado.');
        } catch {
            if (fallback) {
                if (fallback === token) token.type = 'text';
                fallback.focus();
                fallback.select();
                showFeedback('Mantén presionado el campo para copiar el valor.');
            } else {
                showFeedback('Copia el valor publishableKey de supabase-config.js.');
            }
        }
    }

    window.openBudgetWalletSetup = () => {
        if (home.hidden || dialog.open) return;
        showFeedback('');
        dialog.showModal();
        request();
    };

    byId('walletClose').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
        if (!dialog.open) revealToken();
    });
    generate.addEventListener('click', () => {
        if (!connection?.configured || confirm('¿Reemplazar el código? Tendrás que actualizar el atajo.')) request('rotate', true);
    });
    disconnect.addEventListener('click', () => {
        if (confirm('¿Desconectar Atajos de tu presupuesto?')) request('revoke', true);
    });
    byId('walletCopyToken').addEventListener('click', () => copy(token.value, token));
    byId('walletCopyUrl').addEventListener('click', () => copy(endpoint, byId('walletEndpoint')));
    byId('walletCopyKey').addEventListener('click', () => copy(config.publishableKey));
    byId('walletRefresh').addEventListener('click', () => request('status', true));
    document.addEventListener('budget-wallet-session', event => {
        home.hidden = !event.detail;
        loadTemplate(event.detail);
        renderWalletNotice();
        if (event.detail) {
            request();
        } else {
            generation++;
            pending = false;
            connection = undefined;
            refreshedPayment = undefined;
            reviewExpenses = [];
            expenseSelect.replaceChildren();
            categorySelect.replaceChildren();
            itemSelect.replaceChildren();
            reviewFeedback.textContent = '';
            if (review.open) review.close();
            if (dialog.open) dialog.close();
            revealToken();
            render();
        }
    });
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && !home.hidden) request();
    });
    if (!byId('budgetApp').hidden) {
        home.hidden = false;
        renderWalletNotice();
        request();
    }
    setInterval(() => {
        if (!document.hidden && !home.hidden && (dialog.open || connection?.configured)) request();
    }, 15000);
})();

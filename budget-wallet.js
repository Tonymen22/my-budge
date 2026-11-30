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

    byId('walletEndpoint').value = endpoint;
    if (/^https:\/\/www\.icloud\.com\/shortcuts\/[a-f0-9]{32}\/?$/i.test(config.walletShortcutICloudLink ?? '')) {
        const install = byId('walletInstall');
        install.href = config.walletShortcutICloudLink;
        install.hidden = false;
        byId('walletManual').open = false;
        const run = byId('walletRunTest');
        run.href = `shortcuts://run-shortcut?name=${encodeURIComponent(shortcutName)}&input=text&text=test`;
        run.hidden = false;
    }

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
                : action === 'revoke' ? 'Se revocó el código de conexión.' : 'Estado actualizado.');
            if (status.last_payment_at) await window.refreshBudgetFromCloud?.();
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
        if (event.detail) {
            request();
        } else {
            generation++;
            pending = false;
            connection = undefined;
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
        request();
    }
    setInterval(() => {
        if (dialog.open && !document.hidden) request();
    }, 5000);
})();

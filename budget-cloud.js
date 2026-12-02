(() => {
    const config = window.budgetSupabaseConfig;
    if (!config?.url && !config?.publishableKey) return;

    const accountPanel = document.getElementById('accountPanel');
    const login = document.getElementById('loginForm');
    const signup = document.getElementById('signupForm');
    const openSignup = document.getElementById('openSignup');
    const backToLogin = document.getElementById('backToLogin');
    const loginSubmit = login.querySelector('[type="submit"], button');
    const signupSubmit = signup.querySelector('[type="submit"]');
    const signOut = document.getElementById('signOut');
    const retryAccount = document.getElementById('retryAccount');
    const retry = document.getElementById('syncRetry');
    const reload = document.getElementById('syncReload');
    const accountStatus = document.getElementById('accountStatus');
    const syncStatus = document.getElementById('syncStatus');
    const syncPanel = document.getElementById('syncPanel');
    const profileStatus = document.getElementById('profileStatus');
    const profileButton = document.getElementById('profileButton');
    const app = document.getElementById('budgetApp');
    const nav = document.getElementById('budgetNav');
    let client;
    let account;
    let sessionToVerify;
    let verification = 0;
    let pendingEmail = '';
    const confirmation = document.getElementById('signupConfirmation');
    const resend = document.getElementById('resendSignup');
    const confirmationLogin = document.getElementById('confirmationLogin');

    const appUrl = new URL(location.pathname, location.origin).href;

    function showAuthForm(mode) {
        login.hidden = mode !== 'login';
        openSignup.hidden = login.hidden;
        signup.hidden = mode !== 'signup';
        confirmation.hidden = mode !== 'confirm';
    }

    function setAuthBusy(busy) {
        loginSubmit.disabled = busy;
        signupSubmit.disabled = busy;
        openSignup.disabled = busy;
        backToLogin.disabled = busy;
        resend.disabled = busy;
        confirmationLogin.disabled = busy;
    }

    accountPanel.hidden = false;
    showBudget(false);
    accountStatus.textContent = 'Conectando con Supabase…';

    function showBudget(visible) {
        if (!visible) closeCategorySheets();
        app.hidden = !visible;
        document.getElementById('budgetDock').hidden = !visible;
        nav.hidden = !visible;
        profileButton.hidden = !visible;
        accountPanel.hidden = visible;
        document.dispatchEvent(new CustomEvent('budget-wallet-session', { detail: visible ? account?.id : null }));
    }

    function showStatus(message, { canRetry = false, conflict = false } = {}) {
        accountStatus.textContent = message;
        syncStatus.textContent = message;
        syncStatus.dataset.state = message === 'Presupuesto sincronizado' ? 'ok' : 'pending';
        retryAccount.hidden = !canRetry;
        retry.hidden = !canRetry;
        reload.hidden = !conflict;
        syncPanel.hidden = !message;
        syncPanel.classList.toggle('warning', canRetry || conflict);
    }

    function saveDraft(state) {
        try {
            if (state.pending) {
                sessionStorage.setItem(state.key, JSON.stringify({
                    revision: state.revision, pending: state.pending, attempt: state.attempt,
                }));
            } else {
                sessionStorage.removeItem(state.key);
            }
            return true;
        } catch {
            return false;
        }
    }

    async function loadAccount(state, discardDraft = false) {
        state.ready = false;
        budgetSession++;
        showBudget(false);
        showStatus('Cargando tu presupuesto…');
        try {
            const table = client.from('budget_workspaces');
            const read = () => table.select('version, payload').eq('user_id', state.id).maybeSingle();
            let { data, error } = await read();
            if (account !== state) return;
            if (error) throw error;
            const draft = discardDraft ? null : JSON.parse(sessionStorage.getItem(state.key) || 'null');
            if (!data && !draft) {
                const initial = { user_id: state.id, version: crypto.randomUUID(), payload: emptyBudget(newAccountSchema) };
                ({ data, error } = await table.insert(initial).select('version, payload').single());
                if (account !== state) return;
                // Another tab or a payment can create the workspace between the read and insert.
                if (error?.code === '23505') ({ data, error } = await read());
                if (account !== state) return;
                if (error || !data) throw error || new Error('Presupuesto inicial no disponible');
            }
            const remote = data ? parseBudget(data.payload, defaultSchema) : emptyBudget(newAccountSchema);
            const revision = data?.version ?? null;
            state.pending = draft ? parseBudget(draft.pending, defaultSchema) : null;
            state.attempt = draft?.attempt ?? null;
            state.conflict = Boolean(draft && draft.revision !== revision && state.attempt?.version !== revision);
            state.revision = revision;
            if (state.attempt?.version === revision) {
                if (JSON.stringify(state.pending) === JSON.stringify(state.attempt.payload)) state.pending = null;
                state.attempt = null;
            }
            if (state.conflict) state.revision = draft.revision;
            setBudget(structuredClone(state.pending || remote));
            state.ready = true;
            signOut.disabled = false;
            showBudget(true);
            saveDraft(state);
            if (state.conflict) {
                showConflict();
            } else if (state.pending) {
                sync(state);
            } else {
                showStatus('Presupuesto sincronizado');
            }
        } catch {
            if (account !== state) return;
            signOut.disabled = false;
            showStatus('No se pudo cargar tu presupuesto. Verifica la conexión y vuelve a intentar.', { canRetry: true });
        }
    }

    function showConflict() {
        showStatus('Hay cambios en otro dispositivo. Descarga un respaldo en Plan antes de cargar la versión de la nube.', { conflict: true });
    }

    async function sync(state) {
        if (!state.ready || state.saving || !state.pending || state.conflict) return;
        state.saving = true;
        try {
            while (state.pending && account === state) {
                const attempt = state.attempt ??= { version: crypto.randomUUID(), payload: state.pending };
                const draftSaved = saveDraft(state);
                showStatus(draftSaved ? 'Guardando cambios…' : 'Guardando cambios. Mantén abierta esta pestaña.');
                const table = client.from('budget_workspaces');
                const record = { version: attempt.version, payload: attempt.payload };
                const write = state.revision === null
                    ? table.insert({ ...record, user_id: state.id })
                    : table.update(record).eq('user_id', state.id).eq('version', state.revision);
                const { data, error } = await write.select('version').maybeSingle();
                if (account !== state) return;
                if (error && error.code !== '23505') throw error;
                if (!data) {
                    const { data: latest, error: readError } = await client.from('budget_workspaces')
                        .select('version').eq('user_id', state.id).maybeSingle();
                    if (account !== state) return;
                    if (readError) throw readError;
                    if (latest?.version !== attempt.version) {
                        state.conflict = true;
                        showConflict();
                        return;
                    }
                }
                state.revision = attempt.version;
                state.attempt = null;
                if (JSON.stringify(state.pending) === JSON.stringify(attempt.payload)) state.pending = null;
                saveDraft(state);
            }
            if (account === state) showStatus('Presupuesto sincronizado');
        } catch {
            if (account === state) {
                const stored = saveDraft(state);
                showStatus(stored ? 'Cambios pendientes en esta pestaña. Reintenta para sincronizarlos.'
                    : 'Cambios pendientes. Mantén abierta esta pestaña y reintenta.', { canRetry: true });
            }
        } finally {
            state.saving = false;
        }
    }

    window.saveBudgetToCloud = payload => {
        if (!account?.ready) return;
        account.pending = payload;
        saveDraft(account);
        if (!account.saving && !account.conflict) showStatus('Cambios pendientes…');
        clearTimeout(account.timer);
        const state = account;
        state.timer = setTimeout(() => { if (account === state) sync(state); }, 350);
    };

    window.budgetWalletRequest = async (action) => {
        const state = account;
        if (!state?.ready) return null;
        const { data, error } = await client.rpc('wallet_shortcut_settings', { p_action: action });
        if (state !== account || !state.ready) return null;
        if (error) throw error;
        return data;
    };

    function applyWalletBudget(payload) {
        const dateInputs = ['logDate', 'incomeLogDate'].map(id => document.getElementById(id));
        const dates = dateInputs.map(input => input.value);
        setBudget(parseBudget(payload, defaultSchema));
        dateInputs.forEach((input, index) => { input.value = dates[index]; });
    }

    window.refreshBudgetFromCloud = async () => {
        const state = account;
        if (!state?.ready || state.pending || state.saving || state.conflict || state.reviewing || state.refreshing
            || categoryEditor.open || categoryDetail.open) return;
        const revision = state.revision;
        state.refreshing = true;
        try {
            const { data, error } = await client.from('budget_workspaces')
                .select('version, payload').eq('user_id', state.id).maybeSingle();
            if (account !== state || !state.ready || state.revision !== revision || state.pending
                || state.saving || state.reviewing || error || categoryEditor.open || categoryDetail.open) return false;
            if (!data || data.version === revision) return true;
            applyWalletBudget(data.payload);
            state.revision = data.version;
            return true;
        } catch {
            return false;
        } finally {
            state.refreshing = false;
        }
    };

    window.prepareBudgetBankCommit = async () => {
        const state = account;
        const available = () => state?.ready && state === account && !state.pending && !state.saving && !state.conflict && !state.reviewing;
        if (!available() || state.refreshing) throw new Error('Espera a que termine la sincronización y vuelve a intentar.');
        if (!(await window.refreshBudgetFromCloud()) || !available()) {
            throw new Error('No se pudo verificar el presupuesto de la nube. Vuelve a intentar.');
        }
    };

    window.classifyBudgetWalletExpense = async args => {
        const state = account;
        if (!state?.ready || state.pending || state.saving || state.conflict || state.reviewing) {
            throw new Error('Espera a que termine la sincronización del presupuesto.');
        }
        state.reviewing = true;
        try {
            const { data, error } = await client.rpc('wallet_classify_expense', args);
            if (account !== state || !state.ready) return false;
            if (error) throw error;
            if (state.pending || state.saving) return true;
            applyWalletBudget(data.payload);
            state.revision = data.version;
            return true;
        } finally {
            state.reviewing = false;
        }
    };

    const cardForm = document.getElementById('cardProfileForm');
    const cardStatus = document.getElementById('cardProfileStatus');
    const cardThemes = ['black', 'platinum', 'gold', 'signature', 'emerald'];
    const cardNetworks = ['visa', 'mastercard'];

    function showCard(name, metadata = {}) {
        const theme = cardThemes.includes(metadata.card_theme) ? metadata.card_theme : 'black';
        const network = cardNetworks.includes(metadata.card_network) ? metadata.card_network : 'visa';
        const card = document.getElementById('balanceCard');
        const brand = document.getElementById('balanceBrand');
        card.dataset.theme = theme;
        brand.dataset.network = network;
        brand.textContent = network === 'mastercard' ? 'Mastercard' : 'VISA';
        document.getElementById('balanceCardholder').textContent = name || 'Mi presupuesto';
        cardForm.elements.displayName.value = name;
        cardForm.elements.theme.value = theme;
        cardForm.elements.network.value = network;
    }

    cardForm.addEventListener('submit', async event => {
        event.preventDefault();
        const state = account;
        if (!state?.ready) return;
        const button = cardForm.querySelector('[type="submit"]');
        const name = cardForm.elements.displayName.value.trim();
        const theme = cardForm.elements.theme.value;
        const network = cardForm.elements.network.value;
        if (!name || !cardThemes.includes(theme) || !cardNetworks.includes(network)) {
            cardStatus.textContent = 'Escribe un nombre y selecciona el color y la marca.';
            return;
        }

        button.disabled = true;
        cardStatus.textContent = 'Guardando…';
        try {
            const { data, error } = await client.auth.updateUser({
                data: { display_name: name, card_theme: theme, card_network: network },
            });
            if (account !== state) return;
            if (error || data.user?.id !== state.id) throw error || new Error('Perfil no disponible');
            showProfile(data.user);
            cardStatus.textContent = 'Tarjeta actualizada.';
        } catch {
            if (account === state) cardStatus.textContent = 'No se pudo guardar. Intenta de nuevo.';
        } finally {
            if (account === state) button.disabled = false;
        }
    });

    function showProfile(user) {
        const email = user.email || 'Sin correo registrado';
        const metadata = user.user_metadata || {};
        const name = [metadata.display_name, metadata.full_name, metadata.name]
            .find(value => typeof value === 'string' && value.trim())?.trim() || '';
        showCard(name, metadata);
        const initials = (name || user.email || 'U').split(/\s+/).slice(0, 2)
            .map(part => [...part][0]).join('').toLocaleUpperCase('es-GT');
        const formatDate = value => value && Number.isFinite(Date.parse(value))
            ? new Intl.DateTimeFormat('es-GT', {
                timeZone: budgetTimeZone, dateStyle: 'medium', timeStyle: 'short',
            }).format(new Date(value))
            : 'Sin registro';
        for (const [id, text] of Object.entries({
            accountAvatar: initials,
            accountName: name || email,
            profileAvatar: initials,
            profileName: name || 'Mi cuenta',
            profileEmail: email,
            profileVerified: user.email_confirmed_at ? 'Verificado' : 'Pendiente de verificar',
            profileCreated: formatDate(user.created_at),
            profileLastSignIn: formatDate(user.last_sign_in_at),
        })) document.getElementById(id).textContent = text;
    }

    async function selectAccount(user) {
        if (user) showProfile(user);
        if (user && user.id === account?.id) return;
        budgetSession++;
        if (account) clearTimeout(account.timer);
        profileStatus.hidden = true;
        cardStatus.textContent = '';
        cardForm.querySelector('[type="submit"]').disabled = false;
        account = user ? {
            id: user.id, key: `budget-draft:${config.url}:${user.id}`,
            ready: false, revision: null, pending: null, attempt: null,
        } : null;
        showBudget(false);
        if (!user) {
            showCard('');
            for (const id of ['accountAvatar', 'accountName', 'profileAvatar', 'profileName', 'profileEmail',
                'profileVerified', 'profileCreated', 'profileLastSignIn']) {
                document.getElementById(id).textContent = '';
            }
        }
        for (const id of ['incomeLogAmount', 'incomeLogDesc', 'incomeLogCat', 'logAmount', 'logDesc', 'logCat', 'logItem']) {
            document.getElementById(id).value = '';
        }
        document.body.classList.remove('print-budget-report');
        document.getElementById('compareContainer').replaceChildren();
        setBudget(emptyBudget(newAccountSchema));
        useCurrentMonth();
        switchTab('home');
        showAuthForm(user ? null : 'login');
        signOut.hidden = !user;
        signOut.disabled = Boolean(user);
        if (account) await loadAccount(account);
        else showStatus('Inicia sesión para acceder a tu presupuesto.');
    }

    async function verifySession(session, event) {
        if (!session) {
            verification++;
            sessionToVerify = null;
            await selectAccount(null);
            return;
        }
        if (session.user?.id === account?.id && event !== 'USER_UPDATED') return;
        const request = ++verification;
        sessionToVerify = session;
        if (session.user?.id !== account?.id) {
            if (account) await selectAccount(null);
            showAuthForm(null);
            showStatus('Verificando tu sesión…');
        }
        try {
            const { data, error } = await client.auth.getUser(session.access_token);
            if (request !== verification) return;
            if (error || !data.user) throw error || new Error('Sesión inválida');
            sessionToVerify = null;
            await selectAccount(data.user);
        } catch (error) {
            if (request !== verification) return;
            if ([400, 401, 403, 422].includes(error?.status)) {
                verification++;
                sessionToVerify = null;
                await selectAccount(null);
                if (request + 1 === verification) showStatus('Tu sesión expiró. Inicia sesión de nuevo.');
            } else {
                showStatus('No se pudo verificar tu sesión. Revisa la conexión e inténtalo de nuevo.', { canRetry: true });
            }
        }
    }

    openSignup.addEventListener('click', () => {
        signup.elements.email.value = login.elements.email.value;
        login.elements.password.value = '';
        showAuthForm('signup');
        showStatus('Crea un presupuesto independiente con tu correo.');
        signup.elements.displayName.focus();
    });

    backToLogin.addEventListener('click', () => {
        login.elements.email.value = signup.elements.email.value;
        signup.reset();
        showAuthForm('login');
        showStatus('Inicia sesión para acceder a tu presupuesto.');
        login.elements.email.focus();
    });

    function showConfirmation(email, status) {
        pendingEmail = email;
        document.getElementById('confirmationEmail').textContent = email;
        showAuthForm('confirm');
        showStatus(status);
        confirmationLogin.focus();
    }

    confirmationLogin.addEventListener('click', () => {
        login.elements.email.value = pendingEmail;
        login.elements.password.value = '';
        showAuthForm('login');
        showStatus('Inicia sesión después de confirmar tu correo.');
        login.elements.password.focus();
    });

    resend.addEventListener('click', async () => {
        if (!pendingEmail) return;
        setAuthBusy(true);
        showStatus('Solicitando correo de confirmación…');
        try {
            const { error } = await client.auth.resend({
                type: 'signup', email: pendingEmail, options: { emailRedirectTo: appUrl },
            });
            if (error) throw error;
            showStatus('Si la dirección aún requiere confirmación, te llegará un enlace nuevo.');
        } catch (error) {
            showStatus(error?.status === 429 ? 'Espera un momento antes de reenviar otro correo.'
                : 'No se pudo reenviar el correo. Revisa la dirección o inténtalo más tarde.');
        } finally {
            setAuthBusy(false);
        }
    });

    login.addEventListener('submit', async event => {
        event.preventDefault();
        setAuthBusy(true);
        showStatus('Iniciando sesión…');
        try {
            const { error } = await client.auth.signInWithPassword({
                email: login.elements.email.value.trim(), password: login.elements.password.value,
            });
            if (error) throw error;
            login.reset();
        } catch (error) {
            if (error?.code === 'email_not_confirmed') {
                showConfirmation(login.elements.email.value.trim(), 'Usa el enlace de tu correo para activar la cuenta.');
            } else {
                showStatus('No se pudo iniciar sesión. Verifica tus credenciales y tu conexión.');
            }
        } finally {
            setAuthBusy(false);
        }
    });

    signup.addEventListener('submit', async event => {
        event.preventDefault();
        const displayName = signup.elements.displayName.value.trim();
        const email = signup.elements.email.value.trim();
        if (!displayName) {
            showStatus('Escribe el nombre que quieres mostrar en tu presupuesto.');
            signup.elements.displayName.focus();
            return;
        }
        setAuthBusy(true);
        showStatus('Creando tu cuenta…');
        try {
            const { data, error } = await client.auth.signUp({
                email, password: signup.elements.password.value,
                options: { data: { display_name: displayName }, emailRedirectTo: appUrl },
            });
            if (error) throw error;
            signup.reset();
            if (!data.session) {
                showConfirmation(email, 'Revisa tu bandeja y el correo no deseado.');
            }
        } catch (error) {
            const messages = {
                signup_disabled: 'El registro está deshabilitado en Supabase.',
                email_address_not_authorized: 'El envío de correos de Supabase aún no está habilitado para esta dirección.',
                over_email_send_rate_limit: 'Se alcanzó el límite de correos. Intenta más tarde.',
                weak_password: 'Elige una contraseña más fuerte.',
                user_already_exists: 'Si ya tienes una cuenta, vuelve a Iniciar sesión.',
            };
            signup.elements.password.value = '';
            showStatus(messages[error?.code] ?? 'No se pudo crear la cuenta. Intenta de nuevo.');
        } finally {
            setAuthBusy(false);
        }
    });

    signOut.addEventListener('click', async () => {
        if (account?.pending || account?.saving) {
            profileStatus.hidden = false;
            profileStatus.textContent = account.conflict
                ? 'Resuelve los cambios pendientes antes de cerrar sesión.'
                : 'Espera a que se sincronicen los cambios y vuelve a pulsar Cambiar o cerrar sesión.';
            if (!account.conflict) sync(account);
            return;
        }
        signOut.disabled = true;
        try {
            const { error } = await client.auth.signOut({ scope: 'local' });
            if (error) throw error;
            await verifySession(null);
        } catch {
            profileStatus.hidden = false;
            profileStatus.textContent = 'No se pudo cerrar sesión. Intenta de nuevo.';
            signOut.disabled = false;
        }
    });

    retryAccount.addEventListener('click', () => {
        if (sessionToVerify) verifySession(sessionToVerify);
        else if (account) loadAccount(account);
    });
    retry.addEventListener('click', () => {
        if (!account) return;
        if (account.ready) sync(account);
        else loadAccount(account);
    });
    reload.addEventListener('click', () => {
        if (account && confirm('¿Descartar los cambios de esta pestaña y cargar la versión de la nube?')) loadAccount(account, true);
    });
    window.addEventListener('beforeunload', event => {
        if (!account?.pending) return;
        event.preventDefault();
        event.returnValue = '';
    });

    const sdk = document.createElement('script');
    sdk.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/dist/umd/supabase.js';
    sdk.integrity = 'sha384-A97u3Qnt9GZHURO9YJZRe7VQgGUeFzcv6I1oIGnUTxQrCxnpQMwR0/G8F2zt9abZ';
    sdk.crossOrigin = 'anonymous';
    sdk.onload = () => {
        try {
            const url = new URL(config.url);
            if (url.protocol !== 'https:' || !/^[a-z0-9-]+\.supabase\.co$/.test(url.hostname)
                || !config.publishableKey?.startsWith('sb_publishable_')) {
                throw new Error('Configuración inválida');
            }
            client = window.supabase.createClient(config.url, config.publishableKey);
            setAuthBusy(false);
            client.auth.onAuthStateChange((event, session) => {
                setTimeout(() => verifySession(session, event), 0);
            });
        } catch {
            showStatus('Revisa la URL HTTPS y la clave publicable en supabase-config.js.');
        }
    };
    sdk.onerror = () => showStatus('No se pudo cargar Supabase. Comprueba tu conexión y recarga la página.');
    document.head.append(sdk);
})();

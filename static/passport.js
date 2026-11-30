(async () => {
    const root = document.getElementById('passportApp');
    const cfg = await fetch('/api/config').then(r => r.json());

    if (!cfg.url || !cfg.key) {
        root.textContent =
            'Passport: Supabase muss zuerst eingerichtet werden.';
        return;
    }

    const db = supabase.createClient(cfg.url, cfg.key);

    let user;
    let flights = [];
    let renderRevision = 0;
    let selectedPeriod = 'all';

    const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[c]));

    function formatCountry(name) {
        return String(name || '')
            .trim()
            .toLowerCase()
            .replace(
                /(^|[\s-])\p{L}/gu,
                letter => letter.toUpperCase()
            );
    }

    function error(e) {
        if (e) alert(e.message || String(e));
    }

    // ==========================================
    // QR-CODE
    // ==========================================

    const awardQR = [
        "000000000000000000000000000000000",
        "000000000000000000000000000000000",
        "000000000000000000000000000000000",
        "000000000000000000000000000000000",
        "000011111110001110001011111110000",
        "000010000010000111010010000010000",
        "000010111010110100101010111010000",
        "000010111010110111100010111010000",
        "000010111010110111000010111010000",
        "000010000010101111111010000010000",
        "000011111110101010101011111110000",
        "000000000000111010101000000000000",
        "000010111110000101100011111000000",
        "000010111100100001001001000100000",
        "000000111110011110111100110110000",
        "000011011000010000101011000010000",
        "000011110111100011010110101110000",
        "000011101100110001001101010100000",
        "000010111010100111110001110110000",
        "000010110001011100110111100010000",
        "000010010010110100011111101000000",
        "000000000000111011001000110000000",
        "000011111110011001101010101110000",
        "000010000010101011001000110110000",
        "000010111010110010111111101110000",
        "000010111010110000001110111110000",
        "000010111010110110001000011010000",
        "000010000010011100111001110010000",
        "000011111110101100000011111110000",
        "000000000000000000000000000000000",
        "000000000000000000000000000000000",
        "000000000000000000000000000000000",
        "000000000000000000000000000000000"
    ];

    function drawAwardQR(ctx, x, y, scale) {
        ctx.save();

        ctx.fillStyle = '#ffffff';

        ctx.fillRect(
            x,
            y,
            awardQR.length * scale,
            awardQR.length * scale
        );

        ctx.fillStyle = '#000000';

        awardQR.forEach((row, j) => {
            [...row].forEach((v, i) => {
                if (v === '1') {
                    ctx.fillRect(
                        x + i * scale,
                        y + j * scale,
                        scale,
                        scale
                    );
                }
            });
        });

        ctx.restore();
    }

    // ==========================================
    // AUTOMATISCHE ZWISCHENSPEICHERUNG
    // ==========================================

    function draftKey() {
        return 'flyhopgo_passport_draft_' + user.id;
    }

    function saveDraft(form) {
        if (form.dataset.saving) return;

        try {
            const data = Object.fromEntries(
                new FormData(form)
            );

            localStorage.setItem(
                form.dataset.draftKey,
                JSON.stringify(data)
            );

        } catch (e) {
            console.warn(
                'Entwurf konnte nicht gespeichert werden.',
                e
            );
        }
    }

    function restoreDraft(form) {
        try {
            const saved = localStorage.getItem(
                form.dataset.draftKey
            );

            if (!saved) return;

            const data = JSON.parse(saved);

            for (const [key, value] of Object.entries(data)) {
                if (form.elements[key]) {
                    form.elements[key].value = value;
                }
            }

        } catch (e) {
            console.warn(
                'Entwurf konnte nicht geladen werden.',
                e
            );
        }
    }

    function clearDraft(form) {
        try {
            localStorage.removeItem(
                form.dataset.draftKey
            );
        } catch (e) {}
    }

    function setupDraft(form) {
        form.dataset.draftKey = draftKey();

        restoreDraft(form);

        form.addEventListener('input', () => {
            saveDraft(form);
        });

        form.addEventListener('change', () => {
            saveDraft(form);
        });
    }

    // ==========================================
    // FLUGHAFEN-DROPDOWN
    // ==========================================

    async function setupAirportDropdowns(form) {

        const list = document.createElement('datalist');

        list.id = 'passportAirports';

        form.append(list);

        const places = new Set();
        const nation = new Map();

        for (const field of [
            form.elements.origin,
            form.elements.destination
        ]) {
            field.setAttribute('list', list.id);
        }

        function add(city, country) {

            if (!city) return;

            places.add(city);

            if (country) {
                nation.set(
                    city.toLowerCase(),
                    country
                );
            }
        }

        const requests = await Promise.allSettled(
            ['/api/routes', '/api/radar/graph'].map(
                async url => {

                    const r = await fetch(url);

                    if (!r.ok) throw Error(url);

                    return r.json();
                }
            )
        );

        if (!form.isConnected) return;

        for (const pair of requests[0].value?.routes || []) {
            for (const city of pair) {
                add(city);
            }
        }

        for (const n of requests[1].value?.nodes || []) {
            add(n.city, n.country);
        }

        for (const city of [...places].sort(
            (a, b) => a.localeCompare(b)
        )) {
            list.append(new Option(city, city));
        }

        const dest = form.elements.destination;
        const country = form.elements.country;

        function fill() {

            if (form.dataset.saving) return;

            const city = dest.value.trim();

            let value = nation.get(city.toLowerCase());

            if (
                !value &&
                typeof countries !== 'undefined' &&
                typeof countries.get === 'function' &&
                typeof norm === 'function'
            ) {
                value = countries.get(norm(city));
            }

            if (value) {
                country.value = formatCountry(value);
                saveDraft(form);
            }
        }

        dest.addEventListener('change', fill);

        if (!country.value) {
            fill();
        }
    }

    // ==========================================
    // AUTOMATISCHE DISTANZ UND FLUGZEIT
    // ==========================================

    function setupFlightCalculation(form) {

        const a = form.elements.origin;
        const b = form.elements.destination;
        const km = form.elements.km;
        const minutes = form.elements.minutes;

        const status = document.createElement('p');

        status.setAttribute('role', 'status');

        form.insertBefore(
            status,
            form.lastElementChild
        );

        let revision = 0;
        let last = '';
        let manualKm = false;
        let manualMinutes = false;

        km.addEventListener('input', () => {
            manualKm = true;
        });

        minutes.addEventListener('input', () => {
            manualMinutes = true;
        });

        async function calculate() {

            const from = a.value.trim();
            const to = b.value.trim();

            const key = JSON.stringify([from, to]);

            if (
                !from ||
                !to ||
                from.toLowerCase() === to.toLowerCase()
            ) return;

            if (key === last) return;

            last = key;

            const id = ++revision;

            manualKm = false;
            manualMinutes = false;

            status.textContent =
                'Flugdaten werden berechnet …';

            const valid = () =>
                id === revision &&
                a.value.trim() === from &&
                b.value.trim() === to &&
                form.isConnected &&
                !form.dataset.saving;

            let distance = null;
            let duration = null;

            try {

                const x = await geocode(from);
                const y = await geocode(to);

                const rad = v => v * Math.PI / 180;

                const h =
                    Math.sin(
                        rad(y[0] - x[0]) / 2
                    ) ** 2 +
                    Math.cos(rad(x[0])) *
                    Math.cos(rad(y[0])) *
                    Math.sin(
                        rad(y[1] - x[1]) / 2
                    ) ** 2;

                distance = Math.round(
                    6371 * 2 *
                    Math.asin(
                        Math.sqrt(
                            Math.min(
                                1,
                                Math.max(0, h)
                            )
                        )
                    )
                );

                if (valid() && !manualKm) {
                    km.value = distance;
                    saveDraft(form);
                }

            } catch (e) {}

            try {

                const response = await fetch(
                    '/api/radar/flights?' +
                    new URLSearchParams({ from, to }),
                    {
                        signal: AbortSignal.timeout(15000)
                    }
                );

                if (response.ok) {

                    const data = await response.json();

                    const times = (data.flights || [])
                        .map(f => Number(f.durMin))
                        .filter(n =>
                            Number.isFinite(n) &&
                            n > 0 &&
                            n < 1500
                        )
                        .sort((a, b) => a - b);

                    if (times.length) {
                        duration = Math.round(
                            times[
                                Math.floor(times.length / 2)
                            ]
                        );
                    }
                }

            } catch (e) {}

            if (!valid()) return;

            const scheduled = duration !== null;

            if (
                duration === null &&
                distance !== null &&
                distance > 0
            ) {
                duration = Math.round(
                    (35 + distance / 750 * 60) / 5
                ) * 5;
            }

            if (duration !== null && !manualMinutes) {
                minutes.value = duration;
            }

            status.textContent =
                (
                    distance !== null
                    ? 'Distanz: ungefähre Luftlinie. '
                    : 'Distanz bitte manuell eingeben. '
                ) +
                (
                    scheduled
                    ? 'Flugzeit: Richtwert aus Flugplänen.'
                    : duration !== null
                    ? 'Flugzeit: geschätzt.'
                    : 'Flugzeit bitte manuell eingeben.'
                );

            saveDraft(form);
        }

        for (const field of [a, b]) {

            field.addEventListener('input', () => {

                revision++;

                last = '';

                status.textContent = '';

                km.value = 0;
                minutes.value = 0;

                saveDraft(form);
            });

            field.addEventListener(
                'change',
                calculate
            );
        }

        form.addEventListener('reset', () => {

            revision++;

            last = '';

            manualKm = false;
            manualMinutes = false;

            status.textContent = '';
        });
    }

    // ==========================================
    // GESAMT- UND MONATSSTATISTIK
    // ==========================================

    function getStats(period = 'all') {

        const selectedFlights = period === 'all'
            ? flights
            : flights.filter(f =>
                String(f.date || '').slice(0, 7) === period
            );

        const countries = [
            ...new Set(
                selectedFlights
                    .map(f =>
                        String(f.country || '')
                            .trim()
                            .toLowerCase()
                    )
                    .filter(Boolean)
            )
        ].sort((a, b) => a.localeCompare(b));

        const sum = key => selectedFlights.reduce(
            (total, f) => total + Number(f[key] || 0),
            0
        );

        return {
            flights: selectedFlights.length,
            countries: countries,
            countryCount: countries.length,
            km: sum('km'),
            hours: sum('minutes') / 60,
            savings: sum('regular') - sum('cost')
        };
    }

    // ==========================================
    // VERFÜGBARE MONATE
    // ==========================================

    function getPassportMonths() {

        return [
            ...new Set(
                flights
                    .map(f =>
                        String(f.date || '').slice(0, 7)
                    )
                    .filter(m =>
                        /^\d{4}-(0[1-9]|1[0-2])$/.test(m)
                    )
            )
        ].sort().reverse();
    }

    function formatPassportMonth(period) {

        if (period === 'all') {
            return 'Gesamte Reisezeit';
        }

        const [year, month] = period
            .split('-')
            .map(Number);

        return new Intl.DateTimeFormat('de-CH', {
            month: 'long',
            year: 'numeric'
        }).format(
            new Date(year, month - 1, 1)
        );
    }

    // ==========================================
    // PASSPORT UND LOGIN
    // ==========================================

    async function render() {

        const currentRender = ++renderRevision;

        const auth = await db.auth.getUser();

        if (currentRender !== renderRevision) return;

        const previousUserId = user?.id;

        user = auth.data.user;

        if (previousUserId !== user?.id) {
            selectedPeriod = 'all';
        }

        if (!user) {

            flights = [];

            root.innerHTML = `
                <h2>FlyHopGo Passport</h2>

                <button id="googleLogin">
                    Mit Google anmelden
                </button>

                <form id="emailLogin">

                    <input
                        name="email"
                        type="email"
                        required
                        placeholder="E-Mail"
                    >

                    <input
                        name="password"
                        type="password"
                        minlength="8"
                        required
                        placeholder="Passwort"
                    >

                    <button>Anmelden</button>

                    <button
                        type="button"
                        id="register"
                    >
                        Registrieren
                    </button>

                </form>
            `;

            root.querySelector('#googleLogin').onclick =
                async () => error(
                    (await db.auth.signInWithOAuth({
                        provider: 'google',
                        options: {
                            redirectTo: location.origin + '/'
                        }
                    })).error
                );

            const f = root.querySelector('form');

            f.onsubmit = async e => {

                e.preventDefault();

                const result =
                    await db.auth.signInWithPassword(
                        Object.fromEntries(
                            new FormData(f)
                        )
                    );

                if (result.error) {
                    error(result.error);
                } else {
                    render();
                }
            };

            root.querySelector('#register').onclick =
                async () => {

                    if (f.reportValidity()) {

                        const r = await db.auth.signUp(
                            Object.fromEntries(
                                new FormData(f)
                            )
                        );

                        if (r.error) {
                            error(r.error);
                        } else {
                            alert(
                                'Bitte bestätige deine E-Mail.'
                            );
                        }
                    }
                };

            return;
        }

        const userId = user.id;

        // ==========================================
        // GESPEICHERTE FLÜGE LADEN
        // ==========================================

        const r = await db
            .from('passport_flights')
            .select('*')
            .eq('user_id', userId)
            .order('date', {
                ascending: false
            });

        if (currentRender !== renderRevision) return;

        if (r.error) {
            root.textContent = r.error.message;
            return;
        }

        flights = r.data || [];

        const stats = getStats();

        const availableMonths = getPassportMonths();

        if (
            selectedPeriod !== 'all' &&
            !availableMonths.includes(selectedPeriod)
        ) {
            selectedPeriod = 'all';
        }

        // ==========================================
        // PASSPORT ANZEIGEN
        // ==========================================

        root.innerHTML = `

            <h2>
                📘 Passport ·
                ${E(
                    user.user_metadata?.full_name ||
                    user.email
                )}
            </h2>

            <button id="logout">
                Abmelden
            </button>

            <div class="grid">

                <p>✈ ${stats.flights} Flüge</p>

                <p>🌍 ${stats.countryCount} Länder</p>

                <p>
                    ${stats.km.toLocaleString('de-CH')} km
                </p>

                <p>
                    ${stats.hours.toFixed(1)} h
                </p>

            </div>

            <div style="
                margin:15px 0;
                padding:15px;
                border:1px solid rgba(255,255,255,0.15);
                border-radius:12px;
            ">

                <h3 style="margin-top:0;">
                    📤 Meinen Passport teilen
                </h3>

                <label for="passportPeriod">
                    Zeitraum auswählen
                </label>

                <select
                    id="passportPeriod"
                    style="
                        width:100%;
                        margin:10px 0;
                        padding:12px;
                    "
                >

                    <option value="all">
                        Gesamte Reisezeit
                    </option>

                    ${availableMonths.map(month => `
                        <option value="${E(month)}">
                            ${E(formatPassportMonth(month))}
                        </option>
                    `).join('')}

                </select>

                <div
                    id="passportShareStats"
                    class="grid"
                ></div>

                <button
                    type="button"
                    id="sharePassport"
                    style="
                        width:100%;
                        margin-top:10px;
                    "
                >
                    📤 Passport teilen
                </button>

            </div>

            <p>
                Vergleichspreis minus Flugkosten (ohne Abo):
                € ${stats.savings.toFixed(2)}
            </p>

            <h3>Länderstempel</h3>

            ${stats.countries.map(c => `
                <span class="tag">
                    🌍 ${E(formatCountry(c))}
                </span>
            `).join(' ')}

            <h3>Auszeichnungen</h3>

            <div id="awards"></div>

            <h3>Flug erfassen</h3>

            <form id="addFlight" class="grid">

                <label>
                    Abflug
                    <input
                        name="origin"
                        placeholder="Abflugort auswählen"
                        required
                    >
                </label>

                <label>
                    Ziel
                    <input
                        name="destination"
                        placeholder="Zielort auswählen"
                        required
                    >
                </label>

                <label>
                    Besuchtes Land
                    <input
                        name="country"
                        required
                    >
                </label>

                <label>
                    Datum
                    <input
                        name="date"
                        type="date"
                        required
                        max="${new Date()
                            .toISOString()
                            .slice(0, 10)}"
                    >
                </label>

                ${[
                    ['km', 'Kilometer'],
                    ['minutes', 'Flugminuten'],
                    ['cost', 'Flugkosten EUR'],
                    ['regular', 'Vergleichspreis EUR']
                ].map(([k, l]) => `

                    <label>
                        ${l}

                        <input
                            name="${k}"
                            type="number"
                            min="0"
                            step="${
                                ['cost', 'regular'].includes(k)
                                ? '0.01'
                                : '1'
                            }"
                            value="0"
                            required
                        >
                    </label>

                `).join('')}

                <p style="
                    font-size:12px;
                    opacity:0.7;
                ">
                    💾 Deine Eingaben werden auf diesem
                    Gerät automatisch zwischengespeichert.
                </p>

                <div style="
                    display:flex;
                    gap:10px;
                    flex-wrap:wrap;
                ">

                    <button
                        type="submit"
                        id="saveFlight"
                    >
                        Absolvierten Flug speichern
                    </button>

                    <button
                        type="button"
                        id="resetFlight"
                    >
                        Eingaben zurücksetzen
                    </button>

                </div>

            </form>

            <h3>Flugbuch</h3>

            ${flights.map(f => `

                <p>
                    ${E(f.date)} ·
                    ${E(f.origin)} → ${E(f.destination)}

                    <button data-delete="${E(f.id)}">
                        Löschen
                    </button>
                </p>

            `).join('')}

            <button id="exportPassport">
                Daten exportieren
            </button>
        `;

        const form = root.querySelector('#addFlight');

        // ==========================================
        // ENTWURF WIEDERHERSTELLEN
        // ==========================================

        setupDraft(form);

        setupFlightCalculation(form);

        setupAirportDropdowns(form).catch(() => {});

        // ==========================================
        // MONATLICHE PASSSTATISTIK
        // ==========================================

        const periodSelect =
            root.querySelector('#passportPeriod');

        const shareStats =
            root.querySelector('#passportShareStats');

        periodSelect.value = selectedPeriod;

        function updateShareStats() {

            selectedPeriod = periodSelect.value;

            const selectedStats = getStats(
                selectedPeriod
            );

            shareStats.innerHTML = `

                <p>
                    ✈ ${selectedStats.flights} Flüge
                </p>

                <p>
                    🌍 ${selectedStats.countryCount} Länder
                </p>

                <p>
                    📏 ${selectedStats.km
                        .toLocaleString('de-CH')} km
                </p>

                <p>
                    🕒 ${selectedStats.hours.toFixed(1)} h
                </p>

            `;
        }

        periodSelect.addEventListener(
            'change',
            updateShareStats
        );

        updateShareStats();

        // ==========================================
        // AUSGEWÄHLTEN PASSPORT TEILEN
        // ==========================================

        root.querySelector('#sharePassport').onclick =
            () => {

                const period = periodSelect.value;

                const selectedStats = getStats(period);

                sharePassport(
                    selectedStats,
                    period
                ).catch(error);
            };

        // ==========================================
        // EINGABEN ZURÜCKSETZEN
        // ==========================================

        root.querySelector('#resetFlight').onclick =
            () => {

                if (
                    confirm(
                        'Alle aktuellen Eingaben zurücksetzen?'
                    )
                ) {
                    form.reset();
                    clearDraft(form);
                }
            };

        // ==========================================
        // ABMELDEN
        // ==========================================

        root.querySelector('#logout').onclick =
            async () => {

                saveDraft(form);

                const result = await db.auth.signOut();

                if (result.error) {
                    error(result.error);
                } else {
                    selectedPeriod = 'all';
                    render();
                }
            };

        // ==========================================
        // FLUG SPEICHERN
        // ==========================================

        form.onsubmit = async e => {

            e.preventDefault();

            if (form.dataset.saving) return;

            const f = Object.fromEntries(
                new FormData(form)
            );

            f.country = formatCountry(f.country);

            for (const k of [
                'km',
                'minutes',
                'cost',
                'regular'
            ]) {
                f[k] = Number(f[k]);
            }

            const saveButton =
                form.querySelector('#saveFlight');

            saveDraft(form);

            form.dataset.saving = 'true';

            const fields = [
                ...form.querySelectorAll('input, button')
            ];

            fields.forEach(field => {
                field.disabled = true;
            });

            saveButton.textContent =
                'Wird gespeichert …';

            try {

                const r = await db
                    .from('passport_flights')
                    .insert({
                        ...f,
                        user_id: userId
                    });

                if (r.error) {
                    throw r.error;
                }

            } catch (e) {

                error(e);

                fields.forEach(field => {
                    field.disabled = false;
                });

                saveButton.textContent =
                    'Absolvierten Flug speichern';

                delete form.dataset.saving;

                saveDraft(form);

                return;
            }

            clearDraft(form);

            form.reset();

            await render();
        };

        // ==========================================
        // FLUG LÖSCHEN
        // ==========================================

        root.querySelectorAll('[data-delete]').forEach(b => {

            b.onclick = async () => {

                if (confirm('Flug löschen?')) {

                    const r = await db
                        .from('passport_flights')
                        .delete()
                        .eq('id', b.dataset.delete)
                        .eq('user_id', userId);

                    if (r.error) {
                        error(r.error);
                    } else {
                        render();
                    }
                }
            };
        });

        // ==========================================
        // DATEN EXPORTIEREN
        // ==========================================

        root.querySelector('#exportPassport').onclick =
            () => download(
                new Blob(
                    [JSON.stringify(flights, null, 2)],
                    {
                        type: 'application/json'
                    }
                ),
                'passport.json'
            );

        // ==========================================
        // AUSZEICHNUNGEN MIT QR-CODE
        // ==========================================

        for (const [name, ok] of [

            ['First Flight', stats.flights >= 1],

            ['Explorer', stats.countryCount >= 5],

            ['Adventurer', stats.countryCount >= 10],

            ['Frequent Flyer', stats.flights >= 25],

            ['Flight Master', stats.flights >= 50],

            ['Legend', stats.flights >= 100]

        ]) {

            const b = document.createElement('button');

            b.textContent =
                (ok ? '🏆 ' : '🔒 ') +
                name +
                (ok ? ' · Teilen' : '');

            b.disabled = !ok;

            b.onclick = () => share(name).catch(error);

            const item = document.createElement('div');

            item.style.cssText =
                'display:inline-flex;' +
                'flex-direction:column;' +
                'align-items:center;' +
                'gap:8px;' +
                'margin:6px;' +
                'vertical-align:top';

            item.append(b);

            if (ok) {

                const a = document.createElement('a');

                a.href = 'https://flyhopgo.com/';

                a.setAttribute(
                    'aria-label',
                    'FlyHopGo öffnen'
                );

                const c = document.createElement('canvas');

                c.width = c.height = awardQR.length * 4;

                c.style.cssText =
                    'width:132px;' +
                    'height:auto;' +
                    'max-width:100%;' +
                    'image-rendering:pixelated';

                drawAwardQR(
                    c.getContext('2d'),
                    0,
                    0,
                    4
                );

                a.append(c);

                item.append(a);
            }

            root.querySelector('#awards').append(item);
        }
    }

    // ==========================================
    // DATEI HERUNTERLADEN
    // ==========================================

    function download(blob, name) {

        const a = document.createElement('a');

        const url = URL.createObjectURL(blob);

        a.href = url;
        a.download = name;

        document.body.append(a);

        a.click();

        a.remove();

        setTimeout(
            () => URL.revokeObjectURL(url),
            1000
        );
    }

    // ==========================================
    // BILD TEILEN ODER HERUNTERLADEN
    // ==========================================

    async function shareImage(canvas, filename, title) {

        const blob = await new Promise(resolve =>
            canvas.toBlob(resolve, 'image/png')
        );

        if (!blob) {
            throw new Error(
                'Bild konnte nicht erstellt werden.'
            );
        }

        const file = new File(
            [blob],
            filename,
            {
                type: 'image/png'
            }
        );

        if (navigator.canShare?.({ files: [file] })) {

            try {

                await navigator.share({
                    files: [file],
                    title: title
                });

                return;

            } catch (e) {

                if (e.name === 'AbortError') return;
            }
        }

        download(blob, filename);
    }

    // ==========================================
    // PASSPORT ALS BILD ERSTELLEN
    // GESAMTSTATISTIK ODER MONATSSTATISTIK
    // ==========================================

    async function sharePassport(stats, period = 'all') {

        const c = document.createElement('canvas');

        c.width = 1080;
        c.height = 1080;

        const x = c.getContext('2d');

        // HINTERGRUND

        const gradient = x.createLinearGradient(
            0, 0, 1080, 1080
        );

        gradient.addColorStop(0, '#170d24');
        gradient.addColorStop(0.5, '#39204d');
        gradient.addColorStop(1, '#261432');

        x.fillStyle = gradient;

        x.fillRect(0, 0, 1080, 1080);

        // GOLDENER RAHMEN

        x.strokeStyle = '#eec47a';
        x.lineWidth = 5;

        x.strokeRect(30, 30, 1020, 1020);

        x.strokeStyle = '#8d7045';
        x.lineWidth = 1;

        x.strokeRect(44, 44, 992, 992);

        x.textAlign = 'center';

        // TITEL

        x.fillStyle = '#eec47a';

        x.font = 'bold 64px sans-serif';

        x.fillText(
            'FLYHOPGO',
            540,
            110
        );

        x.font = 'bold 34px sans-serif';

        x.fillText(
            'MY TRAVEL PASSPORT',
            540,
            165
        );

        // AUSGEWÄHLTER ZEITRAUM

        const periodLabel = formatPassportMonth(period);

        x.fillStyle = '#ffffff';

        x.font = 'bold 30px sans-serif';

        x.fillText(
            periodLabel.toUpperCase(),
            540,
            215,
            900
        );

        // TRENNLINIE

        x.strokeStyle = '#eec47a';

        x.lineWidth = 2;

        x.beginPath();

        x.moveTo(220, 240);

        x.lineTo(860, 240);

        x.stroke();

        // STATISTIK-KARTEN

        function statCard(px, py, value, label, symbol) {

            const w = 430;
            const h = 200;

            x.fillStyle = '#442b58';

            x.fillRect(px, py, w, h);

            x.strokeStyle = '#b48e57';

            x.lineWidth = 2;

            x.strokeRect(px, py, w, h);

            const center = px + w / 2;

            x.textAlign = 'center';

            // SYMBOL

            x.fillStyle = '#eec47a';

            x.font = '40px sans-serif';

            x.fillText(
                symbol,
                center,
                py + 48
            );

            // STATISTIKWERT

            x.fillStyle = '#ffffff';

            x.font = 'bold 62px sans-serif';

            x.fillText(
                String(value),
                center,
                py + 125,
                w - 30
            );

            // BESCHRIFTUNG

            x.fillStyle = '#eec47a';

            x.font = '28px sans-serif';

            x.fillText(
                label,
                center,
                py + 172
            );
        }

        // ANZAHL FLÜGE

        statCard(
            90,
            265,
            stats.flights,
            'FLÜGE',
            '✈'
        );

        // BESUCHTE LÄNDER

        statCard(
            560,
            265,
            stats.countryCount,
            'LÄNDER',
            '🌍'
        );

        // FLUGKILOMETER

        statCard(
            90,
            490,
            stats.km.toLocaleString('de-CH'),
            'KILOMETER',
            '↗'
        );

        // FLUGSTUNDEN

        statCard(
            560,
            490,
            stats.hours.toFixed(1),
            'FLUGSTUNDEN',
            '◷'
        );

        // SLOGAN

        x.fillStyle = '#eec47a';

        x.font = 'italic 29px sans-serif';

        x.fillText(
            'Collect countries. Create memories.',
            540,
            745
        );

        // QR-CODE

        const qrScale = 6;

        const qrSize = awardQR.length * qrScale;

        drawAwardQR(
            x,
            540 - qrSize / 2,
            770,
            qrScale
        );

        // WEBSEITE

        x.fillStyle = '#eec47a';

        x.font = 'bold 29px sans-serif';

        x.fillText(
            'flyhopgo.com',
            540,
            1015
        );

        // DATEINAME MIT MONAT

        const filename = period === 'all'
            ? 'flyhopgo-passport-gesamt.png'
            : `flyhopgo-passport-${period}.png`;

        // BILD TEILEN

        await shareImage(
            c,
            filename,
            `Mein FlyHopGo Passport – ${periodLabel}`
        );
    }

    // ==========================================
    // EINZELNE AUSZEICHNUNG TEILEN
    // ==========================================

    async function share(name) {

        const c = document.createElement('canvas');

        c.width = 1080;
        c.height = 1080;

        const x = c.getContext('2d');

        // HINTERGRUND

        x.fillStyle = '#261432';

        x.fillRect(0, 0, 1080, 1080);

        // GOLDENER RAHMEN

        x.strokeStyle = '#eec47a';

        x.lineWidth = 8;

        x.strokeRect(40, 40, 1000, 1000);

        x.textAlign = 'center';

        x.fillStyle = '#eec47a';

        // TITEL

        x.font = 'bold 55px sans-serif';

        x.fillText(
            'FLYHOPGO PASSPORT',
            540,
            180
        );

        // POKAL

        x.font = '150px sans-serif';

        x.fillText(
            '🏆',
            540,
            390
        );

        // AUSZEICHNUNG

        x.font = 'bold 65px sans-serif';

        x.fillText(
            name,
            540,
            510,
            900
        );

        x.font = '38px sans-serif';

        x.fillText(
            'Achievement unlocked',
            540,
            590
        );

        // QR-CODE

        drawAwardQR(
            x,
            540 - Math.floor(awardQR.length * 8 / 2),
            630,
            8
        );

        // WEBSEITE

        x.fillText(
            'flyhopgo.com',
            540,
            970
        );

        await shareImage(
            c,
            'flyhopgo-award-' +
                name.toLowerCase().replace(/\s+/g, '-') +
                '.png',
            name
        );
    }

    // ==========================================
    // PASSPORT STARTEN
    // ==========================================

    await render();

    db.auth.onAuthStateChange((event, session) => {

        const nextUserId =
            session?.user?.id || null;

        const currentUserId =
            user?.id || null;

        if (
            event === 'SIGNED_OUT' ||
            event === 'USER_UPDATED' ||
            (
                event === 'SIGNED_IN' &&
                nextUserId !== currentUserId
            )
        ) {
            setTimeout(
                () => render().catch(error),
                0
            );
        }
    });

})().catch(e => {

    const root = document.getElementById('passportApp');

    if (root) {
        root.textContent = e.message;
    }
});


// ==========================================
// REISE-PARTNERANGEBOTE
// ==========================================

fetch('/api/config')
    .then(r => r.json())
    .then(cfg => {

        const names = {
            booking: 'Hotels',
            hostelworld: 'Hostels',
            getyourguide: 'Aktivitäten',
            airalo: 'eSIM',
            discovercars: 'Mietwagen'
        };

        const links = Object.entries(
            cfg.partners || {}
        ).filter(([k, v]) => {

            try {
                return new URL(v).protocol === 'https:';
            } catch {
                return false;
            }
        });

        if (!links.length) return;

        const main = document.querySelector('main');

        if (!main) return;

        if (document.getElementById('passportPartners')) {
            return;
        }

        const panel = document.createElement('section');

        panel.id = 'passportPartners';

        panel.className = 'panel';

        const h = document.createElement('h2');

        h.textContent = 'Reise-Partnerangebote';

        panel.append(h);

        for (const [k, v] of links) {

            const a = document.createElement('a');

            a.className = 'btn';

            a.href = v;

            a.target = '_blank';

            a.rel = 'sponsored noopener noreferrer';

            a.textContent = names[k] || k;

            panel.append(
                a,
                document.createTextNode(' ')
            );
        }

        const p = document.createElement('p');

        p.textContent =
            'Affiliate-Links: Bei einer Buchung können wir eine Provision erhalten.';

        panel.append(p);

        main.append(panel);

    }).catch(e => {

        console.warn(
            'Partnerangebote nicht verfügbar.',
            e
        );
    });

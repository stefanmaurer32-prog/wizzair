(async () => {
    const root = document.getElementById('passportApp');
    const cfg = await fetch('/api/config').then(r => r.json());

    if (!cfg.url || !cfg.key) {
        root.textContent = 'Passport: Supabase muss zuerst eingerichtet werden.';
        return;
    }

    const db = supabase.createClient(cfg.url, cfg.key);
    let user, flights = [];

    const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[c]));

    // Ländernamen grossschreiben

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
        if (e) alert(e.message);
    }

    // Flughafen-Dropdown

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
                nation.set(city.toLowerCase(), country);
            }
        }

        const requests = await Promise.allSettled(
            ['/api/routes', '/api/radar/graph'].map(async url => {
                const r = await fetch(url);

                if (!r.ok) throw Error(url);

                return r.json();
            })
        );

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
            const city = dest.value.trim();

            const value = nation.get(city.toLowerCase()) ||
                (
                    typeof countries !== 'undefined' &&
                    typeof norm === 'function'
                    ? countries.get(norm(city))
                    : null
                );

            if (value) {
                country.value = formatCountry(value);
            }
        }

        dest.addEventListener('change', fill);
        fill();
    }

    // Automatische Distanz und Flugzeit

    function setupFlightCalculation(form) {
        const a = form.elements.origin;
        const b = form.elements.destination;
        const km = form.elements.km;
        const minutes = form.elements.minutes;

        const status = document.createElement('p');
        status.setAttribute('role', 'status');

        form.insertBefore(status, form.lastElementChild);

        let revision = 0;
        let last = '';
        let manualKm = false;
        let manualMinutes = false;

        km.addEventListener('input', () => manualKm = true);

        minutes.addEventListener(
            'input',
            () => manualMinutes = true
        );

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

            status.textContent = 'Flugdaten werden berechnet …';

            const valid = () =>
                id === revision &&
                a.value.trim() === from &&
                b.value.trim() === to &&
                form.isConnected;

            let distance = null;
            let duration = null;

            try {
                const x = await geocode(from);
                const y = await geocode(to);

                const rad = v => v * Math.PI / 180;

                const h =
                    Math.sin(rad(y[0] - x[0]) / 2) ** 2 +
                    Math.cos(rad(x[0])) *
                    Math.cos(rad(y[0])) *
                    Math.sin(rad(y[1] - x[1]) / 2) ** 2;

                distance = Math.round(
                    6371 * 2 *
                    Math.asin(
                        Math.sqrt(Math.min(1, Math.max(0, h)))
                    )
                );

                if (valid() && !manualKm) {
                    km.value = distance;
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
                            times[Math.floor(times.length / 2)]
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
        }

        for (const field of [a, b]) {
            field.addEventListener('input', () => {
                revision++;
                last = '';
                status.textContent = '';
                km.value = 0;
                minutes.value = 0;
            });

            field.addEventListener(
                'change',
                () => calculate()
            );
        }
    }

    // Passport und Login

    async function render() {
        user = (await db.auth.getUser()).data.user;

        if (!user) {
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

                    <button type="button" id="register">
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

                error(
                    (await db.auth.signInWithPassword(
                        Object.fromEntries(new FormData(f))
                    )).error
                );

                render();
            };

            root.querySelector('#register').onclick =
                async () => {
                    if (f.reportValidity()) {
                        const r = await db.auth.signUp(
                            Object.fromEntries(new FormData(f))
                        );

                        if (r.error) {
                            error(r.error);
                        } else {
                            alert('Bitte bestätige deine E-Mail.');
                        }
                    }
                };

            return;
        }

        // Gespeicherte Flüge laden

        const r = await db
            .from('passport_flights')
            .select('*')
            .eq('user_id', user.id)
            .order('date', { ascending: false });

        if (r.error) {
            root.textContent = r.error.message;
            return;
        }

        flights = r.data || [];

        // Länder vereinheitlichen und alphabetisch sortieren

        const countries = [
            ...new Set(
                flights
                    .map(f => String(f.country || '')
                        .trim()
                        .toLowerCase())
                    .filter(Boolean)
            )
        ].sort((a, b) => a.localeCompare(b));

        const sum = k => flights.reduce(
            (a, f) => a + Number(f[k] || 0),
            0
        );

        // Passport anzeigen

        root.innerHTML = `
            <h2>
                📘 Passport ·
                ${E(user.user_metadata?.full_name || user.email)}
            </h2>

            <button id="logout">Abmelden</button>

            <div class="grid">
                <p>✈ ${flights.length} Flüge</p>
                <p>🌍 ${countries.length} Länder</p>
                <p>${sum('km')} km</p>
                <p>${(sum('minutes') / 60).toFixed(1)} h</p>
            </div>

            <p>
                Vergleichspreis minus Flugkosten (ohne Abo):
                € ${(sum('regular') - sum('cost')).toFixed(2)}
            </p>

            <h3>Länderstempel</h3>

            ${countries.map(c => `
                <span class="tag">
                    🌍 ${E(formatCountry(c))}
                </span>
            `).join(' ')}

            <h3>Auszeichnungen</h3>

            <div id="awards"></div>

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
                    <input name="country" required>
                </label>

                <label>
                    Datum
                    <input
                        name="date"
                        type="date"
                        required
                        max="${new Date().toISOString().slice(0, 10)}"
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
                            step="${['cost', 'regular'].includes(k)
                                ? '0.01'
                                : '1'}"
                            value="0"
                            required
                        >
                    </label>
                `).join('')}

                <button>Absolvierten Flug speichern</button>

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

        // Flughafenauswahl und automatische Berechnung

        setupFlightCalculation(
            root.querySelector('#addFlight')
        );

        setupAirportDropdowns(
            root.querySelector('#addFlight')
        ).catch(() => {});

        // Abmelden

        root.querySelector('#logout').onclick = async () => {
            await db.auth.signOut();
            render();
        };

        // Flug speichern

        root.querySelector('#addFlight').onsubmit =
            async e => {
                e.preventDefault();

                const f = Object.fromEntries(
                    new FormData(e.target)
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

                const r = await db
                    .from('passport_flights')
                    .insert({
                        ...f,
                        user_id: user.id
                    });

                if (r.error) {
                    error(r.error);
                } else {
                    render();
                }
            };

        // Flug löschen

        root.querySelectorAll('[data-delete]').forEach(b => {
            b.onclick = async () => {
                if (confirm('Flug löschen?')) {
                    const r = await db
                        .from('passport_flights')
                        .delete()
                        .eq('id', b.dataset.delete)
                        .eq('user_id', user.id);

                    if (r.error) {
                        error(r.error);
                    } else {
                        render();
                    }
                }
            };
        });

        // Daten exportieren

        root.querySelector('#exportPassport').onclick = () =>
            download(
                new Blob(
                    [JSON.stringify(flights, null, 2)],
                    { type: 'application/json' }
                ),
                'passport.json'
            );

        // Auszeichnungen mit QR-Code

        for (const [name, ok] of [
            ['First Flight', flights.length >= 1],
            ['Explorer', countries.length >= 5],
            ['Adventurer', countries.length >= 10],
            ['Frequent Flyer', flights.length >= 25],
            ['Flight Master', flights.length >= 50],
            ['Legend', flights.length >= 100]
        ]) {
            const b = document.createElement('button');

            b.textContent =
                (ok ? '🏆 ' : '🔒 ') +
                name +
                (ok ? ' · Teilen' : '');

            b.disabled = !ok;
            b.onclick = () => share(name);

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

    // Datei herunterladen

    function download(blob, name) {
        const a = document.createElement('a');

        a.href = URL.createObjectURL(blob);
        a.download = name;
        a.click();

        setTimeout(
            () => URL.revokeObjectURL(a.href),
            1000
        );
    }

    // Integrierter QR-Code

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

    // QR-Code zeichnen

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

    // Auszeichnung als PNG mit QR-Code

    async function share(name) {
        const c = document.createElement('canvas');

        c.width = 1080;
        c.height = 1080;

        const x = c.getContext('2d');

        // Hintergrund

        x.fillStyle = '#261432';
        x.fillRect(0, 0, 1080, 1080);

        // Goldener Rahmen

        x.strokeStyle = '#eec47a';
        x.lineWidth = 8;
        x.strokeRect(40, 40, 1000, 1000);

        x.textAlign = 'center';
        x.fillStyle = '#eec47a';

        // Titel

        x.font = 'bold 55px sans-serif';
        x.fillText('FLYHOPGO PASSPORT', 540, 180);

        // Pokal

        x.font = '150px sans-serif';
        x.fillText('🏆', 540, 390);

        // Auszeichnung

        x.font = 'bold 65px sans-serif';
        x.fillText(name, 540, 510);

        x.font = '38px sans-serif';
        x.fillText('Achievement unlocked', 540, 590);

        // QR-Code

        drawAwardQR(
            x,
            540 - Math.floor(awardQR.length * 8 / 2),
            630,
            8
        );

        // Website

        x.fillText('flyhopgo.com', 540, 970);

        // PNG erstellen

        const blob = await new Promise(r => c.toBlob(r));

        const file = new File(
            [blob],
            'flyhopgo-award.png',
            { type: 'image/png' }
        );

        // Direkt teilen

        if (navigator.canShare?.({ files: [file] })) {
            try {
                await navigator.share({
                    files: [file],
                    title: name
                });

                return;

            } catch (e) {
                if (e.name === 'AbortError') return;
            }
        }

        // Alternativ PNG herunterladen

        download(blob, file.name);
    }

    await render();

    db.auth.onAuthStateChange(
        () => setTimeout(render, 0)
    );

})().catch(e => {
    document.getElementById('passportApp').textContent =
        e.message;
});


// Reise-Partnerangebote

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

        const panel = document.createElement('section');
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
            a.textContent = names[k];

            panel.append(
                a,
                document.createTextNode(' ')
            );
        }

        const p = document.createElement('p');

        p.textContent =
            'Affiliate-Links: Bei einer Buchung können wir eine Provision erhalten.';

        panel.append(p);

        document.querySelector('main').append(panel);
    });

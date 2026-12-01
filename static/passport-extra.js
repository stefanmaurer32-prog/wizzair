
window.setupPassportV12 = function({
    root, db, user, flights, openTab, shareImage, drawAwardQR, initialTab
}) {
    const uid = user.id;

    const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[c]));

    const menus = [
        ['profile', '👤 My Profile'],
        ['plan', '📅 Trip Planner'],
        ['favorite', '♡ Favorites'],
        ['bucket', '🎯 Bucket List'],
        ['diary', '📸 Travel Diary'],
        ['boarding', '🎫 Boarding Passes'],
        ['records', '🥇 Records'],
        ['wrapped', '🎉 Wrapped'],
        ['community', '👥 Community'],
        ['ranking', '📊 Leaderboard'],
        ['reminder', '🔔 Reminders']
    ];

    const q = id => root.querySelector('#' + id);

    const check = r => {
        if (r.error) throw Error(r.error.message);
        return r.data;
    };

    const items = async kind => check(
        await db.from('passport_items')
            .select('*')
            .eq('user_id', uid)
            .eq('kind', kind)
            .order('created_at', { ascending: false })
    );

    const add = async (kind, data) => check(
        await db.from('passport_items')
            .insert({ user_id: uid, kind, data })
    );

    const remove = async id => check(
        await db.from('passport_items')
            .delete()
            .eq('user_id', uid)
            .eq('id', id)
    );

    const safe = fn => async e => {
        try {
            await fn(e);
        } catch (err) {
            alert(err.message);
        }
    };

    const field = (n, l, t = 'text', extra = '') =>
        `<label>${l}
            <input name="${n}" type="${t}" ${extra}>
        </label>`;

    /* DATEIEN */

    const fileData = async f => {
        if (!f || !f.size) return '';

        if (
            f.size > 2000000 ||
            ![
                'image/jpeg',
                'image/png',
                'image/webp',
                'application/pdf'
            ].includes(f.type)
        ) {
            throw Error('Only JPG, PNG, WebP or PDF up to 2 MB.');
        }

        return await new Promise((res, rej) => {
            const r = new FileReader();
            r.onload = () => res(r.result);
            r.onerror = rej;
            r.readAsDataURL(f);
        });
    };

    const validFile = s =>
        /^data:(image\/(jpeg|png|webp)|application\/pdf);base64,[A-Za-z0-9+/=]+$/
            .test(s || '');

    const saveFile = (s, name) => {
        if (!validFile(s)) return;

        const [head, b64] = s.split(',');

        const blob = new Blob(
            [Uint8Array.from(atob(b64), c => c.charCodeAt(0))],
            { type: head.slice(5, -7) }
        );

        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        a.click();

        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };

    /* FLUGHAFEN-DROPDOWNS */

    const airportField = (n, l) =>
        `<label>${l}
            <select name="${n}" required disabled>
                <option value="">Loading airports …</option>
            </select>
        </label>`;

    let airportCache;

    async function airportOptions() {
        if (airportCache) return airportCache;

        const map = new Map();

        const addAirport = (city, country) => {
            if (typeof city !== 'string' || !city.trim()) return;

            city = city.trim();

            const k = city.toLowerCase();
            const old = map.get(k);

            map.set(k, {
                city: old?.city || city,
                country: country || old?.country || ''
            });
        };

        const results = await Promise.allSettled(
            ['/api/routes', '/api/radar/graph'].map(async url => {
                const r = await fetch(url);

                if (!r.ok) throw Error(url);

                return r.json();
            })
        );

        for (const route of results[0].value?.routes || []) {
            for (const city of route) addAirport(city);
        }

        for (const node of results[1].value?.nodes || []) {
            addAirport(node.city, node.country);
        }

        const values = [...map.values()].sort(
            (a, b) => a.city.localeCompare(b.city, 'de')
        );

        if (values.length) airportCache = values;

        return values;
    }

    async function fillAirportFields(form) {
        const fields = [
            ...form.querySelectorAll(
                'select[name=origin],select[name=destination]'
            )
        ];

        if (!fields.length) return;

        const submit = form.querySelector('button');
        submit.disabled = true;

        const values = await airportOptions();

        if (!form.isConnected) return;

        for (const el of fields) {
            el.replaceChildren(
                new Option(
                    values.length
                        ? 'Select airport …'
                        : 'Airport list unavailable – reopen this section',
                    ''
                )
            );

            for (const a of values) {
                el.add(new Option(
                    a.city + (a.country ? ' – ' + a.country : ''),
                    a.city
                ));
            }

            el.disabled = !values.length;
        }

        submit.disabled = !values.length;
    }

    /* FORMULARE */

    const schemas = {
        plan:
            airportField('origin', 'Departure airport') +
            airportField('destination', 'Destination airport') +
            field(
                'departure',
                'Departure time (device time zone)',
                'datetime-local',
                'required'
            ) +
            `<label>Status
                <select name="status">
                    <option>Planned</option>
                    <option>Booked</option>
                </select>
            </label>`,

        favorite:
            airportField('origin', 'Departure airport') +
            airportField('destination', 'Destination airport'),

        bucket:
            airportField('destination', 'Dream destination'),

        diary:
            field('title', 'Title', 'text', 'required') +
            `<label>Notes
                <textarea name="notes" maxlength="3000"></textarea>
            </label>` +
            field(
                'file', 'Photo', 'file',
                'accept="image/jpeg,image/png,image/webp"'
            ),

        boarding:
            field('title', 'Flight / Title', 'text', 'required') +
            field(
                'file', 'Boarding pass', 'file',
                'required accept="image/jpeg,image/png,image/webp,application/pdf"'
            ),

        reminder:
            field('title', 'Reminder', 'text', 'required') +
            field(
                'departure',
                'Date and time (device time zone)',
                'datetime-local',
                'required'
            )
    };

    /* REISEPLANUNG, FAVORITEN UND BUCKET LIST */

    async function list(kind) {
        const p = q('v12-' + kind);
        const rows = await items(kind);

        if (!p.isConnected) return;

        p.innerHTML = `
            <h3>${E(menus.find(m => m[0] === kind)[1])}</h3>

            ${kind === 'reminder'
                ? '<p>Reminders are visible in your account; no background notifications.</p>'
                : ''}

            <form>
                ${schemas[kind]}
                <button>Save</button>
            </form>

            <div class="v12-list"></div>
        `;

        const form = p.querySelector('form');

        fillAirportFields(form).catch(err => alert(err.message));

        form.onsubmit = safe(async e => {
            e.preventDefault();

            const d = Object.fromEntries(new FormData(form));

            if (
                ['plan', 'favorite'].includes(kind) &&
                (!d.origin || !d.destination || d.origin === d.destination)
            ) {
                throw Error(
                    'Please select two different airports.'
                );
            }

            if (kind === 'bucket' && !d.destination) {
                throw Error('Please select a destination.');
            }

            if (kind === 'favorite') {
                d.route = d.origin + ' → ' + d.destination;
            }

            if (d.file) {
                d.filename = d.file.name;
                d.file = await fileData(d.file);
            }

            if (d.departure) {
                d.departure = new Date(d.departure).toISOString();
            }

            await add(kind, d);
            await list(kind);
        });

        const out = p.querySelector('.v12-list');

        for (const row of rows) {
            const d = row.data;
            const a = document.createElement('article');

            a.className = 'result';

            a.innerHTML = `
                <strong>
                    ${E(d.title || d.route || d.destination)}
                </strong>

                <p>${E(
                    d.origin
                        ? d.origin + ' → ' + d.destination
                        : d.notes || ''
                )}</p>

                <p>${E(
                    d.departure
                        ? new Date(d.departure).toLocaleString('en-GB')
                        : ''
                )} ${E(({Geplant:'Planned',Gebucht:'Booked'})[d.status] || d.status || '')}</p>
            `;

            if (kind === 'plan') {
                const hours =
                    (Date.parse(d.departure) - Date.now()) / 3600000;

                const info = document.createElement('p');

                info.textContent =
                    hours > 72
                        ? 'Booking window opens in ' +
                          Math.ceil(hours - 72) + ' hours'
                        : hours >= 3
                            ? 'AYCF booking window open – check seats'
                            : 'Booking window closed';

                a.append(info);

                const b = document.createElement('button');

                b.textContent = '📘 Add to Passport';

                b.onclick = () => {
                    openTab('passport');

                    const f = q('addFlight');

                    f.elements.origin.value = d.origin;
                    f.elements.destination.value = d.destination;
                    f.elements.date.value = d.departure.slice(0, 10);

                    f.dispatchEvent(new Event('input'));
                    f.scrollIntoView();
                };

                a.append(b);
            }

            if (validFile(d.file)) {
                const b = document.createElement('button');

                b.textContent = 'Open / save file';

                b.onclick = () =>
                    saveFile(d.file, d.filename || 'datei');

                a.append(b);
            }

            const del = document.createElement('button');

            del.textContent = 'Delete';

            del.onclick = safe(async () => {
                if (confirm('Delete entry?')) {
                    await remove(row.id);
                    await list(kind);
                }
            });

            a.append(del);
            out.append(a);
        }
    }

    /* PERSÖNLICHES PROFIL */

    async function profile() {
        const p = q('v12-profile');
        let old;
        try { old = (await items('profile'))[0]; } catch (e) {
            const msg = document.createElement("p"); msg.textContent = "Profile could not be loaded: " + e.message; p.prepend(msg); return;
        }
        if (!p.isConnected) return;
        const d = old?.data || {};
        const accountSettings = root.querySelector('#passport-panel-settings');
        if (accountSettings) accountSettings.remove();

        p.innerHTML =
            '<h3>My Profile</h3><form>' +

            field(
                'nickname',
                'Username',
                'text',
                'required maxlength="60"'
            ) +

            `<label>Home Airport
                <select name="home">
                    <option value="">Select airport …</option>
                </select>
            </label>` +

            field(
                'file',
                'Private profile photo',
                'file',
                'accept="image/jpeg,image/png,image/webp"'
            ) +

            `<label>
                <input style="width:auto"
                    type="checkbox" name="public_profile">
                Public profile
            </label>

            <label>
                <input style="width:auto"
                    type="checkbox" name="ranking">
                Leaderboard (optional)
            </label>

            <button>Save</button>
            </form>

            <div id="v12-profile-link"></div>`;

        if (accountSettings) { accountSettings.hidden = false; p.append(accountSettings); }
        const f = p.querySelector('form');

        f.elements.nickname.value = d.nickname || '';

        const home = f.elements.home;
        const airports = new Map();

        const addAirport = (city, country) => {
            if (typeof city !== 'string' || !city.trim()) return;

            city = city.trim();

            const key = city.toLowerCase();
            const prev = airports.get(key);

            airports.set(key, {
                city: prev?.city || city,
                country: country || prev?.country || ''
            });
        };

        const sources = await Promise.allSettled(
            ['/api/routes', '/api/radar/graph'].map(async url => {
                const r = await fetch(url);

                if (!r.ok) throw Error(url);

                return r.json();
            })
        );

        for (const route of sources[0].value?.routes || []) {
            for (const city of route) addAirport(city);
        }

        for (const node of sources[1].value?.nodes || []) {
            addAirport(node.city, node.country);
        }

        if (
            d.home &&
            !airports.has(String(d.home).toLowerCase())
        ) {
            addAirport(d.home);
        }

        for (const a of [...airports.values()].sort(
            (a, b) => a.city.localeCompare(b.city, 'de')
        )) {
            home.add(new Option(
                a.city + (a.country ? ' – ' + a.country : ''),
                a.city
            ));
        }

        home.value =
            airports.get(String(d.home || '').toLowerCase())?.city || '';

        if (!airports.size) {
            home.options[0].textContent =
                'Airport list unavailable – reopen this section';
        }

        for (const k of ['public_profile', 'ranking']) {
            f.elements[k].checked = !!d[k];
        }

        if (validFile(d.file) && d.file.startsWith('data:image/')) {
            const im = document.createElement('img');

            im.src = d.file;

            im.style.cssText =
                'width:90px;height:90px;object-fit:cover;border-radius:50%';

            p.prepend(im);
        }

        if (d.public_profile) {
            q('v12-profile-link').textContent =
                location.origin + '/?traveller=' + uid;
        }

        f.onsubmit = safe(async e => {
            e.preventDefault();

            const v = Object.fromEntries(new FormData(f));

            v.file = v.file.size
                ? await fileData(v.file)
                : d.file || '';

            v.public_profile = f.elements.public_profile.checked;
            v.ranking = f.elements.ranking.checked;

            check(await db.from('passport_public').upsert({
                user_id: uid,
                nickname: v.nickname,
                home: v.home,
                public_profile: v.public_profile,
                ranking: v.ranking
            }));

            if (old) {
                check(await db.from('passport_items')
                    .update({ data: v })
                    .eq('id', old.id));
            } else {
                await add('profile', v);
            }

            await profile();
        });
    }

    /* PERSÖNLICHE REKORDE */

    function records() {
        const p = q('v12-records');

        const best = (k, dir) => [...flights]
            .filter(f => Number(f[k]) > 0)
            .sort((a, b) =>
                dir * (Number(a[k]) - Number(b[k]))
            )[0];

        p.innerHTML =
            '<h3>Personal Records</h3>' +

            [
                ['Longest flight', best('km', -1), 'km'],
                ['Shortest flight', best('km', 1), 'km'],
                ['Cheapest recorded flight', best('cost', 1), 'cost']
            ].map(([l, f, k]) => `
                <p>${l}: ${
                    f
                        ? E(f.origin + ' → ' + f.destination) +
                          ' · ' + E(f[k]) +
                          (k === 'km' ? ' km' : ' EUR')
                        : '–'
                }</p>
            `).join('');
    }

    /* FLYHOPGO WRAPPED */

    function wrapped() {
        const p = q('v12-wrapped');

        p.innerHTML = `
            <h3>FlyHopGo Wrapped</h3>
            <select></select>
            <button>Share yearly recap</button>
        `;

        const s = p.querySelector('select');

        for (const y of [...new Set([
            String(new Date().getFullYear()),
            ...flights.map(f => f.date.slice(0, 4))
        ])].sort().reverse()) {
            s.add(new Option(y, y));
        }

        p.querySelector('button').onclick = safe(async () => {
            const a = flights.filter(f => f.date.startsWith(s.value));

            const c = document.createElement('canvas');

            c.width = c.height = 1080;

            const x = c.getContext('2d');

            x.fillStyle = '#261432';
            x.fillRect(0, 0, 1080, 1080);

            x.fillStyle = '#eec47a';
            x.textAlign = 'center';
            x.font = 'bold 55px sans-serif';

            [
                'FLYHOPGO',
                'MY TRAVEL YEAR ' + s.value,
                a.length + ' flights',
                new Set(a.map(f => f.country.toLowerCase())).size + ' countries',
                a.reduce((n, f) => n + Number(f.km), 0)
                    .toLocaleString('en-GB') + ' km',
                (a.reduce((n, f) => n + Number(f.minutes), 0) / 60)
                    .toFixed(1) + ' hours'
            ].forEach((t, i) => {
                x.fillText(t, 540, 110 + i * 105, 1000);
            });

            drawAwardQR(x, 441, 760, 6);

            await shareImage(
                c,
                'flyhopgo-' + s.value + '.png',
                'FlyHopGo Wrapped'
            );
        });
    }

    /* COMMUNITY */

    async function community() {
        const p = q('v12-community');

        const rows = check(
            await db.from('passport_posts')
                .select('*')
                .order('created_at', { ascending: false })
                .limit(100)
        );

        p.innerHTML = `
            <h3>Community</h3>

            <p>
                Posts are visible to signed-in members.
                Do not publish private travel documents.
            </p>

            <form>
                <textarea name="body" required maxlength="1000"></textarea>
                <button>Publish</button>
            </form>
        `;

        p.querySelector('form').onsubmit = safe(async e => {
            e.preventDefault();

            const d = (await items('profile'))[0]?.data;

            if (!d?.nickname) {
                throw Error(
                    'Please save a username in your profile first.'
                );
            }

            check(await db.from('passport_posts').insert({
                user_id: uid,
                nickname: d.nickname,
                body: e.target.elements.body.value
            }));

            await community();
        });

        for (const r of rows) {
            const a = document.createElement('article');

            a.className = 'result';

            a.innerHTML = `
                <strong>${E(r.nickname)}</strong>
                <p>${E(r.body)}</p>
            `;

            const b = document.createElement('button');

            b.textContent = r.user_id === uid
                ? 'Delete'
                : 'Report';

            b.onclick = safe(async () => {
                if (r.user_id === uid) {
                    check(await db.from('passport_posts')
                        .delete()
                        .eq('id', r.id));

                    await community();
                } else {
                    check(await db.from('passport_reports').insert({
                        user_id: uid,
                        post_id: r.id
                    }));

                    alert('Report saved.');
                }
            });

            a.append(b);
            p.append(a);
        }
    }

    /* RANGLISTE */

    async function ranking() {
        const p = q('v12-ranking');

        const rows = check(
            await db.rpc('passport_leaderboard')
        );

        p.innerHTML =
            '<h3>Leaderboard</h3>' +
            '<p>Optional participation. Self-reported flights, not verified.</p>' +

            rows.map((r, i) =>
                `<p>${i + 1}. ${E(r.nickname)} · ${E(r.flights)} flights</p>`
            ).join('');
    }

    /* MENÜ */

    const nav = root.querySelector('.passport-tabs');

    for (const [id, label] of menus) {
        const b = document.createElement('button');

        b.type = 'button';
        b.dataset.passportTab = id;
        b.textContent = label;

        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', 'false');

        nav.append(b);

        const p = document.createElement('section');

        p.dataset.passportPanel = id;
        p.id = 'v12-' + id;
        p.hidden = true;

        root.append(p);

        b.onclick = () => {
            openTab(id);

            root.querySelectorAll('[data-passport-tab]').forEach(t =>
                t.setAttribute('aria-selected', String(t === b))
            );

            root.querySelectorAll('[data-passport-panel]').forEach(t =>
                t.hidden = t !== p
            );

            const fn = schemas[id]
                ? () => list(id)
                : ({
                    profile,
                    records,
                    wrapped,
                    community,
                    ranking
                })[id];

            safe(fn)();
        };
    }

    const profileTab = nav.querySelector('[data-passport-tab=profile]');
    nav.prepend(profileTab);
    nav.querySelector('[data-passport-tab=settings]')?.remove();
    /* MOBILE MENU */

    const select = document.createElement('select');

    select.className = 'v12-mobile';

    select.setAttribute('aria-label', 'Passport menu');

    for (const b of nav.querySelectorAll('button')) {
        select.add(new Option(
            b.textContent,
            b.dataset.passportTab
        ));
    }

    select.onchange = () => {
        nav.querySelector(
            `[data-passport-tab="${select.value}"]`
        ).click();
    };

    nav.before(select);

    select.value =
        root.querySelector('[data-passport-tab][aria-selected=true]')
            ?.dataset.passportTab || 'passport';

    nav.addEventListener('click', e => {
        if (e.target.dataset.passportTab) {
            select.value = e.target.dataset.passportTab;
        }
    });

    /* DESIGN UND BUTTON-ABSTÄNDE */

    const css = document.createElement('style');

    css.textContent = `
        @media(max-width:650px) {
            #passportApp .passport-tabs {
                display:none;
            }
        }

        @media(min-width:651px) {
            #passportApp .v12-mobile {
                display:none;
            }
        }

        #passportApp textarea {
            width:100%;
            min-height:90px;
        }

        /* Space between profile Save and Sign out */
        #passportApp #v12-profile #passport-panel-settings {
            margin-top:16px;
        }
        #passportApp #v12-profile #logout {
            margin-top:16px;
        }

        /* Abstand der Buttons in der Trip Planner */

        #passportApp #v12-plan .result button {
            margin-right:12px;
            margin-top:10px;
            margin-bottom:5px;
        }

        #passportApp #v12-plan .result button:last-child {
            margin-right:0;
        }

        /* Buttons auf kleinen Smartphones */

        @media(max-width:480px) {
            #passportApp #v12-plan .result button {
                width:100%;
                margin-right:0;
                margin-top:10px;
                margin-bottom:5px;
            }
        }
    `;

    root.append(css);

    /* PDF EXPORT */

    const settings = root.querySelector(
        '[data-passport-panel="settings"]'
    );

    const pdf = document.createElement('button');

    pdf.textContent = 'Print flight log as PDF';

    pdf.onclick = () => {
        const w = window.open('', '_blank');

        if (!w) return alert('Please allow pop-ups.');

        w.document.write(
            '<title>FlyHopGo Flight log</title>' +
            '<h1>FlyHopGo Flight log</h1>' +

            flights.map(f =>
                `<p>${E(f.date)} · ${E(f.origin)} → ${E(f.destination)}</p>`
            ).join('')
        );

        w.document.close();
        w.print();
    };

    settings.append(pdf);
    settings.removeAttribute('data-passport-panel');
    settings.removeAttribute('aria-labelledby');
    settings.hidden = false;
    q('v12-profile').append(settings);

    /* AYCF ABO */

    const abo = q('aboForm');
    const avg = document.createElement('p');

    const fee = Number(
        user.user_metadata?.passport_abo_eur
    );

    avg.textContent =
        flights.length && Number.isFinite(fee)

            ? 'Average per flight including subscription: € ' +
              (
                  (
                      fee +
                      flights.reduce(
                          (n, f) => n + Number(f.cost || 0), 0
                      )
                  ) / flights.length
              ).toFixed(2)

            : 'Enter subscription costs to see the average.';

    abo.after(avg);

    const dates = document.createElement('div');

    dates.innerHTML =
        field('start', 'Subscription start', 'date') +
        field('end', 'Subscription end', 'date') +
        '<button type="button">Save subscription period</button><p></p>';

    abo.after(dates);

    for (const k of ['start', 'end']) {
        dates.querySelector(`[name=${k}]`).value =
            user.user_metadata?.['passport_abo_' + k] || '';
    }

    const end = dates.querySelector('[name=end]');

    dates.querySelector('p').textContent =
        end.value
            ? 'Days remaining: ' +
              Math.max(
                  0,
                  Math.ceil(
                      (Date.parse(end.value) - Date.now()) / 86400000
                  )
              )
            : '';

    dates.querySelector('button').onclick = safe(async () => {
        check(await db.auth.updateUser({
            data: {
                passport_abo_start:
                    dates.querySelector('[name=start]').value,

                passport_abo_end:
                    end.value
            }
        }));

        alert('Saved.');
    });

    /* ROUTEN IM KONTO SPEICHERN */

    window.flyhopgoSavePlan = async route => {
        const session = check(await db.auth.getUser());

        if (session.user?.id !== uid) return;

        await add('favorite', {
            route: route.join(' → ')
        });

        alert('Saved to your account.');
    };

    /* ERINNERUNGEN */

    const reminder = document.createElement('p');

    reminder.textContent =
        'Reminders are visible in your account; no background notifications.';

    root.querySelector('#v12-reminder').append(reminder);
    const target = [...nav.querySelectorAll('[data-passport-tab]')].find(b => b.dataset.passportTab === initialTab) || profileTab;
    target.click();
};

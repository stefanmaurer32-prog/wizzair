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


// VERFÜGBARE MONATE ERMITTELN

function getPassportMonths() {

    return [
        ...new Set(
            flights
                .map(f => String(f.date || '').slice(0, 7))
                .filter(m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m))
        )
    ].sort().reverse();
}


// MONAT UND JAHR FORMATIEREN

function formatPassportMonth(period) {

    if (period === 'all') {
        return 'Gesamte Reisezeit';
    }

    const [year, month] = period.split('-').map(Number);

    return new Intl.DateTimeFormat('de-CH', {
        month: 'long',
        year: 'numeric'
    }).format(new Date(year, month - 1, 1));
}

# FlyHopGo 4 – Entwicklungsstand
Bestehende Dateien ersetzen, inklusive static-Ordner (die alte Datei namens static muss gelöscht werden). Render Build/Start bleiben unverändert. Gunicorn Timeout bei Bedarf auf 60 Sekunden erhöhen.

Supabase: SQL Editor öffnen und supabase.sql einmal ausführen. Authentication: Google aktivieren, OAuth Client ID und Secret dort hinterlegen. Google Redirect URI aus Supabase übernehmen. Site URL https://flyhopgo.com und Redirect URL https://flyhopgo.com/ zulassen. Render Environment: SUPABASE_URL und SUPABASE_PUBLISHABLE_KEY setzen. Keine Service-Role-Schlüssel im Browser.

Partner: optionale Render-Variablen AFFILIATE_BOOKING, AFFILIATE_HOSTELWORLD, AFFILIATE_GETYOURGUIDE, AFFILIATE_AIRALO, AFFILIATE_DISCOVERCARS mit genehmigten HTTPS-Partnerlinks. Ohne Links wird kein Partnerbereich gezeigt.

Grenzen: Anywhere liefert bewusst nur bis zu vier direkte Strecken pro Anfrage, keine vollständige Suche oder Wildcard-Umsteigeverbindungen. Kalender zeigt die geladenen Verbindungen als Tagesliste. Passport speichert manuell erfasste Flüge und Distanzen; keine automatische Karte, QR-Codes, öffentlichen Links, Admin-Oberfläche, Kontolöschung oder vollständige Übersetzung. SEO-Grundlagen vorhanden, keine dynamischen Landingpages oder Guide. Externe Radar-API und OAuth nicht live getestet. Vor Veröffentlichung Nutzungsrechte, Datenschutz und Kontolöschung klären.

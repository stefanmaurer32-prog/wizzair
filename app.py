
from flask import Flask, jsonify, render_template
from urllib.request import Request, urlopen
from io import BytesIO
from datetime import datetime
from zoneinfo import ZoneInfo
import pdfplumber
import time
import re

app = Flask(__name__)

from aycf_radar import radar_bp
app.register_blueprint(radar_bp)

URL = 'https://multipass.wizzair.com/aycf-availability.pdf'

cache = {
    'at': 0,
    'routes': [],
    'period': '',
    'updated': ''
}


def fetch_routes():
    if cache['routes'] and time.time() - cache['at'] < 3600:
        return cache

    req = Request(
        URL,
        headers={
            'User-Agent': 'Mozilla/5.0 WizzRouteExplorer/1.0'
        }
    )

    with urlopen(req, timeout=25) as response:
        raw = response.read(5_000_000)

    routes = set()

    with pdfplumber.open(BytesIO(raw)) as pdf:
        for page in pdf.pages:
            for table in page.extract_tables():
                for row in table:
                    cells = [
                        re.sub(r'\s+', ' ', str(c or '')).strip()
                        for c in row
                    ]

                    for i in range(0, len(cells) - 1, 2):
                        a, b = cells[i:i + 2]

                        if (
                            a and b
                            and a.lower() not in (
                                'departure city',
                                'departure'
                            )
                            and b.lower() not in (
                                'arrival city',
                                'arrival'
                            )
                            and len(a) < 65
                            and len(b) < 65
                        ):
                            routes.add((a, b))

    if not routes:
        raise ValueError(
            'Keine Strecken aus PDF extrahierbar'
        )

    now = datetime.now(
        ZoneInfo('Europe/Zurich')
    )

    cache.update(
        at=time.time(),
        routes=sorted(routes),
        period='',
        updated=now.strftime('%d.%m.%Y, %H:%M Uhr')
    )

    return cache


@app.get('/health')
def health():
    return jsonify({'status': 'ok'})


@app.get('/')
def index():
    return render_template('index.html')


@app.get('/api/routes')
def api_routes():
    try:
        data = fetch_routes()

        return jsonify({
            'routes': data['routes'],
            'period': data['period'],
            'updated': data['updated'],
            'source': URL,
            'count': len(data['routes']),
            'note': (
                'Streckenliste, keine einzelnen Flugzeiten '
                'oder garantierten Abo-Sitze'
            )
        })

    except Exception as exc:
        return jsonify({
            'error': str(exc),
            'source': URL
        }), 503


import os
from flask import Response

@app.get('/api/config')
def config():
    return jsonify(url=os.getenv('SUPABASE_URL',''),key=os.getenv('SUPABASE_PUBLISHABLE_KEY',''),partners={k:os.getenv('AFFILIATE_'+k.upper(),'') for k in ['booking','hostelworld','getyourguide','airalo','discovercars']})

@app.get('/robots.txt')
def robots():
    return Response('User-agent: *\nDisallow: /api/\nSitemap: https://flyhopgo.com/sitemap.xml\n',mimetype='text/plain')

@app.get('/sitemap.xml')
def sitemap():
    return Response('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://flyhopgo.com/</loc></url></urlset>',mimetype='application/xml')

import requests
from flask import request
from uuid import UUID

@app.post('/api/passport/delete-account')
def delete_passport_account():
    token = request.headers.get('Authorization', '')
    if not token.startswith('Bearer '):
        return jsonify(error='Nicht angemeldet.'), 401
    url = os.getenv('SUPABASE_URL','').rstrip('/')
    public = os.getenv('SUPABASE_PUBLISHABLE_KEY','')
    secret = os.getenv('SUPABASE_SERVICE_ROLE_KEY','')
    if not all((url,public,secret)):
        return jsonify(error='Kontolöschung nicht eingerichtet.'),503
    try:
        r = requests.get(url+'/auth/v1/user',headers={'apikey':public,'Authorization':token},timeout=15)
        if not r.ok: return jsonify(error='Anmeldung ungültig.'),401
        uid = str(UUID(r.json()['id']))
        r = requests.delete(url+'/auth/v1/admin/users/'+uid,headers={'apikey':secret,'Authorization':'Bearer '+secret},json={'should_soft_delete':False},timeout=20)
        if not r.ok: return jsonify(error='Kontolöschung fehlgeschlagen.'),502
        return jsonify(success=True)
    except (requests.RequestException,ValueError,KeyError):
        return jsonify(error='Kontolöschung derzeit nicht möglich.'),503

if __name__ == '__main__':
    app.run(port=5000)

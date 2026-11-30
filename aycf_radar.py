
"""
AYCF Radar integration for existing FlyHopGo Flask app.

Register:
from aycf_radar import radar_bp
app.register_blueprint(radar_bp)
"""

import time
import threading
import requests

from flask import Blueprint, jsonify, request

radar_bp = Blueprint('radar', __name__)

BASE = 'https://aycfradar.com/api'

CACHE = {}
LOCK = threading.Lock()

TTL = {
    'status': 120,
    'graph': 600,
    'flights': 90,
    'connections': 90
}


def radar_get(endpoint, params=None):
    params = params or {}

    key = (
        endpoint,
        tuple(sorted(params.items()))
    )

    now = time.monotonic()

    with LOCK:
        hit = CACHE.get(key)

        if hit and now - hit[0] < TTL[endpoint]:
            return hit[1]

    response = requests.get(
        BASE + '/' + endpoint,
        params=params,
        timeout=12,
        headers={
            'Accept': 'application/json',
            'User-Agent': 'FlyHopGo/1.0'
        }
    )

    response.raise_for_status()

    payload = response.json()

    if not isinstance(payload, dict):
        raise ValueError(
            'Unexpected response from data provider'
        )

    with LOCK:
        CACHE[key] = (now, payload)

    return payload


def failure(exc):
    return jsonify({
        'error': (
            'AYCF Radar is temporarily unavailable. '
            'Please try again.'
        )
    }), 502


@radar_bp.get('/api/radar/status')
def status():
    try:
        return jsonify(radar_get('status'))

    except (requests.RequestException, ValueError) as exc:
        return failure(exc)


@radar_bp.get('/api/radar/graph')
def graph():
    try:
        return jsonify(radar_get('graph'))

    except (requests.RequestException, ValueError) as exc:
        return failure(exc)


@radar_bp.get('/api/radar/flights')
def flights():
    origin = request.args.get(
        'from', ''
    ).strip()

    dest = request.args.get(
        'to', ''
    ).strip()

    if (
        not origin
        or not dest
        or len(origin) > 120
        or len(dest) > 120
    ):
        return jsonify({
            'error': (
                'Choose a valid departure '
                'and destination.'
            )
        }), 400

    try:
        return jsonify(
            radar_get(
                'flights',
                {
                    'from': origin,
                    'to': dest
                }
            )
        )

    except (requests.RequestException, ValueError) as exc:
        return failure(exc)


@radar_bp.get('/api/radar/connections')
def connections():
    origin = request.args.get(
        'from', ''
    ).strip()

    dest = request.args.get(
        'to', ''
    ).strip()

    stops = request.args.get(
        'stops', '1'
    )

    if (
        not origin
        or not dest
        or len(origin) > 120
        or len(dest) > 120
        or stops not in ('1', '2')
    ):
        return jsonify({
            'error': (
                'Choose two cities '
                'and 1 or 2 stops.'
            )
        }), 400

    try:
        return jsonify(
            radar_get(
                'connections',
                {
                    'from': origin,
                    'to': dest,
                    'stops': stops
                }
            )
        )

    except (requests.RequestException, ValueError) as exc:
        return failure(exc)

# Bounded searches, including wildcard connections.
@radar_bp.get('/api/radar/search')
def search():
    from concurrent.futures import ThreadPoolExecutor
    from collections import deque
    origin = request.args.get('from', '').strip()
    dest = request.args.get('to', '').strip()
    stops = request.args.get('stops', '2')
    if not origin or not dest or max(len(origin), len(dest)) > 120 or stops not in ('0','1','2'):
        return jsonify(error='Invalid search'), 400
    wildcard = '__any__' in (origin, dest)
    limit = 12
    try:
        if wildcard:
            nodes = radar_get('graph').get('nodes', [])
            adjacency = {n['city']: [d for d in n.get('dests', []) if isinstance(d, str)]
                         for n in nodes if isinstance(n, dict) and n.get('city')}
            if not any(adjacency.values()):
                return jsonify(error='Radar graph has no usable route edges'), 502
            starts = sorted(adjacency) if origin == '__any__' else [origin]
            # Round-robin by origin and breadth-first by number of legs.
            def candidates(start):
                queue = deque([(start,)])
                seen = {start}
                while queue:
                    path = queue.popleft()
                    if len(path) > 1 and (dest == '__any__' or path[-1] == dest):
                        yield (start, path[-1])
                    if len(path) <= int(stops) + 1:
                        for nxt in adjacency.get(path[-1], []):
                            if nxt not in seen:
                                seen.add(nxt)
                                queue.append(path + (nxt,))
            active = deque(iter(candidates(a)) for a in starts)
            pairs = []
            while active and len(pairs) < limit:
                it = active.popleft()
                pair = next(it, None)
                if pair is not None:
                    pairs.append(pair)
                    active.append(it)
        else:
            pairs = [(origin, dest)]

        def query(pair):
            a, b = pair
            params = {'from': a, 'to': b}
            try:
                if stops != '0':
                    data = radar_get('connections', dict(params, stops=stops))
                    rows = [c for c in data.get('connections', [])
                            if isinstance(c, dict) and 1 <= len(c.get('legs', [])) <= int(stops)+1]
                    return rows, False
                data = radar_get('flights', params)
                return [{'legs': [dict(f, **{'from': a, 'to': b,
                         'dep': f.get('dep') or f.get('time')})],
                         'totalMin': f.get('durMin')} for f in data.get('flights', [])
                         if isinstance(f, dict)], False
            except (requests.RequestException, ValueError, TypeError):
                return [], True

        with ThreadPoolExecutor(max_workers=6) as pool:
            results = list(pool.map(query, pairs))
        if results and all(failed for _, failed in results):
            return jsonify(error='Radar queries failed; please try again'), 502
        return jsonify(connections=[c for batch, _ in results for c in batch],
                       partial=wildcard or any(f for _, f in results),
                       estimated=True, queriedPairs=len(pairs))
    except (requests.RequestException, ValueError, KeyError, TypeError) as exc:
        return failure(exc)

#!/usr/bin/env python3
"""Regenerate lib/timeZoneCountries.json from the IANA tz database.

The parent app finds the phone's country offline from its time zone
(DEVSPEC §6A.1, issue #55). This script maps every IANA zone ID to an
ISO 3166-1 alpha-2 country code:

- every zone in tzdata's zone.tab;
- every legacy link name (for example Asia/Calcutta, which older Android
  phones still report) whose zone data is byte-identical to zones of
  exactly one country.

Needs Python 3.9+ and the `tzdata` package (`pip install tzdata`).
Run from the repository root:

    python scripts/generate-timezone-countries.py
"""

import collections
import json
import os

import tzdata

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'lib', 'timeZoneCountries.json')
ZONEINFO = os.path.join(os.path.dirname(tzdata.__file__), 'zoneinfo')


def read_zone(name):
    with open(os.path.join(ZONEINFO, *name.split('/')), 'rb') as fh:
        return fh.read()


def main():
    zones = {}
    with open(os.path.join(ZONEINFO, 'zone.tab'), encoding='utf8') as fh:
        for line in fh:
            if line.startswith('#') or not line.strip():
                continue
            country, _coords, zone = line.split('\t')[:3]
            zones[zone.strip()] = country

    countries_by_data = collections.defaultdict(set)
    for zone, country in zones.items():
        countries_by_data[read_zone(zone)].add(country)

    links = {}
    for folder, _dirs, files in os.walk(ZONEINFO):
        for name in files:
            rel = os.path.relpath(os.path.join(folder, name), ZONEINFO).replace('\\', '/')
            if rel in zones or '.' in name or '/' not in rel:
                continue
            if rel.startswith(('Etc/', 'posix', 'right')):
                continue
            countries = countries_by_data.get(read_zone(rel))
            if countries and len(countries) == 1:
                links[rel] = next(iter(countries))

    table = dict(sorted({**zones, **links}.items()))
    out = {
        'note': (
            'IANA time zone ID -> ISO 3166-1 alpha-2 country. Generated from the '
            'tzdata zone.tab (plus legacy link names whose zone data matches exactly '
            'one country) by scripts/generate-timezone-countries.py. Used by '
            "lib/deviceLocale.ts to find the phone's country offline (DEVSPEC 6A.1)."
        ),
        'zones': table,
    }
    with open(OUT, 'w', encoding='utf8', newline='\n') as fh:
        json.dump(out, fh, indent=1, ensure_ascii=False)
        fh.write('\n')
    print(f'{len(table)} zones written to {OUT}')


if __name__ == '__main__':
    main()

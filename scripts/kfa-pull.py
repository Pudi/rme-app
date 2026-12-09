#!/usr/bin/env python3
"""Menarik Kamus Farmasi & Alat Kesehatan (KFA v2, SATUSEHAT) dan menyusunnya menjadi CSV siap impor CTS.

Kredensial dibaca dari variabel lingkungan (JANGAN ditulis ke berkas/repo):
  SATUSEHAT_CLIENT_ID, SATUSEHAT_CLIENT_SECRET   [SATUSEHAT_ENV=production|sandbox, default production]

Langkah (hasil antara disimpan di --work agar bisa dilanjutkan bila terputus):
  list   <farmasi|alkes>   tarik seluruh produk (halaman 1000 baris)  -> <work>/list-<tipe>.jsonl
  detail                   untuk 1 produk wakil per template farmasi, ambil ATC + rute -> <work>/detail-farmasi.jsonl
  build                    susun import-data/cts/KFA.csv dan ATC.csv
Contoh: python3 scripts/kfa-pull.py --work /tmp/kfa list farmasi && ... detail && ... build
"""
import argparse, csv, json, os, ssl, sys, time, urllib.parse, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor

ENV = os.environ.get('SATUSEHAT_ENV', 'production')
BASE = {'production': 'https://api-satusehat.kemkes.go.id', 'sandbox': 'https://api-satusehat-stg.dto.kemkes.go.id'}[ENV]
CTX = ssl.create_default_context()
_tok = {'v': None, 't': 0}

def token(force=False):
    if _tok['v'] and not force and time.time() - _tok['t'] < 3000: return _tok['v']
    body = urllib.parse.urlencode({'client_id': os.environ['SATUSEHAT_CLIENT_ID'], 'client_secret': os.environ['SATUSEHAT_CLIENT_SECRET']}).encode()
    r = urllib.request.Request(f'{BASE}/oauth2/v1/accesstoken?grant_type=client_credentials', body, {'Content-Type': 'application/x-www-form-urlencoded'})
    _tok['v'] = json.load(urllib.request.urlopen(r, timeout=40, context=CTX))['access_token']; _tok['t'] = time.time(); return _tok['v']

def get(path, tries=6):
    for i in range(tries):
        try:
            r = urllib.request.Request(BASE + path, headers={'Authorization': 'Bearer ' + token()})
            return json.load(urllib.request.urlopen(r, timeout=90, context=CTX))
        except urllib.error.HTTPError as e:
            if e.code == 401: token(True)
            elif e.code == 404: return None
            elif e.code not in (429, 500, 502, 503, 504): raise
        except Exception: pass
        time.sleep(min(2 ** i, 30))
    raise RuntimeError('gagal: ' + path)

def page(typ, p, size, expect):
    """Server KFA kadang membalas halaman kosong (data: null) walau total masih ada -> ulangi."""
    for i in range(10):
        d = get(f'/kfa-v2/products/all?page={p}&size={size}&product_type={typ}')
        rows = ((d or {}).get('items') or {}).get('data')
        if rows and (len(rows) == expect or i >= 5): return rows
        time.sleep(min(2 ** i, 20))
    raise RuntimeError(f'halaman {p} tetap kosong')

def cmd_list(a):
    out = os.path.join(a.work, f'list-{a.type}.jsonl'); os.makedirs(a.work, exist_ok=True); SZ = 100
    total = get(f'/kfa-v2/products/all?page=1&size=1&product_type={a.type}')['total']; pages = -(-total // SZ)
    have = sum(1 for _ in open(out)) if os.path.exists(out) else 0       # lanjutkan: urutan halaman stabil, lewati yang sudah ada
    done = set(range(1, have // SZ + 1))
    print(f'{a.type}: {total} produk, {pages} halaman, {have} baris sudah ada', flush=True)
    with open(out, 'a') as f:
        for p in range(1, pages + 1):
            if p in done: continue
            rows = page(a.type, p, SZ, min(SZ, total - (p - 1) * SZ))
            for x in rows: x['_pg'] = p; f.write(json.dumps(x, ensure_ascii=False) + '\n')
            f.flush(); print(f'  halaman {p}/{pages} ({len(rows)})', flush=True)

def reps(work):
    seen = {}
    for l in open(os.path.join(work, 'list-farmasi.jsonl')):
        x = json.loads(l); t = (x.get('product_template') or {}).get('kfa_code')
        if t and t not in seen and x.get('active'): seen[t] = x['kfa_code']
    return seen

def cmd_detail(a):
    out = os.path.join(a.work, 'detail-farmasi.jsonl'); done = set()
    if os.path.exists(out): done = {json.loads(l)['_tpl'] for l in open(out)}
    todo = [(t, c) for t, c in reps(a.work).items() if t not in done]
    print(f'detail: {len(todo)} tersisa dari {len(todo) + len(done)}', flush=True)
    def one(tc):
        t, c = tc; d = get(f'/kfa-v2/products?identifier=kfa&code={c}')
        r = (d or {}).get('result') or {}
        return {'_tpl': t, '_prod': c, 'rute': r.get('rute_pemberian'), 'ctrl': r.get('controlled_drug'), 'ucum': r.get('ucum'),
                **{f'atc_l{i}': r.get(f'atc_l{i}') for i in range(1, 6)}, 'atc_ddd': r.get('atc_ddd')}
    n = 0
    with open(out, 'a') as f, ThreadPoolExecutor(a.workers) as ex:
        for r in ex.map(one, todo):
            f.write(json.dumps(r, ensure_ascii=False) + '\n'); n += 1
            if n % 500 == 0: f.flush(); print(f'  {n}/{len(todo)}', flush=True)

def cmd_build(a):
    od = a.out; os.makedirs(od, exist_ok=True)
    det = {}
    p = os.path.join(a.work, 'detail-farmasi.jsonl')
    if os.path.exists(p):
        for l in open(p): r = json.loads(l); det[r['_tpl']] = r
    H = ['code', 'display', 'parent_code', 'kind', 'status', 'synonyms', 'kfa_level', 'active_ingredient', 'dosage_form', 'strength', 'uom', 'route', 'manufacturer', 'atc_code', 'nie', 'is_alkes']
    concepts = {}; atc = {}
    def add(code, row):
        if code and code not in concepts: concepts[code] = row
    for typ in ('farmasi', 'alkes'):
        p = os.path.join(a.work, f'list-{typ}.jsonl')
        if not os.path.exists(p): continue
        alk = 'true' if typ == 'alkes' else 'false'
        for l in open(p):
            x = json.loads(l); tpl = x.get('product_template') or {}; ings = [i for i in (x.get('active_ingredients') or []) if i.get('kfa_code')]
            d = det.get(tpl.get('kfa_code')) or {}
            a5 = (d.get('atc_l5') or {}).get('code') or ''
            for i in ings: add(i['kfa_code'], [i['kfa_code'], i.get('zat_aktif') or '', '', 'zat_aktif', 'active' if i.get('active') else 'inactive', '', 'zat_aktif', i.get('zat_aktif') or '', '', '', '', '', '', '', '', 'false'])
            if tpl.get('kfa_code'):
                add(tpl['kfa_code'], [tpl['kfa_code'], tpl.get('display_name') or tpl.get('name') or '', ings[0]['kfa_code'] if ings else '', 'alkes' if typ == 'alkes' else 'produk_virtual',
                    'active' if tpl.get('active') else 'inactive', '', 'produk_virtual', '; '.join(i.get('zat_aktif', '') for i in ings), (x.get('dosage_form') or {}).get('name') or '',
                    '; '.join(i.get('kekuatan_zat_aktif', '') for i in ings if i.get('kekuatan_zat_aktif')), (x.get('uom') or {}).get('name') or '', (d.get('rute') or {}).get('name') or '', '', a5, '', alk])
            syn = x.get('nama_dagang') or ''
            add(x['kfa_code'], [x['kfa_code'], x.get('name') or '', tpl.get('kfa_code') or '', 'alkes' if typ == 'alkes' else 'produk_aktual', 'active' if x.get('active') else 'inactive',
                syn if syn and syn.lower() not in (x.get('name') or '').lower() else '', 'produk_aktual', '; '.join(i.get('zat_aktif', '') for i in ings),
                (x.get('dosage_form') or {}).get('name') or '', '; '.join(i.get('kekuatan_zat_aktif', '') for i in ings if i.get('kekuatan_zat_aktif')),
                (x.get('uom') or {}).get('name') or '', (d.get('rute') or {}).get('name') or '', x.get('manufacturer') or '', a5, x.get('nie') or '', alk])
    for d in det.values():
        for lv in range(1, 6):
            c = d.get(f'atc_l{lv}') or {}
            if c.get('code') and c['code'] not in atc:
                atc[c['code']] = [c['code'], c.get('name') or '', c.get('parent_code') or '', ['anatomical', 'therapeutic', 'pharmacological', 'chemical', 'substance'][lv - 1], 'active', '', lv,
                                  (d.get('atc_ddd') or {}).get('name') or '' if lv == 5 else '', '', '', c.get('comment') or '']
    def w(name, head, rows):
        with open(os.path.join(od, name), 'w', encoding='utf-8', newline='') as f:
            cw = csv.writer(f, lineterminator='\n'); cw.writerow(head); cw.writerows(rows)
    w('KFA.csv', H, concepts.values())
    w('ATC.csv', ['code', 'display', 'parent_code', 'kind', 'status', 'synonyms', 'level', 'ddd', 'ddd_uom', 'adm_route', 'note'], sorted(atc.values(), key=lambda r: r[0]))
    print(f'KFA.csv {len(concepts)} baris; ATC.csv {len(atc)} baris')

if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('--work', default='kfa-work'); ap.add_argument('--out', default='import-data/cts'); ap.add_argument('--workers', type=int, default=5)
    sp = ap.add_subparsers(dest='c', required=True); l = sp.add_parser('list'); l.add_argument('type', choices=['farmasi', 'alkes']); sp.add_parser('detail'); sp.add_parser('build')
    a = ap.parse_args(); {'list': cmd_list, 'detail': cmd_detail, 'build': cmd_build}[a.c](a)

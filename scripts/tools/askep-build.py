"""Bersihkan ekspor master askep SIMRS → paket JSON untuk seed RME (tanpa nama/ID staf)."""
import csv, sys, os, re, json, collections, hashlib
D, OUT = sys.argv[1], sys.argv[2]
rd = lambda n: [r for r in csv.DictReader(open(os.path.join(D, n), encoding='utf-8-sig'))]
alive = lambda rows: [r for r in rows if not r['deleted_at']]
sp = lambda s: re.sub(r'\s+', ' ', (s or '').replace(' ', ' ')).strip().strip('"').strip()
notes = collections.defaultdict(list)   # laporan kualitas
SMALL = {'dan', 'atau', 'pada', 'di', 'ke', 'dari', 'yang', 'untuk', 'dengan'}
def title(s):
    w = sp(s).split(' ')
    return ' '.join(x if (x.isupper() and len(x) > 1) else (x.lower() if i and x.lower() in SMALL else x[:1].upper() + x[1:].lower()) for i, x in enumerate(w))
def fix_code(c, kind):
    c0 = sp(c).upper().rstrip('.')
    m = re.match(r'^([DLI])\.?(\d+)$', c0.replace('D.D.', 'D.'))
    if not m: return c0, 'format'
    p, n = m.groups(); want = 4 if p == 'D' else 5
    code = f'{p}.{n}'
    return code, (None if len(n) == want else 'format')

# --- kategori (kanonik SDKI: subkategori → kategori induk) ---
CANON = {'Respirasi': 'Fisiologis', 'Sirkulasi': 'Fisiologis', 'Nutrisi dan Cairan': 'Fisiologis', 'Eliminasi': 'Fisiologis', 'Aktivitas dan Istirahat': 'Fisiologis',
  'Neurosensori': 'Fisiologis', 'Reproduksi dan Seksualitas': 'Fisiologis', 'Nyeri dan Kenyamanan': 'Psikologis', 'Integritas Ego': 'Psikologis',
  'Pertumbuhan dan Pengembangan': 'Psikologis', 'Kebersihan Diri': 'Perilaku', 'Penyuluhan dan Pembelajaran': 'Perilaku', 'Interaksi Sosial': 'Relasional', 'Keamanan dan Proteksi': 'Lingkungan'}
SUBNAME = {'Pertumbuhan dan Pengembangan': 'Pertumbuhan dan Perkembangan'}  # nama baku SDKI
kat = {r['id']: sp(r['nama']) for r in rd('kategori.csv') if not r['deleted_at']}
# Kode SDKI tersusun per subkategori → koreksi subkategori yang tidak sesuai rentang kodenya
RANGE = [(1,6,'Respirasi'),(7,17,'Sirkulasi'),(18,39,'Nutrisi dan Cairan'),(40,53,'Eliminasi'),(54,61,'Aktivitas dan Istirahat'),(62,68,'Neurosensori'),(69,73,'Reproduksi dan Seksualitas'),
  (74,79,'Nyeri dan Kenyamanan'),(80,105,'Integritas Ego'),(106,108,'Pertumbuhan dan Pengembangan'),(109,110,'Kebersihan Diri'),(111,117,'Penyuluhan dan Pembelajaran'),(118,127,'Interaksi Sosial'),(128,149,'Keamanan dan Proteksi')]

# --- SDKI ---
TYPE = {'aktual': 'aktual', 'risiko': 'risiko', 'promosi kesehatan': 'promosi'}
sdki = {}
for r in sorted(alive(rd('sdki.csv')), key=lambda r: int(r['id'])):
    code, bad = fix_code(r['kode'], 'D')
    t = TYPE.get(sp(r['aktual_resiko']).lower())
    if not t:
        t = 'risiko' if sp(r['nama']).lower().startswith('risiko') else 'aktual'; notes['sdki_jenis_ditebak'].append(f'{code} → {t}')
    cat, sub = kat.get(r['id_kategori']), kat.get(r['id_sub_kategori'])
    rsub = next((x[2] for x in RANGE if x[0] <= int(code[2:]) <= x[1]), None) if not bad else None
    if rsub and rsub != sub: notes['sdki_kategori_dikoreksi'].append(f'{code}: {cat} / {SUBNAME.get(sub, sub)} → {CANON[rsub]} / {SUBNAME.get(rsub, rsub)} (sesuai rentang kode SDKI)'); sub = rsub
    elif sub and CANON.get(sub) and cat != CANON[sub]: notes['sdki_kategori_dikoreksi'].append(f'{code}: {cat} / {sub} → {CANON[sub]} / {sub}')
    if code in sdki: notes['sdki_ganda'].append(code); continue
    sdki[code] = {'code': code, 'name': title(r['nama']), 'diagnosis_type': t, 'category': CANON.get(sub, cat), 'subcategory': SUBNAME.get(sub, sub),
                  'definition': sp(r['definisi']), 'notes': sp(r['keterangan']), 'review': bool(bad), 'etiologies': [], 'symptoms': [], 'risk_factors': [], 'conditions': []}
    if bad: notes['kode_bermasalah'].append(f'SDKI {r["kode"]}')

# --- SLKI / SIKI ---
slki, siki, ren = {}, {}, {}
for r in sorted(alive(rd('slki_siki.csv')), key=lambda r: int(r['id'])):
    kind = r['is_slki_siki']; code, bad = fix_code(r['kode'], kind)
    if code != sp(r['kode']): ren[(kind, sp(r['kode']))] = code; notes['kode_dinormalkan'].append(f'{kind} {r["kode"]} → {code}')
    if bad: notes['kode_bermasalah'].append(f'{kind} {code} (format tidak sesuai {"L" if kind == "SLKI" else "I"}.xxxxx — diimpor sebagai Review klinis)')
    base = {'code': code, 'name': title(r['nama']), 'definition': sp(r['definisi']), 'notes': sp(r['keterangan']), 'review': bool(bad)}
    if kind == 'SLKI': slki[code] = {**base, 'expectation': sp(r['ekspektasi']).lower() or 'membaik', 'indicators': []}
    else: siki[code] = {**base, 'activities': []}
norm_ls = lambda kind, c: ren.get((kind, sp(c)), fix_code(c, kind)[0])

# --- komponen (dedupe baris ganda persis) ---
seen, dup, orphan = set(), 0, collections.Counter()
for r in sorted(alive(rd('sdki_slki_siki_ket.csv')), key=lambda r: int(r['id'])):
    kind, par, name = r['status_sdki_slki_siki'], r['status_parent'], sp(r['nama'])
    if not name: continue
    code = fix_code(r['kode'], 'D')[0] if kind == 'SDKI' else norm_ls(kind, r['kode'])
    key = (kind, code, par, r['subjektif'], r['objektif'], name.lower())
    if key in seen: dup += 1; continue
    seen.add(key)
    tgt = {'SDKI': sdki, 'SLKI': slki, 'SIKI': siki}[kind].get(code)
    if not tgt: orphan[kind] += 1; continue
    if kind == 'SDKI':
        if par == 'PENYEBAB': tgt['etiologies'].append(name)
        elif par == 'FAKTOR RISIKO': tgt['risk_factors'].append(name)
        elif par == 'KONDISI_KLINIS_TERKAIT': tgt['conditions'].append(name)
        elif par == 'GEJALA': tgt['symptoms'].append({'level': sp(r['objektif']).lower(), 'data_type': sp(r['subjektif']).lower(), 'description': name})
    elif kind == 'SLKI': tgt['indicators'].append({'name': name, 'direction': sp(r['meningkat_menurun']).lower() or tgt['expectation']})
    else:
        typ = sp(r['tambahan']).lower()
        if typ not in ('observasi', 'terapeutik', 'edukasi', 'kolaborasi'): notes['aktivitas_tipe_kosong'].append(code); typ = 'terapeutik'
        tgt['activities'].append({'activity_type': typ, 'description': name, 'implementation': sp(r['implementasi'])})
notes['komponen_ganda_dibuang'] = [str(dup)]; notes['komponen_tanpa_induk'] = [f'{k}: {v}' for k, v in orphan.items()]

# --- mapping ---
maps, mseen = [], set()
for r in sorted(alive(rd('mapping.csv')), key=lambda r: int(r['id'])):
    s = fix_code(r['kode_sdki'], 'D')[0] if sp(r['kode_sdki']) else ''
    kind = r['is_slki_siki']; t = norm_ls(kind, r['kode_slki_siki'])
    if not s: notes['mapping_tanpa_sdki'].append(f'{kind} {t}'); continue
    if s not in sdki or t not in (slki if kind == 'SLKI' else siki): notes['mapping_referensi_hilang'].append(f'{s} → {kind} {t}'); continue
    k = (kind, s, t)
    if k in mseen:
        if r['is_utama'] == 'true': [m.update(priority=1) for m in maps if (m['kind'], m['sdki'], m['target']) == k]
        notes['mapping_ganda'].append(f'{s} → {kind} {t}'); continue
    mseen.add(k); maps.append({'kind': kind, 'sdki': s, 'target': t, 'priority': 1 if r['is_utama'] == 'true' else 2})

# --- kelengkapan (informasi untuk Komite) ---
for c, d in sdki.items():
    if d['diagnosis_type'] == 'aktual' and (not d['etiologies'] or not any(s['level'] == 'mayor' for s in d['symptoms'])): notes['sdki_aktual_belum_lengkap'].append(c)
    if d['diagnosis_type'] == 'risiko' and not d['risk_factors']: notes['sdki_risiko_tanpa_faktor'].append(c)
for c, d in slki.items():
    if not d['indicators']: notes['slki_tanpa_indikator'].append(c)
for c, d in siki.items():
    if not d['activities']: notes['siki_tanpa_aktivitas'].append(c)
mapped = {m['sdki'] for m in maps}; notes['sdki_tanpa_mapping'] = sorted(set(sdki) - mapped)

payload = {'format': 'rme-nursing-seed/1', 'source': {'title': 'Master Asuhan Keperawatan RSUD R.T. Notopuro (ekspor SIMRS)', 'exported': '2026-12-01'},
           'sdki': list(sdki.values()), 'slki': list(slki.values()), 'siki': list(siki.values()), 'mappings': maps}
raw = json.dumps(payload, ensure_ascii=False, sort_keys=True).encode()
open(OUT, 'wb').write(raw)
summary = {'sdki': len(sdki), 'slki': len(slki), 'siki': len(siki), 'mapping': len(maps),
  'etiologi': sum(len(d['etiologies']) for d in sdki.values()), 'gejala': sum(len(d['symptoms']) for d in sdki.values()),
  'faktor_risiko': sum(len(d['risk_factors']) for d in sdki.values()), 'kondisi_klinis': sum(len(d['conditions']) for d in sdki.values()),
  'indikator': sum(len(d['indicators']) for d in slki.values()), 'aktivitas': sum(len(d['activities']) for d in siki.values()), 'sha256': hashlib.sha256(raw).hexdigest()[:16]}
json.dump({'summary': summary, 'notes': notes}, open(OUT + '.report.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps(summary)); [print(f'- {k} ({len(v)}): {"; ".join(v[:12])}{" …" if len(v) > 12 else ""}') for k, v in notes.items() if v]
# pastikan tidak ada nama staf yang terbawa
staff = {sp(r.get('nama_act', '')).lstrip("'- ").strip() for f in ('sdki.csv', 'slki_siki.csv', 'kategori.csv') for r in rd(f)} | {sp(r.get('created_nama', '')) for f in ('mapping.csv', 'sdki_slki_siki_ket.csv') for r in rd(f)}
leak = [s for s in staff if len(s) > 6 and s.lower() in raw.decode().lower()]
print('nama staf terbawa ke paket:', leak or 'tidak ada')

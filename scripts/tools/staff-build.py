"""Bersihkan ekspor SIMRS (master_pegawai_statuses + master_units) → paket JSON untuk seed RME.
Pakai: python3 -I scripts/tools/staff-build.py <pegawai.csv> <units.csv> <out.json> [password-default]
Password default (opsional) hanya disimpan di paket TERENKRIPSI; akun baru diaktivasi & wajib ganti password saat login pertama."""
import csv, sys, re, json, collections, unicodedata
PEG, UNITS, OUT = sys.argv[1:4]
DEFAULT_PW = sys.argv[4] if len(sys.argv) > 4 else ''
rd = lambda p: list(csv.DictReader(open(p, encoding='utf-8-sig')))
sp = lambda s: re.sub(r'\s+', ' ', (s or '').replace(' ', ' ')).strip()
nog = lambda s: '' if sp(s).strip("'- ").strip() == '' else sp(s).strip("'").strip()

# Peran SIMRS → golongan RME: [kode, nama, deskripsi, golongan dasar (hak disalin saat dibuat) | None]
ROLE = {
  'Perawat': ['PERAWAT', None, None, None], 'Dokter Umum': ['DOKTER', None, None, None], 'Bidan': ['BIDAN', None, None, None],
  'Apoteker': ['APOTEKER', None, None, None], 'Analis': ['ANALIS', None, None, None], 'Radiografer': ['RADIOGRAFER', None, None, None],
  'Rekam Medis': ['REKAM_MEDIS', None, None, None], 'Fisioterapi': ['FISIO', None, None, None],
  'Dokter Spesialis': ['DOKTER_SP', 'Dokter Spesialis', 'Dokter spesialis (DPJP)', 'DOKTER'],
  'Dokter Spesialis Radiologi': ['DOKTER_SP_RAD', 'Dokter Spesialis Radiologi', 'Dokter spesialis radiologi', 'DOKTER'],
  'Dokter Spesialis Laboratorium': ['DOKTER_SP_LAB', 'Dokter Spesialis Patologi/Laboratorium', 'Dokter spesialis laboratorium', 'DOKTER'],
  'Perawat Bedah': ['PERAWAT_BEDAH', 'Perawat Bedah', 'Perawat kamar operasi / bedah', 'PERAWAT'],
  'Perawat Anestesi': ['PERAWAT_ANESTESI', 'Perawat Anestesi', 'Perawat / penata anestesi', 'PERAWAT'],
  'Administrasi': ['ADMINISTRASI', 'Administrasi Unit', 'Petugas administrasi ruangan/unit', 'PENDAFTARAN'],
  'Assisten Apoteker': ['ASISTEN_APOTEKER', 'Asisten Apoteker / TTK', 'Tenaga teknis kefarmasian', 'APOTEKER'],
  'Farmasi Rawat Jalan': ['ASISTEN_APOTEKER', 'Asisten Apoteker / TTK', 'Tenaga teknis kefarmasian', 'APOTEKER'],
  'Ahli Gizi': ['AHLI_GIZI', 'Ahli Gizi / Dietisien', 'Nutrisionis / dietisien', 'FISIO'],
  'Teknologi Tranfusi Darah': ['TTD', 'Teknolog Transfusi Darah', 'Bank darah / transfusi', 'ANALIS'],
  'Mikrobiologi': ['MIKROBIOLOGI', 'Mikrobiologi Klinik', 'Laboratorium mikrobiologi', 'ANALIS'],
  'Radioterapi': ['RADIOTERAPI', 'Radioterapis', 'Radioterapi', 'RADIOGRAFER'],
  'Fisikawan Medis': ['FISIKAWAN_MEDIS', 'Fisikawan Medis', 'Fisika medis', 'RADIOGRAFER'],
  'Terapi Okupasi': ['TERAPI_OKUPASI', 'Terapis Okupasi', 'Terapi okupasi', 'FISIO'],
  'Terapi Wicara': ['TERAPI_WICARA', 'Terapis Wicara', 'Terapi wicara', 'FISIO'],
  'Refraksionis Mata': ['REFRAKSIONIS', 'Refraksionis Optisien', 'Refraksionis mata', 'FISIO'],
  'Psikolog': ['PSIKOLOG', 'Psikolog Klinis', 'Psikologi klinis', 'FISIO'],
  'Terapi Ortotik Prostetik': ['ORTOTIK_PROSTETIK', 'Ortotis Prostetis', 'Ortotik prostetik', 'FISIO'],
  'Verifikator': ['VERIFIKATOR', 'Verifikator Klaim', 'Verifikasi klaim / casemix (hak diatur admin)', None],
  'Superadmin': ['SUPERADMIN_SIMRS', 'Superadmin SIMRS (perlu review)', 'Superadmin di SIMRS lama — TIDAK otomatis admin RME; hak diatur manual', None],
}
PRIO = ['DOKTER_SP', 'DOKTER_SP_RAD', 'DOKTER_SP_LAB', 'DOKTER', 'PERAWAT_ANESTESI', 'PERAWAT_BEDAH', 'PERAWAT', 'BIDAN', 'APOTEKER', 'ASISTEN_APOTEKER',
        'ANALIS', 'MIKROBIOLOGI', 'TTD', 'FISIKAWAN_MEDIS', 'RADIOTERAPI', 'RADIOGRAFER', 'FISIO', 'AHLI_GIZI', 'TERAPI_OKUPASI', 'TERAPI_WICARA', 'REFRAKSIONIS',
        'PSIKOLOG', 'ORTOTIK_PROSTETIK', 'REKAM_MEDIS', 'VERIFIKATOR', 'ADMINISTRASI', 'SUPERADMIN_SIMRS']
notes = collections.defaultdict(list)
rows = [r for r in rd(PEG) if not r['deleted_at']]
by = collections.defaultdict(list)
for r in rows: by[r['idpegawai']].append(r)
def uname(nama):
    s = unicodedata.normalize('NFKD', nama).encode('ascii', 'ignore').decode().lower()
    w = [x for x in re.split(r'[^a-z]+', s) if x and x not in ('h', 'hj', 'moh', 'muh', 'mochamad', 'mohammad', 'muhammad', 'm')] or [x for x in re.split(r'[^a-z]+', s) if x]
    return ('.'.join([w[0], w[-1]]) if len(w) > 1 else (w[0] if w else 'pegawai'))[:26]
staff, seen_u = [], collections.Counter()
for pid, rs in by.items():
    rs.sort(key=lambda r: r['updated_at'], reverse=True)
    names = [sp(r['nama']) for r in rs]
    unknown = [n for n in names if n not in ROLE]
    if unknown: notes['peran_tidak_dipetakan'].append(f'{pid}: {unknown}')
    kodes = sorted({ROLE[n][0] for n in names if n in ROLE}, key=lambda k: PRIO.index(k) if k in PRIO else 99)
    if not kodes: continue
    if len(kodes) > 1: notes['multi_peran'].append(f'pegawai {pid}: {"/".join(names)} → {kodes[0]}')
    r = rs[0]; nama = sp(r['nama_pegawai'])
    gd, gb = nog(r['gelar_dpn']), nog(r['gelar_blk'])
    gd = {'dr': 'dr.', 'drg': 'drg.', 'ns': 'Ns.', 'apt': 'apt.', 'ns.': 'Ns.'}.get(gd.lower(), gd)
    tampil = ' '.join(x for x in [gd, nama, gb] if x)
    bid = next((r2['idbilling'] for r2 in rs if r2['idbilling']), '')
    if not bid: notes['tanpa_id_billing'].append(pid)
    staff.append({'sdm_id': int(pid), 'billing_id': int(bid) if bid else None, 'nama': nama, 'gelar_depan': gd, 'gelar_belakang': gb, 'nama_tampil': tampil[:200],
                  'group': kodes[0], 'roles': sorted(set(names)), 'username_base': uname(nama)})
nm = collections.Counter(s['nama'].upper() for s in staff)
notes['nama_kembar_beda_id'] = [str(sum(1 for v in nm.values() if v > 1))]
groups = {}
for n, (k, nama, desk, base) in ROLE.items():
    if nama and k not in groups: groups[k] = {'kode': k, 'nama': nama, 'deskripsi': desk, 'base': base, 'simrs': []}
    if k in groups: groups[k]['simrs'].append(n)
units = []
for u in rd(UNITS):
    units.append({'billing_id': int(u['id_unit_billing']), 'header_id': int(u['id_header_unit']), 'instalasi': sp(u['nama_header_unit']), 'nama': sp(u['nama_unit_billing']),
                  'jenis': 'PENUNJANG' if sp(u['nama_header_unit']) == 'Penunjang' else 'PELAYANAN'})
payload = {'format': 'rme-staff-seed/1', 'source': {'title': 'Master pegawai & unit SIMRS RSUD R.T. Notopuro', 'exported': '2026-12-01'},
           'groups': list(groups.values()), 'role_map': {n: v[0] for n, v in ROLE.items()}, 'staff': staff, 'units': units,
           'activation': {'default_password': DEFAULT_PW, 'valid_days': 7} if DEFAULT_PW else None}
open(OUT, 'w').write(json.dumps(payload, ensure_ascii=False, sort_keys=True))
gc = collections.Counter(s['group'] for s in staff)
print(json.dumps({'pegawai': len(staff), 'unit': len(units), 'golongan_baru': len(groups), 'per_golongan': gc.most_common()}, ensure_ascii=False))
for k, v in notes.items(): print(f'- {k} ({len(v)}): {"; ".join(v[:6])}')

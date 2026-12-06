#!/usr/bin/env python3
"""Build data/curriculum.js (the app's topic database) from the official MEB
TYMM 2026 program PDFs.

Steps (see SOURCES.md for the PDF links):
  1. pdftotext -layout <program>.pdf <dir>/<subject>.txt   (one per subject)
  2. python3 -I scripts/build_curriculum.py <dir>

The extractor (extract_curriculum.py) does the parsing; this script applies a
short, reviewed list of manual corrections, adds exam tags and writes the output.
"""
import json, os, re, sys, datetime

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import extract_curriculum as ex  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORTAL = 'https://mufredat.meb.gov.tr/'

SUBJECTS = [
    # key, id, name, pdf path on portal, program title, exam group
    ('matematik', 'mat', 'Matematik', 'Dosyalar/2026518151640408-matedöp.pdf', 'Matematik Dersi (Hazırlık, 9-12) (2026)', 'mat'),
    ('fizik', 'fiz', 'Fizik', 'Dosyalar/2026518151437471-fizikdöp.pdf', 'Fizik Dersi (9-12) (2026)', 'fen'),
    ('kimya', 'kim', 'Kimya', 'Dosyalar/2026518151539674-kimya.pdf', 'Kimya Dersi (9-12) (2026)', 'fen'),
    ('biyoloji', 'biy', 'Biyoloji', 'Dosyalar/202651815105221-biyolojidöp.pdf', 'Biyoloji Dersi (9-12) (2026)', 'fen'),
    ('tarih', 'tar', 'Tarih', 'Dosyalar/2026691344767-tarihdöp.pdf', 'Tarih Dersi (9-11) (2026)', 'sos'),
    ('inkilap', 'ink', 'T.C. İnkılap Tarihi ve Atatürkçülük', 'Dosyalar/2026716114859749-ınkılaptarihi.pdf', 'T.C. İnkılap Tarihi ve Atatürkçülük Dersi (12. Sınıf) (2026)', 'sos'),
    ('cografya', 'cog', 'Coğrafya', 'Dosyalar/2026518151120283-cogdöp.pdf', 'Coğrafya Dersi (9-12) (2026)', 'sos'),
    ('felsefe', 'fel', 'Felsefe', 'Dosyalar/2026518151339111-felsefedöp.pdf', 'Felsefe Dersi (10-11) (2026)', 'sos'),
    ('din', 'din', 'Din Kültürü ve Ahlak Bilgisi', 'Dosyalar/2026313101155916-dkab912.pdf', 'Din Kültürü ve Ahlak Bilgisi Dersi (9-12) (2026)', 'sos'),
]

# Manual corrections after reviewing the extractor output against the PDFs.
# key: (subject, grade, unit no) -> list of operations
FIXES = {
    ('fizik', '9', 3): [('drop_name', 'İlkeler Bernoulli İlkesi')],
    ('fizik', '10', 3): [('split', 'Elektrik Akımının Oluşturabileceği Tehlikelere Karşı Alınması Gereken Önlemler', 'Topraklamanın Önemi')],
    ('tarih', '11', 2): [('split', '1789-1908 Yılları Arasında Osmanlı Devleti’nde Bilim, Sanat ve Teknoloji Alanlarında Meydana Gelen Gelişmeler',
                          'Osmanlı Devleti’nde Sanayileşme Çabaları')],
    ('biyoloji', '9', 1): [('merge_next', 'Yaşam Bilimi', 'Yaşam Bilimi: Biyoloji')],
    ('biyoloji', '11', 1): [('merge_next', 'Canlılık ve Tepki', 'Canlılık ve Tepki')],
}

# Topics whose source text has unbalanced brackets: replaced by their parts.
TOPIC_SPLITS = {
    'Organik Moleküller (Karbohidratlar': [
        ('Karbohidratlar', 'Monosakkaritler (Riboz, Deoksiriboz, Fruktoz, Glikoz, Galaktoz), Disakkaritler (Sükroz, Maltoz, Laktoz), Polisakkaritler (Glikojen, Nişasta, Selüloz, Kitin)'),
        ('Lipitler', 'Yağ Asitleri, Trigliseritler, Fosfolipitler, Steroitler'),
        ('Proteinler ve Enzimler', 'Amino Asitlerin Yapısı; Enzimler (Basit ve Bileşik Enzimler, Aktivasyon Enerjisi, Enzim-Substrat İlişkisi, Enzimatik Reaksiyonlara Etki Eden Faktörler)'),
        ('Nükleik Asitler', 'DNA ve RNA’nın Yapısı'),
        ('Vitaminler', 'Yağda Çözünen Vitaminler, Suda Çözünen Vitaminler'),
    ],
}

SMALL = {'ve', 'ile', 'veya', 'ya', 'da', 'de', 'ki'}
ROMAN = re.compile(r'^(I|II|III|IV|V|VI)\.?$')


def tr_lower(s):
    return s.replace('I', 'ı').replace('İ', 'i').lower()


def tr_title(s):
    out = []
    for k, w in enumerate(s.split()):
        if ROMAN.match(w):
            out.append(w); continue
        lw = tr_lower(w)
        if k and lw in SMALL:
            out.append(lw); continue
        # capitalise first letter (and the letter after an opening bracket)
        m = re.match(r'^([(\[“"]*)(.)(.*)$', lw)
        if not m:
            out.append(lw); continue
        first = {'i': 'İ', 'ı': 'I'}.get(m.group(2), m.group(2).upper())
        rest = m.group(3)
        # hyphenated words: Yükseltgenme-İndirgenme
        rest = re.sub(r'-(.)', lambda x: '-' + {'i': 'İ', 'ı': 'I'}.get(x.group(1), x.group(1).upper()), rest)
        out.append(m.group(1) + first + rest)
    return ' '.join(out)


def split_details(d):
    """Split a comma list at top level (ignoring commas inside brackets)."""
    parts, depth, cur = [], 0, ''
    for ch in d:
        if ch in '([':
            depth += 1
        elif ch in ')]':
            depth -= 1
        if ch == ',' and depth == 0:
            parts.append(cur.strip()); cur = ''
        else:
            cur += ch
    if cur.strip():
        parts.append(cur.strip())
    parts = [p for p in parts if p]
    # a lone word is the first item of a list that belongs together
    # ("Metal, Alaşım ve Metal Nanoparçacıkların Çevresel Etkileri")
    out = []
    for p in parts:
        if out and len(out[-1].split()) == 1 and len(parts) > 1 and out[-1][0].isupper() and out[-1] not in ('Sitoplazma', 'Hibritleşme', 'Süksesyon', 'Çözünürlük', 'Biyoçeşitlilik'):
            out[-1] = out[-1] + ', ' + p
        else:
            out.append(p)
    return out


def apply_fixes(key, unit):
    for op in FIXES.get((key, unit['grade'], unit['no']), []):
        c = unit['content']
        if op[0] == 'drop_name':
            unit['content'] = [t for t in c if t['name'] != op[1]]
        elif op[0] == 'split':
            for k, t in enumerate(c):
                if t['name'] == op[1] + ' ' + op[2]:
                    c[k:k + 1] = [{'name': op[1], 'details': ''}, {'name': op[2], 'details': ''}]
                    break
            else:
                raise SystemExit(f'fix not applied: {key} {op}')
        elif op[0] == 'merge_next':
            for k, t in enumerate(c):
                if t['name'] == op[1] and k + 1 < len(c):
                    nxt = c.pop(k + 1)
                    t['name'] = op[2]
                    t['details'] = nxt['name'] + ((', ' + nxt['details']) if nxt['details'] else '')
                    break
            else:
                raise SystemExit(f'fix not applied: {key} {op}')


def normalise_topic(key, t):
    name, details = t['name'], t['details']
    m = re.match(r'^(.*?):\s*Örnek Ülke(ler)?$', name)
    if m:
        name = m.group(1) + ' (örnek ülke incelemesi)'
    if key in ex.NESTED and not details and ': ' in name and len(name.split(': ', 1)[0]) <= 70:
        name, details = name.split(': ', 1)
    name = re.sub(r'\s+', ' ', name).strip()
    return name, details


def _balanced(x):
    depth = 0
    for ch in x:
        depth += ch in '([' ; depth -= ch in ')]'
        if depth < 0:
            return False
    return depth == 0


def make_topic(tid, name, group=None, sub=None):
    """Long names with a bracketed list become a short name + detail."""
    detail = ''
    if len(name) > 45 and name.endswith((')', ']')):
        # find the top-level bracket that closes at the very end
        depth = 0
        for i in range(len(name) - 1, -1, -1):
            depth += name[i] in ')]'
            depth -= name[i] in '(['
            if depth == 0:
                if i > 3:
                    name, detail = name[:i].strip(), name[i + 1:-1].strip()
                break
    t = {'id': tid, 'name': name}
    if detail:
        t['detail'] = detail
    if group:
        t['group'] = group
    if sub:
        t['sub'] = sub
    return t


def exam_tags(group, grade):
    """Exam relevance for a SAY student. TYT/AYT scope for 2028 is NOT published
    by ÖSYM; these follow the current practice (TYT = mostly 9-10 common content,
    AYT = full secondary programme) and are marked as assumptions in the app."""
    g = int(grade)
    if group in ('mat', 'fen'):
        return {'tyt': 'muhtemel' if g <= 10 else 'belirsiz', 'ayt': True}
    # social subjects: TYT only for a SAY student
    return {'tyt': 'muhtemel' if g <= 10 else 'belirsiz', 'ayt': False}


TURKCE = [
    ('Sözcükte Anlam', 'Gerçek, mecaz, terim anlam; eş/zıt anlam; sözcükler arası anlam ilişkileri'),
    ('Söz Öbeklerinde Anlam', 'Deyimler, atasözleri, ikilemeler'),
    ('Cümlede Anlam', 'Cümle yorumu; öznel/nesnel yargı; neden-sonuç, amaç-sonuç, koşul; örtük ve açık ileti'),
    ('Paragrafta Yapı', 'Giriş-gelişme-sonuç; cümle ekleme, çıkarma, yer değiştirme; paragrafı ikiye bölme'),
    ('Paragrafta Anlam', 'Ana düşünce, yardımcı düşünce, konu, başlık, yazarın tutumu'),
    ('Anlatım Biçimleri ve Düşünceyi Geliştirme Yolları', 'Betimleme, öyküleme, açıklama, tartışma; tanımlama, örnekleme, karşılaştırma, tanık gösterme, sayısal veri'),
    ('Bağlam Temelli Metin, Görsel ve Tablo Yorumlama', 'Metin + grafik/tablo/görsel birlikte okuma (2028 soru modeli; MEB Bağlam Temelli Soru Yazım Kılavuzu)'),
    ('Ses Bilgisi', 'Ünlü ve ünsüz olayları'),
    ('Yazım Kuralları', ''),
    ('Noktalama İşaretleri', ''),
    ('Sözcükte Yapı', 'Kök, gövde; yapım ve çekim ekleri; basit, türemiş, birleşik sözcükler'),
    ('İsim Soylu Sözcükler', 'İsim, sıfat, zamir, zarf; isim ve sıfat tamlamaları'),
    ('Edat, Bağlaç, Ünlem', ''),
    ('Fiiller', 'Kip, kişi, fiilde çatı (kip ve çatı programda 11. sınıf temel kabulü)'),
    ('Ek Fiil', ''),
    ('Fiilimsiler', 'İsim-fiil, sıfat-fiil, zarf-fiil'),
    ('Cümlenin Ögeleri', ''),
    ('Cümle Türleri', 'Yüklemine, yapısına, anlamına ve öge dizilişine göre'),
    ('Anlatım Bozuklukları', 'Anlamsal ve yapısal bozukluklar'),
]


def build(txtdir):
    subjects = []
    total_topics = total_outcomes = 0
    for key, sid, name, pdf, ptitle, group in SUBJECTS:
        raw = os.popen(f'python3 -I {os.path.join(os.path.dirname(__file__), "extract_curriculum.py")} {key} {os.path.join(txtdir, key + ".txt")}').read()
        data = json.loads(raw)
        units = []
        for u in data['themes']:
            if u['grade'] == 'H':
                continue  # hazırlık sınıfı (prep year) is not part of the exam path
            apply_fixes(key, u)
            uid = f"{sid}-{u['grade']}-{u['no']}"
            topics = []
            k = 0
            for t in u['content']:
                tname, details = normalise_topic(key, t)
                subs = split_details(details) if details else []
                if key in ex.NESTED and subs:
                    # chemistry/biology: the sub-points are the real study units
                    for sname in subs:
                        split = next((v for pre, v in TOPIC_SPLITS.items() if sname.startswith(pre)), None)
                        for part in (split or [(sname, None)]):
                            k += 1
                            tp = make_topic(f'{uid}-{k}', part[0], group=tname)
                            if part[1]:
                                tp['detail'] = part[1]
                            topics.append(tp)
                else:
                    k += 1
                    topics.append(make_topic(f'{uid}-{k}', tname, sub=subs))
            title = tr_title(re.sub(r'\s*\(\d\)\s*$', '', u['title']))
            units.append({'id': uid, 'grade': int(u['grade']), 'no': u['no'], 'kind': 'Tema' if u['kind'] == 'TEMA' else 'Ünite',
                          'title': title, 'hours': u['hours'], 'exam': exam_tags(group, u['grade']),
                          'outcomes': u['outcomes'], 'topics': topics})
            total_topics += len(topics); total_outcomes += len(u['outcomes'])
        units.sort(key=lambda x: (x['grade'], x['no']))
        subjects.append({'id': sid, 'name': name, 'group': group,
                         'source': {'title': f'MEB TTKB, [TYMM] {ptitle}', 'url': PORTAL + pdf},
                         'units': units})

    # TYT Türkçe: the 2026 TDE programme is organised by skills (okuma, yazma,
    # dinleme, konuşma) and teaches grammar inside texts, so it has no per-grade
    # grammar topic list. Topics below are curated; see SOURCES.md.
    tr_units = [{'id': 'tur-0-1', 'grade': 0, 'no': 1, 'kind': 'Konu grubu', 'title': 'TYT Türkçe',
                 'hours': None, 'exam': {'tyt': 'muhtemel', 'ayt': False}, 'outcomes': [],
                 'topics': [dict(make_topic(f'tur-0-1-{k}', n), **({'detail': d} if d else {}))
                            for k, (n, d) in enumerate(TURKCE, 1)]}]
    subjects.insert(0, {'id': 'tur', 'name': 'Türkçe', 'group': 'tur', 'curated': True,
                        'source': {'title': 'MEB TTKB, [TYMM] Türk Dili ve Edebiyatı Dersi (Hazırlık, 9-12) (2026) + ÖSYM TYT Türkçe testi (mevcut yapı)',
                                   'url': PORTAL + 'Dosyalar/2026518151228236-edebiyatdöp.pdf'},
                        'units': tr_units})
    total_topics += len(TURKCE)

    out = {'version': 1, 'generated': datetime.date.today().isoformat(),
           'note': 'Konular MEB Türkiye Yüzyılı Maarif Modeli 2026 öğretim programlarının "İçerik Çerçevesi" bölümlerinden alınmıştır. '
                   'TYT/AYT kapsamı 2028 için ÖSYM tarafından henüz açıklanmadı; etiketler varsayımdır.',
           'subjects': subjects}
    path = os.path.join(ROOT, 'data', 'curriculum.js')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        f.write('// Generated by scripts/build_curriculum.py — do not edit by hand.\n')
        f.write('window.CURRICULUM = ')
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write(';\n')
    print(f'wrote {path}: {len(subjects)} subjects, {total_topics} topics, {total_outcomes} outcomes')


if __name__ == '__main__':
    build(sys.argv[1])

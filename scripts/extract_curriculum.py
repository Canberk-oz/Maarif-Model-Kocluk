#!/usr/bin/env python3
"""Extract themes/units, content-framework topics and learning outcomes from
official MEB TYMM program PDFs (text produced by `pdftotext -layout`).

Usage: python3 -I scripts/extract_curriculum.py <subject_key> <file.txt>  -> JSON on stdout
"""
import json, re, sys

LABELS = re.compile(r'^\s*(Genellemeler|Anahtar Kavramlar|Sembol ve Gösterimler|ÖĞRENME\b|ÖĞRENME-|Temel Kabuller|'
                    r'Ön Değerlendirme|Köprü Kurma|Öğrenme-Öğretme|ÖĞRENME ÇIKTILARI|FARKLILAŞTIRMA|ÖĞRETMEN|'
                    r'Zenginleştirme|Destekleme|PROGRAMLAR ARASI|ALAN|KAVRAMSAL|EĞİLİMLER|DERS SAATİ|Kısaltmalar)')
GRADE = re.compile(r'^\s{0,12}(9|10|11|12)\.\s*SINIF(?: TEMALARI)?\s*$|^\s{0,12}(HAZIRLIK) SINIFI(?: TEMALARI)?\s*$')
THEME = re.compile(r'^\s*(\d+)\.\s*(TEMA|ÜNİTE)\s*:\s*(.+?)\s*$')
CODE = re.compile(r'^\s*(?:[A-ZÇĞİÖŞÜ ]{0,40}?\s)?([A-ZÇĞİÖŞÜ]{2,5})\.(\d{1,2}|H)\.(\d+)\.(\d+)\.\s+(.+?)\s*$')
HOURS = re.compile(r'DERS SAATİ\s+(\d+)')
PAGEHDR = re.compile(r'ÖĞRETİM PROGRAMI\s*$|^\s*\d{1,3}\s*$')

def clean(s):
    s = re.sub(r'\s{2,}.*$', '', s.strip())  # drop right-hand column remnants
    return s

def join_items(block):
    items, lastlen = [], 0
    for l in block:
        if items and (items[-1].endswith((',', '-', '–', ';', ' ve', ' ile')) or re.match(r'^[a-zçğıöşü(]', l)
                      or items[-1].count('(') > items[-1].count(')') or (STYLE['nested'] and lastlen >= 68 and '•' not in l and (',' in items[-1] or ',' in l))):
            prev = items[-1]
            items[-1] = (prev[:-1] if prev.endswith('-') else prev + ' ') + l
        else:
            items.append(l)
        lastlen = len(l)
    out = []
    for it in items:
        if '•' in it:
            out += [x.strip() for x in it.split('•') if x.strip()]
        else:
            out.append(it)
    return out

NESTED = {'biyoloji', 'kimya'}
STYLE = {'nested': False}

def build_topics(raw):
    blocks, b = [], []
    for l in raw + ['']:
        if l:
            b.append(l)
        elif b:
            blocks.append(b); b = []
    topics = []
    for blk in blocks:
        items = join_items(blk)
        if not STYLE['nested']:
            block_start = len(topics)
            for it in items:
                if re.match(r'^Örnek Ülke(ler)?$', it):
                    continue
                if len(topics) > block_start and len(topics[-1]['name']) >= 70 and len(it.split()) <= 4:
                    topics[-1]['name'] += ' ' + it
                else:
                    topics.append({'name': it.strip(), 'details': ''})
            continue
        if len(items) >= 2 and ',' not in items[0] and ':' not in items[0] and len(items[0]) < 60 and (
                (len(items) == 2 and (',' in items[1] or len(items[1]) > 60)) or (len(items) <= 3 and any(',' in x for x in items[1:]))):
            topics.append({'name': items[0], 'details': ' '.join(items[1:])})
            continue
        for it in items:
            m = re.match(r'^([^:,]{3,90}):\s*(.+)$', it)
            if m:
                topics.append({'name': m.group(1).strip(), 'details': m.group(2).strip()})
            else:
                topics.append({'name': it.strip(), 'details': ''})
    # heading separated from its detail paragraph by a blank line
    merged = []
    for t in topics:
        if STYLE['nested'] and merged and not merged[-1]['details'] and ',' in t['name'] and len(t['name']) > 60 and not t['details'] \
                and ',' not in merged[-1]['name']:
            merged[-1]['details'] = t['name']
        else:
            merged.append(t)
    return [t for t in merged if len(t['name']) > 2]

def main(key, path):
    STYLE['nested'] = key in NESTED
    lines = open(path, encoding='utf-8').read().split('\n')
    # skip table of contents / front matter: start at first "SINIF" header followed by a theme
    grade, themes, cur = None, [], None
    i = 0
    while i < len(lines):
        ln = lines[i].replace('\f', '')
        g = GRADE.match(ln)
        if g:
            grade = g.group(1) or 'H'
        t = THEME.match(ln)
        if t and grade:
            cur = {'grade': grade, 'no': int(t.group(1)), 'kind': t.group(2), 'title': t.group(3).strip(),
                   'hours': None, 'content': [], 'outcomes': []}
            themes.append(cur)
        if cur:
            h = HOURS.search(ln)
            if h and cur['hours'] is None:
                cur['hours'] = int(h.group(1))
            c = CODE.match(ln)
            if c and (c.group(2) == grade or (grade == 'H' and c.group(2) == 'H')):
                code = f'{c.group(1)}.{c.group(2)}.{c.group(3)}.{c.group(4)}'
                text = clean(c.group(5))
                # continuation lines (indented, not a sub-bullet, not another code)
                j = i + 1
                while j < len(lines) and text.endswith(('-', ',')) or (j < len(lines) and re.match(r'^\s{20,}[a-zçğıöşü]', lines[j]) and not re.match(r'^\s*[a-zçğ]\)', lines[j])):
                    nxt = lines[j].strip()
                    if not nxt or re.match(r'^[a-zçğ]\)', nxt) or CODE.match(lines[j]):
                        break
                    text = (text[:-1] if text.endswith('-') else text + ' ') + clean(nxt)
                    j += 1
                if not any(o['code'] == code for o in cur['outcomes']):
                    cur['outcomes'].append({'code': code, 'text': text})
            if 'İÇERİK ÇERÇEVESİ' in ln and not re.match(r'^\s*\d', ln):
                after = ln.split('İÇERİK ÇERÇEVESİ', 1)[1]
                raw = [clean(after)] if after.strip() else []
                j = i + 1
                while j < len(lines):
                    l2 = lines[j].replace('\f', '')
                    if LABELS.match(l2) or THEME.match(l2) or CODE.match(l2) or GRADE.match(l2):
                        break
                    if PAGEHDR.search(l2) or re.match(r'^\s*\d{1,3}\s*$', l2):
                        j += 1; continue
                    raw.append(clean(l2) if l2.strip() else '')
                    j += 1
                cur['content'].extend(build_topics(raw))
        i += 1
    # merge duplicate theme headers (same grade+no)
    merged = {}
    for t in themes:
        k = (t['grade'], t['no'])
        if k in merged:
            m = merged[k]
            m['hours'] = m['hours'] or t['hours']
            m['content'] += [c for c in t['content'] if c not in m['content']]
            m['outcomes'] += [o for o in t['outcomes'] if o['code'] not in {x['code'] for x in m['outcomes']}]
        else:
            merged[k] = t
    out = [t for t in merged.values() if t['outcomes'] or t['content']]
    json.dump({'subject': key, 'themes': out}, sys.stdout, ensure_ascii=False, indent=1)

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])

// Writes KONULAR.md: the full topic list from data/curriculum.js, for review.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = fileURLToPath(new URL('..', import.meta.url));
const ctx = { window: {} };
vm.runInNewContext(readFileSync(root + 'data/curriculum.js', 'utf8'), ctx);
const C = ctx.window.CURRICULUM;
const tyt = { muhtemel: 'TYT', belirsiz: 'TYT?' };
let md = `# Konu listesi (SAY: TYT + AYT Matematik/Fen)\n\n${C.note}\n\n`;
md += 'Etiketler: **TYT** = mevcut uygulamaya göre TYT kapsamında; **TYT?** = 2028 TYT kapsamı belirsiz; **AYT** = AYT-SAY kapsamında.\n\n';
for (const s of C.subjects) {
  const n = s.units.reduce((a, u) => a + u.topics.length, 0);
  md += `## ${s.name} (${n} konu)\n\nKaynak: [${s.source.title}](${encodeURI(s.source.url)})${s.curated ? ' — *derlenmiş liste, bkz. SOURCES.md*' : ''}\n\n`;
  for (const u of s.units) {
    const tags = [tyt[u.exam.tyt], u.exam.ayt && 'AYT'].filter(Boolean).join(' · ');
    md += `### ${u.grade ? u.grade + '. sınıf — ' : ''}${u.no && u.grade ? u.no + '. ' + u.kind + ': ' : ''}${u.title}${u.hours ? ` (${u.hours} ders saati)` : ''} — ${tags}\n\n`;
    let group = null;
    for (const t of u.topics) {
      if (t.group && t.group !== group) { group = t.group; md += `- **${group}**\n`; }
      const ind = t.group ? '  ' : '';
      md += `${ind}- ${t.name}${t.detail ? ` _(${t.detail})_` : ''}${t.sub?.length ? ` — ${t.sub.join('; ')}` : ''}\n`;
    }
    if (u.outcomes.length) md += `\n<details><summary>Öğrenme çıktıları (${u.outcomes.length})</summary>\n\n${u.outcomes.map((o) => `- \`${o.code}\` ${o.text}`).join('\n')}\n\n</details>\n`;
    md += '\n';
  }
}
writeFileSync(root + 'KONULAR.md', md);
console.log('wrote KONULAR.md', md.length, 'chars');

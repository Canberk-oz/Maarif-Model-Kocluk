# Maarif Model Koçluk

YKS 2028'e (Türkiye Yüzyılı Maarif Modeli'nin ilk lise kuşağı) hazırlanan bir SAY öğrencisi için kişisel çalışma takip uygulaması: haftalık program, soru takibi, hata defteri, deneme analizi.

**Durum:** Adım 0 tamam: konu veritabanı. Ekranlar henüz yok.

- `KONULAR.md`: tüm konu listesi (gözden geçirmek için)
- `data/curriculum.js`: uygulamanın konu veritabanı (üretilmiş dosya, elle düzenlenmez)
- `data/exam.js`: YKS yapısı (**varsayım**, 2028 için ÖSYM açıklaması bekleniyor)
- `SOURCES.md`: kaynaklar ve verinin nasıl üretildiği

## Veriyi yeniden üretmek

```bash
# PDF'leri SOURCES.md'deki bağlantılardan indirip metne çevirin (ders adlarıyla: matematik.txt, fizik.txt, ...)
pdftotext -layout matematik.pdf txt/matematik.txt
python3 -I scripts/build_curriculum.py txt
node scripts/validate-data.mjs
node scripts/render-topics.mjs
```

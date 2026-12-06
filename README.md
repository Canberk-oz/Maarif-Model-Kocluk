# Maarif Model Koçluk: Çalışma Koçu

YKS 2028'e (Türkiye Yüzyılı Maarif Modeli'nin ilk lise kuşağı) hazırlanan bir SAY öğrencisi için kişisel çalışma takibi.

**Aç:** https://canberk-oz.github.io/Maarif-Model-Kocluk/ (telefonda tarayıcı menüsünden "Ana ekrana ekle").

## Ne yapar
- **Bugün:** günün program blokları, bugün tekrar edilecek hatalar, sınava kalan gün.
- **Program:** haftalık plan; her güne konu, soru hedefi, deneme veya hata tekrarı ekle. Geçen haftayı kopyala, planlanan ve yapılanı karşılaştır.
- **Konular:** 2026 Maarif programlarındaki tüm konular (TYT + AYT-SAY). Durum, kaydettiğin sorulara göre hesaplanır (Başlanmadı → Öğreniliyor → Pekişiyor → Sağlam).
- **Hızlı kayıt (+):** çözülen, doğru ve yanlış sayısını 10 saniyede kaydet.
- **Hatalar:** yanlış sorular (fotoğrafıyla), nedenleriyle birlikte; 1, 3, 7 ve 21 gün sonra yeniden çözmen için karşına çıkar. Üst üste iki kez doğru çözülen soru defterden çıkar.
- **Denemeler:** netleri gir, her yanlışı konusuna ve nedenine bağla, "net kaybı nereden?" analizini gör.

Veriler yalnızca telefonun tarayıcısında saklanır (sunucu yok). **Ayarlar > Yedek al** ile düzenli yedek al.

## Dosyalar
- `index.html`, `css/`, `js/`: uygulama (derleme adımı yok, düz JavaScript)
- `data/curriculum.js`: konu veritabanı (üretilmiş dosya), `KONULAR.md`: okunabilir liste
- `data/exam.js`: YKS yapısı (**varsayım**: 2028 için ÖSYM açıklaması bekleniyor)
- `SOURCES.md`: kaynaklar ve verinin nasıl üretildiği

## Testler
```bash
node tests/stats.test.mjs      # hesaplama mantığı
node tests/smoke.mjs           # uçtan uca (Playwright, telefon görünümü)
SMOKE_URL=https://canberk-oz.github.io/Maarif-Model-Kocluk/ node tests/smoke.mjs  # yayındaki sitede
node scripts/validate-data.mjs # konu verisi
```

## Konu verisini yeniden üretmek
```bash
# PDF'leri SOURCES.md'deki bağlantılardan indirip metne çevirin (matematik.txt, fizik.txt, ...)
pdftotext -layout matematik.pdf txt/matematik.txt
python3 -I scripts/build_curriculum.py txt
node scripts/validate-data.mjs && node scripts/render-topics.mjs
```

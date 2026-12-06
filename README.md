# Maarif Model Koçluk: Çalışma Koçu

YKS 2028'e (Türkiye Yüzyılı Maarif Modeli'nin ilk lise kuşağı) hazırlanan bir SAY öğrencisi için kişisel çalışma takibi.

**Aç:** https://canberk-oz.github.io/Maarif-Model-Kocluk/. Ana ekrana eklenince uygulama gibi açılır ve internet olmadan da çalışır (Ayarlar > Ana ekrana ekle). iPhone'da ana ekrandaki uygulama Safari'deki verileri görmez: önce yedek al, sonra uygulamada geri yükle.

## Ne yapar
- **Bugün:** günün program blokları, bugün tekrar edilecek hatalar, sınava kalan gün.
- **Program:** haftalık plan; her güne konu, soru hedefi, deneme veya hata tekrarı ekle. Geçen haftayı kopyala, planlanan ve yapılanı karşılaştır.
- **Hazırla:** haftanın boş zamanını senin verinle doldurur: deneme günü, tekrar zamanı gelen hatalar, her gün paragraf, sonra derslere sınavdaki ağırlıklarına göre dağıtılmış bloklar. Konular; okulda işlenip başlanmamış, doğruluğu düşük, açık hatası olan, denemede yanlış yapılan ve uzun süredir çalışılmayan konulardan seçilir. Her bloğun nedeni yazar. Geçen hafta blokların %60'ından azı yapıldıysa program hafifler.
- **Hafta özeti:** planlanan ve yapılan, günlere ve derslere göre soru, hata defteri, deneme neti, ilerleyen konular, en çok yanlış. Kendine bir not bırakırsın; not gelecek haftanın özetinde karşına çıkar.
- **İstatistik (📊):** son 12 haftanın günlük soru takvimi, haftalık soru ve hedef, derslere göre doğruluk, müfredatın ne kadarına başlandığı, hata nedenleri.
- **Konular:** 2026 Maarif programlarındaki tüm konular (TYT + AYT-SAY). Durum, kaydettiğin sorulara göre hesaplanır (Başlanmadı → Öğreniliyor → Pekişiyor → Sağlam).
- **Hızlı kayıt (+):** çözülen, doğru ve yanlış sayısını 10 saniyede kaydet.
- **Hatalar:** yanlış sorular (fotoğrafıyla), nedenleriyle birlikte; 1, 3, 7 ve 21 gün sonra yeniden çözmen için karşına çıkar. Üst üste iki kez doğru çözülen soru defterden çıkar.
- **Denemeler:** netleri gir, her yanlışı konusuna ve nedenine bağla, "net kaybı nereden?" analizini gör.

Veriler yalnızca telefonun tarayıcısında saklanır (sunucu yok). **Ayarlar > Yedek al** ile düzenli yedek al.

## Dosyalar
- `index.html`, `css/`, `js/`: uygulama (derleme adımı yok, düz JavaScript)
- `sw.js`, `manifest.webmanifest`, `icons/`: çevrimdışı çalışma ve ana ekran simgesi
- `vendor/`: HEIC fotoğraf çevirici (Samsung'un "yüksek verimli" fotoğrafları için; yalnızca gerektiğinde yüklenir), lisans notlarıyla
- `data/curriculum.js`: konu veritabanı (üretilmiş dosya), `KONULAR.md`: okunabilir liste
- `data/exam.js`: YKS yapısı (**varsayım**: 2028 için ÖSYM açıklaması bekleniyor)
- `SOURCES.md`: kaynaklar ve verinin nasıl üretildiği

## Testler
```bash
node tests/stats.test.mjs      # hesaplama mantığı
node tests/planner.test.mjs    # Hazırla
node tests/sw-list.test.mjs    # çevrimdışı önbellek listesi ve sürümü
node tests/smoke.mjs           # uçtan uca (Playwright, telefon görünümü)
node tests/offline.mjs         # internet yokken açılış
SMOKE_URL=https://canberk-oz.github.io/Maarif-Model-Kocluk/ node tests/smoke.mjs  # yayındaki sitede
node scripts/validate-data.mjs # konu verisi
```

Uygulama dosyalarından birini değiştirdikten sonra `node scripts/sw-version.mjs` çalıştır. Bu, önbellek sürümünü günceller; böylece telefonlara yeni sürüm gelir (`sw-list` testi bunu kontrol eder).

## Konu verisini yeniden üretmek
```bash
# PDF'leri SOURCES.md'deki bağlantılardan indirip metne çevirin (matematik.txt, fizik.txt, ...)
pdftotext -layout matematik.pdf txt/matematik.txt
python3 -I scripts/build_curriculum.py txt
node scripts/validate-data.mjs && node scripts/render-topics.mjs
```

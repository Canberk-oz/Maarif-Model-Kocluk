# Maarif Model Koçluk: Çalışma Koçu

YKS 2028'e (Türkiye Yüzyılı Maarif Modeli'nin ilk lise kuşağı) hazırlanan bir SAY öğrencisi için kişisel çalışma takibi.

**Aç:** https://canberk-oz.github.io/Maarif-Model-Kocluk/. Ana ekrana eklenince uygulama gibi açılır ve internet olmadan da çalışır (Ayarlar > Ana ekrana ekle). iPhone'da ana ekrandaki uygulama Safari'deki verileri görmez: önce yedek al, sonra uygulamada geri yükle.

## Ne yapar
- **Bugün:** bugünkü soru halkası, haftanın günleri ve haftalık hedef, sıradaki blok, tekrar bekleyen hatalar.
- **Program:** haftalık plan; her güne konu, soru hedefi, deneme veya hata tekrarı ekle. Geçen haftayı kopyala, planlanan ve yapılanı karşılaştır.
- **Hazırla:** önce **"Hedefin ne?"** diye sorar, her ders için ayrı:
  - **Okuldakini pekiştir:** okulun işlediği konular (işaretlemediysen tarihe göre tahmin edilir), zayıftan güçlüye.
  - **Okulun önüne geç:** sıradaki konuları kendin çalış. Her yeni konu önce bir *konu çalışması* bloğu, 1-2 gün sonra bir *soru* bloğu olur. İstersen "11. sınıfı şu tarihe kadar bitir" tarihi ver: gereken haftalık konu sayısı hesaplanır, yetişmiyorsa söylenir. Sınıfın konuları bitince 12. sınıfa geçer.
  - **Önceki yılların eksiklerini kapat:** 9-10. sınıfın oturmamış konuları (zamanın ~%20'si). Açmazsan önceki yıllar planlanmaz.
  - Pekiştirme ↔ önden gitme dengesini uygulama önerir (okuldaki konuların ne kadarı henüz pekişmediyse o kadar çok pekiştirme), sen değiştirebilirsin.
  - **Bu hafta mutlaka olsun:** istediğin konuları seç, önce onlar girer.
  - **Haftalık soru hedefi:** önceki haftanın %90'ını tutturduysan %10 artar, %60'ın altındaysa düşer; sen de değiştirebilirsin. Hedef, soru bloklarına hızına göre dağıtılır; Bugün, Program, haftalık özet ve İstatistik'te görünür.
  - **Konu tekrarı:** "Pekişiyor" bir konu 2 hafta, "Sağlam" bir konu 1 ay çalışılmazsa kısa bir soru tekrarı olarak geri gelir (konu kartında "Sonraki tekrar" yazar).
  - Ayrıca deneme günü, tekrar zamanı gelen hatalar ve her gün paragraf (Türkçe seçilmese de). Her bloğun nedeni yazar. Geçen hafta blokların %60'ından azı yapıldıysa program hafifler.
- **Hafta özeti:** planlanan ve yapılan, günlere ve derslere göre soru, hata defteri, deneme neti, ilerleyen konular, en çok yanlış. Kendine bir not bırakırsın; not gelecek haftanın özetinde karşına çıkar.
- **İstatistik (📊):** son 12 haftanın günlük soru takvimi, haftalık soru ve hedef, okulun önüne geçtiğin derslerde ilerleme ve bitiş tahmini, derslere göre doğruluk, müfredatın ne kadarına başlandığı, hata nedenleri.
- **Konular:** 2026 Maarif programlarındaki tüm konular (TYT + AYT-SAY). Durum, kaydettiğin sorulara göre hesaplanır (Başlanmadı → Öğreniliyor → Pekişiyor → Sağlam).
- **Hızlı kayıt (+):** çözülen, doğru ve yanlış sayısını 10 saniyede kaydet. Yanlış yazdıysan kaydettikten sonraki "Düzenle"ye, Bugün'deki kayda ya da "Geçmiş kayıtlar"a dokunarak düzeltir ya da silersin; dünkü bir kaydı da tarih seçerek girebilirsin.
- **Hatalar:** yanlış sorular (fotoğrafıyla), nedenleri ve isteğe bağlı 1-5 zorlukla birlikte (zorluğa göre süzülebilir); 1, 3, 7 ve 21 gün sonra yeniden çözmen için karşına çıkar. Üst üste iki kez doğru çözülen soru defterden çıkar.
- **Denemeler:** netleri gir, her yanlışı konusuna ve nedenine bağla, "net kaybı nereden?" analizini gör.

**Görünüm (Ayarlar > Görünüm):** dört renk (Yaprak, Okyanus, Lavanta, Şeftali) ve Açık / Koyu / Telefona göre. Varsayılan açık tema.

**Hesap ve eşitleme (Ayarlar):** telefon, bilgisayar ve tablet aynı verileri kullanır. Veriler cihazda parolayla şifrelenip kendi Supabase projene gider; sunucu içeriği okuyamaz. Kurulum: [docs/ESITLEME.md](docs/ESITLEME.md). Bilgisayarda ve yatay tablette menü solda durur.

**Grup (üstteki 👥):** arkadaşlarınla grup. Kimse kimsenin ilerlemesini görmez:
- **Haftalık ortak hedef:** grubu kuran koyar. Hedefe ulaşanın adının yanında yalnızca "✓" çıkar; sayılar görünmez.
- **Soru sor:** takıldığın soruyu (hata defterinden **Gruba sor** ile, fotoğrafıyla) sorarsın. Arkadaşların yazıyla ve/veya fotoğrafla cevaplar; anlayınca **Anladım** dersin.
- Gruptaki her şey davet koduyla şifrelenir; sunucu okuyamaz. Soru ve cevap fotoğrafları "Anladım"dan 30 gün sonra (en geç 60 gün sonra) silinir, yazılar kalır.
- Yeni hesap yalnızca bir grubun davetiyle açılır.

**Fotoğraflar:** gri tonlu WebP olarak kaydedilir; renkli JPEG'in üçte biri kadar yer tutar, yazı net kalır. Kişi başına 150 MB bulut alanı var (Ayarlar'da görünür). Dolunca **Yer aç**, defterden çıkmış soruların fotoğraflarını seçip siler. Fotoğraflar diğer cihazlara ancak açıldıklarında iner.

Hesapla giriş yapılmadıysa veriler yalnızca cihazın tarayıcısında saklanır (sunucu yok). **Ayarlar > Yedek al** ile düzenli yedek al.

## Dosyalar
- `index.html`, `css/`, `js/`: uygulama (derleme adımı yok, düz JavaScript)
- `sw.js`, `manifest.webmanifest`, `icons/`: çevrimdışı çalışma ve ana ekran simgesi
- `fonts/`: Nunito yazı tipi (SIL OFL 1.1), internet olmadan da çalışsın diye uygulamanın içinde
- `vendor/`: HEIC fotoğraf çevirici (Samsung'un "yüksek verimli" fotoğrafları için; yalnızca gerektiğinde yüklenir), lisans notlarıyla
- `data/curriculum.js`: konu veritabanı (üretilmiş dosya), `KONULAR.md`: okunabilir liste
- `data/exam.js`: YKS yapısı (**varsayım**: 2028 için ÖSYM açıklaması bekleniyor)
- `SOURCES.md`: kaynaklar ve verinin nasıl üretildiği

## Testler
```bash
node tests/stats.test.mjs      # hesaplama mantığı
node tests/planner.test.mjs    # Hazırla
node tests/merge.test.mjs      # cihazlar arası birleştirme
node tests/sw-list.test.mjs    # çevrimdışı önbellek listesi ve sürümü
node tests/smoke.mjs           # uçtan uca (Playwright, telefon görünümü, yerel http sunucusuyla)
node tests/offline.mjs         # internet yokken açılış
node tests/sync.mjs            # iki cihaz arasında eşitleme (sahte Supabase ile)
node tests/sync-live.mjs       # gerçek Supabase projesinde, kendini silen bir deneme hesabıyla
node tests/groups-live.mjs     # gerçek projede grup: davetle kayıt, hedef ✓, soru-cevap, fotoğraf süresi, çıkarılan üye
                               # (iki canlı test de api.supabase.com için bir erişim anahtarı ister: tests/live-seed.mjs)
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

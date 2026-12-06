# Kaynaklar

Uygulamadaki konu listesi ve sınav bilgileri aşağıdaki kaynaklara dayanır. Her kaynağın ne için kullanıldığı yanında yazılıdır. Son kontrol: 6 Aralık 2026.

## Resmî öğretim programları (konu listesinin tek kaynağı)

MEB Talim ve Terbiye Kurulu Başkanlığı Müfredat Portalı, [mufredat.meb.gov.tr/Programlar.aspx](https://mufredat.meb.gov.tr/Programlar.aspx). Kullanılan sürüm: **2026 güncellemesi** (TTK kararları 13 Mayıs 2026; Tarih 8 Haziran 2026). İnternetteki birçok liste hâlâ 2024 sürümünü kullanıyor.

| Ders | Program | Kullanım |
|---|---|---|
| Matematik | [TYMM Matematik (Hazırlık, 9-12) (2026)](https://mufredat.meb.gov.tr/Dosyalar/2026518151640408-matedöp.pdf) | Temalar, içerik çerçevesi, öğrenme çıktıları (hazırlık sınıfı hariç) |
| Fizik | [TYMM Fizik (9-12) (2026)](https://mufredat.meb.gov.tr/Dosyalar/2026518151437471-fizikdöp.pdf) | aynı |
| Kimya | [TYMM Kimya (9-12) (2026)](https://mufredat.meb.gov.tr/Dosyalar/2026518151539674-kimya.pdf) | aynı |
| Biyoloji | [TYMM Biyoloji (9-12) (2026)](https://mufredat.meb.gov.tr/Dosyalar/202651815105221-biyolojidöp.pdf) | aynı |
| Tarih | [TYMM Tarih (9-11) (2026)](https://mufredat.meb.gov.tr/Dosyalar/2026691344767-tarihdöp.pdf) | aynı |
| İnkılap Tarihi | [TYMM T.C. İnkılap Tarihi ve Atatürkçülük (12) (2026)](https://mufredat.meb.gov.tr/Dosyalar/2026716114859749-ınkılaptarihi.pdf) | aynı |
| Coğrafya | [TYMM Coğrafya (9-12) (2026)](https://mufredat.meb.gov.tr/Dosyalar/2026518151120283-cogdöp.pdf) | aynı |
| Felsefe | [TYMM Felsefe (10-11) (2026)](https://mufredat.meb.gov.tr/Dosyalar/2026518151339111-felsefedöp.pdf) | aynı |
| Din Kültürü | [TYMM Din Kültürü ve Ahlak Bilgisi (9-12) (2026)](https://mufredat.meb.gov.tr/Dosyalar/2026313101155916-dkab912.pdf) | aynı |
| Türk Dili ve Edebiyatı | [TYMM TDE (Hazırlık, 9-12) (2026)](https://mufredat.meb.gov.tr/Dosyalar/2026518151228236-edebiyatdöp.pdf) | Yalnızca TYT Türkçe listesini doğrulamak için (aşağıya bakın) |

**Nasıl çıkarıldı:** PDF'ler `pdftotext -layout` ile metne çevrildi, `scripts/extract_curriculum.py` her ünite/temanın "İçerik Çerçevesi" ve "Öğrenme Çıktıları" bölümlerini ayıkladı, `scripts/build_curriculum.py` PDF'lerle karşılaştırılarak gözden geçirilmiş birkaç düzeltmeyi uyguladı (her biri kodda `FIXES` / `TOPIC_SPLITS` altında listeli) ve `data/curriculum.js` dosyasını üretti. `scripts/validate-data.mjs` veriyi denetler (tekrarlayan kimlik, eksik kaynak, öğrenme çıktısı numaralarında boşluk).

**Türkçe neden derlenmiş:** 2026 TDE programı sınıf bazlı dil bilgisi konusu listelemiyor; beceri temelli (okuma, yazma, dinleme/izleme, konuşma) ve dil bilgisini metin içinde işliyor. Programın "Temel Kabuller" bölümleri öğrencinin bildiğini varsaydığı dil bilgisi konularını adlandırıyor (ses bilgisi, yazım ve noktalama, kelime ve cümle düzeyinde şekil bilgisi, fiilde kip ve çatı, cümlenin ögeleri). TYT Türkçe listesi bu konular ve ÖSYM'nin mevcut TYT Türkçe testinin soru türleri üzerine elle derlendi.

## Sınav (YKS 2028)

- MEB, 15 Aralık 2025: [YKS ve LGS'de yeni müfredata uyumlu soru modeli 2028'de hayata geçecek](https://www.meb.gov.tr/yks-ve-lgsde-yeni-mufredata-uyumlu-soru-modeli-2028de-hayata-gececek/haber/39265/tr). Sınav sistemi aynı kalıyor, değişen soru modeli (beceri ve bağlam temelli, çoktan seçmeli); sorular program kapsamında.
- MEB, 1 Nisan 2026: [Bağlam Temelli Çoktan Seçmeli Soru Yazım Kılavuzu](https://www.meb.gov.tr/olcme-ve-degerlendirme-sisteminde-koklu-degisiklikler-iceren-soru-yazim-kilavuzu-hazirlandi/haber/40284/tr). Merkezî sınavlar ve ders kitapları için başvuru kaynağı.
- **Açıklanmamış olanlar:** 2028 için soru sayıları, ders dağılımı, süreler, puanlama ve sınav tarihi. ÖSYM'nin bu konuda yayımladığı bir metin bulunamadı. `data/exam.js` son uygulanan TYT/AYT yapısını **varsayım** olarak kullanır; TYT/AYT etiketleri de varsayımdır (TYT = ağırlıkla 9-10. sınıf ortak içerik; 11-12 için "TYT?").

## Öğrenme bilimi (uygulamanın tasarım kararları)

- Dunlosky, J. ve ark. (2013). *Improving Students' Learning With Effective Learning Techniques.* Psychological Science in the Public Interest, 14(1). Soru çözerek hatırlama (practice testing) ve aralıklı tekrar (distributed practice) en yüksek yararlılıkta; yeniden okuma, altını çizme ve özet çıkarma düşük.
- Aralıklı tekrar ve karışık (interleaved) çalışma: Rohrer & Taylor (2007), Cepeda ve ark. (2006).

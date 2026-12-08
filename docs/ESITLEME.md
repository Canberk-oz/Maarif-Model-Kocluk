# Cihazlar arası eşitleme: kurulum

> Bu sitenin projesi kuruldu (`js/config.js`). Aşağıdaki adımlar, uygulamayı başka bir Supabase projesine bağlamak için.

Uygulama telefon, bilgisayar ve tablet arasında verileri kendiliğinden eşitleyebilir. Bunun için verilerin bir sunucuda durması gerekir. Sunucu, senin açacağın ücretsiz bir **Supabase** projesidir.

- Veriler gönderilmeden önce cihazda **parolanla şifrelenir** (fotoğraflar dahil). Sunucuda yalnızca okunamayan baytlar durur.
- Parolanın kendisi sunucuya gitmez; sunucuya ondan türetilmiş başka bir değer gider.
- Parolanı unutursan buluttaki kopya açılamaz, sıfırlanamaz da. Cihazlardaki veriler durur; yeni bir hesapla yeniden başlayabilirsin.

Kurulum bir kez yapılır, 10 dakika kadar sürer.

## 1. Supabase projesi aç
1. https://supabase.com → **Start your project**: GitHub hesabınla giriş yap.
2. **New project**:
   - Name: `calisma-kocu`
   - Database password: **Generate** ile üret, bir yere kaydet. Uygulama bunu kullanmaz.
   - Region: **Central EU (Frankfurt)**
   - Plan: Free
3. Proje hazırlanırken bir iki dakika bekle.

## 2. Tabloları kur
1. Soldaki menüden **SQL Editor** → **New query**.
2. Bu depodaki [`supabase/setup.sql`](../supabase/setup.sql) dosyasının tamamını yapıştır → **Run**. "Success" görmelisin.
3. Yeni bir sorguda [`supabase/groups.sql`](../supabase/groups.sql) için de aynısını yap. Bu dosya grupları, kişi başına 150 MB fotoğraf sınırını ve davetsiz kaydı engelleyen kontrolü kurar.

## 3. Giriş ayarı
**Authentication** → **Sign In / Providers** → **Email**:
- **Confirm email**: kapalı. Uygulama onay e-postası beklemez.
- **Save**.

**Authentication** → **Hooks** → **Before User Created** → **Postgres** → `public.hook_before_user_created` → **Create**. Bundan sonra hesap yalnızca geçerli bir grup davetiyle açılır.

## 4. Adresi ve anahtarı uygulamaya ver
**Project Settings** → **API Keys** (ya da **Data API**) sayfasından iki değeri al:
- **Project URL**: `https://xxxx.supabase.co`
- **Publishable key** (ya da eski adıyla **anon public**)

İkisi de herkese açık olacak şekilde tasarlanmıştır; gizli değildir. Hangi verinin okunup yazılabileceğini `setup.sql` içindeki kurallar belirler.

**Secret key** / **service_role** anahtarını hiçbir yere yapıştırma.

Bu iki değer `js/config.js` dosyasına yazılır, ardından site güncellenir.

## 5. İlk hesap
Hesap açmak için davet gerekir. İlk hesapta davet olmadığından, kancayı (3. adım) ilk hesabı açtıktan sonra aç:
1. Telefonda (verilerin olduğu cihazda) hesabı aç. Veriler şifrelenip yüklenir.
2. Kancayı aç. Sonra **Grup**'tan bir grup kur; arkadaşların o grubun davet bağlantısıyla hesap açar.
3. Bilgisayarda ve tablette aynı e-posta ve parolayla **Giriş yap**. Veriler gelir.

## Arkadaşları çağırmak
1. Üstteki 👥 → **Grup kur** (grubun adı ve grupta görünecek adın).
2. **Üyeler → Paylaş / kopyala**: bağlantıyı yalnızca katılacak arkadaşlarına gönder.
3. Arkadaşın bağlantıyı açar → **Davetle hesap aç** → kendi e-postası ve parolası. Hesabı açılır ve gruba katılır. Herkesin verisi kendi parolasıyla şifrelenir; kimse kimsenin kayıtlarını görmez.
4. Bağlantı istemediğin birine gittiyse **Yeni kod**: eski kod çalışmaz, üyeler grupta kalır.

## Bilmen gerekenler
- **Eşitleme ne zaman olur:** uygulama açılınca, bir şey değişince (birkaç saniye sonra), internete yeniden bağlanınca ve açıkken 2 dakikada bir. Ayarlar'daki **Şimdi eşitle** ile hemen eşitlersin.
- **İnternetsiz değişiklikler:** iki cihazda internetsiz yapılan değişiklikler, bağlanınca birleşir. Aynı kayıt iki yerde değiştiyse sonra yapılan değişiklik kalır.
- **Tema:** her cihazın kendi teması olur, eşitlenmez.
- **Uzun süre kullanmazsan:** ücretsiz Supabase projeleri bir hafta hiç kullanılmazsa duraklatılır. Supabase panelinden **Restore** ile geri açılır; veriler kaybolmaz. Bu sırada uygulama cihazda çalışmaya devam eder.
- **Ortak bilgisayar:** işin bitince **Ayarlar → Başka seçenekler → Çıkış yap ve bu cihazdan sil**.
- **Dosya yedeği:** eşitleme açıkken de **Yedek al** çalışır. Ara sıra almak iyi olur.
- **Fotoğraf alanı:** kişi başına 150 MB (grup fotoğrafları dahil). Dolarsa yeni fotoğraflar cihazda kalır, yer açılınca yüklenir. Ayarlar'da **Yer aç**.
- **İndirme sınırı:** ücretsiz projede ayda 5 GB indirme var. Eşitleme önce yalnızca bir sürüm numarasına bakar; fotoğraflar cihaza bir kez, açılınca iner. Birkaç arkadaşla bu sınırın çok altında kalınır.

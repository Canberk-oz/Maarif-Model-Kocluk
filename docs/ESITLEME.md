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

## 3. Giriş ayarı
**Authentication** → **Sign In / Providers** → **Email**:
- **Confirm email**: kapalı. Uygulama onay e-postası beklemez.
- **Save**.

## 4. Adresi ve anahtarı uygulamaya ver
**Project Settings** → **API Keys** (ya da **Data API**) sayfasından iki değeri al:
- **Project URL**: `https://xxxx.supabase.co`
- **Publishable key** (ya da eski adıyla **anon public**)

İkisi de herkese açık olacak şekilde tasarlanmıştır; gizli değildir. Hangi verinin okunup yazılabileceğini `setup.sql` içindeki kurallar belirler.

**Secret key** / **service_role** anahtarını hiçbir yere yapıştırma.

Bu iki değer `js/config.js` dosyasına yazılır, ardından site güncellenir.

## 5. Hesap aç, sonra yeni kayıtları kapat
1. Telefonda (verilerin olduğu cihazda) **Ayarlar → Hesap ve eşitleme → Hesap oluştur**. Veriler şifrelenip yüklenir.
2. Bilgisayarda ve tablette aynı e-posta ve parolayla **Giriş yap**. Veriler gelir.
3. Supabase'de **Authentication → Sign In / Providers** → **Allow new users to sign up**: kapalı → **Save**. Böylece projende başka kimse hesap açamaz.

## Bilmen gerekenler
- **Eşitleme ne zaman olur:** uygulama açılınca, bir şey değişince (birkaç saniye sonra), internete yeniden bağlanınca ve açıkken 2 dakikada bir. Ayarlar'daki **Şimdi eşitle** ile hemen eşitlersin.
- **İnternetsiz değişiklikler:** iki cihazda internetsiz yapılan değişiklikler, bağlanınca birleşir. Aynı kayıt iki yerde değiştiyse sonra yapılan değişiklik kalır.
- **Tema:** her cihazın kendi teması olur, eşitlenmez.
- **Uzun süre kullanmazsan:** ücretsiz Supabase projeleri bir hafta hiç kullanılmazsa duraklatılır. Supabase panelinden **Restore** ile geri açılır; veriler kaybolmaz. Bu sırada uygulama cihazda çalışmaya devam eder.
- **Ortak bilgisayar:** işin bitince **Ayarlar → Başka seçenekler → Çıkış yap ve bu cihazdan sil**.
- **Dosya yedeği:** eşitleme açıkken de **Yedek al** çalışır. Ara sıra almak iyi olur.

# InnoVault işletim güvenliği

Bu sürüm anahtar rotasyonu yapmaz. Mevcut AES anahtarı ve şifreli kayıt biçimi korunur. MFA eklenmez; LDAP StartTLS seçimi değiştirilmez. Bu belge Nginx/F5 yapılandırması veya loglaması kurmaz.

## Anahtar ve sır dosyaları

Üretimde `NODE_ENV=production`, `KASA_KEY_FILE` ve `DATABASE_URL_FILE` kullan. `KASA_KEY` ortam değişkeni üretimde reddedilir. Anahtar dosyası yalnızca 32 baytın base64url karşılığını içermeli. Anahtarı repo, uygulama imajı, veritabanı ve DB yedek deposunun dışında, servis hesabının okuyabildiği bir sır dizinine bağla. Örnek Linux konumu `/etc/innovault/secrets/master-key`; Windows konumu `C:\ProgramData\InnoVault\secrets\master-key`. Uygulama otomatik anahtar üretmez veya mevcut dosyayı değiştirmez.

Linux: sır dizini `700`, dosyalar servis sahibiyle `600`; log dizini servis hesabına yazılabilir `700`. Uygulama Unix'te grup/diğer erişimine açık anahtar dosyasını reddeder. Windows'ta `mode` NTFS izinlerini sınırlamaz; aşağıdaki script NTFS erişimini servis hesabı, SYSTEM ve Administrators ile sınırlar. Sır dosyalarında servis hesabına okuma, log dizininde değiştirme yetkisi verir. Servis hesabı erişebilsin diye üst dizin geçiş izinlerini de kurum yöneticisi doğrulamalıdır.

```powershell
# Yönetici terminalinde, mevcut yollar ve gerçek servis hesabıyla çalıştır.
.\ops\Protect-Secrets.ps1 -ServiceAccount 'KURUM\svc_innovault' `
  -SecretDirectory 'C:\ProgramData\InnoVault\secrets' `
  -SecretPath 'C:\ProgramData\InnoVault\secrets\master-key','C:\ProgramData\InnoVault\secrets\database-url' `
  -LogDirectory 'C:\ProgramData\InnoVault\logs'
```

SYSTEM/yönetici veya sunucu kök yetkisi güven sınırıdır; bu izinler sunucu yöneticisine karşı uçtan uca şifreleme sağlamaz. Anahtar dosyası uygulama kullanıcısı tarafından yazılabilir olmak zorunda değildir. İlk kurtarma şifresi dosyasını bootstrap tamamlandıktan sonra servis yapılandırmasından ve kurulum dizininden kaldır; mevcut hesabın şifresi bundan etkilenmez.

API açılırken LDAP bind, ortak kasa ve kişisel kasa tablolarında varsa birer şifreli örnek doğrulanır. Yanlış anahtarla yazma kabul etmeden başlangıç durur. Bu örnekleme tüm satırların bütünlük taraması değildir; boş veritabanında eşleşmeyi kanıtlayacak şifreli veri yoktur.

## Şifreli anahtar yedeği ve doğrulama

Önce `npm run build`. Anahtar yedeği ayrı bir parola ile AES-256-GCM, rastgele tuz/IV ve scrypt (`N=65536,r=8,p=2`) kullanılarak şifrelenir. Parola terminalde görünmeden sorulur; yeni yedekte iki kez istenir. Parolayı komut satırına yazma. Otomasyonda `KASA_BACKUP_PASSWORD_FILE`, erişimi kısıtlı ayrı parola dosyasını gösterebilir; parola/yedek aynı depoda tutulmamalıdır. Yedek parolası unutulursa bu yedek açılamaz.

```powershell
npm run key:backup -- 'C:\ProgramData\InnoVault\secrets\master-key' 'X:\AnahtarYedekleri\innovault-2026-11-24.innovault-key'
npm run key:verify -- 'X:\AnahtarYedekleri\innovault-2026-11-24.innovault-key' 'C:\ProgramData\InnoVault\secrets\master-key'
# Deneme için aktif anahtarı hedefleme; yeni, izole bir dosya kullan.
npm run key:restore -- 'X:\AnahtarYedekleri\innovault-2026-11-24.innovault-key' 'C:\RestoreTest\master-key'
```

Araç mevcut hedef dosyanın üzerine yazmaz. Yedek oluştururken bellekte geri açıp anahtarla eşleştiğini doğrular. `key:verify` dosyaya açık anahtar çıkarmadan yedeği mevcut anahtarla karşılaştırır. Yedek şifreli olsa da Windows dosya ACL'sini sınırla ve kurumun ayrı erişim denetimli yedek deposuna aktar. Yedek takvimi, gerçek uzak hedef ve ayrı parola saklama kurumun işletim sorumluluğudur; bu komutlar otomatik uzak yedek servisi oluşturmaz.

Kurtarma tatbikatında DB yedeğini ayrı PostgreSQL'e geri yükle; geri açılmış anahtar ve bu izole DB ile API'yi yalnızca localhost'ta başlat. Ortak/kişisel kayıt sayısını karşılaştır, yetkili test hesabıyla örnek kayıt aç, mevcut oturumları canlı sisteme taşımadan iptal et. Üretim DB'sine restore yapma. Tatbikat sonrası açık deneme anahtarını ve izole DB'yi kurum prosedürüyle kaldır. DB yedeği ile gereken anahtar yedeğinin tarih/uygulama sürümünü birlikte envantere kaydet; içeriklerini aynı yetki alanında birleştirme.

## Uygulama güvenlik olayları

`SECURITY_LOG_DIR` varsayılan `./.security-logs`; üretimde repo dışında, sadece servis hesabının yazabildiği kalıcı bir dizin seç. Normal `src/index.ts` / `npm start` girişinde açıktır. Örnek önizleme ve LDAP test programı varsayılan olarak log dosyası oluşturmaz.

- JSONL: UTC zaman, sabit olay adı, aktör kullanıcı kimliği, break-glass işareti, hedef/kasa kimliği, HTTP durum kodu ve başarı/başarısızlık. Giriş başarısızsa doğrulanmış aktör olmayabilir; kullanıcı adı veya denenen parola yazılmaz.
- Giriş/çıkış, parola/kurtarma hesabı değişikliği, LDAP ayar/test işlemi, kullanıcı oluşturma/güncelleme (aktiflik, rol ve kasa atamaları dahil), parola sıfırlama, kasa/kayıt oluşturma/değiştirme/silme/arşivleme, erişim ataması, sır görüntüleme/kopyalama, kişisel içe/dışa aktarma ve reddedilen erişimler kaydedilir.
- Şifre, SSH anahtarı, not, kayıt başlığı, form gövdesi, yanıt, dışa aktarım içeriği, çerez/CSRF/Authorization, ham URL ve sorgu parametreleri loga alınmaz. Kullanıcı güncellemesi değerlerin eski/yeni kopyasını tutmaz.
- Aktif `security.jsonl` ve en fazla **4 arşiv**, dosya başına **5 MiB**: toplam yaklaşık **25 MiB** sınırı. UTC günü değiştiğinde veya dosya dolunca döner. Arşivler en çok **30 gün** tutulur; başlangıçta/döndürmede süresi dolanlar temizlenir. Trafik yokken çalışan bir temizleme zamanlayıcısı bulunmaz.
- Aynı log dizinine yalnızca bir API süreci yazmalı. Birden fazla örnekte her örneğe ayrı dizin tanımla; istenirse kurum ajanı bu dosyaları merkezi sisteme okuyabilir. Nginx loglaması gerekmez.
- Disk yazımı istek akışını bekletmez; sıra sınırı **1024 olay**. Kuyruk dolması/yazma hatası standart hataya içeriksiz uyarı verir. Başlangıçta yazılamayan dizin API'yi durdurur. Çalışma sırasında disk hatası işlemleri durdurmaz; ani süreç kapanmasında bekleyen olaylar kaybolabilir. Bu kayıtlar değiştirilemez, işlemlerle atomik bir adli denetim deposu değildir; garanti gereken ortamda kurum merkezi toplayıcısı gerekir.

DB'de `AuditEvent` tablosu ve uygulamada denetim geçmişi ekranı eklenmez. Log dosyaları ve anahtar yedekleri sürüm kontrolünden dışlanır.

## Kurumsal adres ve güvenilen proxy

`PUBLIC_ORIGIN=https://innovault.kurum.example` tarayıcının gördüğü tam köken olmalı; context path içermez. `APP_BASE_PATH=/innovault` iki uygulamada aynı olmalı ve Next üretim derlemesinde verilmelidir. `API_ORIGIN` Next'in eriştiği dahili API adresidir. HTTP localhost yalnız geliştirmede kabul edilir; üretim HTTPS köken ister ve çerez `Secure` olur. `TRUST_PROXY` yalnız gerçek bağlantıyı yapan proxy IP/CIDR'leri içermeli, tüm adreslere veya atlama sayısına açılmamalıdır. Kurumun gerçek domain ve proxy adresleri bilinmeden varsayımsal değerler mevcut yerel yapılandırmaya uygulanmaz.

Uygulama yanıtları çerçeve içine gömmeyi engeller, MIME sniffing'i kapatır ve referrer/cihaz izinlerini sınırlar. CSP şu anda `frame-ancestors`, `object-src`, `base-uri` sınırları içerir; script kaynakları için nonce tabanlı tam bir CSP kurulmuş sayılmaz.

## Bağımlılıklar

Prisma CLI, istemci ve PostgreSQL adaptörü `7.10.1`. `@prisma/config` altındaki `effect`, güvenlik düzeltmesi içeren `3.22.1` sürümüne dar kapsamlı npm override ile sabitlenmiştir. Yeni Prisma sürümü aynı düzeltmeyi içerdiğinde override kaldırılarak yeniden taranmalıdır. `npm ci` kilit dosyasını kullanır; `npm audit` ve `npm audit --omit=dev` hem server hem client için tekrar çalıştırılır. Sıfır npm uyarısı uygulamanın tüm güvenlik risklerinin yok olduğu anlamına gelmez.

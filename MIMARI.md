# InnoVault

## Mimari ve varsayımlar

Hedef tek şirket, tek PostgreSQL veritabanı ve HTTPS üzerinden erişilen tek uygulama kökenidir. Başlangıç varsayımları 15 dakika hareketsizlik, 8 saat azami oturum ve en fazla 5 dakika dizin yetkisi tazelik süresidir. Üretim öncesi bu süreler ve yedekleme hedefleri şirketle doğrulanır.

### Uygulanan kimlik entegrasyonu

Express ve Prisma, yerel ve dizin hesaplarını, oturumları, kasa atamalarını ve kasa kayıtlarını saklar. Önizleme aynı veri modeliyle PGlite ve örnek dizin kullanır. Üretim başlangıç hedefleri aşağıda yer alır. Grup tabanlı kasa atamaları, güçlü yeniden doğrulama ve anahtar rotasyonu bu sürümün dışında kalan tasarım konularıdır.

- LDAP kapalıyken yerel hesaplar, açıkken daha önce eklenmiş dizin hesapları giriş yapar. Kurulumda oluşturulan korumalı yönetici her iki modda da yetkilidir. Mod uyumsuzluğu ile yöneticinin pasifleştirme kararı ayrı alanlardır. Geçersiz oturumlar mod değişikliği işlemi içinde silinir.
- Korumalı yerel süperadmin her iki kimlik modunda giriş yapar, tüm kasalara erişir ve kasa/kayıt oluşturma, düzenleme, kalıcı silme ile kullanıcı yetkilerini yönetir. Diğer sistem yöneticilerinin içerik erişimi kasa atamalarıyla belirlenir. Kasası olmayan LDAP kullanıcısı giriş yapabilir ve boş kasalar sayfasını görür.
- LDAP adayının kullanıcı adı ve değişmez dizin kimliği kaydetmeden önce dizinde yeniden doğrulanır. Kurumsal parola LDAP Bind ile doğrulanır. Yerel parolalar sürümlü scrypt özetiyle saklanır. Geçici şifre sıfırlaması, kasa erişimi en az eşdeğer olan sistem yöneticisi tarafından üye hesapları için yapılır ve mevcut oturumları sonlandırır.
- Bind şifresi ve kayıt sırları AES-256-GCM ile şifrelenir. Bu sürüm her şifreleme için rastgele tuzla ayrı veri anahtarı türetir. İçerik anahtarı ve nonce, şifreli zarfın sürümü ve doğrulama etiketiyle işlenir. LDAP servis hesabı şifresi ayar okuma yanıtında yalnızca tanımlı durumuyla temsil edilir.

```mermaid
flowchart LR
  U[Tarayıcı] --> P[HTTPS reverse proxy]
  P -->|Sayfalar ve statik dosyalar| C[Next.js · client]
  P -->|API v1| A[Express · server]
  A --> D[(PostgreSQL · Prisma)]
  A --> L[LDAP / Active Directory]
  A --> K[Anahtar sağlayıcısı]
```

| Katman | Sorumluluk |
| --- | --- |
| `client/app`, `client/components` | Next.js rotaları, Türkçe arayüz, erişilebilir bileşenler ve formlar. Liste, ayrıntı, form, yetki ve dizin ekranları örnek veri bağdaştırıcısıyla çalışır. |
| `client/lib` | Görünüm tipleri, bağdaştırıcı ve örnek veri. Üretimde aynı ekran bileşenleri HTTP bağdaştırıcısını kullanır. API sözleşmesi sürümlü OpenAPI üzerinden üretilir. |
| `server/src/http` | Express rotaları, şema doğrulama, oturum, CSRF, hata eşleme ve güvenli yanıt başlıkları. |
| `server/src/services`, `server/src/repositories` | Erişim kararı, kayıt yaşam döngüsü, LDAP ve şifreleme. Prisma sorguları ve işlemler veri erişiminde tutulur. |
| `server/prisma` | Şema, indeksler ve sürümlü migration dosyaları. |

## Yetki tablosu

| İşlem | Üye | Sistem yöneticisi | Okuma | Yazma | Kasa yönetimi |
| --- | --- | --- | --- | --- | --- |
| Kullanıcı, LDAP, genel ayarlar | — | ✓ | — | — | — |
| Kasa oluşturma ve ilk yöneticiyi atama | — | ✓ | — | — | — |
| Erişilebilir kasayı listeleme, arama, ayrıntı | Kasa yetkisine bağlı | Kasa yetkisine bağlı | ✓ | ✓ | ✓ |
| Gizli alanı gösterme veya kopyalama | Kasa yetkisine bağlı | Kasa yetkisine bağlı | ✓ | ✓ | ✓ |
| Kayıt oluşturma, düzenleme, arşivleme | Kasa yetkisine bağlı | Kasa yetkisine bağlı | — | ✓ | ✓ |
| Kasa üyelerini ve gruplarını yönetme | Kasa yetkisine bağlı | Kasa yetkisine bağlı | — | — | ✓ |

Korumalı süperadminin tüm kasalarda yönetim erişimi vardır. Bu hesap ilk kurulumda oluşturulur ve LDAP durumundan bağımsız çalışır. Normal hesapların erişimi atamalarla belirlenir. Kasa ve kayıtların kalıcı silinmesi yalnızca korumalı süperadmine açıktır. Ana sayfa erişilebilir kasaları kartlarla listeler.

Express her istekte güncel hesabı ve kasa yetkisini doğrular. Liste ve arama sorgularına izinli kasa koşulu uygulanır. Kasa/kimlik uyuşmazlığı ve kapsam dışı kimlikler için `404`, erişilebilir kasada işlem seviyesi yetersizse `403` döner. Yerel atama iptali sonraki istekte geçerlidir. [OWASP yetkilendirme](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)

Denetim geçmişi özelliği kaldırılmıştır. AuditEvent tablosu migration ile silinir. Kayıtlarda yalnızca son güncelleyen, güncelleme zamanı ve eşzamanlı düzenleme sürümü tutulur.

## Veri modeli

Kişisel kasa `PersonalEntry` tablosunda tutulur: kullanıcı kimliği, başlık, iki kayıt türünden biri, isteğe bağlı kullanıcı adı, etiketler, şifreli içerik, alan listesi, sürüm, arşiv durumu ve güncelleme zamanı. Kullanıcı başına ayrı hesap veya ortak kasa kaydı oluşturulmaz. Sahiplik tüm `/personal/...` işlemlerinde oturumdan alınır ve korumalı yönetici istisnası uygulanmaz. Sunucu kayıtları mevcut ana anahtarla çözer; ayrı parola yalnızca tarayıcıda üretilen şifreli yedek dosyasını korur. Kimlik modu değişikliği kişisel veriyi silmez. İçe aktarma doğrulaması ve ekleme atomiktir; yeni kimliklerle kopya kayıtlar oluşturur.

| Varlık | Alanlar ve ilişkiler |
| --- | --- |
| User | UUID, dizin kimliği, görünen ad, sistem rolü, durum, yerel Argon2id parola özeti ve son dizin doğrulaması. LDAP hesaplarında parola özeti boş. |
| DirectoryGroup, GroupMember | Sağlayıcı ve değişmez grup kimliği, kullanıcı üyelikleri, doğrulama zamanı. AD için `objectGUID`, destekleyen LDAP için `entryUUID`. |
| Vault, VaultGrant | Kasa adı ve açıklaması. Atama tam bir kullanıcı veya gruba ait, kasa başına benzersiz ve isteğe bağlı süreli. |
| Entry | Kasa, başlık, tür, ortam, etiketler, varsa bağlantı kullanıcı adı, sürüm, oluşturan, güncelleyen, zaman ve arşiv bilgisi. Bağlantı kullanıcı adı düz metin saklanır ve yetkili ayrıntı yanıtında sunulur. |
| EntrySecret | Kayıt ve alan kimliği, anahtar sürümü, nonce, şifreli veri, doğrulama etiketi. Parola, token, URL, sunucu, port, servis, TNS ve notlar bu katmanda tutulur. |
| Session | Rastgele oturum kimliğinin özeti, kullanıcı, oluşturma ve son etkinlik zamanı, mutlak bitiş, iptal ve son güçlü doğrulama. |
| DirectoryConfig | Şifreli servis hesabı sırrı ve onaylı dizin ayarları. |

Tüm kayıtlar başlık ve ortam ister. Uygulama hesabı kullanıcı adı ile parola veya token ister. URL isteğe bağlıdır. Veritabanı kaydı kullanıcı adı ve şifreye ek olarak sunucu, port ve servis üçlüsünü veya çok satırlı TNS ister. Güvenli not gövde ister. Port 1–65535 arasındadır. Başlık ve etiketler yalnızca aramaya uygun sınıflandırma içermelidir.

## API ve kullanıcı akışı

1. Kullanıcı `/innovault/login` üzerinden giriş yapar. API oturum çerezi oluşturur ve dönüş hedefini aynı uygulamanın rotalarıyla sınırlar.
2. Kasa seçimi ve filtreler, izinli kayıtların başlık, tür, ortam ve etiketlerini kartlarla gösterir. İlk kayıt otomatik açılmaz. Karta basıldığında arka planı hafif karartan ayrıntı penceresi açılır. Pencere açılıp kapanırken URL istemcide güncellenir; sunucu sayfa çizimi ve liste yenilemesi beklenmez. `GET /vaults/:vaultId/entries/:id` yetkili kullanıcıya kullanıcı adını ve doğrudan görünen alanları tek yanıtta getirir. Şifre, SSH özel anahtarı ve anahtar parolası bu yanıta dahil edilmez; göz düğmesine basıldığında istenir. `POST .../secrets/:field/reveal` ve `.../copy` işlemleri oturumu ve kasa erişimini tekrar doğrular. Açık alanlar yalnızca pencere belleğinde tutulur.
3. Yazma yetkisi olan kişi tür şablonuyla kayıt ekler veya düzenler. API `ETag` verir ve düzenleme/arşivlemede `If-Match` ister. Atomik sürüm koşulu tutmazsa `412` döner. Arayüz taslağı korur ve yeniden yükleme seçeneği sunar. Boş gizli alan mevcut değeri korur, kaldırma ayrı işlem olarak temsil edilir.
4. Kasa yöneticisi kullanıcı/grup seçer ve erişim düzeyini kaydeder. Sistem yöneticisi kullanıcıları, LDAP ve genel ayarları açar. LDAP testi formdaki geçici ayarlarla çalışır. Ayar kaydetme ayrı doğrulamalı işlemdir.

## LDAP ve oturum

LDAPS ve StartTLS bağlantılarında sertifika ve sunucu adı doğrulanır. Referans sistemle uyumluluk için açıkça `ldap://` seçilip StartTLS kapatıldığında şifresiz LDAP kullanılır ve Bind bilgileri ağda şifrelenmeden iletilir. Eski, şemasız ayarlar önceki TLS davranışını korur. Servis hesabı kısıtlı arama yapar. Kullanıcı, bulunan tek DN üzerinde bind ile doğrulanır. Boş parola aramadan önce reddedilir. Arama filtreleri kütüphanenin yapılandırılmış filtreleriyle oluşturulur. DN ile filtre kaçış kuralları ayrıdır. İzinli kişi/gruplar ve kasa yetkisi eşlemeleri ayrı ayarlardır. İç içe AD grupları sunucu tarafında çözümlenir. LDAP testinde hedef ve kaydedilen yapılandırma önceden onaylanmış adres/portlarla kısıtlanır. Yönlendirmeler kapalı, bağlantı ve sorgu süreleri sınırlıdır. Sonuç servisin ve kök DN aramasının durumunu gösterir. [OWASP LDAP](https://cheatsheetseries.owasp.org/cheatsheets/LDAP_Injection_Prevention_Cheat_Sheet.html)

Pasif hesap veya giriş izni kaldırılmış kullanıcı yeni oturum açamaz. Beş dakikaya kadar geçerli dizin doğrulama sonucu ardından ilk API isteğinde yeniden kontrol edilir. Hesap pasifse oturumlar iptal edilir. LDAP kesintisinde yeni dizin girişleri geçici hata verir. Mevcut oturum ancak tazelik süresi dolana kadar çalışır ve sonra LDAP dönene kadar erişim kapatılır. İlk kurulumda oluşturulan yerel acil yönetici LDAP kesintisinde çalışır; kullanımı uygulama güvenlik olaylarında işaretlenir. Kullanıcı kararıyla bu kurum içi test kurulumunda MFA eklenmez ve LDAP StartTLS kapalı kalabilir.

Sunucu tarafı oturumlar girişte ve parola değişiminde döndürülür. Çerez `HttpOnly; SameSite=Lax; Path=/innovault` özellikli ve host kapsamlıdır; HTTPS kökende `Secure` eklenir. Yazma, çıkış ve sır açma/kopyalama işlemleri için oturuma bağlı CSRF belirteci ve Origin kontrolü gerekir. Girişler IP ve hesap bazında API sürecinin belleğinde sınırlandırılır; birden fazla API örneğinde ortak limit deposu gerekir. Dizin bind kendi başına MFA sağlamaz.

## Şifreleme ve operasyon

Mevcut uygulamada kayıt sırları JSON içerik olarak AES-256-GCM ile şifrelenir. Her şifrelemede 32 bayt rastgele tuzdan HMAC-SHA-256 ile veri anahtarı türetilir ve 12 bayt rastgele nonce kullanılır. AAD ortak kayıtta kasa/kayıt, kişisel kayıtta sahip/kayıt kimliğini; Bind şifresinde sabit LDAP ayar kimliğini bağlar. Şifreli zarf `v1` biçimindedir; nonce rezervasyon tablosu veya anahtar halkası bulunmaz. İç anahtar türetme bağlamı `kurum-kasa:aes-gcm:v1:` kalıcı verilerle uyumluluk için değiştirilmez. Üretimde anahtar yalnızca `KASA_KEY_FILE` ile, repo/imaj/DB dışında tutulur. Unix dosya izinleri doğrulanır; Windows NTFS izinleri işletim scriptiyle sınırlandırılır. Başlangıçta mevcut şifreli verilerden örnekler kontrol edilerek yanlış anahtarla yazma kabul edilmez. LDAP parola değişimi kasa anahtarını etkilemez. Backend çalışma zamanı ve anahtar erişimi güven sınırıdır; uçtan uca şifreleme yoktur.

Anahtar rotasyonu kullanıcı kararıyla kapsam dışıdır; anahtar dosyası elle değiştirilmez. Ayrı parolalı AES-256-GCM/scrypt anahtar yedeği, mevcut anahtarla eşleşme doğrulaması ve üzerine yazmayan yeni dosyaya geri alma komutları vardır. Uzak yedek deposu/takvimi ve izole DB geri yükleme tatbikatı kurumun işletiminde tanımlanır. Ayrıntılar [işletim güvenliği](server/ops/SECURITY.md) belgesindedir. Oturum ve hassas yanıtlar `Cache-Control: no-store` taşır. Açık sırlar, istek/yanıt gövdeleri ve oturum belirteçleri loglanmaz. Açık değerler ayrıntı penceresi kapanınca veya kayıt değişince arayüz belleğinden temizlenir; göz düğmesiyle açılan şifreler ve SSH özel anahtarları 30 saniye sonra yeniden maskelenir.

Normal API uygulama güvenlik olaylarını sınırlı JSONL dosyalarına yazar: işlem, UTC zaman, aktör/hedef/kasa kimliği, sonuç ve HTTP durumu. Break-glass kullanımı işaretlenir. Aktif dosya ve dört arşiv dosya başına 5 MiB ile yaklaşık 25 MiB tutar; arşivler 30 gün sınırıyla başlangıç/döndürmede temizlenir. Sınırlı asenkron kuyruk istekleri disk yazımına bağlamaz. DB denetim tablosu/ekranı ve Nginx loglaması eklenmez. Bu dosyalar sunucu yöneticisine karşı değiştirilemez bir kayıt garantisi vermez.

## Dağıtım tasarımı

- `APP_BASE_PATH=/innovault` tek dağıtım girdisidir. CI bunu Next.js `basePath` derleme girdisine, backend ve proxy çalışma zamanı ayarlarına geçirir ve uyumu başlangıçta doğrular. Değer boş kök veya başında tek eğik çizgi bulunan kanonik bir yoldur. Next `Link` yolu ekler. Statik genel dosya URL'leri, HTTP çağrıları ve çerez kapsamı aynı girdiden oluşur. Önek değişikliği frontend imajını yeniden derlemeyi gerektirir. [Next.js basePath](https://nextjs.org/docs/pages/api-reference/config/next-config-js/basePath)
- Proxy `/innovault/api/v1/` yolunu Express'e, geri kalan uygulama yollarını Next.js'e önek korunarak iletir. Rotalar doğrudan açılır ve yenilenir. Next.js ve Express için sırasıyla `/innovault/healthz`, `/innovault/api/v1/health/live` ve `.../ready` kullanılır. Readiness DB, migration uyumu ve anahtar erişimini ölçer. Dizin durumu ayrı ölçülür. Proxy güveni yalnız belirlenmiş atlama/adreslerle sınırlandırılır.
- Compose, ayrı çok aşamalı ve yetkisiz kullanıcıyla çalışan `client` ve `server` imajlarını kullanır. PostgreSQL kalıcı volume'a yazar ve yalnız backend ile migration servisinin erişebildiği iç ağdadır. Proxy HTTPS üzerinden yayın yapar. API ve DB portları host'a açılmaz. Uygulama servisleri `unless-stopped` ile yeniden başlar. Tek seferlik migration, sağlıklı DB'yi bekler ve API açılmadan başarıyla biter. Prisma 7 varsayımında komut `prisma migrate deploy` olur. [Prisma migration](https://docs.prisma.io/docs/orm/v7/reference/prisma-cli-reference)
- Kurulumda kurumsal HTTPS kökeni, DB rolleri ve ayrı anahtar dosyası hazırlanır. LDAP TLS/CA seçimi mevcut yönetim ayarlarına bağlıdır. CI `npm ci` ile lockfile kullanır. Örnek sunucu ayarları `APP_BASE_PATH`, `PUBLIC_ORIGIN`, `DATABASE_URL_FILE`, `KASA_KEY_FILE`, `SECURITY_LOG_DIR` ve `TRUST_PROXY` adresleridir.
- Güncellemede önce sürüm ve yedek doğrulanır, ardından imajlar çekilir ve migration tamamlanır. Sağlık, derin bağlantı ve örnek oturum kontrollerinden sonra trafik açılır. Geri dönüş migration uyumuna göre eski imajla veya doğrulanmış yedeğin geri yüklenmesiyle yapılır.
- PostgreSQL `pg_dump -Fc` çıktısı şifreli yedek deposuna gönderilir. İmaj sürümü, tarih, checksum ve gereken anahtar sürümleri manifestte tutulur. Anahtarlar ayrı erişim denetimiyle korunur. İzole veritabanına `pg_restore` ile geri dönülür, anahtar sürümleri eşleştirilir, eski oturumlar iptal edilir. Örnek çözme, yetki ve kayıt sayısı doğrulanır. Gerekirse yeni anahtar sürümüyle yazma başlatılır ve sonra trafik taşınır.

## Üretim kabul kontrolleri

| Senaryo | Beklenen sonuç |
| --- | --- |
| Kullanıcı başka kasaya ait kimlikle liste, arama, ayrıntı veya sır ister | Veri dönmez. İptal sonraki istekte geçerlidir. |
| Okuma kullanıcısı kayıt değiştirir veya normal yönetici yetkisiz kasaya erişir | İşlem reddedilir. Korumalı süperadmin tüm kasaları yönetebilir. |
| İki düzenleyici aynı sürümü kaydeder | İlk değişiklik korunur. İkinci kullanıcı çatışma ve yeniden yükleme seçeneği görür. |
| LDAP boş parola, yetkisiz grup, pasif hesap, geçersiz sertifika veya kesinti | Beklenen kapalı erişim, oturum tazelik sınırı ve güvenli hata yanıtı çalışır. |
| Sır görünümü/kopyalama, değiştirilmiş ciphertext/AAD, anahtar yedeği | Yetki her eylemde kontrol edilir. Bozuk veri ve yanlış yedek parolası reddedilir. Anahtar yedeği aynı anahtara açılır; rotasyon uygulanmaz. |
| İzole geri yükleme ve context path değişikliği | Eşleşen anahtarlarla kayıt örnekleri açılır. Yeni önekte giriş, derin bağlantı, statik dosya, çerez ve sağlık kontrolleri geçer. |

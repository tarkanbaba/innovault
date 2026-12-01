# InnoVault

Innova için Türkçe kurum içi bilgi ve şifre kasası. Next.js arayüzü, bağımsız Express API ve Prisma/PostgreSQL veri modeli kullanır. [Mimari kararlar](MIMARI.md) yetki sınırlarını ve dağıtım tasarımını açıklar.

[Güvenli işletim rehberi](server/ops/SECURITY.md), anahtar dosyası izinlerini, şifreli anahtar yedeği/doğrulama/geri alma komutlarını ve sınırlandırılmış uygulama güvenlik loglarını açıklar. Anahtar rotasyonu uygulanmaz. Loglar DB tablosuna yazılmaz; Nginx/F5 tarafında loglama kurulmaz.

[Rocky Linux Docker kurulum rehberi](deploy/KURULUM.md), `/root/vault` altında ayrı Nginx/F5 üzerinden boş test kurulumu için Compose, ortam/sır dosyalarını ve adımları içerir. API, web ve PostgreSQL 17 imajlarının tamamı şirket Harbor registry'sinden çekilir; sunucuda build yapılmaz. Paylaşılan ALEGASRV15L port listesine göre yalnız `172.16.14.185:8085` yayınlanır. Kaynaktan imaj derleme geliştirici bilgisayarında ek `deploy/compose.build.yaml` dosyasıyla yapılır.

InnoVault kimliği, kasa kapısı ve anahtar deliği simgesiyle giriş ekranında, sol menüde ve tarayıcı sekmesinde kullanılır. Giriş ekranı sabit koyu temalıdır. Kullanıcının kayıtlı açık/koyu tema tercihi girişten sonra uygulanır. Dar ekranlarda giriş formu tek sütuna geçer.

## Günlük kullanım

Ana sayfa araması, erişilebilen ortak kasalar ve kayıtların başlık, kullanıcı adı, tür, ortam ve etiketlerini kelime sırasından bağımsız arar. Şifreler ve diğer şifreli alanlar aramaya dahil edilmez. Kayıtların yıldız düğmesi kullanıcıya özel favori oluşturur; ortak kaydı veya başka kullanıcıların tercihini değiştirmez. Ortak ve kişisel favoriler ana sayfada birlikte gösterilir; kasa yetkisi kaldırıldığında ilgili ortak favori görünmez.

Kayıt tarayıcısında kart/liste görünümü, ada/son güncellemeye göre sıralama ve temizlenebilir filtreler bulunur. Arama ve görünüm tercihleri mevcut oturum boyunca kapsam bazında bellekte tutulur; çıkışta temizlenir. Kayıt ayrıntıları hesap, bağlantı ve ek bilgiler olarak gruplanır. Şifre, SSH özel anahtarı, anahtar parolası ve token başlangıçta gizlidir; gösterilen gizli değer 30 saniyede tekrar kapanır. Kopyalama düğmesindeki onay iki saniye görünür. Uzun değerler genişletilebilir. Kart başlığında favori yıldızı ve Düzenle düğmesi bulunur; Çoğalt ve Excel’e aktar işlemleri üç nokta menüsündedir. Menü mevcut yetkilere göre yalnız kullanılabilir işlemleri gösterir; Escape, ok tuşları ve dışarı tıklama desteklenir.

Düzenleme ve çoğaltma formları okunabilir kayıt alanlarını doldurur; boş bırakılan gizli alanlar korunur. Kaydedilmemiş değişiklikler için pencere kapatma/vazgeçme ve gezinme uyarısı, kayıt sırasında çift gönderimi önleme, alan bazlı hatalar ve etiket önerileri bulunur. TNS veya kayıtlı isteğe bağlı içerik varsa ilgili bölüm açık gelir.

Kullanıcı kaldırma yalnızca korumalı süperadmine açıktır ve kullanıcı düzenleme ekranındadır. Önizleme oturum/kasa erişimi ve ortak kayıt etkisini gösterir; kullanıcı adı ile onay gerekir. Korumalı hesap ve kişinin kendi hesabı silinemez. Kişisel kaydı olan kullanıcı da silinemez; hesabı pasifleştirme veya sahibinin dışa aktarıp kendi kayıtlarını kaldırması seçenekleri açıklanır. Kaldırma, ortak kartların içeriğini, sürümünü ve güncelleme tarihini korur; son güncelleyen ilişkisini işlemi yapan süperadmine aktarır. Domain hesabına müdahale edilmez.

## Excel dışa aktarma

Ortak kasalarda **Excel’e aktar** yalnız `MANAGE` yetkisi olan kullanıcı ve korumalı süperadmine görünür; API her istekte oturumu ve güncel kasa yetkisini yeniden denetler. Sistem yöneticisi rolü tek başına aktarım yetkisi vermez. Kişisel kasada yalnız sahibi aktarım yapabilir. Tek kart ayrıntısındaki **Excel’e aktar**, kasa ekranındaki tüm kasa/filtrelenen kayıtlar/kayıt seç seçenekleriyle aynı kuralları kullanır. Kişisel kasanın mevcut şifreli yedek, JSON ve CSV işlemleri **Yedek al** düğmesinde korunur.

Gerçek `.xlsx` dosyasında tür başına ayrı sayfa, sabit başlık, filtre, metin biçimi, ayarlı sütunlar ve çok satırlı alanlar bulunur. Tüm türlerde son sütun **Notlar** olur; Etiketler, Durum, Son güncelleme ve Güncelleyen sütunları aktarılmaz. Varsayılan aktarım arşivi ve `password`, `privateKey`, `passphrase`, `token` sütunlarını içermez. Notlar, TNS ve diğer okunabilir alanlar dahil edilir. Gizli alanlar ancak ayrıca seçilip şifresiz dosya onayı verilirse indirilir; ekrandaki göz düğmesi bu seçimi değiştirmez. Excel dosyası parola ile şifrelenmez.

Dosya sunucuda bellekte üretilir; DB veya geçici dosya içine dışa aktarım kopyası yazılmaz. Seçili kimliklerin tamamı yetkili kasaya/sahibe ve seçilen arşiv kapsamına ait olmalıdır; kısmi dosya dönülmez. Tek aktarım en fazla 1000 kayıt ve 6 MB hazırlanmış içerik ile sınırlıdır; kullanıcı başına dakikada 10 istek uygulanır. Hücreler formül/bağlantı nesnesi yerine metin olarak yazılır. Excel’de kayıpsız temsil edilemeyen kontrol/kaçış karakterlerinde aktarım açık hata ile durur; değerler sessizce değiştirilmez. Uygulamanın sınırlandırılmış dosya güvenlik loguna yalnız işlem sonucu ve aktör/kasa kimliği yazılır, dosya içeriği veya gizli değerler yazılmaz. Yeni DB migration gerekmez.

## Yerel önizleme

Node.js 24 veya üzeri ile iki terminal aç. Önizlemede Prisma aynı PostgreSQL şemasını gömülü PGlite üzerinde kullanır. Örnek dizin, yerel bir test bağdaştırıcısıdır. Veri ve anahtar `server/.preview/` altında saklanır. Önizleme yalnızca örnek veriler içindir.

```powershell
cd server
$env:APP_BASE_PATH = "/innovault-preview"
npm.cmd ci
npm.cmd run preview
```

```powershell
cd client
$env:APP_BASE_PATH = "/innovault-preview"
npm.cmd ci
npm.cmd run dev
```

[Yerel giriş ekranını aç](http://127.0.0.1:3000/innovault-preview/login). Varsayılan API adresi `127.0.0.1:4100`. Uygulamanın varsayılan context path değeri `/innovault`; eşzamanlı yerel önizleme için yukarıdaki komutlar `/innovault-preview` kullanır. Her iki terminalde de farklı bir `APP_BASE_PATH` kullanılacaksa değerlerin eşleşmesi gerekir. Next.js üretim çıktısında bu değer derleme sırasında sabitlenir. Standart önizleme tarayıcı ve API arasında aynı kökeni kullanır.

| Örnek hesap | Şifre | Denenecek akış |
| --- | --- | --- |
| `kurtarma` | `Ornek-Kurtarma-2026!` | Kullanıcı yönetimi, LDAP ayarları ve tüm kasalara erişim. Her iki modda giriş. |
| `deniz.kaya` | `Ornek-Yerel-2026!` | Yerel modda Veritabanları kasasında okuma. |
| `ece.yilmaz` | `Ornek-Yerel-2026!` | Yerel modda kayıt düzenleme ve kasa yönetimi. |
| `mert.aydin` | `Ornek-Yerel-2026!` | Yerel modda kasa erişimi olmayan sistem yöneticisi. |
| `selin.aras` veya `emre.demir` | `Ornek-Dizin-2026!` | LDAP modunda yönetici bu hesabı dizinden ekledikten sonra giriş. |

1. `kurtarma` ile giriş yap. **Kullanıcılar** sayfasında yerel hesap aç ve başlangıç kasa yetkisi ata. Geçici şifreyle giriş, ilk girişte şifre değişikliği ve şifre sıfırlamayı dene.
2. **LDAP ayarları → Sunucu** bölümünde servis hesabı şifresine `Ornek-Bind-2026!` yaz. **Bağlantıyı test et** düğmesi etkin modu değiştirmeden formu sınar. Birincil adresi `ldaps://erisilemez.kurum.example` yaparak yedek sunucu davranışını dene. Ardından birincil adresi `ldaps://dizin.kurum.example` olarak geri getir.
3. **Sunucu** sekmesinden LDAP’ı etkinleştir ve kaydet. **Kullanıcılar → Dizinden ekle** akışında `Selin` ara, rol ve kasa erişimi seç, özeti onayla. `deniz` uyuyan yerel hesap çakışmasını, `kurtarma` korumalı hesap çakışmasını ve `Beril` dizinde devre dışı adayı örnekler.
4. **Uyuyan hesaplar** görünümünü aç. LDAP’ı kapattığında dizin hesapları uyuyan görünüme geçer. Kaydedilmiş LDAP ayarları, hesaplar ve kasa atamaları saklanır.

## PostgreSQL ve kurumsal LDAP ile çalıştırma

1. PostgreSQL veritabanını ve servis hesabını hazırla. LDAP servis hesabına kullanıcı araması için gerekli okuma yetkilerini ver. `server/.env.example` değerlerini `server/.env` dosyasına uyarlarken `LDAP_ALLOWED_ENDPOINTS` içine izinli **hostname:port** çiftlerini ekle. IPv6 adreslerinde `[adres]:port` kullan.
2. `DATABASE_URL_FILE` PostgreSQL bağlantı dizesini, `KASA_KEY_FILE` base64url ile kodlanmış 32 rastgele baytlık ana anahtarı ve `RECOVERY_PASSWORD_FILE` ilk kurulumun en az 12 karakterlik şifresini içeren erişimi kısıtlı dosyalara işaret eder. Anahtarı veritabanından ayrı sakla ve yedekle. Kurtarma şifresi ilk oluşturma için kullanılır. Sunucunun bu dosyaya ihtiyacı kurulumu tamamladıktan sonra biter. Kurtarma hesabının kullanıcı adı ve şifresi kendi oturumundan güncellenir.
3. Sunucu dizininde `npm ci`, `npm run migrate`, `npm run build` ve `npm start` çalıştır. İlk açılış korumalı yerel yöneticiyi oluşturur. `client/.env.example` dosyasını `client/.env.local` olarak uyarlayıp istemciyi çalıştır. HTTPS arkasında `PUBLIC_ORIGIN` tarayıcının gördüğü köken, `API_ORIGIN` ise Next.js’in API için kullandığı servis adresidir. Reverse proxy doğrudan API’ye yönlendiriyorsa öneki ve Origin başlığını korur.
4. Korumalı yerel süperadmin ana sayfanın sağ üstündeki **Kasa oluştur** düğmesinden kullanıcı seçmeden ilk kasayı açabilir. **Yönetim → Kasa yönetimi** ekranı, yönetilebilir kasaları listeler. Kasa seçildiğinde **Genel bilgiler** bölümünde adı ve açıklaması düzenlenir; **Kullanıcılar ve yetkiler** bölümünde Okuma, Yazma ve Kasa yönetimi atanır veya kaldırılır. Aynı sayfaya kasa kartındaki **⋯ → Erişimi yönet** ve kasa içindeki **Erişimi yönet** düğmesinden de ulaşılır. **Kasa işlemleri** sekmesinde kalıcı silme yalnızca korumalı süperadmine açıktır. Kasa ataması bulunmayan kullanıcı giriş yaptıktan sonra boş ana sayfayı görür. Süperadmin tüm kasaları ve kayıtları yönetebilir; diğer hesaplar yalnızca atanan yetkileri kullanır.
5. LDAP ayarlarında gerçek uç noktaları, arama tabanını ve Bind hesabını gir. Sunucu adresine DNS adını ve portu ayrı ayrı yazabilir veya `ldaps://dc01.kurum.example:636` gibi tam adres yapıştırabilirsin. `ldaps://` doğrudan TLS kullanır. `ldap://` adreslerinde **Güvenlik (TLS) → StartTLS kullan** bağlantının yükseltilip yükseltilmeyeceğini belirler. Bu seçim kapalıyken Bind şifresi ağda şifrelenmeden iletilir. Özel CA zincirini PEM olarak ekle. Dizin adayları AD `objectGUID` veya LDAP `entryUUID` ile doğrulanır.

Teste başlamak için sunucu dizininde `npm test` çalıştır. Testler geçici veritabanı kullanır. LDAP istemcisinin sertifika ve protokol testi için OpenSSL PATH üzerinde bulunmalıdır. Windows’ta Git ile gelen OpenSSL de desteklenir.

## Gerçek LDAP bağlantısını kaydetmeden yerelde test et

Bu test oturumu geçici bir veritabanıyla çalışır. Yalnızca başlangıçta verdiğin uç noktaya bağlanır, formdaki Bind şifresini ve ayarları kaydetmez.

```powershell
# server
npm.cmd run generate
$env:KASA_LDAP_TEST_ENDPOINT = 'ldap://dc01.kurum.example:3268'
$env:KASA_LDAP_TEST_BASE_DN = 'DC=kurum,DC=example'
npm.cmd run ldap:test:local
```

```powershell
# client
$env:APP_BASE_PATH = '/innovault-ldap'
$env:API_ORIGIN = 'http://127.0.0.1:4102'
$env:KASA_LDAP_TEST_UI = '1'
npm.cmd run dev -- --port 3002
```

[Yerel gerçek LDAP testini aç](http://127.0.0.1:3002/innovault-ldap/login). Kullanıcı adı `ldap-test`, giriş şifresi `server/.local-ldap/initial-password.txt` dosyasındadır. `KASA_LDAP_TEST_STARTTLS=1` ile StartTLS seçili açılır. İzin verilen alternatif adresler `KASA_LDAP_TEST_ALIASES` değişkeninde virgülle ayrılabilir. TLS kullanırken sunucu adı sertifikayla eşleşmelidir. Kurumun CA zinciri gerekiyorsa **Güvenlik (TLS)** sekmesine PEM olarak gir. Arama tabanını boş bırakırsan test Base DN’i kullanır.

## Doğrulama kapsamı

### Kişisel kasa

Sol menüdeki **Kişisel kasam** mevcut oturum sahibine aittir ve ortak kasalardan ayrıdır. Yönetici ataması veya ikinci bir yerel/LDAP hesabı gerektirmez. LDAP/yerel kimlik modu, pasif hesap, zorunlu şifre değişikliği ve oturum iptali kuralları bu alana da uygulanır. Mod uyumsuzluğunda veriler saklanır; erişim geri geldiğinde aynı kullanıcı kimliğiyle açılır.

- **Hesap / Parola** yalnızca kayıt adı ve şifre ister. Kullanıcı adı/e-posta, web adresi, notlar ve etiketler isteğe bağlıdır. Saklanan mevcut şifrelerde en az 12 karakter zorunluluğu yoktur; oluşturma düğmesi 16 karakterli rastgele şifre üretir.
- **Güvenli not** kayıt adı ve not içeriği ister. Ortam, TNS, IP, port ve servis alanları kişisel formda bulunmaz.
- Kayıtlar kartlarla açılır; şifreler başlangıçta maskelidir. Sahibi düzenleme, arşivleme ve ad yazarak kalıcı silme yapabilir. Kişisel arşiv bu bölümün kendi sekmesindedir.
- `PersonalEntry` tablosu ortak `Vault`, `Grant` ve `Entry` tablolarından ayrıdır. `/personal/...` API'leri kullanıcı kimliğini oturumdan alır; başka bir kullanıcıya veya break-glass hesabına kayıt okuma, değiştirme, silme ve dışa aktarma ayrıcalığı verilmez. Ortak kasa API'leri kişisel kayıtları döndürmez.

**Dışa aktar:** Tüm kişisel kayıtlar (arşiv dahil) veya seçilen kayıtlar indirilebilir. Varsayılan `.innovault` yedeği tarayıcıdaki Web Crypto ile AES-256-GCM kullanır; her dosyada rastgele tuz ve IV, paroladan PBKDF2-HMAC-SHA-256 ile 600.000 yinelemeli anahtar türetimi vardır. Ayrı yedek parolası sunucuya gönderilmez veya saklanmaz. Bu parola unutulursa dosya açılamaz. [Web Crypto](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/deriveKey), [OWASP anahtar türetme maliyetleri](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

JSON ve CSV şifresizdir; indirmeden önce açık metin şifreleri içerdikleri onaylanır. CSV formül başlangıçları Excel için kaçırılır ve InnoVault içe aktarımında özgün değerlerine çevrilir. CSV kolonları `format,title,kind,username,password,url,notes,tags,archived`; `format` değeri `innovault.personal.csv.v1` olur. JSON veri biçimi `innovault.personal`, sürümü `1`'dir. Şifreli dış zarfın biçimi `innovault.personal.encrypted`, sürümü `1`'dir. Dosyalar bu uygulamanın kişisel yedek biçimidir; başka ürünlerin dışa aktarımları doğrudan kabul edilmez.

**İçe aktar:** `.innovault`, JSON ve InnoVault CSV dosyaları desteklenir. Şifreli dosya tarayıcıda açılır, kayıt sayısı/başlıkları önizlenir ve kullanıcı onayından sonra yalnızca kendi kişisel kasasına yeni kayıtlar eklenir. Mevcut kayıtlar değiştirilmez; tekrar yüklenen dosya kopyalar oluşturur. Bütün dosya doğrulanır ve tek işlemle kaydedilir; bir kayıt hatalıysa hiçbir kayıt eklenmez. Tek dosyada en fazla 1000 kayıt, yüklemede 10 MB ve doğrulanmış JSON içeriğinde 6 MB sınırı vardır.

Kişisel kasanın uygulama içi gizliliği sahiplik kontrolüne dayanır. Kayıtlar mevcut sunucu anahtarıyla şifreli saklanır; bu alan sunucu yöneticisine karşı uçtan uca/zero-knowledge şifreleme sağlamaz. Mevcut hesap kurtarma ve yerel parola sıfırlama yetkileri devam eder. İndirilmiş bir dosyaya erişim, kullanıcı hesabı kapatılarak geri alınamaz.

Yeni kayıtlarda **Veritabanı**, **Web erişimi**, **Sunucu hesabı**, **SSH anahtarı** ve **Güvenli not** seçilebilir. Önceden kaydedilmiş **Uygulama hesabı** kayıtları aynı tür ve alanlarla açılabilir ve düzenlenebilir.

- **Web erişimi** için HTTP/HTTPS, domain veya IP, isteğe bağlı port ve URL yolu girilir. Kullanıcı adı ve şifre gereklidir. Form URL önizlemesini kopyalayabilir. Sunucu kaydederken URL’yi aynı bağlantı alanlarından üretir. Düzenlemede boş bırakılan alanlar saklanan değerle birleştirilir. Portu kaldırmak için alanın altındaki mevcut değeri kaldır seçeneği kullanılır.
- **SSH anahtarı** için sunucu, kullanıcı adı ve OpenSSH veya PEM biçiminde özel anahtar girilir. Port boşsa 22 kullanılır. Açık anahtar, anahtar parolası, parmak izi ve notlar isteğe bağlıdır. Bu kayıt türü anahtarı saklar. Sunucuya bağlantı kurulması ve anahtarın o sunucuda geçerli olduğunun sınanması ayrı bir işlemdir. Özel anahtarın başlık ve bitiş biçimi kontrol edilir, kriptografik geçerliliği bu aşamada doğrulanmaz.
- **Güvenli not** serbest metinli operasyon bilgilerini şifreli tutar.
- **Sunucu hesabı** MobaXterm gibi araçlarla kullanıcı adı ve şifre kullanarak erişilen sunucuları tutar. Sunucu adresi, kullanıcı adı ve şifre gereklidir. Port boşsa 22 olur, özel port ayrıca girilebilir.

Yerel önizleme, kurumsal bir AD uç noktasına ihtiyaç duymadan yönetim akışlarını gösterir. Gerçek bağlantıda kullanılan LDAP istemcisi uygulamada ayrıdır. Üretime geçmeden önce kurumun AD uç noktaları, CA zinciri, proxy, migration ve yedekten geri dönüş kendi ortamında doğrulanmalıdır.

Ana sayfa kasaları listeler. Kasa içindeki kayıtlar simgeli kartlarla gösterilir. Karta basıldığında arka plan hafif kararır ve kayıt bilgileri bir pencerede açılır. Şifre, SSH özel anahtarı ve anahtar parolası başlangıçta maskelidir; diğer alanlar okunabilir. Pencere kapatıldığında açık alanlar temizlenir. Denetim geçmişi arayüzü ve AuditEvent tablosu kaldırılmıştır. Migration eski denetim verisini ve ilgili indeksleri siler.

Ortak kasalarda yazma/yönetim yetkisi olan kullanıcı kayıt ayrıntısındaki **Çoğalt** düğmesiyle yeni kayıt hazırlayabilir. Tür, ortam, etiketler, kullanıcı adı ve bağlantı bilgileri hazır gelir; başlık `(kopya)` ekiyle önerilir. Kullanıcı adı, şifre, servis/TNS veya diğer alanlar değiştirilebilir. **Yeni kaydı oluştur** denene kadar DB'ye kayıt eklenmez; iptal kaynak kayda döner. Boş bırakılan gizli alanlar kaynak kayıttan sunucuda aktarılır; şifre/özel anahtar formu doldurmak için açılmaz. Yeni kayıt aynı kasada yeni kimlik, sürüm 1 ve yeni şifreli içerikle oluşturulur; kaynak değişmez. Arşivlenmiş veya sürümü değişmiş kaynakla çoğaltma reddedilir. DB şeması değişikliği gerekmez.

İşlem sonuçları sağ altta geçici bildirimlerle gösterilir. Hatalar kırmızı, başarılar yeşil ve bilgilendirmeler mavi vurgu kullanır. Her bildirim 5 saniye sonra otomatik kapanır; kapatma düğmesiyle de kaldırılabilir. Kayıt ayrıntısı gibi modal pencereler açıkken bildirimler pencerenin üzerinde görünür.

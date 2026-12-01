# Rocky Linux 9.8 üzerinde InnoVault test kurulumu

Hedef: `ALEGASRV15L`, `172.16.14.185`, rootful Docker Engine + Docker Compose v2. Mevcut F5 ve ayrı Nginx sunucusu kullanılacak. Bu kurulum **boş veritabanıyla** açılır; bilgisayardaki kasaları, kullanıcıları, LDAP Bind şifresini veya eski anahtarı taşımaz.

Bu sunucuda `/root/vault/SUNUCU-NOTLARI.md` varsa gerçek `.env` ve ilk kurulum sırları önceden hazırlanmıştır. O durumda init-secrets.sh tekrar çalıştırılmaz; `cd /root/vault`, `docker compose pull` ve `docker compose up -d` ile devam edilir. Gerçek dış köken `https://legatest.innova.com.tr`, context path `/innovault`, ayrı Nginx IP'si `172.16.14.74` olarak ayarlanmıştır.

Uygulamaya ait iki imaj Harbor'ın `vault` projesindedir: `harbortedas.innova.com.tr/vault/innovault-app:latest` ve `harbortedas.innova.com.tr/vault/innovault-web:latest`. Resmi PostgreSQL 17 Bookworm imajının aynı içerikli kopyası da `harbortedas.innova.com.tr/vault/innovault-postgres:17-bookworm` adresindedir; `latest` etiketi de aynı sürüme işaret eder. Compose üç imajı da Harbor'dan çeker; sunucunun Docker Hub, npm veya APT erişimine ihtiyacı yoktur. `migrate` ayrı uygulama imajı değildir; `app` imajından çalışan tek seferlik şema kurulumudur.

```text
Tarayıcı → şirket F5 / Nginx → 172.16.14.185:8085
                                web:3000 → app:4100 → db:5432
```

| Servis | Host portu | Docker içindeki port | Görev |
| --- | --- | --- | --- |
| web | 172.16.14.185:8085 | 3000 | Next.js üretim sunucusu, API'ye dahili proxy |
| app | Yok | 4100 | API, LDAP, yetkilendirme ve şifreleme |
| db | Yok | 5432 | Bu uygulamaya ait ayrı PostgreSQL |
| migrate | Yok | Yok | Bekleyen Prisma migration'larını uygulayıp 0 koduyla çıkar |

Paylaşılan `docker ps` ve `netstat` çıktısında 8085 kullanılmıyor. 3000, 3010, 8080, 8081, 8083 ve host 5432 mevcut servislere bırakılır. Container içindeki 3000/5432 diğer containerlarla çakışmaz. Paylaşılan çıktı Docker ağlarının subnetlerini içermediğinden örnek `172.30.250.0/24` ağının çakışmadığı kurulumdan önce doğrulanmalıdır.

## 1. Ön kontrol

```bash
docker version
docker compose version
uname -m
getenforce
free -h
df -h
ss -lntp '( sport = :8085 )'
docker ps --format 'table {{.Names}}\t{{.Ports}}'
docker network ls
docker network inspect $(docker network ls -q) --format '{{.Name}} {{range .IPAM.Config}}{{.Subnet}} {{end}}'
ip route
```

8085 kontrolünde listener bulunmamalı. Compose eski `docker-compose` v1 yerine `docker compose` olmalı. Docker ağları ve kurum rotaları içinde `172.30.250.0/24` kullanılıyorsa `.env` içindeki `APP_NETWORK_SUBNET`, `WEB_CONTAINER_IP` ve `TRUST_PROXY` başlangıcını birlikte değiştir. Diğer projelerin network/container/imajlarını durdurma veya temizleme.

## 2. Kurulum dosyalarını /root/vault altına yerleştir

`innovault-deploy-root-vault-2026.11.24-3.zip` dosyasını sunucuya aktar. Paket yalnız dokuz kurulum dosyası içerir; kaynak kodu, yerel parolaları ve DB verisini içermez:

```bash
install -d -m 0700 /root/vault
unzip /var/tmp/innovault-deploy-root-vault-2026.11.24-3.zip -d /root/vault
cd /root/vault
```

Sunucuda `unzip` yoksa ZIP'i kendi bilgisayarında açıp içindeki dokuz dosyayı doğrudan `/root/vault` altına aktar; internete çıkıp araç kurmak gerekmez. Gizli `.env.example` dosyasını da aktar. Paket mevcut bir kuruluma açılacaksa mevcut `.env` dosyasını koru ve güncelleme adımlarını izle; bu akış ilk boş kurulum içindir.

Üretim `compose.yaml` dosyasında build bölümü yoktur. Sunucuda `server`, `client`, Dockerfile veya Node.js/npm bulunması gerekmez. Klasör düzeni:

```text
/root/vault/
├── compose.yaml
├── .env.example
├── .env                        # Sunucuda örnekten oluşturulur
├── init-secrets.sh
├── prepare-secrets.py
├── postgres-init.sh
├── restrict-web-iptables.sh
├── nginx-location.conf.example
├── legatest.conf.snippet
└── KURULUM.md

/etc/innovault/secrets/        # İmaj/kod/DB dışında sır dosyaları
/var/lib/innovault/postgres/   # Kalıcı DB verileri
/var/log/innovault/           # Sınırlı uygulama güvenlik kayıtları
/var/backups/innovault/       # DB yedekleri için yerel hazırlık alanı
```

Migration dosyaları app imajının içindedir. `postgres-init.sh` Compose dosyasının yanından, göreli `./postgres-init.sh` yolu ile bağlanır. Çalışma dizini ve `.env` için komutları `/root/vault` altında çalıştır. Anahtar, DB ve logların kalıcı konumları yukarıdaki ayrı dizinler olarak kalır.

## 3. Ortam dosyasını düzenle

```bash
cd /root/vault
cp -n .env.example .env
chmod 600 .env
vi .env
```

Dosyanın içeriği şu şekildedir. `PUBLIC_ORIGIN` için aşağıdaki örneği **kullanacağın gerçek HTTPS kökeniyle** değiştir; sonuna `/innovault` yazma. `TRUST_PROXY` sonuna gerçek Nginx sunucusunun API'ye taşınan proxy IP'sini ekle.

```dotenv
COMPOSE_PROJECT_NAME=innovault-test
APP_IMAGE=harbortedas.innova.com.tr/vault/innovault-app:latest
WEB_IMAGE=harbortedas.innova.com.tr/vault/innovault-web:latest
POSTGRES_IMAGE=harbortedas.innova.com.tr/vault/innovault-postgres:17-bookworm

APP_BASE_PATH=/innovault
PUBLIC_ORIGIN=https://legatest.innova.com.tr
WEB_BIND_IP=172.16.14.185
WEB_PORT=8085
APP_NETWORK_SUBNET=172.30.250.0/24
WEB_CONTAINER_IP=172.30.250.10
TRUST_PROXY=172.30.250.10,172.16.14.74
LDAP_ALLOWED_ENDPOINTS=10.10.11.111:3268
RECOVERY_USERNAME=break-glass

SECRETS_DIR=/etc/innovault/secrets
POSTGRES_DATA_DIR=/var/lib/innovault/postgres
SECURITY_LOG_DIR=/var/log/innovault
```

`TRUST_PROXY` web containerının sabit IP'sini ve gerçek Nginx IP'si `172.16.14.74` değerini içerir. F5'in istemci IP'si aktarımı mevcut Nginx `real_ip` düzeninle uyumlu olmalıdır; bütün kullanıcıların aynı F5 IP'si olarak görünmesi giriş hız sınırını ortak kullanmalarına neden olur.

Bu tek `.env` Compose girdisidir. Containerların içine ayrıca `client/.env` veya `server/.env` kopyalanmaz. Compose API'ye `NODE_ENV=production`, `API_HOST=0.0.0.0`, `API_PORT=4100`, `_FILE` sır yolları ve log yolunu verir. Web derlenirken `API_ORIGIN=http://app:4100` kullanılır. Browser aynı kökende `/innovault/api/v1` çağırır; `app` adını tarayıcının çözmesi gerekmez.

**LDAP izin listesi LDAP'ı etkinleştirmez.** İlk açılıştan sonra Bind hesabı, Base DN ve StartTLS seçimi arayüzden kaydedilir. Mevcut tercihin olan `ldap://10.10.11.111:3268`, StartTLS kapalı yapı desteklenir. Kullanıcının tarayıcı erişimi şirketin mevcut HTTPS domaininden yapılır; bu, LDAP TLS seçiminden bağımsızdır.

## 4. İmajları Harbor'dan çek

```bash
cd /root/vault
docker compose config --quiet
docker login harbortedas.innova.com.tr
docker compose pull
```

Sunucuda build veya npm kurulumu yapılmaz. İlk sır üretimi mevcut Python 3 standart kütüphanesini kullanır; Python bulunmayan makinede önceden çekilmiş app imajındaki Node'a geçer. `docker login` parolası etkileşimli girilir; sohbet, komut argümanı veya `.env` içine yazılmaz. Uygulama ve PostgreSQL imajlarının tamamı Harbor'dan alınır. İnternete kapalı sunucunun registry, kendi Nginx sunucusu ve LDAP gibi gerekli şirket içi servislerle haberleşmesi yeterlidir.

İmajları kaynaklardan yeniden derlemek yalnız geliştirici bilgisayarında yapılır; kaynak repo kökünde `docker compose --env-file deploy/.env.example -f deploy/compose.yaml -f deploy/compose.build.yaml build app web` kullanılır. Bu ek build dosyası sunucu paketinde bulunmaz. Harbor erişimi de olmayan ayrı bir ortamda elle taşıma gerekiyorsa:

```bash
# İmajların bulunduğu makine (Linux container, sunucu mimarisiyle aynı):
docker save -o innovault-test-images.tar harbortedas.innova.com.tr/vault/innovault-app:latest harbortedas.innova.com.tr/vault/innovault-web:latest harbortedas.innova.com.tr/vault/innovault-postgres:17-bookworm
# Dosyayı sunucuya güvenli kanaldan aktardıktan sonra ALEGASRV15L'de:
docker load -i innovault-test-images.tar
```

İmajlar yüklendikten sonra aşağıda `--no-build --pull never` kullanılır. `APP_IMAGE` ve `WEB_IMAGE` bağımsız tam registry/repo:etiket adresleridir; API ve migration aynı `APP_IMAGE` değerini kullanır. Mevcut dashboard repolarının üzerine yazılmaz.

## 5. Boş kurulumun sır dosyalarını üret

```bash
cd /root/vault
# Windows'tan aktarımda satır sonlarını yalnız bu scriptlerde LF yap.
sed -i 's/\r$//' init-secrets.sh postgres-init.sh restrict-web-iptables.sh
bash init-secrets.sh
ls -ln /etc/innovault/secrets
```

`init-secrets.sh` yalnız ilk boş kurulum içindir. Dosya varsa veya mevcut PGDATA bulunursa üzerine yazmayı reddeder. Parolaları terminale basmaz; aşağıdaki dosyaları üretir:

| Dosya | İçerik | Sahip / izin |
| --- | --- | --- |
| master-key | 32 rastgele baytın base64url karşılığı | 10001:10001 / 600 |
| database-url | `postgresql://innovault:RASTGELE_PAROLA@db:5432/innovault?schema=public` | 10001:10001 / 600 |
| recovery-password | İlk break-glass hesabının rastgele parolası | 10001:10001 / 600 |
| db-admin-password | PostgreSQL ilk kurulum yönetici parolası | 999:999 / 600 |
| db-app-password | Ayrı innovault DB rolünün parolası | 999:999 / 600 |

Sır dizini root / 700, log dizini 10001:10001 / 700 olur. Sır dosyaları containerlara **tek tek salt okunur** bağlanır; web imajına hiçbir sır verilmez. PostgreSQL'in `innovault` rolü superuser değildir. Migration ve API aynı uygulama rolünü kullanır; rol kendi DB/şemasında DDL yapabilir.

`postgres-init.sh` sır içermeyen başlangıç scriptidir. PostgreSQL containerındaki 999 kullanıcısının okuyabilmesi için host'ta `chmod 644 /root/vault/postgres-init.sh` olmalı; bu dosyaya root'a özel 600/700 verilmez. Sır dosyaları ise 600 kalır.

UID 999 resmi **17-bookworm** PostgreSQL içindir. `postgres:16-alpine` gibi UID'si farklı bir imaja geçmek bu izinleri uyarlamayı gerektirir. Mevcut sunucudaki PostgreSQL containerlarına bağlanılmaz.

Rocky'de SELinux kapatılmaz. Compose özel DB/log bind'larında `Z`, app/migrate arasında paylaşılan sır dosyalarında `z` kullanır. İzin hatasında `ls -lZ /etc/innovault/secrets /var/log/innovault` ve `ausearch -m AVC -ts recent` ile teşhis yapılır. Rootless/userns-remap Docker için UID eşlemesi ayrıca uyarlanmalıdır.

## 6. Uzak Nginx erişimini sınırla

Gerekli bağlantı Nginx sunucusundan **172.16.14.185 TCP/8085**'e erişimdir. BT ağ ACL'sinde yalnız Nginx kaynak IP'sine izin ver. Sadece `firewall-cmd --add-port=8085/tcp` açıp tüm şirket ağına yayın yapmak gerekmez. Docker published portları Docker'ın forwarding kurallarından geçtiği için tek başına INPUT/firewalld kuralları yeterli olmayabilir.

Docker'ın **iptables backend** kullandığı doğrulanırsa, sağlanan script sadece InnoVault IP/port'una Nginx dışındaki kaynaklar için DROP ekler; başka portları veya mevcut kuralları değiştirmez:

```bash
iptables -S DOCKER-USER
# NGINX_IP yerine gerçek Nginx IPv4 adresini yaz:
bash restrict-web-iptables.sh 172.16.14.185 NGINX_IP 8085
```

Bu kural geçicidir; kalıcılığı ve Docker/firewall yeniden başladıktan sonra yeniden yüklenmesi kurum politikasıyla yapılmalı. Docker native nftables backend kullanıyorsa bu script çalıştırılmaz; eşdeğer source ACL kurumun nftables/ağ politikasıyla uygulanır. Yalnız 8085 için kısıtlama eklenir; mevcut sunucunun kuralları flush edilmez. Nginx'ten erişimin ve yetkisiz bir kaynaktan erişememenin birlikte testi gerekir.

## 7. Çalıştır ve kontrol et

```bash
cd /root/vault
docker compose up -d --no-build --pull never
docker compose ps -a
docker compose logs --tail=80 migrate app web
curl -fsS http://172.16.14.185:8085/innovault/healthz
curl -fsS http://172.16.14.185:8085/innovault/api/v1/health/ready
```

Source ACL uygulanmışsa curl kontrollerini izinli Nginx sunucusundan yap. Yerel kontrollerde `docker compose exec -T web node -e "fetch('http://127.0.0.1:3000/innovault/healthz').then(async r=>console.log(r.status,await r.text()))"` kullanılabilir.

Beklenen: `db`, `app`, `web` **healthy**; `migrate` **Exited (0)**. Migration'ın durmuş olması normaldir. Başlangıç sırası DB hazır → migration başarılı → API hazır → web şeklindedir. API ve web root olmayan 10001 kullanıcısı, salt okunur kök dosya sistemi ve gerekli yazılabilir alanlarla çalışır.

## 8. Nginx'in mevcut server bloğuna location ekle

`nginx-location.conf.example` içeriğini kullandığın domainin **mevcut server bloğuna** ekle. `conf.d` dosyaların `http` kapsamından include ediliyorsa çıplak `location` eklenmez; ilgili dosyadaki `server { ... }` içine yerleştirilir. Aynı domain için ikinci, çakışan `server` tanımı oluşturma.

```nginx
location = /innovault {
    proxy_pass http://172.16.14.185:8085;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Forwarded-For $remote_addr;
}
location ^~ /innovault/ {
    proxy_pass http://172.16.14.185:8085;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header Connection "";
    client_max_body_size 11m;
    proxy_connect_timeout 5s;
    proxy_read_timeout 60s;
}
```

`proxy_pass` adresinin sonuna `/` ekleme; `/innovault` yolu aynen aktarılmalı. Kök `/innovault` da doğrudan proxy edilir; Next'in sondaki `/` işaretini kaldıran yönlendirmesiyle döngü oluşturacak `/innovault` → `/innovault/` yönlendirmesi eklenmez. Kullanılan dış köken standart dışı bir HTTPS portu içeriyorsa `Host` değeri o portu da korumalı ve `PUBLIC_ORIGIN` ile eşleşmeli. Yeni Nginx access_log/error_log kuralı eklenmez; mevcut F5/Nginx TLS ve log düzeni değiştirilmez.

```bash
# Nginx sunucusunda
nginx -t
# Yalnız test başarılıysa:
systemctl reload nginx
```

Kullanıcı adresi: `https://GERCEK_DOMAIN/innovault/login`. HTTP IP adresinden giriş denemesi yerine bu HTTPS adresini kullan: üretim Origin ve Secure çerezleri buna bağlıdır. F5 sağlık kontrolü için `/innovault/healthz` kullanılabilir; bu web canlılığını ölçer. `/innovault/api/v1/health/ready` API/DB hazır olma durumunu ölçer.

## 9. İlk yönetici ve LDAP

```bash
# Yalnız yönetici terminalinde ilk parolayı oku; sohbet/e-posta/loga koyma.
cat /etc/innovault/secrets/recovery-password
```

Kullanıcı `break-glass`, parola dosyada üretilen değerdir. İlk girişte ortak kasalar boştur; yönetici kasa oluşturabilir. LDAP yönetim ekranında:

- Sunucu `ldap://10.10.11.111`, port `3268`.
- Base DN ve gerçek servis hesabı/şifresini kurum bilgileriyle gir; arama tabanı boşsa Base DN kullanılır.
- Güvenlik sekmesinde StartTLS kapalı tercihini seç; test et, kaydet ve LDAP'ı etkinleştir.
- Kullanıcıları dizinden ekle; kasalara okuma/yazma/yönetim yetkilerini ata.

Uygulama containerından LDAP uç noktasına erişim olmalı; host'tan erişim tek başına Docker egress'ini kanıtlamaz. DNS kullanılıyorsa containerın kurum DNS çözümlemesi de çalışmalı. Dizin araması/giriş testini arayüzden tamamla. MFA eklenmez.

## 10. Kalıcı veri, yedek ve güncelleme

`docker compose down` container/ağları kaldırsa da bind ile tutulan DB, anahtar ve log dizinlerini silmez. Bu dosyalar otomatik anahtar rotasyonu yapmaz; eski DB'ye yeni master-key üretme. `/var/lib/innovault/postgres` dizini, çalışan PostgreSQL'in dosyalarını doğrudan kopyalamak için kullanılmaz; `pg_dump` al.

```bash
install -d -m 0700 /var/backups/innovault
umask 077
docker compose exec -T db pg_dump -U postgres -Fc innovault > "/var/backups/innovault/innovault-$(date +%F-%H%M%S).dump"
```

Anahtar yedeğini DB yedeğinden ayrı yetki alanında sakla. Örnek şifreli anahtar yedeği (ayrı parola terminalde görünmeden sorulur):

```bash
install -d -m 0700 /var/backups/innovault-keys
docker run --rm -it --pull never --network none --user 0:0 \
  -v /etc/innovault/secrets/master-key:/run/secrets/master-key:ro,z \
  -v /var/backups/innovault-keys:/backup:z \
  harbortedas.innova.com.tr/vault/innovault-app:latest \
  node dist/key-backup-cli.js backup /run/secrets/master-key /backup/master-key.innovault-key
```

Yerel yedekleri kurumun ayrı yedek deposuna aktar; aynı diskte tutmak disk kaybına karşı yedek değildir. Yedek parolasını dosyasıyla birlikte saklama. Kalıcı zamanlama ve uzak hedef bu Compose'da kurulmaz.

Uygulama güvenlik logu `/var/log/innovault/security.jsonl` altında yaklaşık 25 MiB sınırıyla döner. Docker stdout/stderr de servis başına `local` driver ile 3 × 10 MiB sınırındadır. Nginx loglamasına yeni ayar eklenmez.

Sürüm güncellerken DB ve anahtar yedeğini doğrula. Yeni uygulama sürümü aynı `latest` etiketlerine push edildiğinde sunucuda açıkça pull yapılır; çalışan containerlar kendi kendine güncellenmez:

```bash
docker compose pull
# Yazmaları durdur; PostgreSQL ve diğer projeler çalışmaya devam eder.
docker compose stop web app
# Eski Exited(0) migration container'ını yeni sürümle yeniden oluştur.
docker compose rm -f migrate
docker compose up -d --no-build --pull never
docker compose ps -a
```

Migration başarısızsa önce logu incele, uygulamayı açma; DB dizinini silerek çözmeye çalışma. Şema değişikliğinde eski imaja geri dönmek tek başına yeterli olmayabilir; geri dönüş DB yedeğiyle uyumlu planlanır. `APP_BASE_PATH` değişirse web derlemesini tekrarla. `PUBLIC_ORIGIN` değişikliği API container'ının yeniden oluşturulmasını gerektirir. İmajların/DB'nin major sürümü kontrollü yükseltilir; özellikle PostgreSQL 17 yerine 18 etiketi verilerek mevcut data dizini açılmaz.

## Kaynaklar

- [Next.js standalone çıktısı](https://nextjs.org/docs/app/api-reference/config/next-config-js/output): web imajına standalone sunucu ve static dosyalar kopyalanır.
- [Compose başlangıç sırası](https://docs.docker.com/compose/how-tos/startup-order/): healthy DB ve başarıyla biten migration koşulları kullanılır.
- [Docker bind mount ve SELinux](https://docs.docker.com/engine/storage/bind-mounts/): Rocky'de z/Z etiketleri için.
- [Docker iptables ve DOCKER-USER](https://docs.docker.com/engine/network/firewall-iptables/): published port source kısıtlaması için.


## 25 Kasım 2026 arayüz ve favoriler güncellemesi

Bu sürüm `Favorite` tablosunu ekleyen, mevcut kayıtlara dokunmayan bir Prisma migration içerir. Güncel `app` imajı hem API hem `migrate` servisi tarafından kullanılır; Compose bağımlılık sırası migration başarılı olmadan yeni API'yi başlatmaz. Mevcut `.env`, sır dosyaları ve PostgreSQL veri dizini korunur. İlk kurulum/sır oluşturma betiklerini yeniden çalıştırma.

```bash
cd /root/vault
docker compose pull
docker compose up -d
docker compose ps
docker compose logs --tail=50 migrate app web
```

Arayüzde kullanıcı kaldırma işlemi yalnız korumalı süperadmin hesabında **Kullanıcılar → Düzenle → Kullanıcıyı kaldır** yolundadır. Kişisel kaydı olan kullanıcı kaldırılamaz; ortak kartlar korunur. Bu sürüm herhangi bir kullanıcıyı veya kartı otomatik silmez.

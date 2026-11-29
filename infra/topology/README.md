# AgruSystems — один сервер зараз, APP / DATA / BACKUP надалі

Цей пакет **не змінює автоматично чинний production**. Це окремий, opt-in шлях розгортання.
Поточний `docker-compose.production.yml`, provider ingress і чинний CI deployment залишаються чинними.
Не додавайте нові файли поверх старого production Compose: це самостійні конфігурації.

## Розміщення

| Вузол | Компоненти | Приклад VPN IP |
|---|---|---|
| APP | gateway, Web, три ролі API, worker, внутрішній MQTT | 10.70.0.2 |
| DATA | PostgreSQL 16 + pgBackRest, Redis, pgBackRest TLS agent | 10.70.0.3 |
| BACKUP | pgBackRest repository, append-only restic server, root-only snapshots | 10.70.0.4 |

Адреси — приклади. Перед використанням перевірити конфлікти LAN/VPN/Docker CIDR.
APP і DATA мають бути поруч за затримкою мережі, BACKUP — в іншій зоні відмови.
BACKUP не є автоматичною реплікою DATA; цей пакет не обіцяє HA.
Один PostgreSQL кластер може обслуговувати різні БД продуктів, але кожен продукт отримує власні
ролі й Redis. Beauty не запускається з образом ShelfGuard: для нього потрібні власні образи та конфігурації.

## 1. Інвентаризація поточного сервера, без змін

```bash
python3 infra/topology/topology.py inventory
docker volume ls
docker network ls
docker compose -f docker-compose.production.yml ps
```

Окремо в захищеній адміністративній сесії записати revision, образи, фактичні назви volumes,
PGDATA/версію PostgreSQL, власників/RLS/гранти, стан черг та всі runtime feature flags.
Не публікувати `docker inspect` або `compose config` з resolved environment: вони містять секрети.

Поточні ліміти контейнерів не доводять фактичного споживання. Нова перевірка не пропускає суму
лімітів + бюджет існуючих зовнішніх workloads вище 75% RAM. На 4 GB сервері приклад із збереженими
старими caps очікувано НЕ проходить. Не занижувати caps лише для проходження перевірки.
Виміряти пік під реальним навантаженням; для початкового cap закладати 1.5 × пік. Якщо бюджет
не сходиться — спочатку винести DATA або збільшити ресурси. Staging і збірки запускати поза production.

### Ingress, домени та клієнти

Провайдер зараз обслуговує зовнішні 80/443 і направляє запити на APP:3100/5100.
Не переводити ці порти на loopback і не блокувати їх до підтвердження нового маршруту ззовні.
Інвентаризувати source CIDR провайдера, TLS на кожній ділянці й поведінку X-Forwarded-For.
Зовнішній firewall має дозволяти ці backend-порти лише погодженим ingress peers; IPv6 перевірити окремо.

Після визначення довірених peers згенерувати конфігурацію, яка зберігає всі чинні маршрути та
deny `/api/internal`, але перевіряє real IP справа наліво й замінює forwarded chain:

```bash
python3 infra/topology/topology.py render-gateway \
  --trusted-proxy 192.0.2.10/32 --output /etc/agrusystems/shelfguard/gateway.conf
```

192.0.2.10 — документаційний приклад, не адреса провайдера. Renderer створює новий файл і не
перезаписує активний. Перед reload виконати `nginx -t` в майбутньому gateway контейнері.
API не публікується напряму; доступ до мережі API дається тільки довіреним контейнерам продукту.

Чинний `api.agrusystems.pp.ua` зберегти. `shelfguard.agrusystems.pp.ua` спочатку додати як alias
чинного Web; підтримати CORS та перевірити cookies, recovery links, WebSockets і deep links.
Головний домен перетворювати на каталог тільки після приймання перенесення вебсценаріїв.
Опційний host-edge vhost є в `network/products.nginx.conf.example`: він додає тільки ShelfGuard
піддомен і не замінює root/api vhosts. Потрібні видані SAN certs і погоджений provider mapping на
внутрішній TLS :8443. Довірені real-IP peers на цьому edge налаштувати після інвентаризації;
APP gateway має довіряти фактичному адресу host-edge. Для другого продукту на тому самому APP
використати власні приватні published ports (наприклад 3101/5101) і додати їх до ingress firewall;
публічний порт залишається 443. Для окремого Redis на тому самому DATA задати інший приватний
`REDIS_PUBLISHED_PORT` і відповідні firewall правила. Спільний PostgreSQL другого разу не запускати:
додати окрему БД, ролі та pg_hba entries для нового продукту. JWT keys/audience також окремі.
Перехід на .com виконувати паралельним підключенням адрес і оновленням OAuth/webhooks; API redirect
не використовувати замість сумісності встановлених клієнтів. DNS/TLS керуються в провайдера окремо.

## 2. Незалежний APP без host networking

Приклади `app.env.example`, `api.env.example`, `worker.env.example` копіювати за межі checkout,
наприклад `/etc/agrusystems/shelfguard/`, із правами 0600. CA directory містить лише публічні CA.
Перенести чинні JWT, fiscal/AI/ERP/IOT налаштування без зміни значень; приклади не замінюють runtime inventory.
У API env використовуються ASP.NET імена (`Jwt__Secret`), у worker — його власні імена (`DATABASE_URL`).
Перевірити сервіси, що читають tenant integration secrets, і сумісність чинних шифрувальних ключів.

Усі прикладні образи задаються як `registry/image@sha256:...`. Workflow `Infrastructure topology`
перевіряє Compose/worker і реальний backup/restore. Публікація образів — лише через manual dispatch,
на main після успішного `ci.yml` на тому самому SHA. Публікація не запускає deployment.
Чинний автоматичний CI не перемикається на нову топологію.

На одному хості PostgreSQL залишається в його чинному volume/container; APP підключається через
наявну product-specific Docker network. Не використовувати `localhost:5434` усередині контейнера.
Redis переноситься в local overlay зі ЗБЕРЕЖЕННЯМ наявного volume та пароля; worker отримує `redis:6379`,
MQTT — `mosquitto:1883`, API — `http://gateway`. MQTT у цьому пакеті не має публічного порту.
Для фізичних IoT пристроїв потрібний окремий перевірений authenticated ingress; anonymous broker не відкривати.

```bash
python3 infra/topology/topology.py check --role app \
  --env-file /etc/agrusystems/shelfguard/app.env --local-redis \
  --memory-mb 4096 --external-memory-mb 1024
```

1024 MiB — приклад бюджету поточного PostgreSQL та інших workloads поза цим стеком, не вимірювання.
Вказувати фактичну RAM та узгоджений бюджет усіх інших проєктів на хості.
Пули: початково 10 на кожну роль API + 5 worker; preflight вимагає явних caps і залишає резерв
із PostgreSQL `max_connections=100`. Більше APP replicas потребують перерахунку СУМИ всіх пулів.

Перед першим переходом: скопіювати `readiness.json.example`, додати посилання на захищені докази
перевірок і виставити true тільки виконаним пунктам. Зупинити старі APP-контейнери в погоджене вікно,
не видаляючи volumes, PostgreSQL і не використовуючи `down -v`/prune. Новий deploy не прибирає старі
контейнери автоматично та відмовиться займати вже зайняті порти.

```bash
python3 infra/topology/topology.py deploy --role app \
  --env-file /etc/agrusystems/shelfguard/app.env --local-redis \
  --memory-mb 4096 --external-memory-mb 1024 \
  --readiness /etc/agrusystems/shelfguard/readiness.json
```

За початковими caps ця команда на 4 GB має відмовити ДО змін; спочатку потрібні вимірювання/розподіл.
Звичайні старти не виконують міграцій. Міграції — окремим чинним rehearsed процесом до readiness.

## 3. Окремий DATA та WireGuard

1. Підготувати WireGuard із `network/wg0.*.conf.example`, окремими ключами та `/32` AllowedIPs.
   Публічний UDP 51820 дозволити тільки від peer endpoint IP. SSH — за ключами, з адміністративної
   мережі/VPN, без password/root login. Не застосовувати firewall без резервної адмінсесії.
2. На DATA/BACKUP адаптувати `network/*.nft.example` і перевірити `nft -c -f`.
   Приклади фільтрують також Docker DNAT і не замінюють загальний default-deny firewall.
   Дозволити BACKUP monitoring SSH тільки до APP/DATA; інших міжвузлових доступів не додавати.
3. Підготувати `data.env`, PGDATA/Redis volumes явно. Не підключати порожній volume замість чинної БД.
   Заповнити `postgresql.conf`, `pg_hba.conf`, `pgbackrest.conf`. DATA використовує той самий
   pgBackRest image digest, що й BACKUP.
4. Видати PostgreSQL TLS cert із SAN реального DNS і pgBackRest вузлові certs з CN/SAN `data.internal`
   та `backup.internal`, EKU serverAuth/clientAuth. CA private key зберігати поза серверами.
   Усередині контейнерів конфіги читає postgres: звірити UID/GID образу, дати ключам 0600,
   конфігам із секретами 0600/0640. APP отримує CA, але не приватні ключі DATA/BACKUP.
5. Імена `data.internal`/`backup.internal` мають резолвитись на VPN IP на кожному хості й у кожному
   APP-контейнері: через приватний DNS або погоджений `extra_hosts` override. `/etc/hosts` хоста
   автоматично не успадковується контейнерами.
6. API: `SSL Mode=VerifyFull;Root Certificate=/run/ca/postgres-ca.crt`; worker:
   `DATABASE_REQUIRE_TLS=true`, `DATABASE_SSL_CA_FILE=/run/ca/postgres-ca.crt`.
   Worker перевіряє CA й hostname та обмежує пул. Redis — лише VPN IP, окремий пароль на продукт.

Після restore перевірити чинні ролі перед застосуванням `postgres/product-roles.sql`: SQL призначено
для створення НОВИХ ролей, а не сліпого повторного запуску поверх чинних. Паролі подаються через
environment у psql, не аргументи shell. Не вмикати BYPASSRLS. Власників відновлених таблиць,
FORCE RLS і SECURITY DEFINER функції перевірити окремо; broad автоматичне переволодіння не виконується.
Майбутні міграції виконувати від окремої owner identity з `SET ROLE shelfguard_owner`.

Перенесення в maintenance window: зупинити всі шляхи запису (API усіх ролей, worker, IoT), дочекатися
завершення операцій, зробити фінальну копію PostgreSQL і Redis, відновити DATA, звірити схему/дані/RLS,
переключити лише серверні connection strings. При Redis cutover не запускати старих і нових workers
одночасно; зберегти черги й scheduler IDs. До приймання старі writers залишаються зупиненими.
Після відновлення записів просте повернення connection string створить втрату даних: потрібне
узгоджене перенесення нових записів назад. Клієнтський API origin не змінюється.

На APP прибрати local Redis overlay, встановити нові endpoint secrets і додати `--split-data` до
preflight/deploy. `DATABASE_NETWORK` може бути окремим product bridge; стару PostgreSQL network
від'єднувати лише після перевірки всіх споживачів. DATA і BACKUP deploy теж проходять `topology.py`.

## 4. Резерви: зовнішнє сховище спочатку, BACKUP надалі

Перехідний S3 config: `backup/pgbackrest.s3.conf.example`. Перед увімкненням `archive_command`
потрібний pgBackRest-enabled PostgreSQL image ТОЇ САМОЇ major версії зі збереженням PGDATA, відомим
restorable backup і rehearsed restart. Саме додавання sidecar не встановлює executable у чинний postgres.
Перехідний розклад виконувати на DATA/поточному вузлі через `maintenance.py backup --role data`.

На BACKUP: заповнити `backup.env`, repository config, окремий backup encryption secret; видати
DATA і BACKUP лише потрібні mTLS identities. Repository та DATA configs використовують однаковий
cipher passphrase. APP не отримує pgBackRest cert/key і доступ до 8432 BACKUP.

Ініціалізація та перевірка після запуску вузлів:

```bash
docker compose --env-file /etc/agrusystems/shelfguard/backup.env \
  -f infra/topology/compose.backup.yml exec -T --user postgres repository \
  pgbackrest --stanza=shelfguard stanza-create
docker compose --env-file /etc/agrusystems/shelfguard/backup.env \
  -f infra/topology/compose.backup.yml exec -T --user postgres repository \
  pgbackrest --stanza=shelfguard check
```

Архівування WAL синхронне: при втраті BACKUP журнал накопичується локально, а не видаляється для
імітації успіху. Моніторити диск і backlog. `archive_timeout=5min` не є гарантією доставки за 5 хвилин.
DB timer: щодня 03:00 UTC, Sunday full, інші дні diff; чотири full з відповідним WAL.
Перед diff обов'язково зробити початковий full. Зміна repository не переносить стару історію:
створити stanza/full/check, зберігати старий repo та його ключ до завершення retention window.

### Файли та захищена історія

На BACKUP створити ОДИН Btrfs subvolume `/srv/agrusystems/live`, звичайні каталоги
`live/pgbackrest` (UID postgres образу) і `live/restic` (UID 1000), root-only каталог
`/srv/agrusystems/protected` із mode 0700 ПОЗА live. Не створювати nested subvolumes усередині live:
вони не входять у snapshot батьківського subvolume.

pgBackRest active repo може бути змінений DATA identity; від цього захищає root-only read-only
snapshot кожні 5 хвилин. Перевірити, що container/service users не можуть змінити або видалити
protected snapshots. Root BACKUP залишається довіреною identity. Увімкнути Btrfs quotas і моніторинг
реального data/metadata usage; автоматичне видалення історії цьому пакету не делеговано.
Щомісяця адміністратор виконує перевірене retention принаймні останніх 28 днів і звіряє вільне місце.

Restic server: лише VPN:8000, TLS, bcrypt htpasswd, `--append-only --private-repos`.
Окремі restic TLS files читає UID 1000. На APP встановити restic/flock, адаптувати `files.list` за
реальними mountpoints, створити repository через `restic init` із app identity. Дані шифруються
окремим restic password; він потрібен на APP для backup і зберігається також офлайн для restore.
APP identity не може виконувати prune/forget активного server repo. Retention — локально на BACKUP
після protected snapshot, без видачі APP прав видалення.

Файлові backup запускаються кожні 5 хвилин; підтвердження — час remote restic snapshot, не touch
локального файлу. Якщо backup триває довго чи файли змінюються під час читання, RPO ще не доведено:
потрібні immutable uploads або узгоджений filesystem snapshot. При restore звірити всі посилання
БД на вкладення на обраному cutoff; відновити БД до погодженого часу, сумісного з файловою копією.
Перед кількома APP replicas потрібне спільне авторизоване object storage; локальні volumes між
різними APP не реплікуються цим пакетом.

### Розклад і сповіщення

Шляхи systemd розраховані на checkout `/opt/agrusystems`. Встановлювати лише юніти свого вузла:
APP — files-backup, BACKUP — db-backup/protect-backups/monitor/alert.
На APP і DATA також встановити alert service та окремий root-only alerts.env для збоїв їхніх timers.
Для S3 етапу DB service адаптувати на `--role data --env-file .../data.env`.
Перевірити `systemd-analyze verify` перед enable.
Копіювати unit-файли через `install -m 0644`; вони не повинні бути executable або world-writable.
Після початкового full/check вмикати timers через `systemctl enable --now ...timer`.

Моніторинг BACKUP отримує тільки JSON через forced SSH probes. На APP/DATA створити непривілейовану
identity `agru-monitor`, без password/interactive shell access. Authorized key лише BACKUP, опції
`restrict,command="sudo -n /usr/bin/python3 /opt/agrusystems/infra/topology/backup/monitoring.py collect-app"`
(на DATA — `collect-data`). Sudoers дозволяє РІВНО цей root-owned скрипт із фіксованими аргументами;
не давати користувачу доступ до Docker socket або довільного Python. Root-owned checkout не має
бути writable цією identity. Host keys pin у `monitoring_known_hosts`, без автоматичного accept-new.

Заповнити `monitoring.json` і root-only `alerts.env` (`ALERT_WEBHOOK_URL=https://...`). Код не відправляє
повідомлень, доки оператор не налаштує endpoint та не активує юніти. Перевірити доставку окремим
контрольним збоєм. Пороги: RAM <20%, диск <25%, CPU >80% 15 хв, WAL backlog >=10 хв,
DB backup старший 26 год, files snapshot старший 10 хв. Збій збору даних теж є помилкою.

## Приймання та відновлення

```bash
python -m unittest discover -s infra/topology/tests -v
docker build -t agru-topology-data:test -f infra/topology/postgres.Dockerfile infra/topology
docker build -t agru-topology-worker:test worker
python infra/topology/tests/smoke_backup.py --image agru-topology-data:test --worker-image agru-topology-worker:test
python infra/topology/tests/smoke_gateway.py
python infra/topology/tests/smoke_files.py
```

Smoke використовує окрему internal Docker network, синтетичні certs, БД і volumes. Перевіряє
verified TLS, відмову при неправильному hostname, mTLS pgBackRest, full backup і відновлення рядка,
записаного ПІСЛЯ full, через WAL. Тест не доводить production RPO/RTO або чинні business/RLS migrations.

Щомісяця на ізольованому вузлі: виміряти час розгортання до робочого входу, restore цілого кластера
в новий PGDATA, PITR на погоджений cutoff, restore файлів, два тестові tenants, MFA, Desktop/POS,
WebSockets, pending outbox і повторний webhook. Відключити реальні fiscal/payment/notification side
effects на тестовому вузлі. Доказ: початок/кінець UTC, остання відновлена контрольна транзакція,
вік файлової копії, schema revision і результати tenant isolation. Цілі: RPO <=15 хв, RTO <=4 год.
Швидкість 100 Mbps та зовнішній доступ до ключів/образів враховуються в RTO.

Перед запуском нового продукту навантаження: 10 synthetic tenants, 30 sessions, 30 хв, WebSocket і
черги; без OOM/втрати завдань, server errors <1%, p95 типових reads <1s, RAM available >=20%.
Для фінансових/фіскальних операцій використовувати ізольовані fixtures, не production записи.

Критичні outbox залишаються в PostgreSQL; Redis AOF/noeviction зберігає черги при restart, але не
перетворює довільний зовнішній виклик на exactly-once. Нові AI/генератори/провайдери мають отримувати
tenant budgets, idempotency та authorization у своїх бізнес-сервісах; цей інфраструктурний пакет не
додає неіснуючі Beauty/Meta/Viber API або білінг. Чинні AI cron workers уже мають concurrency=1.

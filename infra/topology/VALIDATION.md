# Локальна перевірка — 04.11.2026

Перевірено на Windows із Docker Desktop Engine 29.9.2. Production/DNS/провайдер не змінювалися.

| Перевірка | Результат |
|---|---|
| `python -m unittest discover -s infra/topology/tests -v` | 8 PASS; справжня Compose interpolation для APP/local Redis/DATA/BACKUP |
| Worker TypeScript build | PASS |
| Вибрана регресія worker: connections, recovery notifications, IoT ingestion/ERP/simulator | 48 PASS, 0 SKIP |
| Production Docker images worker та PostgreSQL/pgBackRest | Зібрані локально; не публікувалися |
| PostgreSQL CA/hostname verification | PASS; неправильний hostname відхилено |
| Реальний node-postgres з production worker image | PASS; CA verification та ERR_TLS_CERT_ALTNAME_INVALID |
| pgBackRest mTLS + full backup + WAL restore в інший PGDATA | PASS; відновлено 2 записи, один створений після full; останній запуск 37.9 s |
| Nginx | `nginx -t` PASS; untrusted XFF/proto відхилено, trusted chain обробляється справа наліво |
| Файлові копії restic | TLS backup/restore PASS; APP deletion отримує HTTP 403, snapshot зберігається |
| Firewall templates | Усі три `nft -c -f` PASS в окремому Linux network namespace |
| Bash та systemd | `bash -n`, `systemd-analyze verify` PASS в одноразовому Linux-контейнері |
| Worker dependencies після вузького ip-address 10.2.0 → 10.7.6 | npm audit/build: 0 відомих vulnerabilities |
| Тимчасові іменовані тестові контейнери | Прибрані |

Systemd verify попереджав про permissions файлів, змонтованих із Windows (executable/world-writable).
На Linux встановлювати юніти mode 0644; фактичні права Linux-сервера цим тестом не підтверджені.

Restic 0.18 може повернути exit code 0, навіть коли видалення окремого snapshot отримало 403.
Smoke перевіряє HTTP-відмову та фактичне збереження remote snapshot, а не лише exit code.

## Що потребує приймання на майбутніх вузлах

- Реальний provider ingress, TLS на всіх ділянках, firewall доступність із дозволених/заборонених peers і IPv6.
- WireGuard routing, Btrfs read-only snapshots/quotas та відсутність доступу APP/DATA до protected history.
- Ролі/власники/RLS поточної відновленої БД та tenant HTTP acceptance через чинні клієнти.
- Фактичні секрети, runtime feature flags, volumes, DNS і доставлення operator-configured alerts.
- Реальне навантаження, доступна RAM на 4 GB та пули інших застосунків.
- Узгоджене відновлення БД і файлів на ізольованому вузлі: RPO <=15 хв, RTO <=4 год.

37.9 секунди синтетичного restore не є вимірюванням production RTO. Жодні production
міграції, відключення writers, credential rotation, fiscal/payment дії або deployment не виконувалися.

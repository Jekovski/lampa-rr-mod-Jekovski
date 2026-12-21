# RRJK — Radio Record · Jekovski (модуль Lampac NextGen)

Скопируй папку **`RRJK`** в `mods/` на сервере NextGen — и всё.

```text
/lampac/mods/RRJK/
├── manifest.json          # enable: true
├── ModInit.cs
├── Models/
├── Controllers/
├── rr-jekovski.js         # клиент Lampa
└── …
```

После копирования: перезапуск Lampac (или hot-reload при `dynamic: true`). В админке модуль **RRJK** можно вкл/выкл через `manifest.json` → `"enable"`.

## Что получает пользователь

| URL | Назначение |
|---|---|
| `/rrjk.js` | плагин Lampa (меню **Record JK**) |
| `GET /rrjk/stations` | список «Свои» |
| `POST /rrjk/stations` | запись списка «Свои» |

Плагин сам подключается через `LampaWeb.customPlugins` (`auto_plugin: true` по умолчанию).  
Sync/push «Свои» идут на `/rrjk/stations` на том же хосте.

## Опционально: `init.conf`

Секция не обязательна. Пример — [`init.merge.example.json`](init.merge.example.json):

```json
"RRJK": {
  "enable": true,
  "auto_plugin": true,
  "data_dir": "database/rrjk",
  "write_token": ""
}
```

| Поле | По умолчанию | Смысл |
|---|---|---|
| `enable` | `true` | API записи и auto_plugin |
| `auto_plugin` | `true` | добавить `{localhost}/rrjk.js` в Lampa |
| `data_dir` | `database/rrjk` | где лежит `rr-stations-extra.json` |
| `write_token` | `""` | если задан — `POST` только с `X-RRJK-Token` или `?token=` |

## Совместимость

- При первом старте, если в `database/rrjk/` ещё нет файла, модуль пробует скопировать `plugins/wwwroot/rr-stations-extra.json`.
- Клиент подключать как `{localhost}/rrjk.js` (или дождаться `auto_plugin`).

## Проверка

```bash
curl -sI http://127.0.0.1:9118/rrjk.js
curl -s  http://127.0.0.1:9118/rrjk/stations
curl -s  -X POST -H "Content-Type: application/json" \
  -d '[]' http://127.0.0.1:9118/rrjk/stations
```

В Lampa после перезапуска приложения в меню должен появиться **Record JK**.

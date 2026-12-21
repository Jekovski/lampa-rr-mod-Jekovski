# Radio Record · Jekovski

**Версия 1.1.4** — плагин [Radio Record](https://www.radiorecord.ru/) для [Lampa](https://github.com/yumata/lampa).

Один файл `rr-jekovski.js`: добавил URL в расширения — работает на ТВ, Android и Web. Свой сервер не нужен.

## Установка

1. Lampa → **Настройки** → **Расширения / Плагины** → **Добавить**
2. Вставь URL на `rr-jekovski.js` (GitHub Pages / свой хост / Lampac NextGen):

```text
https://jekovski.github.io/lampa-rr-mod-Jekovski/rr-jekovski.js
```

3. Перезапусти Lampa → в меню пункт **Record JK**

## Возможности

- Станции с официального API Radio Record (+ запасное зеркало)
- Вкладки: **Все → Свои → + Добавить → Новые → жанры**
- Now Playing — бегущая строка в кнопке **JK** (`artist — song`)
- Автостоп радио при старте видеоплеера Lampa
- Память последней вкладки
- Свои станции: добавить / изменить / картинка / удалить
- Экспорт / импорт JSON и загрузка списка по ссылке (опционально)

## Свои станции

1. Вкладка **+ Добавить** или плитка «Добавить» в **Свои**
2. Долгий OK на плитке → изменить название / поток / картинку / удалить

Локально всё хранится в `Lampa.Storage` на этом устройстве — после установки сразу работает.

### Синхронизация между устройствами (опционально)

Долгий OK на вкладке **Свои**:

| Пункт | Действие |
|---|---|
| Сервер NextGen | URL sync по умолчанию с модуля RRJK |
| Своя ссылка | любой HTTP(S) JSON |
| Импорт с сервера | merge с локальными |
| Заменить с сервера | полностью взять список с сервера |
| Сохранить на сервер | опубликовать локальный список |
| Экспорт / импорт JSON | перенести список вручную |
| Выключить синхронизацию | только локальный Storage |

Общий список «Свои» на нескольких ТВ: модуль Lampac NextGen **RRJK** (`mods/RRJK/`, см. [`mods/RRJK/README.md`](mods/RRJK/README.md)).

## Now Playing

`https://www.radiorecord.ru/api/station/history/?id={id}` → строка в кнопке JK.

## Файлы репозитория

| Файл | Назначение |
|---|---|
| `rr-jekovski.js` | плагин (подключать в Lampa) |
| `mods/RRJK/` | модуль Lampac NextGen (copy → `mods/`) |
| `rr-stations-extra.example.json` | пример своих станций |
| `CHANGELOG.md` | история версий |
| `DESCRIPTION.md` | короткое описание для каталогов / постов |
| `LICENSE` | MIT |

## GitHub Pages

1. Залей репозиторий на GitHub
2. Settings → Pages → Branch `main` / `master` → `/ (root)`
3. Плагин: `https://jekovski.github.io/lampa-rr-mod-Jekovski/rr-jekovski.js`

## Лицензия

MIT — см. [LICENSE](LICENSE). Radio Record и товарные знаки принадлежат правообладателям; плагин неофициальный.

# Codex — интеграция с LMS (learning-portal / tirskix-lms)

---

## Назначение

Единая учётная запись ученика между `learning-portal` (кабинет ученика/родителя, финансы, продажи — см. `github.com/AspWinCode/learning-portal`) и Codex: вход одним кликом из кабинета, прогресс сохраняется на сервере (не только в `localStorage` браузера — переживает смену устройства).

Документ фиксирует **реально реализованный** протокол — оба направления (вход и обратная синхронизация прогресса) работают на обеих сторонах и проверены на проде.

---

## 1. Направление 1: вход (LMS → Codex) — ✅ реализовано полностью

Уже готово и в learning-portal (`app/services/kodex_sso.py`, `POST .../courses/{item_id}/launch`), и в Codex (`services/content-api/sso/kodex-sso.mjs`, `GET /api/auth/sso`).

```
Ученик жмёт «Запустить курс» в кабинете
        │
        ▼
learning-portal: build_launch_redirect_url()
  — одноразовый JWT (HS256, TTL 60с), подписан SSO_KODEX_SHARED_SECRET
  — payload: { iss: "tirskix-lms", aud: "kodex", external_ref: "lp-student-<id>",
               full_name, catalog_item_code: "kodex", iat, exp, jti }
        │
        ▼ редирект на https://kodex.tirskix.space/api/auth/sso?token=<jwt>
        │
        ▼
Codex: GET /api/auth/sso
  — проверка подписи, iss, aud, exp, защита от повтора (jti, in-memory)
  — редирект на /apps/player/index.html#sso_ref=<external_ref>&sso_name=<имя>
        │
        ▼
Player (apps/player/js/app.js: lmsBootstrap):
  — S.lmsExternalRef = external_ref (устойчивый ключ, не зависит от браузера)
  — GET /api/lms-progress/:externalRef → если есть сохранённое досье,
    оно становится текущим состоянием агента (не пустой хаб с нуля)
  — дальше обычный игровой цикл; save() на каждое изменение best-effort
    (с задержкой 800мс) отправляет текущее состояние на сервер —
    PUT /api/lms-progress/:externalRef
```

**Безопасность**: секрет `SSO_KODEX_SHARED_SECRET` — общий, но отдельный от основных секретов обеих систем (утечка секрета одной системы не позволяет подделывать переходы). Токен живёт 60 секунд и одноразовый (jti) — не предназначен для долгого хранения, только для мгновенного хендшейка.

**Хранилище на стороне Codex**: `services/content-api/data/lms-progress.json`, ключ — `external_ref`, значение — весь блок состояния Player как есть (`S` из `state.js`) — один источник схемы (сам `state.js`), не две синхронизируемые схемы.

---

## 2. Почему это решает проблему «прогресс теряется при смене устройства»

Обычный агент Codex (без входа через LMS) хранит прогресс только в `localStorage` — реальное ограничение, обсуждавшееся отдельно. Агент, вошедший через `external_ref`, получает то же самое состояние на любом устройстве, где он снова войдёт через тот же кабинет LMS — потому что ключ хранения на сервере Codex — не браузер, а `external_ref`.

---

## 3. Направление 2: прогресс (Codex → LMS) — ✅ реализовано с обеих сторон

Полный цикл (спецификация из более раннего черновика этого документа передана программистам `learning-portal` файлом `KODEX_PROGRESS_SYNC_SPEC.md`; они реализовали свою часть, мы — свою). Проверено вручную на проде (см. `CHANGELOG.md`).

### 3.1 На стороне learning-portal (готово)

- Таблица `student_course_progress` (`backend/alembic/versions/0140_student_course_progress.py`, модель `StudentCourseProgress` в `models.py`).
- Эндпоинт `POST /api/v1/student-portal/progress-sync` (`backend/app/routers/student_portal.py`) — путь фактически с префиксом `/api/v1`, не `/api` (важно для конфигурации на нашей стороне, см. 3.3).
- Схема тела — `ProgressSyncRequest` (`backend/app/schemas/student_portal.py`): `external_ref`, `catalog_item_code`, `cases_solved`, `cases_total`, `rank_name`, `badges_count`, `last_badge_name`.
- Проверка подписи `X-Kodex-Signature` — HMAC-SHA256 тем же `SSO_KODEX_SHARED_SECRET`, что и вход, `hmac.compare_digest` (тот же паттерн, что уже был в `auth.py: _hash_reset_code`).
- Отображение прогресса — родительский дашборд (`parent_dashboard.py`), витрина курсов ученика.

### 3.2 На стороне Codex (готово)

`services/content-api/server.mjs`:
- `loadGameData()` — читает `CASES`/`BADGES`/`RANKS` из сида (`packages/game-data/data.js`) тем же способом, что и `readSeedCaseIds()`.
- `buildLmsProgressSummary(state, gameData)` — считает `cases_solved` (по `state.cases[*].status === 'solved'`), `cases_total` (все играбельные дела сида), `rank_name` (по порогам `RANKS` и текущей репутации), `badges_count` и `last_badge_name` (по последнему id в `state.agent.badges`, с расшифровкой имени через `BADGES`).
- `pushLmsProgressSummary(externalRef, state)` — подписывает тело `HMAC-SHA256(SSO_KODEX_SHARED_SECRET, rawBody)` заголовком `X-Kodex-Signature` и best-effort шлёт `POST` на `LMS_PROGRESS_SYNC_URL`. Вызывается из обработчика `PUT /api/lms-progress/:externalRef` сразу после сохранения — не блокирует ответ клиенту (fire-and-forget, симметрично остальной аналитике проекта).

### 3.3 Переменные окружения (обновлено)

| Переменная | Где | Значение |
|---|---|---|
| `SSO_KODEX_SHARED_SECRET` | learning-portal и content-api (VPS) | общий секрет — уже был задан в контейнере `learning-portal-backend-1`, скопирован в systemd-юнит `codex-content-api` |
| `SSO_KODEX_TOKEN_TTL_SECONDS` | learning-portal | по умолчанию 60 |
| `LMS_PROGRESS_SYNC_URL` | content-api (VPS) | `https://tirskix.space/api/v1/student-portal/progress-sync` — публичный домен LMS (не `kodex.tirskix.space`), путь с префиксом `/api/v1` |

Секрет никогда не попадает в git ни одного из двух репозиториев — только в переменные окружения на сервере.

### 3.4 Проверено вручную

- Подписанный `PUT /api/lms-progress/:externalRef` с реальными данными (2 раскрытых дела, 2 значка) корректно посчитал сводку и отправил её на локальный мок-приёмник — тело и подпись совпали побайтово.
- Прямой вызов настоящего продакшн-эндпоинта LMS (`https://tirskix.space/api/v1/student-portal/progress-sync`) с телом, подписанным реальным продакшн-секретом — `401` без подписи, `404` на несуществующего ученика с верной подписью (оба ответа — ожидаемое поведение их стороны, не ошибка).

---

## 4. Направление 3: контент дел (LMS → Codex) — ✅ реализовано с обеих сторон

Методист ведёт и рецензирует дела **в LMS** (`frontend/src/pages/KodexStudioPage.tsx`, роутер `/api/v1/kodex/cases`, таблица `kodex_cases`). Как только дело переходит в статус `approved`, бэкенд LMS отправляет готовое дело в Codex, и Player показывает его ученикам сразу.

```
Методист в LMS: дело → «Одобрить» (status = approved)
        │
        ▼
learning-portal: app/services/kodex_publish.py → publish_case()
  — маппинг строки kodex_cases в JSON-форму дела Codex
    (slug→id, reward_credits→rewardCredits, fn_name→fnName, module, sort_order→order, …)
  — подпись: HMAC-SHA256 по СЫРОМУ телу, ключ — тот же SSO_KODEX_SHARED_SECRET
  — PUT {KODEX_CONTENT_URL}/api/lms-content/<slug>, заголовок X-LP-Signature
        │
        ▼
Codex: PUT /api/lms-content/:slug (services/content-api/server.mjs)
  — проверка подписи (verifyHmacHex по сырому телу)
  — validateCase(): обязателен module 1–9 для играбельного дела; fnName:"" = script-режим
  — store.cases[slug] = дело; store.meta[slug].status = 'approved' (рецензия уже прошла в LMS)
        │
        ▼
Player: GET /api/content отдаёт дело как approved-правку → merge поверх сида (data.js)
  — playableSequence() (apps/player/js/state.js) ставит дело в модуль `module`,
    позиция — по `order` (сид-дела имеют шаг 10: 10,20,30…; вписать между — 15,25,45)
```

Удаление / снятие с публикации: `DELETE /api/lms-content/:slug` (подпись по slug) — вызывается из `delete_case`, если дело было `approved`.

Если Codex отклонил дело своей валидацией (`422`), `publish_case()` поднимает `KodexPublishError`, и роутер LMS возвращает методисту `422` с текстом ошибок (дело в БД LMS при этом уже сохранено — публикацию можно повторить). Сетевые сбои и `5xx` только логируются, одобрение не откатывается.

### 4.1 Переменные окружения (Codex, systemd-юнит `codex-content-api`)

- `SSO_KODEX_SHARED_SECRET` — уже задан (тот же секрет, что SSO и progress-sync). Новых переменных на стороне Codex не требуется.

### 4.2 Переменные окружения (learning-portal)

- `SSO_KODEX_SHARED_SECRET` — уже задан.
- `KODEX_CONTENT_URL` — база Codex (по умолчанию `https://kodex.tirskix.space`).
- `KODEX_CONTENT_TIMEOUT` — таймаут запроса, сек (по умолчанию `10`).

### 4.3 Схема `kodex_cases` — новые поля (миграция `0155_kodex_case_code_fields`)

- `module` (int, 1–9) — раздел учебной программы. Обязателен для играбельного дела.
- `sort_order` (int, nullable) — позиция внутри модуля; пусто = в конец.
- `fn_name` (str, default `""`) — пусто = script-режим (задачи «на print»).
- `starter` (text, default `""`) — стартовый код в редакторе ученика.

Существующие строки `kodex_cases` на проде после миграции получат `module = NULL` — их нужно проставить перед повторной публикацией (либо не трогать: эти дела уже есть в сиде `data.js`).

### 4.4 Проверено вручную

- `publish_case()` из `kodex_publish.py` → локальный Codex: `PUT /api/lms-content/<slug>` `200`, дело появилось в `GET /api/content` как `approved`, Player поставил его в нужный модуль на позицию `order`, эталонное решение `print("…")` прошло `/api/run`.
- Неверная подпись → `401`. Дело без `module`/`evidence` → Codex `422` → `KodexPublishError` с текстом. `DELETE` с подписью по slug → дело убрано из фида.

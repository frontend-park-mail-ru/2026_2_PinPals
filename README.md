# PinPals
Репозиторий команды "PinPals". Делаем Pinterest 🖼

https://pic-king.ru/

## Проверка кода

После клонирования выполните `npm ci` и один раз запустите `npm run hooks:install`.
Git будет запускать ESLint перед каждым коммитом.

`npm run lint` также запускается в GitHub Actions при push и pull request и перед сборкой приложения в Docker.

## Локальный запуск

Нужен Node.js 22.12+ или 24. Скопируйте `.env.example` в `.env`, выполните `npm ci` и `npm run dev`. Сайт откроется на [localhost:3000](http://localhost:3000).

- `API_MODE=mock` запускает тестовый API с данными в памяти. Вход для демо — `demo` / `DemoPass123`.
- В режиме mock на [странице фестиваля](http://localhost:3000/festival) доступны демоработы, лидерборд и архив. Отправка работ доступна сразу после регистрации. Для создания и завершения фестивалей используйте `festival_admin` / `DemoPass123`.
- В сайдбаре администратора доступна [модерация пинов](http://localhost:3000/admin/moderation). Удалить пин можно из списка с превью или из меню на странице самого пина.
- `API_MODE=backend` подключает Go-бэкенд. Укажите адрес его Nginx в `GATEWAY_API_TARGET`, например `http://127.0.0.1`.

`npm test` проверяет API в режиме mock. `npm run build` собирает фронтенд и оптимизирует изображения. `npm start` запускает готовую сборку с уже работающим API.

## Публикация через Nginx с HTTPS и HTTP/2

1. На фронтенде выполните `npm ci` и `npm run build`.
2. В `.env` бэкенда укажите HTTPS-адрес сайта в `APP_BASE_URL` и добавьте его в `CORS_ALLOWED_ORIGINS`.
3. Укажите абсолютные пути в `FRONTEND_PATH` (репозиторий фронтенда) и `TLS_CERTS_PATH` (каталог с `fullchain.pem` и `privkey.pem`). Если это симлинки, их цели должны быть доступны в контейнере.
4. Из каталога бэкенда запустите backend и frontend конфигурации Docker Compose вместе.

## Состав команды

- [Шерстеникин Никита](https://github.com/Sherstanoi)
- [Каргин Владимир](https://github.com/mrvova1)
- [Шевчук Диана](https://github.com/DinaShevchuk)
- [Бессолицын Александр](https://github.com/Sanken282)

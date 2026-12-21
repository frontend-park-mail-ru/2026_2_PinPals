// Офлайн-загрузка оболочки приложения и публичных ресурсов.
// Vite подставляет список production-файлов при сборке.
const CACHE_NAME = '__PICKKING_CACHE_NAME__';
const PRECACHE_URLS = '__PICKKING_PRECACHE_URLS__';

// Загружает ресурсы для работы без сети при установке.
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(/* Наполняет кэш ресурсами приложения при установке. */ (cache) => cache.addAll(PRECACHE_URLS.map(/* Запрашивает свежую копию каждого ресурса для кэша. */ url => new Request(url, { cache: 'reload' }))))
            .then(/* Активирует обновлённый Service Worker без ожидания закрытия вкладок. */ () => self.skipWaiting())
    );
});

// При смене версии освобождаем место, удаляя кэш предыдущих сборок.
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then(/* Ожидает удаления всех кэшей предыдущих версий. */ (keys) => Promise.all(
                keys.filter(/* Выбирает кэши прежних версий приложения. */ (key) => key.startsWith('pickking-app-') && key !== CACHE_NAME)
                    .map(/* Удаляет устаревший кэш по имени. */ (key) => caches.delete(key))
            ))
            .then(/* Передаёт открытые вкладки активному Service Worker. */ () => self.clients.claim())
    );
});

// Выбирает способ загрузки страницы или ресурса с учётом доступности сети.
self.addEventListener('fetch', (event) => {
    const request = event.request;
    const url = new URL(request.url);

    // Не сохраняем API и пользовательские загрузки: там могут быть личные данные.
    if (request.method !== 'GET' || url.origin !== self.location.origin
        || url.pathname.startsWith('/share/') || url.pathname.startsWith('/api/') || url.pathname.startsWith('/images/')) {
        return;
    }

    // Для страниц используем сеть, а при отсутствии сети отдаём сохранённый index.html.
    if (request.mode === 'navigate') {
        event.respondWith(
            // Сохраняет копию успешного ответа на переход по странице.
            fetch(request)
                .then((response) => {
                    if (response.ok) {
                        const copy = response.clone();
                        caches.open(CACHE_NAME).then(/* Записывает оболочку под общим адресом индексной страницы. */ (cache) => cache.put('/index.html', copy));
                    }
                    return response;
                })
                .catch(/* Возвращает сохранённую оболочку приложения при отсутствии сети. */ async () => (await caches.match('/index.html')) || Response.error())
        );
        return;
    }

    // JS, CSS, шрифты и локальные картинки читаем из кэша, если они уже сохранены.
    event.respondWith(
        // Проверяет кэш перед запросом статического ресурса.
        caches.match(request).then((cached) => {
            if (cached) return cached;
            return fetch(request).then(/* Сохраняет успешно загруженный ресурс того же источника. */ (response) => {
                if (response.ok && response.type === 'basic') {
                    const copy = response.clone();
                    caches.open(CACHE_NAME).then(/* Записывает копию ресурса под исходным запросом. */ (cache) => cache.put(request, copy));
                }
                return response;
            });
        })
    );
});

// Подписка на события WebSocket с постепенно растущей задержкой переподключения.
/** Пока сокет недоступен, сверяем состояние с сервером при каждой попытке подключения. */
export function watchEvents(path: string, refresh: () => void, receive: (event: MessageEvent) => void) {
    let socket: WebSocket;
    let timer: number;
    let stopped = false;
    let delay = 5000;

    // Открывает сокет и назначает обработчики получения событий и переподключения.
    function connect() {
        const url = new URL(path, location.origin);
        url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        socket = new WebSocket(url);
        socket.onopen = /* Восстанавливает начальную задержку и сверяет данные после подключения. */ () => {
            delay = 5000;
            refresh();
        };
        socket.onmessage = receive;
        socket.onclose = /* Планирует обновление и повторное открытие сокета при разрыве. */ () => {
            if (stopped) return;
            timer = window.setTimeout(/* Сверяет данные и повторяет подключение после задержки. */ () => {
                refresh();
                connect();
            }, delay);
            // Ограничиваем паузу между попытками 30 секундами.
            delay = Math.min(delay * 2, 30000);
        };
    }

    connect();
    return /* Очищает таймер и закрывает подписку на события. */ () => {
        stopped = true;
        clearTimeout(timer);
        socket.onmessage = null;
        socket.onopen = null;
        socket.close();
    };
}

/** Пока сокет недоступен, сверяем состояние с сервером при каждой попытке подключения. */
export function watchEvents(path: string, refresh: () => void, receive: (event: MessageEvent) => void) {
    let socket: WebSocket;
    let timer: number;
    let stopped = false;
    let delay = 5000;

    function connect() {
        const url = new URL(path, location.origin);
        url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        socket = new WebSocket(url);
        socket.onopen = () => {
            delay = 5000;
            refresh();
        };
        socket.onmessage = receive;
        socket.onclose = () => {
            if (stopped) return;
            timer = window.setTimeout(() => {
                refresh();
                connect();
            }, delay);
            delay = Math.min(delay * 2, 30000);
        };
    }

    connect();
    return () => {
        stopped = true;
        clearTimeout(timer);
        socket.onmessage = null;
        socket.onopen = null;
        socket.close();
    };
}

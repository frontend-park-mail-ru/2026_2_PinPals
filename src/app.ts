import './app.scss';
import './components/Modal/Modal.scss';
import { Sidebar } from './components/Sidebar/Sidebar';
import { startRouter } from './router';

const root = document.getElementById('root');
const sidebar = new Sidebar();

// Меню живёт вне стека страниц, поэтому доступно на любой странице
document.body.append(sidebar.render());
startRouter(root, sidebar);

// Service Worker кэширует оболочку приложения и локальные ресурсы для запуска без сети.
function registerServiceWorker() {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) {
        return;
    }

    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js')
            .catch((error: unknown) => console.warn('Не удалось зарегистрировать Service Worker:', error));
    }, { once: true });
}

async function updateNetworkStatus() {
    const status = document.getElementById('networkStatus');
    if (!status) return;
    try {
        await fetch('/manifest.webmanifest', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(4000) });
        status.hidden = true;
    } catch {
        status.hidden = false;
    }
}

registerServiceWorker();
updateNetworkStatus();
window.addEventListener('online', () => { updateNetworkStatus(); });
window.addEventListener('offline', () => { updateNetworkStatus(); });

// Запускаем Vite и при необходимости локальный сервер заглушек.
import process from 'node:process';
import console from 'node:console';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const apiMode = String(process.env.API_MODE || 'mock').trim().toLowerCase();
const mockPort = Number(process.env.MOCK_API_PORT) || 3001;
const env = {
    ...process.env,
    API_MODE: apiMode,
    MOCK_API_PORT: String(mockPort),
    API_TARGET: process.env.API_TARGET || `http://127.0.0.1:${mockPort}`,
};

const children = [];
let isStopping = false;

// Завершает запущенные дочерние процессы и передаёт код завершения.
function stopAll(exitCode = 0) {
    if (isStopping) return;
    isStopping = true;
    process.exitCode = exitCode;
    for (const child of children) {
        if (!child.killed) child.kill();
    }
}

// Запускает один процесс разработки с общей конфигурацией окружения.
function start(label, script, nodeArgs = []) {
    const child = spawn(process.execPath, [...nodeArgs, script], {
        cwd: projectRoot,
        env,
        stdio: 'inherit',
    });
    children.push(child);
    // Сообщает об ошибке запуска и завершает остальные процессы.
    child.on('error', (error) => {
        console.error(`[${label}] Не удалось запустить процесс:`, error.message);
        stopAll(1);
    });
    // Завершает оставшиеся процессы, когда один из них остановился.
    child.on('exit', (code, signal) => {
        if (isStopping) return;
        const failed = code !== 0;
        console.log(`[${label}] Процесс завершился${signal ? ` (${signal})` : ` с кодом ${code ?? 0}`}.`);
        stopAll(failed ? (code || 1) : 0);
    });
}

if (apiMode === 'mock') {
    start('mock API', 'server.dev.js', ['--watch']);
}
start('Vite', path.join('node_modules', 'vite', 'bin', 'vite.js'));

process.once('SIGINT', /* Останавливает процессы при прерывании из терминала. */ () => stopAll(0));
process.once('SIGTERM', /* Останавливает процессы по запросу завершения. */ () => stopAll(0));

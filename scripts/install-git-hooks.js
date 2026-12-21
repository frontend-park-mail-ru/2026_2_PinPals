// Устанавливаем локальный Git-хук для проверки кода перед коммитом.
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const hook = '#!/bin/sh\nexec npm run lint\n';

try {
    const config = spawnSync('git', ['config', '--get', 'core.hooksPath'], { encoding: 'utf8' });
    if (config.error) throw config.error;
    if (config.status === 0) {
        throw new Error('Уже задан core.hooksPath. Добавьте npm run lint в существующий хук pre-commit.');
    }
    if (config.status !== 1) throw new Error(config.stderr.trim());

    const path = execFileSync('git', ['rev-parse', '--git-path', 'hooks/pre-commit'], { encoding: 'utf8' }).trim();
    mkdirSync(dirname(path), { recursive: true });
    try {
        writeFileSync(path, hook, { flag: 'wx', mode: 0o755 });
    } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        if (readFileSync(path, 'utf8') !== hook) {
            throw new Error('Уже существует хук pre-commit. Добавьте в него npm run lint.');
        }
    }
    chmodSync(path, 0o755);
    console.log('Хук pre-commit установлен.');
} catch (error) {
    console.error('Не удалось установить хук pre-commit:', error.message);
    process.exitCode = 1;
}

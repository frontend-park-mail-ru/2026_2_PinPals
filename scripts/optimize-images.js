// Оптимизируем изображения, которые попали в папку сборки.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

// Vite копирует public без обработки. Оптимизируем только копии в dist.
let saved = 0;
for (const name of await readdir('dist', { recursive: true })) {
    if (!/\.(png|jpe?g|webp)$/i.test(name)) continue;

    const file = path.join('dist', name);
    const original = await readFile(file);
    const image = sharp(original).autoOrient();
    const compressed = await image
        .png({ compressionLevel: 9, adaptiveFiltering: true, force: false })
        .jpeg({ mozjpeg: true, quality: 85, force: false })
        .webp({ quality: 85, force: false })
        .toBuffer();

    if (compressed.length < original.length) {
        await writeFile(file, compressed);
        saved += original.length - compressed.length;
    }
}

console.log(`Оптимизация изображений сэкономила ${Math.round(saved / 1024)} КБ`);

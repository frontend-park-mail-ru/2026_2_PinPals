export function createLoadingSkeleton(label: string, shape: 'gallery' | 'banner' | 'rows' | 'detail' = 'gallery') {
    const skeleton = document.createElement('div');
    skeleton.className = `loading-skeleton loading-skeleton--${shape}`;
    skeleton.setAttribute('role', 'status');
    skeleton.setAttribute('aria-label', label);
    const blocks = { gallery: 6, banner: 1, rows: 3, detail: 3 };
    for (let index = 0; index < blocks[shape]; index += 1) {
        skeleton.append(document.createElement('span'));
    }
    return skeleton;
}

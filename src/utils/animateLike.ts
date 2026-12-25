export function animateLike(button: HTMLButtonElement, sparks = false) {
    if (!button.isConnected || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    button.querySelector('svg')?.animate(
        [{ scale: '1' }, { scale: '1.32', offset: .38 }, { scale: '1' }],
        { duration: sparks ? 460 : 330, easing: 'ease-out' },
    );
    if (!sparks) return;

    for (let index = 0; index < 7; index += 1) {
        const angle = index * 2 * Math.PI / 7;
        const distance = index % 2 ? 23 : 31;
        const spark = document.createElement('span');
        spark.className = 'festival-vote-spark';
        spark.setAttribute('aria-hidden', 'true');
        button.append(spark);
        const animation = spark.animate([
            { transform: 'translate(-50%, -50%) scale(.4)', opacity: 0 },
            { opacity: 1, offset: .2 },
            { transform: `translate(calc(-50% + ${Math.cos(angle) * distance}px), calc(-50% + ${Math.sin(angle) * distance}px)) scale(.15)`, opacity: 0 },
        ], { duration: 620, easing: 'ease-out' });
        animation.finished.then(() => spark.remove(), () => spark.remove());
    }
}

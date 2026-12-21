// Подбираем форму существительного для русского числительного.
export function formatCount(count: number, words: [string, string, string]): string {
    const value = Math.max(0, Number(count) || 0);
    const lastTwoDigits = value % 100;
    const lastDigit = value % 10;
    let word = words[2];

    if (lastTwoDigits < 11 || lastTwoDigits > 14) {
        if (lastDigit === 1) word = words[0];
        else if (lastDigit >= 2 && lastDigit <= 4) word = words[1];
    }
    return `${value} ${word}`;
}

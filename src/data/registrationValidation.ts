// Проверки полей регистрации и допустимых дат рождения.
export const validateLogin = (val: string): string => {
    if (!val.trim()) {
        return 'Поле обязательно';
    }

    if (val.length > 32) {
        return 'Логин не должен превышать 32 символа';
    }

    return '';
};

// Проверяет требования к паролю и возвращает сообщение для формы.
export const validatePassword = (val: string): string => {
    if (val.length < 8) return 'Пароль минимум 8 символов';
    if (!/\p{L}/u.test(val)) return 'Пароль должен содержать хотя бы одну букву';
    return '';
};

const MAX_AGE = 125;

// Задаёт полю даты допустимый диапазон дат рождения.
export function setBirthdateBounds(input: HTMLInputElement, today = new Date()): void {
    // Вычисляет календарную дату, отстоящую от сегодняшней на заданное число лет.
    const cutoff = (years: number) => {
        const year = today.getFullYear() - years;
        const month = today.getMonth();
        const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
        return new Date(Date.UTC(year, month, Math.min(today.getDate(), lastDay)));
    };
    // Допускаем весь 125-й год возраста вплоть до дня перед 126-летием.
    const earliest = cutoff(MAX_AGE + 1);
    earliest.setUTCDate(earliest.getUTCDate() + 1);
    input.min = earliest.toISOString().slice(0, 10);
    input.max = cutoff(0).toISOString().slice(0, 10);
}

/**
 * Считает точный возраст в годах с учётом дня/месяца рождения.
 * @param {Date} birthDate
 * @param {Date} today
 * @returns {number}
 */
function calculateAge(birthDate: Date, today: Date): number {
    let age = today.getFullYear() - birthDate.getFullYear();

    const hasHadBirthdayThisYear =
        today.getMonth() > birthDate.getMonth() ||
        (today.getMonth() === birthDate.getMonth() &&
            today.getDate() >= birthDate.getDate());

    if (!hasHadBirthdayThisYear) {
        age--;
    }

    return age;
}

// Проверяет, что введённая дата существует и попадает в допустимый возраст.
export const validateBirthdate = (val: string): string => {
    if (!val.trim()) return 'Поле обязательно';

    // Парсим "YYYY-MM-DD" как локальную дату
    const [year, month, day] = val.split('-').map(Number);
    if (!year || !month || !day) {
        return 'Некорректная дата';
    }

    const selectedDate = new Date(year, month - 1, day);

    // Проверяем, что дата реально существует
    if (
        selectedDate.getFullYear() !== year ||
        selectedDate.getMonth() !== month - 1 ||
        selectedDate.getDate() !== day
    ) {
        return 'Некорректная дата';
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    selectedDate.setHours(0, 0, 0, 0);

    if (selectedDate > today) {
        return 'Дата рождения не может быть в будущем';
    }

    const age = calculateAge(selectedDate, today);

    if (age > MAX_AGE) return `Максимальный возраст — ${MAX_AGE} лет`;

    return '';
};

/**
 * Валидатор совпадения паролей.
 * Принимает функцию-геттер значения основного пароля.
 */
export const makePasswordMatchValidator = (getPassword: () => string) => /* Сверяет повтор пароля с актуальным значением первого поля. */ (val: string): string => {
    if (!val.trim()) return 'Поле обязательно';
    return val === getPassword() ? '' : 'Пароли не совпадают';
};

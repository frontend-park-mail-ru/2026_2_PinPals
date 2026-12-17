export const validateLogin = (val: string): string => {
    if (!val.trim()) {
        return 'Поле обязательно';
    }

    if (val.length > 32) {
        return 'Логин не должен превышать 32 символа';
    }

    return '';
};

export const validatePassword = (val: string): string => {
    if (val.length < 8) return 'Пароль минимум 8 символов';
    if (!/\p{L}/u.test(val)) return 'Пароль должен содержать хотя бы одну букву';
    return '';
};

const MIN_AGE = 13;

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

    if (age < MIN_AGE) {
        return `Регистрация доступна с ${MIN_AGE} лет`;
    }


    return '';
};

/**
 * Валидатор совпадения паролей.
 * Принимает функцию-геттер значения основного пароля.
 */
export const makePasswordMatchValidator = (getPassword: () => string) => (val: string): string => {
    if (!val.trim()) return 'Поле обязательно';
    return val === getPassword() ? '' : 'Пароли не совпадают';
};

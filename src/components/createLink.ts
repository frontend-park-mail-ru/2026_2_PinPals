// Ссылка на создание пина или доски с нужным адресом перехода.
export function createLink(kind: 'pin' | 'board', boardId?: string | number): HTMLAnchorElement {
    const link = document.createElement('a');
    link.className = 'empty-create-link';
    link.textContent = kind === 'pin' ? 'Создать пин' : 'Создать доску';
    link.href = kind === 'board' ? '/create-board'
        : boardId ? `/create-pin?board=${encodeURIComponent(boardId)}` : '/create-pin';
    return link;
}

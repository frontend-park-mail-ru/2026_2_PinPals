import './admin.scss';
import { api, allowed, beginNavigation, html, main, problem } from './view';
import type { Session } from './types';
import { editor, list } from './resources';
import { access, historyView } from './access';

const sections = [
    ['configs','Конфигурации','config.read'], ['flags','Флаги','flag.read'], ['history','История','history.read'],
    ['roles','Роли','roles.manage'], ['groups','Группы','groups.manage'], ['admins','Администраторы','admins.manage'],
];
async function render() {
    beginNavigation();
    const url = location.href;
    try {
        const me = await api<Session>('me');
        if (url !== location.href) return;
        const links = sections.filter(([, ,permission]) => permission.endsWith('.manage') ?
            allowed(me,permission,me.scopes) : me.scopes.some(scope => allowed(me,permission,[scope])));
        for (const [path, label, permission] of sections.slice(0,2)) {
            const create = permission.replace('.read','.create');
            if (!links.some(link => link[0] === path) && me.scopes.some(scope => allowed(me,create,[scope]))) {
                links.push([path+'/new', label+' · создать', create]);
            }
        }
        const [, ,selected,id] = location.pathname.split('/');
        if (!selected && links[0]?.[0].endsWith('/new')) {
            location.replace('/admin/'+links[0][0]);
            return;
        }
        const section = selected || links[0]?.[0];
        document.querySelector('nav').innerHTML = html('{{#each links}}<a href="/admin/{{path}}" {{#if current}}aria-current="page"{{/if}}>{{label}}</a>{{/each}}',
            { links:links.map(([path,label]) => ({path,label,current:path===section})) });
        if (section === 'configs' || section === 'flags') {
            if (id) await editor(me,section,id);
            else await list(me,section);
        } else if (section === 'history') await historyView();
        else if (['roles','groups','admins'].includes(section)) await access(me,section);
        else main.textContent = 'Нет доступных разделов.';
    } catch (error) {
        if (url !== location.href) return;
        main.replaceChildren();
        problem(error);
    }
}
document.addEventListener('click', event => {
    const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('a');
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
        link.origin !== location.origin || !link.pathname.startsWith('/admin/')) return;
    event.preventDefault();
    window.history.pushState(null,'',link.href);
    void render();
});
window.addEventListener('popstate',render);
void render();

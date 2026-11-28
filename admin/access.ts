import type { Admin, Group, Role, Session } from './types';
import { api, choices, field, html, main, numbers, submit, words } from './view';

type Entry = Partial<Role & Group & Admin>;
export async function access(me: Session, section: string) {
    const rows = await api<Entry[]>(section);
    const role = section === 'roles';
    const group = section === 'groups';
    const title = role ? 'Роли' : group ? 'Группы' : 'Прямые назначения';
    main.innerHTML = html(`<h1>{{title}}</h1><label>Запись<select id="record"><option value="">Новая запись</option>
      {{#each rows}}<option value="{{@index}}">{{name}}{{user_id}}</option>{{/each}}</select></label><div id="accessForm"></div>`,{ title,rows });
    const select = main.querySelector<HTMLSelectElement>('#record');
    function show() {
        const item = select.value === '' ? {} : rows[Number(select.value)];
        main.querySelector('#accessForm').innerHTML = html(`<form id="permissionForm">
          {{#if admin}}<label>user_id<input name="user" type="number" min="1" required value="{{item.user_id}}"></label>
          {{else}}<label>Имя<input name="name" required value="{{item.name}}"></label>{{/if}}
          {{#if role}}<fieldset><legend>Разрешения</legend>{{#each permissions}}<label><input name="permissions" type="checkbox" value="{{value}}" {{#if selected}}checked{{/if}}>{{value}}</label>{{/each}}</fieldset>
          <fieldset><legend>Области</legend>{{#each scopes}}<label><input name="scopes" type="checkbox" value="{{value}}" {{#if selected}}checked{{/if}}>{{value}}</label>{{/each}}</fieldset>
          {{else}}<label>Имена ролей через запятую<input name="roles" value="{{item.roles}}"></label>{{/if}}
          {{#if group}}<label>user_id участников через запятую<input name="members" value="{{item.members}}"></label>{{/if}}
          <div class="actions"><button>Сохранить</button>{{#if existing}}<button value="delete" class="secondary">Удалить назначение или запись</button>{{/if}}</div></form>`,
        { item,role,group,admin:section==='admins', existing: select.value!=='', permissions:choices(me.permissions,item.permissions),scopes:choices(me.scopes,item.scopes) });
        submit('permissionForm',async (d,action) => {
            const payload = role ? { name:field(d,'name'),permissions:d.getAll('permissions'),scopes:d.getAll('scopes') } :
                group ? { name:field(d,'name'),roles:words(field(d,'roles')),members:numbers(field(d,'members')) } :
                    { user_id:Number(field(d,'user')),roles:words(field(d,'roles')) };
            if (action === 'delete' && !confirm('Подтвердите удаление записи.')) return;
            await api(section,action==='delete' ? 'DELETE' : 'POST',payload);
            await access(me,section);
        });
    }
    select.addEventListener('change',show);
    show();
}
export async function historyView() {
    const query = new URLSearchParams(location.search);
    type Event = { id: number; created_at: string; actor_id: number; action: string; key: string; version: number;
        before_json: unknown; after_json: unknown; comment: string };
    const events = await api<Event[]>('history?'+query);
    const fields = [['resource','Ключ или ID ресурса','text'],['actor','ID автора','number'],['action','Действие','text'],
        ['from','С даты','date'],['to','По дату','date']].map(([name,label,type]) => ({ name,label,type,value:query.get(name) }));
    main.innerHTML = html(`<h1>История изменений</h1><form id="filters" class="filters">{{#each fields}}<label>{{label}}
      <input name="{{name}}" type="{{type}}" value="{{value}}"></label>{{/each}}<button>Найти</button></form>
      {{#each events}}<details><summary>{{date}} · {{key}} · {{action}} · версия {{version}}</summary>
      <p>Автор {{actor}}. {{comment}}</p><h3>До изменения</h3><pre>{{before}}</pre><h3>После изменения</h3><pre>{{after}}</pre></details>
      {{else}}<p>Событий по этому запросу нет.</p>{{/each}}`,
    { fields, events:events.map(e => ({ ...e,date:new Date(e.created_at).toLocaleString('ru'),actor:e.actor_id ?? 'система',
        before:JSON.stringify(e.before_json,null,2),after:JSON.stringify(e.after_json,null,2) })) });
    submit('filters', async d => {
        const params = new URLSearchParams();
        for (const [k,v] of d) if (v) params.set(k,String(v));
        location.search = params.toString();
    });
}

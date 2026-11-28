import type { Resource, Session } from './types';
import { allowed, api, choices, field, html, main, numbers, submit } from './view';
import { rolloutPanel } from './rollout';

const types = ['string', 'number', 'integer', 'boolean', 'null', 'array', 'object'];
const options = '{{#each items}}<option {{#if selected}}selected{{/if}}>{{value}}</option>{{/each}}';
const scopeChecks = '{{#each scopes}}<label><input type="checkbox" name="scopes" value="{{value}}" {{#if selected}}checked{{/if}}>{{value}}</label>{{/each}}';
const labels = { configs: 'Конфигурации', flags: 'Флаги' };
type Collection = keyof typeof labels;

export async function list(me: Session, section: Collection) {
    const q = new URLSearchParams(location.search);
    const rows = await api<Resource[]>(section + '?' + q);
    const perm = section === 'configs' ? 'config' : 'flag';
    const canCreate = me.scopes.some(scope => allowed(me, perm + '.create', [scope]));
    main.innerHTML = html(`<h1>{{title}}</h1><form class="filters" id="filters">
      <label>Ключ или название<input name="q" value="{{q}}"></label><label>Область<select name="scope"><option value="">Все</option>{{scopeOptions}}</select></label>
      {{#if config}}<label>Тип<select name="type"><option value="">Все</option>{{typeOptions}}</select></label>{{/if}}
      <label>Состояние<select name="status"><option value="">Все</option>{{statusOptions}}</select></label><button>Найти</button></form>
      {{#if canCreate}}<p><a class="button" href="/admin/{{section}}/new">Создать</a></p>{{/if}}
      {{#if rows.length}}<table><thead><tr><th>Название и ключ</th><th>Области</th><th>Состояние</th></tr></thead><tbody>{{#each rows}}
      <tr><td><a href="/admin/{{../section}}/{{id}}">{{title}}</a><br><small>{{key}}</small></td><td>{{scopes}}</td>
      <td>{{#if archived}}Архив{{else}}{{#if active}}Включено{{else}}Выключено{{/if}}{{/if}}</td></tr>
      {{/each}}</tbody></table>{{else}}<p>Записей по этому запросу нет.</p>{{/if}}`.replace('{{scopeOptions}}', '{{#with scopeChoices}}'+options+'{{/with}}')
        .replace('{{typeOptions}}','{{#with typeChoices}}'+options+'{{/with}}')
        .replace('{{statusOptions}}','{{#with statusChoices}}'+options+'{{/with}}'), {
        title: labels[section], section, rows, canCreate, config: section === 'configs', q: q.get('q'),
        scopeChoices: { items: choices(me.scopes, [q.get('scope')]) }, typeChoices: { items: choices(types, [q.get('type')]) },
        statusChoices: { items: choices(['active','inactive','archived'], [q.get('status')]) },
    });
    submit('filters', async data => {
        const params = new URLSearchParams();
        for (const [key, value] of data) if (value) params.set(key, String(value));
        location.search = params.toString();
    });
}

export async function editor(me: Session, section: Collection, id: string) {
    const config = section === 'configs';
    const kind = config ? 'config' : 'flag';
    const create = id === 'new';
    const item = create ? { active: true, scopes: [], value_type: 'string', value: '', visibility: 'internal',
        rollout_percent: 0, allowlist: [], denylist: [], version: 0 } as Resource : await api<Resource>(section+'/'+id);
    const write = kind + (create ? '.create' : '.update');
    const permitted = me.scopes.filter(scope => allowed(me, write, [scope]));
    const canSave = !item.archived && permitted.length > 0 && allowed(me, write, item.scopes);
    main.innerHTML = html(`<a href="/admin/{{section}}">← {{collection}}</a><h1>{{heading}}</h1>
      {{#unless create}}<p>Версия {{item.version}} · {{updated}}</p>{{/unless}}
      <form id="edit"><label>Ключ<input name="key" value="{{item.key}}" required></label>
      <label>Название<input name="title" value="{{item.title}}" required></label><label>Описание<textarea name="description">{{item.description}}</textarea></label>
      <fieldset><legend>Области применения</legend>`+scopeChecks+`</fieldset><label class="check"><input name="active" type="checkbox" {{#if item.active}}checked{{/if}}>Включено</label>
      {{#if config}}<label>Тип значения<select name="type">`+options+`</select></label><label>Значение в формате JSON<textarea name="value" required>{{jsonValue}}</textarea></label>
      <label class="check"><input name="public" type="checkbox" {{#if public}}checked{{/if}}>Доступно продуктовому фронтенду</label>
      {{else}}<label>Процент раскатки<input name="percent" type="number" min="0" max="100" required value="{{item.rollout_percent}}"></label>
      <label>Включить для user_id<input name="allow" value="{{item.allowlist}}"></label><label>Исключить user_id<input name="deny" value="{{item.denylist}}"></label>{{/if}}
      <label>Комментарий к изменению<input name="comment"></label><div class="actions">{{#if canSave}}<button>Сохранить</button>{{/if}}
      {{#if canDelete}}<button class="secondary" value="archive" formnovalidate>Архивировать</button>{{/if}}</div></form><section id="rollout"></section>`, {
        section, collection: labels[section], heading: create ? (config ? 'Новый параметр' : 'Новый флаг') : item.title,
        create, item, updated: item.updated_at && new Date(item.updated_at).toLocaleString('ru'), config,
        canSave, canDelete: !create && !item.archived && allowed(me, kind+'.delete', item.scopes),
        scopes: choices(me.scopes.filter(s => permitted.includes(s) || item.scopes.includes(s)), item.scopes),
        items: choices(types,[item.value_type]), jsonValue: JSON.stringify(item.value,null,2), public: item.visibility === 'public',
    });
    submit('edit', async (d,action) => {
        const path = create ? section : section+'/'+id;
        if (action === 'archive') {
            if (!window.confirm('Архивировать запись «'+item.title+'»?')) return;
            await api(path,'DELETE',{ version: item.version, comment: field(d,'comment') });
            location.href = '/admin/'+section; return;
        }
        const data = { key: field(d,'key'), title: field(d,'title'), description: field(d,'description'),
            scopes: d.getAll('scopes'), active: d.has('active'), version: item.version, comment: field(d,'comment') };
        const settings = config ? { value_type: field(d,'type'), value: JSON.parse(field(d,'value')),
            visibility: d.has('public') ? 'public' : 'internal' } : { rollout_percent: Number(field(d,'percent')),
                allowlist: numbers(field(d,'allow')), denylist: numbers(field(d,'deny')) };
        const saved = await api<Resource>(path, create ? 'POST' : 'PATCH', { ...data, ...settings });
        location.href = '/admin/'+section+'/'+saved.id;
    });
    if (!config && !create) rolloutPanel(me,item);
}

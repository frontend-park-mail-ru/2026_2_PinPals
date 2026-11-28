import type { Resource, Session } from './types';
import { allowed, api, field, html, main, numbers, submit } from './view';

const actions = [
    ['approve','approve','Подтвердить переход'], ['reject','approve','Отклонить переход'], ['pause','pause','Приостановить'],
    ['resume','update','Продолжить'], ['rollback','update','Вернуть предыдущую стадию'], ['stop','stop','Остановить'],
    ['emergency','emergency','Аварийно выключить'],
];
export function rolloutPanel(me: Session, item: Resource) {
    const plan = item.plan;
    const live = plan && ['running','paused'].includes(plan.status);
    const deadline = plan && Date.parse(plan.started_at) + 1000*plan.duration_seconds;
    const test = allowed(me,'flag.evaluate',item.scopes);
    const create = !item.archived && !live && allowed(me,'rollout.create',item.scopes);
    const buttons = actions.filter(([action,permission]) => !item.archived && (plan || action === 'emergency') &&
        allowed(me,'rollout.'+permission,item.scopes)).map(([value,,label]) => ({ value, label }));
    main.querySelector('#rollout').innerHTML = html(`{{#if test}}<h2>Проверка флага для пользователя</h2>
      <form id="evaluate" class="filters"><label>user_id<input name="user" type="number" min="1" required></label><button>Проверить</button></form>
      <pre id="decision" aria-live="polite"></pre>{{/if}}{{#if plan}}<h2>{{plan.name}}</h2>
      <p>Стадии {{plan.stages}}%. Текущая стадия {{stage}}, охват {{percent}}%. <span id="planStatus"></span></p>{{/if}}
      {{#if create}}<h2>Новый регламент раскатки</h2><form id="plan"><label>Название<input name="name" required></label>
      <label>Стадии в процентах<input name="stages" value="5, 10, 25, 50, 100" required></label>
      <label>Минимальное время на стадии, с<input name="duration" type="number" min="0" value="60" required></label>
      <label>Роль подтверждающего (по желанию)<input name="role"></label><button>Начать раскатку</button></form>{{/if}}
      {{#if buttons.length}}<form id="transition" class="actions">{{#each buttons}}<button class="secondary" value="{{value}}">{{label}}</button>{{/each}}</form>{{/if}}`,
    { test,create,buttons,plan, stage: plan && plan.stage+1, percent:item.rollout_percent });
    const status = main.querySelector('#planStatus');
    if (status && plan) {
        const update = () => {
            const labels: Record<string,string> = { running: 'Выдержка стадии', paused: 'На паузе', stopped: 'Остановлен', complete: 'Завершён' };
            status.textContent = plan.status === 'running' && Date.now() >= deadline ? 'Ожидает подтверждения' : labels[plan.status];
        };
        update();
        if (plan.status === 'running' && deadline > Date.now()) {
            const timer = window.setInterval(() => {
                if (!status.isConnected || Date.now() >= deadline) window.clearInterval(timer);
                if (status.isConnected) update();
            }, 1000);
        }
    }
    const path = 'flags/'+item.id;
    submit('evaluate', async d => {
        const result = await api(path+'/evaluate','POST',{ user_id:Number(field(d,'user')) });
        main.querySelector('#decision').textContent = JSON.stringify(result,null,2);
    });
    submit('plan', async d => {
        await api(path+'/rollout/create','POST',{ version:item.version, plan:{ name:field(d,'name'), stages:numbers(field(d,'stages')),
            duration_seconds:Number(field(d,'duration')), approver_role:field(d,'role') } });
        location.reload();
    });
    submit('transition', async (_,action) => {
        await api(path+'/rollout/'+action,'POST',{ version:item.version }); location.reload();
    });
}

(() => {
  const cfg = window.APP_CONFIG || {};
  const client = window.supabase?.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  const $ = id => document.getElementById(id);
  const money = n => new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:0}).format(Number(n)||0);
  let user = null, transactions = [], categories = [], goals = {debt:100000,laser:0}, type = 'income';

  const OPENING='Начальный остаток', ADJUST='Корректировка остатка';
  const isAdj = x => (x.type==='income'||x.type==='expense') && (x.note===OPENING||x.note===ADJUST);
  const today = () => { const d=new Date(); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
  const fmtDate = s => String(s||'').split('-').reverse().join('.');
  let editing = null, busy = false, currentView = 'home';
  let currentFree = 0, hasAdj = false, budgets = {}, budgetMonth = today().slice(0,7);
  const defaults = [
    ['Зарплата','income'],['Прочий доход','income'],['Продукты','expense'],
    ['Бензин','expense'],['Квартира','expense'],['Кредит','expense'],
    ['Интернет и связь','expense'],['Красота и уход','expense'],['Развлечения','expense'],['Прочее','expense']
  ];
  const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const say = (id,text) => { $(id).textContent = text || ''; };
  function toast(text){$('toast').textContent=text;$('toast').style.display='block';setTimeout(()=>$('toast').style.display='none',2300);}
  function showApp(on){$('login-screen').classList.toggle('hidden',on);$('app-screen').classList.toggle('hidden',!on);$('logout').classList.toggle('hidden',!on);if(on)setView('home');}

  async function seedDefaults(){
    const c = await client.from('categories').select('id').limit(1);
    if(c.error) throw c.error;
    if(!c.data?.length){
      const r = await client.from('categories').insert(defaults.map(([name,kind])=>({user_id:user.id,name,type:kind})));
      if(r.error) throw r.error;
    }
    const g = await client.from('savings_goals').select('id').limit(1);
    if(g.error) throw g.error;
    if(!g.data?.length){
      const r = await client.from('savings_goals').insert([
        {user_id:user.id,key:'debt',name:'Погашение долга',target_amount:300000,initial_amount:100000,deadline:'2027-05-01'},
        {user_id:user.id,key:'laser',name:'Лазер',target_amount:0,initial_amount:0}
      ]);
      if(r.error) throw r.error;
    }
  }

  async function load(){
    const [tr,ca,go] = await Promise.all([
      client.from('transactions').select('*').order('occurred_on',{ascending:false}),
      client.from('categories').select('*').order('name'),
      client.from('savings_goals').select('*')
    ]);
    if(tr.error) throw tr.error;if(ca.error) throw ca.error;if(go.error) throw go.error;
    transactions = tr.data || [];categories = ca.data || [];
    goals = {debt:100000,laser:0};
    (go.data||[]).forEach(g=>{goals[g.key]=Number(g.initial_amount||0);});
    render();
  }

  function render(){
    const real = transactions.filter(x=>!isAdj(x));
    const income = real.filter(x=>x.type==='income').reduce((s,x)=>s+Number(x.amount),0);
    const expense = real.filter(x=>x.type==='expense').reduce((s,x)=>s+Number(x.amount),0);
    const adj = transactions.filter(isAdj).reduce((s,x)=>s+(x.type==='income'?1:-1)*Number(x.amount),0);
    hasAdj = transactions.some(isAdj);
    const debtAdds = transactions.filter(x=>x.goal_key==='debt'&&(x.type==='saving'||x.type==='saving_return')).reduce((s,x)=>s+(x.type==='saving'?1:-1)*Number(x.amount),0);
    const laserAdds = transactions.filter(x=>x.goal_key==='laser'&&(x.type==='saving'||x.type==='saving_return')).reduce((s,x)=>s+(x.type==='saving'?1:-1)*Number(x.amount),0);
    const debt = Number(goals.debt||0) + debtAdds;
    const laser = Number(goals.laser||0) + laserAdds;
    currentFree = income-expense+adj-debtAdds-laserAdds;
    $('free-balance').textContent=money(currentFree);
    $('set-balance').textContent=hasAdj?'Сверить остаток':'Указать, сколько денег сейчас';
    $('total-income').textContent=money(income);$('total-expenses').textContent=money(expense);
    $('debt-saved').textContent=money(debt);$('debt-progress').style.width=Math.min(100,debt/300000*100)+'%';
    $('debt-caption').textContent=`Осталось ${money(Math.max(0,300000-debt))} до 1 мая 2027`;
    $('laser-saved').textContent=money(laser);
    $('laser-progress').style.width='0%';

    const ft=$('filter-type').value, fp=$('filter-person').value;
    const visible=transactions.filter(x=>(ft==='all'||x.type===ft)&&(fp==='all'||(fp==='me'?x.person==='user':x.person===fp)));
    $('transactions').innerHTML=visible.length?visible.map(x=>{
      const category=isAdj(x)?x.note:categories.find(c=>String(c.id)===String(x.category_id))?.name ||
        (x.type==='saving' || x.type==='saving_return'?(x.goal_key==='debt'?'Погашение долга':'Лазер'):'Без категории');
      const sign=x.type==='expense'?'−':x.type==='saving'?'↗':'+';
      return `<div class="entry tappable" data-tx="${esc(x.id)}"><div>${esc(category)}<small>${[esc(fmtDate(x.occurred_on)),isAdj(x)?'':(x.person==='partner'?'Саша':'Матвей'),x.note&&!isAdj(x)?esc(x.note):''].filter(Boolean).join(' · ')}</small></div><div class="amount ${esc(x.type)}">${sign}${money(x.amount)}</div></div>`;
    }).join(''):'<p class="muted">Операций пока нет.</p>';

    $('categories').innerHTML=categories.map(c=>`<div class="entry"><span>${esc(c.name)}<small>${c.type==='income'?'Доход':'Расход'}</small></span><button class="secondary" type="button" data-delete-category="${esc(c.id)}">Удалить</button></div>`).join('');
    $('transaction-category').innerHTML=categories.filter(c=>c.type===type).map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    renderBudget();
  }

  const monthName = m => { const [y,mm]=m.split('-').map(Number); const n=new Date(y,mm-1,1).toLocaleDateString('ru-RU',{month:'long'}); return n[0].toUpperCase()+n.slice(1)+' '+y; };
  const shiftMonth = (m,d) => { const [y,mm]=m.split('-').map(Number); const dt=new Date(y,mm-1+d,1); return dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0'); };

  function renderBudget(){
    $('budget-month').textContent=monthName(budgetMonth);
    const plan=budgets[budgetMonth]||{};
    const exp=transactions.filter(x=>x.type==='expense'&&!isAdj(x)&&String(x.occurred_on||'').slice(0,7)===budgetMonth);
    const spentBy={};
    exp.forEach(x=>{const k=x.category_id==null?'none':String(x.category_id);spentBy[k]=(spentBy[k]||0)+Number(x.amount);});
    const rows=categories.filter(c=>c.type==='expense').map(c=>({name:c.name,limit:Number(plan[c.id]||0),spent:spentBy[String(c.id)]||0}));
    if(spentBy.none)rows.push({name:'Без категории',limit:0,spent:spentBy.none});
    const totalLimit=rows.reduce((s,r)=>s+r.limit,0), totalSpent=exp.reduce((s,x)=>s+Number(x.amount),0);
    $('budget-total').textContent=`Выделено ${money(totalLimit)} — потрачено ${money(totalSpent)}`;
    $('budget-hint').classList.toggle('hidden',totalLimit>0);
    $('budget-list').innerHTML=rows.map(r=>{
      const pct=r.limit>0?r.spent/r.limit*100:0;
      const cls=!r.limit?'nolimit':pct>100?'over':pct>=85?'warn':'ok';
      const status=!r.limit?'без лимита':r.spent>r.limit?'перерасход '+money(r.spent-r.limit):'осталось '+money(r.limit-r.spent);
      return `<div class="budget-row ${cls}"><div class="budget-head"><span>${esc(r.name)}</span><b>${status}</b></div><div class="progress"><span style="width:${Math.min(100,pct)}%"></span></div><small>Выделено ${r.limit?money(r.limit):'—'} — потрачено ${money(r.spent)}</small></div>`;
    }).join('');
  }

  function openBudget(){
    let plan=budgets[budgetMonth];
    if(!plan){const prev=Object.keys(budgets).filter(k=>k<budgetMonth).sort().pop();plan=prev?budgets[prev]:{};}
    $('budget-title').textContent='Лимиты: '+monthName(budgetMonth);
    $('budget-fields').innerHTML=categories.filter(c=>c.type==='expense').map(c=>`<label>${esc(c.name)}<input type="number" inputmode="decimal" min="0" step="1" data-cat="${esc(c.id)}" value="${plan[c.id]||''}" placeholder="0"></label>`).join('');
    say('budget-error','');$('budget-dialog').showModal();
  }
  $('budget-prev').onclick=()=>{budgetMonth=shiftMonth(budgetMonth,-1);renderBudget();};
  $('budget-next').onclick=()=>{budgetMonth=shiftMonth(budgetMonth,1);renderBudget();};
  $('edit-budget').onclick=openBudget;
  $('cancel-budget').onclick=()=>$('budget-dialog').close();
  $('budget-form').addEventListener('submit',async e=>{
    e.preventDefault();
    const plan={};
    document.querySelectorAll('#budget-fields input').forEach(i=>{const v=Number(i.value);if(v>0)plan[i.dataset.cat]=v;});
    const fresh=await client.auth.getUser();
    const all={...(fresh.data.user?.user_metadata?.budgets||{}),[budgetMonth]:plan};
    const r=await client.auth.updateUser({data:{budgets:all}});
    if(r.error)return say('budget-error',r.error.message);
    user=r.data.user;budgets=all;$('budget-dialog').close();renderBudget();toast('Лимиты сохранены');
  });

  function openTransaction(nextType){
    editing=null;$('delete-transaction').classList.add('hidden');
    type=nextType;$('transaction-type').value=type;
    $('dialog-title').textContent=type==='balance'?'Сколько денег сейчас':type==='income'?'Новый доход':type==='expense'?'Новый расход':'Пополнение накоплений';
    $('category-field').classList.toggle('hidden',type==='saving'||type==='balance');
    $('person-field').classList.toggle('hidden',type==='balance');
    $('person-label').textContent=type==='income'?'Кто внёс':type==='expense'?'Кто потратил':'Кто положил';
    $('note-field').classList.toggle('hidden',type==='balance');
    $('amount-label').textContent=type==='balance'?'Сколько денег у вас сейчас, ₽':'Сумма, ₽';
    $('goal-field').classList.toggle('hidden',type!=='saving');
    $('transaction-date').value=today();
    try{$('transaction-person').value=localStorage.getItem('who')||'me';}catch(_){}
    $('transaction-amount').value='';$('transaction-note').value='';say('dialog-error',type==='balance'?'Приложение запишет разницу с текущим балансом как корректировку.':'');
    render();$('transaction-dialog').showModal();
  }

  function openEdit(id){
    const tx=transactions.find(x=>String(x.id)===String(id));
    if(!tx)return;
    if(tx.type==='saving_return')return toast('Эту операцию здесь изменить нельзя');
    const adjE=isAdj(tx);
    openTransaction(tx.type);
    editing=tx;
    $('dialog-title').textContent=adjE?'Корректировка остатка':tx.type==='income'?'Изменить доход':tx.type==='expense'?'Изменить расход':'Изменить накопление';
    $('transaction-amount').value=tx.amount;
    $('transaction-date').value=String(tx.occurred_on||'').slice(0,10)||today();
    $('transaction-person').value=tx.person==='partner'?'partner':'me';
    $('transaction-note').value=adjE?'':(tx.note||'');
    if(tx.type==='saving')$('transaction-goal').value=tx.goal_key||'debt';
    else{
      const sel=$('transaction-category'),cv=tx.category_id==null?'':String(tx.category_id);
      if(![...sel.options].some(o=>o.value===cv))sel.insertAdjacentHTML('afterbegin','<option value="">Без категории</option>');
      sel.value=cv;
    }
    if(adjE)['category-field','person-field','note-field'].forEach(f=>$(f).classList.add('hidden'));
    say('dialog-error','');
    const del=$('delete-transaction');del.classList.remove('hidden','confirm');del.textContent='Удалить операцию';
  }
  $('transactions').addEventListener('click',e=>{const row=e.target.closest('[data-tx]');if(row)openEdit(row.dataset.tx);});
  $('delete-transaction').onclick=async()=>{
    const btn=$('delete-transaction');
    if(!btn.classList.contains('confirm')){btn.classList.add('confirm');btn.textContent='Точно удалить? Нажми ещё раз';return;}
    if(!editing||busy)return;
    busy=true;
    const r=await client.from('transactions').delete().eq('id',editing.id).select();
    busy=false;
    if(r.error)return say('dialog-error',r.error.message);
    if(!r.data?.length)return say('dialog-error','Не удалось удалить: у базы нет прав на удаление.');
    $('transaction-dialog').close();editing=null;await load();toast('Операция удалена');
  };

  $('login-form').addEventListener('submit',async e=>{
    e.preventDefault();
    if(!client)return say('login-message','Проверь config.js: не указан ключ Supabase.');
    say('login-message','Входим…');
    const r=await client.auth.signInWithPassword({email:$('login-email').value,password:$('login-password').value});
    if(r.error)return say('login-message',r.error.message);
    await start();
  });
  $('show-signup').onclick=()=>$('signup-dialog').showModal();
  $('cancel-signup').onclick=()=>$('signup-dialog').close();
  $('signup-form').addEventListener('submit',async e=>{
    e.preventDefault();
    const r=await client.auth.signUp({email:$('signup-email').value,password:$('signup-password').value});
    say('signup-message',r.error?.message || 'Аккаунт создан. Если требуется подтверждение, проверь почту.');
    if(!r.error&&r.data.session){$('signup-dialog').close();await start();}
  });
  $('logout').onclick=async()=>{await client.auth.signOut();user=null;showApp(false);};
  $('add-income').onclick=()=>openTransaction('income');
  $('add-expense').onclick=()=>openTransaction('expense');
  $('add-saving').onclick=()=>openTransaction('saving');
  $('cancel-dialog').onclick=()=>$('transaction-dialog').close();
  $('transaction-person').onchange=e=>{try{localStorage.setItem('who',e.target.value);}catch(_){}};

  async function saveBalance(target){
    if(!Number.isFinite(target))return say('dialog-error','Введи сумму цифрами.');
    const diff=Math.round((target-currentFree)*100)/100;
    if(diff===0){$('transaction-dialog').close();return toast('Остаток уже совпадает');}
    const r=await client.from('transactions').insert({
      user_id:user.id,type:diff>0?'income':'expense',amount:Math.abs(diff),
      occurred_on:$('transaction-date').value,person:'user',
      note:hasAdj?ADJUST:OPENING,category_id:null,goal_key:null
    });
    if(r.error)return say('dialog-error',r.error.message);
    $('transaction-dialog').close();await load();toast('Остаток обновлён');
  }
  $('set-balance').onclick=()=>openTransaction('balance');
  $('transaction-form').addEventListener('submit',e=>{
    e.preventDefault();
    if(busy)return;
    busy=true;
    saveTransaction().catch(err=>say('dialog-error',err.message)).finally(()=>{busy=false;});
  });
  async function saveTransaction(){
    const amount=Number($('transaction-amount').value);
    const kind=$('transaction-type').value;
    if(kind==='balance')return saveBalance(amount);
    if(!(amount>0))return say('dialog-error','Укажи сумму больше нуля.');
    const row={
      user_id:user.id,type:kind,amount,
      occurred_on:$('transaction-date').value,
      person:$('transaction-person').value==='me'?'user':'partner',
      note:$('transaction-note').value.trim()||null,
      category_id:kind==='saving'?null:($('transaction-category').value||null),
      goal_key:kind==='saving'?$ ('transaction-goal').value:null
    };
    if(editing&&isAdj(editing)){row.note=editing.note;row.category_id=null;row.person=editing.person;}
    const wasEdit=!!editing;
    let r;
    if(wasEdit){
      const {user_id,...upd}=row;
      r=await client.from('transactions').update(upd).eq('id',editing.id).select();
      if(!r.error&&!r.data?.length)return say('dialog-error','Не удалось сохранить: у базы нет прав на изменение.');
    }else r=await client.from('transactions').insert(row);
    if(r.error)return say('dialog-error',r.error.message);
    $('transaction-dialog').close();editing=null;await load();toast(wasEdit?'Изменения сохранены':'Операция сохранена');
  }

  $('category-form').addEventListener('submit',async e=>{
    e.preventDefault();
    const r=await client.from('categories').insert({user_id:user.id,name:$('category-name').value.trim(),type:$('category-type').value});
    if(r.error)return toast(r.error.message);
    $('category-name').value='';await load();
  });
  $('categories').addEventListener('click',async e=>{
    const id=e.target.dataset.deleteCategory;if(!id)return;
    if(!confirm('Удалить категорию?'))return;
    const r=await client.from('categories').delete().eq('id',id);
    if(r.error)return toast(r.error.message);await load();
  });
  $('filter-type').onchange=render;$('filter-person').onchange=render;

  async function start(){
    if(!client)return showApp(false);
    const result=await client.auth.getUser();user=result.data.user;budgets=user?.user_metadata?.budgets||{};
    if(!user)return showApp(false);
    try{await seedDefaults();await load();showApp(true);}
    catch(err){showApp(false);say('login-message','Ошибка загрузки: '+err.message);}
  }

  function setView(v){
    currentView=v;
    ['home','budget','history','categories'].forEach(n=>$('view-'+n).classList.toggle('hidden',n!==v));
    document.querySelectorAll('#tabbar button').forEach(b=>b.classList.toggle('active',b.dataset.view===v));
    $('back-home').classList.toggle('hidden',v==='home');
    window.scrollTo(0,0);
  }
  document.querySelectorAll('#tabbar button').forEach(b=>{b.onclick=()=>setView(currentView===b.dataset.view?'home':b.dataset.view);});
  $('back-home').onclick=()=>setView('home');

  if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
  if(client)client.auth.getSession().then(({data})=>{if(data.session)start();});
})();

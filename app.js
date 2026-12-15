(() => {
  const cfg = window.APP_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const money = (n) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(n || 0)) + ' ₽';
  const today = () => new Date().toLocaleDateString('en-CA');
  let db, user, categories = [], transactions = [], goals = [];
  let activeType = 'expense';

  function toast(message) {
    $('toast').textContent = message;
    $('toast').classList.add('show');
    setTimeout(() => $('toast').classList.remove('show'), 2600);
  }
  function showMessage(id, message) { $(id).textContent = message || ''; }
  function setLoggedIn(value) {
    $('login-screen').classList.toggle('hidden', value);
    $('app-screen').classList.toggle('hidden', !value);
  }
  function clientReady() {
    if (!window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY || cfg.SUPABASE_ANON_KEY.includes('ВСТАВЬТЕ')) {
      showMessage('login-message', 'Сначала заполните URL и публичный ключ в файле config.js.');
      return false;
    }
    db = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    return true;
  }
  async function loadAll() {
    const [catRes, txRes, goalRes] = await Promise.all([
      db.from('categories').select('*').order('name'),
      db.from('transactions').select('*').order('occurred_on', { ascending: false }).order('created_at', { ascending: false }).limit(500),
      db.from('savings_goals').select('*').order('created_at')
    ]);
    for (const r of [catRes, txRes, goalRes]) if (r.error) throw r.error;
    categories = catRes.data || []; transactions = txRes.data || []; goals = goalRes.data || [];
    render();
  }
  async function ensureDefaults() {
    const { data, error } = await db.from('categories').select('id').limit(1);
    if (error) throw error;
    if (!data.length) {
      const defaults = [
        ['Продукты','expense'],['Жильё','expense'],['Кредит','expense'],['Топливо','expense'],
        ['Интернет и связь','expense'],['Красота и уход','expense'],['Автомобиль','expense'],['Прочее','expense'],
        ['Зарплата','income'],['Прочий доход','income']
      ].map(([name,type]) => ({name,type}));
      const ins = await db.from('categories').insert(defaults);
      if (ins.error) throw ins.error;
    }
    const { data: gs, error: ge } = await db.from('savings_goals').select('id').limit(1);
    if (ge) throw ge;
    if (!gs.length) {
      const ins = await db.from('savings_goals').insert([
        { key:'debt', name:'Погашение долга', target_amount:300000, initial_amount:100000, deadline:'2027-05-01' },
        { key:'laser', name:'Лазерная процедура', target_amount:8000, initial_amount:0, deadline:null }
      ]);
      if (ins.error) throw ins.error;
    }
  }
  function render() {
    const income = transactions.filter(t => t.type === 'income').reduce((s,t)=>s+Number(t.amount),0);
    const expense = transactions.filter(t => t.type === 'expense').reduce((s,t)=>s+Number(t.amount),0);
    const savedOut = transactions.filter(t => t.type === 'saving').reduce((s,t)=>s+Number(t.amount),0);
    const savedIn = transactions.filter(t => t.type === 'saving_return').reduce((s,t)=>s+Number(t.amount),0);
    const debt = goals.find(g=>g.key==='debt');
    const laser = goals.find(g=>g.key==='laser');
    const debtSaved = Number(debt?.initial_amount || 0) + transactions.filter(t=>t.goal_key==='debt' && t.type==='saving').reduce((s,t)=>s+Number(t.amount),0) - transactions.filter(t=>t.goal_key==='debt' && t.type==='saving_return').reduce((s,t)=>s+Number(t.amount),0);
    const laserSaved = Number(laser?.initial_amount || 0) + transactions.filter(t=>t.goal_key==='laser' && t.type==='saving').reduce((s,t)=>s+Number(t.amount),0) - transactions.filter(t=>t.goal_key==='laser' && t.type==='saving_return').reduce((s,t)=>s+Number(t.amount),0);
    $('total-income').textContent = money(income);
    $('total-expenses').textContent = money(expense);
    $('free-balance').textContent = money(income - expense - savedOut + savedIn);
    $('debt-saved').textContent = money(debtSaved);
    $('laser-saved').textContent = money(laserSaved);
    $('debt-progress').style.width = Math.min(100, Math.max(0, debtSaved / 300000 * 100)) + '%';
    $('laser-progress').style.width = Math.min(100, Math.max(0, laserSaved / 8000 * 100)) + '%';
    $('debt-caption').textContent = `${money(300000-debtSaved)} осталось до цели · срок 1 мая 2027`;
    renderCategories(); renderTransactions();
  }
  function renderCategories() {
    const options = categories.filter(c=>c.type === (activeType === 'income' ? 'income' : 'expense'));
    $('transaction-category').innerHTML = options.map(c=>`<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
    $('categories').innerHTML = categories.map(c=>`<span class="category-chip">${escapeHtml(c.name)} · ${c.type==='income'?'доход':'расход'} <button type="button" data-delete-category="${c.id}" aria-label="Удалить категорию">×</button></span>`).join('') || '<span class="muted">Категорий пока нет</span>';
  }
  function renderTransactions() {
    const type = $('filter-type').value, person = $('filter-person').value;
    const list = transactions.filter(t => (type==='all' || t.type===type || (type==='saving' && t.type==='saving_return')) && (person==='all' || t.person===person));
    $('transactions').innerHTML = list.length ? list.map(t=>{
      const cat = categories.find(c=>c.id===t.category_id);
      const sign = t.type==='income' || t.type==='saving_return' ? '+' : '−';
      const label = t.type==='saving' ? `В накопления: ${t.goal_key==='debt'?'Погашение долга':'Лазерная процедура'}` : t.type==='saving_return' ? 'Возврат из накоплений' : (cat?.name || (t.type==='income'?'Доход':'Расход'));
      const personLabel = t.person==='partner'?'Партнёр':'Я';
      return `<div class="transaction"><div class="tx-main"><div class="tx-title">${escapeHtml(label)}</div><div class="tx-meta">${formatDate(t.occurred_on)} · ${personLabel}${t.note?' · '+escapeHtml(t.note):''}</div></div><div class="tx-right"><div class="tx-amount ${t.type}">${sign}${money(t.amount)}</div><button class="delete-tx" type="button" data-delete-tx="${t.id}">Удалить</button></div></div>`;
    }).join('') : '<p class="empty">Операций по выбранным фильтрам нет.</p>';
  }
  function formatDate(s) { if (!s) return ''; const [y,m,d]=s.split('-'); return `${d}.${m}.${y}`; }
  function escapeHtml(s) { return String(s ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function openTransaction(type) {
    activeType = type;
    $('transaction-type').value = type;
    $('dialog-title').textContent = type==='income'?'Добавить доход':type==='expense'?'Добавить расход':'Перевести в накопления';
    $('category-field').classList.toggle('hidden', type==='saving');
    $('transaction-date').value = today();
    $('transaction-amount').value = '';
    $('transaction-note').value = '';
    showMessage('dialog-error','');
    if (type==='saving') {
      $('transaction-category').innerHTML = '<option value="debt">Погашение долга</option><option value="laser">Лазерная процедура</option>';
      $('transaction-category').value = 'debt';
    } else renderCategories();
    $('transaction-dialog').showModal();
  }
  async function saveTransaction(e) {
    e.preventDefault();
    const type = $('transaction-type').value, amount = Number($('transaction-amount').value);
    if (!Number.isFinite(amount) || amount<=0) return showMessage('dialog-error','Укажите сумму больше нуля.');
    const categoryValue = $('transaction-category').value;
    const payload = {
      type, amount, occurred_on:$('transaction-date').value, person:$('transaction-person').value,
      note:$('transaction-note').value.trim() || null,
      category_id:type==='saving'?null:categoryValue,
      goal_key:type==='saving'?categoryValue:null,
      user_id:user.id
    };
    const {error} = await db.from('transactions').insert(payload);
    if (error) return showMessage('dialog-error', error.message);
    $('transaction-dialog').close(); await loadAll(); toast('Операция сохранена');
  }
  async function addCategory(e) {
    e.preventDefault();
    const name=$('category-name').value.trim(), type=$('category-type').value;
    if (!name) return;
    const {error}=await db.from('categories').insert({name,type});
    if(error) return toast(error.message);
    $('category-name').value=''; await loadAll(); toast('Категория добавлена');
  }
  async function deleteCategory(id) {
    if(!confirm('Удалить категорию? Старые операции сохранятся.')) return;
    const {error}=await db.from('categories').delete().eq('id',id);
    if(error) return toast(error.message);
    await loadAll(); toast('Категория удалена');
  }
  async function deleteTransaction(id) {
    if(!confirm('Удалить эту операцию?')) return;
    const {error}=await db.from('transactions').delete().eq('id',id);
    if(error) return toast(error.message);
    await loadAll(); toast('Операция удалена');
  }
  async function boot() {
    if (!clientReady()) return;
    const {data:{session}}=await db.auth.getSession();
    if(session) { user=session.user; await enterApp(); }
    db.auth.onAuthStateChange(async (_event, session)=> {
      if(session && !user) { user=session.user; try { await enterApp(); } catch(e) { toast(e.message); } }
      if(!session) { user=null; setLoggedIn(false); }
    });
  }
  async function enterApp() {
    setLoggedIn(true);
    try { await ensureDefaults(); await loadAll(); }
    catch(e) { toast('Ошибка загрузки: '+e.message); }
  }
  $('login-form').addEventListener('submit', async e=>{
    e.preventDefault(); if(!db && !clientReady()) return;
    showMessage('login-message','Входим…');
    const {error}=await db.auth.signInWithPassword({email:$('login-email').value.trim(),password:$('login-password').value});
    showMessage('login-message',error?error.message:'');
    if(!error) { user=(await db.auth.getUser()).data.user; await enterApp(); }
  });
  $('show-signup').addEventListener('click',()=>$('signup-dialog').showModal());
  $('signup-form').addEventListener('submit',async e=>{
    e.preventDefault(); if(!db && !clientReady()) return;
    const {data,error}=await db.auth.signUp({email:$('signup-email').value.trim(),password:$('signup-password').value});
    showMessage('signup-message',error?error.message:'Аккаунт создан. Если включено подтверждение почты, подтвердите письмо, затем войдите.');
    if(!error && data.session){$('signup-dialog').close();user=data.user;await enterApp();}
  });
  $('logout').addEventListener('click',async()=>{await db.auth.signOut();user=null;setLoggedIn(false);});
  $('add-income').addEventListener('click',()=>openTransaction('income'));
  $('add-expense').addEventListener('click',()=>openTransaction('expense'));
  $('add-saving').addEventListener('click',()=>openTransaction('saving'));
  $('transaction-form').addEventListener('submit',saveTransaction);
  $('category-form').addEventListener('submit',addCategory);
  $('filter-type').addEventListener('change',renderTransactions);
  $('filter-person').addEventListener('change',renderTransactions);
  $('refresh').addEventListener('click',async()=>{try{await loadAll();toast('Данные обновлены');}catch(e){toast(e.message);}});
  $('categories').addEventListener('click',e=>{const b=e.target.closest('[data-delete-category]');if(b)deleteCategory(b.dataset.deleteCategory);});
  $('transactions').addEventListener('click',e=>{const b=e.target.closest('[data-delete-tx]');if(b)deleteTransaction(b.dataset.deleteTx);});
  document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>$(b.dataset.close).close()));
  $('transaction-date').value=today();
  boot();
})();
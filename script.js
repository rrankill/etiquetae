/* Etiquetaê — cadastro, persistência local e relatórios */
const DB_NAME='EtiquetaeDB';
/* Persistência nativa: não depende de bibliotecas externas para cadastrar. */
const db=(function(){
  let dbPromise;
  const fallbackKey='etiquetae_products_v1';
  const readFallback=()=>{try{return JSON.parse(localStorage.getItem(fallbackKey)||'[]')}catch(_){return []}};
  const writeFallback=rows=>localStorage.setItem(fallbackKey,JSON.stringify(rows));
  function open(){
    if(!('indexedDB' in window))return Promise.reject(new Error('IndexedDB indisponível'));
    if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
      const req=indexedDB.open(DB_NAME,1);
      req.onupgradeneeded=()=>{const d=req.result;if(!d.objectStoreNames.contains('products'))d.createObjectStore('products',{keyPath:'id'});};
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error||new Error('Falha ao abrir o banco de dados'));
      req.onblocked=()=>reject(new Error('O banco de dados está ocupado. Feche outras abas do Etiquetaê e tente novamente.'));
    });
    return dbPromise;
  }
  async function run(mode,operation){
    const d=await open();
    return await new Promise((resolve,reject)=>{
      const tx=d.transaction('products',mode),store=tx.objectStore('products');
      let result;
      try{result=operation(store,resolve,reject)}catch(err){reject(err);return}
      tx.onerror=()=>reject(tx.error||new Error('Falha ao salvar no navegador'));
      tx.onabort=()=>reject(tx.error||new Error('Operação cancelada'));
      if(result&&typeof result.onsuccess!=='undefined'){
        result.onsuccess=()=>resolve(result.result);
        result.onerror=()=>reject(result.error||new Error('Falha na operação'));
      }
    });
  }
  return {products:{
    async toArray(){
      try{return await run('readonly',s=>s.getAll())}
      catch(_){return readFallback()}
    },
    async add(item){
      try{return await run('readwrite',s=>s.add(item))}
      catch(err){const rows=readFallback();if(rows.some(p=>p.id===item.id))throw err;rows.push(item);writeFallback(rows);return item.id}
    },
    async update(id,changes){
      try{
        const d=await open();
        return await new Promise((resolve,reject)=>{
          const tx=d.transaction('products','readwrite'),s=tx.objectStore('products'),get=s.get(id);
          get.onsuccess=()=>{if(!get.result){resolve(0);return;}s.put({...get.result,...changes});};
          get.onerror=()=>reject(get.error);
          tx.oncomplete=()=>resolve(1);tx.onerror=()=>reject(tx.error);
        });
      }catch(err){const rows=readFallback(),i=rows.findIndex(p=>p.id===id);if(i<0)throw err;rows[i]={...rows[i],...changes};writeFallback(rows);return 1}
    },
    async delete(id){
      try{return await run('readwrite',s=>s.delete(id))}
      catch(_){const rows=readFallback().filter(p=>p.id!==id);writeFallback(rows);return 1}
    },
    async clear(){
      try{return await run('readwrite',s=>s.clear())}
      catch(_){writeFallback([]);return 1}
    }
  }};
})();
const CATEGORIES={
  roupas:{label:'Registrar',icon:'shirt',groups:{
    Masculino:['Moda Masculina'],
    Feminino:['Moda Feminina'],
    Infantil:['Moda Infantil']}},
  calcados:{label:'Calçados',icon:'footprints',groups:{
    Masculino:['Masculino'],Feminino:['Feminino'],Infantil:['Infantil']}},
  casa:{label:'Moda Casa',icon:'house',groups:{
    Decoração:['Decoração'],Mesa:['Mesa'],Banho:['Banho']}}
};
const MALE_SUBCATEGORIES=['Moda Praia','Cueca','Calça','Camisas Sociais','Básico','Adulto','Body Work','Acessórios'];
const INFANT_SUBCATEGORIES=['Menino','Menina','Moda Praia','Conjunto','Calça','Básico','Acessórios'];
const SHOE_SUBCATEGORIES=['Masculino','Feminino','Infantil'];
const HOME_SUBCATEGORIES=['Decoração','Mesa','Banho'];
const SIZE={
  'Masculino':[['PP','001'],['P','002'],['M','003'],['G','004'],['GG','005'],['XG','006'],['XXG','007']],
  'Feminino':[['PP','001'],['P','002'],['M','003'],['G','004'],['GG','005']],
  'Cueca':[['P','001'],['M','002'],['G','003'],['GG','004']],
  'Camisas':[['1','001'],['2','002'],['3','003'],['4','004'],['5','005'],['6','006'],['7','007']],
  'Calças masculinas':['36','38','40','42','44','46','48','50'].map((x,i)=>[x,String(i+1).padStart(3,'0')]),
  'Calças femininas':['34','36','38','40','42','44','46','48'].map((x,i)=>[x,String(i+1).padStart(3,'0')]),
  'Infantil':['RN','P','M','G','1','2','3','4','6','8','10','12','14'].map((x,i)=>[x,String(i+1).padStart(3,'0')]),
  'Calçados masculinos':Array.from({length:10},(_,i)=>[String(i+37),String(i+1).padStart(3,'0')]),
  'Calçados femininos':Array.from({length:10},(_,i)=>[String(i+33),String(i+1).padStart(3,'0')]),
  'Calçados infantis':Array.from({length:17},(_,i)=>[String(i+20),String(i+1).padStart(3,'0')])
};
const FEMALE_SUBCATEGORIES=['Moda Íntima','Moda Praia','Blusa','Calça','Vestido','Saia','Shorts','Conjunto','Casaco','Body Work','Acessórios','Básico','Adulto'];
let products=[],state={page:'inicio',category:'roupas',group:'Masculino',subcategory:'Cueca',search:'',editing:null};
const $=s=>document.querySelector(s), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const LOGIN_KEY='etiquetae_authenticated_v2';
const ACCOUNTS_KEY='etiquetae_accounts_v1';
const THEME_KEY='etiquetae_theme_v1';
const PROFILE_KEY='etiquetae_employee_profile_v1';
const PASSWORD_ITERATIONS=150000;
let authMode='login';
let isAuthenticated=false;
let appReady=false;
function setTheme(theme,persist=true){
 const isDark=theme==='dark';
 document.documentElement.dataset.theme=isDark?'dark':'light';
 const button=$('#themeToggle');
 if(button){
  button.setAttribute('aria-label',isDark?'Ativar tema claro':'Ativar tema escuro');
  button.title=isDark?'Ativar tema claro':'Ativar tema escuro';
 }
 document.querySelectorAll('[data-theme-choice]').forEach(option=>{
  const selected=option.dataset.themeChoice===(isDark?'dark':'light');
  option.classList.toggle('selected',selected);
  option.setAttribute('aria-pressed',String(selected));
 });
 document.querySelectorAll('.theme-menu-option').forEach(option=>{
  const selected=option.dataset.themeChoice===(isDark?'dark':'light');
  option.classList.toggle('selected',selected);
  option.setAttribute('aria-pressed',String(selected));
 });
 if(persist){
  try{localStorage.setItem(THEME_KEY,isDark?'dark':'light')}
  catch(err){console.warn('Não foi possível salvar a preferência de tema:',err)}
 }
}
function toggleThemeMenu(forceOpen){
 const menu=$('#themeMenu');
 const trigger=$('#themeMenuToggle');
 if(!menu||!trigger)return;
 const shouldOpen=typeof forceOpen==='boolean'?forceOpen:menu.hidden;
 menu.hidden=!shouldOpen;
 trigger.setAttribute('aria-expanded',String(shouldOpen));
}
try{setTheme(localStorage.getItem(THEME_KEY)==='dark'?'dark':'light',false)}
catch(err){console.warn('Não foi possível carregar a preferência de tema:',err);setTheme('light',false)}
const total=arr=>arr.reduce((n,p)=>n+Number(p.quantity||0),0);
const catLabel=k=>CATEGORIES[k]?.label||k;
const toast=(msg,error=false)=>{const t=$('#toast');t.textContent=msg;t.className=error?'show error':'show';clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.className='',2800)};
const icon=(name)=>`<i data-lucide="${name}"></i>`;
function refreshIcons(){if(window.lucide)lucide.createIcons();}
function setAuthenticated(value){
 isAuthenticated=value;
 $('#loginScreen').hidden=true;
 $('#introScreen').hidden=value;
 document.querySelector('.mobile-top').hidden=!value;
 document.querySelector('.shell').hidden=!value;
 if(!value)closeAccountPanel();
}
function setAuthMode(mode){
 authMode=mode;
 const registering=mode==='register';
 $('#authEyebrow').textContent=registering?'NOVA CONTA':'BEM-VINDO(A) DE VOLTA';
 $('#loginTitle').textContent=registering?'Crie seu usuário':'Acesse seus registros';
 $('#authIntro').textContent=registering?'Cadastre seu e-mail e crie uma senha para acessar a página.':'Entre com seus dados para continuar organizando seus produtos.';
 $('#loginPassword').autocomplete=registering?'new-password':'current-password';
 $('#confirmPasswordField').hidden=!registering;
 $('#confirmPassword').disabled=!registering;
 $('#confirmPassword').required=registering;
 $('#authSubmit').textContent=registering?'Criar usuário':'Entrar';
 $('#authSwitch').textContent=registering?'Já tenho um usuário':'Criar novo usuário';
 $('#authError').hidden=true;
 $('#authError').textContent='';
}
function getAccounts(){
 const raw=localStorage.getItem(ACCOUNTS_KEY);
 if(!raw)return [];
 const accounts=JSON.parse(raw);
 if(!Array.isArray(accounts))throw new Error('Os dados das contas estão inválidos neste navegador.');
 return accounts;
}
async function passwordHash(password,salt){
 if(!window.crypto?.subtle||!window.crypto?.getRandomValues)throw new Error('Este navegador não oferece armazenamento seguro de senha. Abra o site em uma conexão HTTPS atualizada.');
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
 const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:PASSWORD_ITERATIONS},key,256);
 return Array.from(new Uint8Array(bits),byte=>byte.toString(16).padStart(2,'0')).join('');
}
function bytesToHex(bytes){return Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('')}
function hexToBytes(hex){
 if(typeof hex!=='string'||!/^(?:[0-9a-f]{2})+$/i.test(hex))throw new Error('Os dados da conta estão inválidos neste navegador.');
 return Uint8Array.from(hex.match(/.{2}/g),byte=>parseInt(byte,16));
}
function showAuthError(message){
 const error=$('#authError');
 error.textContent=message;
 error.hidden=false;
}
function startAuthenticatedSession(){
 localStorage.setItem(LOGIN_KEY,'true');
 setAuthenticated(true);
 render();
}
async function load(){products=await db.products.toArray();}
function allGroups(){return [...Object.entries(CATEGORIES).flatMap(([cat,c])=>Object.entries(c.groups).flatMap(([group,subs])=>subs.map(sub=>({cat,group,sub})))), ...MALE_SUBCATEGORIES.map(sub=>({cat:'roupas',group:'Masculino',sub})), ...FEMALE_SUBCATEGORIES.map(sub=>({cat:'roupas',group:'Feminino',sub})), ...INFANT_SUBCATEGORIES.map(sub=>({cat:'roupas',group:'Infantil',sub})), ...SHOE_SUBCATEGORIES.map(sub=>({cat:'calcados',group:sub,sub:`Calçados ${sub}`})), ...HOME_SUBCATEGORIES.map(sub=>({cat:'casa',group:'Geral',sub})),{cat:'roupas',group:'Registro direto',sub:'Registro direto'}];}
function sizeOptions(cat,group,sub){
  if(cat==='roupas'&&group==='Registro direto')return SIZE.Masculino;
  if(cat==='calcados')return SIZE[group==='Masculino'?'Calçados masculinos':group==='Feminino'?'Calçados femininos':'Calçados infantis'];
  if(cat==='roupas'&&group==='Infantil')return SIZE.Infantil;
  if(sub==='Cueca')return SIZE.Cueca;
  if(sub==='Camisas Sociais')return SIZE.Camisas;
  if(sub.toLowerCase().includes('calça'))return SIZE[group==='Masculino'?'Calças masculinas':'Calças femininas'];
  if(group==='Masculino'||group==='Feminino')return SIZE[group];
  return null;
}
function formSizeOptions(){
  const selected=state.editing?products.find(p=>String(p.id)===String(state.editing)):null;
  if(state.group==='Registro direto'&&selected&&!selected.size)return null;
  const directSubcategory=$('#directSubcategory')?.value.trim();
  if(state.category==='calcados'&&directSubcategory)return null;
  return sizeOptions(state.category,state.group,state.subcategory);
}
function usesSize(cat,group,sub){return !!sizeOptions(cat,group,sub);}
function codeInfo(cat,group,sub,base,size,sizes=sizeOptions(cat,group,sub)){
  if(sizes){const found=sizes.find(x=>x[0]===size);if(!found)return {error:'Selecione um tamanho válido.'};if(!/^\d{8}$/.test(base))return {error:'O código-base deve ter exatamente 8 dígitos.'};return {baseCode:base,size, sizeId:found[1],fullCode:base+found[1]};}
  if(!/^\d{12}$/.test(base))return {error:'O código deve ter exatamente 12 dígitos.'};
  return {baseCode:base,size:'',sizeId:'',fullCode:base};
}
function head(title,subtitle,crumb='ETIQUETAÊ'){return `<header class="page-head"><div><div class="eyebrow">${crumb}</div><h1>${title}</h1><p class="sub">${subtitle}</p></div></header>`;}
function directRegistrationCard(featured=false){return `<a class="group-card${featured?' direct-registration-card':''}" href="#cadastro/roupas/Registro%20direto/Registro%20direto"><span class="group-icon">${icon('scan-line')}</span><span class="group-card-copy">${featured?'<span class="direct-action-label">ATALHO DE CADASTRO</span>':''}<strong>Registro direto</strong><small>${featured?'Scanner, tamanhos e quantidades em um só lugar.':'8 dígitos · tamanhos · scanner'}</small></span>${featured?`<span class="direct-action-cta">Acessar cadastro ${icon('arrow-up-right')}</span>`:`<span class="card-arrow">${icon('arrow-up-right')}</span>`}</a>`;}
function dashboard(){
 const units=total(products);
 const lowStock=products.filter(p=>Number(p.quantity||0)<=2).sort((a,b)=>Number(a.quantity||0)-Number(b.quantity||0));
 const todayStart=new Date();
 todayStart.setHours(0,0,0,0);
 const movementsToday=products.filter(p=>Number(p.updatedAt||p.createdAt||0)>=todayStart.getTime()).length;
 const lowStockRows=lowStock.slice(0,5).map(p=>{
  const name=[esc(p.subcategory),esc(p.group),p.size?`tamanho ${esc(p.size)}`:''].filter(Boolean).join(' · ');
  return `<li><span>${name||esc(p.fullCode)}</span><strong>${Number(p.quantity||0).toLocaleString('pt-BR')} ${Number(p.quantity||0)===1?'unidade':'unidades'}</strong></li>`;
 }).join('');
 const recent=[...products].sort((a,b)=>b.createdAt-a.createdAt).slice(0,5);
 return `${head('Início','Resumo do estoque salvo neste dispositivo.')}
 <div class="group-grid dashboard-direct">${directRegistrationCard(true)}</div>
 <section class="inventory-dashboard" aria-label="Resumo do estoque">
  <div class="inventory-dashboard-head"><span>Visão geral</span><small>Atualizado agora</small></div>
  <div class="inventory-metrics">
   <article class="inventory-metric"><span class="inventory-metric-icon">${icon('box')}</span><strong>${products.length.toLocaleString('pt-BR')}</strong><small>Produtos cadastrados</small></article>
   <article class="inventory-metric"><span class="inventory-metric-icon">${icon('boxes')}</span><strong>${units.toLocaleString('pt-BR')}</strong><small>Unidades em estoque</small></article>
   <article class="inventory-metric"><span class="inventory-metric-icon inventory-metric-icon-danger">${icon('triangle-alert')}</span><strong>${lowStock.length.toLocaleString('pt-BR')}</strong><small>Produtos com estoque baixo</small></article>
   <article class="inventory-metric"><span class="inventory-metric-icon">${icon('trending-up')}</span><strong>${movementsToday.toLocaleString('pt-BR')}</strong><small>Movimentações hoje</small></article>
  </div>
  <div class="inventory-attention">
   <h2>Atenção: estoque baixo</h2>
   ${lowStockRows?`<ul>${lowStockRows}</ul>`:'<p>Nenhum produto com estoque baixo.</p>'}
  </div>
 </section>
 <section class="panel"><h2>Últimos cadastros</h2>${tableMarkup(recent,false)}</section>`;
}
function stat(label,value,ico){return `<article class="stat"><div class="stat-top"><span>${label}</span><span class="stat-icon">${icon(ico)}</span></div><strong>${Number(value).toLocaleString('pt-BR')}</strong></article>`;}
function categoryPage(cat){
 const c=CATEGORIES[cat];if(!c)return dashboard();
 const groups=Object.entries(c.groups).map(([g,subs])=>{
  const count=products.filter(p=>p.category===cat&&p.group===g).length;
  const directClothing=cat==='roupas'&&['Masculino','Feminino','Infantil'].includes(g);
  const clothingSubcategory=g==='Masculino'?'Moda Masculina':g==='Feminino'?'Moda Feminina':'Moda Infantil';
  const href=directClothing?`#cadastro/roupas/${encodeURIComponent(g)}/${encodeURIComponent(clothingSubcategory)}`:`#grupo/${cat}/${encodeURIComponent(g)}`;
  const directDescription=directClothing?'Scanner direto · escolha a subcategoria':`${subs.length} subcategorias · ${count} registros`;
  return `<a class="group-card" href="${href}"><span class="group-icon">${icon(g==='Masculino'?'mars':g==='Feminino'?'venus':g==='Infantil'?'baby':g==='Decoração'?'lamp':g==='Mesa'?'utensils':g==='Banho'?'bath':'layers')}</span><span class="group-card-copy"><strong>${g}</strong><small>${directDescription}</small></span><span class="card-arrow">${icon(directClothing?'scan-line':'arrow-up-right')}</span></a>`;
 }).join('');
 const directCard=cat==='roupas'?directRegistrationCard():'';
 const nestedCategories=cat==='roupas'?['calcados','casa']:[];
 const nestedCards=nestedCategories.map(key=>{
  const nested=CATEGORIES[key],count=products.filter(p=>p.category===key).length;
  const directSubcategory=key==='calcados'?'Calçados':'Moda Casa';
  return `<a class="group-card" href="#cadastro/${key}/Geral/${encodeURIComponent(directSubcategory)}"><span class="group-icon">${icon(nested.icon)}</span><span class="group-card-copy"><strong>${nested.label}</strong><small>Scanner direto · escolha a subcategoria</small></span><span class="card-arrow">${icon('scan-line')}</span></a>`;
 }).join('');
 return `${head(c.label,'Selecione um grupo para visualizar as subcategorias e cadastrar produtos.')}<div class="group-grid">${directCard}${groups}${nestedCards}</div>`;
}
function subIcon(sub){
 const s=sub.toLowerCase();
 if(s.includes('calça'))return 'ruler';
 if(s.includes('camisa')||s.includes('cueca')||s.includes('íntima'))return 'shirt';
 if(s.includes('praia'))return 'waves';
 if(s.includes('acess'))return 'watch';
 if(s.includes('básico'))return 'layers';
 if(s.includes('jovem'))return 'zap';
 if(s.includes('adulto'))return 'user-round';
 if(s.includes('body'))return 'briefcase-business';
 if(s.includes('menino'))return 'toy-brick';
 if(s.includes('menina'))return 'flower-2';
 if(s.includes('decoração'))return 'lamp';
 if(s.includes('mesa'))return 'utensils';
 if(s.includes('banho'))return 'bath';
 return 'package';
}
function subIconMarkup(sub){
 if(sub.toLowerCase()==='cueca')return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h14l-1 7-2 2-1 7h-3l-1-7-1 7H7l-1-7-2-2 1-7Z"/><path d="M5 7h14"/></svg>';
 if(sub.toLowerCase()==='moda íntima')return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 4 2 5c1.2-1.1 2.5-2 4-2s2.8.9 4 2l2-5"/><path d="m8 9-5 3v6h18v-6l-5-3"/><path d="M3 16h18M12 7v11"/></svg>';
 if(sub.toLowerCase().includes('calça'))return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h10l2 18-5-3-2-7-2 7-5 3L7 3Z"/><path d="M7 6h10"/></svg>';
 return icon(subIcon(sub));
}
function groupPage(cat,group){
 const subs=CATEGORIES[cat]?.groups[group];if(!subs)return categoryPage(cat);
 return `${head(group,'Escolha uma subcategoria para consultar ou cadastrar produtos.',catLabel(cat).toUpperCase())}<div class="group-grid">${subs.map(sub=>{const count=products.filter(p=>p.category===cat&&p.group===group&&p.subcategory===sub).length;return `<a class="group-card" href="#cadastro/${cat}/${encodeURIComponent(group)}/${encodeURIComponent(sub)}"><span class="group-icon">${subIconMarkup(sub)}</span><span class="group-card-copy"><strong>${sub}</strong><small>${count} registros · ${total(products.filter(p=>p.category===cat&&p.group===group&&p.subcategory===sub))} peças</small></span><span class="card-arrow">${icon('arrow-up-right')}</span></a>`}).join('')}</div>`;
}
function tableMarkup(rows,actions=true){
 if(!rows.length)return '<div class="empty">Nenhum registro encontrado.</div>';
 return `<div class="table-wrap"><table><thead><tr><th>Categoria</th><th>Grupo</th><th>Subcategoria</th><th>Código principal</th><th>Tamanho</th><th>Identificador</th><th>Código completo</th><th>Quantidade</th>${actions?'<th>Ações</th>':''}</tr></thead><tbody>${rows.map(p=>`<tr><td>${catLabel(p.category)}</td><td>${esc(p.group)}</td><td>${esc(p.subcategory)}</td><td class="code">${esc(p.baseCode)}</td><td>${esc(p.size||'—')}</td><td>${esc(p.sizeId||'—')}</td><td class="code">${esc(p.fullCode)}</td><td>${p.quantity}</td>${actions?`<td><button class="icon-btn" data-action="edit" data-id="${p.id}" title="Editar">${icon('pencil')}</button><button class="icon-btn delete" data-action="delete" data-id="${p.id}" title="Excluir">${icon('trash-2')}</button></td>`:''}</tr>`).join('')}</tbody></table></div>`;
}
function productPage(cat,group,sub,isHome=false){
 state.category=cat;state.group=group;state.subcategory=sub;
 const selected=state.editing?products.find(p=>p.id===state.editing):null;
 const directSynthetic=['Moda Masculina','Moda Feminina','Moda Infantil','Calçados','Moda Casa'].includes(sub);
 const matches=products.filter(p=>{
  const inContext=sub==='Moda Masculina'?p.category===cat&&p.group==='Masculino':
   sub==='Moda Feminina'?p.category===cat&&p.group==='Feminino':
   sub==='Moda Infantil'?p.category===cat&&p.group==='Infantil':
   sub==='Calçados'||sub==='Moda Casa'?p.category===cat:
   p.category===cat&&p.group===group&&p.subcategory===sub;
  return inContext&&(!state.search||[p.fullCode,p.baseCode,p.size].join(' ').toLowerCase().includes(state.search.toLowerCase()));
 }).sort((a,b)=>b.createdAt-a.createdAt);
 let sizes=selected&&group==='Registro direto'&&!selected.size?null:sizeOptions(cat,group,sub);
 if(['Calçados','Moda Casa'].includes(sub))sizes=null;
 const withSize=!!sizes;
 const activeSize=selected?.size || (sizes?.some(([label])=>label===state.selectedSize)?state.selectedSize:null) || '';
 const selectedFemaleSubcategory=selected?.subcategory||sub;
 const femaleSubcategoryField=cat==='roupas'&&group==='Feminino'
  ?`<div class="field full"><label for="femaleSubcategory">SUBCATEGORIA</label><select id="femaleSubcategory"><option value="">Selecione a subcategoria</option>${FEMALE_SUBCATEGORIES.map(option=>`<option value="${esc(option)}" ${selectedFemaleSubcategory===option?'selected':''}>${esc(option)}</option>`).join('')}</select></div>`
  :'';
 let directSubcategoryField='';
 if(cat==='roupas'&&group==='Masculino'&&sub==='Moda Masculina'){
  directSubcategoryField=`<div class="field full"><label for="directSubcategory">SUBCATEGORIA</label><select id="directSubcategory"><option value="">Selecione a subcategoria</option>${MALE_SUBCATEGORIES.map(option=>`<option value="${esc(option)}" ${selected?.subcategory===option?'selected':''}>${esc(option)}</option>`).join('')}</select></div>`;
 }else if(cat==='roupas'&&group==='Infantil'&&sub==='Moda Infantil'){
  directSubcategoryField=`<div class="field full"><label for="directSubcategory">SUBCATEGORIA</label><select id="directSubcategory"><option value="">Selecione a subcategoria</option>${INFANT_SUBCATEGORIES.map(option=>`<option value="${esc(option)}" ${selected?.subcategory===option?'selected':''}>${esc(option)}</option>`).join('')}</select></div>`;
 }else if(cat==='calcados'&&sub==='Calçados'){
  directSubcategoryField=`<div class="field full"><label for="directSubcategory">SUBCATEGORIA</label><select id="directSubcategory"><option value="">Selecione a subcategoria</option>${SHOE_SUBCATEGORIES.map(option=>`<option value="${esc(option)}" ${selected?.group===option?'selected':''}>${esc(option)}</option>`).join('')}</select></div>`;
 }else if(cat==='casa'&&sub==='Moda Casa'){
  directSubcategoryField=`<div class="field full"><label for="directSubcategory">SUBCATEGORIA</label><select id="directSubcategory"><option value="">Selecione a subcategoria</option>${HOME_SUBCATEGORIES.map(option=>`<option value="${esc(option)}" ${selected?.subcategory===option?'selected':''}>${esc(option)}</option>`).join('')}</select></div>`;
 }
 if(sizes)state.selectedSize=activeSize;
 const pageTitle=sub==='Moda Masculina'?'Masculino':sub==='Moda Feminina'?'Moda Feminina':sub==='Moda Infantil'?'Infantil':sub==='Calçados'?'Calçados':sub==='Moda Casa'?'Moda Casa':sub;
 return `${isHome?'':head(pageTitle,'Cadastre e gerencie os códigos desta subcategoria.',`${catLabel(cat).toUpperCase()} / ${directSynthetic&&group==='Geral'?'':group.toUpperCase()}`)}
 ${isHome?`<section class="hero"><div class="hero-content"><span class="eyebrow"><span class="hero-spark">${icon('sparkles')}</span> GESTÃO INTELIGENTE</span><h2>Seu <em>estoque</em>, em destaque.</h2><p>Organize produtos, códigos e quantidades com tudo à mão para acompanhar cada detalhe.</p><span class="hero-note">${icon('database')} ${products.length} ${products.length===1?'produto registrado':'produtos registrados'} neste dispositivo</span></div><div class="hero-art" aria-hidden="true"><canvas id="hero3d"></canvas><svg class="scr s1" viewBox="0 0 100 100"><circle cx="50" cy="50" r="42"/><path d="M12 62 C30 90 70 92 90 55"/></svg><svg class="scr s2" viewBox="0 0 100 100"><path d="M10 10 L90 90 M90 10 L10 90"/></svg><svg class="scr s3" viewBox="0 0 100 100"><path d="M50 85 C-10 40 25 0 50 28 C75 0 110 40 50 85Z"/></svg></div><div class="hero-sticker" aria-hidden="true">100%<br>ESTOQUE</div></section>`:''}
 <section class="panel"><h2>${selected?'Editar produto':'Adicionar produto'}</h2><div class="form-grid">
 <div class="field"><label for="baseCode">${withSize?'CÓDIGO-BASE (8 DÍGITOS)':'CÓDIGO DO PRODUTO (12 DÍGITOS)'}</label><div class="scan-input-row"><input id="baseCode" inputmode="numeric" maxlength="${withSize?8:12}" placeholder="${withSize?'00000000':'000000000000'}" value="${esc(selected?.baseCode||'')}"><button class="btn scan-launch" type="button" data-action="start-scanner">${icon('scan-line')} <span>Ler números</span></button></div></div>
 <div class="field"><label for="quantity">QUANTIDADE</label><input id="quantity" type="number" min="1" step="1" value="${selected?.quantity||1}"></div>
 ${femaleSubcategoryField}
 ${directSubcategoryField}
 ${withSize?`<div class="field full"><label>TAMANHO</label><div class="size-list" role="group" aria-label="Selecione o tamanho">${sizes.map(([label,id])=>`<button type="button" class="size-btn ${activeSize===label?'selected':''}" data-size="${esc(label)}" aria-pressed="${activeSize===label}">${esc(label)}<small>${id}</small></button>`).join('')}</div></div>`:''}
 <div class="field full"><label>PRÉVIA DO CÓDIGO COMPLETO</label><div class="preview" id="codePreview">—</div></div></div>
 <div class="btn-row"><button class="btn" data-action="${selected?'save-edit':'add'}">${icon(selected?'save':'plus')} ${selected?'Salvar alterações':'Adicionar produto'}</button>${selected?'<button class="btn secondary" data-action="cancel-edit">Cancelar</button>':''}</div>
 <p class="hint">Os códigos são armazenados como texto para preservar zeros à esquerda.</p></section>
 <section class="panel"><div class="toolbar"><div><h2 style="margin:0">Produtos registrados</h2><span class="hint">${matches.length} registros · ${total(matches)} peças</span></div><input class="search-input" id="productSearch" type="search" placeholder="Buscar código ou tamanho..." value="${esc(state.search)}"></div><div id="productTable">${tableMarkup(matches)}</div></section>`;
}
function reports(){
 const rows=filteredReport();
 return `${head('Relatórios','Filtre, confira e exporte seus registros em diferentes formatos.')}
 <section class="panel"><h2>Filtros do relatório</h2><div class="filter-row">
 <div class="field"><label>CATEGORIA</label><select id="filterCategory"><option value="">Todas</option>${Object.entries(CATEGORIES).map(([k,c])=>`<option value="${k}">${c.label}</option>`).join('')}</select></div>
 <div class="field"><label>GRUPO</label><select id="filterGroup"><option value="">Todos</option>${[...new Set(allGroups().map(x=>x.group))].map(g=>`<option>${g}</option>`).join('')}</select></div>
 <div class="field"><label>SUBCATEGORIA</label><select id="filterSub"><option value="">Todas</option>${[...new Set(allGroups().map(x=>x.sub))].map(s=>`<option>${s}</option>`).join('')}</select></div>
 </div><div class="btn-row"><button class="btn" data-action="export" data-format="xlsx">${icon('file-spreadsheet')} Excel (XLSX)</button><button class="btn" data-action="export" data-format="pdf">${icon('file-text')} PDF</button></div></section>
 <section class="panel"><div class="toolbar"><h2 style="margin:0">Prévia dos registros</h2><span class="hint" id="reportCount">${rows.length} registros · ${total(rows)} peças</span></div><div id="reportTable">${tableMarkup(rows,false)}</div></section>
 <section class="panel danger-zone"><h2>Zona de segurança</h2><p class="sub">A ação abaixo apaga todos os produtos salvos neste dispositivo. Essa operação não pode ser desfeita.</p><div class="btn-row"><button class="btn danger" data-action="clear-all">${icon('trash-2')} Limpar tudo</button></div></section>
 <p class="hint">Os dados permanecem apenas neste navegador/dispositivo. Para transferi-los, gere um backup JSON ou exporte uma planilha.</p>`;
}
function filteredReport(){return products.filter(p=>(!$('#filterCategory')?.value||p.category===$('#filterCategory').value)&&(!$('#filterGroup')?.value||p.group===$('#filterGroup').value)&&(!$('#filterSub')?.value||p.subcategory===$('#filterSub').value));}
let revealObserver;
function initializeScrollReveal(){
 revealObserver?.disconnect();
 revealObserver=null;
 if(!('IntersectionObserver' in window)||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 revealObserver=new IntersectionObserver((entries,observer)=>{
  entries.forEach(entry=>{
   if(entry.isIntersecting){entry.target.classList.add('is-visible');observer.unobserve(entry.target);}
  });
 },{threshold:.12,rootMargin:'0px 0px -32px 0px'});
 $('#app').querySelectorAll('.page-head,.hero,.panel,.stats>.stat,.category-grid>.category-card,.group-grid>.group-card,#app>.hint').forEach(element=>{
  element.classList.add('scroll-reveal');
  revealObserver.observe(element);
 });
}
function render(){
 if(!isAuthenticated)return;
 const hash=decodeURIComponent(location.hash.slice(1)||'inicio').split('/');
 let html;
 if(hash[0]==='grupo')html=groupPage(hash[1],hash[2]);
 else if(hash[0]==='cadastro')html=productPage(hash[1],hash[2],hash[3]);
 else if(hash[0]==='relatorios')html=reports();
 else if(CATEGORIES[hash[0]])html=categoryPage(hash[0]);
 else html=dashboard();
 $('#app').innerHTML=html;
 initializeScrollReveal();
 const activePage=hash[0]==='grupo'||hash[0]==='cadastro'?hash[1]:['calcados','casa'].includes(hash[0])?'roupas':hash[0];
 document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('active',a.dataset.page===activePage));
 $('#mobileBack').hidden=hash.length===1&&hash[0]==='inicio';
 refreshIcons();updatePreview();initHero3D();
}
function closeMobileMenu(){
 $('#sidebar').classList.remove('open');
 $('#sidebar').classList.remove('navigation-open');
 $('#sidebarBackdrop').hidden=true;
 $('#menuToggle').setAttribute('aria-expanded','false');
 $('#desktopMenuToggle').setAttribute('aria-expanded','false');
 $('#desktopMenuToggle').setAttribute('aria-label','Abrir menu');
}
function openMobileMenu(){
 $('#sidebar').classList.add('open');
 $('#sidebarBackdrop').hidden=false;
 $('#menuToggle').setAttribute('aria-expanded','true');
}
function setAccountTab(tab){
 const isProfile=tab==='profile';
 $('#profileTab').setAttribute('aria-selected',String(isProfile));
 $('#guideTab').setAttribute('aria-selected',String(!isProfile));
 $('#profileSection').hidden=!isProfile;
 $('#guideSection').hidden=isProfile;
}
function openAccountPanel(tab='profile'){
 closeMobileMenu();
 setAccountTab(tab);
 $('#accountPanel').hidden=false;
 $('#accountBackdrop').hidden=false;
 $('#accountPanel').setAttribute('aria-hidden','false');
 refreshIcons();
 (tab==='profile'?$('#profileName'):$('#guideTab')).focus();
}
function closeAccountPanel(){
 const panel=$('#accountPanel');
 if(!panel)return;
 const wasOpen=!panel.hidden;
 panel.hidden=true;
 $('#accountBackdrop').hidden=true;
 panel.setAttribute('aria-hidden','true');
 if(wasOpen&&isAuthenticated){
  const returnTarget=window.matchMedia('(max-width: 900px)').matches?$('#menuToggle'):$('#desktopMenuToggle');
  returnTarget.focus();
 }
}
function loadEmployeeProfile(){
 try{
  const stored=localStorage.getItem(PROFILE_KEY);
  const profile=stored?JSON.parse(stored):{};
  if(!profile||typeof profile!=='object'||Array.isArray(profile))throw new Error('Os dados do perfil estão inválidos.');
  ['name','role','department','email','phone','employeeId'].forEach(key=>{
   const field=$(`#profile${key[0].toUpperCase()+key.slice(1)}`);
   field.value=typeof profile[key]==='string'?profile[key]:'';
  });
 }catch(err){
  console.warn('Não foi possível carregar o perfil do funcionário:',err);
  toast('Não foi possível carregar os dados do perfil.',true);
 }
}
function goBackToParentPage(){
 const hash=decodeURIComponent(location.hash.slice(1)||'inicio').split('/');
 let parent;
 if(hash[0]==='cadastro')parent=`#grupo/${encodeURIComponent(hash[1])}/${encodeURIComponent(hash[2])}`;
 else if(hash[0]==='grupo')parent=`#${encodeURIComponent(hash[1])}`;
 else if(hash[0]==='calcados'||hash[0]==='casa')parent='#roupas';
 else if(hash[0]!=='inicio')parent='#inicio';
 if(parent)location.hash=parent;
}
function updatePreview(){
 const input=$('#baseCode');if(!input)return;
 const base=input.value.replace(/\D/g,'');const sizes=formSizeOptions();
 const size=sizes?.some(([label])=>label===state.selectedSize)?state.selectedSize:null;const found=sizes?.find(x=>x[0]===size);
 $('#codePreview').textContent=base?(sizes?(base.length===8&&found?base+found[1]:base.padEnd(8,'·')+'...'):base.padEnd(12,'·')):'—';
}
function showModal(title,body,confirmText='Confirmar'){
 return new Promise(resolve=>{const d=$('#modal');d.innerHTML=`<h2 style="font:800 19px Manrope;margin:0 0 8px">${title}</h2><div class="modal-copy">${body}</div><div class="modal-actions"><button class="btn secondary" data-choice="no">Cancelar</button><button class="btn danger" data-choice="yes">${confirmText}</button></div>`;d.showModal();d.onclick=e=>{const b=e.target.closest('[data-choice]');if(b){d.close();resolve(b.dataset.choice==='yes')}};d.oncancel=()=>resolve(false);});
}
function getForm(){
 const base=$('#baseCode')?.value.trim()||'',qty=Number($('#quantity')?.value||1),sizes=formSizeOptions();
 if(!Number.isInteger(qty)||qty<1)return {error:'A quantidade deve ser um número inteiro maior que zero.'};
 const chosenSize=sizes?.some(([label])=>label===state.selectedSize)?state.selectedSize:null;
 let productGroup=state.group,productSubcategory=state.subcategory;
 const femaleSubcategory=$('#femaleSubcategory')?.value.trim();
 const directSubcategory=$('#directSubcategory')?.value.trim();
 if(state.category==='roupas'&&state.group==='Feminino'&&!femaleSubcategory)return {error:'Selecione a subcategoria do produto feminino.'};
 if(state.category==='roupas'&&['Masculino','Infantil'].includes(state.group)&&['Moda Masculina','Moda Infantil'].includes(state.subcategory)&&!directSubcategory)return {error:'Selecione a subcategoria do produto.'};
 if(['calcados','casa'].includes(state.category)&&['Calçados','Moda Casa'].includes(state.subcategory)&&!directSubcategory)return {error:'Selecione a subcategoria do produto.'};
 if(femaleSubcategory)productSubcategory=femaleSubcategory;
 if(directSubcategory){
  productSubcategory=directSubcategory;
  if(state.category==='calcados'){productGroup=directSubcategory;productSubcategory=`Calçados ${directSubcategory}`;}
  if(state.category==='casa')productSubcategory=directSubcategory;
 }
 const info=codeInfo(state.category,productGroup,productSubcategory,base,chosenSize,sizes);
 if(info.error)return info;
 return {...info,quantity:qty,category:state.category,group:productGroup,subcategory:productSubcategory};
}
async function addProduct(){
 try{
 const data=getForm();if(data.error)return toast(data.error,true);
 const duplicate=products.find(p=>p.category===data.category&&p.group===data.group&&p.subcategory===data.subcategory&&p.fullCode===data.fullCode);
 if(duplicate){const yes=await showModal('Produto já cadastrado',`O código <b>${esc(data.fullCode)}</b> já existe com ${duplicate.quantity} unidade(s). Deseja somar ${data.quantity} à quantidade existente?`,'Somar quantidade');if(!yes)return;await db.products.update(duplicate.id,{quantity:duplicate.quantity+data.quantity,updatedAt:Date.now()});}
 else await db.products.add({id:(window.crypto&&typeof window.crypto.randomUUID==='function')?window.crypto.randomUUID():(String(Date.now())+'-'+Math.random().toString(16).slice(2)),...data,createdAt:Date.now(),updatedAt:Date.now()});
 await load();state.selectedSize=undefined;render();toast(duplicate?'Quantidade atualizada!':'Código registrado com sucesso!');
 }catch(err){console.error(err);toast('Não foi possível registrar. Verifique o armazenamento do navegador e tente novamente.',true);}
}
async function saveEdit(){
 try{
 const data=getForm();if(data.error)return toast(data.error,true);
 const id=state.editing;const duplicate=products.find(p=>p.id!==id&&p.category===data.category&&p.group===data.group&&p.subcategory===data.subcategory&&p.fullCode===data.fullCode);
 if(duplicate)return toast('Este código já existe nesta subcategoria. Edite o registro existente.',true);
 await db.products.update(id,{...data,updatedAt:Date.now()});state.editing=null;await load();render();toast('Produto atualizado!');
 }catch(err){console.error(err);toast('Não foi possível atualizar o registro.',true);}
}
async function deleteProduct(id){
 const p=products.find(x=>String(x.id)===String(id));if(!p)return;
 if(await showModal('Excluir produto?',`O código <b>${esc(p.fullCode)}</b> e sua quantidade (${p.quantity}) serão removidos.`,'Excluir')){await db.products.delete(p.id);await load();render();toast('Produto excluído.');}
}
async function clearAll(){
 if(!products.length)return toast('Não há registros para limpar.');
 const ok=await showModal('Limpar todos os dados?',`Você está prestes a excluir <b>${products.length} registros</b>, totalizando <b>${total(products)} peças</b>. Esta ação é permanente. Recomendamos exportar um backup antes.`,'Sim, limpar tudo');
 if(!ok)return;await db.products.clear();products=[];state.editing=null;state.search='';render();toast('Todos os registros foram apagados.');
}
function exportRows(rows){return rows.map(p=>({'Categoria':catLabel(p.category),'Grupo':p.group,'Subcategoria':p.subcategory,'Código principal':p.baseCode,'Tamanho':p.size||'','Identificador':p.sizeId||'','Código completo':p.fullCode,'Quantidade':p.quantity}));}
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1200);}
function exportFile(format){
 const rows=filteredReport(),data=exportRows(rows);if(!rows.length)return toast('Não há registros para exportar.',true);
 const date=new Date().toLocaleString('pt-BR'),stem='etiquetae-'+new Date().toISOString().slice(0,10);
 if(format==='json'){download(new Blob([JSON.stringify({app:'Etiquetaê',generatedAt:date,products:rows},null,2)],{type:'application/json'}),stem+'-backup.json');return;}
 if(format==='csv'){const keys=Object.keys(data[0]);const cell=v=>'"'+String(v??'').replace(/"/g,'""')+'"';const csv=['Relatório Etiquetaê',`Gerado em: ${date}`,keys.map(cell).join(';'),...data.map(r=>keys.map(k=>cell(r[k])).join(';'))].join('\r\n');download(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}),stem+'.csv');return;}
 if(format==='xlsx'){
  if(!window.XLSX)return toast('Biblioteca Excel indisponível. Verifique sua conexão.',true);
  const headers=['Categoria','Grupo','Subcategoria','Código principal','Tamanho','Identificador','Código completo','Quantidade'];
  const sheetRows=[
   ['Relatório Etiquetaê'],
   [`Gerado em: ${date}`],
   [`${rows.length} registros · ${total(rows)} peças`],
   [],
   headers,
   ...rows.map(p=>[
    catLabel(p.category),
    p.group||'',
    p.subcategory||'',
    p.baseCode||'',
    p.size||'',
    p.sizeId||'',
    p.fullCode||'',
    Number(p.quantity||0)
   ])
  ];
  const ws=XLSX.utils.aoa_to_sheet(sheetRows);
  ws['!cols']=[
   {wch:18},{wch:18},{wch:22},{wch:20},{wch:14},{wch:16},{wch:20},{wch:12}
  ];
  ws['!autofilter']={ref:`A5:H${sheetRows.length}`};
  ws['!freeze']={xSplit:0,ySplit:5,topLeftCell:'A6',activePane:'bottomLeft',state:'frozen'};
  ws['!merges']=[{s:{r:0,c:0},e:{r:0,c:7}},{s:{r:1,c:0},e:{r:1,c:7}},{s:{r:2,c:0},e:{r:2,c:7}}];
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,'Produtos');
  const buffer=XLSX.write(wb,{bookType:'xlsx',type:'array',compression:true});
  download(new Blob([buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),stem+'.xlsx');
  toast('Planilha Excel organizada baixada com sucesso.');
  return;
 }
 if(format==='pdf'){if(!window.jspdf?.jsPDF)return toast('Biblioteca PDF indisponível. Verifique sua conexão.',true);const doc=new jspdf.jsPDF({orientation:'landscape'});doc.setFontSize(16);doc.text('Relatório Etiquetaê',14,15);doc.setFontSize(9);doc.text(`Gerado em: ${date} · ${rows.length} registros · ${total(rows)} peças`,14,22);doc.autoTable({startY:29,head:[Object.keys(data[0])],body:data.map(r=>Object.values(r).map(String)),styles:{fontSize:7},headStyles:{fillColor:[16,59,53]}});doc.save(stem+'.pdf');}
}
$('#navigation').addEventListener('click',closeMobileMenu);
$('#mobileBack').addEventListener('click',goBackToParentPage);
$('#menuToggle').addEventListener('click',()=>{
 const isOpen=$('#sidebar').classList.toggle('open');
 $('#sidebarBackdrop').hidden=!isOpen;
 $('#menuToggle').setAttribute('aria-expanded',String(isOpen));
});
$('#desktopMenuToggle').addEventListener('click',()=>{
 const isOpen=$('#sidebar').classList.toggle('navigation-open');
 $('#sidebarBackdrop').hidden=!isOpen;
 $('#desktopMenuToggle').setAttribute('aria-expanded',String(isOpen));
 $('#desktopMenuToggle').setAttribute('aria-label',isOpen?'Fechar menu':'Abrir menu');
});
$('#sidebarBackdrop').addEventListener('click',closeMobileMenu);
$('#accountPanelClose').addEventListener('click',closeAccountPanel);
$('#accountBackdrop').addEventListener('click',closeAccountPanel);
$('#profileTab').addEventListener('click',()=>setAccountTab('profile'));
$('#guideTab').addEventListener('click',()=>setAccountTab('guide'));
document.querySelectorAll('[data-theme-choice]').forEach(option=>option.addEventListener('click',()=>{
 setTheme(option.dataset.themeChoice);
}));
$('#profileForm').addEventListener('submit',e=>{
 e.preventDefault();
 const profile={
  name:$('#profileName').value.trim(),
  role:$('#profileRole').value.trim(),
  department:$('#profileDepartment').value.trim(),
  email:$('#profileEmail').value.trim(),
  phone:$('#profilePhone').value.trim(),
  employeeId:$('#profileEmployeeId').value.trim()
 };
 if(!profile.name||!profile.role)return toast('Informe o nome e o cargo para salvar o perfil.',true);
 try{
  localStorage.setItem(PROFILE_KEY,JSON.stringify(profile));
  toast('Perfil salvo neste dispositivo.');
 }catch(err){
  console.error('Não foi possível salvar o perfil do funcionário:',err);
  toast('Não foi possível salvar o perfil. Verifique o espaço disponível no navegador.',true);
 }
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!$('#accountPanel').hidden)closeAccountPanel();
});
let menuSwipeStart=null;
document.addEventListener('touchstart',e=>{
 if(e.touches.length!==1||!window.matchMedia('(max-width: 900px)').matches||$('.shell').hidden){
   menuSwipeStart=null;
   return;
 }
 const touch=e.touches[0],menuOpen=$('#sidebar').classList.contains('open');
 if(menuOpen||touch.clientX<=24)menuSwipeStart={x:touch.clientX,y:touch.clientY,menuOpen};
},{passive:true});
document.addEventListener('touchend',e=>{
 if(!menuSwipeStart)return;
 const start=menuSwipeStart;
 menuSwipeStart=null;
 const touch=e.changedTouches[0],deltaX=touch.clientX-start.x,deltaY=touch.clientY-start.y;
 if(Math.abs(deltaX)<60||Math.abs(deltaX)<Math.abs(deltaY)*1.25)return;
 if(start.menuOpen&&deltaX<0)closeMobileMenu();
 else if(!start.menuOpen&&deltaX>0)openMobileMenu();
},{passive:true});
document.addEventListener('touchcancel',()=>{menuSwipeStart=null;},{passive:true});
if($('#themeToggle')){
 $('#themeToggle').addEventListener('click',()=>{
  setTheme(document.documentElement.dataset.theme==='dark'?'light':'dark');
 });
}
$('#loginForm').addEventListener('submit',async e=>{
 e.preventDefault();
 const email=$('#loginEmail').value.trim().toLowerCase();
 const password=$('#loginPassword').value;
 const submit=$('#authSubmit');
 submit.disabled=true;
 try{
   const accounts=getAccounts();
   if(authMode==='register'){
     if(password!==$('#confirmPassword').value){
       showAuthError('As senhas não conferem.');
       return;
     }
     if(accounts.some(account=>account.email===email)){
       showAuthError('Já existe um usuário com este e-mail. Entre com sua senha.');
       return;
     }
     if(!window.crypto?.getRandomValues)throw new Error('Este navegador não oferece armazenamento seguro de senha. Abra o site em uma conexão HTTPS atualizada.');
     const salt=crypto.getRandomValues(new Uint8Array(16));
     accounts.push({email,salt:bytesToHex(salt),passwordHash:await passwordHash(password,salt),iterations:PASSWORD_ITERATIONS});
     localStorage.setItem(ACCOUNTS_KEY,JSON.stringify(accounts));
     $('#loginForm').reset();
     startAuthenticatedSession();
   }else{
     const account=accounts.find(item=>item.email===email);
     if(!account){
       showAuthError('E-mail ou senha incorretos.');
       return;
     }
     const actual=await passwordHash(password,hexToBytes(account.salt));
     if(actual!==account.passwordHash){
       showAuthError('E-mail ou senha incorretos.');
       return;
     }
     startAuthenticatedSession();
   }
 }catch(err){
   console.error('Falha ao autenticar usuário:',err);
   showAuthError(err instanceof DOMException&&err.name==='QuotaExceededError'?'Não há espaço disponível para salvar esta conta neste navegador.':err.message||'Não foi possível concluir o acesso. Tente novamente.');
 }finally{
   submit.disabled=false;
 }
});
$('#authSwitch').addEventListener('click',()=>{
 setAuthMode(authMode==='login'?'register':'login');
 $('#loginPassword').value='';
 $('#confirmPassword').value='';
});
$('#themeMenuToggle').addEventListener('click',e=>{
 e.stopPropagation();
 const menu=$('#themeMenu');
 if(!menu)return;
 const isOpen=!menu.hidden;
 toggleThemeMenu(!isOpen);
});

document.querySelectorAll('.theme-menu-option').forEach(button=>{
 button.addEventListener('click',()=>{
  setTheme(button.dataset.themeChoice);
  toggleThemeMenu(false);
 });
});

document.addEventListener('click',async e=>{
 const themeMenu=$('#themeMenu');
 if(themeMenu && !e.target.closest('#themeMenu') && !e.target.closest('#themeMenuToggle')){
  toggleThemeMenu(false);
 }
 const size=e.target.closest('[data-size]');if(size){state.selectedSize=size.dataset.size;document.querySelectorAll('.size-btn').forEach(b=>{const selected=b===size;b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',String(selected));});updatePreview();return;}
 const b=e.target.closest('[data-action]');if(!b)return;
 const action=b.dataset.action,id=b.dataset.id;
 if(action==='enter-app'){
   if(!appReady)return;
   setAuthenticated(true);
   location.hash='#inicio';
   render();
   window.scrollTo(0,0);
 }
 if(action==='toggle-password'){
   const input=$('#loginPassword'),visible=input.type==='password';
   input.type=visible?'text':'password';
   b.textContent=visible?'Ocultar':'Mostrar';
   b.setAttribute('aria-label',visible?'Ocultar senha':'Mostrar senha');
   b.setAttribute('aria-pressed',String(visible));
 }
 if(action==='open-profile')openAccountPanel('profile');
 if(action==='logout'){
   closeMobileMenu();
   toggleThemeMenu(false);
   try{localStorage.removeItem(LOGIN_KEY)}catch(err){console.warn('Não foi possível encerrar a sessão:',err)}
   setAuthenticated(false);
   $('#loginForm').reset();
   setAuthMode('login');
   $('#loginPassword').type='password';
   const toggle=$('[data-action="toggle-password"]');
   toggle.textContent='Mostrar';
   toggle.setAttribute('aria-label','Mostrar senha');
   toggle.setAttribute('aria-pressed','false');
 }
 if(action==='add')await addProduct();
 if(action==='save-edit')await saveEdit();
 if(action==='cancel-edit'){state.editing=null;render();}
 if(action==='edit'){state.editing=id;const p=products.find(x=>String(x.id)===String(id));state.selectedSize=p.size;render();}
 if(action==='delete')await deleteProduct(id);
 if(action==='clear-all')await clearAll();
 if(action==='export')exportFile(b.dataset.format);
 if(action==='start-scanner')startNumberScanner();
 if(action==='stop-scanner')stopNumberScanner();
 if(action==='capture-scan')captureNumberScan();
});
$('#scannerImageInput').addEventListener('change',e=>{
 const input=e.target,file=input.files?.[0];
 input.value='';
 processUploadedImage(file);
});
document.addEventListener('input',e=>{
 if(e.target.id==='baseCode'){e.target.value=e.target.value.replace(/\D/g,'').slice(0,formSizeOptions()?8:12);updatePreview();}
 if(e.target.id==='productSearch'){state.search=e.target.value;const p=products.filter(x=>{
  const inContext=state.subcategory==='Moda Masculina'?x.category===state.category&&x.group==='Masculino':
   state.subcategory==='Moda Feminina'?x.category===state.category&&x.group==='Feminino':
   state.subcategory==='Moda Infantil'?x.category===state.category&&x.group==='Infantil':
   state.subcategory==='Calçados'||state.subcategory==='Moda Casa'?x.category===state.category:
   x.category===state.category&&x.group===state.group&&x.subcategory===state.subcategory;
  return inContext&&(!state.search||[x.fullCode,x.baseCode,x.size].join(' ').toLowerCase().includes(state.search.toLowerCase()));
 }).sort((a,b)=>b.createdAt-a.createdAt);$('#productTable').innerHTML=tableMarkup(p);refreshIcons();}
});
document.addEventListener('change',e=>{
 if(['filterCategory','filterGroup','filterSub'].includes(e.target.id)){const rows=filteredReport();$('#reportTable').innerHTML=tableMarkup(rows,false);$('#reportCount').textContent=`${rows.length} registros · ${total(rows)} peças`;refreshIcons();}
 if(e.target.id==='directSubcategory'){state.selectedSize=undefined;updatePreview();}
});

/* Scanner OCR: lê somente sequências numéricas impressas na etiqueta. */
let scannerStream=null,scannerWorker=null,scannerWorkerPromise=null,scannerLoop=null,scannerBusy=false,scannerTorch=false,scannerImageUrl=null;
function scannerStatus(message,isError=false){
 const el=$('#scannerStatus');if(el){el.textContent=message;el.classList.toggle('error',!!isError);}
}
async function getScannerWorker(){
 if(!window.Tesseract)throw new Error('Não foi possível carregar o leitor de números. Verifique a conexão.');
 if(!scannerWorkerPromise){
   scannerWorkerPromise=Tesseract.createWorker('eng').then(worker=>{
     scannerWorker=worker;
     return worker;
   }).catch(err=>{
     scannerWorkerPromise=null;
     throw err;
   });
 }
 return scannerWorkerPromise;
}
async function startNumberScanner(){
 const dlg=$('#scannerDialog');
 if(!dlg)return toast('Scanner indisponível nesta versão.',true);
 dlg.showModal();
 resetScannerImage();
 if(!window.isSecureContext || !navigator.mediaDevices?.getUserMedia){
   scannerStatus('A câmera exige HTTPS ou não é compatível com este navegador. Você pode enviar uma imagem.',true);
   return;
 }
 try{
   scannerStatus('Solicitando acesso à câmera…');
   scannerStream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});
   const video=$('#scannerVideo');video.srcObject=scannerStream;await video.play();
   scannerStatus('Câmera ativa. Centralize os números da etiqueta.');
   scannerStatus('Preparando reconhecimento de números…');
   await getScannerWorker();
   scannerStatus('Pronto! Mantenha os números nítidos dentro da área de leitura.');
   scannerLoop=setInterval(scanVideoFrame,1100);
 }catch(err){
   console.error('Scanner:',err);
   scannerStatus(err.name==='NotAllowedError'?'Permita o acesso à câmera nas configurações do navegador ou envie uma imagem.':err.name==='NotFoundError'?'Nenhuma câmera foi encontrada neste aparelho. Envie uma imagem da galeria ou dos arquivos.':'Não foi possível iniciar a câmera. Você também pode enviar uma imagem.',true);
   if(scannerStream){scannerStream.getTracks().forEach(t=>t.stop());scannerStream=null;}
 }
}
async function processUploadedImage(file){
 if(!file)return;
 if(!file.type.startsWith('image/')){
   scannerStatus('Selecione um arquivo de imagem válido.',true);
   return;
 }
 if(scannerBusy){
   scannerStatus('Aguarde a leitura atual terminar antes de enviar outra imagem.',true);
   return;
 }
 scannerBusy=true;
 if(scannerLoop){clearInterval(scannerLoop);scannerLoop=null;}
 if(scannerStream){scannerStream.getTracks().forEach(track=>track.stop());scannerStream=null;}
 resetScannerImage();
 const video=$('#scannerVideo');
 if(video){video.pause();video.srcObject=null;video.hidden=true;}
 $('.scanner-frame').hidden=true;
 const image=$('#scannerImage');
 scannerImageUrl=URL.createObjectURL(file);
 image.src=scannerImageUrl;
 image.hidden=false;
 $('#scannerCandidate').textContent='—';
 $('#scannerCandidate').dataset.code='';
 $('#scannerUse').disabled=true;
 scannerStatus('Preparando leitura da imagem…');
 try{
   const worker=await getScannerWorker();
   scannerStatus('Lendo os números da imagem…');
   const result=await worker.recognize(file);
   const candidate=extractNumericCandidate(result?.data?.text||'');
   if(candidate){
     const out=$('#scannerCandidate');
     out.textContent=candidate;
     out.dataset.code=candidate;
     $('#scannerUse').disabled=false;
     scannerStatus(`Número identificado: ${candidate}. Confira antes de usar.`);
   }else{
     scannerStatus('Nenhum número legível foi encontrado. Tente outra imagem mais nítida.',true);
   }
 }catch(err){
   console.error('Leitura da imagem:',err);
   scannerStatus(err.message||'Não foi possível ler esta imagem. Tente outro arquivo.',true);
 }finally{
   scannerBusy=false;
 }
}
function resetScannerImage(){
 if(scannerImageUrl){URL.revokeObjectURL(scannerImageUrl);scannerImageUrl=null;}
 const image=$('#scannerImage');
 if(image){image.removeAttribute('src');image.hidden=true;}
 const video=$('#scannerVideo');
 if(video)video.hidden=false;
 const frame=$('.scanner-frame');
 if(frame)frame.hidden=false;
}
async function scanVideoFrame(){
 if(scannerBusy||!scannerWorker)return;
 const video=$('#scannerVideo'),canvas=$('#scannerCanvas');
 if(!video||video.readyState<2||!video.videoWidth)return;
 scannerBusy=true;
 try{
   const w=video.videoWidth,h=video.videoHeight;
   canvas.width=w;canvas.height=h;
   const ctx=canvas.getContext('2d',{willReadFrequently:true});
   ctx.drawImage(video,0,0,w,h);
   const result=await scannerWorker.recognize(canvas);
   const raw=result?.data?.text||'';
   const candidate=extractNumericCandidate(raw);
   if(candidate){
     scannerStatus(`Número identificado: ${candidate}. Toque em “Usar número” para preencher.`);
     const out=$('#scannerCandidate');out.textContent=candidate;out.dataset.code=candidate;
     $('#scannerUse').disabled=false;
   }else{
     scannerStatus('Aguardando números legíveis… aproxime e mantenha a etiqueta firme.');
   }
 }catch(err){console.warn('OCR frame:',err);}
 finally{scannerBusy=false;}
}
function extractNumericCandidate(raw){
 const lines=String(raw||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 const sizes=formSizeOptions();
 const candidates=[];
 for(const line of lines){
   const groups=line.match(/\d[\d\s.\-_/]{5,18}\d/g)||[];
   for(const group of groups){
     const digits=group.replace(/\D/g,'');
     if([8,11,12].includes(digits.length))candidates.push(digits);
   }
   const compact=line.replace(/\D/g,'');
   if([8,11,12].includes(compact.length))candidates.push(compact);
 }
 if(!candidates.length){
   const digits=String(raw||'').replace(/\D/g,'');
   for(const len of (sizes?[11,8,12]:[12,8,11])){
     const match=digits.match(new RegExp(`\\d{${len}}`));if(match)candidates.push(match[0]);
   }
 }
 if(!candidates.length)return '';
 candidates.sort((a,b)=>{
   const score=x=>(sizes?(x.length===11?3:x.length===8?2:x.length===12?1:0):(x.length===12?3:x.length===8?2:x.length===11?1:0));
   return score(b)-score(a);
 });
 return candidates[0]||'';
}
function applyScannedNumber(value){
 const input=$('#baseCode');if(!input)return;
 const digits=String(value||'').replace(/\D/g,'');
 const sizes=formSizeOptions();
 if(sizes&&digits.length===11){
   input.value=digits.slice(0,8);
   const id=digits.slice(8);
   const found=sizes.find(([,sizeId])=>sizeId===id);
   if(found){state.selectedSize=found[0];document.querySelectorAll('.size-btn').forEach(b=>{const selected=b.dataset.size===found[0];b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',String(selected));});}
 }else if(digits.length===8||digits.length===12){
   input.value=digits.slice(0,sizes?8:12);
 }else{
   scannerStatus('Número reconhecido, mas o formato não corresponde a esta categoria.',true);return;
 }
 updatePreview();
 stopNumberScanner();
 toast('Número lido! Confira o código antes de registrar.');
}
async function captureNumberScan(){
 const value=$('#scannerCandidate')?.dataset.code||'';
 if(value)applyScannedNumber(value);
}
async function stopNumberScanner(){
 if(scannerLoop){clearInterval(scannerLoop);scannerLoop=null;}
 if(scannerStream){scannerStream.getTracks().forEach(t=>t.stop());scannerStream=null;}
 if(scannerWorker){try{await scannerWorker.terminate()}catch(err){console.warn('Não foi possível encerrar o leitor de números:',err)}scannerWorker=null;}
 scannerWorkerPromise=null;
 const video=$('#scannerVideo');if(video)video.srcObject=null;
 resetScannerImage();
 const imageInput=$('#scannerImageInput');if(imageInput)imageInput.value='';
 const dlg=$('#scannerDialog');if(dlg?.open)dlg.close();
 scannerBusy=false;scannerTorch=false;
 const btn=$('#scannerUse');if(btn)btn.disabled=true;
 const candidate=$('#scannerCandidate');if(candidate){candidate.textContent='—';candidate.dataset.code='';}
}

window.addEventListener('hashchange',()=>{state.editing=null;state.search='';state.selectedSize=undefined;closeMobileMenu();render();window.scrollTo(0,0);});
(async()=>{try{loadEmployeeProfile();await load();appReady=true;$('#enterButton').disabled=false;setAuthenticated(false);}catch(err){$('#introError').hidden=false;console.error('Não foi possível abrir o armazenamento:',err);}})();

/* Banner 3D: etiqueta com código de barras, caixas e anel orbitando (three.js). */
let hero3d=null;
function initHero3D(){
 if(hero3d){hero3d.stop=true;hero3d.r.dispose();hero3d=null;}
 const cv=document.getElementById('hero3d');
 if(!cv||!window.THREE)return;
 const T=THREE,r=new T.WebGLRenderer({canvas:cv,alpha:true,antialias:true}),st={stop:false,r};hero3d=st;
 r.setPixelRatio(Math.min(devicePixelRatio||1,2));
 const sc=new T.Scene(),cam=new T.PerspectiveCamera(40,1,.1,100);cam.position.z=10;
 sc.add(new T.AmbientLight(0xffffff,.55));
 const l1=new T.PointLight(0xff2a2a,2.4,50);l1.position.set(-6,4,6);const l2=new T.PointLight(0xffffff,1.8,50);l2.position.set(6,-3,7);sc.add(l1,l2);
 const w=1.5,h=2.4,k=.35,sh=new T.Shape();
 sh.moveTo(-w+k,-h);sh.lineTo(w-k,-h);sh.quadraticCurveTo(w,-h,w,-h+k);sh.lineTo(w,h-k);sh.quadraticCurveTo(w,h,w-k,h);sh.lineTo(-w+k,h);sh.quadraticCurveTo(-w,h,-w,h-k);sh.lineTo(-w,-h+k);sh.quadraticCurveTo(-w,-h,-w+k,-h);
 const ho=new T.Path();ho.absarc(0,h-.6,.2,0,Math.PI*2,true);sh.holes.push(ho);
 const geo=new T.ExtrudeGeometry(sh,{depth:.12,bevelEnabled:true,bevelSize:.05,bevelThickness:.05,bevelSegments:3});
 const c=document.createElement('canvas');c.width=512;c.height=820;const x=c.getContext('2d');
 x.fillStyle='#f4ece1';x.fillRect(0,0,512,820);x.fillStyle='#d4151b';x.fillRect(0,170,512,150);
 x.fillStyle='#0d0a0a';x.font='110px Anton,Impact,sans-serif';x.textAlign='center';x.fillText('ETIQUETAÊ',256,285);
 x.font='26px "Space Mono",monospace';x.fillText('/ ESTOQUE / 2026',256,370);
 for(let i=0,p=60;p<452;i++){const bw=3+((i*7)%4)*3;x.fillRect(p,440,bw,230);p+=bw+4+(i*5)%5;}
 x.font='24px "Space Mono",monospace';x.fillText('000000000012',256,715);x.fillStyle='#d4151b';x.font='30px "Permanent Marker",cursive';x.fillText('✕ 100% novo',256,780);
 x.globalCompositeOperation='destination-out';x.beginPath();x.arc(256,96,36,0,7);x.fill();
 const tex=new T.CanvasTexture(c),tag=new T.Group();
 tag.add(new T.Mesh(geo,new T.MeshStandardMaterial({color:0xf4ece1,roughness:.5,metalness:.1})));
 const fm=new T.MeshBasicMaterial({map:tex,transparent:true}),f=new T.Mesh(new T.PlaneGeometry(2*w-.1,2*h-.1),fm);f.position.z=.18;
 const b=new T.Mesh(f.geometry,fm);b.rotation.y=Math.PI;b.position.z=-.06;tag.add(f,b);
 const ring=new T.Mesh(new T.TorusGeometry(.36,.04,12,40),new T.MeshStandardMaterial({color:0xd4151b,metalness:.7,roughness:.3}));ring.position.set(0,h-.6,.06);tag.add(ring);
 const grp=new T.Group();grp.add(tag);sc.add(grp);
 const cols=[0xd4151b,0x0d0a0a,0xf4ece1,0x3a0a0d],cubes=[];
 for(let i=0;i<9;i++){const m=new T.Mesh(new T.BoxGeometry(.5,.5,.5),new T.MeshStandardMaterial({color:cols[i%4],roughness:.45,metalness:.2}));m.userData={a:i*.7,rad:3.2+(i%3)*.7,sp:.25+(i%4)*.08,y:(i%5-2)*.8};cubes.push(m);sc.add(m);}
 const orb=new T.Mesh(new T.TorusKnotGeometry(.9,.22,120,16),new T.MeshBasicMaterial({color:0xd4151b,wireframe:true}));orb.position.set(-3.4,-2.2,-2);sc.add(orb);
 let mx=0,my=0;const hero=cv.closest('.hero');
 hero.addEventListener('pointermove',e=>{const q=hero.getBoundingClientRect();mx=(e.clientX-q.left)/q.width-.5;my=(e.clientY-q.top)/q.height-.5;});
 function size(){const q=hero.getBoundingClientRect();r.setSize(q.width,q.height,false);cam.aspect=q.width/q.height;cam.updateProjectionMatrix();grp.position.x=cam.aspect>1?3:0;grp.position.y=cam.aspect>1?0:1.8;grp.scale.setScalar(cam.aspect>1?1:.7);}
 size();addEventListener('resize',size);
 const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
 function frame(t){
  if(st.stop||!cv.isConnected){removeEventListener('resize',size);return;}
  t*=.001;tag.rotation.y=Math.sin(t*.8)*.7+mx*.9;tag.rotation.x=my*.5;tag.rotation.z=Math.sin(t*.6)*.08;grp.position.y+=((cam.aspect>1?0:1.8)+Math.sin(t*1.2)*.25-grp.position.y)*.1;
  cubes.forEach(m=>{const u=m.userData,a=u.a+t*u.sp;m.position.set(grp.position.x+Math.cos(a)*u.rad,u.y+Math.sin(t+u.a)*.3,Math.sin(a)*u.rad*.6);m.rotation.x=t*.6+u.a;m.rotation.y=t*.8;});
  orb.rotation.x=t*.4;orb.rotation.y=t*.6;
  r.render(sc,cam);if(!reduce)requestAnimationFrame(frame);
 }
 requestAnimationFrame(frame);
}

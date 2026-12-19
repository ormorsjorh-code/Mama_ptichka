/* FlyLauncher prototype enhancements — local browser storage only. */
(()=> {
 const KEY='flylauncher-demo-v1';
 const read=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}')}catch{return {}}};
 const save=s=>localStorage.setItem(KEY,JSON.stringify(s));
 const state=read();
 const notify=msg=>{if(typeof window.toast==='function')window.toast(msg)};
 // Persist all module and settings switches.
 document.querySelectorAll('input[type="checkbox"]').forEach((el,i)=>{
   const k='check_'+i;
   if(typeof state[k]==='boolean')el.checked=state[k];
   el.addEventListener('change',()=>{state[k]=el.checked;save(state);notify('Настройка сохранена')});
 });
 // Remember the last opened section.
 const oldPage=window.page;
 window.page=function(id){oldPage(id);state.lastPage=id;save(state)};
 if(state.lastPage && document.getElementById(state.lastPage))window.page(state.lastPage);
 // Make the demo server list editable without a backend.
 const serverSection=document.getElementById('servers');
 if(serverSection){
   const list=serverSection.querySelector('.list');
   const add=serverSection.querySelector('.sectionhead .btn');
   const render=()=>{
     list.querySelectorAll('[data-custom-server]').forEach(n=>n.remove());
     (state.servers||[]).forEach((s,i)=>{
       const row=document.createElement('div');row.className='item';row.dataset.customServer='1';
       const info=document.createElement('div');info.className='grow';
       const name=document.createElement('b');name.textContent=s.name;
       const address=document.createElement('small');address.textContent=s.address;
       info.append(name,address);
       const del=document.createElement('button');del.className='btn';del.textContent='Удалить';
       del.addEventListener('click',()=>{state.servers.splice(i,1);save(state);render()});
       row.append(info,del);list.append(row);
     });
   };
   add?.addEventListener('click',()=>{
     const name=prompt('Название сервера:');if(!name?.trim())return;
     const address=prompt('Адрес сервера:');if(!address?.trim())return;
     state.servers=state.servers||[];state.servers.push({name:name.trim(),address:address.trim()});save(state);render();notify('Сервер добавлен в этом браузере');
   });
   render();
 }
 // Skin preview selection is stored locally.
 document.querySelectorAll('#skins .card').forEach(card=>{
   const button=card.querySelector('button');if(!button)return;
   const name=card.querySelector('h3')?.textContent||'Skin';
   button.textContent=state.skin===name?'Выбран':'Примерить';
   button.addEventListener('click',()=>{
     state.skin=name;save(state);
     document.querySelectorAll('#skins .card button').forEach(b=>b.textContent='Примерить');
     button.textContent='Выбран';notify('Выбран скин: '+name+' (только превью)');
   });
 });
 // Clearly explain the limits of local demo data.
 const footer=document.querySelector('.footer');
 if(footer){const note=document.createElement('div');note.textContent='Настройки и добавленные серверы хранятся только в локальном хранилище этого браузера.';note.style.marginTop='6px';footer.append(note)}
})();
/* Install prompt and offline support; requires HTTPS hosting (for example GitHub Pages). */
(()=> {
 let deferredPrompt=null;
 const header=document.querySelector('.top');
 if(header){
  const install=document.createElement('button');
  install.className='btn';install.textContent='Установить';install.hidden=true;
  header.append(install);
  window.addEventListener('beforeinstallprompt',event=>{
   event.preventDefault();deferredPrompt=event;install.hidden=false;
  });
  install.addEventListener('click',async()=>{
   if(!deferredPrompt){notifyInstall('Установка доступна через меню браузера: «Добавить на главный экран».');return}
   deferredPrompt.prompt();await deferredPrompt.userChoice;deferredPrompt=null;install.hidden=true;
  });
  window.addEventListener('appinstalled',()=>{install.hidden=true;notifyInstall('FlyLauncher добавлен на устройство')});
 }
 if('serviceWorker' in navigator && location.protocol==='https:'){
  window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
 }
 function notifyInstall(message){if(typeof window.toast==='function')window.toast(message)}
})();

/* Local launcher profiles: separate settings per profile, no account credentials. */
(()=> {
 const KEY='flylauncher-demo-v1';
 const read=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}')}catch{return {}}};
 const write=s=>localStorage.setItem(KEY,JSON.stringify(s));
 const state=read();
 state.profiles=Array.isArray(state.profiles)?state.profiles:[{id:'default',name:'Основной'}];
 state.activeProfile=state.activeProfile||state.profiles[0].id;
 const section=document.getElementById('profile');
 if(!section)return;
 const card=section.querySelector('.card');
 if(!card)return;
 const panel=document.createElement('div');
 panel.className='sectionhead';
 panel.innerHTML='<h2>Локальные профили</h2><span class="muted">Хранятся на этом устройстве</span>';
 const manager=document.createElement('div');
 manager.className='card';
 manager.style.marginTop='12px';
 const select=document.createElement('select');
 select.className='search';
 select.setAttribute('aria-label','Активный профиль');
 const actions=document.createElement('div');
 actions.className='actions';
 const add=document.createElement('button');add.className='btn primary';add.textContent='＋ Создать профиль';
 const rename=document.createElement('button');rename.className='btn';rename.textContent='Переименовать';
 const remove=document.createElement('button');remove.className='btn';remove.textContent='Удалить';
 const status=document.createElement('p');status.className='muted';status.textContent='Профили — локальные пресеты интерфейса. Они не являются аккаунтами Minecraft.';
 function render(){
  select.replaceChildren();
  state.profiles.forEach(p=>{const o=document.createElement('option');o.value=p.id;o.textContent=p.name;select.append(o)});
  select.value=state.activeProfile;
  remove.disabled=state.profiles.length<2;
  rename.disabled=!state.profiles.length;
  write(state);
 }
 select.addEventListener('change',()=>{
  state.activeProfile=select.value;write(state);
  status.textContent='Активный профиль: '+(state.profiles.find(p=>p.id===select.value)?.name||'');
 });
 add.addEventListener('click',()=>{
  const name=prompt('Название нового профиля:');
  if(!name?.trim())return;
  if(state.profiles.some(p=>p.name.toLowerCase()===name.trim().toLowerCase())){status.textContent='Профиль с таким названием уже существует.';return}
  const id='p-'+Date.now().toString(36);
  state.profiles.push({id,name:name.trim()});state.activeProfile=id;render();
  status.textContent='Профиль создан. Настройки приложения пока общие для всех профилей.';
 });
 rename.addEventListener('click',()=>{
  const p=state.profiles.find(x=>x.id===state.activeProfile);if(!p)return;
  const name=prompt('Новое название профиля:',p.name);
  if(!name?.trim())return;
  p.name=name.trim();render();status.textContent='Название профиля обновлено.';
 });
 remove.addEventListener('click',()=>{
  if(state.profiles.length<2)return;
  const p=state.profiles.find(x=>x.id===state.activeProfile);if(!p)return;
  if(!confirm('Удалить профиль «'+p.name+'»?'))return;
  state.profiles=state.profiles.filter(x=>x.id!==p.id);state.activeProfile=state.profiles[0].id;
  render();status.textContent='Профиль удалён.';
 });
 actions.append(add,rename,remove);
 manager.append(select,actions,status);
 card.after(panel,manager);
 render();
})();


/* Per-profile game-version presets. Selection is metadata only; no game files are downloaded. */
(()=> {
 const KEY='flylauncher-demo-v1';
 const read=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}')}catch{return {}}};
 const write=s=>localStorage.setItem(KEY,JSON.stringify(s));
 const state=read();
 const section=document.getElementById('versions');
 const list=document.getElementById('versionlist');
 if(!section||!list)return;
 const versions=[
  {id:'vanilla-1.21.11',label:'Vanilla · 1.21.11'},
  {id:'optifine-1.21.4',label:'OptiFine · 1.21.4'},
  {id:'flyvisuals-1.21.11',label:'FlyVisuals · 1.21.11'}
 ];
 const profileId=()=>state.activeProfile||'default';
 state.versionByProfile=state.versionByProfile||{};
 const active=()=>state.versionByProfile[profileId()]||'';
 const status=document.createElement('div');
 status.className='notice';
 status.style.marginTop='12px';
 status.setAttribute('aria-live','polite');
 const render=()=>{
  list.querySelectorAll('[data-version-select]').forEach(b=>b.remove());
  list.querySelectorAll('.tag[data-version-active]').forEach(t=>t.remove());
  const selected=active();
  list.querySelectorAll('.item').forEach((row,index)=>{
   const v=versions[index];if(!v)return;
   const b=document.createElement('button');
   b.className='btn'+(selected===v.id?' primary':'');
   b.dataset.versionSelect='1';
   b.textContent=selected===v.id?'Выбрана':'Выбрать';
   b.addEventListener('click',()=>{
    state.versionByProfile[profileId()]=v.id;write(state);render();
    status.textContent='Для профиля выбрана конфигурация '+v.label+'. Игровые файлы не загружались.';
   });
   row.append(b);
   if(selected===v.id){const tag=document.createElement('span');tag.className='tag';tag.dataset.versionActive='1';tag.textContent='АКТИВНА';row.append(tag)}
  });
  const current=versions.find(v=>v.id===selected);
  status.textContent=current?'Активная конфигурация для текущего профиля: '+current.label+'.':'Для текущего профиля версия ещё не выбрана.';
 };
 section.append(status);
 render();
 const profileSelect=document.querySelector('#profile select[aria-label="Активный профиль"]');
 profileSelect?.addEventListener('change',render);
})();


/* Verified user-supplied downloads. HTTPS + SHA-256 are required; no bundled client URLs. */
(()=> {
 const section=document.getElementById('downloads');
 if(!section)return;
 const panel=document.createElement('div');
 panel.className='card';panel.style.marginTop='14px';
 const heading=document.createElement('h3');heading.textContent='Загрузить файл по проверенной ссылке';
 const explanation=document.createElement('p');
 explanation.textContent='Укажи официальную HTTPS-ссылку и ожидаемый SHA-256. Файл сохранится только после совпадения контрольной суммы. Сервер должен разрешать CORS.';
 const form=document.createElement('form');form.className='list';
 const field=(labelText,placeholder,type='text')=>{
  const wrap=document.createElement('label');wrap.className='muted';wrap.textContent=labelText;
  const input=document.createElement('input');input.className='search';input.placeholder=placeholder;input.type=type;input.required=true;
  wrap.append(input);form.append(wrap);return input;
 };
 const url=field('HTTPS-ссылка','https://example.org/file.zip','url');
 const filename=field('Имя сохраняемого файла','client.zip');
 const hash=field('SHA-256 (64 символа)','64-значная hex-сумма');
 const submit=document.createElement('button');submit.className='btn primary';submit.type='submit';submit.textContent='Проверить и скачать';
 const status=document.createElement('p');status.className='notice';status.setAttribute('role','status');status.textContent='Ожидает ссылку и контрольную сумму.';
 const progress=document.createElement('progress');progress.max=100;progress.value=0;progress.style.width='100%';progress.hidden=true;
 form.append(submit);panel.append(heading,explanation,form,progress,status);section.append(panel);
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  let parsed;
  try{parsed=new URL(url.value)}catch{status.textContent='Некорректная ссылка.';return}
  if(parsed.protocol!=='https:'){status.textContent='Разрешены только HTTPS-ссылки.';return}
  const expected=hash.value.trim().toLowerCase();
  if(!/^[a-f0-9]{64}$/.test(expected)){status.textContent='SHA-256 должен содержать ровно 64 шестнадцатеричных символа.';return}
  const safeName=filename.value.trim().replace(/[\\/\\\\<>:"|?*]/g,'_');
  if(!safeName){status.textContent='Укажи имя файла.';return}
  submit.disabled=true;progress.hidden=false;progress.value=0;
  status.textContent='Загружаю файл…';
  try{
   const response=await fetch(parsed.href,{mode:'cors',credentials:'omit',redirect:'error'});
   if(!response.ok)throw new Error('HTTP '+response.status);
   const total=Number(response.headers.get('content-length'))||0;
   let blob;
   if(response.body&&response.body.getReader){
    const reader=response.body.getReader(),chunks=[];let loaded=0;
    while(true){const part=await reader.read();if(part.done)break;chunks.push(part.value);loaded+=part.value.byteLength;if(total)progress.value=Math.min(99,loaded/total*100)}
    blob=new Blob(chunks,{type:response.headers.get('content-type')||'application/octet-stream'});
   }else{blob=await response.blob()}
   status.textContent='Проверяю SHA-256…';
   const digest=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
   const actual=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
   if(actual!==expected)throw new Error('Контрольная сумма не совпала. Файл не сохранён.');
   const objectUrl=URL.createObjectURL(blob),link=document.createElement('a');
   link.href=objectUrl;link.download=safeName;document.body.append(link);link.click();link.remove();
   setTimeout(()=>URL.revokeObjectURL(objectUrl),60000);
   progress.value=100;status.textContent='SHA-256 совпал. Загрузка передана браузеру: '+safeName;
   const history=JSON.parse(localStorage.getItem('flylauncher-download-history')||'[]');
   history.unshift({name:safeName,url:parsed.href,sha256:actual,at:new Date().toISOString(),bytes:blob.size});
   localStorage.setItem('flylauncher-download-history',JSON.stringify(history.slice(0,30)));
   renderHistory();
  }catch(error){status.textContent='Не удалось скачать: '+(error?.message||'ошибка сети')+'. Возможны ограничения CORS или сервера.'}
  finally{submit.disabled=false}
 });
})();


/* True per-profile preferences for launcher switches. */
(()=> {
 const KEY='flylauncher-demo-v1';
 const read=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}')}catch{return {}}};
 const write=s=>localStorage.setItem(KEY,JSON.stringify(s));
 const state=read();
 state.profileOptions=state.profileOptions||{};
 const selector=()=>document.querySelector('#profile select[aria-label="Активный профиль"]');
 const profile=()=>state.activeProfile||selector()?.value||'default';
 const switches=Array.from(document.querySelectorAll('input[type="checkbox"]'));
 const getOptions=()=>state.profileOptions[profile()]||{};
 function apply(){
  const opts=getOptions();
  switches.forEach((el,i)=>{const k='switch_'+i;if(typeof opts[k]==='boolean')el.checked=opts[k]});
  const note=document.getElementById('profile-options-status');
  if(note)note.textContent='Настройки переключателей загружены для профиля: '+(selector()?.selectedOptions[0]?.textContent||'Основной');
 }
 switches.forEach((el,i)=>{
  el.addEventListener('change',()=>{
   const id=profile();state.profileOptions[id]=state.profileOptions[id]||{};
   state.profileOptions[id]['switch_'+i]=el.checked;write(state);
   if(typeof window.toast==='function')window.toast('Настройка сохранена в текущем профиле');
  });
 });
 const sel=selector();
 if(sel)sel.addEventListener('change',()=>{state.activeProfile=sel.value;write(state);apply()});
 const status=document.createElement('p');status.id='profile-options-status';status.className='muted';
 const manager=document.querySelector('#profile .card + .sectionhead + .card');
 if(manager)manager.append(status);
 apply();
})();


/* Per-profile appearance controls: accent palette and contrast mode. */
(()=> {
 const KEY='flylauncher-demo-v1';
 const read=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}')}catch{return {}}};
 const write=s=>localStorage.setItem(KEY,JSON.stringify(s));
 const state=read();state.appearance=state.appearance||{};
 const profile=()=>state.activeProfile||'default';
 const section=document.getElementById('settings');if(!section)return;
 const panel=document.createElement('div');panel.className='card';panel.style.marginTop='14px';
 const title=document.createElement('h3');title.textContent='Оформление текущего профиля';
 const desc=document.createElement('p');desc.textContent='Цвет акцента и режим контраста сохраняются отдельно для каждого локального профиля.';
 const row=document.createElement('div');row.className='list';
 const accentLabel=document.createElement('label');accentLabel.className='muted';accentLabel.textContent='Цвет акцента';
 const accent=document.createElement('input');accent.type='color';accent.value='#54b8ff';accent.style.width='100%';accent.style.height='44px';
 accentLabel.append(accent);
 const modeLabel=document.createElement('label');modeLabel.className='muted';modeLabel.textContent='Режим интерфейса';
 const mode=document.createElement('select');mode.className='search';
 [['dark','Тёмный'],['contrast','Повышенный контраст']].forEach(([v,t])=>{const o=document.createElement('option');o.value=v;o.textContent=t;mode.append(o)});
 modeLabel.append(mode);
 const reset=document.createElement('button');reset.className='btn';reset.textContent='Сбросить оформление';
 const note=document.createElement('p');note.className='muted';note.setAttribute('aria-live','polite');
 row.append(accentLabel,modeLabel,reset,note);panel.append(title,desc,row);
 const diag=section.querySelector('.sectionhead:last-of-type');
 if(diag)diag.before(panel);else section.append(panel);
 function apply(){
  const pref=state.appearance[profile()]||{accent:'#54b8ff',mode:'dark'};
  accent.value=/^#[0-9a-f]{6}$/i.test(pref.accent)?pref.accent:'#54b8ff';
  mode.value=pref.mode==='contrast'?'contrast':'dark';
  document.documentElement.style.setProperty('--blue',accent.value);
  document.body.classList.toggle('high-contrast',mode.value==='contrast');
  note.textContent='Оформление загружено для профиля '+profile()+'.';
 }
 function save(){
  state.appearance[profile()]={accent:accent.value,mode:mode.value};write(state);apply();
  if(typeof window.toast==='function')window.toast('Оформление сохранено в текущем профиле');
 }
 accent.addEventListener('input',save);mode.addEventListener('change',save);
 reset.addEventListener('click',()=>{delete state.appearance[profile()];write(state);apply();});
 const style=document.createElement('style');
 style.textContent='.high-contrast{--line:#8299b3!important;--text:#fff!important;--muted:#d2e0ef!important}.high-contrast .card,.high-contrast .side,.high-contrast .main{border-color:#8299b3}.high-contrast .nav{color:#e6f0fb}';
 document.head.append(style);
 document.querySelector('#profile select[aria-label="Активный профиль"]')?.addEventListener('change',apply);
 apply();
})();


/* Portable local backup and restore for launcher preferences. */
(()=> {
 const KEY='flylauncher-demo-v1', HISTORY='flylauncher-download-history';
 const section=document.getElementById('settings');if(!section)return;
 const panel=document.createElement('div');panel.className='card';panel.style.marginTop='14px';
 const title=document.createElement('h3');title.textContent='Резервная копия настроек';
 const info=document.createElement('p');info.textContent='Экспортируй локальные профили, версии, переключатели, серверы и оформление в JSON. Пароли и Microsoft-токены не сохраняются.';
 const actions=document.createElement('div');actions.className='actions';
 const exportBtn=document.createElement('button');exportBtn.className='btn primary';exportBtn.textContent='Экспортировать настройки';
 const importBtn=document.createElement('button');importBtn.className='btn';importBtn.textContent='Импортировать JSON';
 const file=document.createElement('input');file.type='file';file.accept='application/json,.json';file.hidden=true;
 const status=document.createElement('p');status.className='muted';status.setAttribute('aria-live','polite');
 exportBtn.addEventListener('click',()=>{
  const data={format:'flylauncher-local-backup',version:1,createdAt:new Date().toISOString(),settings:JSON.parse(localStorage.getItem(KEY)||'{}')};
  const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
  const href=URL.createObjectURL(blob),a=document.createElement('a');a.href=href;a.download='flylauncher-settings-backup.json';a.click();URL.revokeObjectURL(href);
  status.textContent='Резервная копия подготовлена.';
 });
 importBtn.addEventListener('click',()=>file.click());
 file.addEventListener('change',async()=>{
  const chosen=file.files?.[0];if(!chosen)return;
  try{
   if(chosen.size>1024*1024)throw new Error('Файл больше 1 МБ.');
   const data=JSON.parse(await chosen.text());
   if(data.format!=='flylauncher-local-backup'||data.version!==1||!data.settings||typeof data.settings!=='object'||Array.isArray(data.settings))throw new Error('Неподдерживаемый формат резервной копии.');
   if(!confirm('Заменить локальные настройки данными из резервной копии?'))return;
   localStorage.setItem(KEY,JSON.stringify(data.settings));
   status.textContent='Настройки восстановлены. Перезагрузи страницу, чтобы применить всё оформление и профили.';
  }catch(e){status.textContent='Импорт не выполнен: '+e.message}
  finally{file.value=''}
 });
 actions.append(exportBtn,importBtn);panel.append(title,info,actions,file,status);
 section.append(panel);
})();


/* Client catalogue with explicit integration states; never imply unverified compatibility. */
(()=> {
 const section=document.getElementById('visuals');if(!section)return;
 const panel=document.createElement('div');panel.className='card';panel.style.marginTop='14px';
 const title=document.createElement('h3');title.textContent='Статусы интеграций';
 const intro=document.createElement('p');intro.textContent='Статусы показывают готовность именно этого прототипа, а не поддержку со стороны разработчиков клиента.';
 const items=[
  ['FlyVisuals','Источник загрузки не подтверждён','ОЖИДАЕТ ОФИЦИАЛЬНЫЙ ИСТОЧНИК'],
  ['Minecraft Java','Установка и запуск ещё не реализованы','НЕ РЕАЛИЗОВАНО'],
  ['Microsoft Account','OAuth и безопасное хранение токенов не подключены','НЕ РЕАЛИЗОВАНО'],
  ['Minecraft Bedrock','Совместимость не заявляется','НЕ ПОДТВЕРЖДЕНО']
 ];
 const list=document.createElement('div');list.className='list';
 items.forEach(([name,description,state])=>{
  const row=document.createElement('div');row.className='item';
  const body=document.createElement('div');body.className='grow';
  const heading=document.createElement('b');heading.textContent=name;
  const detail=document.createElement('small');detail.textContent=description;
  const tag=document.createElement('span');tag.className='tag';tag.textContent=state;
  body.append(heading,detail);row.append(body,tag);list.append(row);
 });
 panel.append(title,intro,list);section.append(panel);
})();


/* Real, read-only environment diagnostics for the current device/browser. */
(()=> {
 const section=document.getElementById('settings');if(!section)return;
 const button=[...section.querySelectorAll('button')].find(b=>b.textContent.includes('Проверить систему'));
 if(!button)return;
 const panel=document.createElement('div');panel.className='card';panel.style.marginTop='14px';
 const heading=document.createElement('h3');heading.textContent='Результаты проверки устройства';
 const list=document.createElement('div');list.className='list';
 const note=document.createElement('p');note.className='muted';note.setAttribute('aria-live','polite');note.textContent='Нажми «Проверить систему», чтобы проверить возможности браузера.';
 panel.append(heading,list,note);button.after(panel);
 const row=(name,value,ok)=>{
  const item=document.createElement('div');item.className='item';
  const label=document.createElement('div');label.className='grow';label.textContent=name;
  const tag=document.createElement('span');tag.className='tag';tag.textContent=value;
  if(!ok)tag.style.color='#f0c27b';
  item.append(label,tag);list.append(item);
 };
 button.addEventListener('click',()=>{
  list.replaceChildren();
  const secure=window.isSecureContext;
  row('Защищённый контекст',secure?'Доступен':'Нужен HTTPS',secure);
  row('Локальное хранилище',(()=>{try{localStorage.setItem('__fly_test','1');localStorage.removeItem('__fly_test');return 'Работает'}catch{return 'Недоступно'}})(),true);
  row('Web Crypto SHA-256',crypto?.subtle?.digest?'Доступен':'Недоступен',!!crypto?.subtle?.digest);
  row('Service Worker','serviceWorker' in navigator?'Поддерживается':'Не поддерживается','serviceWorker' in navigator);
  row('Установка PWA','BeforeInstallPrompt' in window?'Поддерживается браузером':'Зависит от браузера и условий',true);
  row('Память устройства',navigator.deviceMemory?navigator.deviceMemory+' ГБ (оценка)':'Не сообщает',true);
  row('Сеть',navigator.onLine?'Онлайн':'Офлайн',navigator.onLine);
  row('Игровой запуск','Не подключён',false);
  row('Microsoft OAuth','Не подключён',false);
  note.textContent='Проверка завершена. Это диагностика браузера, не проверка Minecraft или игровых файлов.';
 });
})();


/* Official Mojang Java version catalogue. Metadata only; game binaries remain distributed by Mojang. */
(()=> {
 const section=document.getElementById('versions');if(!section)return;
 const panel=document.createElement('div');panel.className='card';panel.style.marginTop='14px';
 const head=document.createElement('div');head.className='row';
 const title=document.createElement('h3');title.textContent='Официальный каталог Minecraft Java';
 const badge=document.createElement('span');badge.className='tag';badge.textContent='MOJANG META';
 head.append(title,badge);
 const explain=document.createElement('p');explain.textContent='Список версий загружается напрямую из официального манифеста Mojang. Здесь показываются метаданные, а не скачанные игровые файлы.';
 const latest=document.createElement('div');latest.className='notice';latest.textContent='Загружаю официальный список версий…';
 const list=document.createElement('div');list.className='list';list.style.marginTop='10px';
 const link=document.createElement('a');link.href='https://www.minecraft.net/en-us/download';link.target='_blank';link.rel='noopener noreferrer';link.className='btn primary';link.textContent='Открыть официальный установщик Minecraft';
 const source=document.createElement('p');source.className='muted';source.textContent='Источник: piston-meta.mojang.com · Только официальный установщик Minecraft выполняет установку и авторизацию.';
 panel.append(head,explain,latest,list,link,source);section.append(panel);
 const manifest='https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
 const escapeText=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 async function load(){
  try{
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
   let response;
   try{response=await fetch(manifest,{cache:'no-store',signal:controller.signal})}finally{clearTimeout(timer)}
   if(!response.ok)throw new Error('HTTP '+response.status);
   const data=await response.json();
   if(!Array.isArray(data.versions)||!data.latest)throw new Error('Некорректный манифест');
   latest.textContent='Последний релиз: '+data.latest.release+' · Последний снапшот: '+data.latest.snapshot;
   list.replaceChildren();
   data.versions.filter(v=>v.type==='release').slice(0,12).forEach(v=>{
    const row=document.createElement('div');row.className='item';
    const info=document.createElement('div');info.className='grow';
    const name=document.createElement('b');name.textContent=v.id;
    const date=document.createElement('small');date.textContent='Релиз · '+new Date(v.releaseTime).toLocaleDateString();
    const state=document.createElement('span');state.className='tag';state.textContent=v.id===data.latest.release?'ПОСЛЕДНИЙ':'RELEASE';
    info.append(name,date);row.append(info,state);list.append(row);
   });
   source.textContent='Манифест обновлён: '+new Date().toLocaleString()+' · Источник: официальный сервер Mojang.';
  }catch(error){
   latest.textContent='Не удалось получить список версий ('+(error.name==='AbortError'?'тайм-аут':error.message)+'). Проверь интернет или открой официальный сайт.';
  }
 }
 load();
 const refresh=document.createElement('button');refresh.className='btn';refresh.textContent='Обновить список';refresh.addEventListener('click',load);panel.insertBefore(refresh,link);
})();

/* Electron-only cache for official Mojang version metadata. Does not download game binaries. */
(()=>{
 const section=document.getElementById('versions');
 if(!section||!window.flyLauncherDesktop)return;
 const panel=document.createElement('div');panel.className='card';panel.style.marginTop='12px';
 const title=document.createElement('h3');title.textContent='Локальный каталог для Desktop';
 const desc=document.createElement('p');desc.textContent='Сохраняет JSON-метаданные последнего релиза в папку данных приложения. Игровой JAR, библиотеки и Java здесь не скачиваются.';
 const save=document.createElement('button');save.className='btn primary';save.textContent='Сохранить метаданные последнего релиза';
 const status=document.createElement('p');status.className='notice';status.setAttribute('role','status');status.textContent='Проверяю локальный кэш…';
 const list=document.createElement('div');list.className='list';
 panel.append(title,desc,save,status,list);section.append(panel);
 async function refresh(){
  try{
   const result=await window.flyLauncherDesktop.getMinecraftMetadataStatus();
   list.replaceChildren();
   if(!result.versions.length){status.textContent='Локальный кэш пока пуст.';return}
   status.textContent='Сохранено метаданных версий: '+result.versions.length;
   result.versions.forEach(v=>{
    const row=document.createElement('div');row.className='item';
    const name=document.createElement('b');name.textContent=v.id;
    const detail=document.createElement('small');detail.textContent=(v.bytes/1024).toFixed(1)+' KB · '+new Date(v.modifiedAt).toLocaleString();
    const info=document.createElement('div');info.className='grow';info.append(name,detail);row.append(info);list.append(row);
   });
  }catch(e){status.textContent='Не удалось прочитать кэш: '+e.message}
 }
 save.addEventListener('click',async()=>{
  save.disabled=true;status.textContent='Получаю официальный манифест и сверяю SHA-1…';
  try{
   const result=await window.flyLauncherDesktop.cacheLatestMinecraftMetadata();
   status.textContent='Метаданные релиза '+result.id+' сохранены в папку данных FlyLauncher.';
   await refresh();
  }catch(e){status.textContent='Ошибка сохранения: '+e.message}
  finally{save.disabled=false}
 });
 refresh();
})();

/* Electron-only official Minecraft Java client JAR download with Mojang SHA-1 verification. */
(()=>{
 const section=document.getElementById('versions');
 if(!section||!window.flyLauncherDesktop?.downloadLatestMinecraftClient)return;
 const panel=document.createElement('div');panel.className='card';panel.style.marginTop='12px';
 const title=document.createElement('h3');title.textContent='Загрузить клиент Minecraft Java';
 const description=document.createElement('p');
 description.textContent='Загружает клиентский JAR последнего стабильного релиза напрямую с CDN Mojang и проверяет размер и SHA-1 по официальному JSON. Это только один компонент игры: библиотеки, ресурсы, Java и авторизация пока не устанавливаются.';
 const button=document.createElement('button');button.className='btn primary';button.textContent='Скачать официальный client.jar';
 const status=document.createElement('p');status.className='notice';status.setAttribute('role','status');status.textContent='Готов к загрузке (только Desktop-версия).';
 panel.append(title,description,button,status);section.append(panel);
 button.addEventListener('click',async()=>{
  button.disabled=true;status.textContent='Загружаю клиентский JAR с CDN Mojang и проверяю SHA-1…';
  try{
   const result=await window.flyLauncherDesktop.downloadLatestMinecraftClient();
   status.textContent='Проверка успешна: Minecraft '+result.id+' · '+(result.bytes/1024/1024).toFixed(1)+' MB. Сохранено в данных приложения.';
  }catch(error){status.textContent='Загрузка не завершена: '+(error?.message||'неизвестная ошибка')}
  finally{button.disabled=false}
 });
})();

/* Electron-only verified Mojang asset and ordinary library downloader. */
(()=>{
 const section=document.getElementById('versions');
 if(!section||!window.flyLauncherDesktop?.downloadCoreDependencies)return;
 const panel=document.createElement('div');panel.className='card';panel.style.marginTop='12px';
 const title=document.createElement('h3');title.textContent='Загрузить ресурсы и библиотеки';
 const description=document.createElement('p');
 description.textContent='Скачивает индекс и объекты ресурсов Mojang, а также обычные библиотеки для текущей ОС. Каждый файл проверяется по SHA-1 и размеру. Нативные библиотеки и Java Runtime пока пропускаются.';
 const button=document.createElement('button');button.className='btn primary';button.textContent='Загрузить ресурсы и библиотеки';
 const status=document.createElement('p');status.className='notice';status.setAttribute('role','status');status.textContent='Готово к загрузке (только Desktop-версия).';
 panel.append(title,description,button,status);section.append(panel);
 button.addEventListener('click',async()=>{
  button.disabled=true;status.textContent='Загружаю файлы по манифесту Mojang. Это может занять время и место на диске…';
  try{
   const r=await window.flyLauncherDesktop.downloadCoreDependencies();
   status.textContent='Minecraft '+r.id+': ресурсов '+r.assetCount+' (новых '+r.assetsDownloaded+', уже были '+r.assetsReused+'); библиотек новых '+r.librariesDownloaded+', уже были '+r.librariesReused+'. Пропущено нативных библиотек: '+r.nativeLibrariesSkipped+'.';
  }catch(e){status.textContent='Загрузка остановлена: '+(e?.message||'ошибка')}
  finally{button.disabled=false}
 });
})();

/* Electron-only launch configuration builder; does not start the game. */
(()=>{
 const section=document.getElementById('versions');
 if(!section||!window.flyLauncherDesktop?.buildLaunchConfig)return;
 const panel=document.createElement('div');panel.className='card';panel.style.marginTop='12px';
 const title=document.createElement('h3');title.textContent='Подготовить конфигурацию запуска';
 const desc=document.createElement('p');desc.textContent='Собирает JVM/game arguments из официальных version metadata и classpath. Сам Minecraft не запускается: Microsoft OAuth и проверка лицензии ещё не подключены.';
 const button=document.createElement('button');button.className='btn';button.textContent='Сформировать launch-config.json';
 const status=document.createElement('p');status.className='notice';status.setAttribute('role','status');status.textContent='Сначала скачай client.jar, Java Runtime и подготовь библиотеки.';
 panel.append(title,desc,button,status);section.append(panel);
 button.addEventListener('click',async()=>{
  button.disabled=true;status.textContent='Формирую аргументы запуска…';
  try{
   const r=await window.flyLauncherDesktop.buildLaunchConfig();
   status.textContent='Конфигурация для '+r.version+' создана. Main class: '+r.mainClass+' · JVM args: '+r.jvmArgumentCount+' · game args: '+r.gameArgumentCount+'. Путь: '+r.path+'. Игра не запускалась.';
  }catch(e){status.textContent='Не удалось подготовить конфигурацию: '+(e?.message||'ошибка')}
  finally{button.disabled=false}
 });
})();

/* Electron-only native library preparation and classpath metadata. */
(()=>{
 const section=document.getElementById('versions');
 if(!section||!window.flyLauncherDesktop?.prepareNativeLibraries)return;
 const panel=document.createElement('div');panel.className='card';panel.style.marginTop='12px';
 const title=document.createElement('h3');title.textContent='Нативные библиотеки и classpath';
 const desc=document.createElement('p');desc.textContent='Загружает OS-совместимые native JAR из официальных Maven-репозиториев, проверяет SHA-1, безопасно распаковывает архивы и сохраняет classpath.json. Это подготовка файлов, не запуск игры.';
 const button=document.createElement('button');button.className='btn primary';button.textContent='Подготовить библиотеки';
 const status=document.createElement('p');status.className='notice';status.setAttribute('role','status');status.textContent='Доступно только в Desktop-сборке.';
 panel.append(title,desc,button,status);section.append(panel);
 button.addEventListener('click',async()=>{
  button.disabled=true;status.textContent='Загружаю и распаковываю native-библиотеки…';
  try{
   const r=await window.flyLauncherDesktop.prepareNativeLibraries();
   status.textContent='Minecraft '+r.id+' · скачано '+r.downloaded+', повторно использовано '+r.reused+' · native архивов '+r.nativeArchives+', распаковано '+r.extracted+' · classpath entries '+r.classpathEntries+'. Сохранён classpath.json.';
  }catch(e){status.textContent='Не удалось подготовить библиотеки: '+(e?.message||'ошибка')}
  finally{button.disabled=false}
 });
})();

/* Electron-only Mojang Java runtime installer, with per-file integrity checks. */
(()=>{
 const section=document.getElementById('versions');
 if(!section||!window.flyLauncherDesktop?.installJavaRuntime)return;
 const panel=document.createElement('div');panel.className='card';panel.style.marginTop='12px';
 const title=document.createElement('h3');title.textContent='Установить Java Runtime';
 const desc=document.createElement('p');desc.textContent='Определяет компонент Java из метаданных Minecraft, выбирает сборку для этой ОС и загружает файлы с проверкой SHA-1. На macOS/Linux создаются безопасные относительные символические ссылки; Windows пока их пропускает. Установка не означает, что запуск игры уже готов.';
 const button=document.createElement('button');button.className='btn primary';button.textContent='Установить Java для последнего релиза';
 const status=document.createElement('p');status.className='notice';status.setAttribute('role','status');status.textContent='Доступно только в Desktop-сборке.';
 panel.append(title,desc,button,status);section.append(panel);
 button.addEventListener('click',async()=>{
  button.disabled=true;status.textContent='Получаю официальный runtime manifest и загружаю Java…';
  try{
   const r=await window.flyLauncherDesktop.installJavaRuntime();
   status.textContent='Minecraft '+r.gameVersion+' · '+r.component+(r.majorVersion?' (Java '+r.majorVersion+')':'')+' · '+r.osKey+'. Файлов: новых '+r.downloaded+', уже были '+r.reused+'. Ссылок создано '+r.linksCreated+', повторно использовано '+r.linksReused+', пропущено '+r.skippedLinks+'. '+(r.complete?'Java executable найден.':'Runtime пока неполный; запуск не включён.');
  }catch(e){status.textContent='Установка Java не завершена: '+(e?.message||'ошибка')}
  finally{button.disabled=false}
 });
})();

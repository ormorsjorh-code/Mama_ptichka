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
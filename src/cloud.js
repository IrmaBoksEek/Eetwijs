'use strict';
(function(){
 const config=window.EETWIJS_CONFIG||{};
 const gate=$('#gate'), shell=$('#app-shell'), authBody=$('#auth-body'), authMessage=$('#auth-message'), syncNotice=$('#sync-notice'), syncStatus=$('#sync-status');
 let sb=null, snapshot=null, revision=null, ready=false, busy=false, pending=false, failed=false, conflict=false, refreshing=false, generation=0, editEpoch=0, authMode='login', authBusy=false, recovery=false, entering=false;
 function message(msg=''){authMessage.textContent=msg}
 function errorMessage(err){const m=String(err?.message||err||'Onbekende fout');if(m.includes('INVALID_INVITATION'))return 'De uitnodigingscode klopt niet, is verlopen of is al gebruikt.';if(m.includes('ALREADY_MEMBER'))return 'Dit account is al gekoppeld aan een huishouding.';if(m.includes('HOUSEHOLD_FULL'))return 'Jullie huishouding heeft al twee leden.';if(m.includes('Invalid login credentials'))return 'Inloggen is niet gelukt. Controleer je e-mailadres en wachtwoord.';if(m.includes('Email not confirmed'))return 'Bevestig eerst je e-mailadres via de mail.';if(m.includes('Failed to fetch'))return 'Geen verbinding. Controleer je internetverbinding en projectinstellingen.';return m;}
 function showGate(){gate.classList.remove('hide');shell.classList.add('hide');}
 function showApp(){gate.classList.add('hide');shell.classList.remove('hide');}
 function authForm(mode='login'){
  authMode=mode;showGate();message();
  let signup=mode==='signup', reset=mode==='reset';
  authBody.innerHTML='<h1>'+(signup?'Maak je eigen account':reset?'Wachtwoord vergeten?':'Welkom bij Eetwijs')+'</h1><p>'+(signup?'Registreer je eigen e-mailadres. Daarna kun je een huishouding maken of met een code koppelen.':reset?'We sturen je een link om je wachtwoord te herstellen.':'Log in met je eigen account om jullie planning en jouw registraties te openen.')+'</p><form id="auth-form"><div class="field"><label for="email">E-mailadres</label><input id="email" name="email" type="email" required autocomplete="email"></div>'+(!reset?'<div class="field"><label for="password">Wachtwoord</label><input id="password" name="password" type="password" minlength="'+(signup?8:1)+'" required autocomplete="'+(signup?'new-password':'current-password')+'"></div>':'')+'<button class="primary" type="submit">'+(signup?'Registreren':reset?'Herstellink versturen':'Inloggen')+'</button></form><div class="row">'+(mode!=='login'?'<button type="button" class="plain" data-auth="login">Naar inloggen</button>':'<button type="button" class="plain" data-auth="signup">Registreren</button><button type="button" class="plain" data-auth="reset">Wachtwoord vergeten</button>')+'</div>';
  $('#auth-form').onsubmit=async e=>{e.preventDefault();if(authBusy)return;authBusy=true;let d=Object.fromEntries(new FormData(e.target));message('Even geduld…');try{
   if(signup){const {data,error}=await sb.auth.signUp({email:d.email,password:d.password,options:{emailRedirectTo:location.href.split('#')[0].split('?')[0]}});if(error)throw error;if(data.session){await enter()}else{authForm('login');message('Controleer je inbox en bevestig je e-mailadres. Log daarna in.')}} 
   else if(reset){const {error}=await sb.auth.resetPasswordForEmail(d.email,{redirectTo:location.href.split('#')[0].split('?')[0]});if(error)throw error;message('Als het account bestaat, ontvang je een herstellink.')}
   else{const {error}=await sb.auth.signInWithPassword({email:d.email,password:d.password});if(error)throw error;await enter()}
  }catch(err){message(errorMessage(err))}finally{authBusy=false}};
 }
 async function rpc(name,args={}){const {data,error}=await sb.rpc(name,args);if(error)throw error;return data;}
 function recoveryForm(){recovery=true;ready=false;showGate();message('');authBody.innerHTML='<h1>Nieuw wachtwoord</h1><form id="recovery-form"><div class="field"><label for="newpass">Nieuw wachtwoord (minimaal 8 tekens)</label><input id="newpass" type="password" autocomplete="new-password" minlength="8" required></div><button class="primary" type="submit">Wachtwoord wijzigen</button></form>';$('#recovery-form').onsubmit=async e=>{e.preventDefault();try{const {error}=await sb.auth.updateUser({password:$('#newpass').value});if(error)throw error;recovery=false;await enter()}catch(err){message(errorMessage(err))}}}
 function householdForm(){showGate();message('');authBody.innerHTML='<h1>Jullie huishouding</h1><p>Maak een huishouding voor jullie tweeën, of gebruik een uitnodigingscode van je partner.</p><form id="create-household"><div class="field"><label for="myrole">Wie ben jij?</label><select id="myrole" name="role"><option>Irma</option><option>Tijmen</option></select></div><button class="primary" type="submit">Huishouding aanmaken</button></form><div class="rule"></div><form id="join-household"><div class="field"><label for="joincode">Uitnodigingscode</label><input id="joincode" name="code" required placeholder="Code van je partner" autocomplete="off"></div><button class="secondary" type="submit">Huishouding koppelen</button></form><button type="button" data-auth="logout" class="plain">Uitloggen</button>';
  $('#create-household').onsubmit=async e=>{e.preventDefault();if(authBusy)return;authBusy=true;try{message('Huishouding aanmaken…');await rpc('ew_create',{p_role:$('#myrole').value});await enter(true)}catch(err){message(errorMessage(err))}finally{authBusy=false}};
  $('#join-household').onsubmit=async e=>{e.preventDefault();if(authBusy)return;const code=$('#joincode').value.trim();if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(code)){message('Vul de volledige uitnodigingscode in.');return}authBusy=true;try{message('Uitnodiging controleren…');await rpc('ew_join',{p_code:code});await enter()}catch(err){message(errorMessage(err))}finally{authBusy=false}};
 }
 function setSync(text,kind=''){syncStatus.textContent=text;syncNotice.classList.toggle('hide',!kind);syncNotice.classList.toggle('sync-error',kind==='error');syncNotice.innerHTML=kind?'<strong>'+esc(text)+'</strong>'+(kind==='error'?'<div class="sync-bar">'+btn('Opnieuw proberen','retry','','secondary')+btn('Exporteer onopgeslagen back-up','export','','secondary')+btn('Vernieuw vanaf database','refresh','','secondary')+'</div>':''):''}
 function loadSnapshot(s){snapshot=s;revision=s.revision;active=s.role;db=EetModel.unpack(s);ready=true;pending=false;failed=false;conflict=false;setSync('Gesynchroniseerd');showApp();render();}
 async function enter(seed=false){
  if(entering||recovery)return;entering=true;showGate();message('Gegevens ophalen…');try{let s=await rpc('ew_read');if(!s.member){householdForm();return}
   // Confirmed account role is set by the database, never by a browser profile switch.
   loadSnapshot(s);message();if(seed&&db.foods.length===0){db.foods=migrate(blank()).foods;queueSave();render()}
  }catch(err){showGate();authBody.innerHTML='<h1>Verbinding niet gelukt</h1><p>Controleer of de Supabase-migratie is uitgevoerd en probeer opnieuw.</p><button class="primary" data-auth="enter">Opnieuw verbinden</button><button class="plain" data-auth="logout">Uitloggen</button>';message(errorMessage(err))}finally{entering=false}
 }
 function queueSave(){if(!ready)return;editEpoch++;pending=true;if(conflict){setSync('Gegevens zijn op een ander apparaat gewijzigd. Exporteer eerst je onopgeslagen wijzigingen en vernieuw daarna.','error');return}failed=false;setSync('Wijzigingen opslaan…','pending');if(!busy)void flush()}
 async function flush(){
  if(!ready||busy||!pending||conflict)return;busy=true;pending=false;const g=generation,p=EetModel.pack(db,active);try{
   const next=await rpc('ew_save',{p_revision:revision,p_private:p.private,p_shared:p.shared});
   if(g!==generation)return;revision=next;failed=false;
   if(!pending)setSync('Gesynchroniseerd');
  }catch(err){if(g!==generation)return;pending=true;failed=true;conflict=String(err?.message||'').includes('REVISION_CONFLICT');setSync(conflict?'Er is een nieuwere wijziging op een ander apparaat. Exporteer je onopgeslagen gegevens en vernieuw daarna.':'Opslaan mislukt: '+errorMessage(err)+' Je wijzigingen staan nog in dit tabblad.','error')}
  finally{if(g===generation){busy=false;if(pending&&!failed&&!conflict)void flush()}}
 }
 async function refresh(explicit=false){
  if(!ready||busy||refreshing)return;
  if(pending&&!explicit)return;
  if(pending&&explicit&&!confirm('Onopgeslagen wijzigingen op dit apparaat worden vervangen door de databaseversie. Exporteer eerst een back-up als je ze wilt bewaren. Doorgaan?'))return;
  if($('#dialog').open)return;
  refreshing=true;const g=generation, epoch=editEpoch;try{const s=await rpc('ew_read');if(g!==generation||epoch!==editEpoch||!ready||busy||$('#dialog').open||(!explicit&&pending))return;
   if(!s.member){ready=false;showGate();householdForm();return}
   if(explicit||s.revision!==revision||snapshot?.invite!==s.invite||JSON.stringify(snapshot?.partner?.insights)!==JSON.stringify(s.partner?.insights)){loadSnapshot(s)}
   if(explicit)toast('Gegevens vernieuwd')
  }catch(err){if(explicit)setSync('Vernieuwen mislukt: '+errorMessage(err),'error')}finally{refreshing=false}
 }
 async function logout(){
  if(busy){toast('Wacht tot de gegevens zijn opgeslagen.');return}
  if(pending&&!confirm('Er zijn onopgeslagen gegevens. Exporteer eerst een back-up. Toch uitloggen?'))return;
  const {error}=await sb.auth.signOut({scope:'local'});if(error){if(ready)toast(errorMessage(error));else message(errorMessage(error));return}
  clearSession();authForm();
 }
 function clearSession(){generation++;if($('#dialog').open)$('#dialog').close();ready=false;pending=false;busy=false;failed=false;conflict=false;snapshot=null;revision=null;db={version:2,foods:[],plans:[],logs:[],shopping:[],settings:{shareInsights:{}}};$('#content').innerHTML='';showGate();}
 function householdHtml(){
  if(snapshot?.partner)return '<p>Gekoppeld aan '+other()+'. Jullie delen de eetbibliotheek, avondmaaltijden en boodschappen.</p>';
  if(snapshot?.invite)return '<p>Laat '+other()+' een eigen account registreren en deze eenmalige code invoeren. De code verloopt na 48 uur. Deel de code alleen met je partner.</p><code class="code-box">'+esc(snapshot.invite)+'</code>'+btn('Code kopiëren','copyinvite','','secondary')+' '+btn('Nieuwe code','renewinvite','','secondary');
  return '<p>Er is nog geen actieve uitnodiging.</p>'+btn('Nieuwe code aanmaken','renewinvite','','secondary')
 }
 async function renewInvite(){if(!ready||busy||pending||refreshing){toast('Wacht tot de synchronisatie klaar is.');return}try{refreshing=true;const epoch=editEpoch,g=generation;await rpc('ew_renew_invite');const s=await rpc('ew_read');if(g===generation&&epoch===editEpoch&&!pending&&!busy&&!$('#dialog').open){loadSnapshot(s);toast('Nieuwe uitnodiging aangemaakt')}}catch(err){toast(errorMessage(err))}finally{refreshing=false}}
 async function copyInvite(){if(!snapshot?.invite)return;try{await navigator.clipboard.writeText(snapshot.invite);toast('Uitnodigingscode gekopieerd')}catch{toast('Selecteer en kopieer de code handmatig.')}}
 window.eetCloud={queueSave,refresh,retry:()=>{if(conflict){toast('Exporteer en vernieuw eerst; opnieuw opslaan zou een andere wijziging overschrijven.');return}failed=false;if(pending)void flush();else void refresh(true)},logout,householdHtml,renewInvite,copyInvite};
 authBody.addEventListener('click',e=>{let b=e.target.closest('[data-auth]');if(!b)return;const a=b.dataset.auth;if(a==='logout')void logout();else if(a==='enter')void enter();else authForm(a)});
 window.addEventListener('beforeunload',e=>{if(ready&&(pending||busy)){e.preventDefault();e.returnValue=''}});
 async function start(){
  if(!config.url||!config.key||!window.eetSupabaseCreate){authBody.innerHTML='<h1>Database nog niet ingesteld</h1><p>Configureer Supabase en bouw Eetwijs via GitHub Actions. Zie README.md voor de stappen.</p>';return;}
  try{
   sb=window.eetSupabaseCreate(config.url,config.key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
   // Never await network calls inside the callback: the SDK may still hold its auth lock.
   sb.auth.onAuthStateChange((event,session)=>{if(event==='PASSWORD_RECOVERY'){setTimeout(recoveryForm,0)}else if(event==='SIGNED_OUT'){setTimeout(()=>{clearSession();authForm()},0)}else if(event==='INITIAL_SESSION'){
    setTimeout(()=>{if(recovery)return;if(session)void enter();else authForm()},0)
   }});
   setInterval(()=>{if(ready&&!busy&&!pending&&!$('#dialog').open)void refresh(false)},12000);
   document.addEventListener('visibilitychange',()=>{if(!document.hidden&&ready&&!pending)void refresh(false)});
  }catch(err){authBody.innerHTML='<h1>Databaseverbinding niet gelukt</h1>';message(errorMessage(err))}
 }
 void start();
})();

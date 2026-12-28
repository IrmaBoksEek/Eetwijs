(function(root){
 const copy=x=>JSON.parse(JSON.stringify(x));
 const list=x=>Array.isArray(x)?x:[];
 const obj=x=>x&&typeof x==='object'&&!Array.isArray(x)?x:{};
 const own=(x,k)=>Object.prototype.hasOwnProperty.call(x,k);
 const pick=(x,fields)=>Object.fromEntries(fields.filter(k=>own(x,k)).map(k=>[k,x[k]]));
 const roleOk=x=>x==='Irma'||x==='Tijmen';
 const foodKeys=['id','name','cat','taste','energy','icon','variation','ingredients','example','replacedExample','recipeBase'];
 const planKeys=['id','name','date','meal','foodId','notes','scope','owner','variants'];
 const logKeys=['id','name','date','meal','time','foodId','notes','feeling','sourcePlanId','shared','owner','scope'];
 function pack(db,role){
  const preferences={},personalNotes={};
  for(const f of list(db.foods)){if(f.preferences?.[role])preferences[f.id]=f.preferences[role];if(f.personalNotes?.[role])personalNotes[f.id]=f.personalNotes[role];}
  return {private:{plans:list(db.plans).filter(p=>p.scope!=='shared'&&p.owner===role).map(p=>({...pick(p,planKeys),owner:role,scope:'private'})),logs:list(db.logs).filter(l=>l.owner===role).map(l=>({...pick(l,logKeys),owner:role,scope:'private',shared:l.shared===true})),preferences,personalNotes,shareInsights:db.settings?.shareInsights?.[role]===true},shared:{foods:list(db.foods).map(f=>pick(f,foodKeys)),plans:list(db.plans).filter(p=>p.scope==='shared'&&p.meal==='Avondeten').map(p=>pick(p,planKeys)),shopping:list(db.shopping).map(x=>pick(x,['id','name','done']))}};
 }
 function unpack(snapshot){
  const role=snapshot.role,other=role==='Irma'?'Tijmen':'Irma';
  if(!roleOk(role))throw Error('Ongeldig profiel');
  const p=obj(snapshot.private),s=obj(snapshot.shared),partner=obj(snapshot.partner);
  const foods=list(s.foods).map(f=>({...pick(f,foodKeys),preferences:{[role]:obj(p.preferences)[f.id]||'Nog niet beoordeeld',[other]:obj(partner.preferences)[f.id]||'Nog niet beoordeeld'},personalNotes:{[role]:obj(p.personalNotes)[f.id]||''}}));
  const privatePlans=list(p.plans).map(x=>({...pick(x,planKeys),scope:'private',owner:role}));
  const plans=list(s.plans).filter(x=>x.meal==='Avondeten'&&x.scope==='shared').map(x=>pick(x,planKeys));
  const privateLogs=list(p.logs).map(x=>({...pick(x,logKeys),owner:role,scope:'private'}));
  const otherLogs=list(partner.logs).filter(x=>x.shared===true).map(x=>({...pick(x,['id','name','date','meal','time']),owner:other,shared:true}));
  return {version:2,foods:ensureIngredients(upgradeExamples(foods)),plans:[...plans,...privatePlans],logs:[...privateLogs,...otherLogs],shopping:list(s.shopping).map(x=>pick(x,['id','name','done'])),settings:{active:role,shareInsights:{[role]:p.shareInsights===true,[other]:!!partner.insights}},partnerSummary:partner.insights||null};
 }
 // An imported local backup contains data of both profiles. Only the current account's private records are imported.
 // Shared library/plans/list are merged by id; existing cloud entries win on conflicts.
 function importOwn(current,backup,role){
  const next=copy(current), b=copy(backup);
  const ids=(arr)=>new Set(arr.map(x=>x.id));
  const merge=(a,b)=>{const seen=ids(a);return [...a,...b.filter(x=>!seen.has(x.id))]};
  const remap=new Map();
  for(const f of list(b.foods)){
    // Preserve known cloud records; example dishes introduced by each local version can have different IDs.
    let existing=next.foods.find(x=>x.id===f.id)||next.foods.find(x=>x.example&&f.example&&x.name.toLowerCase()===f.name.toLowerCase()&&x.cat===f.cat);
    if(existing){remap.set(f.id,existing.id);if(!existing.preferences?.[role]||existing.preferences[role]==='Nog niet beoordeeld')existing.preferences={...existing.preferences,[role]:f.preferences?.[role]||'Nog niet beoordeeld'};if(!existing.personalNotes?.[role]&&f.personalNotes?.[role])existing.personalNotes={...existing.personalNotes,[role]:f.personalNotes[role]};continue}
    remap.set(f.id,f.id);
    next.foods.push({...pick(f,foodKeys),preferences:{[role]:f.preferences?.[role]||'Nog niet beoordeeld'},personalNotes:{[role]:f.personalNotes?.[role]||''}});
  }
  function mapped(x,keys){const out=pick(x,keys);if(out.foodId&&remap.has(out.foodId))out.foodId=remap.get(out.foodId);return out;}
  next.plans=merge(next.plans,list(b.plans).filter(x=>x.scope==='shared'&&x.meal==='Avondeten'||x.owner===role&&x.scope!=='shared').map(x=>mapped(x,planKeys)));
  next.logs=merge(next.logs,list(b.logs).filter(x=>x.owner===role).map(x=>({...mapped(x,logKeys),owner:role,shared:false})));
  next.shopping=merge(next.shopping,list(b.shopping).map(x=>pick(x,['id','name','done'])));
  // Never import a partner's tastes, personal notes or sharing consent; no automatic registration shares.
  next.foods=ensureIngredients(upgradeExamples(next.foods));
  return next;
 }
 function backupOwn(db,role){const p=pack(db,role);return {version:2,foods:db.foods.map(f=>({...pick(f,foodKeys),preferences:{[role]:f.preferences?.[role]},personalNotes:{[role]:f.personalNotes?.[role]}})),plans:[...p.shared.plans,...p.private.plans],logs:p.private.logs,shopping:p.shared.shopping,settings:{active:role,shareInsights:{[role]:false}}};}
 // Taste exclusions affect recommendations only, never manual planning or logging.
 const ingredientCategory='Ingrediënt';
 const norm=x=>String(x??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 // Explicit Dutch food word variants; don't stem compounds or merge distinct products.
 const singularGroups={tomaat:['tomaten'],aardappel:['aardappels','aardappelen'],ui:['uien'],ei:['eieren'],wortel:['wortels','wortelen'],courgette:['courgettes'],champignon:['champignons'],aardbei:['aardbeien'],appel:['appels','appelen'],paprika:['paprikas',"paprika's"],banaan:['bananen'],komkommer:['komkommers'],druif:['druiven'],peer:['peren'],sperzieboon:['sperziebonen'],boon:['bonen'],linze:['linzen'],noot:['noten'],walnoot:['walnoten'],amandel:['amandelen'],cashewnoot:['cashewnoten'],pinda:["pinda's",'pindas'],erwt:['erwten'],citroen:['citroenen'],sinaasappel:['sinaasappels','sinaasappelen'],avocado:["avocado's",'avocados'],aubergine:['aubergines'],radijs:['radijzen'],biet:['bieten'],prei:['preien'],spruit:['spruiten'],pruim:['pruimen'],perzik:['perziken'],framboos:['frambozen'],'blauwe bes':['blauwe bessen'],kers:['kersen'],mango:["mango's",'mangos'],kiwi:["kiwi's",'kiwis'],olijf:['olijven'],paddenstoel:['paddenstoelen'],vis:['vissen'],kip:['kippen'],gehaktbal:['gehaktballen'],boterham:['boterhammen'],cracker:['crackers'],biscuitje:['biscuitjes'],koekje:['koekjes']};
 const wordKeys=new Map(Object.entries(singularGroups).flatMap(([one,many])=>[one,...many].map(word=>[norm(word),one])));
 const ingredientKey=x=>wordKeys.get(norm(x))||norm(x);
 const ingredientName=x=>wordKeys.get(norm(x))||String(x??'').trim();
 function terms(s){return String(s??'').split(/[,;\n]+/).map(norm).filter(Boolean);}
 function containsTerm(text,term){
  const normalized=norm(text);if(!normalized||!term)return false;
  const key=ingredientKey(term), variants=[term,key,...(singularGroups[key]||[]).map(norm),term+'s',term+'en'];
  if(term.endsWith('s')&&term.length>3)variants.push(term.slice(0,-1));
  return variants.some(t=>(' '+normalized+' ').includes(' '+t+' '));
 }
 function components(food){
  if(food.cat===ingredientCategory||food.replacedExample)return [];
  const seen=new Set();return String(food.ingredients??'').split(/[,;\n]+/).map(x=>x.trim()).filter(x=>{const key=ingredientKey(x);if(!key||seen.has(key))return false;seen.add(key);return true;}).map(ingredientName);
 }
 function standalone(food){const c=components(food);return !food.replacedExample&&food.cat!==ingredientCategory&&(c.length===0||c.length===1&&ingredientKey(c[0])===ingredientKey(food.name));}
 function isIngredientIdentity(f){return !!f?.id&&!f.replacedExample&&(f.cat===ingredientCategory||standalone(f));}
 function ingredientGroup(foods,f){return isIngredientIdentity(f)?list(foods).filter(x=>isIngredientIdentity(x)&&ingredientKey(x.name)===ingredientKey(f.name)):[f];}
 function ingredientRecord(foods,name){
  const key=ingredientKey(name), all=list(foods);
  const exact=all.filter(f=>f.cat===ingredientCategory&&ingredientKey(f.name)===key);
  return exact.find(f=>norm(f.name)===key)||exact[0]||all.find(f=>f.cat===ingredientCategory&&terms(f.ingredients).some(t=>ingredientKey(t)===key))||all.find(f=>standalone(f)&&ingredientKey(f.name)===key);
 }
 function duplicateIngredient(foods,f){const selected=ingredientRecord(foods,f.name);return f.cat===ingredientCategory&&selected?.cat===ingredientCategory&&selected.id!==f.id&&ingredientKey(selected.name)===ingredientKey(f.name);}
 function tasteValues(foods,f,role){return [...new Set(ingredientGroup(foods,f).map(x=>x?.preferences?.[role]).filter(x=>x&&x!=='Nog niet beoordeeld'))];}
 function tasteConflict(foods,f,role){return tasteValues(foods,f,role).length>1;}
 function tastePreference(foods,f,role){const values=tasteValues(foods,f,role);if(values.includes('Niet mijn smaak'))return 'Niet mijn smaak';if(values.length>1)return 'Nog niet beoordeeld';return values[0]||'Nog niet beoordeeld';}
 function setTaste(foods,f,role,value){for(const x of ingredientGroup(foods,f)){if(x)x.preferences={...x.preferences,[role]:value};}}
 function ensureIngredients(foods){
  const result=[...foods];
  for(const f of foods){
   for(const name of components(f)){
    if(ingredientRecord(result,name))continue;
    const key=ingredientKey(name);let id='ingredient-'+encodeURIComponent(key);let i=0;while(result.some(x=>x.id===id))id='ingredient-'+encodeURIComponent(key)+'-'+(++i);
    result.push({id,name:ingredientName(name),cat:ingredientCategory,taste:'Neutraal',energy:'Direct klaar',icon:'🥕',ingredients:'',variation:'',preferences:{},personalNotes:{},example:false});
   }
  }return result;
 }
 function dislikedTerms(foods,people){return [...new Set(list(foods).filter(f=>!f.replacedExample&&(f.cat===ingredientCategory||standalone(f))&&people.some(p=>tastePreference(foods,f,p)==='Niet mijn smaak')).flatMap(f=>[norm(f.name),...(f.cat===ingredientCategory?terms(f.ingredients):[])]).filter(Boolean))];}
 function matchesDislike(text,foods,people){return dislikedTerms(foods,people).some(term=>containsTerm(text,term));}
 function canSuggest(food,foods,people){return !food.replacedExample&&food.cat!==ingredientCategory&&!people.some(p=>tastePreference(foods,food,p)==='Niet mijn smaak'||components(food).some(name=>{const f=ingredientRecord(foods,name);return f&&tastePreference(foods,f,p)==='Niet mijn smaak';}))&&!matchesDislike([food.name,food.ingredients].join(' '),foods,people);}
 function saveDislikes(foods, names, role, makeId){
  for(const name of String(names??'').split(/[,;\n]+/).map(x=>x.trim()).filter(Boolean)){
   let f=ingredientRecord(foods,name);
   if(!ingredientKey(name))continue;
   if(!f){f={id:makeId(),name:ingredientName(name),cat:ingredientCategory,taste:'Neutraal',energy:'Direct klaar',icon:'🥕',ingredients:'',variation:'',preferences:{},personalNotes:{},example:false};foods.push(f);}
   setTaste(foods,f,role,'Niet mijn smaak');
  }
 }
 // Each example has one concrete identity; no automatic transfer of old ambiguous tastes.
 const exampleReplacements={
  'Water of thee':[
   ['Water','Drinken','Neutraal','Direct klaar','💧','','water'],
   ['Thee','Drinken','Neutraal','Direct klaar','☕','','thee'],
   ['IJsthee','Drinken','Zoet','Direct klaar','🧊','','ijsthee']],
  'Pasta bolognese':[['Pasta met: gehakt, tomatensaus, ui, wortel, courgette','Avondeten','Hartig','Bereiden','🍝','','pasta,gehakt,tomatensaus,ui,wortel,courgette']],
  'Koekje bij de thee':[['Biscuitje','Tussendoortje','Zoet','Direct klaar','🍪','','biscuitje']],
  'Yoghurt met fruit en muesli':[['Yoghurt met aardbeien en muesli','Ontbijt','Zoet','Een paar minuten','🥣','','yoghurt,aardbeien,muesli']],
  'Rijst met kip en groenten':[
   ['Rijst met: kip, broccoli','Avondeten','Hartig','Bereiden','🍚','','rijst,kip,broccoli'],
   ['Rijst met: kip, paprika','Avondeten','Hartig','Bereiden','🍚','','rijst,kip,paprika']],
  'Soep met brood':[['Tomatensoep met brood','Lunch','Hartig','Bereiden','🥣','','tomaten,bouillon,ui,brood']],
  'Chips':[
   ['Naturelchips','Tussendoortje','Hartig','Direct klaar','🥔','','aardappelchips,zout'],
   ['Paprikachips','Tussendoortje','Hartig','Direct klaar','🥔','','aardappelchips,paprika']],
  'Chocolade':[
   ['Melkchocolade','Tussendoortje','Zoet','Direct klaar','🍫','','melkchocolade'],
   ['Pure chocolade','Tussendoortje','Zoet','Direct klaar','🍫','','pure chocolade']]
 };
 function recipeFields(base,raw){const b=String(base??'').trim();const extra=components({ingredients:raw}).filter(n=>ingredientKey(n)!==ingredientKey(b));if(!b||!norm(b)||!extra.length)return null;return {recipeBase:b,name:b+' met: '+extra.join(', '),ingredients:[b,...extra].join(', ')};}
 function concreteExampleRows(row){return exampleReplacements[row[0]]||[row];}
 function upgradeExamples(foods){
  const result=[...foods];
  // Retain original IDs, their preferences and notes, and all historical references.
  for(const old of foods){
   const replacements=(old.example===true||old.name==='Water of thee'&&old.cat==='Drinken')&&old.replacedExample===undefined&&Object.hasOwn(exampleReplacements,old.name)?exampleReplacements[old.name]:null;
   if(!replacements)continue;
   const i=result.indexOf(old);result[i]={...old,replacedExample:true};
   replacements.forEach(([name,cat,taste,energy,icon,variation,ingredients],idx)=>{
    const matching=result.find(f=>(norm(f.name)===norm(name)||name==='Thee'&&norm(f.name)==='warme thee'||name==='IJsthee'&&norm(f.name)==='iced tea')&&f.cat===cat&&!f.replacedExample);
    if(matching)return;
    const id=old.id+'-concreet-'+(idx+1);
    if(result.some(f=>f.id===id))return;
    result.push({id,name,cat,taste,energy,icon,variation,ingredients,...(name.includes(' met: ')?{recipeBase:name.split(' met: ')[0]}:{}),example:true,preferences:{Irma:'Nog niet beoordeeld',Tijmen:'Nog niet beoordeeld'},personalNotes:{}});
   });
  }
  return result;
 }
 root.EetModel={pack,unpack,importOwn,backupOwn,ingredientCategory,canSuggest,matchesDislike,saveDislikes,concreteExampleRows,upgradeExamples,components,ingredientRecord,ensureIngredients,recipeFields,ingredientKey,ingredientName,duplicateIngredient,tastePreference,setTaste,tasteConflict};
})(globalThis);

(function(root){
 const copy=x=>JSON.parse(JSON.stringify(x));
 const list=x=>Array.isArray(x)?x:[];
 const obj=x=>x&&typeof x==='object'&&!Array.isArray(x)?x:{};
 const own=(x,k)=>Object.prototype.hasOwnProperty.call(x,k);
 const pick=(x,fields)=>Object.fromEntries(fields.filter(k=>own(x,k)).map(k=>[k,x[k]]));
 const roleOk=x=>x==='Irma'||x==='Tijmen';
 const foodKeys=['id','name','cat','taste','energy','icon','variation','ingredients','example'];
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
  return {version:2,foods,plans:[...plans,...privatePlans],logs:[...privateLogs,...otherLogs],shopping:list(s.shopping).map(x=>pick(x,['id','name','done'])),settings:{active:role,shareInsights:{[role]:p.shareInsights===true,[other]:!!partner.insights}},partnerSummary:partner.insights||null};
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
  return next;
 }
 function backupOwn(db,role){const p=pack(db,role);return {version:2,foods:db.foods.map(f=>({...pick(f,foodKeys),preferences:{[role]:f.preferences?.[role]},personalNotes:{[role]:f.personalNotes?.[role]}})),plans:[...p.shared.plans,...p.private.plans],logs:p.private.logs,shopping:p.shared.shopping,settings:{active:role,shareInsights:{[role]:false}}};}
 // Taste exclusions affect recommendations only, never manual planning or logging.
 const ingredientCategory='Ingrediënt';
 const norm=x=>String(x??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 function terms(s){return String(s??'').split(/[,;\n]+/).map(norm).filter(Boolean);}
 function containsTerm(text,term){
  const normalized=norm(text);if(!normalized||!term)return false;
  const variants=[term,term+'s',term+'en'];
  if(term.endsWith('s')&&term.length>3)variants.push(term.slice(0,-1));
  return variants.some(t=>(' '+normalized+' ').includes(' '+t+' '));
 }
 function dislikedTerms(foods,people){return [...new Set(list(foods).filter(f=>f.cat===ingredientCategory&&people.some(p=>f.preferences?.[p]==='Niet mijn smaak')).flatMap(f=>[norm(f.name),...terms(f.ingredients)]).filter(Boolean))];}
 function matchesDislike(text,foods,people){return dislikedTerms(foods,people).some(term=>containsTerm(text,term));}
 function canSuggest(food,foods,people){return food.cat!==ingredientCategory&&!people.some(p=>food.preferences?.[p]==='Niet mijn smaak')&&!matchesDislike([food.name,food.ingredients].join(' '),foods,people);}
 function saveDislikes(foods, names, role, makeId){
  for(const name of String(names??'').split(/[,;\n]+/).map(x=>x.trim()).filter(Boolean)){
   let f=foods.find(f=>f.cat===ingredientCategory&&norm(f.name)===norm(name));
   if(!norm(name))continue;
   if(!f){f={id:makeId(),name,cat:ingredientCategory,taste:'Neutraal',energy:'Direct klaar',icon:'🥕',ingredients:'',variation:'',preferences:{},personalNotes:{},example:false};foods.push(f);}
   f.preferences={...f.preferences,[role]:'Niet mijn smaak'};
  }
 }
 root.EetModel={pack,unpack,importOwn,backupOwn,ingredientCategory,canSuggest,matchesDislike,saveDislikes};
})(globalThis);

import type {SchedulePdf} from './share-pdf.ts';
import {monthDates,weekday,plusDays} from './engine.ts';
export function monthlyScheduleDates(month:string){const dates=monthDates(month);while(weekday(dates[0])!==1)dates.unshift(plusDays(dates[0],-1));while(weekday(dates.at(-1)!)!==0)dates.push(plusDays(dates.at(-1)!,1));return dates;}
const reportDates=(data:SchedulePdf)=>monthlyScheduleDates(data.month).filter(date=>!data.startsOn||date>=data.startsOn);
export function monthlyBoundaryNote(data:SchedulePdf){const dates=reportDates(data),format=(date:string)=>date.split('-').reverse().join('/');return 'Semanas completas de '+format(dates[0])+' a '+format(dates.at(-1)!)+(data.startsOn?'. Folgas: total a partir de 14/12, sem contar janeiro.':'. Folgas: total somente do mês selecionado.')+(data.previewDates?.length?' * Dias com asterisco: prévia não salva do próximo mês.':'');}
export const hasIntermittentGroup=(people:SchedulePdf['people'])=>people.some(person=>person.group==='Motoristas intermitentes'||person.group==='Ajudantes intermitentes'||person.group==='Motoristas transferidores');
export function deliveryGroupTotalLabel(group:string,people:SchedulePdf['people']){
 if(group==='Motoristas transferidores'||group==='Motoristas intermitentes'||group==='Ajudantes intermitentes')return group+' escalados';
 if(group==='Motoristas'||group==='Ajudantes')return group+(people.some(person=>person.group===group+' intermitentes')?' regulares':'')+' escalados';
 return null;
}
export function scheduleGroupTotal(people:SchedulePdf['people'],day:SchedulePdf['days'][number]|undefined,group:string){
 if(!day||!Object.values(day.entries).some(cell=>cell.mode!=='UNASSIGNED'))return '-';
 const members=people.filter(person=>person.group===group);
 if(group.endsWith(' intermitentes')&&!members.some(person=>day.entries[person.id]))return '-';
 return String(members.filter(person=>day.entries[person.id]?.mode==='AVAILABLE').length);
}
export function monthlyScheduleModel(data:SchedulePdf){
 const dates=reportDates(data),dayMap=new Map(data.days.map(d=>[d.date,d]));
 const rows=[...data.people].sort((a,b)=>a.order-b.order||a.name.localeCompare(b.name,'pt-BR')).map(person=>{const cells=dates.map(date=>{const source=dayMap.get(date)?.entries[person.id],mode=source?.mode||'UNASSIGNED',code=mode==='AVAILABLE'?'E':mode==='REST'?'F':mode==='HOLIDAY'?'Fer':mode==='CLOSED'?'DOM':mode==='UNAVAILABLE'?source?.vacation?'Fér':'I':'-';return {mode,code};});return {person,cells,rest:cells.filter((c,i)=>dates[i].startsWith(data.month.slice(0,7))&&(c.mode==='REST'||c.mode==='CLOSED'||c.mode==='HOLIDAY')).length};});
 return {dates,rows,available:dates.map((_,i)=>rows.filter(r=>r.cells[i].mode==='AVAILABLE').length)};
}
export async function renderMonthlySchedulePdf(data:SchedulePdf,providedLibrary?:typeof window.PDFLib){
 const library=providedLibrary||(typeof window!=='undefined'?window.PDFLib:undefined);if(!library)throw Error('O gerador de PDF não foi carregado. Atualize a página.');const model=monthlyScheduleModel(data);if(!model.rows.length||!model.rows.some(r=>r.cells.some((c,i)=>model.dates[i].startsWith(data.month.slice(0,7))&&c.mode!=='UNASSIGNED')))throw Error('Não há dias programados neste mês para gerar o PDF.');
 const {PDFDocument,StandardFonts,rgb}=library,doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold),W=1190.55,H=841.89,M=28,TW=W-2*M,NW=242,TOTAL=40,CW=(TW-NW-TOTAL)/model.dates.length;
 const ink=rgb(.13,.18,.25),muted=rgb(.39,.44,.51),navy=rgb(.07,.16,.27),border=rgb(.84,.87,.91),soft=rgb(.96,.97,.98),white=rgb(1,1,1),colors={AVAILABLE:{bg:rgb(.89,.96,.92),fg:rgb(.08,.35,.24)},REST:{bg:rgb(1,.93,.94),fg:rgb(.65,.12,.2)},CLOSED:{bg:rgb(.89,.94,1),fg:rgb(.10,.30,.59)},HOLIDAY:{bg:rgb(1,.96,.78),fg:rgb(.43,.30,.02)},UNAVAILABLE:{bg:rgb(.94,.95,.97),fg:rgb(.37,.41,.48)},UNASSIGNED:{bg:rgb(.96,.97,.98),fg:rgb(.43,.47,.53)}};
 const clean=(value:string)=>[...String(value).normalize('NFC').replace(/[–—]/g,'-').replace(/\s+/g,' ')].map(c=>{try{font.encodeText(c);return c;}catch{return '?';}}).join('');
 const fit=(value:string,width:number,size:number,strong=false)=>{let n=size;const f=strong?bold:font;while(n>6.3&&f.widthOfTextAtSize(clean(value),n)>width)n-=.15;return n;};let page!:ReturnType<typeof doc.addPage>,y=0;
 const text=(value:string,x:number,top:number,size=9,strong=false,color=ink,width?:number)=>{const n=width?fit(value,width,size,strong):size;page.drawText(clean(value),{x,y:top-n,size:n,font:strong?bold:font,color});};
 const centered=(value:string,x:number,top:number,width:number,size=9,strong=false,color=ink)=>{const n=fit(value,width-4,size,strong),f=strong?bold:font;text(value,x+(width-f.widthOfTextAtSize(clean(value),n))/2,top,n,strong,color);};
 const box=(x:number,top:number,width:number,height:number,color=white)=>page.drawRectangle({x,y:top-height,width,height,color,borderColor:border,borderWidth:.4});
 const month=new Date(data.month+'T12:00:00Z').toLocaleDateString('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'}),monthTitle=month.charAt(0).toUpperCase()+month.slice(1),stamp=data.status==='DRAFT'?'RASCUNHO':data.status==='APPROVED'?'APROVADA':'BLOQUEADA';
 function newPage(table=true,continued=false,section=''){page=doc.addPage([W,H]);page.drawRectangle({x:M,y:H-86,width:TW,height:58,color:navy});text('DISBECOL',M+15,H-40,20,true,white);text('Escala de '+data.area+' | '+data.unit,M+15,H-65,10,false,white,TW-195);text(stamp,W-M-145,H-43,10,true,white);text('Revisão '+data.revision,W-M-145,H-64,9,false,white);text(monthTitle+' - Quadro mensal'+(section?' - '+section:'')+(continued?' - continuação':''),M,H-99,16,true);text(data.subtitle,M,H-123,9,false,muted,TW);
  const legends=[['AVAILABLE','E = Escalado'],['REST','F = Folga'],['CLOSED','DOM = Domingo'],['HOLIDAY','Fer = Feriado'],['UNAVAILABLE','I = Indisponível / Fér = Férias'],['UNASSIGNED','- = Sem programação']] as const;for(const [i,[mode,label]]of legends.entries()){const x=M+i*TW/legends.length;box(x,H-148,12,12,colors[mode].bg);text(label,x+18,H-148,9,false,colors[mode].fg);}text(monthlyBoundaryNote(data),M,H-166,8,false,muted,TW);y=H-184;if(!table)return;
  page.drawRectangle({x:M,y:y-50,width:TW,height:50,color:navy});for(let i=0;i<model.dates.length;i+=7){const start=model.dates[i],end=model.dates[i+6],x=M+NW+i*CW;page.drawRectangle({x,y:y-14,width:7*CW,height:14,color:rgb(.12,.24,.38)});centered(start.slice(8)+'/'+start.slice(5,7)+' a '+end.slice(8)+'/'+end.slice(5,7),x,y-3,7*CW,8,true,white);}y-=14;text('COLABORADOR',M+8,y-14,9,true,white);for(const [i,date]of model.dates.entries()){const x=M+NW+i*CW;const outside=!date.startsWith(data.month.slice(0,7)),preview=data.previewDates?.includes(date);if(outside)page.drawRectangle({x,y:y-36,width:CW,height:36,color:rgb(.19,.32,.46)});centered(['DOM','SEG','TER','QUA','QUI','SEX','SÁB'][weekday(date)],x,y-5,CW,7.2,false,white);centered((outside?date.slice(8)+'/'+date.slice(5,7):date.slice(8))+(preview?'*':''),x,y-18,CW,outside?7.6:10,true,white);}centered('Folgas',W-M-TOTAL,y-7,TOTAL,8,true,white);centered(data.startsOn?'no período':'no mês',W-M-TOTAL,y-20,TOTAL,7,false,white);y-=36;
 }
 const byRole=data.area==='Entrega',splitRoles=byRole&&hasIntermittentGroup(data.people),rowHeight=byRole?17:22,groupHeight=19,totalHeight=20,dayMap=new Map(data.days.map(d=>[d.date,d]));
 const rolePage=(group:string)=>group.startsWith('Motoristas')?'Motoristas':group.startsWith('Ajudantes')?'Ajudantes':'Outros colaboradores';
 function totalRow(label:string,counts:readonly (string|number)[],combined=false){const top=y-(totalHeight-8)/2,bg=combined?rgb(.89,.94,1):soft,fg=combined?navy:muted;box(M,y,NW,totalHeight,bg);text(label.toLocaleUpperCase('pt-BR'),M+7,top,8,true,fg,NW-14);counts.forEach((count,i)=>{box(M+NW+i*CW,y,CW,totalHeight,bg);centered(String(count),M+NW+i*CW,top,CW,8,true,fg);});box(W-M-TOTAL,y,TOTAL,totalHeight,bg);y-=totalHeight;}
 let group='',section='';
 for(const [index,row] of model.rows.entries()){
  const role=row.person.group,nextSection=splitRoles?rolePage(role):'';
  if(index===0||nextSection!==section){section=nextSection;newPage(true,false,section);group='';}
  const gap=splitRoles&&group===section&&role===section+' intermitentes'?rowHeight:0;
  const extra=role===group?0:groupHeight+gap;
  const nextRole=model.rows[index+1]?.person.group;
  const totalLabel=byRole&&nextRole!==role?deliveryGroupTotalLabel(role,data.people):null;
  const combined=splitRoles&&(section==='Motoristas'||section==='Ajudantes')&&(!nextRole||rolePage(nextRole)!==section);
  if(y-rowHeight-extra-(totalLabel?totalHeight:0)-(combined?totalHeight:0)<66){newPage(true,true,section);group='';}
  if(group!==role){
   if(group)y-=gap;
   box(M,y,TW,groupHeight,soft);text(role.toLocaleUpperCase('pt-BR'),M+8,y-(groupHeight-9)/2,9,true,muted);y-=groupHeight;group=role;
  }
  box(M,y,NW,rowHeight);text(row.person.name,M+7,y-(rowHeight-9)/2,9,true,ink,NW-14);
  for(const [i,cell]of row.cells.entries()){const x=M+NW+i*CW,c=colors[cell.mode];box(x,y,CW,rowHeight,c.bg);centered(cell.code,x,y-(rowHeight-9)/2,CW,9,cell.mode!=='AVAILABLE',c.fg);}
  box(W-M-TOTAL,y,TOTAL,rowHeight,soft);centered(String(row.rest),W-M-TOTAL,y-(rowHeight-9)/2,TOTAL,9,true);y-=rowHeight;
  if(totalLabel)totalRow(totalLabel,model.dates.map(date=>scheduleGroupTotal(data.people,dayMap.get(date),role)));
  if(combined)totalRow('Total '+section+' (fixos + intermitentes)',model.dates.map(date=>{
   const day=dayMap.get(date),regular=scheduleGroupTotal(data.people,day,section),intermittent=scheduleGroupTotal(data.people,day,section+' intermitentes');
   return regular==='-'&&intermittent==='-'?'-':(Number(regular)||0)+(Number(intermittent)||0);
  }),true);
 }
 if(!byRole){if(y-20<45)newPage(true,true);totalRow('Escalados por dia',model.available);}
 const generated=new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'}),pages=doc.getPages();for(const [i,p]of pages.entries()){page=p;page.drawLine({start:{x:M,y:35},end:{x:W-M,y:35},thickness:.5,color:border});text(data.status==='DRAFT'?'Rascunho - revise antes de divulgar.':'Programação da escala.',M,26,8,false,muted);centered('Emitido em '+generated,W/2-110,26,220,8,false,muted);text((i+1)+' / '+pages.length,W-M-32,26,8,false,muted);}
 doc.setTitle('Quadro mensal - Escala de '+data.area+' - '+monthTitle);doc.setAuthor('Disbecol');doc.setSubject('Escala mensal por colaborador');return new Uint8Array(await doc.save());
}

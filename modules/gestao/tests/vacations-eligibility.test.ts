import {expect,test} from 'vitest';
import {emptyMonths,vacationAdmissionNotices,vacationIssues,vacationRestIssues,vacationRestNotices,type Vacation,type VacationState} from '../src/vacations/model';
const vacation=(extra:Partial<Vacation>={}):Vacation=>({id:'vacation',staff_id:'person',starts_on:'2027-01-04',ends_on:'2027-01-17',status:'DRAFT',accrual_start:'2026-01-01',accrual_end:'2026-12-31',entitlement_days:30,sold_days:0,notice_date:'2026-11-01',split_agreed:false,notes:'',revision:0,...extra});
function state(admission:string|null='2023-01-01'):VacationState{return {staff:[{id:'person',person_id:'directory-person',profile_id:null,name:'Pessoa exemplo',area:'Entrega',job:'Motorista',status:'ACTIVE',admission_date:admission,vacation_start:null,vacation_end:null,notes:'',revision:1}],vacations:[],unavailable:[],holidays:[],forecast:{year:2027,revision:0,source:null,months:emptyMonths()},rest_context:[]};}
function withDays(start:string,restDates:string[]=[]){const s=state();for(let i=0;i<3;i++){const date=new Date(Date.parse(start+'T12:00:00Z')+i*86400000).toISOString().slice(0,10);s.rest_context!.push({staff_id:'person',date,mode:restDates.includes(date)?'REST':'WORK',source:'DELIVERY_PLAN'});}return s;}

test.each([
 ['2027-01-07',[] ,false], // Thursday is three days before Sunday.
 ['2027-01-08',[] ,true],
 ['2027-01-09',[] ,true],
 ['2027-01-04',['2027-01-07'],false],
 ['2027-01-05',['2027-01-07'],true],
 ['2027-01-06',['2027-01-07'],true],
 ['2027-01-07',['2027-01-07'],true],
 ['2027-01-07',['2027-01-09'],true], // The person's second rest also counts.
])('início %s respeita os repousos individuais %j',(start,rests,blocked)=>{
 const s=withDays(start,rests),messages=vacationRestIssues(s,{staff_id:'person',starts_on:start});expect(messages.some(m=>m.includes('repouso'))).toBe(blocked);expect(messages.some(m=>m.includes('Faltam'))).toBe(false);
});
test('repouso de outro colaborador não bloqueia e período entre anos mantém a data exata',()=>{
 const s=withDays('2026-12-31');s.rest_context!.push({staff_id:'other',date:'2027-01-01',mode:'REST',source:'WAREHOUSE_PLAN'});expect(vacationRestIssues(s,{staff_id:'person',starts_on:'2026-12-31'})).toEqual([]);
 s.holidays.push({id:'holiday',date:'2027-01-01',name:'Ano Novo',kind:'NATIONAL',enabled:true,operates:false,confirmed:true,automatic:true,previous_saturday:false,revision:1,source_url:''});expect(vacationRestIssues(s,{staff_id:'person',starts_on:'2026-12-31'}).join(' ')).toContain('01/01/2027');
});
test('início no próprio feriado é impedido, mas feriado desativado não é aplicado',()=>{
 const s=withDays('2027-01-04');s.holidays.push({id:'holiday',date:'2027-01-04',name:'Exemplo',kind:'MUNICIPAL',enabled:true,operates:true,confirmed:true,automatic:false,previous_saturday:false,revision:1,source_url:''});expect(vacationRestIssues(s,{staff_id:'person',starts_on:'2027-01-04'}).join(' ')).toContain('coincide com o feriado');s.holidays[0].enabled=false;expect(vacationRestIssues(s,{staff_id:'person',starts_on:'2027-01-04'})).toEqual([]);
});
test('contexto desconhecido deixa conferência pendente sem impedir cadastrar férias antes do sorteio',()=>{
 const s=state(),value={staff_id:'person',starts_on:'2027-01-04'};expect(vacationRestNotices(s,value).join(' ')).toMatch(/repousos individuais de 04\/01\/2027/);expect(vacationRestIssues(s,value)).toEqual([]);expect(vacationIssues(s,vacation(),'2026-12-09')).toEqual([]);
});
test('admissão e ciclo anual coerentes não geram divergência',()=>{expect(vacationAdmissionNotices(state(),vacation())).toEqual([]);});
test('admissão ausente informa a limitação sem preencher data ou bloquear por divergência inventada',()=>{
 const s=state(null),v=vacation(),before=structuredClone(v);expect(vacationAdmissionNotices(s,v).map(n=>n.code)).toEqual(['MISSING_ADMISSION']);expect(v).toEqual(before);expect(s.staff[0].admission_date).toBeNull();
});
test('aniversário aquisitivo diferente da admissão é informativo',()=>{
 expect(vacationAdmissionNotices(state('2023-03-15'),vacation()).map(n=>n.code)).toContain('ACCRUAL_ALIGNMENT');
 const v=vacation({accrual_start:'2025-03-15',accrual_end:'2026-03-14'});expect(vacationAdmissionNotices(state('2023-03-15'),v)).toEqual([]);
});
test('período anterior à admissão, duração inconsistente e aquisição incompleta são sinalizados',()=>{
 expect(vacationAdmissionNotices(state('2027-02-01'),vacation()).map(n=>n.code)).toContain('BEFORE_ADMISSION');
 expect(vacationAdmissionNotices(state(),vacation({accrual_end:'2026-12-30'})).map(n=>n.code)).toContain('ACCRUAL_LENGTH');
 expect(vacationAdmissionNotices(state(),vacation({starts_on:'2026-12-20',ends_on:'2027-01-02'})).map(n=>n.code)).toContain('NOT_ACQUIRED');
});
test('admissão em 29/02 pede conferência do RH sem impor aniversário presumido',()=>{
 const notices=vacationAdmissionNotices(state('2024-02-29'),vacation());expect(notices.map(n=>n.code)).toContain('LEAP_DAY');expect(notices.map(n=>n.code)).not.toContain('ACCRUAL_ALIGNMENT');
});
test('menos de doze meses de admissão é informativo mesmo sem aquisitivo preenchido',()=>{expect(vacationAdmissionNotices(state('2026-06-15'),vacation({accrual_start:null,accrual_end:null})).map(n=>n.code)).toContain('NOT_ACQUIRED');});
test('divergência da admissão permanece informativa e não inventa um bloqueio de confirmação',()=>{const s=withDays('2027-01-04');s.staff[0].admission_date='2023-03-15';expect(vacationAdmissionNotices(s,vacation()).map(n=>n.code)).toContain('ACCRUAL_ALIGNMENT');expect(vacationIssues(s,vacation(),'2026-12-09')).toEqual([]);});

import fs from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

// Banco PostgreSQL isolado com as mesmas migrações e limites de acesso da Puxada.
export function createPullVehicleFixture({continuous=true}={}){
const db=new PGlite(),A='Matriz Caicó',B='Filial Pau dos Ferros';
const ids=Object.fromEntries(['admin','one','two','vehicle','otherVehicle','wrongUnit'].map(name=>[name,randomUUID()]));
const read=path=>fs.readFile(new URL('../../'+path,import.meta.url),'utf8');
const fn=(source,name)=>source.match(new RegExp('create or replace function public\\.'+name+'\\([\\s\\S]*?\\$\\$;','i'))[0];
const sql=async(query,args=[])=>(await db.query(query,args)).rows;
const rpc=async(method,path,body={},query={})=>(await sql('select public.pull_app_request($1,$2,$3,$4) data',[method,path,JSON.stringify(query),JSON.stringify(body)]))[0].data;
async function as(who){await db.exec('reset role');await sql("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||who]);await db.exec('set role authenticated');}
const command=(kind,extra={})=>({commandId:randomUUID(),deviceId:'carreta-cell',deviceSequence:1,kind,occurredAt:new Date(Date.now()-60000).toISOString(),dependsOnCommandIds:[],location:null,locationStatus:'TimedOut',...extra});
let vehicle,otherVehicle;
async function plan(plate=vehicle.id,extra={}){await as('admin');return rpc('POST','/plans',{type:'PULL',solo:false,unitId:A,vehicleId:plate,factoryId:'Fábrica exemplo',driver1Id:ids.one,driver2Id:ids.two,appointmentAt:new Date().toISOString(),weekPosition:'FIRST',...extra});}
async function clearTrips(){await db.exec("reset role;update public.pull_trips set status='CANCELLED' where status='IN_PROGRESS'");}
const hasCode=code=>error=>String(error.detail||error.message).includes(code);
return {db,A,B,ids,read,fn,sql,rpc,as,command,plan,clearTrips,get vehicle(){return vehicle;},get otherVehicle(){return otherVehicle;},async init(){
await db.exec(await read('tests/fixtures/pull-app-base.sql'));
 await db.exec("create table public.role_permissions(role text,permission_code text,primary key(role,permission_code)); create function storage.foldername(p text) returns text[] language sql immutable as $$select (string_to_array(p,'/'))[1:array_length(string_to_array(p,'/'),1)-1]$$;");
 await db.exec("insert into public.units(name) values('Matriz Caicó'),('Filial Pau dos Ferros');insert into public.pull_settings(singleton,checklist_enabled) values(true,true);insert into public.factories(name,active) values('Fábrica exemplo',true)");
 for(const [name,id]of Object.entries(ids)){
  await sql('insert into auth.users values($1)',[id]);
  const isVehicle=['vehicle','otherVehicle','wrongUnit'].includes(name),username=name==='vehicle'?'abc1d23':name==='otherVehicle'?'xyz2e34':name==='wrongUnit'?'ccc3f45':name;
  await sql('insert into public.profiles(id,username,name,role) values($1,$2,$3,$4)',[id,username,isVehicle?'Carreta '+username.toUpperCase():name,name==='admin'?'ADMIN':isVehicle?'CARRETA_PUXADA':'MOTORISTA_PUXADOR']);
  await sql('insert into public.user_units values($1,$2)',[id,name==='wrongUnit'?B:A]);if(name!=='admin')await sql('insert into public.test_permissions values($1,$2)',[id,'PULL_TRIP']);
 }
 vehicle=(await sql("insert into public.pull_vehicles(plate,carrier,active) values('ABC1D23','Transportadora',true) returning *"))[0];
 otherVehicle=(await sql("insert into public.pull_vehicles(plate,carrier,active) values('XYZ2E34','Transportadora',true) returning *"))[0];
 const stages=['START_TRIP','ARRIVE_SUPPORT_OUT','DRIVER_SWAP_OUT','ARRIVE_FACTORY','LOADING','CONFERENCE','LEAVE_FACTORY','ARRIVE_SUPPORT_RETURN','DRIVER_SWAP_RETURN','ARRIVE_UNIT'];
 for(const [i,code]of stages.entries())await sql("insert into public.pull_steps(name,step_type,sort_order,action_code,active,executor_driver,flow_type,skip_when_solo) values($1,'MAIN',$2,$1,true,$3,'PULL',$4)",[code,(i+1)*10,i<2||i>=8?1:2,[1,2,7,8].includes(i)]);
 for(const [i,code]of ['TRANSFER_START','TRANSFER_ARRIVE_BRANCH','TRANSFER_LEAVE_BRANCH','TRANSFER_ARRIVE_MATRIX'].entries())await sql("insert into public.pull_steps(name,step_type,sort_order,action_code,active,executor_driver,flow_type) values($1,'MAIN',$2,$1,true,1,'TRANSFER')",[code,(i+1)*10]);
 await db.exec("insert into public.pull_steps(name,step_type,sort_order,action_code,active,flow_type) values('Refeição','OCCURRENCE',1,'OCC_REFEICAO',true,'BOTH');insert into public.pull_checklist_questions(question,critical,active,sort_order) values('Freios estão OK?',true,true,1)");
 await db.exec(fn(await read('supabase/68_pull_checklist_sequence.sql'),'pull_checklist_requirements'));
 await db.exec(fn(await read('supabase/45_pull_plans_and_attachments.sql'),'save_pull_trip_plan'));
 await db.exec(fn(await read('supabase/77_pull_plan_week_optional_when_checklist_off.sql'),'save_pull_trip_plan'));
 await db.exec(await read('supabase/migrations/20261123171055_puxada_isolated_integration.sql'));
 await db.exec(await read('supabase/migrations/20261124112300_pull_tma_permission_access.sql'));
 await db.exec('create trigger guard_checklist before insert on public.pull_events for each row execute function public.guard_pull_checklist_step()');
 await db.exec(await read('supabase/migrations/20261130194339_pull_vehicle_phone_accounts.sql'));
 if(continuous)await db.exec(await read('supabase/migrations/20261208193701_pull_vehicle_continuous_cycle.sql'));
 // Same row-level boundary as production; all test records remain in this local database.
 for(const table of ['pull_trips','pull_trip_plans','pull_events','pull_occurrences','pull_checklist_runs','pull_checklist_answers','pull_trip_attachments','pull_trip_invoices','pull_track_points','pull_trip_route_snapshots','pull_appointment_changes'])await db.exec('alter table public.'+table+' enable row level security;grant select on public.'+table+' to authenticated');
 await db.exec('grant usage on schema storage to authenticated;alter table storage.objects enable row level security;grant select,insert on storage.objects to authenticated');

}};
}

type Edge={to:number;reverse:number;capacity:number;cost:number};
export type RestChoice={id:string;days:{day:number;cost:number}[]};
// Each person receives one day. Weekday capacities and a fixed Saturday
// capacity make coverage a hard constraint; costs only decide fairness.
export function assignRest(people:RestChoice[],capacities:number[],overflowDays:readonly number[]=[],balancedDays?:readonly number[]){
 const count=people.length,source=0,firstPerson=1,firstDay=firstPerson+count,sink=firstDay+6,graph:Edge[][]=Array.from({length:sink+1},()=>[]);
 const add=(from:number,to:number,capacity:number,cost:number)=>{const edge={to,reverse:graph[to].length,capacity,cost};graph[from].push(edge);graph[to].push({to:from,reverse:graph[from].length-1,capacity:0,cost:-cost});return edge;};
 const choices:Map<number,Edge>[]=[];
 people.forEach((p,i)=>{add(source,firstPerson+i,1,0);const map=new Map<number,Edge>();for(const d of p.days)map.set(d.day,add(firstPerson+i,firstDay+d.day-1,1,d.cost));choices.push(map);});
 // A slot above the limit is more expensive than changing every assignment.
 const priority=1+people.reduce((sum,p)=>sum+Math.max(0,...p.days.map(d=>Math.abs(d.cost))),0)*2;
 const balanceWeight=priority;
 const weekdayWeight=balanceWeight*(1+6*(count+Math.max(0,...(balancedDays||[])))**2);
 capacities.forEach((capacity,i)=>{
  const fixed=balancedDays?.[i];
  if(fixed===undefined){add(firstDay+i,sink,Math.max(0,capacity),0);return;}
  for(let slot=0;slot<capacity;slot++)add(firstDay+i,sink,1,weekdayWeight+(2*(fixed+slot)+1)*balanceWeight);
 });
 const overflow=new Map(overflowDays.map(day=>[day,add(firstDay+day-1,sink,count,priority)] as const));
 let flow=0;
 for(;;){const distance=Array(graph.length).fill(Infinity),previous:Array<[number,number]|null>=Array(graph.length).fill(null);distance[source]=0;
  for(let pass=0;pass<graph.length-1;pass++){let changed=false;for(let node=0;node<graph.length;node++)if(Number.isFinite(distance[node]))for(let n=0;n<graph[node].length;n++){const edge=graph[node][n];if(edge.capacity>0&&distance[edge.to]>distance[node]+edge.cost){distance[edge.to]=distance[node]+edge.cost;previous[edge.to]=[node,n];changed=true;}}if(!changed)break;}
  if(!previous[sink])break;for(let node=sink;node!==source;){const [parent,index]=previous[node]!;const edge=graph[parent][index];edge.capacity--;graph[node][edge.reverse].capacity++;node=parent;}flow++;
 }
 return {flow,extra:new Map([...overflow].flatMap(([day,edge])=>edge.capacity<count?[[day,count-edge.capacity] as const]:[])),assignments:new Map(people.flatMap((p,i)=>[...choices[i]].filter(([,edge])=>edge.capacity===0).map(([day])=>[p.id,day] as const)))};
}

// Keep the same number of rotating Saturday rests. First minimize the
// busiest eligible weekday, then spread the rest of the demand evenly.
export function balanceRestWeek(people:RestChoice[],fixed:readonly number[],eligible:readonly boolean[],saturday:number){
 if(!eligible.some(Boolean)||saturday<0||saturday>people.length)return null;
 const caps=(peak:number)=>[...fixed.map((n,i)=>eligible[i]?Math.min(people.length,Math.max(0,peak-n)):0),saturday];
 const floors=fixed.map((n,i)=>eligible[i]?n:0);
 const possible=(peak:number)=>{
  const result=assignRest(people,caps(peak),[],floors);
  return result.flow===people.length&&[...result.assignments.values()].filter(d=>d===6).length===saturday?result:null;
 };
 let lo=Math.max(0,...floors),hi=lo+people.length;
 if(!possible(hi))return null;
 while(lo<hi){const mid=Math.floor((lo+hi)/2);if(possible(mid))hi=mid;else lo=mid+1;}
 return possible(lo);
}

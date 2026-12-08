import type {PGlite} from '@electric-sql/pglite';
export interface PullVehicleFixture {
 db:PGlite;A:string;B:string;ids:Record<string,string>;
 vehicle:Record<string,any>;otherVehicle:Record<string,any>;
 init():Promise<void>;read(path:string):Promise<string>;fn(source:string,name:string):string;
 sql(query:string,args?:any[]):Promise<Record<string,any>[]>;
 rpc(method:string,path:string,body?:unknown,query?:unknown):Promise<any>;
 as(user:string):Promise<void>;command(kind:string,extra?:Record<string,unknown>):any;
 plan(vehicleId?:string,extra?:Record<string,unknown>):Promise<any>;clearTrips():Promise<void>;
}
export function createPullVehicleFixture(options?:{continuous?:boolean}):PullVehicleFixture;

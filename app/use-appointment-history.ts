"use client";
import {useEffect,useState} from "react";
import type {SupabaseClient} from "@supabase/supabase-js";
import type {AppointmentContact} from "../lib/appointment-history";

export function useAppointmentHistory(client:SupabaseClient|null,ids:string[],enabled:boolean,revision:number){
 const [history,setHistory]=useState<Record<string,AppointmentContact[]>>({}),[loading,setLoading]=useState(false),[error,setError]=useState("");
 const key=ids.join(",");
 const [loadedKey,setLoadedKey]=useState<string|null>(null);
 const requestKey=key+":"+revision;
 useEffect(()=>{
  let active=true;const controller=new AbortController();
  setHistory({});setError("");setLoadedKey(null);
  if(!client||!enabled||!key){setLoading(false);return}
  setLoading(true);
  void (async()=>{try{
   const result:Record<string,AppointmentContact[]>={};const appointmentIds=key.split(",");
   for(let i=0;i<appointmentIds.length;i+=100){
    for(let offset=0;;){
     const {data,error}=await client.rpc("appointment_contact_history",{p_appointment_ids:appointmentIds.slice(i,i+100)}).order("created_at",{ascending:false}).order("id").range(offset,offset+499).abortSignal(controller.signal);
     if(error)throw error;
     if(!data?.length)break;
     for(const event of data as AppointmentContact[])(result[event.appointment_id]??=[]).push(event);
     offset+=data.length;
    }
   }
   if(active){setHistory(result);setLoadedKey(key+":"+revision)}
  }catch{if(active)setError("Não foi possível carregar o histórico de contatos. Tente novamente.")}finally{if(active)setLoading(false)}})();
  return()=>{active=false;controller.abort()};
 },[client,key,enabled,revision]);
 return {history,loading,error,ready:enabled&&(!key||loadedKey===requestKey&&!loading&&!error)};
}

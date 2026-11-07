"use client";
import {useEffect,useMemo,useState} from "react";
import type {SupabaseClient} from "@supabase/supabase-js";
import type {PatientAssignment} from "../lib/patient-assignments";

export function usePatientAssignments(client:SupabaseClient|null,unitIds:string[],enabled:boolean){
 const [assignments,setAssignments]=useState<PatientAssignment[]>([]);
 const [loading,setLoading]=useState(false);
 const [ready,setReady]=useState(false);
 const [error,setError]=useState("");
 const [revision,setRevision]=useState(0);
 const unitKey=[...new Set(unitIds)].sort().join(",");
 const units=useMemo(()=>unitKey?unitKey.split(","):[],[unitKey]);
 useEffect(()=>{
  let active=true;
  if(!enabled||!units.length){setAssignments([]);setError("");setLoading(false);setReady(false);return}
  if(!client){setAssignments([]);setError("Não foi possível verificar os responsáveis pelos contatos.");setLoading(false);setReady(false);return}
  setAssignments([]);setError("");setLoading(true);setReady(false);
  void Promise.all(units.map(async unitId=>{
   const {data,error:requestError}=await client.rpc("active_patient_contact_assignments",{p_unit_id:unitId});
   if(requestError)throw new Error("Não foi possível consultar os responsáveis pelos contatos.");
   if(!Array.isArray(data)||data.some(row=>!row||typeof row.unit_id!=="string"||(row.patient_id!==null&&typeof row.patient_id!=="string")||!["missed","cancelled","quote"].includes(row.source_key)||typeof row.record_key!=="string"||typeof row.operator_id!=="string"||(row.operator_name!==null&&typeof row.operator_name!=="string")))throw new Error("Resposta de responsáveis inválida.");
   return data as PatientAssignment[];
  })).then(results=>{if(active){setAssignments(results.flat());setReady(true)}}).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:"Não foi possível consultar os responsáveis pelos contatos.")}).finally(()=>{if(active)setLoading(false)});
  return()=>{active=false};
 },[client,enabled,units,revision]);
 return {assignments,loading,ready,error,refresh:()=>setRevision(value=>value+1)};
}

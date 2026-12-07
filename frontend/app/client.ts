'use client'
import {createClient} from '@supabase/supabase-js'
const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
export const auth=url&&key?createClient(url,key).auth:null
export async function api(path:string,body?:unknown){
 const demo=sessionStorage.getItem('medgrid-persona')
 const token=demo?'demo-'+demo:(await auth?.getSession())?.data.session?.access_token
 if(!token)throw Error('Sign in to open the workspace.')
 const response=await fetch((process.env.NEXT_PUBLIC_API_URL||'http://localhost:8000')+'/v1/'+path,{method:body?'POST':'GET',cache:'no-store',headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()}:{})},body:body?JSON.stringify(body):undefined})
 const result=await response.json()
 if(!response.ok)throw Error(result.error?.message||'Request failed ('+response.status+')')
 return result
}

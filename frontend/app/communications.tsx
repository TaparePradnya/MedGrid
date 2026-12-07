'use client'
import {useEffect,useState} from 'react'
import {api} from './client'

type Mail={id:string,recipient:string,subject:string,status:string,created_at:string}
export function EmailPage({facility}:{facility:string}){
 const [inbox,setInbox]=useState<{items:Mail[],live:boolean}|null>(null)
 const [refresh,setRefresh]=useState(0),[notice,setNotice]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 useEffect(()=>{let active=true;api('emails?facility_id='+encodeURIComponent(facility)).then(data=>{if(active){setInbox(data);setError('')}}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[facility,refresh])
 return <div className="comms"><section><h2>Compose email</h2><p>{inbox?.live?'Messages are queued for delivery through Brevo.':'Simulation mode saves messages locally. External delivery is disabled.'}</p><form onSubmit={async e=>{
 e.preventDefault();const form=e.currentTarget;const fields=Object.fromEntries(new FormData(form))
 if(inbox?.live&&!window.confirm('Send this email to '+fields.recipient+'?'))return
 setBusy(true);setError('');setNotice('')
 try{const result=await api('emails',{...fields,facility_id:facility});setNotice(result.status==='simulated'?'Simulation email saved.':'Email queued for delivery.');form.reset();setRefresh(n=>n+1)}catch(e){setError(String(e))}finally{setBusy(false)}
 }}><label>Recipient<input type="email" name="recipient" required maxLength={254} placeholder="name@example.org"/></label><label>Subject<input name="subject" required maxLength={180}/></label><label>Message<textarea rows={6} name="message" required maxLength={5000}/></label><button disabled={!facility||!inbox||busy}>{busy?'Saving…':inbox?.live?'Send email':'Save simulation email'}</button></form><p role="status">{notice}</p></section>
 <section><h2>Outgoing messages</h2><button onClick={()=>setRefresh(n=>n+1)}>Refresh status</button>{error&&<p role="alert">{error}</p>}{inbox?inbox.items.length?<ul>{inbox.items.map(m=><li key={m.id}><strong>{m.subject}</strong><br/>{m.recipient} · {m.status} · {m.created_at} UTC</li>)}</ul>:<p>No outgoing messages for this facility.</p>:<p>Loading messages…</p>}</section></div>
}

const suggestions=['Which medicines have a projected shortage?','Which batches are expiring?','How much stock is available for M001?','What is the transfer status?']
const links:Record<string,string>={'Forecasts':'forecasts','Expiry watch':'expiry','Inventory':'inventory','Transfers':'transfers'}
export function ChatPage({facility}:{facility:string}){
 const [messages,setMessages]=useState<{question:string,reply:string,source?:string}[]>([]),[input,setInput]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('')
 async function ask(question:string){if(!question.trim()||busy)return;setBusy(true);setError('');try{const result=await api('assistant/chat',{facility_id:facility,question});setMessages(prev=>[...prev,{question,...result}]);setInput('')}catch(e){setError(String(e))}finally{setBusy(false)}}
 return <div className="comms"><section><h2>Ask about your network</h2><p>Choose a question or ask about a medicine by ID.</p><div className="suggestions">{suggestions.map(q=><button disabled={busy} key={q} onClick={()=>ask(q)}>{q}</button>)}</div></section><section><h2>Conversation</h2><div role="log" aria-live="polite">{messages.map((m,i)=><article key={i}><strong>{m.question}</strong><p className="reply">{m.reply}</p>{m.source&&<a href={'/app/'+links[m.source]+'?facility_id='+encodeURIComponent(facility)}>Open {m.source} ↗</a>}</article>)}</div>{error&&<p role="alert">{error}</p>}<form onSubmit={e=>{e.preventDefault();void ask(input)}}><label>Your question<input value={input} onChange={e=>setInput(e.target.value)} required maxLength={1000} placeholder="Ask about stock, expiry, shortages or transfers"/></label><button disabled={busy||!input.trim()}>{busy?'Checking records…':'Ask chatbot'}</button></form></section></div>
}

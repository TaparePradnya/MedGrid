type Row=Record<string,any>
export default function FeatureSections({feature,items}:{feature:string,items:Row[]}){
 const count=(field:string,value:string)=>items.filter(r=>r[field]===value).length
 const sum=(field:string)=>Math.round(items.reduce((n,r)=>n+(Number(r[field])||0),0))
 const specs:Record<string,[string,string,string|number][]> = {
 inventory:[['Batch availability','Available units',sum('available')],['Stock held','Reserved units',sum('reserved')]],
 expiry:[['Waste projection','Expected expired units',sum('expected_expired_units')],['Next expiry','Earliest date',items[0]?.expiry_on||'None projected']],
 transfers:[['Approval queue','Awaiting approval',count('state','PROPOSED')+count('state','PENDING_APPROVAL')],['In transit','Dispatched transfers',count('state','DISPATCHED')]],
 procurement:[['Purchase review','Pending recommendations',count('status','pending')],['Purchase volume','Recommended units',sum('quantity')]],
 network:[['Facility directory','Permitted sites shown',items.length],['Facility coverage','Site identifiers',items.map(r=>r.id).join(' · ')||'No sites']],
 alerts:[['Alert inbox','Open alerts',count('status','open')],['Acknowledgements','Reviewed alerts',count('status','acknowledged')]],
 admin:[['Activity breakdown','Distinct actions',new Set(items.map(r=>r.action)).size],['Facility activity','Sites represented',new Set(items.map(r=>r.facility_id)).size]]
 }
 const sections=specs[feature]
 if(!sections)return null
 return <section aria-label="Filtered page summary"><div className="cards">{sections.map(([name,metric,value])=><article key={name}><h3>{name}</h3><strong>{value}</strong><div>{metric}</div></article>)}</div><small>Summary of records on this page</small></section>
}

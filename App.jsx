import {useEffect,useState,useCallback} from 'react'
import {sb} from './supabase'
const rs=n=>'Rs '+n
const FLOW=['reserved','in_transit','with_host','return_pickup','inspection','closed']
const days=(a,b)=>Math.max(1,Math.round((new Date(b)-new Date(a))/864e5)+1)
function useHash(){const [h,setH]=useState(location.hash||'#/');useEffect(()=>{const f=()=>setH(location.hash||'#/');addEventListener('hashchange',f);return()=>removeEventListener('hashchange',f)},[]);return h.slice(2).split('/')}
function useUser(){const [u,setU]=useState(null);useEffect(()=>{sb.auth.getSession().then(({data})=>setU(data.session?.user??null));const{data}=sb.auth.onAuthStateChange((_,s)=>setU(s?.user??null));return()=>data.subscription.unsubscribe()},[]);return u}
const Err=({e})=>e?<p className="bad">{e}</p>:null

function Kits(){const [k,setK]=useState([]);useEffect(()=>{sb.from('kits').select('*,vendors(name,area)').then(({data})=>setK(data||[]))},[])
return <><h1>Party kits in Mysuru</h1>{k.map(x=><a key={x.id} className="card" href={`#/kit/${x.id}`}><div className="row"><b>{x.name}</b><span>{rs(x.price_per_day)}/day</span></div><div className="mute">{x.vendors?.name} · {x.vendors?.area}</div></a>)}</>}

function Kit({id}){const [k,setK]=useState(null),[wall,setWall]=useState(''),[pal,setPal]=useState(0)
useEffect(()=>{sb.from('kits').select('*,vendors(name)').eq('id',id).single().then(({data})=>setK(data))},[id])
if(!k)return null;const fit=wall===''?null:Number(wall)>=k.width_cm;const P=k.palettes||[]
return <><a href="#/">← Kits</a><h1>{k.name}</h1><p className="mute">{k.description}</p>
<div className="card"><h2>Wall-width fit check</h2><label className="mute">Your wall width (cm) — kit needs {k.width_cm} cm</label>
<input inputMode="numeric" value={wall} onChange={e=>setWall(e.target.value)}/>
{fit!==null&&<b className={fit?'ok':'bad'}>{fit?'Fits your wall':`Too narrow by ${k.width_cm-wall} cm`}</b>}</div>
<div className="card"><h2>Palette</h2><div className="row" style={{justifyContent:'flex-start'}}>{P.map((p,i)=><button key={i} aria-label={p.name} className={'sw'+(i===pal?' on':'')} style={{background:p.color}} onClick={()=>setPal(i)}/>)}</div><p className="mute">{P[pal]?.name}</p></div>
<p>{rs(k.price_per_day)}/day · deposit {rs(k.deposit)}</p><a className="btn" href={`#/book/${k.id}/${pal}`}>Book this kit</a></>}

function Login(){const [e,setE]=useState(''),[s,setS]=useState(false),[er,setEr]=useState('')
const go=async()=>{const{error}=await sb.auth.signInWithOtp({email:e,options:{emailRedirectTo:location.href}});error?setEr(error.message):setS(true)}
return s?<p>Check your email for the sign-in link.</p>:<div className="card"><h2>Sign in to book</h2><input type="email" placeholder="you@email.com" value={e} onChange={x=>setE(x.target.value)}/><button onClick={go}>Send link</button><Err e={er}/></div>}

function Book({id,pal}){const u=useUser(),[k,setK]=useState(null),[a,setA]=useState(''),[b,setB]=useState(''),[er,setEr]=useState(''),[ok,setOk]=useState(false)
useEffect(()=>{sb.from('kits').select('*').eq('id',id).single().then(({data})=>setK(data))},[id])
if(!k)return null
const submit=async()=>{setEr('');const{error}=await sb.from('bookings').insert({kit_id:id,start_date:a,end_date:b,palette:k.palettes?.[pal]?.name});error?setEr(error.message):setOk(true)}
if(ok)return <><h1>Reserved</h1><p>The vendor will confirm dispatch.</p><a className="btn" href="#/bookings">My bookings</a></>
const n=a&&b?days(a,b):0
return <><h1>Book {k.name}</h1><label className="mute">From</label><input type="date" value={a} onChange={e=>setA(e.target.value)}/><label className="mute">To</label><input type="date" value={b} onChange={e=>setB(e.target.value)}/>
{n>0&&<div className="card"><div className="row"><span>{n} day(s)</span><span>{rs(n*k.price_per_day)}</span></div><div className="row"><span>Refundable deposit</span><span>{rs(k.deposit)}</span></div></div>}
{u?<button disabled={!n} onClick={submit}>Confirm booking</button>:<Login/>}<Err e={er}/></>}

function Inspect({b,phase,onDone,final}){const [f,setF]=useState(null),[c,setC]=useState(0),[s,setS]=useState(false),[er,setEr]=useState(''),[busy,setBusy]=useState(false)
const go=async()=>{setBusy(true);setEr('');const path=`${b.id}/${phase}-${Date.now()}`
const up=await sb.storage.from('inspections').upload(path,f);if(up.error){setBusy(false);return setEr(up.error.message)}
const ins=await sb.from('inspections').insert({booking_id:b.id,phase,photo_path:path,missing_clips:phase==='return'?c:0,stain:phase==='return'&&s});if(ins.error){setBusy(false);return setEr(ins.error.message)}
onDone();setBusy(false)}
return <div><input type="file" accept="image/*" capture="environment" onChange={e=>setF(e.target.files[0])}/>
{phase==='return'&&<><label className="mute">Missing clips (Rs 50 each)</label><input type="number" min="0" value={c} onChange={e=>setC(+e.target.value)}/><label><input type="checkbox" style={{width:'auto'}} checked={s} onChange={e=>setS(e.target.checked)}/> Stain (Rs 300)</label></>}
<button disabled={!f||busy} onClick={go}>{phase==='pickup'?'Save pickup photo':'Save inspection'}</button><Err e={er}/></div>}

async function advance(id,next){const{error}=await sb.from('bookings').update({status:next}).eq('id',id);return error?.message}

function Actions({b,role,reload}){const [er,setEr]=useState(''),nx=FLOW[FLOW.indexOf(b.status)+1]
const step=async(n)=>{setEr(await advance(b.id,n)||'');reload()}
if(!nx)return <p className="ok">Refund {rs(b.refund)}{b.damage>0&&` (damage ${rs(b.damage)})`}</p>
const L={in_transit:'Dispatch kit',return_pickup:'Request return pickup',inspection:'Mark collected'}
if(role==='vendor'){
 if(b.status==='reserved'||b.status==='return_pickup')return <><button onClick={()=>step(nx)}>{L[nx]}</button><Err e={er}/></>
 if(b.status==='inspection')return <><Inspect b={b} phase="return" onDone={()=>step('closed')}/><Err e={er}/></>
 return null}
if(b.status==='in_transit')return <Inspect b={b} phase="pickup" onDone={()=>step('with_host')}/>
if(b.status==='with_host')return <><button onClick={()=>step(nx)}>{L[nx]}</button><Err e={er}/></>
return null}

function Mine(){const u=useUser(),[r,setR]=useState([]),load=useCallback(()=>{sb.from('bookings').select('*,kits(name)').order('created_at',{ascending:false}).then(({data})=>setR(data||[]))},[])
useEffect(()=>{u&&load()},[u,load]);if(!u)return <><h1>My bookings</h1><Login/></>
return <><h1>My bookings</h1>{r.filter(b=>b.host_id===u.id).map(b=><div className="card" key={b.id}><div className="row"><b>{b.kits?.name}</b><span className="chip">{b.status.replace('_',' ')}</span></div><div className="mute">{b.start_date} → {b.end_date}</div><Actions b={b} role="host" reload={load}/></div>)}{!r.length&&<p className="mute">Nothing booked yet.</p>}</>}

function Impact(){const u=useUser(),[i,setI]=useState(null);useEffect(()=>{u&&sb.from('impact_ledger').select('*').eq('host_id',u.id).maybeSingle().then(({data})=>setI(data||{}))},[u])
if(!u)return <><h1>Impact ledger</h1><Login/></>
return <><h1>Impact ledger</h1>{[['Parties hosted',i?.parties||0],['Single-use items avoided',i?.items_reused||0],['Deposits returned',rs(i?.refunded||0)]].map(([l,v])=><div className="card row" key={l}><span>{l}</span><b>{v}</b></div>)}</>}

function Vendor(){const u=useUser(),[v,setV]=useState(null),[k,setK]=useState([]),[r,setR]=useState([]),[er,setEr]=useState('')
const load=useCallback(async()=>{const{data:vv}=await sb.from('vendors').select('*').eq('owner_id',u.id).maybeSingle();setV(vv||false);if(!vv)return
const[a,b]=await Promise.all([sb.from('kits').select('*,kit_blocks(*)').eq('vendor_id',vv.id),sb.from('bookings').select('*,kits!inner(name,vendor_id)').eq('kits.vendor_id',vv.id).order('start_date')]);setK(a.data||[]);setR(b.data||[])},[u])
useEffect(()=>{u&&load()},[u,load]);if(!u)return <><h1>Vendor</h1><Login/></>;if(v===false)return <><h1>Vendor</h1><p className="mute">No shop linked to this account.</p></>
const idle=async(id)=>{const d=new Date();d.setDate(d.getDate()+((6-d.getDay()+7)%7||7));const s=d.toISOString().slice(0,10);d.setDate(d.getDate()+1);const{error}=await sb.from('kit_blocks').insert({kit_id:id,starts:s,ends:d.toISOString().slice(0,10)});setEr(error?.message||'');load()}
const unidle=async(id)=>{await sb.from('kit_blocks').delete().eq('id',id);load()}
return <><h1>{v?.name}</h1><h2>Stock</h2>{k.map(x=><div className="card" key={x.id}><div className="row"><b>{x.name}</b><span className="mute">{x.stock} in stock</span></div>
{x.kit_blocks?.map(bl=><div className="row mute" key={bl.id}>Idle {bl.starts} → {bl.ends}<button className="alt" onClick={()=>unidle(bl.id)}>Undo</button></div>)}
<button className="alt" onClick={()=>idle(x.id)}>Mark idle this weekend</button></div>)}<Err e={er}/>
<h2>Incoming bookings</h2>{r.map(b=><div className="card" key={b.id}><div className="row"><b>{b.kits?.name}</b><span className="chip">{b.status.replace('_',' ')}</span></div><div className="mute">{b.start_date} → {b.end_date} · {b.palette}</div><Actions b={b} role="vendor" reload={load}/></div>)}</>}

export default function App(){const [p,a,c]=useHash();const t=p||'kits'
const page=t==='kit'?<Kit id={a}/>:t==='book'?<Book id={a} pal={+c||0}/>:t==='bookings'?<Mine/>:t==='impact'?<Impact/>:t==='vendor'?<Vendor/>:<Kits/>
return <><main key={t+a}>{page}</main><nav>{[['','Kits'],['bookings','Bookings'],['impact','Impact'],['vendor','Vendor']].map(([h,l])=><a key={l} href={'#/'+h} className={(t==='kit'||t==='book'||t==='kits'?'':t)===h?'on':''}>{l}</a>)}</nav></></>}

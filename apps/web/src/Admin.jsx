import {Scene} from "./Scene.jsx";
import React, { useEffect, useState } from "react";
import { request } from "./api.js";
import { dateTime, money } from "./format.js";

function localTime(value) {
  if (!value) return "";
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
function EventForm({ event, busy, save, close }) {
  function submit(e) {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    values.ticketPriceMinor = Math.round(Number(values.price)*100);
    delete values.price;
    if (event && values.startsAt === localTime(event.startsAt)) delete values.startsAt;
    else values.startsAt = new Date(values.startsAt).toISOString();
    if (!event) values.seatsAvailable = Number(values.seatsAvailable);
    save(values);
  }
  return <form onSubmit={submit} className="admin-form"><h2>{event?"Edit event":"Create event"}</h2>
    {[["eventCode","Event code"],["name","Name"],["venue","Venue"],["category","Category"]].map(([key,label]) =>
      <label key={key}>{label}<input name={key} defaultValue={event?.[key]} required/></label>)}
    <label>Local start time<input name="startsAt" type="datetime-local" defaultValue={localTime(event?.startsAt)} required/></label>
    <label>Ticket price (₹)<input type="number" name="price" min="0" step=".01" defaultValue={event ? event.ticketPriceMinor/100 : ""} required/></label>
    {!event && <label>Seats available<input type="number" min="0" name="seatsAvailable" required/></label>}
    <div><button disabled={busy}>Save event</button> <button type="button" className="plain" disabled={busy} onClick={close}>Close</button></div>
  </form>;
}
export function Admin({ token, onExpired }) {
  const [page,setPage] = useState(1), [version,reload] = useState(0);
  const [catalogue,setCatalogue] = useState(null), [form,setForm] = useState(null);
  const [notice,setNotice] = useState(""), [busy,setBusy] = useState(false), [archive,setArchive] = useState("");
  useEffect(() => {
    const ctrl = new AbortController();
    setCatalogue(null);
    request("/events?page="+page,{token,signal:ctrl.signal}).then(data=>{
      if(ctrl.signal.aborted) return;
      if(!data.items.length && page>1) setPage(page-1); else setCatalogue(data);
    }).catch(error=>{
      if (!ctrl.signal.aborted) { if(error.status===401) onExpired(); else setNotice(error.message); }
    });
    return ()=>ctrl.abort();
  },[page,version,token]);
  async function mutate(path, method, body, message) {
    setBusy(true); setNotice("");
    try {
      await request(path,{token,method,body}); setForm(null); setArchive(""); setNotice(message); reload(n=>n+1);
    } catch(error) { if(error.status===401) onExpired(); else setNotice(error.message); }
    finally {setBusy(false);}
  }
  return <section><div className="vista"><h1>Manage events</h1><Scene compact/></div>
    {notice && <p className="notice" role="status">{notice}</p>}
    {form ? <EventForm key={form.id || "new"} event={form.id ? form : null} busy={busy} close={()=>setForm(null)}
      save={body=>mutate(form.id ? "/events/"+form.id : "/events",form.id ? "PUT" : "POST",body,"Event saved.")}/> :
      <button onClick={()=>setForm({})} disabled={busy}>Create event</button>}
    {!catalogue && <p><button className="plain" onClick={()=>reload(n=>n+1)}>Refresh events</button></p>}
    {catalogue?.items.length===0 && <p>No upcoming events.</p>}
    {catalogue?.items.map(e=><article key={e.id} className="ticket"><div className="info"><small>{e.eventCode}</small><h2>{e.name}</h2>
      <p>{e.venue} · {dateTime(e.startsAt)}</p><p>{money(e.ticketPriceMinor)} · {e.seatsAvailable} seats available</p>
      <button className="plain" disabled={busy} onClick={()=>{setForm(e);window.scrollTo(0,0);}}>Edit</button>
      {archive===e.id ? <div><p>Archive this event? Upcoming events with confirmed tickets must stay available.</p>
        <button disabled={busy} onClick={()=>mutate("/events/"+e.id,"DELETE",undefined,"Event archived.")}>Confirm archive</button>
        <button className="plain" disabled={busy} onClick={()=>setArchive("")}>Keep event</button></div> :
        <button className="plain" disabled={busy} onClick={()=>setArchive(e.id)}>Archive</button>}</div>
      <form className="stub" onSubmit={action=>{action.preventDefault();const seats=Number(new FormData(action.currentTarget).get("seats"));
        mutate("/events/"+e.id+"/add-seats","POST",{seats},"Seats added.");}}>
        <label>Additional seats<input name="seats" type="number" required min="1" step="1"/></label><button disabled={busy}>Add seats</button>
      </form></article>)}
    {catalogue && (page>1 || catalogue.total>catalogue.pageSize) && <footer><button disabled={page===1||busy} onClick={()=>setPage(page-1)}>Previous</button> Page {page}
      <button disabled={busy||page*catalogue.pageSize>=catalogue.total} onClick={()=>setPage(page+1)}>Next</button></footer>}
  </section>;
}

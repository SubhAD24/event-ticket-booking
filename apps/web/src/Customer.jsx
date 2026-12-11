import React, { useEffect, useState } from "react";
import { request } from "./api.js";
import { dateTime, money, searchParams } from "./format.js";

function Filters({ apply }) {
  return <form className="filters" onSubmit={e => {e.preventDefault(); apply(searchParams(new FormData(e.currentTarget)));}}>
    <label>Event name<input name="name" type="search" placeholder="Search events"/></label>
    <label>Venue<input name="venue" placeholder="Any venue"/></label>
    <label>Category<input name="category" placeholder="Any category"/></label>
    <details><summary>Dates and price</summary><div className="grid gap-3 mt-3">
      <label>From<input type="date" name="dateFrom"/></label><label>Through<input type="date" name="dateTo"/></label>
      <label>Minimum ₹<input type="number" min="0" step=".01" name="minPrice"/></label>
      <label>Maximum ₹<input type="number" min="0" step=".01" name="maxPrice"/></label></div></details>
    <button>Search</button><button className="plain" type="reset" onClick={() => apply(new URLSearchParams())}>Clear</button>
  </form>;
}
function EventCard({ item, buy, pending }) {
  const [quantity, setQuantity] = useState("1");
  const n = Number(quantity);
  const valid = Number.isInteger(n) && n >= 1 && n <= item.seatsAvailable;
  return <article className="ticket"><div className="info"><small>{item.category}</small><h2>{item.name}</h2>
    <p>{item.venue} · {dateTime(item.startsAt)}</p><p>{money(item.ticketPriceMinor)} per ticket · {item.soldOut ? "Sold out" : item.seatsAvailable + " seats left"}</p></div>
    <form className="stub" onSubmit={e => {e.preventDefault(); if(valid && item.bookable) buy(item.id,n);}}>
      <label>Tickets<input type="number" min="1" max={item.seatsAvailable} value={quantity} disabled={!item.bookable || pending} onChange={e => setQuantity(e.target.value)}/></label>
      <button disabled={!item.bookable || !valid || pending}>{item.soldOut ? "Sold out" : valid ? "Book · " + money(BigInt(n)*BigInt(item.ticketPriceMinor)) : "Book tickets"}</button>
    </form></article>;
}
export function Customer({ token, onExpired }) {
  const [view, setView] = useState("discover");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [snapshot, setSnapshot] = useState(null);
  const requestKey = JSON.stringify([view, query, page, version]);
  const data = snapshot?.key === requestKey ? snapshot.value : null;
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const [confirm, setConfirm] = useState("");
  const discover = view === "discover";
  useEffect(() => {
    const ctrl = new AbortController();
    const refresh = () => setVersion(v => v+1);
    let timer;
    setSnapshot(null); setError("");
    const params = new URLSearchParams(query); params.set("page", String(page));
    request(discover ? "/events/search?" + params : "/bookings/me", {token, signal:ctrl.signal}).then(result => {
      if (ctrl.signal.aborted) return;
      setSnapshot({ key: requestKey, value: result });
      if (discover && result.items.length) {
        const delay = Date.parse(result.items[0].startsAt) - Date.parse(result.serverTime);
        timer = setTimeout(refresh, Math.min(2147483647, Math.max(200, delay+100)));
      }
    }).catch(err => { if(!ctrl.signal.aborted) { if(err.status===401) onExpired(); else setError(err.message); } });
    window.addEventListener("focus",refresh);
    return () => {ctrl.abort(); clearTimeout(timer); window.removeEventListener("focus",refresh);};
  }, [token, view, query, page, version]);
  function navigate(next) {setView(next); setConfirm(""); setNotice("");}
  async function change(path, body, success) {
    setPending(true); setNotice("");
    try {
      await request(path,{token,body}); setView("bookings"); setNotice(success);
    } catch(err) {
      if(err.status===401) onExpired();
      else setNotice(err.status && err.status < 500 ? err.message : "Check My Bookings to confirm the result before trying again.");
    } finally {setConfirm(""); setPending(false); setVersion(v=>v+1);}
  }
  return <section><nav aria-label="Customer navigation">{["discover","bookings"].map(tab=><button key={tab} disabled={pending} className={tab===view?"selected":"plain"} onClick={()=>navigate(tab)}>{tab==="discover"?"Discover":"My Bookings"}</button>)}</nav>
    <h1>{discover?"Upcoming events":"My Bookings"}</h1>
    {discover && <Filters apply={params=>{setQuery(params.toString());setPage(1);setNotice("");}}/>}
    {notice && <p role="status" className="notice">{notice}</p>}
    {error ? <p role="alert">{error} <button className="plain" onClick={()=>setVersion(v=>v+1)}>Retry</button></p> :
      !data ? <p role="status">Loading…</p> :
      <>{data.items.length===0 && <p>{discover?"No upcoming events match this search.":"Your booked tickets will appear here."}</p>}
        {data.items.map(item=>discover ? <EventCard key={item.id} item={item} pending={pending}
          buy={(id,tickets)=>change("/events/"+id+"/book",{tickets},"Booking confirmed.")}/> :
          <article className="ticket" key={item.id}><div className="info"><small>{item.status}</small><h2>{item.eventName}</h2><p>{item.venue} · {dateTime(item.startsAt)}</p><p>{item.tickets} ticket(s) · {money(item.totalPriceMinor)} total</p></div>
            {item.cancellable && <div className="stub">{confirm===item.id ? <><p>Cancel this booking?</p><button disabled={pending} onClick={()=>change("/bookings/"+item.id+"/cancel",{},"Booking cancelled.")}>Yes, cancel</button><button className="plain" disabled={pending} onClick={()=>setConfirm("")}>Keep tickets</button></> :
              <button className="plain" disabled={pending} onClick={()=>setConfirm(item.id)}>Cancel booking</button>}</div>}</article>)}
        {discover && (page>1 || data.total>data.pageSize) && <footer><button disabled={page===1} onClick={()=>setPage(p=>p-1)}>Previous</button> Page {page} <button disabled={page*data.pageSize>=data.total} onClick={()=>setPage(p=>p+1)}>Next</button></footer>}
      </>}
    </section>;
}

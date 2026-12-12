import React, { useRef } from "react";
import "./backstage.css";

const indiaDate = new Intl.DateTimeFormat("en-IN", {
  weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata",
});

export function Backstage({ children, team }) {
  const hero = useRef(null);
  function tilt(event) {
    if (event.pointerType !== "mouse" || !window.matchMedia("(prefers-reduced-motion: no-preference)").matches) return;
    const rect = hero.current.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    hero.current.style.setProperty("--turn", x * 3 + "deg");
    hero.current.style.setProperty("--rise", -y * 3 + "deg");
  }
  function rest() {
    hero.current.style.removeProperty("--turn");
    hero.current.style.removeProperty("--rise");
  }
  return <div className="bs-shell">
    <div className="bs-hero" ref={hero} onPointerMove={tilt} onPointerLeave={rest}>
      <div aria-hidden="true" className="bs-stage"/>
      <div className="bs-title">
        <span className="bs-date">{indiaDate.format(new Date())} · IST</span>
        <p>Back<span>stage.</span></p>
        <a href="#bs-management">Event management <span aria-hidden="true">↓</span></a>
      </div>
    </div>
    <div className="bs-access">{team}</div>
    <div id="bs-management" tabIndex="-1">{children}</div>
  </div>;
}

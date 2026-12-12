import React,{useEffect,useRef,useState} from "react";
import stage from "./concert-stage.webp";
import qr from "./ticket-qr.png";
import "./concert.css";

export function Scene({compact=false,backdrop=false}) {
  if (backdrop) {
    return <div className="ambient-aura" aria-hidden="true"><span className="aura-orb a1"/><span className="aura-orb a2"/><span className="aura-orb a3"/></div>;
  }
  const root=useRef(null), hand=useRef(null);
  const [paused,setPaused]=useState(false);
  useEffect(()=>{
    const el=root.current, target=hand.current;
    const input=matchMedia("(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)");
    let raf=0,x=0,y=0;
    function paint(){raf=0;target.style.transform="rotateY("+x+"deg) rotateX("+y+"deg)";}
    function move(e){
      if(paused||!input.matches)return;
      const r=el.getBoundingClientRect();
      x=14*((e.clientX-r.left)/r.width-.5);y=-12*((e.clientY-r.top)/r.height-.5);
      if(!raf)raf=requestAnimationFrame(paint);
    }
    function clear(){cancelAnimationFrame(raf);raf=0;target.style.transform="";}
    const observer=new IntersectionObserver(([entry])=>{el.dataset.visible=String(entry.isIntersecting);});
    observer.observe(el);el.addEventListener("pointermove",move);el.addEventListener("pointerleave",clear);
    input.addEventListener("change",clear);
    return ()=>{observer.disconnect();clear();el.removeEventListener("pointermove",move);el.removeEventListener("pointerleave",clear);input.removeEventListener("change",clear);};
  },[paused]);
  return <div className={"rang-stage"+(compact?" rang-small":"")} ref={root} data-paused={paused}>
    <img className="rang-photo" src={stage} alt="" fetchPriority={compact?"auto":"high"}/>
    {!compact && <div className="rang-head"><b>Live in<br/><em>India.</em></b><p>Find your next gig.</p></div>}
    <div className="rang-space" aria-hidden="true"><div ref={hand} className="rang-hand"><div className="rang-float">
      <div className="rang-pass"><div className="rang-face"><small>Ticket Desk / Live</small><b>Admit<br/>One<span>.</span></b><i/></div>
      <div className="rang-stub"><span lang="hi">प्रवेश</span><img src={qr} alt=""/><small>SAMPLE</small></div></div>
    </div></div></div>
    <button type="button" className="rang-pause" aria-label={paused?"Play ticket animation":"Pause ticket animation"} onClick={()=>setPaused(!paused)}><i aria-hidden="true" /></button>
  </div>;
}

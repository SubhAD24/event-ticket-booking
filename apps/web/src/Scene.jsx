import React,{useEffect,useRef,useState} from "react";
import {mountScene} from "./scene.js";
export function Scene({compact=false}){
  const canvas=useRef(null),[paused,setPaused]=useState(false);
  useEffect(()=>mountScene(canvas.current,paused),[paused]);
  return <div className={"sculpture"+(compact?" compact":"")}>
    <canvas ref={canvas} aria-hidden="true"/>
    <button type="button" className="motion" aria-label={paused?"Play animation":"Pause animation"} onClick={()=>setPaused(!paused)}>{paused?"▷":"Ⅱ"}</button>
  </div>;
}

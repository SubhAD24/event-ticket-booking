import React, { useEffect, useRef, useState } from "react";
import { mountScene } from "./scene.js";

export function Scene({ compact = false, backdrop = false }) {
  const canvas = useRef(null);
  const [paused, setPaused] = useState(false);

  useEffect(
    () => mountScene(canvas.current, { paused, mode: backdrop ? "backdrop" : "sculpture" }),
    [paused, backdrop]
  );

  if (backdrop) {
    return (
      <div className="ambient-backdrop" aria-hidden="true">
        <canvas ref={canvas} />
      </div>
    );
  }

  return (
    <div className={"sculpture" + (compact ? " compact" : "")}>
      <canvas ref={canvas} aria-hidden="true" />
      <button
        type="button"
        className="motion"
        aria-label={paused ? "Play animation" : "Pause animation"}
        onClick={() => setPaused(!paused)}
      >
        {paused ? "▷" : "Ⅱ"}
      </button>
    </div>
  );
}

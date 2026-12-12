import React from "react";
import "./entrance.css";

export function AdminEntrance({children}) {
  return <div className="pass-entrance">
    <div className="pass-form">{children}</div>
    <aside className="pass-art" aria-hidden="true">
      <div className="pass-print"><span>ORGANISER ACCESS</span><b>Back<i>stage.</i></b><div className="pass-barcode"/></div>
    </aside>
  </div>;
}

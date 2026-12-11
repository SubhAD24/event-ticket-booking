// A torus knot swept around a closed curve. Its projected depth controls the colour and scale.
export function mountScene(canvas,paused=false){
  const ctx=canvas.getContext("2d");
  if(!ctx)return ()=>{};
  const rings=120,sides=14,tau=2*Math.PI,mesh=[];
  function centre(t){const r=1.22+.49*Math.cos(3*t);return [r*Math.cos(2*t),r*Math.sin(2*t),.66*Math.sin(3*t)];}
  for(let i=0;i<rings;i++){
    const t=tau*i/rings,p=centre(t),q=centre(t+.001);
    const d=q.map((v,k)=>v-p[k]),length=Math.hypot(...d),[x,y,z]=d.map(v=>v/length);
    const l=Math.hypot(x,y),u=[y/l,-x/l,0],v=[z*x/l,z*y/l,-l];
    mesh.push(Array.from({length:sides},(_,j)=>p.map((n,k)=>n+.21*(u[k]*Math.cos(tau*j/sides)+v[k]*Math.sin(tau*j/sides)))));
  }
  let w=0,h=0,frame=0,phase=.4,px=0,py=0,mx=0,my=0,last=0,visible=true;
  const motion=matchMedia("(prefers-reduced-motion: reduce)");
  function draw(time){
    frame=0;const animate=visible&&!document.hidden&&!motion.matches&&!paused;
    if(animate && last)phase+=Math.min(time-last,64)*.00012;
    last=time;px+=(mx-px)*.06;py+=(my-py)*.06;
    ctx.clearRect(0,0,w,h);
    const scale=Math.min(w*.254,h*.30),a=phase+px*.15,b=.68+py*.16;
    const project=([x,y,z])=>{
      const u=x*Math.cos(a)-y*Math.sin(a),v=x*Math.sin(a)+y*Math.cos(a);
      const depth=v*Math.sin(b)+z*Math.cos(b),k=5/(5-depth);
      return [w*.50+u*k*scale,h*.50+(v*Math.cos(b)-z*Math.sin(b))*k*scale,depth];
    };
    const vertices=mesh.map(row=>row.map(project));
    // Paint back faces first, so the luminous strands occlude one another.
    const panels=[];
    vertices.forEach((row,i)=>row.forEach((p,j)=>{
      const next=vertices[(i+1)%rings],k=(j+1)%sides;
      panels.push([p,next[j],next[k],row[k]]);
    }));
    panels.sort((a,b)=>a[0][2]-b[0][2]);
    for(const quad of panels){
      const [x,y,z]=quad[0],light=(z+2)/4,hue=175+(x/w)*96;
      ctx.beginPath();ctx.moveTo(x,y);for(let i=1;i<4;i++)ctx.lineTo(quad[i][0],quad[i][1]);ctx.closePath();
      ctx.fillStyle='hsl('+hue+' 65% '+(8+17*light)+'%)';ctx.fill();
      ctx.strokeStyle='hsla('+hue+',95%,'+(40+40*light)+'%,'+(.25+.6*light)+')';ctx.lineWidth=.75;ctx.stroke();
    }
    if(animate)frame=requestAnimationFrame(draw);
  }
  function refresh(){cancelAnimationFrame(frame);last=0;frame=requestAnimationFrame(draw);}
  function resize(){const box=canvas.getBoundingClientRect();w=box.width;h=box.height;const d=Math.min(1.5,devicePixelRatio||1);
    canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);ctx.setTransform(d,0,0,d,0,0);refresh();}
  function move(e){const r=canvas.getBoundingClientRect();mx=2*(e.clientX-r.left)/w-1;my=2*(e.clientY-r.top)/h-1;}
  const ro=new ResizeObserver(resize),io=new IntersectionObserver(([e])=>{visible=e.isIntersecting;refresh();});
  ro.observe(canvas);io.observe(canvas);canvas.addEventListener("pointermove",move);
  motion.addEventListener("change",refresh);document.addEventListener("visibilitychange",refresh);resize();
  return ()=>{ro.disconnect();io.disconnect();cancelAnimationFrame(frame);canvas.removeEventListener("pointermove",move);
    motion.removeEventListener("change",refresh);document.removeEventListener("visibilitychange",refresh);};
}

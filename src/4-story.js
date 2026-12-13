<script>
{
const {RM,$,$$,clamp,fmt,st}=GRAD;
const story=$('#story'), stage=$('#stage'), cv=$('#gl');
const seg=(p,a,b)=>clamp((p-a)/(b-a),0,1);
const ss=t=>t*t*(3-2*t);
const lerp=(a,b,t)=>a+(b-a)*t;
const CH=[['Intro',0],['Launch',.12],['Curve',.28],['Graduate',.48],['Etch',.64],['Both ways',.80]];
let target=0,P=0,running=false,inView=true,isActive=false,paused=false,raf=null,t0=performance.now();
const reduce=()=>RM.matches||paused;

/* rail */
$('#rail').innerHTML=CH.map(([n,a],i)=>`<button data-i="${i}" aria-label="Jump to ${n}"><span>${n}</span><i></i></button>`).join('');
$('#rail').onclick=e=>{const b=e.target.closest('button');if(!b)return;const a=CH[+b.dataset.i][1];const r=story.getBoundingClientRect();const y=scrollY+r.top+(a+(a?.03:0))*(r.height-innerHeight);scrollTo({top:y,behavior:RM.matches?'auto':'smooth'});};
const chaps=$$('.chap',stage);
const rd={sol:$('#rdSol'),cap:$('#rdCap'),conf:$('#rdConf'),dec:$('#decode'),cue:$('#cue')};
const RUNE='GRAD•UATE•COIN', AZ='ABCDEFGHIJKLMNOPQRSTUVWXYZ';
let lastDec='';
const overlay=p=>{
  chaps.forEach((el,i)=>{const a=+el.dataset.a,b=+el.dataset.b;const inn=a<0?1:seg(p,a,a+.035),out=b>1.5?1:1-seg(p,b-.035,b);const o=Math.min(inn,out);
    el.style.opacity=o.toFixed(3);const dy=(1-inn)*40-(1-out)*40;
    el.style.transform=el.classList.contains('hero')&&innerWidth>860?`translateY(calc(-46% + ${dy}px))`:`translateY(${dy}px)`;
    el.classList.toggle('on',o>.5);el.style.visibility=o<.01?'hidden':'visible';});
  const f=ss(seg(p,.30,.46));rd.sol.textContent=fmt(f*80,1)+' SOL';rd.cap.textContent=fmt(st(f*80).mcap,1)+' SOL';
  const conf=1+Math.floor(seg(p,.66,.78)*5.99);rd.conf.textContent=conf;
  const q=seg(p,.645,.73);const n=Math.floor(q*RUNE.length);let s='';
  for(let i=0;i<RUNE.length;i++){const ch=RUNE[i];if(i<n)s+=ch==='•'?'<span class="sp">•</span>':ch;else s+=ch==='•'?'<span class="sp">•</span>':`<span class="x">${reduce()?'·':AZ[Math.floor(Math.random()*26)]}</span>`;}
  if(s!==lastDec){rd.dec.innerHTML=s;lastDec=s;}
  rd.cue.style.opacity=(1-seg(p,.01,.05)).toFixed(2);
  const ci=CH.reduce((acc,c,i)=>p>=c[1]-.001?i:acc,0);$$('#rail button').forEach((b,i)=>{b.classList.toggle('act',i===ci);if(i===ci)b.setAttribute('aria-current','step');else b.removeAttribute('aria-current');});
};
const readP=()=>{const r=story.getBoundingClientRect();return clamp(-r.top/Math.max(1,r.height-innerHeight),0,1);};

/* renderer */
let scene3=null;
try{if(window.THREE){const t=document.createElement('canvas');if(t.getContext('webgl')||t.getContext('experimental-webgl'))scene3=build3D();}}catch(err){console.warn('3D unavailable',err);scene3=null;}
if(!scene3)scene3=buildVideo()||build2D();

function build3D(){
  const T=THREE;
  const renderer=new T.WebGLRenderer({canvas:cv,antialias:true,alpha:true,powerPreference:'high-performance'});
  renderer.setClearColor(0x000000,0);
  const scene=new T.Scene();scene.fog=new T.Fog(0x07060a,14,40);
  const cam=new T.PerspectiveCamera(42,1,.1,120);
  scene.add(new T.AmbientLight(0xffffff,.45));
  const key=new T.PointLight(0xf7931a,2.4,40);key.position.set(5,6,4);scene.add(key);
  const cool=new T.PointLight(0x8fd0ff,1.6,30);cool.position.set(-6,2,5);scene.add(cool);
  const dl=new T.DirectionalLight(0xffffff,.7);dl.position.set(-3,6,9);scene.add(dl);
  const ctex=(w,h,fn)=>{const c=document.createElement('canvas');c.width=w;c.height=h;fn(c.getContext('2d'),w,h);const t=new T.CanvasTexture(c);return t;};
  const glowT=ctex(128,128,(g)=>{const gr=g.createRadialGradient(64,64,0,64,64,64);gr.addColorStop(0,'rgba(255,255,255,1)');gr.addColorStop(.2,'rgba(255,255,255,.5)');gr.addColorStop(.5,'rgba(255,255,255,.12)');gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(0,0,128,128);});
  const sqT=ctex(32,32,(g)=>{g.fillStyle='#fff';g.fillRect(6,6,20,20);});
  const glow=(color,s,op=1)=>{const sp=new T.Sprite(new T.SpriteMaterial({map:glowT,color,transparent:true,opacity:op,blending:T.AdditiveBlending,depthWrite:false}));sp.scale.set(s,s,1);return sp;};
  const FROST=new T.Color(0x8fd0ff),LIL=new T.Color(0xc9b9ff),ORA=new T.Color(0xf7931a),GOLD=new T.Color(0xffd28a);
  const heatCol=u=>u<.5?FROST.clone().lerp(LIL,u*2):LIL.clone().lerp(ORA,(u-.5)*2);

  /* curve */
  const X0=-6.6,X1=0,Y0=-2.2,Y1=2.5;const mc0=st(0).mcap,mc1=st(80).mcap;
  const cpts=[];for(let i=0;i<=60;i++){const u=i/60;cpts.push(new T.Vector3(lerp(X0,X1,u),Y0+(Y1-Y0)*(st(u*80).mcap-mc0)/(mc1-mc0),0));}
  const curve=new T.CatmullRomCurve3(cpts);
  const TS=260,RS=10;
  const tubeG=new T.TubeGeometry(curve,TS,.05,RS,false);
  scene.add(new T.Mesh(tubeG,new T.MeshBasicMaterial({color:0x2d3846,transparent:true,opacity:.75})));
  const colorize=g=>{const n=g.attributes.position.count,col=new Float32Array(n*3);for(let i=0;i<=TS;i++)for(let j=0;j<=RS;j++){const k=i*(RS+1)+j,c=heatCol(i/TS);col[k*3]=c.r;col[k*3+1]=c.g;col[k*3+2]=c.b;}g.setAttribute('color',new T.BufferAttribute(col,3));return g;};
  const hotG=colorize(tubeG.clone());const hot=new T.Mesh(hotG,new T.MeshBasicMaterial({vertexColors:true}));scene.add(hot);
  const haloG=colorize(new T.TubeGeometry(curve,TS,.17,RS,false));const halo=new T.Mesh(haloG,new T.MeshBasicMaterial({vertexColors:true,transparent:true,opacity:.22,blending:T.AdditiveBlending,depthWrite:false}));scene.add(halo);
  // curtain under curve
  const N=TS,cp=new Float32Array(N*18),cc=new Float32Array(N*18);
  for(let i=0;i<N;i++){const a=curve.getPointAt(i/N),b=curve.getPointAt((i+1)/N),ca=heatCol(i/N),cb=heatCol((i+1)/N);
    const v=[[a.x,a.y,0,ca,1],[b.x,b.y,0,cb,1],[b.x,Y0,0,cb,0],[a.x,a.y,0,ca,1],[b.x,Y0,0,cb,0],[a.x,Y0,0,ca,0]];
    v.forEach((q,k)=>{cp.set([q[0],q[1],q[2]],i*18+k*3);const m=q[4]?1:.15;cc.set([q[3].r*m,q[3].g*m,q[3].b*m],i*18+k*3);});}
  const curG=new T.BufferGeometry();curG.setAttribute('position',new T.BufferAttribute(cp,3));curG.setAttribute('color',new T.BufferAttribute(cc,3));
  const curtain=new T.Mesh(curG,new T.MeshBasicMaterial({vertexColors:true,transparent:true,opacity:.28,side:T.DoubleSide,blending:T.AdditiveBlending,depthWrite:false}));scene.add(curtain);
  // hatch verticals
  const HV=48,hp=new Float32Array(HV*6);for(let i=0;i<HV;i++){const a=curve.getPointAt((i+.5)/HV);hp.set([a.x,a.y,0,a.x,Y0,0],i*6);}
  const hG=new T.BufferGeometry();hG.setAttribute('position',new T.BufferAttribute(hp,3));const hatch=new T.LineSegments(hG,new T.LineBasicMaterial({color:0xffb45c,transparent:true,opacity:.18,blending:T.AdditiveBlending}));scene.add(hatch);
  // threshold line
  const thG=new T.BufferGeometry().setFromPoints([new T.Vector3(X0,Y1,0),new T.Vector3(X1+.4,Y1,0)]);const th=new T.Line(thG,new T.LineDashedMaterial({color:0xf7931a,dashSize:.12,gapSize:.12,transparent:true,opacity:.6}));th.computeLineDistances();scene.add(th);
  const axG=new T.BufferGeometry().setFromPoints([new T.Vector3(X0,Y0,0),new T.Vector3(X1+.4,Y0,0)]);scene.add(new T.Line(axG,new T.LineBasicMaterial({color:0x3a3340})));
  const grid=new T.GridHelper(80,80,0x23303c,0x161d25);grid.position.y=Y0-.01;grid.material.transparent=true;grid.material.opacity=.55;scene.add(grid);

  /* blocks */
  const satTex=(lit)=>ctex(256,256,(g)=>{g.fillStyle='#120c06';g.fillRect(0,0,256,256);let s=11;for(let y=0;y<8;y++)for(let x=0;x<8;x++){s=s*16807%2147483647;const k=s%7;g.fillStyle=lit?(k===0?'#fff1d6':k<3?'#ffd28a':k<5?'#f7931a':'#a85a0a'):(k<2?'#3a2614':'#24180c');g.fillRect(14+x*29.5,14+y*29.5,22,22);}g.strokeStyle=lit?'#ffd28a':'#5a3a1a';g.lineWidth=6;g.strokeRect(3,3,250,250);});
  const dimT=satTex(false),litT=satTex(true);
  const TB=new T.Vector3(3.4,3.1,-1.2),DIR=new T.Vector3(2.7,.12,-1.4);
  const boxG=new T.BoxGeometry(1.7,1.7,1.7),edgeG=new T.EdgesGeometry(boxG);
  const blocks=[];
  for(let k=-4;k<=5;k++){const m=new T.MeshStandardMaterial({color:0x1d140b,emissive:0xffffff,emissiveMap:k===0?litT:dimT,emissiveIntensity:k===0?.25:.55,map:k===0?litT:dimT,metalness:.3,roughness:.55});
    const g=new T.Group();const mesh=new T.Mesh(boxG,m);g.add(mesh);const e=new T.LineSegments(edgeG,new T.LineBasicMaterial({color:k===0?0xffd28a:0xf7931a,transparent:true,opacity:k===0?.9:.5}));g.add(e);
    g.position.copy(TB).addScaledVector(DIR,k);g.rotation.y=-.35;scene.add(g);blocks.push({k,g,m,e});}
  const linkG=new T.BufferGeometry().setFromPoints([TB.clone().addScaledVector(DIR,-4.5),TB.clone().addScaledVector(DIR,5.5)]);const link=new T.Line(linkG,new T.LineBasicMaterial({color:0xf7931a,transparent:true,opacity:.35}));scene.add(link);
  const bGlow=glow(0xf7931a,7,0);bGlow.position.copy(TB);scene.add(bGlow);
  const ringM=new T.MeshBasicMaterial({color:0xffd28a,transparent:true,opacity:0,blending:T.AdditiveBlending,side:T.DoubleSide,depthWrite:false});
  const ring=new T.Mesh(new T.RingGeometry(.96,1.04,96),ringM);ring.position.copy(TB);scene.add(ring);
  const ring2=new T.Mesh(new T.RingGeometry(.9,1.1,4),ringM.clone());ring2.position.copy(TB);scene.add(ring2);
  const beamT=ctex(4,256,(g)=>{const gr=g.createLinearGradient(0,256,0,0);gr.addColorStop(0,'rgba(255,255,255,1)');gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(0,0,4,256);});
  const beam=new T.Mesh(new T.CylinderGeometry(.9,.25,16,48,1,true),new T.MeshBasicMaterial({color:0xf7931a,alphaMap:beamT,transparent:true,opacity:0,blending:T.AdditiveBlending,side:T.DoubleSide,depthWrite:false}));
  beam.position.copy(TB);beam.position.y+=8.6;beam.rotation.x=Math.PI;scene.add(beam);

  /* coin */
  const faceT=ctex(512,512,(g)=>{const gr=g.createRadialGradient(190,170,10,256,256,260);gr.addColorStop(0,'#ffe9bd');gr.addColorStop(.45,'#f7931a');gr.addColorStop(1,'#8a3f04');g.fillStyle=gr;g.fillRect(0,0,512,512);
    g.strokeStyle='rgba(90,38,0,.55)';g.lineWidth=5;g.beginPath();g.arc(256,256,222,0,7);g.stroke();g.lineWidth=3;for(let j=0;j<72;j++){const a=j/72*Math.PI*2;g.beginPath();g.moveTo(256+232*Math.cos(a),256+232*Math.sin(a));g.lineTo(256+248*Math.cos(a),256+248*Math.sin(a));g.stroke();}
    g.save();g.translate(256,250);g.scale(8.4,8.4);g.translate(-17,-15);g.fillStyle='rgba(90,38,0,.82)';g.beginPath();g.moveTo(17,4);g.lineTo(32,11.5);g.lineTo(17,19);g.lineTo(2,11.5);g.closePath();g.fill();
    g.beginPath();g.moveTo(8,15.6);g.lineTo(8,22);g.bezierCurveTo(8,26,26,26,26,22);g.lineTo(26,15.6);g.lineTo(17,20.2);g.closePath();g.fill();g.strokeStyle='rgba(90,38,0,.82)';g.lineWidth=1.6;g.lineCap='round';g.beginPath();g.moveTo(17,11.5);g.lineTo(29,13.6);g.lineTo(29,22);g.stroke();g.fillRect(27,22,4.2,4.2);g.restore();});
  const sideM=new T.MeshStandardMaterial({color:0xc8741a,metalness:.75,roughness:.3,emissive:0x2a1200});
  const faceM=new T.MeshStandardMaterial({map:faceT,emissive:0xffffff,emissiveMap:faceT,emissiveIntensity:.42,metalness:.45,roughness:.38});
  const coinMesh=new T.Mesh(new T.CylinderGeometry(.68,.68,.14,72),[sideM,faceM,faceM]);coinMesh.rotation.x=Math.PI/2;
  const spin=new T.Group();spin.add(coinMesh);const coin=new T.Group();coin.add(spin);const cGlow=glow(0x8fd0ff,4.2,.8);coin.add(cGlow);scene.add(coin);
  const orbA=glow(0xf7931a,1.4,0),orbB=glow(0x8fd0ff,1.4,0);scene.add(orbA,orbB);
  const orbAc=new T.Mesh(new T.BoxGeometry(.16,.16,.16),new T.MeshBasicMaterial({color:0xffd28a}));orbA.add(orbAc);
  const orbBc=new T.Mesh(new T.SphereGeometry(.09,16,16),new T.MeshBasicMaterial({color:0xdff2ff}));orbB.add(orbBc);

  /* particles */
  const small=innerWidth<700,PN=small?1100:2400;const pp=new Float32Array(PN*3),pc=new Float32Array(PN*3);
  for(let i=0;i<PN;i++){const x=-16+Math.random()*34,y=-4+Math.random()*14,z=-16+Math.random()*16;pp.set([x,y,z],i*3);const c=heatCol(clamp((x+8)/14,0,1)).lerp(GOLD,Math.random()*.2);const b=.4+Math.random()*.6;pc.set([c.r*b,c.g*b,c.b*b],i*3);}
  const pG=new T.BufferGeometry();pG.setAttribute('position',new T.BufferAttribute(pp,3));pG.setAttribute('color',new T.BufferAttribute(pc,3));
  const pts=new T.Points(pG,new T.PointsMaterial({size:.075,map:sqT,vertexColors:true,transparent:true,opacity:.9,depthWrite:false,blending:T.AdditiveBlending}));scene.add(pts);

  /* camera path */
  const KF=[[0,[1.4,-.2,9.6],[.2,.6,0]],[.10,[1.2,0,9.2],[.1,.7,0]],[.20,[-3.4,.6,8.8],[-3.6,0,0]],[.29,[-4.3,.2,8.0],[-3.8,0,0]],[.45,[-1.0,1.5,8.6],[-2.2,1.0,0]],[.56,[1.6,2.8,8.4],[2.3,2.6,-1]],[.70,[4.4,3.6,8.6],[4.2,3.2,-1.6]],[.80,[5.6,3.8,9.6],[5.0,3.3,-2.4]],[.92,[-.6,2.2,14.2],[-.6,1.4,-.5]],[1,[-.8,2.4,15],[-.6,1.4,-.5]]];
  const camAt=p=>{let i=0;while(i<KF.length-2&&p>KF[i+1][0])i++;const a=KF[i],b=KF[i+1],t=ss(clamp((p-a[0])/(b[0]-a[0]),0,1));return [a[1].map((v,j)=>lerp(v,b[1][j],t)),a[2].map((v,j)=>lerp(v,b[2][j],t))];};
  const CS=curve.getPointAt(0),CE=curve.getPointAt(1),HP=new T.Vector3(2.5,.75,2.4),CTRL=new T.Vector3(1.6,6.2,1.5);
  const bez=(a,c,b,u)=>new T.Vector3((1-u)*(1-u)*a.x+2*(1-u)*u*c.x+u*u*b.x,(1-u)*(1-u)*a.y+2*(1-u)*u*c.y+u*u*b.y,(1-u)*(1-u)*a.z+2*(1-u)*u*c.z+u*u*b.z);
  const camPos=new T.Vector3(),camLook=new T.Vector3();let first=true;
  let W_=0,H_=0;
  const resize=()=>{const w=stage.clientWidth,h=stage.clientHeight;if(w===W_&&h===H_)return;W_=w;H_=h;renderer.setPixelRatio(Math.min(devicePixelRatio||1,w<700?1.5:2));renderer.setSize(w,h,false);cam.aspect=w/h;cam.updateProjectionMatrix();};
  const render=(p,t,still)=>{resize();
    const asp=W_/H_,narrow=asp<.9;const [cp_,cl_]=camAt(p);const tp=new T.Vector3(...cp_),tl=new T.Vector3(...cl_);
    if(narrow){const dz=tp.clone().sub(tl).multiplyScalar(.75);tp.add(dz);tl.y-=1.6;tp.y-=.6;}
    if(first||still){camPos.copy(tp);camLook.copy(tl);first=false;}else{camPos.lerp(tp,.08);camLook.lerp(tl,.08);}
    if(!still){camPos.x+=Math.sin(t*.25)*.04;camPos.y+=Math.cos(t*.31)*.03;}
    cam.position.copy(camPos);cam.lookAt(camLook);
    const fill=ss(seg(p,.30,.46));const cnt=Math.floor(fill*TS)*RS*6;hot.geometry.setDrawRange(0,cnt);halo.geometry.setDrawRange(0,cnt);curtain.geometry.setDrawRange(0,Math.floor(fill*N)*6);hG.setDrawRange(0,Math.floor(fill*HV)*2);
    const heat=seg(p,.30,.56);const hc=heatCol(heat);cGlow.material.color.copy(hc);sideM.color.copy(new T.Color(0x9fb8c8).lerp(new T.Color(0xc8741a),heat));faceM.emissiveIntensity=.25+heat*.35;
    faceM.color.copy(new T.Color(0xa9d6ff).lerp(new T.Color(0xffffff),heat));
    let pos,sc=1,vis=true;
    if(p<.12){pos=HP.clone();if(!still)pos.y+=Math.sin(t*1.3)*.12;sc=1.35;}
    else if(p<.26){const u=ss(seg(p,.12,.26));pos=HP.clone().lerp(CS,u);pos.y+=Math.sin(u*Math.PI)*1.6;sc=lerp(1.35,.9,u);}
    else if(p<.48){pos=curve.getPointAt(fill);sc=.9;}
    else if(p<.62){const u=ss(seg(p,.48,.61));pos=bez(CE,CTRL,TB,u);sc=lerp(.9,.25,u*u);vis=u<.995;}
    else if(p<.82){pos=TB.clone();vis=false;}
    else{const u=ss(seg(p,.82,.9));pos=CE.clone();sc=.75*u;vis=u>.01;}
    if(p>=.26&&p<.48)pos.z+=.12;
    coin.position.copy(pos);coin.scale.setScalar(sc);coin.visible=vis;spin.rotation.y=still?.55:t*1.1;spin.rotation.z=still?0:Math.sin(t*.7)*.15;
    const lit=seg(p,.58,.63);const tb=blocks.find(b=>b.k===0);tb.m.emissiveIntensity=.25+lit*1.5;bGlow.material.opacity=lit*.9*(1-seg(p,.84,.95)*.5);
    blocks.forEach(b=>{if(b.k>0){const a=ss(seg(p,.66+(b.k-1)*.022,.68+(b.k-1)*.022));b.g.scale.setScalar(Math.max(.001,a));b.g.visible=a>.001;}if(!still)b.g.position.y=TB.y+DIR.y*b.k+Math.sin(t*.8+b.k)*.06;});
    const q=seg(p,.585,.67);ring.lookAt(cam.position);ring2.lookAt(cam.position);ring.scale.setScalar(1+q*8);ringM.opacity=q>0&&q<1?(1-q)*.9:0;ring2.scale.setScalar(1+q*5);ring2.material.opacity=q>0&&q<1?(1-q)*.6:0;
    beam.material.opacity=ss(seg(p,.62,.69))*(1-seg(p,.80,.86))*.55;beam.scale.set(1,.2+ss(seg(p,.62,.7))*.8,1);
    const sh=seg(p,.84,.9);orbA.material.opacity=sh;orbB.material.opacity=sh;orbA.visible=orbB.visible=sh>0;
    if(sh>0){const u=still?.35:(t*.32)%1,v=still?.65:(t*.32+.5)%1;const C2=CTRL.clone();C2.y+=.5;orbA.position.copy(bez(CE,C2,TB,u));const C3=CE.clone().add(TB).multiplyScalar(.5);C3.y-=1.2;orbB.position.copy(bez(TB,C3,CE,v));orbAc.rotation.set(t,t*1.3,0);}
    if(!still){pts.rotation.y=Math.sin(t*.05)*.08;pts.position.y=Math.sin(t*.2)*.15;}
    renderer.render(scene,cam);};
  return {render};
}

function buildVideo(){
  const v=$('#filmBg');if(!v||!v.canPlayType||!v.canPlayType('video/mp4'))return null;
  v.src='media/graduation-film.mp4';v.hidden=false;cv.style.display='none';let last=-1;
  const render=(p)=>{if(!v.duration||isNaN(v.duration))return;const t=Math.min(v.duration-.05,p*v.duration);if(Math.abs(t-last)>1/24&&!v.seeking){v.currentTime=t;last=t;}};
  v.addEventListener('loadedmetadata',()=>{last=-1;kick&&kick();});
  v.addEventListener('error',()=>{v.hidden=true;cv.style.display='';scene3=build2D();kick&&kick();});
  return {render};
}

function build2D(){
  const ctx=cv.getContext('2d');
  const render=(p)=>{const dpr=devicePixelRatio||1,w=stage.clientWidth,h=stage.clientHeight;if(cv.width!==w*dpr){cv.width=w*dpr;cv.height=h*dpr;}ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    const s=Math.min(w/16,h/10),ox=w*.5,oy=h*.55,X=x=>ox+x*s,Y=y=>oy-y*s;const fill=ss(seg(p,.30,.46));
    ctx.lineWidth=3;ctx.strokeStyle='#2d3846';ctx.beginPath();for(let i=0;i<=60;i++){const u=i/60,x=-6.6+6.6*u,y=-2.2+4.7*(st(u*80).mcap-st(0).mcap)/(st(80).mcap-st(0).mcap);i?ctx.lineTo(X(x),Y(y)):ctx.moveTo(X(x),Y(y));}ctx.stroke();
    const g=ctx.createLinearGradient(X(-6.6),0,X(0),0);g.addColorStop(0,'#8fd0ff');g.addColorStop(.5,'#c9b9ff');g.addColorStop(1,'#f7931a');ctx.strokeStyle=g;ctx.lineWidth=4;ctx.beginPath();let cx=0,cy=0;
    for(let i=0;i<=Math.floor(60*fill);i++){const u=i/60,x=-6.6+6.6*u,y=-2.2+4.7*(st(u*80).mcap-st(0).mcap)/(st(80).mcap-st(0).mcap);cx=X(x);cy=Y(y);i?ctx.lineTo(cx,cy):ctx.moveTo(cx,cy);}ctx.stroke();
    const lit=seg(p,.58,.63);ctx.fillStyle=lit?`rgba(247,147,26,${.3+lit*.6})`:'#1d140b';ctx.strokeStyle='#f7931a';ctx.lineWidth=2;ctx.fillRect(X(2.6),Y(4),s*1.7,s*1.7);ctx.strokeRect(X(2.6),Y(4),s*1.7,s*1.7);
    if(p<.6){ctx.fillStyle='#f7931a';ctx.beginPath();ctx.arc(p<.3?X(2.6):cx,p<.3?Y(1):cy,s*.6,0,7);ctx.fill();}};
  return {render};
}

const frame=now=>{raf=null;if(!running)return;const t=(now-t0)/1000;target=readP();
  if(reduce()){P=target;}else{P+= (target-P)*.12;if(Math.abs(target-P)<.0004)P=target;}
  scene3.render(P,t,reduce());overlay(P);
  if(!reduce())raf=requestAnimationFrame(frame);};
const kick=()=>{if(running&&!raf)raf=requestAnimationFrame(frame);};
const setRun=()=>{const r=isActive&&inView;if(r&&!running){running=true;kick();}else if(!r){running=false;if(raf){cancelAnimationFrame(raf);raf=null;}}};
new IntersectionObserver(es=>{inView=es[0].isIntersecting;setRun();}).observe(story);
addEventListener('scroll',()=>{if(reduce())kick();},{passive:true});
addEventListener('resize',kick);
const mb=$('#motionBtn');
const syncBtn=()=>{mb.setAttribute('aria-pressed',paused);mb.textContent=paused?'Play motion':'Pause motion';mb.hidden=RM.matches;};
mb.onclick=()=>{paused=!paused;syncBtn();if(!paused){t0=performance.now()-0;}kick();};
RM.addEventListener&&RM.addEventListener('change',()=>{syncBtn();kick();});
syncBtn();
window.STORY={active:a=>{isActive=a;setRun();if(a)kick();},capture:(p,t)=>{isActive=false;setRun();scene3.render(p,t,false);overlay(p);}};
GRAD.boot();
}
</script>

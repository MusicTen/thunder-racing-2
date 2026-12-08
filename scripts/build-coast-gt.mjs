// Original reference-inspired bodywork. Coordinates are metres, with the nose along +Z.
import * as T from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { writeFile } from 'node:fs/promises';

// The exporter uses the browser FileReader interface to pack binary chunks.
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend?.();
  }
};

const material = (name, color, metalness, roughness, glow) => {
  const m = new T.MeshStandardMaterial({name,color,metalness,roughness,side:T.DoubleSide});
  if (glow) m.emissive.set(glow);
  return m;
};
const paint = material('paint','#1255a1',.7,.21);
const black = material('carbon lacquer','#0d131d',.72,.15);
const composite = material('woven splitter','#343539',.52,.31);
const seal = material('rubber seal','#090b0e',.06,.61);
const reflector = material('reflector','#8996a2',.94,.105);
const rotor = material('brushed rotor','#484749',.76,.4);
const ceramic = material('caliper','#a13619',.45,.31);
const lens = material('projector glass','#26394b',.32,.065);
lens.transparent=true; lens.opacity=.38; lens.depthWrite=false;
const glass = material('glass','#101922',.24,.066);
glass.transparent=true;
glass.opacity=.68;
glass.depthWrite=false;
const chrome = material('polished alloy','#c9d0d3',.88,.21);
const spoke = material('spoke','#4e565e',.79,.31);
const spokeEdge = material('spoke edge','#909ca6',.9,.23);
const alloy = material('machined wheel','#8e9ba3',.86,.25);
const graphite = material('graphite','#2d3339',.56,.35);
const rubber = material('tyre','#171819',.04,.74);
const recess = material('intake shadow','#101519',.16,.55);
const led = material('daylight','#deeefe',.2,.18,'#b5d6f8');
const tail = material('taillamp','#a41213',.35,.22,'#ff2019');
const v = (x,y,z) => new T.Vector3(x,y,z);
const clamp = T.MathUtils.clamp;
const smooth = (a,b,t) => T.MathUtils.smoothstep(t,a,b);
const wheelZ = [-1.39,1.35];
const axleY = .373;

function surface(rows,cols,point) {
  const vertices=[], indices=[];
  for(let i=0;i<=rows;i++) for(let j=0;j<=cols;j++){
    vertices.push(...point(i/rows,j/cols).toArray());
    if(i<rows && j<cols){
      const a=i*(cols+1)+j, b=a+cols+1;
      indices.push(a,b,a+1,b,b+1,a+1);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  g.setIndex(indices);g.computeVertexNormals();
  return g;
}

// z, half-width, bonnet/deck centre height, shoulder height.
const sections=[
  [-2.22,.83,.60,.58],[-2.05,.97,.73,.72],[-1.43,1.02,.81,.83],
  [-.83,.99,.82,.79],[-.25,.94,.76,.76],[.45,.94,.79,.76],
  [1.04,1.00,.78,.84],[1.43,1.01,.68,.82],[1.85,.96,.57,.70],[2.19,.87,.52,.62],
];
function section(z,k){
  const i=Math.max(0,sections.findIndex((p,j)=>j<sections.length-1&&z<=sections[j+1][0]));
  const a=sections[i],b=sections[i+1],t=clamp((z-a[0])/(b[0]-a[0]),0,1);
  const p=sections[Math.max(0,i-1)][k],q=sections[Math.min(i+2,sections.length-1)][k];
  return .5*((2*a[k])+(-p+b[k])*t+(2*p-5*a[k]+4*b[k]-q)*t*t+(-p+3*a[k]-3*b[k]+q)*t*t*t);
}
function arch(z){
  const dz=Math.min(...wheelZ.map(a=>Math.abs(a-z)));
  return dz<.405 ? axleY+Math.sqrt(.405**2-dz**2) : .16+.20*(1-smooth(.405,.48,dz));
}
function bodyPoint(z,u){
  const a=Math.abs(u),width=section(z,1);
  const bonnet=smooth(.74,1.19,z);
  const shoulder=.79-.18*smooth(1.38,2.19,z);
  const ridge=.055*Math.exp(-(((a-shoulder)/.16)**2))
    +bonnet*(.026*Math.exp(-(((a-.39)/.09)**2))-.024*Math.exp(-(((a-.57)/.14)**2)))
    +.017*Math.exp(-(((z+1.44)/.52)**2))*a;

  const y=T.MathUtils.lerp(section(z,2),section(z,3),a**1.4)+ridge-.064*smooth(.82,1,a);
  return v(u*width,y,z-.22*a*a*smooth(1.52,2.19,z)+.10*a*a*(1-smooth(-2.22,-1.8,z)));
}
// The character line under the window flows into an inset air channel.
function flank(z,u,side){
  const p=bodyPoint(z,side);
  const door=smooth(-1.02,-.58,z)*(1-smooth(.48,.98,z));
  const sculpt=.022*Math.sin(u*Math.PI)-.054*u
    +.017*Math.exp(-(((u-.22)/.13)**2))-.064*door*Math.sin(u*Math.PI)**2
    -.045*Math.exp(-(((z+.45)/.32)**2))*Math.sin(Math.PI*u);
  return v(p.x+side*sculpt,T.MathUtils.lerp(p.y,Math.min(arch(z),p.y-.016),u),p.z);
}
function cabin(z,angle){
  const rise=.46*Math.sin(Math.PI*clamp((z+1.52)/2.55,0,1))**.82;
  return v(Math.cos(angle)*(.79-.045*Math.cos(z*2)),.755+rise*Math.sin(angle)**.66,z);
}

async function build(far){
  const scene=new T.Scene(), buckets=new Map();
  const detail=(near,low)=>far?low:near;
  function part(mat,geo,owner=scene){
    // Use metre-scaled coordinates across joined panels. Lathed tyres retain
    // their angular UVs, including the wrap seam along the circumference.
    if(mat!==rubber || !geo.attributes.uv){
      const pos=geo.attributes.position,uv=[];
      for(let i=0;i<pos.count;i++){
        const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
        uv.push(x+.59*z,y+.81*z);
      }
      geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    }
    const parts=buckets.get(owner)||new Map();buckets.set(owner,parts);
    if(!parts.has(mat))parts.set(mat,[]);
    parts.get(mat).push(geo.index?geo.toNonIndexed():geo);
  }
  function tube(mat,points,r,owner=scene,closed=false){
    if(mat===graphite && r<.0035 && !far){
      const a=points[0],b=points.at(-1),axis=b.clone().sub(a);
      const strand=new T.CylinderGeometry(r,r,axis.length(),4,1,true);
      strand.applyQuaternion(new T.Quaternion().setFromUnitVectors(v(0,1,0),axis.normalize()));
      part(mat,strand.translate(...a.clone().lerp(b,.5).toArray()),owner);return;
    }
    const curve=new T.CatmullRomCurve3(points,closed,'centripetal');
    const samples=points.length*detail(closed?3:points.length>10?1:2,1);
    part(mat,new T.TubeGeometry(curve,samples,r,detail(6,4),closed),owner);
  }
  function oval(mat,x,y,z,rx,ry,rz,owner=scene){
    part(mat,new T.SphereGeometry(1,detail(rx<.09?12:20,10),detail(rx<.09?6:10,5)).scale(rx,ry,rz).translate(x,y,z),owner);
  }
  function box(mat,x,y,z,w,h,d,owner=scene){
    part(mat,new T.BoxGeometry(w,h,d).translate(x,y,z),owner);
  }
  for(const [start,end,finish] of [[-2.22,-.60,black],[-.60,2.19,paint]]){
    part(finish,surface(detail(64,32),detail(40,18),(t,u)=>bodyPoint(start+(end-start)*t,u*2-1)));
    for(const side of [-1,1]){
      part(finish,surface(detail(96,48),detail(14,7),(t,u)=>flank(start+(end-start)*t,u,side)));
    }
  }
  if(!far)for(const side of [-1,1]){
    // Raised bonnet shoulders, panel breaks and the windscreen cowl.
    for(const sign of [.36,.675]){
      const line=Array.from({length:32},(_,i)=>{
        const t=i/31,z=1.02+1.166*t;
        const p=bodyPoint(z,side*(sign+.115*(1-t)-.083*t*t));
        p.y+=.001;return p;
      });
      tube(seal,line,sign<.5?.0028:.0018);
    }
    const door=[];
    for(const [z,u] of [[-.53,.01],[-.44,.2],[-.42,.49],[-.36,.76],[-.24,.89],[.06,.916],[.51,.915],[.70,.86],[.77,.59],[.785,.27],[.75,.02]]){
      const pt=flank(z,u,side);pt.x+=side*.004;door.push(pt);
    }
    tube(seal,door,.0042);
    tube(chrome,Array.from({length:25},(_,i)=>flank(-.51+i*.052,.055,side)),.004);
    const crease=Array.from({length:33},(_,i)=>flank(-.50+i*.04,.86,side));
    tube(paint,crease,.009);
    if(side===1){
      const wiper=Array.from({length:15},(_,i)=>cabin(1.023,.48+2.18*i/14));
      tube(seal,wiper,.011);
    }
  }
  // Glazing, roof spine and narrow bonded seals share the same curved canopy.
  for(const [start,end,top] of [[-1.52,-.73,glass],[-.73,.18,black],[.18,1.03,glass]]){
    for(const [lo,hi,mat] of [[.004,.77,glass],[.77,Math.PI-.77,top],[Math.PI-.77,Math.PI-.004,glass]]){
      part(mat,surface(detail(22,11),detail(22,10),(t,u)=>cabin(start+(end-start)*t,hi+(lo-hi)*u)));
    }
  }
  oval(recess,0,.79,-.16,.762,.10,1.01);
  oval(graphite,0,.835,.39,.681,.084,.26);
  for(const x of [-.31,.31]){
    oval(recess,x,.912,-.39,.195,.163,.115);
    oval(graphite,x,1.04,-.444,.122,.099,.073);
  }
  part(graphite,new T.TorusGeometry(.113,.012,7,32).rotateX(.22).translate(.32,.927,.175));
  oval(recess,.32,.922,.18,.047,.038,.037);
  // A touring driver is visible behind the tinted windscreen in the low tracking shot.
  oval(graphite,.32,.938,-.214,.143,.137,.104);
  oval(graphite,.32,1.077,-.20,.083,.098,.087);
  oval(recess,.32,1.086,-.133,.077,.036,.036);
  for(const side of [-1,1]){
    const hand=v(.32+side*.089,.945,.178);
    tube(graphite,[v(.32+side*.12,.97,-.21),v(.32+side*.139,.89,-.034),hand],.026);
    oval(recess,hand.x,hand.y,hand.z,.028,.023,.035);
  }
  for(const side of [-1,1]){
    const a=side===1?.76:Math.PI-.76;
    const seam=Array.from({length:16},(_,i)=>cabin(-1.47+i*2.47/15,a));
    tube(black,seam,.022);
    // A chrome C-line encloses the dark scallop behind each door.
    const sidePoint=(x,y,z)=>v(side*x,y,z);
    // Concave, tapered inlet surrounded by the painted return and the C-line.
    const inlet=(t,u)=>{
      const z=-.95+.46*t+.12*(u-.5);
      const half=.263*Math.sin(Math.PI*t)**.65;
      return sidePoint(1.009-.117*t-.015*Math.sin(Math.PI*u),.49+(2*u-1)*half,z);
    };
    part(seal,surface(28,10,inlet));
    for(const edge of [0,1]){
      tube(black,Array.from({length:27},(_,i)=>inlet(i/26,edge)),.014);
    }
    if(!far)for(let j=1;j<10;j++){
      const slat=Array.from({length:12},(_,i)=>inlet(i/14+.09,j/10));
      tube(graphite,slat,.0032);
    }
    if(!far){
      for(const phi of [.77,2.37]){
        if((phi<1)!==(side>0))continue;
        tube(black,Array.from({length:20},(_,i)=>cabin(.16+.86*i/19,phi)),.025);
      }
      tube(seal,Array.from({length:31},(_,i)=>cabin(-1.43+2.41*i/30,side>0?.033:Math.PI-.033)),.012);
      tube(black,Array.from({length:16},(_,i)=>cabin(-.64+.23*i/15,side>0?.043+.71*i/15:Math.PI-.043-.71*i/15)),.023);
    }
    const cLine=[[.94,.18,.86],[.947,.18,.10],[.98,.215,-.55],[1.01,.38,-.92],
      [1.018,.64,-1.02],[.99,.792,-.96]].map(p=>sidePoint(...p));
    for(const [z,phi] of [[-.94,.18],[-.84,.5],[-.67,.70],[-.44,.76],[-.12,.76]]){
      const pt=cabin(z,side>0?phi:Math.PI-phi);pt.x+=side*.004;cLine.push(pt);
    }
    tube(chrome,cLine,.015);
    tube(composite,[[.88,.145,1],[.96,.145,.20],[.98,.17,-.66],[.94,.20,-1.02]].map(p=>sidePoint(...p)),.042);
    tube(graphite,[[.72,.83,.66],[.95,.88,.60],[1.02,.89,.56]].map(p=>sidePoint(...p)),.021);
    oval(black,side*1.035,.905,.54,.115,.055,.152);
    oval(chrome,side*1.04,.905,.439,.083,.035,.032);
    const handle=flank(-.22,.17,side);
    oval(seal,handle.x,handle.y,handle.z,.014,.023,.10);
    oval(chrome,handle.x+side*.016,handle.y+.005,handle.z,.013,.011,.08);
    for(const ax of wheelZ){
      const lip=Array.from({length:29},(_,i)=>{
        const angle=Math.PI*i/28, z=ax+.411*Math.cos(angle);
        return sidePoint(section(z,1)-.005,axleY+.409*Math.sin(angle),z);
      });
      tube(ax>0?paint:black,lip,.018);
    }
  }
  // Build the bumper as a continuous curved skin with real openings. Its upper
  // boundary is exactly the final bonnet section. Each recess sits behind it.
  function fascia(x,y,depth=0){
    const curve=.026*Math.sin((y-.12)*Math.PI/.42)*(.4+.6*Math.cos(x*7))*(1-smooth(.425,.52,y));
    return v(x,y,2.19-.22*(x/.87)**2+curve+depth);
  }
  const outlinePoints=[[-.217,.142],[-.253,.22],[-.245,.355],[-.19,.448],[-.082,.499],[0,.506],
    [.082,.499],[.19,.448],[.245,.355],[.253,.22],[.217,.142],[0,.126]];
  const shoeCurve=new T.CatmullRomCurve3(outlinePoints.map(([x,y])=>v(x,y,0)),true);
  const shoe=Array.from({length:detail(48,24)},(_,i)=>{
    const {x,y}=shoeCurve.getPoint(i/detail(48,24));return [x,y];
  });
  const vent=[[.32,.164],[.77,.167],[.846,.212],[.828,.394],[.722,.437],[.34,.403],[.298,.345]];
  const light=[[.405,.467],[.51,.461],[.784,.494],[.854,.526],[.842,.565],[.706,.559],[.425,.523]];
  const bezel=new T.Shape();
  for(let i=0;i<=64;i++){
    const p=bodyPoint(2.19,i/32-1);
    if(!i)bezel.moveTo(p.x,p.y);else bezel.lineTo(p.x,p.y);
  }
  bezel.lineTo(.889,.44);bezel.lineTo(.856,.173);bezel.lineTo(.78,.119);
  bezel.lineTo(.30,.109);bezel.lineTo(0,.102);bezel.lineTo(-.30,.109);
  bezel.lineTo(-.78,.119);bezel.lineTo(-.856,.173);bezel.lineTo(-.889,.44);bezel.closePath();
  function opening(contour){
    const path=new T.Path(contour.map(([x,y])=>new T.Vector2(x,y)));
    path.closePath();bezel.holes.push(path);
  }
  opening(shoe);
  for(const side of [-1,1]){
    const mirror=poly=>poly.map(([x,y])=>[x*side,y]);
    opening(mirror(vent));opening(mirror(light));
    for(const poly of [vent,light]){
      const rim=mirror(poly);
      part(graphite,surface(1,rim.length,(t,u)=>{
        const [x,y]=rim[Math.round(u*rim.length)%rim.length];
        return fascia(x,y,-.033*t);
      }));
    }
    for(let k=0;k<4;k++){
      const x=side*(.467+k*.098), y=.492+k*.0125;
      const outline=[[-.035,.016],[.031,.017],[.036,.011],[.033,-.016],[-.03,-.016],[-.036,-.006]]
        .map(([dx,dy])=>fascia(x+dx,y+dy,-.012));
      tube(led,outline,.0042,scene,true);
      if(!far){
        const c=fascia(x,y,-.023);
        oval(reflector,c.x,c.y,c.z,.031,.015,.009);
        oval(lens,c.x,c.y,c.z+.009,.029,.014,.011);
        tube(reflector,outline.map(p=>p.clone().add(v(0,-.004,-.004))),.005,scene,true);
      }
    }
    if(!far){
      // Two slanted sets of wires recess behind the painted bumper opening.
      for(const dir of [-1,1])for(let k=0;k<39;k++){
        const pts=[];
        for(let j=0;j<24;j++){
          const y=.171+j*.011,x=.192+k*.02+dir*(y-.29)*.61;
          if(x>.309+.09*Math.abs(y-.3) && x<.828-.31*Math.abs(y-.305) && y<.39+x*.038)pts.push(fascia(x*side,y,-.034));
        }
        if(pts.length>1)tube(graphite,[pts[0],pts[pts.length>>1],pts.at(-1)],.00185);
      }
      tube(black,mirror(light).map(([x,y])=>fascia(x,y,.002)),.006,scene,true);
    }
    tube(composite,[.34,.51,.69,.79].map(x=>fascia(side*x,.186,.004)),.012);
    // Bridge the perimeter to the last sampled side panel without a gap.
    const edge=[bodyPoint(2.19,side),fascia(side*.889,.44),fascia(side*.856,.173),fascia(side*.78,.119)];
    part(paint,surface(3,6,(t,u)=>{
      const pt=edge[Math.round(t*3)].clone();
      return pt.lerp(flank(2.19,t,side),u).add(v(side*.014*Math.sin(u*Math.PI),0,0));
    }));
    tube(composite,[fascia(side*.78,.125,.014),fascia(side*.85,.132,.01),v(side*.89,.149,1.895),v(side*.913,.155,1.813)],.021);
  }
  const skin=new T.ShapeGeometry(bezel).toNonIndexed();
  const flat=skin.attributes.position,vertices=[];
  function skinTriangle(a,b,c){
    const dist=Math.max(a.distanceTo(b),b.distanceTo(c),c.distanceTo(a));
    if(dist>detail(.076,.135)){
      const ab=a.clone().lerp(b,.5),bc=b.clone().lerp(c,.5),ca=c.clone().lerp(a,.5);
      skinTriangle(a,ab,ca);skinTriangle(ab,b,bc);skinTriangle(ca,bc,c);skinTriangle(ab,bc,ca);
    }else for(const p of [a,b,c])vertices.push(...fascia(p.x,p.y).toArray());
  }
  for(let i=0;i<flat.count;i+=3)skinTriangle(...[i,i+1,i+2].map(n=>new T.Vector3().fromBufferAttribute(flat,n)));
  const face=new T.BufferGeometry();face.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  const normals=[];
  for(let i=0;i<vertices.length;i+=3){
    const [x,y]=[vertices[i],vertices[i+1]];
    const dx=fascia(x+.001,y).sub(fascia(x-.001,y)),dy=fascia(x,y+.001).sub(fascia(x,y-.001));
    normals.push(...dx.cross(dy).normalize().toArray());
  }
  face.setAttribute('normal',new T.Float32BufferAttribute(normals,3));part(paint,face);
  part(recess,surface(10,48,(t,u)=>{
    const x=(u*2-1)*.856, top=bodyPoint(2.19,x/.87).y-.026;
    return fascia(x,.136+(top-.136)*t,-.052);
  }));
  tube(chrome,shoe.map(([x,y])=>fascia(x,y,.008)),.009,scene,true);
  tube(composite,[-.85,-.65,-.28,0,.28,.65,.85].map(x=>fascia(x,.105+.030*x*x,.012)),.024);
  if(!far){
    for(const dir of [-1,1]) for(let i=-16;i<=16;i++){
      const pts=[];
      for(let j=0;j<=36;j++){
        const y=.146+j*.0097,x=i*.030+dir*(y-.32)*.50;
        const limit=.232*Math.sqrt(Math.max(0,1-((y-.25)/.254)**2));
        if(Math.abs(x)<limit)pts.push(fascia(x,y,-.023));
      }
      if(pts.length>1)tube(graphite,[pts[0],pts.at(-1)],.003);
    }
  }
  // Full-width rear lamp, diffuser fins and paired exhaust tips.
  part(black,surface(9,44,(t,u)=>v((u*2-1)*.86,.16+.45*t,-2.213+.095*(u*2-1)**2)));
  tube(tail,[-.86,-.65,0,.65,.86].map(x=>v(x,.545+.025*x*x,-2.236+.088*x*x)),.016);
  for(let i=-3;i<=3;i++)box(graphite,i*.165,.15,-2.09,.022,.16,.33);
  for(const x of [-.60,.60]){
    oval(recess,x,.239,-2.221,.115,.069,.024);
    tube(chrome,Array.from({length:18},(_,i)=>v(x+.115*Math.cos(i*Math.PI/9),.239+.070*Math.sin(i*Math.PI/9),-2.24)),.011,scene,true);
  }
  box(recess,0,.164,0,1.66,.10,3.92);
  for(const side of [-1,1])for(const z of wheelZ){
    const wheel=new T.Group();
    wheel.name='Wheel'+(z>0?'Front':'Rear')+(side>0?'L':'R');
    wheel.position.set(side*.874,axleY,z);scene.add(wheel);
    const profile=[[.249,-.124],[.315,-.127],[.36,-.112],[.373,-.080],[.373,.078],[.362,.108],[.315,.128],[.252,.126],[.249,-.124]];
    part(rubber,new T.LatheGeometry(profile.map(([r,d])=>new T.Vector2(r,d)),detail(64,32)).rotateZ(-Math.PI/2),wheel);
    const rim=(rad,tubeR,dx,m)=>part(m,new T.TorusGeometry(rad,tubeR,detail(6,4),detail(48,28)).rotateY(Math.PI/2).translate(dx,0,0),wheel);
    rim(.265,.017,side*.127,chrome);
    rim(.244,.012,side*.115,graphite);
    const disk=new T.CylinderGeometry(.222,.222,.025,detail(48,24)).rotateZ(Math.PI/2).translate(side*.075,0,0);
    part(rotor,disk,wheel);
    if(!far){
      // The calipers stay on the uprights while the drilled rotors spin.
      box(ceramic,side*.976,axleY+.022,z-.161,.034,.178,.046);
      rim(.298,.003,side*.13,rubber);rim(.324,.002,side*.127,rubber);
      rim(.355,.002,side*.117,rubber);
      rim(.217,.003,side*.09,chrome);
      for(let i=0;i<32;i++)for(const radius of [.163,.196]){
        const a=i*Math.PI/16+radius*4;
        part(seal,new T.CircleGeometry(.006,6).rotateY(side*Math.PI/2)
          .translate(side*.089,radius*Math.sin(a),radius*Math.cos(a)),wheel);
      }
    }
    for(let i=0;i<10;i++){
      const a=i*Math.PI/5;
      for(const fork of [-1,1]){
        const pts=[[.067,a],[.155,a+.08],[.252,a+.09+fork*.10]].map(([r,angle])=>v(side*.132,r*Math.sin(angle),r*Math.cos(angle)));
        tube(spoke,pts,.014,wheel);
        tube(spokeEdge,pts.map(p=>p.clone().add(v(side*.010,0,0))),.008,wheel);
      }
    }
    oval(alloy,side*.139,0,0,.024,.063,.063,wheel);
    oval(black,side*.163,0,0,.006,.032,.032,wheel);
    rim(.032,.002,side*.168,chrome);
    if(!far)for(let i=0;i<5;i++)oval(graphite,side*.158,.044*Math.sin(i*Math.PI*.4),.044*Math.cos(i*Math.PI*.4),.008,.009,.009,wheel);
  }
  for(const [owner,parts] of buckets) for(const [mat,geos] of parts){
    const mesh=new T.Mesh(mergeVertices(mergeGeometries(geos)),mat);
    mesh.name=owner===scene?mat.name:owner.name+'_'+mat.name;owner.add(mesh);
  }
  const data=await new GLTFExporter().parseAsync(scene,{binary:true});
  await writeFile(new URL('../www/models/coast-gt'+(far?'-far':'')+'.glb',import.meta.url),Buffer.from(data));
}
await build(false);
await build(true);

import * as T from '../vendor/three.module.min.js';
import { canvasTexture, mulberry32 } from './util.js';

export const SECTION = 80;
const RADIUS = 5;
const HALF = 4.65;
const roadX = s => 21*Math.sin(s/109)+11*Math.sin(s/63+.6)+5*Math.sin(s/42);
export const roadY = s => 10+2.2*Math.sin(s/91)+1.7*Math.sin(s/183);
export const heading = s => Math.atan((roadX(s+.25)-roadX(s-.25))/.5);
export function roadPoint(s, offset=0, anchor=s) {
  const a=heading(s);
  return new T.Vector3(roadX(s)+offset*Math.cos(a),roadY(s),s-anchor-offset*Math.sin(a));
}

function relief(s,x) {
  if (x < -HALF) {
    const d=-x-HALF;
    return -d*(.88+.42*Math.sin(s/46))+.46*Math.sin(s/2.8+d)*Math.min(1,d/3);
  }
  const d=Math.max(0,x-HALF-1.2);
  return d*(.90+.47*Math.sin(s/65)+.25*Math.sin(s/21))
    + Math.min(d/4,1)*(1.6*Math.sin(s/5.7+d*.41)+.85*Math.sin(s/2.4-d*.63));
}

function strip(start,columns,sample,steps=32) {
  const positions=[],uv=[],indices=[];
  for(let i=0;i<=steps;i++) for(let j=0;j<columns.length;j++){
    const [x,y,z,u,v]=sample(start+SECTION*i/steps,columns[j]);
    positions.push(x,y,z);uv.push(u,v);
    if(i<steps && j<columns.length-1){
      const a=i*columns.length+j,b=a+columns.length;
      indices.push(a,b,a+1,b,b+1,a+1);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(indices);g.computeVertexNormals();
  return g;
}

function pineAtlas() {
  return canvasTexture(256,256,(ctx,w,h)=>{
    const random=mulberry32(7126);
    ctx.strokeStyle='#584c36';ctx.lineCap='round';
    const branches=[[124,88],[65,116],[195,114],[90,84],[158,64],[138,53]];
    for(const [x,y] of branches){
      ctx.lineWidth=5;ctx.beginPath();ctx.moveTo(128,251);
      ctx.quadraticCurveTo(125,158,x,y);ctx.stroke();
    }
    // Overlapping clusters of needles give the maritime pine its irregular umbrella crown.
    for(const [x,y] of branches){
      for(let i=0;i<950;i++){
        const a=random()*Math.PI*2, r=Math.sqrt(random());
        const dx=Math.cos(a)*r*55,dy=Math.sin(a)*r*32;
        const light=21+random()*20-dy*.29-dx*.09;
        ctx.fillStyle='hsl('+ (76+random()*16) +' 27% '+light+'%)';
        ctx.beginPath();ctx.ellipse(x+dx,y+dy,2+random()*5,1+random()*3,-.25,0,Math.PI*2);ctx.fill();
      }
    }
  });
}

export class CoastalRoad {
  constructor(scene,asphalt,rock) {
    this.scene=scene;
    this.sections=new Map();
    this.road=new T.MeshStandardMaterial({map:asphalt,roughness:.91});
    this.shutter={value:0};
    // The road UV runs forward one unit per 20 m. Average an exposure along
    // this axis only, preserving crisp edges in the direction of travel.
    this.road.onBeforeCompile=shader=>{
      shader.uniforms.shutter=this.shutter;
      shader.fragmentShader='uniform float shutter;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
        #ifdef USE_MAP
          vec2 dv=vec2(0.,shutter*.25);
          vec4 asphalt=texture2D(map,vMapUv)*.24;
          asphalt+=(texture2D(map,vMapUv+dv)+texture2D(map,vMapUv-dv))*.21;
          asphalt+=(texture2D(map,vMapUv+dv*2.)+texture2D(map,vMapUv-dv*2.))*.17;
          diffuseColor*=asphalt;
        #endif
      `);
    };
    this.stone=new T.MeshStandardMaterial({map:rock,color:'#e1d8c3',roughness:.95,side:T.DoubleSide});
    this.rail=new T.MeshStandardMaterial({color:'#b6bdbe',metalness:.67,roughness:.33,side:T.DoubleSide});
    this.leaves=new T.MeshLambertMaterial({map:pineAtlas(),alphaTest:.38,side:T.DoubleSide});
    this.postGeometry=new T.BoxGeometry(.10,.88,.12);
    this.treeGeometry=new T.PlaneGeometry(1,1).translate(0,.5,0);
  }

  build(index) {
    const start=index*SECTION, group=new T.Group(), shared=[this.postGeometry,this.treeGeometry];
    const add=(g,mat)=>{
      const mesh=new T.Mesh(g,mat);mesh.receiveShadow=true;group.add(mesh);
    };
    const sectionPoint=(s,x,h,u,v)=>{
      const p=roadPoint(s,x,start);
      return [p.x,p.y+h,p.z,u,v];
    };
    add(strip(start,[-HALF,HALF],(s,x)=>sectionPoint(s,x,0,(x+HALF)/(2*HALF),(s-start)/20)),this.road);
    for(const cols of [[-54,-32,-20,-13,-9,-6,-HALF],[HALF,6,8,11,15,21,30,44,65,96]]){
      add(strip(start,cols,(s,x)=>{
        const h=relief(s,x);
        return sectionPoint(s,x,h-.014,(s-start)/8,(h*.85+x*.52)/7);
      },48),this.stone);
    }
    for(const side of [-1,1]){
      // Two folds pick up a bright rim and a darker band along the steel crash rail.
      const profile=[[.03,.49],[-.034,.54],[.034,.59],[.035,.63],[-.029,.68],[.030,.74],[.016,.77]];
      add(strip(start,profile,(s,[dx,h])=>sectionPoint(s,side*(HALF+.24+dx),h,0,0)),this.rail);
    }
    const obj=new T.Object3D();
    const poles=new T.InstancedMesh(this.postGeometry,this.rail,32);
    for(let i=0;i<32;i++){
      const s=start+Math.floor(i/2)*5;
      obj.position.copy(roadPoint(s,(i%2?1:-1)*(HALF+.34),start));obj.position.y+=.35;
      obj.rotation.set(0,heading(s),0);obj.updateMatrix();poles.setMatrixAt(i,obj.matrix);
    }
    poles.castShadow=true;group.add(poles);
    const rnd=mulberry32(Math.imul(index,16777619)^13793);
    const trees=new T.InstancedMesh(this.treeGeometry,this.leaves,80);
    const tint=new T.Color();
    for(let i=0;i<40;i++){
      const s=start+rnd()*SECTION;
      const shrub=i%3!==0;
      const x=i%7===0?-HALF-3.7-rnd()*4:HALF+2.5+rnd()*(shrub?20:42);
      const h=(x<0?.87:shrub?1.25:4.9)*(1+rnd()*.7);
      obj.position.copy(roadPoint(s,x,start));obj.position.y+=relief(s,x)-h*.08;
      obj.scale.set(h*(shrub?1.6:1.15),h,1);
      const angle=rnd()*Math.PI;tint.setScalar(.72+.27*rnd());
      for(let j=0;j<2;j++){
        obj.rotation.set(0,angle+j*Math.PI/2,0);obj.updateMatrix();
        trees.setMatrixAt(i*2+j,obj.matrix);trees.setColorAt(i*2+j,tint);
      }
    }
    group.add(trees);
    group.userData.release=()=>group.children.forEach(mesh=>{
      if(mesh.isInstancedMesh)mesh.dispose();
      if(!shared.includes(mesh.geometry))mesh.geometry.dispose();
    });
    this.scene.add(group);
    return group;
  }

  update(distance) {
    const index=Math.floor(distance/SECTION);
    for(const [i,group] of this.sections){
      if(Math.abs(i-index)<=RADIUS)continue;
      this.scene.remove(group);group.userData.release();this.sections.delete(i);
    }
    for(let i=index-RADIUS;i<=index+RADIUS;i++){
      if(!this.sections.has(i))this.sections.set(i,this.build(i));
      this.sections.get(i).position.z=i*SECTION-distance;
    }
  }
}

export function makeSea(){
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{time:{value:0},travel:{value:0}},
    vertexShader:`varying vec3 world;void main(){world=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);}`,
    fragmentShader:`varying vec3 world;uniform float time,travel;
      void main(){
        vec2 p=world.xz+vec2(0.,travel);
        // Integer multiples of the same wavelength keep the phase continuous on rebasing.
        vec2 q=p*(6.2831853/256.);
        float a=sin(11.*q.x+19.*q.y+time*1.7), b=sin(23.*q.x-31.*q.y-time*1.3);
        float c=sin(43.*q.x+53.*q.y+1.8*a+time*2.7);
        float ripple=sin(105.*q.x-49.*q.y+2.1*b+time*2.3)*cos(35.*q.x+83.*q.y+2.4*a);
        vec3 n=normalize(vec3(.09*a+.065*c+.055*ripple,1.,.10*b+.08*c-.085*ripple));
        vec3 eye=normalize(cameraPosition-world), sun=normalize(vec3(-.55,.45,-.64));
        float sparkle=pow(max(dot(n,normalize(sun+eye)),0.),130.);
        float fresnel=pow(1.-max(dot(n,eye),0.),3.);
        vec3 col=mix(vec3(.027,.135,.22),vec3(.25,.42,.55),fresnel)+(.009*a+.011*b)+sparkle*vec3(2.5,2.3,1.8);
        col=mix(col,vec3(.48,.62,.73),smoothstep(130.,850.,length(world.xz-cameraPosition.xz))*.83);
        float haze=smoothstep(280.,1000.,length(world.xz-cameraPosition.xz));
        gl_FragColor=vec4(col,1.-haze);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const sea=new T.Mesh(new T.PlaneGeometry(3500,3500),material);sea.rotation.x=-Math.PI/2;sea.renderOrder=-3;
  return sea;
}

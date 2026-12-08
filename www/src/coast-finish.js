import * as T from '../vendor/three.module.min.js';
import { canvasTexture, mulberry32 } from './util.js';

let textures;
function finishes(){
  if(textures)return textures;
  const rand=mulberry32(436);
  const tile=(w,h,draw)=>{
    const tex=canvasTexture(w,h,draw,{linear:true,repeat:true});
    tex.userData.keep=true;
    return tex;
  };
  const flake=tile(512,512,(c,w,h)=>{
    const pixels=c.createImageData(w,h);
    for(let i=0;i<pixels.data.length;i+=4){
      const l=rand()>.984?255:142+rand()*76;
      pixels.data.set([l,l,l,255],i);
    }
    c.putImageData(pixels,0,0);
  });
  flake.repeat.set(1.7,1.7);
  const weave=tile(128,128,c=>{
    c.fillStyle='#323232';c.fillRect(0,0,128,128);
    for(let y=0;y<8;y++)for(let x=0;x<8;x++){
      const horizontal=(x+y)%4<2;
      for(let i=0;i<16;i++){
        const l=Math.round(84+102*Math.sin(Math.PI*i/16)+rand()*27);
        c.fillStyle='rgb('+[l,l,l]+')';
        c.fillRect(x*16+(horizontal?0:i),y*16+(horizontal?i:0),horizontal?16:1,horizontal?1:16);
      }
    }
  });
  weave.repeat.set(26,26);weave.rotation=.69;
  const tyres=tile(2048,512,(c,w,h)=>{
    c.fillStyle='#b8b8b8';c.fillRect(0,0,w,h);
    // Lathe UVs put the contact patch between 3/8 and 4/8 of the profile.
    for(let j=194;j<257;j+=15){
      c.fillStyle='#282828';c.fillRect(0,j,w,4);
      c.fillStyle='#dfdfdf';c.fillRect(0,j+4,w,1);
    }
    c.strokeStyle='#494949';c.lineWidth=3;
    for(let i=0;i<=w;i+=32){
      c.beginPath();c.moveTo(i-12,151);c.lineTo(i+5,196);c.lineTo(i+20,225);
      c.lineTo(i+5,255);c.lineTo(i-12,301);c.stroke();
    }
    c.fillStyle='#dedede';c.font='bold 21px Arial';
    for(let i=0;i<4;i++)for(const y of [108,365]){
      c.fillText(i%2?'285 / 30   ZR 20':'PILOT   •   GT',i*w/4+80,y);
    }
  });
  return textures={flake,weave,tyres};
}

export function finishGT(m){
  const {flake,weave,tyres}=finishes();
  if(m.name==='paint'){
    m.color.set('#0358c1');m.metalness=.78;m.roughness=.25;
    m.roughnessMap=flake;m.clearcoatRoughness=.052;m.envMapIntensity=.77;
  }else if(m.name==='woven splitter'){
    m.map=weave;m.bumpMap=weave;m.bumpScale=.00018;
  }else if(m.name==='tyre'){
    m.map=tyres;m.bumpMap=tyres;m.bumpScale=.0011;
  }else if(m.name==='polished alloy'){
    m.metalness=.96;m.roughness=.135;
  }else if(m.name==='glass'){
    m.envMapIntensity=.38;m.opacity=.84;m.side=T.FrontSide;
  }else if(m.name==='daylight'){
    m.emissiveIntensity=2.2;
  }
}

// A moving reflection of the local road in the outer lacquer. Work in the
// road's tangent frame to intersect the actual lane boundaries and rail height.
// This avoids rendering six extra views of the entire road on each frame.
export function roadReflections(car,environment){
  const origin=new T.Vector3();
  const frame=new T.Vector4();
  const uniforms={coastHDR:{value:environment},roadOrigin:{value:origin},roadFrame:{value:frame}};
  for(const m of new Set(car.materials)){
    if(!['paint','carbon lacquer','glass','projector glass','polished alloy'].includes(m.name))continue;
    const glass=m.name==='glass';
    const tint=glass?'.019':m.name==='paint'?'.023':'.075';
    const base=glass?'vec3(.12,.165,.21)':m.name==='paint'?'vec3(.21,.43,.78)':'vec3(.52)';
    m.customProgramCacheKey=()=> 'lacquer-'+m.name;
    m.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,uniforms);
      shader.vertexShader='varying vec3 coatPos;\n'+shader.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\ncoatPos=(modelMatrix*vec4(transformed,1.)).xyz;');
      shader.fragmentShader=`
        varying vec3 coatPos;
        uniform sampler2D coastHDR;
        uniform vec3 roadOrigin;
        uniform vec4 roadFrame;
      `+shader.fragmentShader.replace('#include <opaque_fragment>',`
        vec3 Nw=inverseTransformDirection(normal,viewMatrix);
        vec3 Vw=normalize(cameraPosition-coatPos);
        vec3 Rw=reflect(-Vw,Nw);
        vec2 envUV=vec2(atan(Rw.z,Rw.x)*0.15915494+.5,asin(clamp(Rw.y,-1.,1.))*.318309886+.5);
        vec3 panorama=min(texture2D(coastHDR,envUV).rgb,vec3(9.));
        vec3 relative=coatPos-roadOrigin;
        vec3 lateral=vec3(roadFrame.y,0.,-roadFrame.x);
        vec3 forward=vec3(roadFrame.x,0.,roadFrame.y);
        float x=dot(relative,lateral)+roadFrame.z;
        float z=dot(relative,forward);
        float sideRay=dot(Rw,lateral);
        float railDist=(4.89-sign(sideRay)*x)/max(abs(sideRay),.001);
        float hitHeight=relative.y+Rw.y*railDist;
        float along=roadFrame.w+z+dot(Rw,forward)*railDist;
        float fres=pow(1.-saturate(abs(dot(normal,normalize(vViewPosition)))),4.);
        float pavement=smoothstep(.03,.24,-Rw.y);
        vec3 reflection=mix(panorama,vec3(.12,.118,.112),pavement);
        float dist=relative.y/max(.001,-Rw.y);
        float rx=abs(x+dist*sideRay);
        float line=1.-smoothstep(.04,.115,abs(rx-4.28));
        reflection+=vec3(.77)*line*smoothstep(.025,.12,-Rw.y);
        float fold=1.-smoothstep(.111,.16,abs(hitHeight-.63));
        float post=(1.-smoothstep(.06,.15,abs(mod(along+2.5,5.)-2.5)))*step(0.,hitHeight)*step(hitHeight,.52);
        float proximity=1.-smoothstep(8.,30.,railDist);
        reflection=mix(reflection,vec3(.12,.15,.17),post*proximity);
        reflection=mix(reflection,vec3(.76,.83,.93)*(.73+.57*cos((hitHeight-.6)*49.)),fold*proximity);
        float glint=pow(max(dot(Rw,normalize(vec3(-.53,.67,-.51))),0.),1600.);
        vec3 coat=reflection*(${tint}+.12*fres)+vec3(3.2,3.05,2.8)*glint*${glass?'.07':'1.'};
        outgoingLight=outgoingLight*${base}+coat*${glass?'vec3(.42,.56,.68)':'vec3(1.)'};
        #include <opaque_fragment>
      `);
    };
  }
  return (distance,heading,lane)=>{
    origin.copy(car.group.position);
    frame.set(Math.sin(heading),Math.cos(heading),lane,distance%100);
  };
}

// Integrate the angular footprint of each rotating split spoke over one
// exposure. The upright and disc behind this ring remain visible.
export function wheelExposure(car){
  const rings=[],spokes=new Set();
  const sweep={value:0};
  const mat=new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,
    uniforms:{sweep},
    vertexShader:`varying vec2 radial;
      void main(){radial=position.yz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 radial;uniform float sweep;
      void main(){
        float r=length(radial),a=atan(radial.x,radial.y);
        float split=max(0.,r-.15);
        float cover=0.;
        for(int i=0;i<12;i++){
          float phase=a-.09*smoothstep(.068,.18,r)+sweep*(float(i)/11.-.5);
          float arc=abs(mod(phase+.314159,.628318)-.314159);
          cover+=1.-smoothstep(.01,.017,abs(arc-split)*r);
        }
        float bright=.095+.18*pow(abs(sin(a+.5)),4.);
        gl_FragColor=vec4(vec3(.91,.965,1.)*bright,smoothstep(.035,.21,sweep)*min(1.,cover*.095));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const geo=new T.RingGeometry(.057,.257,64).rotateY(Math.PI/2);
  for(const {node} of car.wheels){
    const ring=new T.Mesh(geo,mat);ring.position.x=Math.sign(node.position.x)*.149;
    node.add(ring);rings.push(ring);
    for(const mesh of node.children)if(['spoke','spoke edge'].includes(mesh.material?.name)){
      spokes.add(mesh);mesh.material.transparent=true;
    }
  }
  return speed=>{
    sweep.value=Math.min(.57,speed/(car.wheels[0].radius*235));
    const amount=T.MathUtils.smoothstep(sweep.value,.035,.21);
    for(const ring of rings)ring.visible=amount>.002;
    for(const mesh of spokes){mesh.material.opacity=1-amount;mesh.visible=amount<.999;}
  };
}

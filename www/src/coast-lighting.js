import * as THREE from '../vendor/three.module.min.js';
import { BRIDGE_TOWERS } from './landmarks.js';

// Both images are world-aligned captures of this circuit, taken at roof height.
// Their PNG channels encode sqrt(linear radiance / 4), retaining bright sky in 8 bits.
const probesByRenderer = new WeakMap();

async function readProbe(name) {
  const image = await new THREE.ImageLoader().loadAsync('./art/coast-' + name + '.png');
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const values = new Uint16Array(pixels.length);
  const lut = Array.from({length:256}, (_,i) => THREE.DataUtils.toHalfFloat(4*(i/255)**2));
  for (let i=0;i<pixels.length;i+=4) {
    values[i] = lut[pixels[i]];
    values[i+1] = lut[pixels[i+1]];
    values[i+2] = lut[pixels[i+2]];
    values[i+3] = 0x3c00;
  }
  const texture = new THREE.DataTexture(values,image.width,image.height,THREE.RGBAFormat,THREE.HalfFloatType);
  texture.flipY = true;
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function prepareProbes(renderer) {
  let pending = probesByRenderer.get(renderer);
  if (!pending) {
    pending = Promise.all([readProbe('open'),readProbe('tower')]).then(images => {
      const filter = new THREE.PMREMGenerator(renderer);
      try {
        return images.map(image => {
          const target = filter.fromEquirectangular(image);
          target.texture.userData.keep = true;
          return target;
        });
      } finally {
        images.forEach(image=>image.dispose());
        filter.dispose();
      }
    }).catch(error => {
      probesByRenderer.delete(renderer);
      console.warn('海岸环境贴图加载失败',error);
      return null;
    });
    probesByRenderer.set(renderer,pending);
  }
  return pending;
}

// Project the actual towers and stay cables along the sun direction. The same
// mask shades the road and car at their respective heights on shadowless devices.
function makeSpanShadow(track) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const sun = new THREE.Vector2(track.sunDir.x,track.sunDir.z).divideScalar(track.sunDir.y);
  const extent = new THREE.Box2();
  const point = v => new THREE.Vector2(v.x-sun.x*v.y,v.z-sun.y*v.y);
  const lines = track.bridgeCasters.map(({a,b,width})=>{
    const start=point(a), end=point(b);
    extent.expandByPoint(start).expandByPoint(end);
    return {start,end,width};
  });
  extent.expandByScalar(3);
  const size = extent.getSize(new THREE.Vector2());
  canvas.width = Math.ceil(size.x*4);
  canvas.height = Math.ceil(size.y*4);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.scale(canvas.width/size.x,canvas.height/size.y);
  ctx.translate(-extent.min.x,-extent.min.y);
  ctx.strokeStyle = '#101010';
  ctx.lineCap = 'round';
  for (const {start,end,width} of lines) {
    ctx.lineWidth=width;
    ctx.beginPath(); ctx.moveTo(start.x,start.y); ctx.lineTo(end.x,end.y); ctx.stroke();
  }
  const texture=new THREE.CanvasTexture(canvas);
  texture.flipY=false;
  return {texture,sun,bounds:new THREE.Vector4(extent.min.x,extent.min.y,1/size.x,1/size.y)};
}

const localRadiance = THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
  'return envMapColor.rgb * envMapIntensity;',
  `if (towerPosition.w > 0.001) {
    vec3 ray = reflectVec;
    ray.xz = mat2(towerAngle.x,-towerAngle.y,towerAngle.y,towerAngle.x) * ray.xz;
    vec3 origin = towerPosition.xyz;
    float b = dot(origin, ray);
    float t = -b + sqrt(max(0.0, b*b + 1.0-dot(origin,origin)));
    vec3 localDir = normalize(origin + max(.01,t)*ray);
    vec3 steel = textureCubeUV(towerProbe, localDir, roughness).rgb;
    envMapColor.rgb = mix(envMapColor.rgb,steel,towerPosition.w);
  }
  return envMapColor.rgb * envMapIntensity;`
);

export class CoastLighting {
  constructor(track,renderer) {
    this.renderer=renderer;
    this.towers=BRIDGE_TOWERS.map(m=>track.sampleAt(Math.round(m/track.sampleSpacing)));
    this.shadow=makeSpanShadow(track);
    this.shadowsEnabled={value:0};
    this.cars=new WeakMap();
    this.install(track.roadMesh.material,null);
    this.ready=prepareProbes(renderer).then(targets=>{this.probes=targets;});
  }

  install(material,carLight) {
    const shadow=this.shadow;
    material.onBeforeCompile = shader => {
      shader.uniforms.spanMask = {value:shadow.texture};
      shader.uniforms.spanBounds = {value:shadow.bounds};
      shader.uniforms.spanSun = {value:shadow.sun};
      shader.uniforms.useSpanMask = this.shadowsEnabled;
      shader.vertexShader = 'varying vec3 coastWorld;\n'+shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\ncoastWorld=(modelMatrix*vec4(transformed,1.)).xyz;'
      );
      shader.fragmentShader = `varying vec3 coastWorld;
        uniform sampler2D spanMask;
        uniform vec4 spanBounds;
        uniform vec2 spanSun;
        uniform float useSpanMask;
      `+shader.fragmentShader.replace('#include <lights_fragment_end>',`
        #include <lights_fragment_end>
        if (useSpanMask > .5) {
          vec2 coord=(coastWorld.xz-spanSun*coastWorld.y-spanBounds.xy)*spanBounds.zw;
          float light=mix(.26,1.,texture2D(spanMask,coord).r);
          reflectedLight.directDiffuse *= light;
          reflectedLight.directSpecular *= light;
          #ifdef USE_CLEARCOAT
            clearcoatSpecularDirect *= light;
          #endif
        }`);
      if (carLight) {
        shader.uniforms.towerPosition = carLight.position;
        shader.uniforms.towerAngle = carLight.angle;
        shader.uniforms.towerProbe = {value:this.probes[1].texture};
        shader.fragmentShader='uniform vec4 towerPosition; uniform vec2 towerAngle; uniform sampler2D towerProbe;\n'
          +shader.fragmentShader.replace('#include <envmap_physical_pars_fragment>',localRadiance);
      }
    };
    material.customProgramCacheKey = () => carLight ? 'coast-body-v1' : 'coast-road-v1';
    material.needsUpdate=true;
  }

  update(cars) {
    this.shadowsEnabled.value=this.renderer.shadowMap.enabled ? 0 : 1;
    if (!this.probes) return;
    for (const car of cars) {
      let light=this.cars.get(car.model);
      if (!light) {
        light={position:{value:new THREE.Vector4()},angle:{value:new THREE.Vector2()}};
        this.cars.set(car.model,light);
        for (const material of new Set(car.model.materials)) {
          if (!(material===car.model.bodyMat || /glass/i.test(material.name))) continue;
          material.envMap=this.probes[0].texture;
          this.install(material,light);
        }
      }
      const pos=car.group.position, [first,second]=this.towers;
      const tower=pos.distanceToSquared(first.pos)<pos.distanceToSquared(second.pos) ? first : second;
      const dx=pos.x-tower.pos.x, dz=pos.z-tower.pos.z;
      const angle=Math.atan2(first.tangent.x,first.tangent.z)-Math.atan2(tower.tangent.x,tower.tangent.z);
      const cos=Math.cos(angle),sin=Math.sin(angle);
      light.angle.value.set(cos,sin);
      const influence=1-THREE.MathUtils.smoothstep(Math.hypot(dx,dz),7,24);
      light.position.value.set((cos*dx+sin*dz)/25,(pos.y-tower.pos.y)/25,(cos*dz-sin*dx)/25,influence);
    }
  }

  dispose() { this.shadow.texture.dispose(); }
}

/* Hermes Lighting 2.12.1 from Northwind MyGO 3.2.1.
 * Source SHA-256: 787046d7546b60d59d51f35d68936e163f68deee64006bd937c700e25d97ef77.
 * Renderer math and shaders are sourced from the original runtime. The host
 * adapter supplies Pixi, stage lifecycle and the LoveLive glTF texture revisions.
 */
import { portraitEyes } from './portraitEyes.js';
import { install as installRenderOptimizer } from './renderOptimizer.js';

export function createHermesLighting(engine, PIXI, offlineHost) {
  const KEY = '__HERMES_LIGHTING';
  const PREFIX = 'HLS1_';
  const MAX_LIGHTS = 32, MAX_ACTIVE_RIGS = 16, BATCH_LIGHTS = 8;
  const DEFAULT = Object.freeze({ version: 2, enabled: true, ambient: 0.9, temperature: 0, transition: 800,
    enter:{enabled:true,duration:800},exit:{enabled:true,duration:500},
    quality: 'high', targets:{figures:'all',background:false,shadowOnBackground:false},
    lights: [{ id: 'key', enabled: true,type:'point',x:0.25,y:0.15,z:1,angle:45,direction:90,cone:65,backlight:false,color:'#ffecd5',
      intensity: 0.075, radius: 1.05, rayAperture:.32,shadow: 0.55, softness: 18, depth: 0.16, rim: 0.25,rayZIndex:1.8,chamferGlow:0,chamferWidth:6,chamferBlur:1.5,areaAspect:1.8,shadowMode:'follow',shadowLink:true,shadowDirection:35,shadowDistance:.18,shadowScale:1,shadowColor:'#192131',shadowProjection:'wall',shadowGroundLength:1.2,shadowGroundFlatten:.28,shadowGroundDirection:325 }] });
  const OFF = Object.freeze({ version: 2, enabled: false, ambient: 1, temperature: 0, transition: 800,
    enter:{enabled:true,duration:800},exit:{enabled:true,duration:500},
    quality: 'high',targets:{figures:'all',background:false,shadowOnBackground:false},lights:[] });
  const clamp = (n, low, high, fallback) => Number.isFinite(Number(n)) ? Math.min(high, Math.max(low, Number(n))) : fallback;
  const AUTHOR_LIMITS={rayDensity:[0,20],rayLength:[0.1,20],rayPhase:[0,0.85],rayContact:[0,1],rayParallel:[0,40],rayAirStart:[0,20],raySurface:[0,20],rayAimX:[-4,5],rayAimY:[-4,5],rayNoise:[0,1],rayVeil:[0,1],rayPattern:[0,1],rayFrequency:[2,200],rayContrast:[0.2,20],rayWidth:[0.1,0.9],raySoft:[0,1],goboX:[-4,4],goboY:[-4,4],goboAngle:[-36000,36000],goboSoft:[0,30],rayAperture:[.005,64],goboScale:[0.05,20],goboStrength:[0,1],areaAspect:[.2,32],shadowDirection:[-36000,36000],shadowDistance:[0,12],shadowScale:[.1,16],shadowGroundLength:[.05,16],shadowGroundFlatten:[.02,1],shadowGroundDirection:[-36000,36000],intensity:[-200,200],radius:[.005,80],x:[-4,5],y:[-4,5],z:[-20,20],angle:[-89,89],direction:[-36000,36000],cone:[1,179],rim:[-16,16],shadow:[0,16],softness:[0,1200],depth:[-.5,16],wrap:[0,4],rays:[0,20],ambient:[-16,32],temperature:[-16,16],strength:[-40,40],rayZIndex:[0,1000],portrait:[0,2],chamferGlow:[0,4],chamferWidth:[0,64],chamferBlur:[0,8]};
  const copy = v => JSON.parse(JSON.stringify(v));
  function legacyRayAperture(l){
    const stage=engine?.gameplay?.pixiStage,aspect=stage?.stageWidth>0&&stage?.stageHeight>0?stage.stageWidth/stage.stageHeight:16/9;
    const radius=clamp(l.radius,.005,80,1.05),intensity=clamp(l.intensity,-200,200,.075),altitude=Math.max(.35,Math.abs(clamp(l.z,-20,20,1)));
    return 2*Math.sqrt(.085)*responseRadius(intensity,radius)*(.72+altitude*.28)*aspect;
  }
  function sanitizeTargets(value) {
    const targets=value && typeof value==='object'?value:{};
    return {figures:Array.isArray(targets.figures)?Array.from(new Set(targets.figures.filter(id=>typeof id==='string').map(id=>id.slice(0,100)))).slice(0,100):'all',
      background:targets.background===true,shadowOnBackground:targets.background===true && targets.shadowOnBackground===true};
  }
  const lightTargets=(c,l)=>l.targets || c.targets;
  const routingCache=new WeakMap();
  function unionTargets(values) {
    const figures=values.some(t=>t.figures==='all')?'all':Array.from(new Set(values.flatMap(t=>t.figures)));
    return {figures,background:values.some(t=>t.background),shadowOnBackground:false};
  }
  function ambientTargets(c) {
    return c._ambientTargets || unionTargets(c.lights.length?c.lights.map(l=>lightTargets(c,l)):[c.targets]);
  }
  const receiverKey=key=>resources?.receiverKeys?.get(key)??key;
  const receives=(targets,key)=>key===null?targets.background:targets.figures==='all' || targets.figures.includes(receiverKey(key));
  function routingPair(c,l) {
    const fallback=l?lightTargets(c,l):ambientTargets(c);
    return l?{from:l._fromTargets || fallback,to:l._toTargets || fallback,blend:l._targetBlend ?? 1}:
      {from:c._ambientFrom || fallback,to:c._ambientTo || fallback,blend:c._ambientBlend ?? 1};
  }
  function receiverWeight(c,l,key) {
    return routingEntries(c,l).reduce((weight,entry)=>weight+(receives(entry.targets,key)?entry.weight:0),0);
  }
  function rayWeight(c,l) {
    return routingEntries(c,l).reduce((weight,entry)=>weight+((entry.targets.background || entry.targets.figures==='all' || entry.targets.figures.length)?entry.weight:0),0);
  }
  function routingEntries(c,l) {
    const cacheKey=l || c,cached=routingCache.get(cacheKey);if(cached)return cached;
    const p=routingPair(c,l),previous=l?l._fromRouting:c._ambientFromRouting;
    const entries=(previous || [{targets:p.from,weight:1}]).map(entry=>({targets:entry.targets,weight:entry.weight*(1-p.blend)}));
    entries.push({targets:p.to,weight:p.blend});
    const merged=new Map();
    for(const entry of entries) {
      if(entry.weight<0.000001)continue;
      const key=JSON.stringify(entry.targets),old=merged.get(key);
      if(old)old.weight+=entry.weight;else merged.set(key,{targets:copy(entry.targets),weight:entry.weight});
    }
    const entriesResult=[...merged.values()];routingCache.set(cacheKey,entriesResult);return entriesResult;
  }
  function receiverSignature(c,key) {
    return [null,...c.lights].map(l=>{
      const p=routingPair(c,l),previous=l?l._fromRouting:c._ambientFromRouting;
      return [...(previous || [{targets:p.from}]).map(entry=>entry.targets),p.to].map(targets=>receives(targets,key)?'1':'0').join('');
    }).join(',');
  }
  const canProject=targets=>targets.background && targets.shadowOnBackground && (targets.figures==='all' || targets.figures.length>0);
  function projectionWeight(c,l) {
    const p=routingPair(c,l),a=canProject(p.from)?1:0,b=canProject(p.to)?1:0;
    const sameCasters=p.from.figures===p.to.figures || Array.isArray(p.from.figures) && Array.isArray(p.to.figures) &&
      p.from.figures.length===p.to.figures.length && p.from.figures.every((id,i)=>id===p.to.figures[i]);
    const casterChanged=a && b && !sameCasters;
    // A caster selection change fades through zero before exchanging its mask.
    // This avoids a silhouette jump without doubling the WebGL 1 sampler budget.
    return (a+(b-a)*p.blend)*(casterChanged?Math.abs(2*p.blend-1):1)*(l._projectionFade??1);
  }
  function projectionTargets(c,l) {
    const p=routingPair(c,l);
    if(canProject(p.from) && canProject(p.to) && p.blend<0.5)return p.from;
    return canProject(p.to)?p.to:p.from;
  }
  function normalizeAngle(v,fallback){const n=clamp(v,-36000,36000,fallback),r=((n%360)+360)%360;return r===0&&n>0?360:r;}
  function sanitize(input, withAnimation=true) {
    const c = input && typeof input === 'object' ? input : OFF;
    const enter=c.enter && typeof c.enter==='object'?c.enter:{},exit=c.exit && typeof c.exit==='object'?c.exit:{};
    const legacyTime=clamp(c.transition,0,600000,800);
    const result={ version: 2, id:typeof c.id==='string'?c.id.trim().slice(0,100):'',enabled: c.enabled !== false, ambient: clamp(c.ambient, -16, 32, 0.9),
      temperature: clamp(c.temperature, -16, 16, 0), strength:clamp(c.strength,-40,40,1),transition: legacyTime,
      enter:{enabled:enter.enabled!==false,duration:clamp(enter.duration,0,600000,legacyTime)},
      exit:{enabled:exit.enabled!==false,duration:clamp(exit.duration,0,600000,500)},
      quality: ['high', 'balanced', 'low'].includes(c.quality) ? c.quality : 'high',
      targets:sanitizeTargets(c.targets),
      lights: (Array.isArray(c.lights) ? c.lights : DEFAULT.lights).slice(0, MAX_LIGHTS).map((value, i, list) => {
        const l=value && typeof value==='object'?value:{};
        let id=typeof l.id==='string'?l.id:'';
        if(!id){id='light-'+(i+1);while(list.some(v=>v?.id===id))id+='-';}
        return {
        id, enabled: l.enabled !== false,
        ...(l.targets && typeof l.targets==='object'?{targets:sanitizeTargets(l.targets)}:{}),
        type:['point','directional','spot','area','disk','tube','window','ambient'].includes(l.type)?l.type:'point',
        windowBars:Math.round(clamp(l.windowBars,1,48,3)),windowOpen:clamp(l.windowOpen,.1,.95,.65),
        z:clamp(l.z,-20,20,1),angle:clamp(l.angle,-89,89,45),direction:normalizeAngle(l.direction,90),
        cone:clamp(l.cone,1,179,65),backlight:l.backlight===true,shadowLink:l.shadowMode?l.shadowMode==='follow':l.shadowLink!==false,
        shadowMode:['follow','manual','off'].includes(l.shadowMode)?l.shadowMode:'follow',
        areaAspect:clamp(l.areaAspect,.2,32,1.8),shadowDirection:normalizeAngle(l.shadowDirection,35),shadowDistance:clamp(l.shadowDistance,0,12,.18),shadowScale:clamp(l.shadowScale,.1,16,1),shadowColor:/^#[a-f\d]{6}$/i.test(l.shadowColor||'')?l.shadowColor:'#192131',
        shadowProjection:l.shadowProjection==='ground'?'ground':'wall',shadowGroundLength:clamp(l.shadowGroundLength,.05,16,1.2),shadowGroundFlatten:clamp(l.shadowGroundFlatten,.02,1,.28),shadowGroundDirection:normalizeAngle(l.shadowGroundDirection,-35),
        x: clamp(l.x, -4, 5, 0.25), y: clamp(l.y, -4, 5, 0.15),
        color: /^#[a-f\d]{6}$/i.test(l.color || '') ? l.color.toLowerCase() : '#ffd7ac',
        intensity: clamp(l.intensity, -200, 200, 0.075), radius: clamp(l.radius, 0.005, 80, 1.05),
        shadow: clamp(l.shadow, 0, 16, 0.55), softness: clamp(l.softness, 0, 1200, 18),
        depth: clamp(l.depth, -0.5, 16, 0.16), rim: clamp(l.rim, -16, 16, 0.25), rayZIndex:clamp(l.rayZIndex,0,1000,1.8),portrait:clamp(l.portrait,0,2,0),chamferGlow:clamp(l.chamferGlow,0,4,0),chamferWidth:clamp(l.chamferWidth,0,64,6),chamferBlur:clamp(l.chamferBlur,0,8,1.5),
        wrap:clamp(l.wrap,0,4,l.type!=='ambient' && Number(l.rim??.25)>0?.12:0),
        rays:clamp(l.rays,0,20,0),
        rayMode:["legacy", "sun", "radial", "parallel", "spot", "projector", "street", "soft"].includes(l.rayMode)?l.rayMode:'legacy',rayDensity:clamp(l.rayDensity,0,20,0.8),rayLength:clamp(l.rayLength,0.1,20,1.8),rayPhase:clamp(l.rayPhase,0,0.85,0.4),rayContact:clamp(l.rayContact,0,1,0.15),rayParallel:clamp(l.rayParallel,0,40,2.4),rayAirStart:clamp(l.rayAirStart,0,20,0.15),raySurface:clamp(l.raySurface,0,20,0.9),rayAimX:clamp(l.rayAimX,-4,5,0.52),rayAimY:clamp(l.rayAimY,-4,5,0.5),rayNoise:clamp(l.rayNoise,0,1,0.25),rayVeil:clamp(l.rayVeil,0,1,0.08),rayPattern:clamp(l.rayPattern,0,1,0.9),rayFrequency:clamp(l.rayFrequency,2,200,12),rayContrast:clamp(l.rayContrast,0.2,20,1.2),rayWidth:clamp(l.rayWidth,0.1,0.9,0.55),raySoft:clamp(l.raySoft,0,1,0.005),goboX:clamp(l.goboX,-4,4,0),goboY:clamp(l.goboY,-4,4,0),goboAngle:clamp(l.goboAngle,-36000,36000,0),goboSoft:clamp(l.goboSoft,0,30,1.5),
        // Old scenes retain their implied opening size when first normalized.
        // New lights/presets write an explicit diameter, independent of radius.
        rayAperture:clamp(l.rayAperture,.005,64,clamp(legacyRayAperture(l),.005,64,.32)),
        gobo:["foliage", "blinds", "lattice", "diamond", "dots", "canopyFine", "bamboo", "windowFine", "blindsFine", "cloud"].includes(l.gobo)?l.gobo:'none',goboScale:clamp(l.goboScale,0.05,20,1),goboStrength:clamp(l.goboStrength,0,1,.85)
      }; }) };
    if(result.lights.some(l=>l.id.length>1024)||new Set(result.lights.map(l=>l.id)).size!==result.lights.length)throw Error('光源 ID 需要唯一且不超过 1024 字符；已保留原数据。');
    if(withAnimation){
      const a=c.animation && typeof c.animation==='object'?c.animation:{};
      const frames=(Array.isArray(a.frames)?a.frames:[]).slice(0,64).map(frame=>{
        const pose=sanitize({...result,...frame},false);
        return {at:clamp(frame?.at,0,1,0),ambient:pose.ambient,temperature:pose.temperature,lights:pose.lights};
      }).sort((a,b)=>a.at-b.at).filter((frame,i,list)=>!i || frame.at!==list[i-1].at);
      if(frames.length && frames[0].at!==0)frames.unshift({at:0,ambient:result.ambient,temperature:result.temperature,lights:copy(result.lights)});
      if(frames.length && frames[frames.length-1].at!==1)frames.push({...copy(frames[frames.length-1]),at:1});
      while(frames.length>64)frames.splice(frames.length-2,1);
      result.animation={mode:['once','loop','pingpong'].includes(a.mode)&&frames.length>=2?a.mode:'off',duration:clamp(a.duration,100,3600000,6000),loopTransition:clamp(a.loopTransition,0,3600000,0),easing:a.easing==='linear'?'linear':'smooth',frames};
    }
    return result;
  }
  function encode(config) {
    return JSON.stringify(sanitize(config));
  }
  function decode(value) {
    if(value && typeof value==='object')return sanitize(value);
    if(typeof value!=='string' || value.length>1024*1024)return null;
    if(!value.startsWith(PREFIX)){
      try{const c=JSON.parse(value);return c && typeof c==='object' && !Array.isArray(c)?sanitize(c):null;}catch(_){return null;}
    }
    const hex = value.slice(PREFIX.length);
    if (!hex || hex.length > 2*1024*1024 || hex.length % 2 || /[^a-f\d]/i.test(hex)) return null;
    try {
      const bytes = Uint8Array.from(hex.match(/.{2}/g), h => parseInt(h, 16));
      const c = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      if (!c || ![1,2].includes(c.version) || !Array.isArray(c.lights)) return null;
      return sanitize(c);
    } catch (_) { return null; }
  }
  const rgb = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255);
  const common = `
    precision highp float;
    varying vec2 vTextureCoord;
    uniform sampler2D uSampler;
    uniform vec4 inputSize;
    uniform vec4 outputFrame;
    uniform vec2 uStageSize;
    uniform mat3 uWorldToStage;
    uniform mat3 uStageToWorld;
    uniform vec2 uLightPos[8];
    uniform vec3 uLightColor[8];
    uniform vec4 uLightData[8];
    uniform vec4 uLightShape[8];
    uniform vec4 uLightKind[8];
    uniform vec4 uLightPattern[4];
    uniform vec4 uChamfer[8];
    #define LIGHT_PATTERN(I) (mod(float(I),2.0)<0.5?uLightPattern[I/2].xy:uLightPattern[I/2].zw)
    uniform vec4 uBeam0[8];
    uniform vec4 uBeam1[8];
    uniform vec4 uBeam2[8];
    uniform vec4 uBeam3[8];
    uniform vec4 uBeam4[8];
    uniform vec4 uGoboTransform[8];
    uniform sampler2D uGoboAtlas;
    uniform sampler2D uCanopy;
    uniform float uReceiverKind;
    uniform float uAmbient;
    uniform float uTemperature;
    vec2 stagePoint() {
      vec2 screen = outputFrame.xy + vTextureCoord * inputSize.xy;
      return (uWorldToStage * vec3(screen, 1.0)).xy;
    }
    float lightFalloff(vec2 p, vec2 lightPosition, float radius, float kind, vec2 direction, float cone) {
      if(kind>0.5 && kind<1.5){
        float side=dot((p-uStageSize*0.5)/max(uStageSize,vec2(1.0)),direction);
        return 0.68-0.42*clamp(side,-0.7,0.7);
      }
      if(kind>6.5){
        float sky=dot((p-lightPosition)/max(uStageSize,vec2(1.0)),direction);
        return 0.18+0.82*smoothstep(-0.5,0.5,sky);
      }
      if(kind>2.5){
        vec2 q=p-lightPosition;
        vec2 local=vec2(dot(q,direction),dot(q,vec2(-direction.y,direction.x)));
        float aspect=kind>5.5?mod(cone,64.0):cone;
        vec2 shape=vec2(local.x,local.y*aspect)/max(radius,1.0);
        if(kind>3.5 && kind<4.5)return pow(1.0-smoothstep(0.0,1.0,length(shape)),2.0);
        if(kind>4.5 && kind<5.5){
          vec2 capsule=vec2(max(abs(local.x)-radius*0.7,0.0),local.y);
          return pow(1.0-smoothstep(0.0,1.0,length(capsule)/max(radius/max(aspect,1.0),1.0)),2.0);
        }
        float result=pow(1.0-smoothstep(0.0,1.0,max(abs(shape.x),abs(shape.y))),2.0);
        if(kind>5.5){
          float bars=floor(cone/64.0),opening=clamp((kind-6.0)/0.4,0.1,0.95);
          float cell=abs(fract((shape.x*0.5+0.5)*bars)-0.5)*2.0;
          result*=1.0-smoothstep(opening,min(0.999,opening+0.06),cell);
        }
        return result;
      }
      float d = length(p-lightPosition) / max(radius, 1.0);
      float edge = 1.0 - smoothstep(0.0, 1.0, d);
      float result=edge*edge;
      if(kind>1.5 && kind<2.5){
        float facing=dot(normalize(p-lightPosition+vec2(0.0001)),direction);
        result*=smoothstep(cone,min(1.0,cone+0.12),facing);
      }
      return result;
    }
    float lightTransmission(vec2 p,vec2 position,vec2 pattern,float plane){
      if(pattern.x<=0.0001)return 1.0;
      float kind=floor(pattern.x*0.5),strength=pattern.x-kind*2.0;
      if(strength<=0.0001)return 1.0;
      vec2 q=mix(position,p,plane),uv=q/(uStageSize.x*0.51*pattern.y)+vec2(.31,.53);
      float transmission;
      if(kind<0.5)transmission=texture2D(uCanopy,uv).r;
      else if(kind<1.5)transmission=1.0-smoothstep(.58,.68,abs(fract((uv.y+uv.x*.25)*12.0)-.5)*2.0);
      else if(kind<3.5){
        vec2 grid=kind<2.5?uv*vec2(7.0,5.0):vec2(uv.x+uv.y,uv.y-uv.x)*6.0;
        vec2 cell=abs(fract(grid)-.5)*2.0;
        transmission=1.0-smoothstep(.76,.84,max(cell.x,cell.y));
      }else transmission=1.0-smoothstep(.25,.29,length(fract(uv*10.0)-.5));
      return mix(1.0,transmission,strength);
    }
    float beamHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float beamNoise(vec2 p){vec2 i=floor(p),j=ceil(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(beamHash(i),beamHash(vec2(j.x,i.y)),f.x),mix(beamHash(vec2(i.x,j.y)),beamHash(j),f.x),f.y);}
    vec2 beamStep(vec2 source,vec4 b0,vec4 b1,vec4 b2,vec4 b4,vec2 axis){return b0.x<1.5?(b2.xy-source)/max(.45,abs(b4.x)):axis*.35;}
    float beamGate(vec2 p,vec2 source,vec2 axis,float cone,vec4 b0,vec4 b1,vec4 b2,vec4 b4){
      float mode=b0.x;vec2 aspect=vec2(uStageSize.x/uStageSize.y,1.0),d=(p-source)*aspect;float z=max(.05,abs(b4.x));
      if(mode<1.5){vec2 stepRay=beamStep(source,b0,b1,b2,b4,axis),origin=source-(b2.xy-source)*b1.y;return smoothstep(cone-.2,cone,dot(normalize((p-origin)*aspect+vec2(.00001)),normalize(stepRay*aspect+vec2(.00001))));}
      if(mode>3.5 && mode<4.5)return smoothstep(cone-.15,cone,dot(normalize(d+vec2(.00001)),axis));
      if(mode>4.5 && mode<5.5){vec2 q=vec2(dot(d,axis)-z*.5,dot(d,vec2(-axis.y,axis.x)));return smoothstep(0.0,.15,dot(d,axis))*(1.0-smoothstep(.4,.48,abs(q.x)/z))*(1.0-smoothstep(.2,.26,abs(q.y)/z));}
      if(mode>5.5 && mode<6.5)return .15+pow(abs(dot(normalize(d+vec2(.00001)),axis)),4.0)*1.6;
      if(mode>6.5)return exp(-dot(d,d)/(.2+z*z));return 1.0;
    }
    float beamTransmission(vec2 p,vec2 position,vec2 pattern,vec4 transform,float blur){
      if(pattern.x<10.0)return lightTransmission(p,position,pattern,.42);
      float kind=floor(pattern.x*.5)-5.0,strength=mod(pattern.x,2.0),a=transform.z;
      vec2 q=(p/uStageSize-.5-transform.xy)/pattern.y;q=mat2(cos(a),-sin(a),sin(a),cos(a))*q+.5;
      float inside=1.0;if(kind>1.5 && kind<3.5)inside=step(0.0,q.x)*step(q.x,1.0)*step(0.0,q.y)*step(q.y,1.0);
      vec2 tile=vec2(mod(kind,4.0),floor(kind/4.0)),uv=(tile+clamp(fract(q),vec2(.002),vec2(.998)))/vec2(4,2);
      vec2 stepUV=vec2(1.0/2048.0,1.0/1024.0)*blur;
      float v=texture2D(uGoboAtlas,uv).r;if(blur>.001)v=v*.5+(texture2D(uGoboAtlas,uv+stepUV).r+texture2D(uGoboAtlas,uv-stepUV).r)*.25;
      return mix(1.0,v*inside,strength);
    }
    vec3 lightGain(vec2 p) {
      vec3 gain = vec3(uAmbient);
      for (int i=0; i<8; i++) {
        if(abs(uLightData[i].x)<=0.0001)continue;
        vec3 tint = mix(vec3(1.0), uLightColor[i], 0.42);
        // Hemisphere fill has no front/back surface. Keep its stored side for
        // shape switching, but never turn that fill black when it was behind.
        float face=uReceiverKind>0.5 && uLightKind[i].x<6.5?1.0-uLightShape[i].w:1.0;
        float incidence=uBeam0[i].x<.5 && uLightKind[i].x>0.5 && uLightKind[i].x<1.5?max(0.08,uLightData[i].w):1.0;
        gain += tint*uLightData[i].x*face*incidence*
          (uBeam0[i].x>.5?beamGate(p/uStageSize,uLightPos[i]/uStageSize,uLightKind[i].zw,cos(uBeam4[i].z),uBeam0[i],uBeam1[i],uBeam2[i],uBeam4[i]):lightFalloff(p,uLightPos[i],uLightData[i].y,uLightKind[i].x,uLightKind[i].zw,uLightKind[i].y))*beamTransmission(uBeam0[i].x>4.5&&uBeam0[i].x<5.5?vec2(.5+dot(p-uLightPos[i],vec2(-uLightKind[i].w,uLightKind[i].z))/max(.1,dot(p-uLightPos[i],uLightKind[i].zw)),.5)*uStageSize:p,uLightPos[i],LIGHT_PATTERN(i),uGoboTransform[i],uGoboTransform[i].w)*1.84;
      }
      gain *= vec3(1.0+uTemperature*0.18, 1.0+uTemperature*0.018, 1.0-uTemperature*0.22);
      return gain;
    }
  `;
  const accumulation = `
    uniform sampler2D uBaseSampler;
    uniform vec3 uEnergyFlags;
    #define uFirstPass uEnergyFlags.x
    #define uLastPass uEnergyFlags.y
    #define uLinearEnergy uEnergyFlags.z
    // Bounded reversible energy lets WebGL 1 RGBA8 render targets accumulate
    // many lights additively. Original art is sampled separately in every pass;
    // ambient/temperature enter once and highlights are compressed only at the end.
    // Signed energy carries subtractive lights across batches without clamping
    // each pass to black. Zero is centred, with gamma precision near zero.
    vec3 encodeEnergy(vec3 energy){if(uLinearEnergy>0.5)return energy;vec3 magnitude=abs(energy);vec3 encoded=vec3(0.5)+sign(energy)*pow(magnitude/(vec3(1.0)+magnitude),vec3(1.0/2.2))*0.5;
      float noise=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))))-0.5;
      return encoded+noise/255.0*step(vec3(0.00001),magnitude);}
    vec3 decodeEnergy(vec3 encoded){if(uLinearEnergy>0.5)return encoded;vec3 signedValue=encoded*2.0-vec3(1.0);vec3 linear=pow(abs(signedValue),vec3(2.2));return sign(signedValue)*linear/max(vec3(0.0001),vec3(1.0)-linear);}
    vec3 originalLinear(vec4 base){return pow(clamp(base.rgb/max(base.a,0.00001),vec3(0.0),vec3(1.0)),vec3(2.2));}
    vec3 priorEnergy(vec4 previous){return uFirstPass>0.5?vec3(0.0):decodeEnergy(previous.rgb);}
    vec4 accumulatedOutput(vec3 energy,float alpha,vec4 base){
      if(uLastPass<0.5)return vec4(encodeEnergy(energy),alpha);
      vec3 lit=energy/max(alpha,0.00001);
      // Glow adds coverage, not opaque source colour from nearly transparent filter pixels.
      vec3 reference=originalLinear(base)*base.a/max(alpha,0.00001);
      vec3 excess=max(lit-reference,vec3(0.0));
      vec3 headroom=max(vec3(0.0001),vec3(1.0)-reference);
      // A gradual highlight response keeps 200%, 2000% and 5000% distinct.
      // No clipping to the recommended slider range happens in the shader.
      vec3 response=log(vec3(1.0)+excess/max(headroom,vec3(0.18)));
      vec3 shoulder=min(lit,reference)+headroom*(vec3(1.0)-exp(-response*0.60));
      vec3 color=pow(max(shoulder,vec3(0.0)),vec3(1.0/2.2));
      return vec4(min(vec3(1.0),color)*alpha,alpha);
    }
  `;
  const rayShader = common + accumulation + `
    uniform sampler2D uOcclusion;
    uniform float uRaySamples;
    uniform float uRimPixel;
    uniform vec4 uClippedEdges;
    float rayAlpha(vec2 p){
      vec2 uv=p/uStageSize;
      if((uv.x<0.0 && uClippedEdges.x<0.5) || (uv.y<0.0 && uClippedEdges.y<0.5) ||
         (uv.x>1.0 && uClippedEdges.z<0.5) || (uv.y>1.0 && uClippedEdges.w<0.5))return 0.0;
      uv=clamp(uv,vec2(0.0005),vec2(0.9995));
      return texture2D(uOcclusion,uv).a;
    }
    void main(){
      vec2 p=stagePoint();vec3 light=priorEnergy(texture2D(uSampler,vTextureCoord));
      for(int i=0;i<8;i++){
        if(uLightShape[i].y<=0.0001 || uLightData[i].x<=0.0001)continue;
        if(uBeam0[i].x>.5){
          vec4 b0=uBeam0[i],b1=uBeam1[i],b2=uBeam2[i],b3=uBeam3[i],b4=uBeam4[i];
          float mode=b0.x,lampZ=max(.05,abs(b4.x)),energy=0.0,camera=max(4.0,b0.z+.2),samples=b4.w;bool sun=mode<1.5 || (mode>2.5 && mode<3.5);
          vec2 uv=p/uStageSize,source=uLightPos[i]/uStageSize,aspect=vec2(uStageSize.x/uStageSize.y,1.0),axis=uLightKind[i].zw;
          vec2 sourceWorld=.5+(source-.5)*(1.0+lampZ/camera),stepRay=beamStep(source,b0,b1,b2,b4,axis),origin=mode<1.5?source-(b2.xy-source)*b1.y:source;
          float jitter=beamHash(floor(gl_FragCoord.xy)),gate=beamGate(uv,source,axis,cos(b4.z),b0,b1,b2,b4);if(gate<.0001)continue;
          vec3 viewDir=normalize(vec3((.5-uv)*aspect,camera)),lightDir=normalize(sun?vec3(stepRay*aspect,1.0):vec3((uv-sourceWorld)*aspect,lampZ+b0.z*.5));
          float g=b0.w,phase=.045+(1.0-g*g)/pow(max(.08,1.0+g*g-2.0*g*dot(lightDir,viewDir)),1.5)*.12,bands=.7;
          if(mode<1.5){float theta=atan((uv-origin).y,(uv-origin).x*aspect.x),a=theta-atan(stepRay.y,stepRay.x*aspect.x);a=atan(sin(a),cos(a))*(1.0+b1.y);bands=mix(beamNoise(vec2(a*b3.y*1.1+19.0,7))*.65+beamNoise(vec2(a*b3.y*3.2+43.0,2))*.35,.78,exp(-a*a/.012)*.8);}
          else if(mode<2.5){vec3 aim=normalize(vec3((.5-sourceWorld)*aspect,camera+lampZ)),side=normalize(cross(vec3(0,1,0),aim)),up=cross(aim,side),fromLamp=vec3((uv-sourceWorld)*aspect,lampZ);float theta=atan(dot(fromLamp,up),dot(fromLamp,side));bands=beamNoise(vec2(cos(theta),sin(theta))*b3.y*.55+7.0)*.75+beamNoise(vec2(cos(theta),sin(theta))*b3.y*1.5+19.0)*.25;}
          else if(mode<3.5)bands=beamNoise(vec2(dot(uv,normalize(vec2(-stepRay.y,stepRay.x)+vec2(.00001)))*b3.y,3));
          // A window, torch or softbox has an aperture, not a radial spoke pattern.
          float bandPattern=mode<3.5?mix(1.0,pow(smoothstep(1.0-b3.w-.28,1.0-b3.w+.28,bands),b3.z),b3.x):1.0;
          float aperture=1.0;if(mode>4.5&&mode<5.5){vec2 d=(uv-source)*aspect;aperture=beamTransmission(vec2(.5+dot(d,vec2(-axis.y,axis.x))/max(.1,dot(d,axis)),.5)*uStageSize,uLightPos[i],LIGHT_PATTERN(i),uGoboTransform[i],uGoboTransform[i].w);}
          for(int j=0;j<40;j++){
            if(float(j)>=samples)break;float t=(float(j)+jitter)/samples,z=t*b0.z;
            vec2 sampleP=(uv-.5)*(1.0-z/camera)+.5,emitter=sourceWorld+vec2(cos(float(j)*2.4),sin(float(j)*2.4))*b4.y*sqrt((float(j)+.5)/samples);
            vec2 stepJ=stepRay+emitter-sourceWorld,crossP=sun?sampleP-stepJ*z:mix(emitter,sampleP,lampZ/(lampZ+z));
            float shadowZ=z*b1.x;vec2 shadowP=(uv-.5)*(1.0-shadowZ/camera)+.5,shadowUV=sun?shadowP-stepJ*shadowZ:mix(emitter,shadowP,lampZ/(lampZ+shadowZ));
            float transmit=b4.x<0.0?1.0-rayAlpha(shadowUV*uStageSize):1.0;
            vec2 delta=(sampleP-emitter)*aspect;float axial=z+lampZ;
            float pattern=bandPattern*(mode>4.5&&mode<5.5?aperture:beamTransmission((sun?crossP-stepRay*.35:crossP)*uStageSize,uLightPos[i],LIGHT_PATTERN(i),uGoboTransform[i],0.0));
            float medium=(b2.z>.0001?mix(1.0,.3+beamNoise(sampleP*5.0+z)*1.2,b2.z):1.0)*smoothstep(b1.z,b1.z+.5,z),falloff=sun?1.0:1.0/(1.0+dot(delta,delta)+axial*axial*.12);
            energy+=transmit*gate*pattern*medium*phase*falloff*exp(-b0.y*z*.35)*b0.y*b0.z/samples;
          }
          energy*=mix(1.0,b2.w,rayAlpha(p));
          light+=pow(uLightColor[i],vec3(2.2))*uLightData[i].x*uLightShape[i].y*energy;continue;
        }
        vec2 toLamp=uLightKind[i].x>0.5 && uLightKind[i].x<1.5?-uLightKind[i].zw*length(uStageSize)*1.2:uLightPos[i]-p;
        float f=(uBeam0[i].x>.5?beamGate(p/uStageSize,uLightPos[i]/uStageSize,uLightKind[i].zw,cos(uBeam4[i].z),uBeam0[i],uBeam1[i],uBeam2[i],uBeam4[i]):lightFalloff(p,uLightPos[i],uLightData[i].y,uLightKind[i].x,uLightKind[i].zw,uLightKind[i].y));
        // Air scattering has a wider angular penumbra than the surface beam.
        // Keep the cone core while avoiding an opaque triangular light cutout.
        if(uLightKind[i].x>1.5 && uLightKind[i].x<2.5){
          float facing=dot(normalize(p-uLightPos[i]+vec2(.0001)),uLightKind[i].zw);
          f=lightFalloff(p,uLightPos[i],uLightData[i].y,0.0,uLightKind[i].zw,0.0)*smoothstep(uLightKind[i].y-.12,min(1.0,uLightKind[i].y+.12),facing);
        }
        if(f<=0.0001)continue;
        float visibility=0.0,unoccludedEnergy=0.0;
        float jitter=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(0.06711056,0.00583715))));
        // Figures occupy z=0. Integrate camera-side air, not a 2D shadow painted onto the background.
        // Only a light-to-sample segment crossing that plane can be blocked by the figure matte.
        if(uLightData[i].w>=-0.001 && LIGHT_PATTERN(i).x<=0.0001)visibility=1.0-0.24*((uRaySamples-1.0)*0.5+jitter)/uRaySamples;
        else for(int j=0;j<64;j++){
          if(float(j)>=uRaySamples)break;
          float t=(float(j)+jitter)/uRaySamples,depth=0.025+t*t*1.7;
          float transmission=1.0,aperture=1.0;
          if(uLightData[i].w< -0.001){
            vec2 source;
            if(uLightKind[i].x>0.5 && uLightKind[i].x<1.5)source=p-uLightKind[i].zw*depth*uStageSize.x*0.5*abs(uLightKind[i].y);
            else source=mix(uLightPos[i],p,-uLightData[i].w/(depth-uLightData[i].w));
            // Stratify a finite emitter area. Its size changes penumbra, not a
            // Gaussian disc painted onto the camera-side air.
            if(uLightKind[i].x<0.5 || uLightKind[i].x>1.5 && uLightKind[i].x<2.5){
              vec2 emitter=vec2(fract((float(j)+.5)*.754877666),fract((float(j)+.5)*.569840296))-.5;
              float crossing=-uLightData[i].w/(depth-uLightData[i].w);
              source+=emitter*uStageSize.y*uLightShape[i].z*(1.0-crossing);
            }
            vec2 lateral=normalize(vec2(-toLamp.y,toLamp.x)+vec2(0.0001))*min(100.0,uLightShape[i].x)*depth*0.12;
            float blocked=rayAlpha(source)*0.5+(rayAlpha(source+lateral)+rayAlpha(source-lateral))*0.25;
            transmission=1.0-blocked;
            if(uLightKind[i].x<0.5 || uLightKind[i].x>1.5 && uLightKind[i].x<2.5){
              vec2 lateralDistance=(p-uLightPos[i])/uStageSize.y;
              float axial=depth-uLightData[i].w;
              float cosSquared=axial*axial/max(.0001,axial*axial+dot(lateralDistance,lateralDistance));
              float diameter=uLightShape[i].z;
              aperture=cosSquared*cosSquared*diameter*diameter/(diameter*diameter+.0625);
            }
          }
          float energy=aperture*(LIGHT_PATTERN(i).x>=10.0?beamTransmission(mix(uLightPos[i],p,.62/(1.6+depth)),uLightPos[i],LIGHT_PATTERN(i),uGoboTransform[i],uGoboTransform[i].w):lightTransmission(p,uLightPos[i],LIGHT_PATTERN(i),.62/(1.6+depth)))*(1.0-t*0.24)/uRaySamples;
          visibility+=transmission*energy;unoccludedEnergy+=energy;
        }
        if(uLightData[i].w< -0.001){
          float fraction=clamp(visibility/max(.0001,unoccludedEnergy),0.0,1.0);
          // More transmitted light must never become darker than half-blocked
          // light. A mid-fraction peak produced an artificial cap around heads.
          visibility=unoccludedEnergy*pow(fraction,1.2);
        }
        light+=pow(uLightColor[i],vec3(2.2))*uLightData[i].x*uLightShape[i].y*f*visibility*0.94;
      }
      gl_FragColor=vec4(encodeEnergy(light),1.0);
    }
  `;
  const backgroundShader = common + accumulation + `
    void main() {
      vec4 base=texture2D(uBaseSampler,vTextureCoord);
      vec4 previous=texture2D(uSampler,vTextureCoord);
      vec2 p=stagePoint();
      vec3 energy=priorEnergy(previous)+originalLinear(base)*base.a*lightGain(p);
      vec3 lens=vec3(0.);
      for(int i=0;i<8;i++){
        if(uChamfer[i].w<=0.||uLightData[i].x<=0.)continue;
        vec2 ray=(p-uLightPos[i])/max(uLightData[i].y,1.);
        float r=dot(ray,ray);
        vec2 opticalAxis=(.5*uStageSize-uLightPos[i])/max(uLightData[i].y,1.);
        float d=length(ray-opticalAxis*1.03),spark=length(ray-opticalAxis*.31);
        vec3 glass=vec3(.023,.029,.11)*(1.-smoothstep(.020,.037,d))+vec3(.21,.23,.42)*(1.-smoothstep(.007,.011,spark));
        lens+=base.a*uChamfer[i].w*uLightData[i].x*(uLightColor[i]*( .074/(1.+r*112.)+.157/(1.+r*990.))+glass*.072);
      }
      gl_FragColor=accumulatedOutput(energy,base.a,base);
      if(uLastPass>.5&&lens.r>0.)gl_FragColor.rgb=min(vec3(base.a),gl_FragColor.rgb*(1.-min(.17,lens.r*.54))+lens);
    }
  `;
  const rayCompositeShader=common+accumulation+`
    uniform sampler2D uRayTexture;
    uniform vec4 inputClamp;
    uniform vec4 uRayFrame;
    void main(){
      vec3 light=max(vec3(0.0),decodeEnergy(texture2D(uRayTexture,clamp((stagePoint()-uRayFrame.xy)/uRayFrame.zw,vec2(0.0),vec2(1.0))).rgb));
      // This pass contains only scattered light. Filtering the complete stage
      // at the shaft resolution resampled the original art and softened edges.
      // SCREEN blends in display space. Gamma-encoding very small scattering
      // values before this blend raised nearly empty air into a milky veil.
      vec3 color=vec3(1.0)-exp(-light*2.1);
      float sceneAlpha=texture2D(uSampler,clamp(vTextureCoord,inputClamp.xy,inputClamp.zw)).a;
      gl_FragColor=vec4(color*sceneAlpha,0.0);
    }
  `;
  const portraitAlphaShader=`    uniform vec4 uClippedEdges;
    float portraitAlpha(vec2 uv){
      if((uv.x<inputClamp.x && uClippedEdges.x<0.5) || (uv.y<inputClamp.y && uClippedEdges.y<0.5) ||
        (uv.x>inputClamp.z && uClippedEdges.z<0.5) || (uv.y>inputClamp.w && uClippedEdges.w<0.5))return 0.0;
      return texture2D(uBaseSampler,clamp(uv,inputClamp.xy,inputClamp.zw)).a;
    }
`;
  const opticalDiagnosticShader=common+accumulation+`
    uniform sampler2D uDiagnosticTexture;
    uniform float uDiagnosticMask;
    uniform vec4 uRayFrame;
    void main(){
      vec2 p=stagePoint(),uv=uDiagnosticMask>0.5?p/uStageSize:(p-uRayFrame.xy)/uRayFrame.zw;
      vec4 sampleValue=texture2D(uDiagnosticTexture,clamp(uv,vec2(0.0),vec2(1.0)));
      vec3 color=uDiagnosticMask>0.5?vec3(sampleValue.a):vec3(1.0)-exp(-max(decodeEnergy(sampleValue.rgb),vec3(0.0))*2.1);
      gl_FragColor=vec4(color,1.0);
    }
  `;
  const figureShader = common + accumulation + `
    uniform vec4 inputClamp;
    uniform float uRimPixel;
    uniform float uHaloSamples;
    `+portraitAlphaShader+`
    float figureAlpha(vec2 uv){return portraitAlpha(uv);}
    uniform vec4 uPortraitEyes;
    uniform sampler2D uSculptField;
    uniform vec2 uSculptStep;
    float sculptAlpha(vec2 uv){
      vec2 coverage=texture2D(uSculptField,clamp(uv,inputClamp.xy,inputClamp.zw)).rg;
      return coverage.r+coverage.g/255.0;
    }
    vec3 sculptNormal(){
      vec2 g=vec2(sculptAlpha(vTextureCoord-vec2(uSculptStep.x,0.0))-sculptAlpha(vTextureCoord+vec2(uSculptStep.x,0.0)),
                  sculptAlpha(vTextureCoord-vec2(0.0,uSculptStep.y))-sculptAlpha(vTextureCoord+vec2(0.0,uSculptStep.y)));
      return normalize(vec3(g*3.2,0.75));
    }
    vec3 portraitGain(vec2 p,vec3 normal){
      vec3 gain=vec3(uAmbient);
      for(int i=0;i<8;i++){
        if(abs(uLightData[i].x)<=0.0001)continue;
        vec2 lamp=uLightKind[i].x>0.5 && uLightKind[i].x<1.5?-uLightKind[i].zw:uLightPos[i]-p;
        if(uBeam0[i].x>.5 && (uBeam0[i].x<1.5 || uBeam0[i].x>2.5 && uBeam0[i].x<3.5))lamp=-beamStep(uLightPos[i]/uStageSize,uBeam0[i],uBeam1[i],uBeam2[i],uBeam4[i],uLightKind[i].zw);
        vec2 direction=normalize((uStageToWorld*vec3(lamp,0.0)).xy+vec2(.0001));
        float hemi=step(6.5,uLightKind[i].x);
        float form=mix(clamp(.90+.25*dot(normal.xy,direction),.70,1.15),1.0,hemi);
        if(uChamfer[i].w>0.0){
          float side=dot(normal.xy,direction);
          float turn=clamp(.78*side,-.49,.48);
          if(uPortraitEyes.w>0.0){
            vec2 h=(outputFrame.xy+vTextureCoord*inputSize.xy-uPortraitEyes.xy)*uPortraitEyes.zw;
            vec2 head=h*vec2(.91,.675);
            float mask=1.0-smoothstep(.56,1.38,dot(head,head));
            vec2 body=vec2(h.x*.45,(h.y-2.48)*.31);
            float roll=dot(clamp(mix(body,head,mask),-1.,1.),direction);
            float jaw=(1.0-smoothstep(.48,.91,abs(h.x)))*smoothstep(.74,1.14,h.y)*(1.-smoothstep(1.14,1.55,h.y));
            turn+=.44*roll-.29*(1.-smoothstep(-.64,-.17,roll))-.245*jaw;
          }
          form*=max(.14,1.+turn*uChamfer[i].w);
        }
        float face=mix(1.0-uLightShape[i].w,1.0,hemi);if(uBeam0[i].x>.5)face=uBeam1[i].w*mix(1.0,.18+.55*max(0.0,dot(normal.xy,direction)),uLightShape[i].w);
        float incidence=uBeam0[i].x<.5 && uLightKind[i].x>0.5 && uLightKind[i].x<1.5?max(.08,uLightData[i].w):1.0;
        gain+=mix(vec3(1.0),uLightColor[i],.55)*uLightData[i].x*face*incidence*form*
          (uBeam0[i].x>.5?beamGate(p/uStageSize,uLightPos[i]/uStageSize,uLightKind[i].zw,cos(uBeam4[i].z),uBeam0[i],uBeam1[i],uBeam2[i],uBeam4[i]):lightFalloff(p,uLightPos[i],uLightData[i].y,uLightKind[i].x,uLightKind[i].zw,uLightKind[i].y))*beamTransmission(uBeam0[i].x>4.5&&uBeam0[i].x<5.5?vec2(.5+dot(p-uLightPos[i],vec2(-uLightKind[i].w,uLightKind[i].z))/max(.1,dot(p-uLightPos[i],uLightKind[i].zw)),.5)*uStageSize:p,uLightPos[i],LIGHT_PATTERN(i),uGoboTransform[i],uGoboTransform[i].w)*1.84;
      }
      return gain*vec3(1.0+uTemperature*.18,1.0+uTemperature*.018,1.0-uTemperature*.22);
    }
    // Figure-only response preserves dark material chroma and rolls bright paint into soft highlights.
    // Signed energy remains unmodified until the last batch, including RGBA8 encoding.
    float materialPeak(vec3 c){return max(c.r,max(c.g,c.b));}
    float materialShoulder(float value,float reference){
      float excess=max(0.0,value-reference),headroom=max(.0001,1.0-reference);
      return min(value,reference)+headroom*(1.0-exp(-log(1.0+excess/max(.18,headroom))*0.480000));
    }
    vec4 materialOutput(vec3 energy,float alpha,vec4 base){
      if(uLastPass<.5)return vec4(encodeEnergy(energy),alpha);
      vec3 lit=max(energy/max(alpha,.00001),vec3(0.0));
      vec3 reference=originalLinear(base)*base.a/max(alpha,.00001);
      vec3 weights=vec3(.2126,.7152,.0722);
      float y=dot(lit,weights),y0=dot(reference,weights);
      float peak=materialPeak(lit),peak0=materialPeak(reference);
      // Both constraints scale all three channels together; no channel clips toward white.
      // Logarithmic response remains gradual for extended high authored intensities.
      float scale=min(y>y0?materialShoulder(y,y0)/max(y,.0000001):1.0,peak>peak0?materialShoulder(peak,peak0)/max(peak,.0000001):1.0);
      vec3 excess=max(lit-reference,vec3(0.0));
      vec3 headroom=max(vec3(.0001),vec3(1.0)-reference);
      vec3 pastel=min(lit,reference)+headroom*(vec3(1.0)-exp(-log(vec3(1.0)+excess/max(headroom,vec3(.18)))*.48));
      // Preserve dark material chroma; softly roll bright painted surfaces toward a pastel highlight.
      float highlightMaterial=smoothstep(.30,.75,y0)*.72;
      vec3 color=pow(max(mix(lit*scale,pastel,highlightMaterial),vec3(0.0)),vec3(1.0/2.2));
      return vec4(color*alpha,alpha);
    }
    void main() {
      vec4 pixel = texture2D(uBaseSampler,vTextureCoord);
      vec4 previous = texture2D(uSampler,vTextureCoord);
      vec2 p = stagePoint();
      if(pixel.a<=0.00001){gl_FragColor=materialOutput(priorEnergy(previous),pixel.a,pixel);return;}
      vec3 normal=sculptNormal();
      float inner=pow(clamp((pixel.a-sculptAlpha(vTextureCoord))/max(pixel.a,.0001),0.0,1.0),1.55);
      vec3 albedo=originalLinear(pixel);
      vec3 fabricResponse=mix(albedo,sqrt(albedo),.25),surfaceSpecular=mix(sqrt(albedo),vec3(1.0),.20);
      vec3 energy=priorEnergy(previous)+albedo*pixel.a*portraitGain(p,normal);
      vec3 materialWrap=vec3(0.0),narrowEmission=vec3(0.0),chamferEnergy=vec3(0.0);
      for (int i=0; i<8; i++) {
        // Environment fill has no emitting side or directional contour.
        if(uLightKind[i].x>6.5)continue;
        if (abs(uLightData[i].x)<=0.0001 || (abs(uLightShape[i].z)<=0.0001 && uLightShape[i].w<=0.0001 && uLightShape[i].y<=0.0001)) continue;
        float f=(uBeam0[i].x>.5?beamGate(p/uStageSize,uLightPos[i]/uStageSize,uLightKind[i].zw,cos(uBeam4[i].z),uBeam0[i],uBeam1[i],uBeam2[i],uBeam4[i]):lightFalloff(p,uLightPos[i],uLightData[i].y,uLightKind[i].x,uLightKind[i].zw,uLightKind[i].y));
        if(f<=0.0001)continue;
        vec2 toLamp=uLightKind[i].x>0.5 && uLightKind[i].x<1.5?-uLightKind[i].zw:uLightPos[i]-p;
        if(uBeam0[i].x>.5 && (uBeam0[i].x<1.5 || uBeam0[i].x>2.5 && uBeam0[i].x<3.5))toLamp=-beamStep(uLightPos[i]/uStageSize,uBeam0[i],uBeam1[i],uBeam2[i],uBeam4[i],uLightKind[i].zw);
        vec2 direction=normalize((uStageToWorld*vec3(toLamp,0.0)).xy+vec2(0.0001));
        vec2 offset = direction * inputSize.zw * uRimPixel;
        // 3x3 separable Gaussian integration of inferred illumination only.
        // Native artwork and final alpha coverage retain their original samples.
        float edge=0.0;
        for(int sampleIndex=0;sampleIndex<9;sampleIndex++){
          vec2 corner=vec2(mod(float(sampleIndex),3.0),floor(float(sampleIndex)/3.0))-1.0;
          vec2 uv=vTextureCoord+corner*inputSize.zw*1.00;
          float weight=(abs(corner.x)<.5?2.0:1.0)*(abs(corner.y)<.5?2.0:1.0)/16.0;
          float coverage=figureAlpha(uv);
          edge+=(max(0.0,coverage-figureAlpha(uv+offset))*.70+max(0.0,coverage-figureAlpha(uv+offset*2.15))*.30)*weight;
        }
        edge=clamp(edge/max(pixel.a,.0001),0.0,1.0);
        float back=uLightShape[i].w;
        // The full-resolution rim remains independent of the optional bloom.
        // Replacing it with a downsampled seed erases fine hair and changes old scenes.
        f*=beamTransmission(uBeam0[i].x>4.5&&uBeam0[i].x<5.5?vec2(.5+dot(p-uLightPos[i],vec2(-uLightKind[i].w,uLightKind[i].z))/max(.1,dot(p-uLightPos[i],uLightKind[i].zw)),.5)*uStageSize:p,uLightPos[i],LIGHT_PATTERN(i),uGoboTransform[i],uGoboTransform[i].w);
        // A continuous, blurred silhouette field gives a broad inner turn of form.
        // It is derived only from coverage; line art and skin texture are not height maps.
        // Broad light belongs to the material; only the thin core emits independently.
        // Low blurred coverage identifies structures too thin to support a broad lit band.
        float fieldCoverage=sculptAlpha(vTextureCoord);
        float thickness=smoothstep(.12,.50,fieldCoverage);
        float facing=smoothstep(-.35,.75,dot(normal.xy,direction));
        float broad=inner*facing*thickness*(back*.65+uLightShape[i].y*1.25)*(0.7+abs(uLightShape[i].z)*.3)*f;
        float core=edge*uLightShape[i].z*(.64+back*.8)*f;
        float chamfer=0.0;
        if(uChamfer[i].x>0.0001 && uChamfer[i].y>0.05){
          float chamferPx=max(0.5,uChamfer[i].y)*uRimPixel;
          float chamferBlurPx=clamp(uChamfer[i].z,0.0,8.0);
          float chamferBand=0.0;
          for(int k=0;k<5;k++){ float t=(float(k)+0.6)/5.0; chamferBand+=max(0.0,pixel.a-figureAlpha(vTextureCoord+direction*inputSize.zw*(chamferPx*t))); }
          chamferBand*=0.2;
          if(chamferBlurPx>0.001){ vec2 perp=vec2(-direction.y,direction.x); float soft=0.0;
            for(int k=0;k<4;k++){ float shift=(float(k)-1.5)/1.5*chamferBlurPx; float layer=0.0;
              for(int j=0;j<3;j++){ float t=(float(j)+0.5)/3.0; layer+=max(0.0,pixel.a-figureAlpha(vTextureCoord+direction*inputSize.zw*(chamferPx*t)+perp*inputSize.zw*shift)); }
              soft+=layer/3.0; }
            chamferBand=mix(chamferBand,soft*0.25,clamp(chamferBlurPx*0.35,0.0,1.0)); }
          float chamferFacing=smoothstep(-.45,.80,dot(normal.xy,direction));
          chamfer=clamp(chamferBand/max(pixel.a,0.0001),0.0,1.0)*chamferFacing*smoothstep(.08,.55,thickness);
          chamferEnergy+=pow(uLightColor[i],vec3(2.2))*chamfer*uChamfer[i].x*uLightData[i].x*f*(.60+back*.55);

        }
        vec3 materialTint=mix(vec3(1.0),pow(uLightColor[i],vec3(2.2)),.88);
        materialWrap+=fabricResponse*materialTint*broad*uLightData[i].x*4.6;
        narrowEmission+=surfaceSpecular*pow(uLightColor[i],vec3(1.6))*core*uLightData[i].x*.95*(.22+.78*thickness);
      }
      float oldAlpha=uFirstPass>0.5?pixel.a:previous.a;
      // Material wrap and the narrow emissive core share one final highlight response.
      // Signed energy is accumulated before tone mapping, including across light batches.
      energy+=(materialWrap+narrowEmission+chamferEnergy)*pixel.a;
      gl_FragColor=materialOutput(energy,oldAlpha,pixel);
    }
  `;
  // Extract only emitted edge light. The original portrait never enters a blur pass.
  // Multi-scale light convolution follows the optical principle used by AE/Pixi bloom;
  // unlike a luminance-derived normal map, line art is not interpreted as surface height.
  const scatterSeedShader=common+accumulation+`
    uniform float uWrapGain;
    uniform vec4 inputClamp;
    uniform float uRimPixel;
    `+portraitAlphaShader+`
    float matte(vec2 uv){return portraitAlpha(uv);}
    uniform sampler2D uShapeField;
    float shape(vec2 uv){vec2 c=texture2D(uShapeField,clamp(uv,inputClamp.xy,inputClamp.zw)).rg;return c.r+c.g/255.0;}
    void main(){
      float alpha=matte(vTextureCoord),coverage=shape(vTextureCoord);vec2 p=stagePoint();vec3 light=priorEnergy(texture2D(uSampler,vTextureCoord));
      if(alpha<=0.00001){gl_FragColor=vec4(encodeEnergy(light),1.0);return;}
      for(int i=0;i<8;i++){
        if(abs(uLightData[i].x)<=0.0001 || uLightShape[i].y<=0.0001)continue;
        vec2 toLamp=uLightKind[i].x>0.5 && uLightKind[i].x<1.5?-uLightKind[i].zw:uLightPos[i]-p;
        if(uBeam0[i].x>.5 && (uBeam0[i].x<1.5 || uBeam0[i].x>2.5 && uBeam0[i].x<3.5))toLamp=-beamStep(uLightPos[i]/uStageSize,uBeam0[i],uBeam1[i],uBeam2[i],uBeam4[i],uLightKind[i].zw);
        vec2 direction=normalize((uStageToWorld*vec3(toLamp,0.0)).xy+vec2(0.0001));
        float reach=max(0.75,(1.0+uLightShape[i].x*0.035)*uRimPixel);
        float edge=max(0.0,alpha-matte(vTextureCoord+direction*inputSize.zw*reach));
        float width=max(2.0,uLightShape[i].x*.28)*uRimPixel;
        float turn=clamp((coverage-shape(vTextureCoord+direction*inputSize.zw*width*2.0))*4.0,0.0,1.0);
        float inner=alpha*pow(max(0.0,1.0-coverage),1.25)*turn*smoothstep(.12,.50,coverage);
        float f=(uBeam0[i].x>.5?beamGate(p/uStageSize,uLightPos[i]/uStageSize,uLightKind[i].zw,cos(uBeam4[i].z),uBeam0[i],uBeam1[i],uBeam2[i],uBeam4[i]):lightFalloff(p,uLightPos[i],uLightData[i].y,uLightKind[i].x,uLightKind[i].zw,uLightKind[i].y));
        // Light position already controls falloff; screen height must not dim the torso.
        float taper=.85;
        light+=pow(uLightColor[i],vec3(2.2))*(edge*uLightShape[i].z*.45+inner*.40*uWrapGain)*taper*uLightShape[i].y*uLightData[i].x*f*beamTransmission(uBeam0[i].x>4.5&&uBeam0[i].x<5.5?vec2(.5+dot(p-uLightPos[i],vec2(-uLightKind[i].w,uLightKind[i].z))/max(.1,dot(p-uLightPos[i],uLightKind[i].zw)),.5)*uStageSize:p,uLightPos[i],LIGHT_PATTERN(i),uGoboTransform[i],uGoboTransform[i].w);
      }
      gl_FragColor=vec4(encodeEnergy(light),1.0);
    }
  `;
  const scatterBlurShader=`precision highp float;varying vec2 vTextureCoord;uniform sampler2D uSampler;`+accumulation+`
    uniform vec4 inputClamp;uniform vec2 uBlurStep;
    vec3 sampleEnergy(vec2 uv){return decodeEnergy(texture2D(uSampler,clamp(uv,inputClamp.xy,inputClamp.zw)).rgb);}
    void main(){
      vec3 energy=sampleEnergy(vTextureCoord)*0.227027027;
      energy+=(sampleEnergy(vTextureCoord+uBlurStep)+sampleEnergy(vTextureCoord-uBlurStep))*0.194594595;
      energy+=(sampleEnergy(vTextureCoord+uBlurStep*2.0)+sampleEnergy(vTextureCoord-uBlurStep*2.0))*0.121621622;
      energy+=(sampleEnergy(vTextureCoord+uBlurStep*3.0)+sampleEnergy(vTextureCoord-uBlurStep*3.0))*0.054054054;
      energy+=(sampleEnergy(vTextureCoord+uBlurStep*4.0)+sampleEnergy(vTextureCoord-uBlurStep*4.0))*0.016216216;
      gl_FragColor=vec4(encodeEnergy(energy),1.0);
    }
  `;
  const scatterCompositeShader=`precision highp float;varying vec2 vTextureCoord;uniform sampler2D uSampler;`+accumulation+`uniform sampler2D uSeed;
    uniform sampler2D uNear;uniform sampler2D uMiddle;uniform sampler2D uFar;
    void main(){
      vec4 source=texture2D(uSampler,vTextureCoord);
      vec3 original=pow(max(source.rgb/max(source.a,0.00001),vec3(0.0)),vec3(2.2))*source.a;
      vec3 bloom=decodeEnergy(texture2D(uNear,vTextureCoord).rgb)*.86+decodeEnergy(texture2D(uMiddle,vTextureCoord).rgb)*.14;
      vec3 light=decodeEnergy(texture2D(uSeed,vTextureCoord).rgb)*0.22+bloom*1.05;
      float peak=max(0.0,max(light.r,max(light.g,light.b)));
      float alpha=source.a+(1.0-source.a)*(1.0-exp(-peak*3.0));
      vec3 hue=max(light,vec3(0.0))/max(peak,0.00001);
      // Coloured edge scattering also replaces a little of the surface response;
      // pure addition alone turns pale hair and white sleeves into colourless neon.
      // Surface tint is owned by the surface pass; halo never recolours the artwork.
      // The source has already received its diffuse highlight response. Applying
      // that response a second time makes the light grey and the portrait flat.
      vec3 color=(original+light*1.25)/max(alpha,0.00001);
      float maximum=max(color.r,max(color.g,color.b));
      color/=1.0+max(0.0,maximum-1.0)*0.65;
      gl_FragColor=vec4(clamp(pow(max(color,vec3(0.0)),vec3(1.0/2.2)),0.0,1.0)*alpha,alpha);
    }
  `;
  // Shadow passes need neither light colours nor the receiver gain routine.
  // Keep their fragment-uniform footprint within the existing 64-vector budget.
  // Bound floor projection in the vertex stage, including the furthest
  // penumbra tap. Rotated cameras and wall projections keep the full quad.
  const shadowVertex=`precision highp float;
    attribute vec2 aVertexPosition;
    uniform mat3 projectionMatrix,uWorldToStage;
    uniform vec4 inputSize,outputFrame,uShadowControl[8],uLightShape[8],uGroundContactMotion;
    uniform vec2 uStageSize,uGroundAnchor,uGroundSourceAnchor;
    uniform float uRimPixel;
    uniform sampler2D uGroundContact;
    varying vec2 vTextureCoord;
    void main(){
      vec2 pos=aVertexPosition*outputFrame.zw;
      if(uShadowControl[0].w==2. && abs(uWorldToStage[1].y)>.00001){
        float contactY=dot(texture2D(uGroundContact,vec2(.5)).rg,vec2(65280.,255.))/65535.;
        float cy=contactY*uStageSize.y*uGroundContactMotion.z+uGroundContactMotion.x;
        bool feet=uGroundContactMotion.w>.5 && contactY>0. && contactY<1.-uGroundContactMotion.y*.5 && cy>0. && cy<uStageSize.y;
        float foot=feet?cy:uGroundAnchor.y,source=feet?contactY*uStageSize.y:uGroundSourceAnchor.y;
        float lo=0.,hi=0.;
        for(int i=0;i<8;i++){
          float dy=uShadowControl[i].y;
          float h=max(0.,source)+max(uLightShape[i].x*1.75,uRimPixel*.55/max(.02,abs(dy)));
          lo=min(lo,dy*h);hi=max(hi,dy*h);
        }
        // Bound both ends of the projected strip even when the camera rolls.
        vec2 extent=(foot+vec2(lo,hi)-uWorldToStage[2].y-uWorldToStage[0].y*outputFrame.x)/uWorldToStage[1].y-outputFrame.y;
        float rise=-uWorldToStage[0].y*outputFrame.z/uWorldToStage[1].y;
        pos.y=clamp(aVertexPosition.y<.5?floor(min(extent.x,extent.y)+min(0.,rise))-2.:ceil(max(extent.x,extent.y)+max(0.,rise))+2.,0.,outputFrame.w);
      }
      gl_Position=vec4((projectionMatrix*vec3(pos+outputFrame.xy,1.)).xy,0.,1.);
      vTextureCoord=pos*inputSize.zw;
    }`;
  const shadowCommon=common.replace('uniform vec3 uLightColor[8];','').replace('uniform mat3 uStageToWorld;','').replace('uniform float uReceiverKind;','').replace('uniform float uAmbient;','').replace('uniform float uTemperature;','').split('    vec3 lightGain(vec2 p)')[0];
  const shadowShader = shadowCommon + `
    uniform vec4 uShadowControl[8];
    uniform vec3 uShadowColor[8];
    uniform sampler2D uSilhouette;
    uniform float uSoftSamples;
    uniform float uRimPixel;
    uniform vec2 uGroundAnchor;
    uniform vec2 uGroundSourceAnchor;
    uniform float uGroundWidth;
    uniform sampler2D uGroundContact;
    uniform vec4 uGroundContactMotion;
    float alphaAt(vec2 uv, float slot) {
      if (uv.x<0.0 || uv.x>1.0 || uv.y<0.0 || uv.y>1.0) return 0.0;
      // Each pass uses one shared caster mask, keeping the WebGL 1 sampler budget fixed.
      return texture2D(uSilhouette,uv).a;
    }
    float softAlpha(vec2 uv, vec2 blur, float slot) {
      // Deterministic symmetric disk: no frame noise and no readback to the CPU.
      if(max(blur.x*uStageSize.x,blur.y*uStageSize.y)<0.65)return alphaAt(uv,slot);
      float a = alphaAt(uv,slot)*(uSoftSamples<9.0?0.40:0.20);
      float axisWeight=uSoftSamples<9.0?0.15:0.10;
      a += alphaAt(uv+vec2(0.0,0.67)*blur,slot)*axisWeight;
      a += alphaAt(uv+vec2(0.0,-0.67)*blur,slot)*axisWeight;
      a += alphaAt(uv+vec2(0.67,0.0)*blur,slot)*axisWeight;
      a += alphaAt(uv+vec2(-0.67,0.0)*blur,slot)*axisWeight;
      if(uSoftSamples<9.0)return a;
      a += alphaAt(uv+vec2(0.48,0.48)*blur,slot)*0.10;
      a += alphaAt(uv+vec2(-0.48,0.48)*blur,slot)*0.10;
      a += alphaAt(uv+vec2(0.48,-0.48)*blur,slot)*0.10;
      a += alphaAt(uv+vec2(-0.48,-0.48)*blur,slot)*0.10;
      if (uSoftSamples>9.0) {
        a *= 0.72;
        a += alphaAt(uv+vec2(0.93,0.36)*blur,slot)*0.035;
        a += alphaAt(uv+vec2(-0.93,0.36)*blur,slot)*0.035;
        a += alphaAt(uv+vec2(0.93,-0.36)*blur,slot)*0.035;
        a += alphaAt(uv+vec2(-0.93,-0.36)*blur,slot)*0.035;
        a += alphaAt(uv+vec2(0.36,0.93)*blur,slot)*0.035;
        a += alphaAt(uv+vec2(-0.36,0.93)*blur,slot)*0.035;
        a += alphaAt(uv+vec2(0.36,-0.93)*blur,slot)*0.035;
        a += alphaAt(uv+vec2(-0.36,-0.93)*blur,slot)*0.035;
      }
      return a;
    }
    void main() {
      vec2 p = stagePoint();
      vec2 contactWord=texture2D(uGroundContact,vec2(0.5)).rg;
      float contactY=dot(contactWord,vec2(65280.0,255.0))/65535.0;
      float currentContactY=contactY*uStageSize.y*uGroundContactMotion.z+uGroundContactMotion.x;
      bool visibleFeet=uGroundContactMotion.w>0.5 && contactY>0.0 && contactY<1.0-uGroundContactMotion.y*0.5 && currentContactY>0.0 && currentContactY<uStageSize.y;
      vec2 groundSource=uGroundSourceAnchor,groundFoot=uGroundAnchor;
      if(visibleFeet){groundSource.y=contactY*uStageSize.y;groundFoot.y=currentContactY;}
      float remaining = 1.0;vec3 ink=vec3(0.0);
      for (int i=0; i<8; i++) {
        if (uLightData[i].z<=0.0001) continue;
        float strength=uLightData[i].z;
        if(strength<=0.0001)continue;
        float depth = uLightShape[i].y;
        float groundMode=uShadowControl[i].w;
        if(visibleFeet && groundMode>2.5)groundMode=2.0;
        float groundAxis=uShadowControl[i].y;
        if(groundMode>2.5)groundAxis=sign(groundAxis)*min(0.11,abs(groundAxis));
        // Parallel planes: the shadow grows and travels away from the lamp.
        vec2 pointSource=(p+uLightPos[i]*depth)/(1.0+depth);
        float tilt=sqrt(max(0.0,1.0-uLightData[i].w*uLightData[i].w))/max(0.01,uLightData[i].w);
        vec2 directionalSource=p-uLightKind[i].zw*depth*uStageSize.x*tilt*0.22;
        vec2 source=uLightKind[i].x>0.5 && uLightKind[i].x<1.5?directionalSource:pointSource;
        if(groundMode>1.5){
          // Invert a per-actor affine projection. Every height above the feet
          // becomes distance across the floor; the contact point never moves.
          float height=(p.y-groundFoot.y)/groundAxis;
          if(height<0.0)continue;
          source=vec2(groundSource.x+(p.x-groundFoot.x-height*uShadowControl[i].x)/max(0.1,uShadowControl[i].z),groundSource.y-height);
          // A cropped portrait has no captured feet. Use a continuous lower-body
          // contact envelope rather than repeating one horizontal scanline.
          if(groundMode>2.5)source.y=groundSource.y-uStageSize.y*0.035-height*0.10;
        }else if(groundMode>0.5){
          vec2 center=uStageSize*vec2(0.5,0.55);
          source=(p-center-uShadowControl[i].xy)/max(0.1,uShadowControl[i].z)+center;
        }
        vec2 uv = source/uStageSize;
        vec2 penumbra = vec2(uLightShape[i].x*(1.0+depth))/uStageSize;
        if(groundMode>1.5){
          float distanceFromFoot=abs(source.y-groundSource.y)/max(1.0,uStageSize.y);
          penumbra=vec2(uLightShape[i].x*(0.25+min(1.5,distanceFromFoot)))/uStageSize;
          // A floor projection compresses several mask rows into one output
          // pixel. Its footprint needs filtering even at zero artist softness.
          float inverseY=1.0/max(0.02,abs(groundAxis));
          vec2 footprint=vec2(1.0+abs(uShadowControl[i].x)*inverseY,inverseY)*uRimPixel;
          penumbra=max(penumbra,footprint*0.55/uStageSize);
        }
        float shape = 0.0;
        if(groundMode<2.5)shape=softAlpha(uv,penumbra,0.0);
        if(groundMode>2.5){
          float height=(p.y-groundFoot.y)/groundAxis;
          // There is no foot silhouette outside the viewport. A compact analytic
          // contact footprint avoids projecting a sliced waist or hair onto the floor.
          float width=max(1.0,uGroundWidth*uShadowControl[i].z);
          float x=(p.x-groundFoot.x-height*uShadowControl[i].x)/width;
          float y=height/max(1.0,uStageSize.y*0.18);
          float softness=clamp(0.06+uLightShape[i].x/width,0.04,0.7);
          shape=(1.0-smoothstep(1.0-softness,1.0+softness,length(vec2(x,y))))*exp(-y*0.7);
          float coverage=0.0;
          for(int row=0;row<3;row++)for(int col=0;col<3;col++){
            vec2 contact=vec2(groundSource.x+(float(col)-1.0)*width*0.45,groundSource.y-uStageSize.y*(0.025+float(row)*0.035));
            coverage=max(coverage,alphaAt(contact/uStageSize,0.0));
          }
          shape*=coverage;
          shape*=smoothstep(0.0,uRimPixel/max(0.02,abs(groundAxis)),height);
        }
        float opacity=clamp(shape*strength,0.0,0.98);
        ink+=uShadowColor[i]*opacity*remaining;
        remaining *= 1.0-opacity;
      }
      float alpha = 1.0-remaining;
      // Slight cool ink gives the shadow a photographic tint, rather than flat black.
      gl_FragColor = vec4(ink,alpha);
    }
  `;
  const manager=engine.stageManager;
  let unsubscribe=null,nativeValue,destroyed=false,contextLost=false;
  let presentationActive=true,poolTrimTimer=null,diagnosticView='off';
  let previewPerformanceMode=false,previewPerformanceProfile='auto',previewPerformance=null,previewPerformanceStamp='';
  let previewPerformanceTimer=null,losslessApp=null,losslessOptimizer=null;
  function previewProfileCap(){return previewPerformanceProfile==='15'?15:previewPerformanceProfile==='30'?30:60;}
  function previewProfileTarget(){return Math.min(previewProfileCap(),previewPerformance?.cadence?.budget??60);}
  function isEditorPreviewContext() {
    if(offlineHost || window.__WEBVIDEO_OFFLINE_EXPORT__ || window.__pwClock || window.__BFT_PREVIEW)return false;
    try {
      return !!(window.parent!==window && window.frameElement?.id==='gamePreviewIframe' &&
        window.parent.location.origin===location.origin && /^#\/game\//.test(window.parent.location.hash));
    } catch(_){return false;}
  }
  function canApplyPreviewPerformance() {
    if(!previewPerformanceMode || destroyed || contextLost || !presentationActive || !isEditorPreviewContext() || document.hidden)return false;
    try {
      if(document.fullscreenElement || window.parent.document?.fullscreenElement)return false;
      const frame=window.frameElement?.getBoundingClientRect?.();
      return !frame || frame.width>0 && frame.height>0;
    } catch(_){return false;}
  }
  // Realtime playback needs at most 60 draws, including the shared Live2D
  // ticker. Lower adaptive budgets remain an explicit editor option. Virtual
  // clocks and video exports keep their own frame rate and simulation clock.
  function realtimePreviewPacingAllowed(){return !offlineHost && !destroyed && !contextLost && presentationActive && !document.hidden && !window.__pwClock && !window.__BFT_PREVIEW && !window.__WEBVIDEO_OFFLINE_EXPORT__;}
  function pacingWanted(){return realtimePreviewPacingAllowed();}
  const sharedClampKey='__hermesPreviewDeltaClamp';
  function applySharedPreviewClamp(ticker,group){
    if(group.appliedMaxFPS!==undefined && ticker.maxFPS!==group.appliedMaxFPS)group.originalMaxFPS=ticker.maxFPS;
    if(group.appliedMinFPS!==undefined && ticker.minFPS!==group.appliedMinFPS)group.originalMinFPS=ticker.minFPS;
    const limit=Math.min(group.originalMaxFPS||60,...[...group.owners].map(owner=>owner.sharedLimit));
    if(limit<group.originalMinFPS)ticker.minFPS=0;
    ticker.maxFPS=limit;group.appliedMaxFPS=ticker.maxFPS;
    if(limit>=group.originalMinFPS)ticker.minFPS=group.originalMinFPS;
    group.appliedMinFPS=ticker.minFPS;
  }
  function releaseSharedPreviewClamp(state){
    const saved=state.sharedClamp;state.sharedClamp=null;if(!saved)return;
    const {ticker,group}=saved;if(ticker[sharedClampKey]!==group)return;
    group.owners.delete(state);if(group.owners.size){applySharedPreviewClamp(ticker,group);return;}
    if(ticker.maxFPS===group.appliedMaxFPS)ticker.maxFPS=group.originalMaxFPS;
    if(ticker.minFPS===group.appliedMinFPS){
      if(ticker.maxFPS===0 && typeof ticker._maxElapsedMS==='number')ticker._maxElapsedMS=group.originalMinFPS>0?1000/group.originalMinFPS:Infinity;
      else ticker.minFPS=group.originalMinFPS;
    }
    delete ticker[sharedClampKey];
  }
  function syncSharedPreviewClamp(state,limit){
    const ticker=PIXI.Ticker?.shared;if(state.sharedClamp?.ticker!==ticker)releaseSharedPreviewClamp(state);
    if(!ticker || ticker===state.app.ticker || ticker.minFPS===undefined || ticker.maxFPS===undefined)return;
    const group=ticker[sharedClampKey]||(ticker[sharedClampKey]={owners:new Set(),originalMinFPS:ticker.minFPS,originalMaxFPS:ticker.maxFPS});
    group.owners.add(state);state.sharedClamp={ticker,group};state.sharedLimit=limit;applySharedPreviewClamp(ticker,group);
  }
  function updatePreviewLimit(state){
    // One owner combines the selected profile and the independent CPU budget. Observe a
    // later external limit instead of restoring an obsolete saved preference.
    if(state.appliedMaxFPS!==undefined && state.app.ticker.maxFPS!==state.appliedMaxFPS){state.originalMaxFPS=state.app.ticker.maxFPS;state.cadence=null;}
    const lowLoad=canApplyPreviewPerformance();if(!lowLoad)state.cadence=null;
    const limit=Math.min(state.originalMaxFPS||60,lowLoad?previewProfileCap():60,lowLoad?state.budget:60,lowLoad?state.cadence?.budget??60:60);
    if(state.originalMinFPS!==undefined){
      if(state.appliedMinFPS!==undefined && state.app.ticker.minFPS!==state.appliedMinFPS)state.originalMinFPS=state.app.ticker.minFPS;
      // Pixi clamps deltaMS and even maxFPS itself to minFPS. Below that
      // threshold remove only the clamp, preserving elapsed-time animation.
      if(limit<state.originalMinFPS)state.app.ticker.minFPS=0;
    }
    state.app.ticker.maxFPS=limit;state.appliedMaxFPS=limit;
    if(state.originalMinFPS!==undefined){if(limit>=state.originalMinFPS)state.app.ticker.minFPS=state.originalMinFPS;state.appliedMinFPS=state.app.ticker.minFPS;}
    syncSharedPreviewClamp(state,limit);
  }
  function samplePreviewCadence(state,now){
    // CPU submission time misses a saturated GPU. Measure only top-level stage
    // starts, with no GPU synchronization or change to the simulation clock.
    if(!canApplyPreviewPerformance() || previewPerformanceProfile==='30' || state.app.renderer.render!==state.measuredRender){state.cadence=null;return;}
    if(previewPerformanceProfile==='auto'){sampleBalancedCadence(state,now);return;}
    const c=state.cadence||(state.cadence={budget:60,last:null,cap:null,count:0,total:0,slow:0,nextProbe:now+12000,probe:null});
    const cap=state.appliedMaxFPS,previous=c.last;c.last=now;
    if(c.cap!==cap){c.cap=cap;c.count=c.total=c.slow=0;return;}
    const interval=now-previous,expected=1000/cap;
    // The first frame, loading pauses, manual redraw bursts and ownership/cap
    // changes are not evidence of GPU capacity. A RAF can round one interval
    // upward by a refresh; the additional margin avoids treating this as work.
    if(previous===null || interval<expected*.5 || interval>Math.max(1000,expected*3)){
      c.count=c.total=c.slow=0;if(c.probe){c.budget=c.probe;c.probe=null;}c.nextProbe=now+12000;return;
    }
    c.total+=interval;c.count++;
    if(c.count<12 || c.total<800)return;
    const mean=c.total/c.count,fps=1000/mean,slow=fps<cap*.85 && mean>expected+1000/60*1.25;
    c.count=c.total=0;
    if(c.probe!==null){
      // Probes are deliberately infrequent and only one FPS higher. If the
      // extra frame cannot be sustained, put back the last stable limit.
      if(fps<cap*.9 && mean>expected+1000/60)c.budget=c.probe;
      c.probe=null;c.slow=0;c.nextProbe=now+12000;
    }else if(slow){
      if(++c.slow>=2){c.budget=Math.max(1,Math.min(c.budget,Math.floor(fps*.67)));c.slow=0;c.nextProbe=now+12000;}
    }else{
      c.slow=0;
      const ceiling=Math.min(15,state.originalMaxFPS||60,state.budget);
      if(now>=c.nextProbe && c.budget<ceiling){c.probe=c.budget;c.budget=Math.min(ceiling,c.budget+1);c.nextProbe=now+12000;}
    }
  }
  function sampleBalancedCadence(state,now){
    const ceiling=Math.min(60,state.originalMaxFPS||60,state.budget);
    const c=state.cadence||(state.cadence={budget:60,last:null,cap:null,count:0,total:0,measuring:true,nextProbe:0});
    // Always measure at the independent native/CPU ceiling, never multiply the
    // cadence produced by our own previous target by .9 again.
    if(!c.measuring){
      if(now<c.nextProbe)return;
      c.budget=60;c.measuring=true;c.last=null;c.cap=null;c.count=c.total=0;
      return;
    }
    const cap=state.appliedMaxFPS,previous=c.last;c.last=now;
    if(c.cap!==cap || cap!==ceiling){c.cap=cap;c.count=c.total=0;return;}
    const interval=now-previous,expected=1000/cap;
    if(previous===null || interval<expected*.5 || interval>Math.max(1000,expected*3)){c.count=c.total=0;return;}
    c.total+=interval;c.count++;
    if(c.count<12 || c.total<2000)return;
    const fps=1000*c.count/c.total;
    // A slow device keeps its current native/CPU limit. Sub-30 mode targets
    // require the explicit strong-load profile, rather than an automatic guess.
    c.budget=fps>=30-.000001?Math.max(30,Math.min(60,Math.ceil(fps*.9-.000001))):60;
    c.measuring=false;c.nextProbe=now+12000;c.count=c.total=0;
  }
  function releasePreviewPerformance() {
    const state=previewPerformance;previewPerformance=null;if(!state)return;
    releaseSharedPreviewClamp(state);
    if(state.app.renderer.render===state.measuredRender)state.app.renderer.render=state.originalRender;
    if(state.app.ticker.maxFPS===state.appliedMaxFPS)state.app.ticker.maxFPS=state.originalMaxFPS;
    if(state.originalMinFPS!==undefined && state.app.ticker.minFPS===state.appliedMinFPS){
      // Pixi's minFPS setter clamps against maxFPS, including maxFPS=0.
      // Stage a finite cap while restoring its original default clamp.
      const maxFPS=state.app.ticker.maxFPS;if(maxFPS===0 && state.originalMinFPS>0)state.app.ticker.maxFPS=state.originalMinFPS;
      state.app.ticker.minFPS=state.originalMinFPS;
      if(maxFPS===0)state.app.ticker.maxFPS=0;
    }
  }
  function previewPerformanceEffective() {
    const state=previewPerformance;
    return !!(state && canApplyPreviewPerformance() && state.app.renderer.render===state.measuredRender);
  }
  // Only the local preview opts in. Reuse PIXI's programs without creating a light or changing stage state.
  const warmLights=!offlineHost&&(isEditorPreviewContext()||window.parent===window&&location.pathname.startsWith('/games/'))&&!window.__WEBVIDEO_OFFLINE_EXPORT__&&!window.__pwClock&&!window.__BFT_PREVIEW&&localStorage.getItem('bfxLightWarmup')==='true';
  let warmScene,warmTab,warmContext;
  const warming=new Set();
  async function warmLightProgram(renderer,shader){
    const gl=renderer.gl,ext=gl.getExtension('KHR_parallel_shader_compile');
    if(!ext||warming.has(shader))return;
    const filter=new PIXI.Filter(shader===shadowShader&&isEditorPreviewContext()&&renderer.context?.webGLVersion===2?shadowVertex:undefined,shader),program=filter.program,uid=renderer.CONTEXT_UID;
    filter.destroy();
    if(program.glPrograms[uid])return;
    warming.add(shader);
    const p=gl.createProgram();
    try{
      for(const [type,source] of [[gl.VERTEX_SHADER,program.vertexSrc],[gl.FRAGMENT_SHADER,program.fragmentSrc]]){
        const part=gl.createShader(type);gl.shaderSource(part,source);gl.compileShader(part);gl.attachShader(p,part);gl.deleteShader(part);
      }
      // PIXI links twice, the second time with the filter quad's position bound to slot zero.
      for(let pass=0;pass<2;pass++){
        if(pass)gl.bindAttribLocation(p,0,'aVertexPosition');
        gl.linkProgram(p);
        while(!gl.getProgramParameter(p,ext.COMPLETION_STATUS_KHR)){
          await new Promise(resolve=>setTimeout(resolve,32));
          if(destroyed||renderer.CONTEXT_UID!==uid||gl.isContextLost())return;
        }
        if(!gl.getProgramParameter(p,gl.LINK_STATUS))return;
      }
      if(!program.glPrograms[uid])renderer.shader.generateProgram({program});
    }finally{gl.deleteProgram(p);}
  }
  function warmSceneLights(renderer){
    const scene=engine?.sceneManager.sceneData.currentScene?.sentenceList,tab=window.parent.WebVideoPlus?.state()?.model?.statements;
    if(warmContext!==renderer.CONTEXT_UID){warming.clear();warmContext=renderer.CONTEXT_UID;warmScene=warmTab=null;}
    if(scene===warmScene&&tab===warmTab)return;
    const shaders=new Set();
    for(const rows of [scene!==warmScene&&scene,tab!==warmTab&&tab]){
      if(!rows)continue;
      for(const row of rows){
        if(row.command!==9001&&row.command!=='setLighting')continue;
        const c=decode(row.content);
        if(!c?.enabled)continue;
        const targets=ambientTargets(c);
        if(targets.background)shaders.add(backgroundShader);
        if(targets.figures.length)for(const s of [figureShader,scatterSeedShader,scatterBlurShader,scatterCompositeShader])shaders.add(s);
        if(c.lights.some(l=>l.enabled&&l.rays>0))for(const s of [rayShader,rayCompositeShader,sculptFieldShader,sculptBlendShader])shaders.add(s);
        if(c.lights.some(l=>l.enabled&&l.shadow>0&&canProject(lightTargets(c,l)))){shaders.add(shadowShader);shaders.add(groundContactShader);}
      }
    }
    if(isEditorPreviewContext() && renderer.context?.webGLVersion===2){
      if(shaders.has(figureShader))shaders.add(directLight(figureShader));
      if(shaders.has(backgroundShader))shaders.add(directLight(backgroundShader));
      if(shaders.has(rayShader)){shaders.add(directLight(rayShader));shaders.add(sunRays());shaders.add(beamRays());}
    }
    warmScene=scene;warmTab=tab;
    for(const shader of shaders)warmLightProgram(renderer,shader).catch(e=>console.warn('[Hermes Lighting] 预热失败',e));
  }
  function syncPreviewPerformance() {
    const stage=engine.gameplay.pixiStage,app=stage?.currentApp;
    const realtime=!offlineHost && !destroyed && !window.__pwClock && !window.__BFT_PREVIEW && !window.__WEBVIDEO_OFFLINE_EXPORT__;
    const renderOptimizerAllowed=realtime && app && !app.renderer.destroyed && !contextLost && presentationActive;
    if(losslessApp!==app || !renderOptimizerAllowed){losslessOptimizer?.dispose();losslessOptimizer=null;losslessApp=null;}
    if(renderOptimizerAllowed && losslessApp!==app){
      losslessOptimizer=installRenderOptimizer({P:PIXI,stage,app,ownsFigureFilter:filter=>{
        for(const group of resources?.figureFilters.values()||[])if(group.filter===filter)return true;return false;
      }});
      losslessApp=app;
    }
    if(warmLights && renderOptimizerAllowed)warmSceneLights(app.renderer);
    if(!app || app.renderer.destroyed || app.ticker.maxFPS===undefined || !pacingWanted(app))releasePreviewPerformance();
    else {
      if(previewPerformance?.app!==app)releasePreviewPerformance();
      if(!previewPerformance) {
        const state=previewPerformance={stage,app,originalRender:app.renderer.render,originalMaxFPS:app.ticker.maxFPS,originalMinFPS:app.ticker.minFPS,frameCost:0,averageCost:0,frameSamples:0,budget:60};
        state.measuredRender=function(container,...args){
          if(previewPerformance!==state)return state.originalRender.call(this,container,...args);
          // Exports and virtual clocks take effect before the next draw, even
          // when they were enabled between watcher ticks.
          if(!pacingWanted(app)){syncPreviewPerformance();return state.originalRender.call(this,container,...args);}
          updatePreviewLimit(state);const start=performance.now();
          if(container===app.stage){samplePreviewCadence(state,start);updatePreviewLimit(state);}
          try{return state.originalRender.call(this,container,...args);}finally{
            state.frameCost+=Math.max(0,performance.now()-start);
            if(container===app.stage){state.averageCost=state.frameSamples?state.averageCost*.8+state.frameCost*.2:state.frameCost;state.frameCost=0;state.frameSamples++;
              if(state.frameSamples>=8)state.budget=Math.max(1,Math.min(60,Math.floor(600/Math.max(1,state.averageCost))));
              updatePreviewLimit(state);
            }
          }
        };app.renderer.render=state.measuredRender;
      }
      updatePreviewLimit(previewPerformance);
    }
    const stamp=[previewPerformanceMode,previewPerformanceProfile,previewPerformanceEffective(),previewProfileTarget(),previewPerformance?.appliedMaxFPS??''].join(':');
    if(stamp!==previewPerformanceStamp){previewPerformanceStamp=stamp;emitStatus();}
    if(!realtime && previewPerformanceTimer!==null){clearTimeout(previewPerformanceTimer);previewPerformanceTimer=null;}
    if(realtime && previewPerformanceTimer===null)previewPerformanceTimer=setTimeout(()=>{
      previewPerformanceTimer=null;
      syncPreviewPerformance();
    },250);
  }
  function setPreviewPerformanceMode(value) {
    const next=value===true && isEditorPreviewContext();if(next!==previewPerformanceMode && previewPerformance){previewPerformance.cadence=null;previewPerformance.budget=60;previewPerformance.frameCost=previewPerformance.averageCost=previewPerformance.frameSamples=0;}previewPerformanceMode=next;syncPreviewPerformance();return status();
  }
  function setPreviewPerformanceProfile(value){
    const profile=value==='30'||value==='15'?value:'auto';
    if(profile!==previewPerformanceProfile){previewPerformanceProfile=profile;if(previewPerformance)previewPerformance.cadence=null;}
    syncPreviewPerformance();return status();
  }
  // Only the explicit editor lighting option reduces intermediate textures.
  // The main renderer, logical stage and authored settings stay untouched.
  function presentationScale(){return window.BeifengPreviewQuality?.lightingScale?.()??1;}
  function previewLightingQuality(authored){return window.BeifengPreviewQuality?.lightingQuality?.(authored)??authored;}
  function trimFilterPool(app) {
    if(poolTrimTimer)clearTimeout(poolTrimTimer);
    poolTrimTimer=setTimeout(()=>{poolTrimTimer=null;if(!resources&&!app.renderer?.destroyed)app.renderer?.filter?.emptyPool?.();},400);
  }
  function setPresentationActive(value) {
    value=value!==false;if(value===presentationActive)return;presentationActive=value;
    const stage=engine.gameplay.pixiStage;
    stage?.setLightingPresentationActive(value);
    if(!value)releaseRenderer();
    else if([...rigs.values()].some(r=>r.fade||isActive(r.current)))ensureRenderer();
    syncPreviewPerformance();emitStatus();
  }
  let nativeState={version:3,effects:[]},nativeConfigs=new Map(),previewConfigs=new Map(),focusId='',transitionSequence=0;
  const rigs=new Map();let aggregatePoses=[];
  let currentConfig=copy(OFF),resources=null,lastError='',lastCaptureTime=0,captureFrames=0,skippedEmptyGroundCaptures=0;
  let stageWidth=0,stageHeight=0,capturedFigures=0,live2dFigures=0;
  const effectId=value=>typeof value==='string'?value.trim().slice(0,100):'';
  function normalizeState(input, skipInvalid=false) {
    const packed=input && input.version===3;
    if(packed && !Array.isArray(input.effects))throw new Error('灯光效果组状态缺少 effects 数组');
    // V1/V2 stage values predate effect IDs and always belong to the default
    // group, even if an unrelated legacy property happened to be called id.
    const entries=packed?input.effects:input?[{...input,id:''}]:[];
    const map=new Map();for(const entry of entries){let c;try{c=sanitize(entry);}catch(error){if(!packed||!skipInvalid)throw error;continue;}map.set(c.id,c);}
    if([...map.values()].filter(c=>c.enabled).length>MAX_ACTIVE_RIGS)throw new Error('最多同时启用 16 个灯光效果 ID');
    return {version:3,effects:[...map.values()]};
  }
  function decodeState(value) {
    try {
      if(value && typeof value==='object')return normalizeState(value,true);
      if(typeof value!=='string' || value.length>8*1024*1024)return null;
      if(value.startsWith(PREFIX)){const legacy=decode(value);return legacy?normalizeState(legacy):null;}
      const parsed=JSON.parse(value);return parsed && typeof parsed==='object' && !Array.isArray(parsed)?normalizeState(parsed,true):null;
    } catch(_){return null;}
  }
  const encodeState=value=>JSON.stringify(normalizeState(value));
  function mergeEffect(state,config) {
    const c=sanitize(config),entries=state.effects.filter(old=>old.id!==c.id && old.enabled);
    entries.push(c);return normalizeState({version:3,effects:entries});
  }
  function activeConfig(){return previewConfigs.get(focusId)||nativeConfigs.get(focusId)||{...copy(OFF),id:focusId};}
  function status() {
    const q=previewLightingQuality(currentConfig.quality),taps=q==='high'?17:q==='balanced'?9:5,rig=rigs.get(focusId);
    const transitions=[...rigs.values()].filter(r=>r.fade).map(r=>({id:r.id,token:r.token,phase:r.target.enabled?'enter':'exit',
      duration:r.fade.duration,elapsed:Math.max(0,Math.min(r.fade.duration,performance.now()-r.fade.start))}));
    const animations=[...rigs.values()].filter(r=>r.target.enabled && r.target.animation?.mode!=='off').map(r=>({id:r.id,mode:r.target.animation.mode,duration:r.target.animation.duration,elapsed:Math.max(0,performance.now()-(r.motionStart??performance.now())),paused:r.frozen}));
    return {version:'2.12.1',ready:!!manager,active:!!resources,preview:previewConfigs.size>0,contextLost,animations,
      config:copy(activeConfig()),effects:copy([...nativeConfigs.values()]),current:copy(currentConfig),
      stageSize:{width:stageWidth,height:stageHeight},capturedFigures,live2dFigures,captureFrames,targets:copy(activeConfig().targets),
      shadowEnabled:!!(resources && resources.layer.visible && resources.rt),
      shadowSamples:resources && resources.layer.visible?taps*resources.lightMaskSlots.filter(slot=>slot>=0).length:0,
      maskGroups:resources?resources.maskGroups.size:0,figureFilterGroups:resources?resources.figureFilters.size:0,
      optics:{view:diagnosticView,active:!!resources?.rayActive,lights:currentConfig.lights.filter(l=>l.enabled && l.type!=='ambient' && l.intensity>0.0001 && l.rays>0.0001 && rayWeight(currentConfig,l)>0).length,
        samples:resources?.rayActive?(currentConfig.lights.some(l=>l.enabled&&l.rays>0&&l.rayMode==='legacy')?(q==='high'?64:q==='balanced'?40:24):(q==='high'?40:q==='balanced'?24:16)):0,
        buffer:resources?.rayTexture?[resources.rayTexture.baseTexture.realWidth,resources.rayTexture.baseTexture.realHeight]:null,
        occluders:resources?.rayActive?(resources.stage.figureObjects||[]).filter(o=>o.pixiContainer&&!o.pixiContainer.destroyed).length:0},
      lightPasses:resources?[resources.bg,...[...resources.figureFilters.values()].map(g=>g.filter)].reduce((n,f)=>n+(f._batches?.length||0),0):0,
      shadowPasses:resources?resources.shadowBatches.filter(batch=>batch.plane.renderable!==false).length:0,captureFPS:resources?resources.captureFPS:0,
      emptyGroundMasks:resources?[...resources.maskGroups.values()].filter(group=>group.emptyMask).length:0,skippedEmptyGroundCaptures,
      transition:transitions.find(t=>t.id===focusId)||null,transitions,transitionToken:rig?.token??null,
      limits:{lightsPerEffect:MAX_LIGHTS,activeEffects:MAX_ACTIVE_RIGS,lightsPerPass:BATCH_LIGHTS},
      presentationActive,previewPerformanceMode,previewPerformanceProfile,profileTargetFPS:previewProfileTarget(),previewCPUBudgetFPS:previewPerformance?.budget??60,previewPerformanceActive:previewPerformanceEffective(),previewPerformanceScale:1,
      rasterScale:resources?.rtPresentationScale??1,previewMaxFPS:previewPerformance?.app.ticker.maxFPS??resources?.app.ticker.maxFPS??null,mode:'GPU 2.5D live silhouette',lastError};
  }
  function emitStatus(){window.dispatchEvent(new CustomEvent('hermes-lighting-status',{detail:status()}));}
  function setDiagnosticView(value){
    const next=['rays','occlusion'].includes(value)?value:'off';
    if(next!=='off' && !resources?.rayActive)return false;
    diagnosticView=next;if(resources){syncDiagnostic();resources.stage.requestRender?.();}emitStatus();return true;
  }
  function isActive(c) {
    const receivers=ambientTargets(c);return c.enabled && (receivers.background || receivers.figures==='all' || receivers.figures.length>0) &&
      (c.ambient!==1 || c.temperature!==0 || c.lights.some(l=>l.enabled && (Math.abs(l.intensity)>0.00001 || l.type!=='ambient' && l.shadow>0 && l.shadowMode!=='off' && (l._backlight??(l.backlight||l.z<0?1:0))<.999 && projectionWeight(c,l)>0)));
  }
  function linearize(c) {
    const n=copy(c);n._ambientTargets=copy(ambientTargets(c));
    n.lights.forEach(l=>{l._backlight=l._backlight??(l.backlight || l.z<0?1:0);});
    if(!c.enabled){n.ambient=1;n.temperature=0;n.lights.forEach(l=>{l.intensity=0;l.shadow=0;l.rim=0;});}
    n.lights.forEach(l=>{if(!l.enabled){l.intensity=0;l.shadow=0;l.rim=0;}if(l.shadowMode==='off')l.shadow=0;
      // Retargeting during a wall/floor exchange starts at the visible opacity,
      // rather than forgetting the fade and flashing the old shadow fully on.
      if(l._projectionFade!==undefined){l.shadow*=l._projectionFade;delete l._projectionFade;}
    });return n;
  }
  function renderStrength(c) {
    const n={...c,lights:c.lights.map(l=>({...l,intensity:l.intensity*(c.strength??1),shadow:l.shadow*Math.abs(c.strength??1)}))};
    n.ambient=1+(c.ambient-1)*(c.strength??1);n.temperature=c.temperature*(c.strength??1);return n;
  }
  function interpolate(a,b,t) {
    const n=copy(b),lerp=(x,y)=>x+(y-x)*t;n.enabled=true;
    n.ambient=lerp(a.ambient,b.ambient);n.temperature=lerp(a.temperature,b.temperature);n.strength=lerp(a.strength??1,b.strength??1);
    n._ambientFrom=copy(ambientTargets(a));n._ambientTo=copy(ambientTargets(b));n._ambientBlend=t;n._ambientFromRouting=routingEntries(a,null);
    const ids=new Set(b.lights.map(l=>l.id));
    // No authoring-limit slice here: a complete 32-to-32 replacement needs all
    // 64 lamps during the dissolve. Rapid interrupted replacements retain the
    // remaining outgoing radiance as well, until it actually becomes negligible.
    const outgoing=a.lights.filter(l=>!ids.has(l.id) && (Math.abs(l.intensity)>0.00001 || l.shadow>0.00001 && l.shadowMode!=='off' && projectionWeight(a,l)>0)).map(l=>({...l,targets:copy(lightTargets(a,l)),intensity:0,shadow:0,rim:0}));
    n.lights=[...b.lights,...outgoing].map(next=>{
      const previous=a.lights.find(l=>l.id===next.id),prev=previous||{...next,intensity:0,shadow:0,rim:0},l={...next,enabled:true};
      if(next.shadowMode==='off'&&previous)l.shadowMode=previous.shadowMode;
      l._fromTargets=copy(previous?lightTargets(a,previous):lightTargets(b,next));l._toTargets=copy(lightTargets(b,next));l._targetBlend=t;
      l._fromRouting=previous?routingEntries(a,previous):[{targets:copy(lightTargets(b,next)),weight:1}];
      ['x','y','z','angle','direction','cone','intensity','radius','shadow','softness','depth','rim','portrait','chamferGlow','chamferWidth','chamferBlur','shadowDistance','shadowScale','shadowGroundLength','shadowGroundFlatten','areaAspect','windowBars','windowOpen','wrap','rays','rayAperture','goboScale','goboStrength','rayDensity','rayLength','rayPhase','rayContact','rayParallel','rayAirStart','raySurface','rayAimX','rayAimY','rayNoise','rayVeil','rayPattern','rayFrequency','rayContrast','rayWidth','raySoft','goboX','goboY','goboAngle','goboSoft','_backlight'].forEach(k=>l[k]=lerp(prev[k]??0,next[k]??0));
      l.direction=(((prev.direction??next.direction)+(((next.direction-(prev.direction??next.direction)+540)%360)-180)*t)%360+360)%360;
      l.shadowDirection=(((prev.shadowDirection??next.shadowDirection)+(((next.shadowDirection-(prev.shadowDirection??next.shadowDirection)+540)%360)-180)*t)%360+360)%360;
      l.shadowGroundDirection=(((prev.shadowGroundDirection??next.shadowGroundDirection)+(((next.shadowGroundDirection-(prev.shadowGroundDirection??next.shadowGroundDirection)+540)%360)-180)*t)%360+360)%360;
      if(previous && prev.shadowProjection!==next.shadowProjection){l.shadowProjection=t<.5?prev.shadowProjection:next.shadowProjection;l._projectionFade=Math.abs(2*t-1);}
      const sa=rgb(prev.shadowColor||'#192131'),sb=rgb(next.shadowColor||'#192131');l.shadowColor='#'+sa.map((v,j)=>Math.round(lerp(v,sb[j])*255).toString(16).padStart(2,'0')).join('');
      const pa=rgb(prev.color),pb=rgb(next.color);l.color='#'+pa.map((v,j)=>Math.round(lerp(v,pb[j])*255).toString(16).padStart(2,'0')).join('');return l;
    });return n;
  }
  function sampleAnimation(c,elapsed) {
    const a=c.animation;if(!c.enabled || !a || a.mode==='off' || a.frames.length<2)return c;
    const time=Math.max(0,elapsed),closing=a.mode==='loop'?a.loopTransition||0:0;
    if(closing && time%(a.duration+closing)>=a.duration){
      const p=(time%(a.duration+closing)-a.duration)/closing,t=a.easing==='linear'?p:p*p*(3-2*p);
      const pose=interpolate(linearize({...c,...a.frames[a.frames.length-1],animation:undefined}),linearize({...c,...a.frames[0],animation:undefined}),t);
      pose.animation=c.animation;return pose;
    }
    const cycle=(closing?time%(a.duration+closing):time)/a.duration;
    const progress=a.mode==='once'?Math.min(1,cycle):a.mode==='pingpong'?1-Math.abs(1-cycle%2):cycle%1;
    if(progress===0)return {...c,...a.frames[0]};
    if(progress===1)return {...c,...a.frames[a.frames.length-1]};
    let index=a.frames.findIndex(frame=>frame.at>=progress);if(index<1)index=1;
    const from=a.frames[index-1],to=a.frames[index],p=clamp((progress-from.at)/(to.at-from.at),0,1,0),t=a.easing==='linear'?p:p*p*(3-2*p);
    // Only the two neighbouring poses enter interpolation; copying every
    // keyframe per lamp per tick wastes CPU and memory on larger rigs.
    const pose=interpolate(linearize({...c,...from,animation:undefined}),linearize({...c,...to,animation:undefined}),t);
    pose.animation=c.animation;return pose;
  }
  function advanceRig(rig,now) {
    if(rig.frozen)return;
    if(!rig.fade){if(rig.target.enabled)rig.current=sampleAnimation(rig.target,now-rig.motionStart);return;}
    const p=rig.fade.duration?Math.max(0,Math.min(1,(now-rig.fade.start)/rig.fade.duration)):1;
    rig.current=interpolate(rig.fade.from,rig.fade.to,p*p*(3-2*p));
    if(p>=1){rig.fade=null;rig.current=rig.target.enabled?sampleAnimation(rig.target,now-rig.motionStart):copy(rig.target);}
  }
  function rebuildAggregate() {
    const poses=Array.from(rigs.values(),r=>r.current);if(poses.length===aggregatePoses.length&&poses.every((c,i)=>c===aggregatePoses[i]))return;aggregatePoses=poses;
    const active=poses.map(renderStrength).filter(isActive);
    const quality=active.some(c=>c.quality==='high')?'high':active.some(c=>c.quality==='balanced')?'balanced':'low';
    const lights=active.flatMap(c=>c.lights.map(l=>({...l,targets:lightTargets(c,l),_rigId:c.id})));
    currentConfig={...copy(OFF),enabled:active.length>0,quality,lights,_rigs:active,
      _ambientTargets:unionTargets(active.map(ambientTargets)),targets:unionTargets(active.map(ambientTargets))};
  }
  function setRigTarget(config,duration,options) {
    options=options||{};const c=sanitize(config),id=c.id,canonical=JSON.stringify(c),now=performance.now();let rig=rigs.get(id);
    if(rig && rig.canonical===canonical && !options.restart && !options.historical && !(rig.frozen && options.resume) && !(duration===0 && (rig.fade || rig.frozen))) {
      if(rig.fade || isActive(rig.current))ensureRenderer();return rig.token;
    }
    if(!rig){rig={id,target:{...copy(OFF),id},current:linearize({...c,enabled:false}),fade:null,token:0,canonical:'',frozen:false};rigs.set(id,rig);}
    advanceRig(rig,now);
    const phase=c.enabled?c.enter:c.exit,time=duration===undefined?(phase.enabled?phase.duration:0):clamp(duration,0,600000,phase.duration);
    const from=linearize(rig.current),to=linearize(sampleAnimation(c,0));
    if(!c.enabled){to.targets=copy(from.targets);to._ambientTargets=copy(ambientTargets(from));}
    rig.target=c;rig.canonical=canonical;rig.frozen=false;rig.token=++transitionSequence;rig.motionStart=now+time;
    if(options.historical && c.animation.mode==='once')rig.motionStart=now-c.animation.duration;
    if(!time || !isActive(from) && !isActive(to)){rig.current=sampleAnimation(c,now-rig.motionStart);rig.fade=null;}else rig.fade={from,to,start:now,duration:time};
    rebuildAggregate();if(c.enabled || isActive(from))ensureRenderer();
    resources?.stage.requestLightingRender();return rig.token;
  }
  function setEffectiveEffects(duration,options) {
    const effective=new Map(nativeConfigs);for(const [id,c] of previewConfigs)effective.set(id,c);
    for(const [id,c] of effective)setRigTarget(c,duration,options);
    for(const [id,rig] of rigs)if(!effective.has(id) && rig.target.enabled)setRigTarget({...rig.target,enabled:false,lights:[]},duration,options);
    rebuildAggregate();if(resources && !currentConfig.enabled && ![...rigs.values()].some(r=>r.fade || r.target.enabled && r.target.animation?.mode!=='off'))releaseRenderer();
  }
  function setPreviewEffect(c,duration,options) {
    const oldId=previewConfigs.size?previewConfigs.keys().next().value:null;
    previewConfigs.clear();previewConfigs.set(c.id,c);focusId=c.id;
    if(oldId!==null && oldId!==c.id)setEffectiveEffects(duration);
    else setRigTarget(c,duration,{resume:true,...options});
  }
  function getTransitionToken(id){return rigs.get(effectId(id))?.token??null;}
  function settle(id,token) {
    const rig=rigs.get(effectId(id));if(!rig || token!==undefined && token!==null && token!==rig.token)return false;
    rig.fade=null;rig.frozen=false;
    const animation=rig.target.animation;
    if(animation?.mode==='once')rig.motionStart=performance.now()-animation.duration;
    else rig.motionStart=Math.min(rig.motionStart,performance.now());
    rig.current=rig.target.enabled?sampleAnimation(rig.target,performance.now()-rig.motionStart):copy(rig.target);rebuildAggregate();
    if(currentConfig.enabled)ensureRenderer();else if(![...rigs.values()].some(r=>r.fade))releaseRenderer();resources?.stage.requestLightingRender();emitStatus();return true;
  }
  function freeze(id,token) {
    const rig=rigs.get(effectId(id));if(!rig || token!==undefined && token!==null && token!==rig.token)return false;
    advanceRig(rig,performance.now());rig.fade=null;rig.frozen=true;rebuildAggregate();resources?.stage.requestLightingRender();emitStatus();return true;
  }
  function filterUniforms() {
    return {uBeam0:new Float32Array(BATCH_LIGHTS*4),uBeam1:new Float32Array(BATCH_LIGHTS*4),uBeam2:new Float32Array(BATCH_LIGHTS*4),uBeam3:new Float32Array(BATCH_LIGHTS*4),uBeam4:new Float32Array(BATCH_LIGHTS*4),uGoboTransform:new Float32Array(BATCH_LIGHTS*4),uGoboAtlas:null,uStageSize:new Float32Array([1,1]),uWorldToStage:new Float32Array([1,0,0,0,1,0,0,0,1]),
      uStageToWorld:new Float32Array([1,0,0,0,1,0,0,0,1]),uLightPos:new Float32Array(BATCH_LIGHTS*2),
      uLightColor:new Float32Array(BATCH_LIGHTS*3),uLightData:new Float32Array(BATCH_LIGHTS*4),
      uLightShape:new Float32Array(BATCH_LIGHTS*4),uChamfer:new Float32Array(BATCH_LIGHTS*4),uLightKind:new Float32Array(BATCH_LIGHTS*4),uLightPattern:new Float32Array(BATCH_LIGHTS*2),uCanopy:resources?.canopyTexture??null,
      uShadowControl:new Float32Array(BATCH_LIGHTS*4),uShadowColor:new Float32Array(BATCH_LIGHTS*3),uGroundAnchor:new Float32Array(2),uGroundSourceAnchor:new Float32Array(2),uLightMask:new Float32Array(BATCH_LIGHTS).fill(-1),uReceiverKind:0,uAmbient:1,uTemperature:0,
      uGroundWidth:1,uGroundContact:null,uGroundContactMotion:new Float32Array(4),uLinearEnergy:0,uClippedEdges:new Float32Array(4),uOcclusion:null,uRayTexture:null,uRayEnabled:0,uRaySamples:512,uRimPixel:2,uSoftSamples:17,uHaloSamples:17,uFirstPass:1,uLastPass:1,uBaseSampler:null};
  }
  function energyFlagsFilter(filter) {
    const u=filter.uniforms;
    const flags=u.uEnergyFlags=new Float32Array([u.uFirstPass??1,u.uLastPass??1,u.uLinearEnergy??0]);
    // All existing assignment paths (including Object.assign and batch loads)
    // update the packed storage immediately, before Pixi uploads uniforms.
    ['uFirstPass','uLastPass','uLinearEnergy'].forEach((key,index)=>Object.defineProperty(u,key,{
      enumerable:true,configurable:true,get(){return flags[index];},set(value){flags[index]=value;}
    }));
    return filter;
  }
  function loadUniforms(filter,values) {
    const u=filter.uniforms;for(const key of Object.keys(values)){
      if(values[key] instanceof Float32Array && u[key] instanceof Float32Array)u[key].set(values[key]);else u[key]=values[key];
    }
  }
  const energySupport=new WeakMap();
  function energyType(P,renderer) {
    const gl=renderer?.gl;if(!gl || !P.TYPES?.HALF_FLOAT)return null;
    const uid=renderer.CONTEXT_UID,cached=energySupport.get(renderer);if(cached && cached.uid===uid)return cached.type;
    const webgl2=renderer.context?.webGLVersion===2;
    let type=(webgl2?gl.getExtension('EXT_color_buffer_float'):gl.getExtension('OES_texture_half_float') && gl.getExtension('EXT_color_buffer_half_float') && gl.getExtension('OES_texture_half_float_linear'))?P.TYPES.HALF_FLOAT:null;
    if(type){
      const system=renderer.renderTexture,current=system.current,source=system.sourceFrame.clone(),destination=system.destinationFrame.clone(),transform=renderer.projection.transform;
      let probe;try{probe=P.RenderTexture.create({width:2,height:2,type,scaleMode:P.SCALE_MODES.LINEAR});system.bind(probe);if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)type=null;}catch(_){type=null;}
      finally{system.bind(current,source,destination);renderer.projection.transform=transform;probe?.destroy(true);}
    }
    energySupport.set(renderer,{uid,type});return type;
  }
  function energyTexture(filter,P,input,resolution,slot) {
    const list=filter._energyRay?(filter._energyTextures||(filter._energyTextures=[])):(resources.energyTextures||(resources.energyTextures=[]));filter._energyTextures=list;let texture=list[slot];
    if(texture && (texture._energyWidth!==input.width || texture._energyHeight!==input.height || texture._energyResolution!==resolution)){texture.destroy(true);texture=null;}
    if(!texture)texture=list[slot]=P.RenderTexture.create({width:input.width,height:input.height,resolution,type:resources.energyType??P.TYPES?.UNSIGNED_BYTE,scaleMode:P.SCALE_MODES.LINEAR});
    texture._energyWidth=input.width;texture._energyHeight=input.height;texture._energyResolution=resolution;texture.filterFrame=input.filterFrame;return texture;
  }
  function clippedEdges(manager) {
    const state=manager.activeState,frame=state?.sourceFrame,clip=state?.bindingSourceFrame,target=state?.target;
    if(!frame || !clip || !target)return new Float32Array(4);
    let x=clip.x,y=clip.y,right=x+clip.width,bottom=y+clip.height;
    if(state.transform){const points=[{x,y},{x:right,y},{x,y:bottom},{x:right,y:bottom}].map(p=>state.transform.applyInverse(p));x=Math.min(...points.map(p=>p.x));y=Math.min(...points.map(p=>p.y));right=Math.max(...points.map(p=>p.x));bottom=Math.max(...points.map(p=>p.y));}
    const bounds=resources?.figureFrames?.has(target)?target.getBounds(true):(target.filterArea||target.getBounds(true)),epsilon=1/Math.max(.01,state.resolution||1);
    return new Float32Array([bounds.x<x && frame.x<=x+epsilon?1:0,bounds.y<y && frame.y<=y+epsilon?1:0,
      bounds.x+bounds.width>right && frame.x+frame.width>=right-epsilon?1:0,bounds.y+bounds.height>bottom && frame.y+frame.height>=bottom-epsilon?1:0]);
  }
  function portraitFieldRadius(state){
    // Shape light is a property of the portrait. Use its affine scale, not
    // motion-dependent bounds or the full-screen filter capture dimensions.
    // World scale includes camera/root scaling; determinant ignores translation,
    // rotation and mirroring, and gives a continuous area scale under shear.
    const m=state?.target?.worldTransform;
    const root=resources.app.stage.worldTransform;
    const area=m?Math.abs(m.a*m.d-m.b*m.c):NaN;
    const scale=Number.isFinite(area)?Math.sqrt(area):2*Math.hypot(root.a,root.b);
    return Math.max(.75,stageWidth/1280*10*scale);
  }
  // Low-frequency coverage only: the original artwork never enters this blur.
  const sculptFieldShader=`precision highp float;varying vec2 vTextureCoord;
    uniform sampler2D uSampler;uniform vec4 inputClamp;uniform vec2 uBlurStep;
    uniform float uBlurPacked;uniform float uDownsample;
    float a(vec2 uv){
      vec4 sampleValue=texture2D(uSampler,clamp(uv,inputClamp.xy,inputClamp.zw));
      return uBlurPacked>.5?sampleValue.r+sampleValue.g/255.0:sampleValue.a;
    }
    void main(){
      if(uDownsample>.5){
        float coverage=0.0;
        // Integrate the footprint before the wide Gaussian. Sparse samples
        // directly on full-resolution fingers create false bright islands.
        for(int y=0;y<4;y++)for(int x=0;x<4;x++)coverage+=a(vTextureCoord+(vec2(float(x),float(y))-1.5)*uBlurStep);
        float encodedCoverage=clamp(coverage/16.0,0.0,1.0)*255.0,whole=floor(encodedCoverage);
        gl_FragColor=vec4(whole/255.0,encodedCoverage-whole,0.0,1.0);return;
      }
      // Bilinear five-fetch Gaussian, with the same low-frequency support and
      // RG16 coverage encoding. Only the inferred shape is filtered.
      float v=a(vTextureCoord)*.227027027;
      v+=(a(vTextureCoord+uBlurStep*1.384615385)+a(vTextureCoord-uBlurStep*1.384615385))*.316216216;
      v+=(a(vTextureCoord+uBlurStep*3.230769231)+a(vTextureCoord-uBlurStep*3.230769231))*.070270270;

      float scaled=clamp(v,0.0,1.0)*255.0,high=floor(scaled);
      gl_FragColor=vec4(high/255.0,scaled-high,0.0,1.0);}`;
  const sculptBlendShader=`precision highp float;varying vec2 vTextureCoord;
    uniform sampler2D uSampler;uniform sampler2D uCoarseField;uniform vec4 inputClamp;uniform float uLodBlend;
    float unpackCoverage(vec4 value){return value.r+value.g/255.0;}
    void main(){
      vec2 uv=clamp(vTextureCoord,inputClamp.xy,inputClamp.zw);
      float fine=unpackCoverage(texture2D(uSampler,uv)),coarse=unpackCoverage(texture2D(uCoarseField,uv));
      float value=clamp(mix(fine,coarse,uLodBlend),0.0,1.0)*255.0,whole=floor(value);
      gl_FragColor=vec4(whole/255.0,value-whole,0.0,1.0);}`;
  function clearSculptCache(r){
    for(const entry of r.sculptTextureCache||[])for(const texture of entry.textures)texture.destroy(true);
    r.sculptTextureCache=null;
  }
  function sculptTexturePair(P,input,resolution){
    const cache=resources.sculptTextureCache||(resources.sculptTextureCache=[]),limit=16*1024*1024;
    let index=cache.findIndex(entry=>entry.width===input.width && entry.height===input.height && entry.resolution===resolution),entry;
    if(index>=0){entry=cache.splice(index,1)[0];cache.push(entry);}
    else{
      // Pixi rounds real texture dimensions. Keep requested dimensions as the
      // cache key so a fractional/odd input does not invalidate its own target.
      const bytes=Math.round(input.width*resolution)*Math.round(input.height*resolution)*8;
      if(bytes>limit)throw new Error('Sculpt field pair exceeds cache budget');
      let used=cache.reduce((sum,item)=>sum+item.bytes,0);
      while(cache.length && (cache.length>=8 || used+bytes>limit)){
        const oldest=cache.shift();used-=oldest.bytes;for(const texture of oldest.textures)texture.destroy(true);
      }
      const textures=[];
      try{for(let slot=0;slot<2;slot++)textures.push(P.RenderTexture.create({width:input.width,height:input.height,resolution,type:P.TYPES.UNSIGNED_BYTE,scaleMode:P.SCALE_MODES.LINEAR}));}
      catch(error){for(const texture of textures)texture.destroy(true);throw error;}
      entry={width:input.width,height:input.height,resolution,bytes,textures};cache.push(entry);
    }
    for(const texture of entry.textures)texture.filterFrame=input.filterFrame;
    return entry.textures;
  }
  // Let the compiler discard inactive branches. Keep all authored taps.
  function directLight(shader){return shader.replaceAll('uBeam0[i].x','0.0').replaceAll('uChamfer[i].x','0.0').replaceAll('LIGHT_PATTERN(i)','vec2(0.,1.)');}
  function sunRays(){return rayShader.replace('if(uBeam0[i].x>.5){','if(true){').replace('bool sun=mode<1.5 || (mode>2.5 && mode<3.5);','bool sun=true;').replaceAll('mode>4.5&&mode<5.5','false');}
  function beamRays(){return rayShader.replace('if(uBeam0[i].x>.5){','if(true){').replace('z=t*b0.z;','z=t*b0.z;if(z<=b1.z)continue;').replace('vec2 delta=(sampleP-emitter)','if(transmit<=0.)continue;vec2 delta=(sampleP-emitter)');}
  function createLightFilter(P,shader,kind,fast=resources?.fast) {
    const filter=energyFlagsFilter(new P.Filter(undefined,shader,{...filterUniforms(),uReceiverKind:kind}));filter._batches=[];filter._energyRay=kind===2;
    if(fast){
      filter._full=filter.program;
      filter._direct=P.Program.from(P.Filter.defaultVertexSrc,directLight(shader));
      if(kind===2){
        filter._sun=P.Program.from(P.Filter.defaultVertexSrc,sunRays());
        filter._beam=P.Program.from(P.Filter.defaultVertexSrc,beamRays());
      }
    }
    const destroy=filter.destroy;filter.destroy=function(){this._sculptBlur?.destroy();this._sculptBlur=null;this._sculptBlend?.destroy();this._sculptBlend=null;if(this._scatter){this._scatter.seed.destroy();this._scatter.blur.destroy();this._scatter.composite.destroy();this._scatter=null;}if(this._energyRay)for(const texture of this._energyTextures||[])texture?.destroy(true);this._energyTextures=null;destroy.call(this);};
    filter.apply=function(manager,input,output,clearMode) {
      const batches=this._batches.length?this._batches:[filterUniforms()],pool=[];let previous=input;
      const density=kind===1 && resources.fast?Math.min(1,input.resolution):1;
      const originalBlend=this.state?.blend,edges=kind===1?clippedEdges(manager):null,linear=resources.energyType?1:0;
      // Quality scales the emitted light buffers; keep the artwork capture on
      // its native grid even in the editor's half-density lighting mode.
      let energyResolution=this.resolution*(kind===1?resources.rtPresentationScale:1)*.5;while(input.width*input.height*8*6*energyResolution*energyResolution>32*1024*1024)energyResolution*=.5;
      const borrow=slot=>energyTexture(this,P,input,energyResolution,slot);
      let scatterEnergy=0;let spread=Math.max(6,stageWidth/1280*18);
      if(kind===1)for(const u of batches)for(let i=0;i<8;i++)if(Math.abs(u.uLightData[i*4])>0 && u.uLightShape[i*4+1]>0){scatterEnergy+=Math.abs(u.uLightData[i*4])*u.uLightShape[i*4+1]*(Math.abs(u.uLightShape[i*4+2])+.48);}
      // Live2D canvas bounds include wide transparent margins. Height limits that footprint.
      // Separate renderer scaling so preview and native export keep the same optical widths.
      let wrapScale=1,wrapGain=1;
      if(scatterEnergy>0.0001){
        const root=resources.app.stage.worldTransform;
        // Filter coordinates already account for transparent model margins.
        // Applying a second portrait-width factor made the seed subpixel-sized.
        wrapScale=Math.max(.0001,Math.hypot(root.a,root.b));
      }
      spread=Math.max(1,spread*wrapScale);
      // Only the soft emission seed uses the smaller preview grid here.
      let seedResolution=this.resolution*(density<.75?.375:.5);
      if(scatterEnergy>0.0001){
        const seedSlots=batches.length>1?2:1,pixels=input.width*input.height;
        // Keep normal portrait emission on its native grid. Large stages or
        // many-light batches can reduce only emission buffers, with a bounded
        // 64 MiB shared budget; artwork and the covered rim remain native.
        while(pixels*8*(seedSlots*seedResolution*seedResolution+4*energyResolution*energyResolution)>64*1024*1024){
          if(energyResolution>seedResolution*.125)energyResolution*=.5;else seedResolution*=.5;
        }
      }
      let lit=output;
      try {
        if(kind===1){
          const eyes=this.uniforms.uPortraitEyes??=new Float32Array(4);eyes[3]=0;
          if(this._portrait)portraitEyes(manager.activeState.target,eyes);
          if(!this._sculptBlur){this._sculptBlur=new P.Filter(undefined,sculptFieldShader,{uBlurStep:new Float32Array(2),uBlurPacked:0,uDownsample:0});this._sculptBlur.state.blend=false;}
          const radius=portraitFieldRadius(manager.activeState),blur=this._sculptBlur;
          let scale=.25,source=input,packed=0;
          while(input.width*input.height*8*scale*scale>8*1024*1024)scale*=.5;
          const baseScale=scale,lod=Math.max(0,Math.min(6,Math.log2(Math.max(1,radius*baseScale/2.5))));
          const fineLevel=Math.floor(lod),blend=lod-fineLevel,coarseLevel=fineLevel+(blend>0?1:0);
          let finePair,coarsePair,basePair;
          // Coverage-only pyramid. Each level is box integrated before it is
          // minified; the final Gaussian spans only a few field texels.
          for(let level=0;level<=coarseLevel;level++){
            const pair=sculptTexturePair(P,input,scale);if(level===0)basePair=pair;
            const strideX=1/(input.width*scale*4),strideY=1/(input.height*scale*4);
            blur.uniforms.uBlurPacked=packed;blur.uniforms.uDownsample=1;blur.uniforms.uBlurStep.set([strideX,strideY]);
            manager.applyFilter(blur,source,pair[0],1);source=pair[0];packed=1;
            if(level===fineLevel)finePair=pair;if(level===coarseLevel)coarsePair=pair;
            scale*=.5;
          }
          blur.uniforms.uDownsample=0;blur.uniforms.uBlurPacked=1;
          for(const pair of finePair===coarsePair?[finePair]:[finePair,coarsePair]){
            blur.uniforms.uBlurStep.set([radius*.54/input.width,0]);manager.applyFilter(blur,pair[0],pair[1],1);
            blur.uniforms.uBlurStep.set([0,radius*.54/input.height]);manager.applyFilter(blur,pair[1],pair[0],1);
          }
          // Interpolate both physical blur footprints, then present them on one
          // fixed field grid. Camera zoom must not switch its shape abruptly.
          if(!this._sculptBlend){this._sculptBlend=new P.Filter(undefined,sculptBlendShader,{uCoarseField:P.Texture.EMPTY,uLodBlend:0});this._sculptBlend.state.blend=false;}
          this._sculptBlend.uniforms.uCoarseField=coarsePair[0];this._sculptBlend.uniforms.uLodBlend=blend;
          manager.applyFilter(this._sculptBlend,finePair[0],basePair[1],1);
          this.uniforms.uSculptField=basePair[1];const step=this.uniforms.uSculptStep||(this.uniforms.uSculptStep=new Float32Array(2));step[0]=radius*.65/input.width;step[1]=radius*.65/input.height;
        }
        if(scatterEnergy>0.0001){lit=manager.getFilterTexture(input,this.resolution*density);pool.push(lit);}
        for(let i=0;i<batches.length;i++) {
          loadUniforms(this,batches[i]);if(edges)this.uniforms.uClippedEdges.set(edges);this.uniforms.uLinearEnergy=kind===2?linear:0;this.uniforms.uBaseSampler=input;this.uniforms.uFirstPass=i===0?1:0;this.uniforms.uLastPass=i===batches.length-1?1:0;
          const final=i===batches.length-1;
          if(this.state)this.state.blend=final?originalBlend:false;
          let destination=lit;
          if(!final){const slot=2+i%2;if(kind===2 && linear)destination=energyTexture(this,P,input,this.resolution,slot);else{if(!pool[slot])pool[slot]=manager.getFilterTexture(input,this.resolution);destination=pool[slot];}}
          manager.applyFilter(this,previous,destination,final&&lit===output?clearMode:(P.CLEAR_MODES?.CLEAR??1));previous=destination;
        }
        if(lit!==output){
          if(!this._scatter){const seed=energyFlagsFilter(new P.Filter(undefined,scatterSeedShader,{...filterUniforms(),uWrapGain:1})),blur=energyFlagsFilter(new P.Filter(undefined,scatterBlurShader,{uBlurStep:new Float32Array(2)}));seed.padding=0;seed.state.blend=false;blur.state.blend=false;this._scatter={seed,blur,composite:energyFlagsFilter(new P.Filter(undefined,scatterCompositeShader,{uSeed:P.Texture.EMPTY,uNear:P.Texture.EMPTY,uMiddle:P.Texture.EMPTY,uFar:P.Texture.EMPTY}))};}
          const fx=this._scatter,seedA=energyTexture(this,P,input,seedResolution,0);
          const seedB=batches.length>1?energyTexture(this,P,input,seedResolution,1):null;
          fx.seed.resolution=this.resolution;fx.blur.resolution=this.resolution;
          let seedTexture=input;
          for(let i=0;i<batches.length;i++){loadUniforms(fx.seed,batches[i]);fx.seed.uniforms.uLinearEnergy=linear;fx.seed.uniforms.uClippedEdges.set(edges);fx.seed.uniforms.uRimPixel*=wrapScale;fx.seed.uniforms.uWrapGain=wrapGain;fx.seed.uniforms.uShapeField=this.uniforms.uSculptField;fx.seed.uniforms.uBaseSampler=input;fx.seed.uniforms.uFirstPass=i===0?1:0;const next=i%2?seedB:seedA;manager.applyFilter(fx.seed,seedTexture,next,1);seedTexture=next;}
          const softened=[],scratch=borrow(2);let prior=seedTexture;fx.blur.uniforms.uLinearEnergy=linear;
          for(const radius of [0.16,0.70]){
            const texture=borrow(3+softened.length);
            fx.blur.uniforms.uBlurStep.set([spread*radius/input.width,0]);manager.applyFilter(fx.blur,prior,scratch,1);
            fx.blur.uniforms.uBlurStep.set([0,spread*radius/input.height]);manager.applyFilter(fx.blur,scratch,texture,1);
            softened.push(texture);prior=texture;
          }
          Object.assign(fx.composite.uniforms,{uLinearEnergy:linear,uFirstPass:1,uLastPass:1,uSeed:seedTexture,uNear:softened[0],uMiddle:softened[1],uFar:softened[1]});
          fx.composite.resolution=this.resolution*density;manager.applyFilter(fx.composite,lit,output,clearMode);
        }
      } finally {
        if(kind===1){this.uniforms.uSculptField=P.Texture.EMPTY;if(this._sculptBlend)this._sculptBlend.uniforms.uCoarseField=P.Texture.EMPTY;}
        
        if(this._scatter){this._scatter.seed.uniforms.uBaseSampler=P.Texture.EMPTY;this._scatter.seed.uniforms.uShapeField=P.Texture.EMPTY;for(const key of ['uSeed','uNear','uMiddle','uFar'])this._scatter.composite.uniforms[key]=P.Texture.EMPTY;}
        for(const texture of pool)if(texture)manager.returnFilterTexture(texture);
        if(this.state)this.state.blend=originalBlend;if(batches[0])loadUniforms(this,batches[0]);this.uniforms.uBaseSampler=P.Texture.EMPTY;
      }
    };return filter;
  }
  function addFilter(container,filter,before) {
    if(!container || container.destroyed)return;const filters=container.filters||[],index=filters.indexOf(filter),boundary=filters.indexOf(before);
    if(before && boundary>=0 && (index<0 || index>boundary)){const next=filters.filter(f=>f!==filter);next.splice(next.indexOf(before),0,filter);container.filters=next;}
    else if(index<0)container.filters=filters.concat(filter);
  }
  function removeFilter(container,filter) {
    if(!container || container.destroyed)return;const filters=container.filters||[];
    if(filters.includes(filter)){const remaining=filters.filter(f=>f!==filter);container.filters=remaining.length?remaining:null;}
  }
  let pendingStart=null;
  function ensureRenderer() {
    if(destroyed || contextLost || !presentationActive || resources)return;
    const stage=engine.gameplay.pixiStage,P=PIXI;
    if(!stage?.currentApp || !stage.mainStageContainer || stage.mainStageContainer.destroyed){
      if(!pendingStart)pendingStart=setTimeout(()=>{pendingStart=null;if([...rigs.values()].some(r=>r.fade || isActive(r.current)))ensureRenderer();},100);return;
    }
    try {
      const app=stage.currentApp,fast=isEditorPreviewContext() && app.renderer.context?.webGLVersion===2,bg=createLightFilter(P,backgroundShader,0,fast),layer=new P.Container();layer.name='hermes-lighting-shadow';layer.zIndex=1.65;
      stage.mainStageContainer.addChild(layer);
      resources={P,stage,app,bg,layer,fast,rt:null,rtQuality:'',rtResolution:0,maskGroups:new Map(),lightMaskSlots:[],shadowBatches:[],
        figureFilters:new Map(),figureTargets:new Map(),figureFrames:new Map(),nativeAA:new Map(),view:app.view,captureFPS:0,captureBudget:4,onLost:null,onRestored:null,
      };
      syncPreviewPerformance();
      bg.padding=2;resizeResources(true);if(resources.fast)cacheBackdrop(resources);
      resources.onLost=e=>{e.preventDefault();contextLost=true;syncPreviewPerformance();emitStatus();};
      resources.onRestored=()=>{contextLost=false;releaseRenderer();if([...rigs.values()].some(r=>r.fade || isActive(r.current)))ensureRenderer();emitStatus();};
      app.view.addEventListener('webglcontextlost',resources.onLost);app.view.addEventListener('webglcontextrestored',resources.onRestored);
      stage.requestLightingRender();emitStatus();
    } catch(e){lastError=e.message || String(e);releaseRenderer();console.warn('[Hermes Lighting]',e);emitStatus();}
  }
  function selectedFigures(targets) {
    const all=(resources.stage.figureObjects||[]).filter(o=>o.pixiContainer && !o.pixiContainer.destroyed);
    return targets.figures==='all'?all:all.filter(o=>targets.figures.includes(o.key)||targets.figures.includes(receiverKey(o.key)));
  }
  function isEmptyGroundCaster(figures,ownedFilters) {
    const r=resources,P=r?.P,root=r?.stage.figureContainer,actor=figures.length===1?figures[0].pixiContainer:null;
    const Alpha=P?.filters?.AlphaFilter,alpha=actor?.alphaFilter;
    if(P?.VERSION!=='6.5.10' || !Alpha || !P.Container || !P.Filter || !root || !actor || actor.mask || root.mask ||
      Object.getPrototypeOf(root)!==P.Container.prototype || !(actor instanceof P.Container) ||
      (root.filters||[]).some(filter=>filter.enabled) || !root.children?.includes(actor))return false;
    // A capture renders the figure root, including any unregistered children.
    // Only the native draw path and fully managed siblings prove it is empty.
    const managed=new Set((r.stage.figureObjects||[]).map(figure=>figure.pixiContainer));
    if(root.children.some(child=>!managed.has(child)))return false;
    for(const object of [root,actor])for(const method of ['render','renderAdvanced','_render','_renderWithCulling'])
      if(object[method]!==P.Container.prototype[method])return false;
    if(!alpha || Object.getPrototypeOf(alpha)!==Alpha.prototype || alpha.enabled!==true || alpha.alpha!==0 || alpha.uniforms?.uAlpha!==0 ||
      alpha.blendMode!==P.BLEND_MODES?.NORMAL || alpha.apply!==P.Filter.prototype.apply ||
      Function.prototype.toString.call(alpha.apply)!=='function(r,n,i,o,a){r.applyFilter(this,n,i,o)}')return false;
    const fragment=String(alpha.program?.fragmentSrc||'').replace(/^#define SHADER_NAME[^\n]*(?:\n|$)/gm,'')
      .replace(/^precision (?:lowp|mediump|highp) float;\r?\n/gm,'').replace(/\s+/g,'');
    if(fragment!=='varyingvec2vTextureCoord;uniformsampler2DuSampler;uniformfloatuAlpha;voidmain(void){gl_FragColor=texture2D(uSampler,vTextureCoord)*uAlpha;}')return false;
    // Capture removes our lighting filters. Any other enabled filter is a
    // conservative fallback, including extensions that generate alpha later.
    const filters=(actor.filters||[]).filter(filter=>filter.enabled && !ownedFilters.has(filter));
    return filters.length===1 && filters[0]===alpha;
  }
  function resizeResources(force) {
    const r=resources;if(!r)return;r.receiverKeys=new Map((r.stage.figureObjects||[]).filter(o=>o.lightingReceiverKey!==undefined).map(o=>[o.key,o.lightingReceiverKey]));
    if(currentConfig.lights.some(l=>l.enabled && l.gobo==='foliage' && l.goboStrength>0)){
      if(!r.canopyTexture)r.canopyTexture=createCanopyTexture(r.P);
    }else if(r.canopyTexture){r.canopyTexture.destroy(true);r.canopyTexture=null;}
    if(currentConfig.lights.some(l=>l.enabled && ['canopyFine','bamboo','windowFine','blindsFine','cloud'].includes(l.gobo) && l.goboStrength>0)){if(!r.goboAtlas)r.goboAtlas=createGoboAtlas(r.P);}else if(r.goboAtlas){r.goboAtlas.destroy(true);r.goboAtlas=null;}
    const w=r.stage.stageWidth || r.app.renderer.width,h=r.stage.stageHeight || r.app.renderer.height,q=previewLightingQuality(currentConfig.quality),needed=new Map();
    r.lightMaskSlots=Array(currentConfig.lights.length).fill(-1);
    currentConfig.lights.forEach((l,i)=>{
      const targets=projectionTargets(currentConfig,l);
      if(!l.enabled || l.type==='ambient' || l.shadowMode==='off' || l.shadow<=0 || (l._backlight??(l.backlight || l.z<0?1:0))>=0.999 || projectionWeight(currentConfig,l)<=0)return;
      const figures=selectedFigures(targets);if(!figures.length)return;
      // A wall can share a combined silhouette. Floor projections need one
      // contact point per actor, so never flatten a multi-actor mask as a whole.
      const selections=l.shadowProjection==='ground'?figures.map(o=>({ids:[o.key],ground:true})):[{ids:figures.map(o=>o.key).sort(),ground:false}];
      for(const selection of selections){
        const {ids,ground}=selection,key=JSON.stringify(ground?['ground',...ids]:ids);
        if(!needed.has(key))needed.set(key,{targets:{figures:ids,background:true,shadowOnBackground:true},ground,slot:needed.size,indices:[]});
        const group=needed.get(key);group.indices.push(i);if(r.lightMaskSlots[i]<0)r.lightMaskSlots[i]=group.slot;
      }
    });
    // Light shafts use the visible cast, including lamps with no wall/floor shadow.
    // Reuse an identical wall mask; otherwise one extra full-stage mask is enough.
    r.rayMaskKey=null;r.rayMaskKeys=new Map();
    r.rayActive=currentConfig.lights.some(l=>l.enabled && l.type!=='ambient' && l.rays>0.0001 && l.intensity>0.0001 && rayWeight(currentConfig,l)>0.0001);
    if(r.rayActive){
      for(const depth of new Set([1.8,...currentConfig.lights.filter(l=>l.enabled&&l.rays>0&&l.intensity>0).map(l=>l.rayZIndex??1.8)])){
        const ids=selectedFigures({figures:'all'}).filter(o=>depth===1.8 || (r.stage.figureContainer?.zIndex??2)>depth).map(o=>o.key).sort();
        const key=ids.length?JSON.stringify(ids):null;r.rayMaskKeys.set(depth,key);if(depth===1.8)r.rayMaskKey=key;
        if(key&&!needed.has(key))needed.set(key,{targets:{figures:ids,background:true,shadowOnBackground:false},ground:false,slot:needed.size,indices:[]});
      }
    }
    // Keep aggregate silhouette storage bounded as more independent feet are
    // introduced. A fixed .2 resolution floor made 100 actors allocate 100
    // full-stage textures. Lower-resolution masks retain every selected caster
    // instead of silently dropping actors or changing their floor projection.
    const visibleScale=presentationScale(w,h);
    // Budget intermediate pixels from the actual editor viewport. Fullscreen,
    // authored exports and the explicit reduced-quality modes keep their grids.
    const preview=r.fast && visibleScale===1 && !document.fullscreenElement && !window.parent.document.fullscreenElement;
    const density=preview?Math.min(1,Math.max(.5,Math.ceil(16*window.devicePixelRatio*Math.min(window.innerWidth/w,window.innerHeight/h))/16)):1;
    const scale=Math.max(1,Math.sqrt(needed.size/4)),baseResolution=(q==='high'?(r.rayActive?1.25:.75):q==='balanced'?.5:.35)*visibleScale/scale;
    const pixelBudget=8*1024*1024,budgetResolution=Math.sqrt(pixelBudget/Math.max(1,w*h*needed.size));
    const resolution=Math.max(1/Math.max(w,h),Math.min(baseResolution,budgetResolution,density<1?density:Infinity));
    const reset=density!==r.density || force || w!==stageWidth || h!==stageHeight || r.rtQuality!==q || Math.abs(r.rtResolution-resolution)>.001;
    r.density=density;stageWidth=w;stageHeight=h;r.rtQuality=q;r.rtResolution=resolution;r.rtPresentationScale=visibleScale;r.captureBudget=q==='high'?4:q==='balanced'?2:1;
    const baseFPS=q==='high'?60:q==='balanced'?30:20;r.captureFPS=Math.min(baseFPS,60*r.captureBudget/Math.max(1,needed.size));
    if(reset){for(const texture of r.energyTextures||[])texture?.destroy(true);r.energyTextures=null;clearSculptCache(r);
      for(const g of r.maskGroups.values()){g.rt.destroy(true);destroyGroundContact(g);}r.maskGroups.clear();destroyGroundReducer(r);}
    for(const [key,g] of r.maskGroups)if(!needed.has(key)){g.rt.destroy(true);destroyGroundContact(g);r.maskGroups.delete(key);}
    for(const [key,selection] of needed) {
      let g=r.maskGroups.get(key);
      if(!g){g={rt:r.P.RenderTexture.create({width:w,height:h,resolution,multisample:q==='high'?2:0,scaleMode:r.P.SCALE_MODES.LINEAR}),lastCapture:0,targets:copy(selection.targets),figures:[]};r.maskGroups.set(key,g);}
      g.slot=selection.slot;g.indices=selection.indices;g.ground=selection.ground;
    }
    if(![...r.maskGroups.values()].some(g=>g.ground))destroyGroundReducer(r);
    r.rt=[...r.maskGroups.values()][0]?.rt || null;
    const batches=[];
    for(const [key,g] of r.maskGroups)for(let offset=0;offset<g.indices.length;offset+=BATCH_LIGHTS)batches.push({key,group:g,indices:g.indices.slice(offset,offset+BATCH_LIGHTS)});
    while(r.shadowBatches.length>batches.length){const old=r.shadowBatches.pop();r.layer.removeChild(old.plane);old.plane.destroy({texture:false,baseTexture:false});old.filter.destroy();}
    for(let i=0;i<batches.length;i++) {
      let batch=r.shadowBatches[i];
      if(!batch){const filter=new r.P.Filter(r.fast?shadowVertex:undefined,shadowShader,{...filterUniforms(),uSilhouette:r.P.Texture.EMPTY}),plane=new r.P.Sprite(r.P.Texture.WHITE);
        plane.name='hermes-lighting-shadow-plane';if(r.fast)plane._render=()=>{};filter.blendMode=r.P.BLEND_MODES?.MULTIPLY??2;plane.filters=[filter];r.layer.addChild(plane);batch={filter,plane};r.shadowBatches.push(batch);filter.padding=0;}
      Object.assign(batch,batches[i]);batch.filter.uniforms.uSilhouette=batch.group.rt;batch.filter.uniforms.uLightMask.fill(-1);
      batch.indices.forEach((index,slot)=>batch.filter.uniforms.uLightMask[slot]=r.lightMaskSlots[index]);
      batch.plane.width=w;batch.plane.height=h;batch.filter.resolution=(q==='high'?1:q==='balanced'?.75:.5)*visibleScale*density;
    }
    r.energyType=energyType(r.P,r.app.renderer);
    if(r.rayActive){
      if(!r.rayFilter){r.rayFrame=new Float32Array([0,0,w,h]);r.rayFilter=createLightFilter(r.P,rayShader,2);r.rayFilter.padding=0;r.rayPlane=new r.P.Sprite(r.P.Texture.WHITE);r.rayPlane.filters=[r.rayFilter];r.rayComposite=energyFlagsFilter(new r.P.Filter(undefined,rayCompositeShader,{...filterUniforms(),uRayFrame:r.rayFrame,uLinearEnergy:r.energyType?1:0}));r.rayComposite.padding=0;r.rayComposite.blendMode=r.P.BLEND_MODES?.SCREEN??3;r.rayDisplay=new r.P.Sprite(r.P.Texture.WHITE);r.rayDisplay.name='hermes-lighting-atmosphere';r.rayDisplay.zIndex=1.8;r.rayDisplay.filters=[r.rayComposite];r.stage.mainStageContainer.addChild(r.rayDisplay);}
      if(reset || !r.rayTexture){r.rayTexture?.destroy(true);r.rayTexture=r.P.RenderTexture.create({width:w,height:h,resolution:(q==='high'?.5:q==='balanced'?.35:.25)*visibleScale*density,...(r.energyType?{type:r.energyType}:{}),scaleMode:r.P.SCALE_MODES.LINEAR});}
      r.rayPlane.width=w;r.rayPlane.height=h;r.rayFilter.resolution=r.rayTexture.baseTexture.resolution;
    }else if(r.rayFilter){r.rayTexture.destroy(true);r.rayPlane.destroy({texture:false,baseTexture:false});r.rayFilter.destroy();r.rayDisplay.parent?.removeChild(r.rayDisplay);r.rayDisplay.destroy({texture:false,baseTexture:false});r.rayComposite.destroy();r.rayComposite=null;r.rayTexture=null;r.rayPlane=null;r.rayDisplay=null;r.rayFilter=null;}
    r.rayLayers=r.rayLayers||new Map();
    for(const [depth,layer] of r.rayLayers)if(!r.rayActive||!r.rayMaskKeys.has(depth)){
      layer.display.parent?.removeChild(layer.display);layer.display.destroy({texture:false,baseTexture:false});layer.plane.destroy({texture:false,baseTexture:false});layer.filter.destroy();layer.composite.destroy();layer.texture?.destroy(true);r.rayLayers.delete(depth);
    }
    if(r.rayActive)for(const depth of r.rayMaskKeys.keys())if(depth!==1.8){
      let layer=r.rayLayers.get(depth);
      if(!layer){const filter=createLightFilter(r.P,rayShader,2),plane=new r.P.Sprite(r.P.Texture.WHITE),composite=energyFlagsFilter(new r.P.Filter(undefined,rayCompositeShader,{...filterUniforms(),uRayFrame:r.rayFrame})),display=new r.P.Sprite(r.P.Texture.WHITE);filter.padding=0;filter._rayZIndex=depth;plane.filters=[filter];composite.padding=0;composite.blendMode=r.P.BLEND_MODES?.SCREEN??3;display.filters=[composite];display.zIndex=depth;display.name='hermes-lighting-atmosphere';r.stage.mainStageContainer.addChild(display);layer={filter,plane,composite,display,texture:null};r.rayLayers.set(depth,layer);}
      if(reset||!layer.texture){layer.texture?.destroy(true);layer.texture=r.P.RenderTexture.create({width:w,height:h,resolution:r.rayTexture.baseTexture.resolution,...(r.energyType?{type:r.energyType}:{}),scaleMode:r.P.SCALE_MODES.LINEAR});}
      layer.plane.width=w;layer.plane.height=h;layer.filter.resolution=layer.texture.baseTexture.resolution;
    }
    // Lighting-density preview modes may downsample emission and masks, but
    // must not resample the original background artwork through this pass.
    r.bg.resolution=1;if(reset)lastCaptureTime=0;
  }
  function receiverAmbient(c,receiver) {
    let ambient=1,temperature=0;
    for(const rig of c._rigs||[c]){const weight=receiverWeight(rig,null,receiver);ambient*=1+(rig.ambient-1)*weight;temperature+=rig.temperature*weight;}
    return {ambient,temperature};
  }
  function syncDiagnostic(){
    const r=resources;if(!r)return;
    if(diagnosticView==='off' || !r.rayActive){
      if(r.diagnosticPlane){r.diagnosticPlane.parent?.removeChild(r.diagnosticPlane);r.diagnosticPlane.destroy({texture:false,baseTexture:false});r.diagnosticFilter.destroy();r.diagnosticPlane=null;r.diagnosticFilter=null;}
      if(!r.rayActive)diagnosticView='off';return;
    }
    if(!r.diagnosticPlane){r.diagnosticFilter=energyFlagsFilter(new r.P.Filter(undefined,opticalDiagnosticShader,{...filterUniforms(),uDiagnosticTexture:r.P.Texture.EMPTY,uDiagnosticMask:0,uRayFrame:r.rayFrame}));r.diagnosticFilter.padding=0;r.diagnosticPlane=new r.P.Sprite(r.P.Texture.WHITE);r.diagnosticPlane.name='hermes-lighting-diagnostic';r.diagnosticPlane.zIndex=100;r.diagnosticPlane.filters=[r.diagnosticFilter];r.stage.mainStageContainer.addChild(r.diagnosticPlane);}
    r.diagnosticValues=makeUniforms(currentConfig,null,[],true,null,r.diagnosticValues);loadUniforms(r.diagnosticFilter,r.diagnosticValues);
    Object.assign(r.diagnosticFilter.uniforms,{uLinearEnergy:r.energyType?1:0,uDiagnosticMask:diagnosticView==='occlusion'?1:0,uDiagnosticTexture:diagnosticView==='occlusion'?(r.maskGroups.get(r.rayMaskKey)?.rt||r.P.Texture.EMPTY):r.rayTexture});
    const mask=diagnosticView==='occlusion',frame=r.rayFrame;r.diagnosticPlane.x=mask?0:frame[0];r.diagnosticPlane.y=mask?0:frame[1];r.diagnosticPlane.width=mask?stageWidth:frame[2];r.diagnosticPlane.height=mask?stageHeight:frame[3];r.diagnosticFilter.resolution=r.rtPresentationScale;
  }
  const goboThumbnails={};
  function createGoboAtlas(P){
    const atlas=document.createElement('canvas');atlas.width=2048;atlas.height=1024;const output=atlas.getContext('2d');if(!output || !P.Texture.from)return null;
    for(const [index,name]of ['canopy','bamboo','window','blinds','cloud'].entries()){
      const c=document.createElement('canvas');c.width=c.height=512;const ctx=c.getContext('2d');
let seed=731;const rnd=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);ctx.fillStyle='#fff';ctx.fillRect(0,0,512,512);ctx.save();ctx.lineCap='round';
 if(name==='canopy'||name==='bamboo'){ctx.fillStyle='#080808';ctx.strokeStyle='#101010';const bamboo=name==='bamboo';for(let k=0;k<(bamboo?9:24);k++){let x=rnd()*512,y=rnd()*512,a=rnd()*6.283;ctx.lineWidth=bamboo?3:4+rnd()*7;ctx.beginPath();ctx.moveTo(x-90*Math.cos(a),y-90*Math.sin(a));ctx.quadraticCurveTo(x-25,y+30,x+85*Math.cos(a),y+85*Math.sin(a));ctx.stroke();for(let i=0;i<(bamboo?15:27);i++){let lx=x+(rnd()-.5)*125,ly=y+(rnd()-.5)*100,ang=a+(rnd()-.5)*3,rx=bamboo?19+rnd()*18:7+rnd()*13,ry=bamboo?2+rnd()*3:4+rnd()*8;for(let dx=-512;dx<=512;dx+=512)for(let dy=-512;dy<=512;dy+=512){ctx.beginPath();ctx.ellipse(lx+dx,ly+dy,rx,ry,ang,0,Math.PI*2);ctx.fill();}}}}
 if(name==='window'){ctx.fillStyle='#050505';ctx.fillRect(0,0,512,512);ctx.fillStyle='#fff';for(let x=0;x<3;x++)for(let y=0;y<3;y++)ctx.fillRect(65+x*132,28+y*154,118,138);ctx.strokeStyle='#333';ctx.lineWidth=2;ctx.strokeRect(59,22,402,470);}
 if(name==='blinds'){ctx.fillStyle='#0b0b0b';ctx.fillRect(0,0,512,512);ctx.fillStyle='#fff';for(let y=32;y<480;y+=39)ctx.fillRect(24,y,464,16);ctx.fillStyle='#161616';ctx.fillRect(112,20,4,472);ctx.fillRect(390,20,4,472);}
 if(name==='cloud'){ctx.fillStyle='#303030';ctx.fillRect(0,0,512,512);for(let i=0;i<25;i++){let x=rnd()*512,y=rnd()*512,r=35+rnd()*100;for(let dx=-512;dx<=512;dx+=512)for(let dy=-512;dy<=512;dy+=512){const g=ctx.createRadialGradient(x+dx,y+dy,0,x+dx,y+dy,r);g.addColorStop(0,'#ffffffb0');g.addColorStop(1,'#ffffff00');ctx.fillStyle=g;ctx.fillRect(x+dx-r,y+dy-r,r*2,r*2);}}}

      ctx.restore();output.drawImage(c,(index%4)*512,Math.floor(index/4)*512);const thumb=document.createElement('canvas');thumb.width=thumb.height=80;thumb.getContext('2d').drawImage(c,0,0,80,80);goboThumbnails[['canopyFine','bamboo','windowFine','blindsFine','cloud'][index]]=thumb.toDataURL();
    }
    const texture=P.Texture.from(atlas);texture.baseTexture.scaleMode=P.SCALE_MODES.LINEAR;return texture;
  }
  function createCanopyTexture(P) {
    // A reusable optical mask, never derived from the portrait's RGB line art.
    const canvas=document.createElement('canvas');canvas.width=canvas.height=1024;
    const ctx=canvas.getContext?.('2d');if(!ctx || !P.Texture.from)return null;
    let seed=4822;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    ctx.fillStyle='#fff';ctx.fillRect(0,0,1024,1024);
    const layer=document.createElement('canvas');layer.width=layer.height=1024;const leaf=layer.getContext('2d');leaf.fillStyle='#111';leaf.strokeStyle='#111';leaf.lineCap='round';
    for(let b=0;b<18;b++){
      const bx=random()*1200-100,by=random()*1050;leaf.lineWidth=6+random()*9;leaf.beginPath();leaf.moveTo(bx,by);leaf.bezierCurveTo(bx+110,by-20,bx+185,by+40,bx+340,by-105);leaf.stroke();
      for(let c=0;c<9;c++){const cx=bx+c*35+(random()-.5)*45,cy=by-c*11+(random()-.5)*90;
        for(let i=0;i<40;i++){const x=cx+(random()-.5)*115,y=cy+(random()-.5)*105,size=5+random()*13,angle=random()*Math.PI*2;
          leaf.save();leaf.translate(x,y);leaf.rotate(angle);leaf.beginPath();leaf.moveTo(-size,0);leaf.bezierCurveTo(-size*.35,-size*.65,size*.7,-size*.48,size,0);leaf.bezierCurveTo(size*.45,size*.5,-size*.5,size*.6,-size,0);leaf.fill();leaf.restore();}
      }
    }
    ctx.filter='blur(4px)';ctx.drawImage(layer,0,0);const texture=P.Texture.from(canvas);
    texture.baseTexture.wrapMode=P.WRAP_MODES.REPEAT;texture.baseTexture.mipmap=P.MIPMAP_MODES.ON;texture.baseTexture.scaleMode=P.SCALE_MODES.LINEAR;return texture;
  }
  // One shared pyramid reduces each captured floor caster to a one-pixel
  // contact map. RG stores its last covered row at 16-bit precision. Reading
  // that pixel in the shadow shader avoids synchronizing CPU and GPU.
  const groundContactShader=`precision highp float;
    varying vec2 vTextureCoord;
    uniform vec4 inputSize;
    uniform sampler2D uContactInput;
    uniform vec2 uContactInputSize;
    uniform float uContactSeed;
    float unpackContact(vec2 rg){return dot(rg,vec2(65280.0,255.0))/65535.0;}
    void main(){
      vec2 base=floor(vTextureCoord*inputSize.xy)*4.0;
      float bottom=0.0;
      for(int row=0;row<4;row++)for(int col=0;col<4;col++){
        vec2 pixel=base+vec2(float(col),float(row));
        if(pixel.x>=uContactInputSize.x || pixel.y>=uContactInputSize.y)continue;
        vec4 sample=texture2D(uContactInput,(pixel+0.5)/uContactInputSize);
        // Preserve fading casters down to the last representable alpha byte.
        // An opaque-row threshold would make feet jump back to the box during fades.
        float value=uContactSeed>0.5?(sample.a>0.5/255.0?(pixel.y+1.0)/uContactInputSize.y:0.0):unpackContact(sample.rg);
        bottom=max(bottom,value);
      }
      float word=floor(clamp(bottom,0.0,1.0)*65535.0+0.5);
      gl_FragColor=vec4(floor(word/256.0)/255.0,mod(word,256.0)/255.0,0.0,1.0);
    }`;
  function destroyGroundContact(group){group.groundContact?.destroy(true);group.groundContact=null;}
  function destroyGroundReducer(r){
    const reducer=r.groundReducer;if(!reducer)return;
    for(const texture of reducer.levels)texture.destroy(true);
    reducer.plane.destroy({texture:false,baseTexture:false});reducer.filter.destroy();r.groundReducer=null;
  }
  function captureGroundContact(group){
    const r=resources,P=r.P,renderer=r.app.renderer;
    // Software fixtures without a real GL context retain the bounds fallback.
    if(!renderer.gl || !group.ground)return;
    const width=group.rt.baseTexture.realWidth,height=group.rt.baseTexture.realHeight;
    if(!(width>0 && height>0))return;
    let reducer=r.groundReducer;
    if(reducer && (reducer.width!==width || reducer.height!==height)){destroyGroundReducer(r);reducer=null;}
    if(!reducer){
      const filter=new P.Filter(undefined,groundContactShader,{uContactInput:P.Texture.EMPTY,uContactInputSize:new Float32Array(2),uContactSeed:1});
      filter.padding=0;filter.resolution=1;filter.multisample=0;filter.blendMode=P.BLEND_MODES.NONE;
      const plane=new P.Sprite(P.Texture.WHITE);plane.filters=[filter];
      reducer=r.groundReducer={width,height,filter,plane,levels:[]};
      let w=width,h=height;
      while(w>1 || h>1){w=Math.ceil(w/4);h=Math.ceil(h/4);if(w===1 && h===1)break;
        reducer.levels.push(P.RenderTexture.create({width:w,height:h,resolution:1,multisample:0,scaleMode:P.SCALE_MODES.NEAREST}));}
    }
    if(!group.groundContact)group.groundContact=P.RenderTexture.create({width:1,height:1,resolution:1,multisample:0,scaleMode:P.SCALE_MODES.NEAREST});
    let input=group.rt,w=width,h=height,seed=true;
    for(const target of [...reducer.levels,group.groundContact]){
      const uniforms=reducer.filter.uniforms;uniforms.uContactInput=input;uniforms.uContactInputSize[0]=w;uniforms.uContactInputSize[1]=h;uniforms.uContactSeed=seed?1:0;
      reducer.plane.width=target.width;reducer.plane.height=target.height;
      renderer.render(reducer.plane,{renderTexture:target,clear:true});
      input=target;w=target.width;h=target.height;seed=false;
    }
  }
  // Compose actor-to-stage local matrices. Main-stage camera matrices cancel,
  // and reading fresh local transforms does not advance Live2D animation.
  function groundContactFrame(figure,main) {
    const container=figure?.pixiContainer;if(!container)return null;
    let out={a:1,b:0,c:0,d:1,tx:0,ty:0},node=container;
    while(node && node!==main){
      node.transform?.updateLocalTransform?.();const local=node.localTransform||node.transform?.localTransform;
      if(!local)break;
      const m=resources?.stage.stageMotion?.walkLocalMatrix(node,local)??local;
      out={a:m.a*out.a+m.c*out.b,b:m.b*out.a+m.d*out.b,c:m.a*out.c+m.c*out.d,d:m.b*out.c+m.d*out.d,tx:m.a*out.tx+m.c*out.ty+m.tx,ty:m.b*out.tx+m.d*out.ty+m.ty};
      node=node.parent;
    }
    if(node!==main)return null;
    return Object.values(out).every(Number.isFinite)?out:null;
  }
  function groundContactTransform(current,captured) {
    if(!current || !captured)return null;
    const norm=captured.b*captured.b+captured.d*captured.d;if(norm<1e-12)return {valid:false,scale:1,offset:0};
    const scale=(current.b*captured.b+current.d*captured.d)/norm;
    const error=Math.hypot(current.b-scale*captured.b,current.d-scale*captured.d);
    return {valid:scale>0 && error<=1e-6*Math.max(1,Math.hypot(current.b,current.d)),scale,offset:current.ty-scale*captured.ty};
  }
  function groundAnchor(figure,main,w,h) {
    const container=figure?.pixiContainer,m=main?.worldTransform;
    let point={x:w*.5,y:h},local;
    try{local=container?.getLocalBounds?.();}catch(_){}
    const fm=container?.worldTransform;
    if(local && fm && [local.x,local.y,local.width,local.height,fm.a,fm.b,fm.c,fm.d,fm.tx,fm.ty].every(Number.isFinite)){
      const x=local.x+local.width*.5,y=local.y+local.height;
      point={x:fm.a*x+fm.c*y+fm.tx,y:fm.b*x+fm.d*y+fm.ty};
    }else{
      try{const bounds=container?.getBounds?.();if(bounds && [bounds.x,bounds.y,bounds.width,bounds.height].every(Number.isFinite))point={x:bounds.x+bounds.width*.5,y:bounds.y+bounds.height};else return point;}catch(_){return point;}
    }
    // After rendering the figure container alone, its world coordinates are already mask coordinates.
    let foot=point;
    if(m){
      const det=m.a*m.d-m.b*m.c;if(!Number.isFinite(det)||Math.abs(det)<1e-8)return {x:w*.5,y:h};
      const x=point.x-m.tx,y=point.y-m.ty;foot={x:(m.d*x-m.c*y)/det,y:(m.a*y-m.b*x)/det};
    }
    if(foot.y>h){const sourceY=h-.5/Math.max(.01,resources?.rtResolution||1);return {x:foot.x,y:h,sourceX:foot.x,sourceY,actualY:foot.y};}
    return foot;
  }
  function responseRadius(intensity,radius) {
    // Extra exposure opens the beam beyond its recommended slider range.
    // This remains visible even where the source art is already nearly white,
    // and never couples shadow opacity or length to a lamp's brightness.
    return radius*(1+.22*Math.log1p(Math.max(0,Math.abs(intensity)-2)));
  }
  function groundProjection(light,anchor,w,h) {
    let direction=light.shadowGroundDirection,length=light.shadowGroundLength;
    if(light.shadowMode!=='manual'){
      if(light.type==='directional'){
        direction=light.direction+(light.angle<0?180:0);
        length*=Math.min(6,Math.max(.1,Math.abs(Math.tan(light.angle*Math.PI/180))));
      }else{
        const dx=anchor.x-light.x*w,dy=anchor.y-light.y*h,distance=Math.hypot(dx,dy);
        direction=distance>1e-6?Math.atan2(dy,dx)*180/Math.PI:light.shadowGroundDirection;
        length*=Math.min(6,Math.max(.1,distance/(Math.max(.1,Math.abs(light.z))*w*.5)));
      }
    }
    return {direction:((direction%360)+360)%360,length};
  }
  function makeUniforms(c,receiver,indices,first,maskGroup,reuse) {
    const u=reuse||filterUniforms(),r=resources;
    // A filter owns each batch until its next update. Reuse that storage, but
    // clear inactive slots exactly as a fresh uniform set would; routing and
    // batch count can shrink while the filter stays attached.
    if(reuse){
      for(const key of ['uBeam0','uBeam1','uBeam2','uBeam3','uBeam4','uGoboTransform','uLightPos','uLightColor','uLightData','uLightShape','uChamfer','uLightKind','uLightPattern','uShadowControl','uShadowColor','uGroundAnchor','uGroundSourceAnchor'])u[key].fill(0);
      u.uLightMask.fill(-1);
    }
    u.uLinearEnergy=receiver==='rays' && r.energyType?1:0;u.uStageSize[0]=stageWidth;u.uStageSize[1]=stageHeight;u.uCanopy=r.canopyTexture||r.P.Texture.WHITE;u.uGoboAtlas=r.goboAtlas||r.P.Texture.WHITE;
    const m=r.stage.mainStageContainer.worldTransform,det=m.a*m.d-m.b*m.c,inv=Math.abs(det)>1e-8?1/det:1;
    u.uWorldToStage.set([m.d*inv,-m.b*inv,0,-m.c*inv,m.a*inv,0,(m.c*m.ty-m.d*m.tx)*inv,(m.b*m.tx-m.a*m.ty)*inv,1]);
    u.uStageToWorld.set([m.a,m.b,0,m.c,m.d,0,m.tx,m.ty,1]);
    let groundProxy=false;u.uGroundWidth=1;u.uGroundContact=maskGroup?.groundContact||r.P.Texture.EMPTY;u.uGroundContactMotion.fill(0);
    if(maskGroup?.ground){
      const anchor=groundAnchor(selectedFigures(maskGroup.targets)[0],r.stage.mainStageContainer,stageWidth,stageHeight),source=maskGroup.captureAnchor||anchor;groundProxy=anchor.sourceY!==undefined;
      u.uGroundAnchor.set([anchor.x,anchor.y]);u.uGroundSourceAnchor.set([source.sourceX??source.x,source.sourceY??source.y]);
      const contactTransform=groundContactTransform(groundContactFrame(selectedFigures(maskGroup.targets)[0],r.stage.mainStageContainer),maskGroup.groundContactFrame);
      u.uGroundContactMotion.set([contactTransform?.offset??((anchor.actualY??anchor.y)-(source.actualY??source.y)),1/Math.max(1,maskGroup.rt.baseTexture?.realHeight||stageHeight*r.rtResolution),contactTransform?.scale??1,contactTransform?.valid===false?0:1]);
      const figure=selectedFigures(maskGroup.targets)[0],container=figure?.pixiContainer;
      try{const bounds=container?.getLocalBounds?.(),fm=container?.worldTransform;
        if(bounds&&fm){const raster=Math.max(.0001,Math.hypot(m.a,m.b)),width=bounds.width*Math.hypot(fm.a,fm.b)/raster,height=bounds.height*Math.hypot(fm.c,fm.d)/raster;
          u.uGroundWidth=Math.max(stageWidth*.02,Math.min(stageWidth*.2,Math.min(width,height*.17)*.42));}
      }catch(_){}
    }
    const ambience=receiver==='shadow' || receiver==='rays'?{ambient:0,temperature:0}:receiverAmbient(c,receiver);
    u.uAmbient=first?ambience.ambient:0;u.uTemperature=ambience.temperature;u.uReceiverKind=receiver===null || receiver==='shadow' || receiver==='rays'?0:1;
    const q=previewLightingQuality(c.quality);u.uSoftSamples=q==='high'?17:q==='balanced'?9:5;u.uHaloSamples=u.uSoftSamples;u.uRimPixel=Math.max(1.5,stageWidth/1280);
    if(receiver===null){u.uRayTexture=r.rayTexture || r.P.Texture.EMPTY;u.uRayEnabled=r.rayActive?1:0;}
    if(receiver==='rays'){
      const rayDepth=c.lights[indices[0]]?.rayZIndex??1.8;u.uOcclusion=r.maskGroups.get(r.rayMaskKeys?.get(rayDepth)??r.rayMaskKey)?.rt || r.P.Texture.EMPTY;if(rayDepth!==1.8&&!r.rayMaskKeys?.get(rayDepth))u.uOcclusion=r.P.Texture.EMPTY;u.uRaySamples=q==='high'?64:q==='balanced'?40:24;u.uRimPixel=1/Math.max(.0001,r.rayTexture?.baseTexture.resolution||1);const f=r.rayFrame;u.uWorldToStage.set([f[2]/stageWidth,0,0,0,f[3]/stageHeight,0,f[0],f[1],1]);
      u.uClippedEdges.fill(0);
      for(const figure of selectedFigures({figures:'all'}).filter(o=>rayDepth===1.8||(r.stage.figureContainer?.zIndex??2)>rayDepth)){try{const b=figure.pixiContainer.getBounds(true),points=[[b.x,b.y],[b.x+b.width,b.y],[b.x,b.y+b.height],[b.x+b.width,b.y+b.height]].map(([x,y])=>({x:(m.d*(x-m.tx)-m.c*(y-m.ty))*inv,y:(m.a*(y-m.ty)-m.b*(x-m.tx))*inv}));
        if(points.some(p=>p.x<0))u.uClippedEdges[0]=1;if(points.some(p=>p.y<0))u.uClippedEdges[1]=1;
        if(points.some(p=>p.x>stageWidth))u.uClippedEdges[2]=1;if(points.some(p=>p.y>stageHeight))u.uClippedEdges[3]=1;
      }catch(_){}}
    }
    indices.forEach((index,i)=>{
      const l=c.lights[index],weight=receiver==='shadow'?(r.lightMaskSlots[index]>=0?projectionWeight(c,l):0):receiver==='rays'?rayWeight(c,l):receiverWeight(c,l,receiver),on=l.enabled && weight>0;
      u.uLightPos[i*2]=l.x*stageWidth;u.uLightPos[i*2+1]=l.y*stageHeight;u.uLightColor.set(rgb(l.color),i*3);
      u.uLightPattern.set([l.gobo==='none'?0:Math.max(0,["foliage", "blinds", "lattice", "diamond", "dots", "canopyFine", "bamboo", "windowFine", "blindsFine", "cloud"].indexOf(l.gobo))*2+l.goboStrength,l.goboScale??1],i*2);
      const radians=l.direction*Math.PI/180;const directedRadians=radians+(l.type==='directional'&&l.angle<0?Math.PI:0),angle=l.angle*Math.PI/180,back=l._backlight??(l.backlight || l.z<0?1:0),altitude=Math.max(.35,Math.abs(l.z));
      u.uLightData.set([on?l.intensity*weight:0,responseRadius(l.intensity,l.radius)*stageWidth*(.72+altitude*.28),on&&l.type!=='ambient'&&l.shadowMode!=='off'?l.shadow*(1-back)*weight:0,receiver==='rays'?Math.abs(l.z)*(1-2*back):Math.cos(angle)],i*4);
      u.uLightShape.set([l.softness,receiver==='shadow'?Math.max(-.8,Math.min(12,l.depth/altitude)):on&&l.type!=='ambient'?(receiver==='rays'?l.rays||0:receiver===null?0:l.wrap||0):0,on&&l.type!=='ambient'?(receiver==='rays'?l.rayAperture:l.rim):0,back],i*4);
      u.uChamfer.set([l.chamferGlow||0,l.chamferWidth??6,l.chamferBlur??1.5,on?l.portrait||0:0],i*4);
      const kind={point:0,directional:1,spot:2,area:3,disk:4,tube:5,window:6,ambient:7}[l.type];
      u.uLightKind.set([kind+(l.type==='window'?l.windowOpen*.4:0),receiver==='rays' && l.type==='directional'?Math.tan(angle):kind>=3?(l.type==='window'?l.areaAspect+Math.round(l.windowBars)*64:l.areaAspect):Math.cos(l.cone*Math.PI/360),Math.cos(directedRadians),Math.sin(directedRadians)],i*4);
      u.uBeam0.set([['legacy','sun','radial','parallel','spot','projector','street','soft'].indexOf(l.rayMode),l.rayDensity,l.rayLength,l.rayPhase],i*4);
      u.uBeam1.set([l.rayContact,l.rayParallel,l.rayAirStart,l.raySurface],i*4);u.uBeam2.set([l.rayAimX,l.rayAimY,l.rayNoise,l.rayVeil],i*4);
      u.uBeam3.set([l.rayPattern,l.rayFrequency,l.rayContrast,l.rayWidth],i*4);u.uBeam4.set([Math.max(.05,Math.abs(l.z))*(1-2*back),l.raySoft,l.cone*Math.PI/360,q==='high'?40:q==='balanced'?24:16],i*4);
      u.uGoboTransform.set([l.goboX,l.goboY,l.goboAngle*Math.PI/180,l.goboSoft],i*4);
      const shadowRadians=l.shadowDirection*Math.PI/180;u.uShadowControl.set([Math.cos(shadowRadians)*l.shadowDistance*stageWidth,Math.sin(shadowRadians)*l.shadowDistance*stageWidth,l.shadowScale,l.shadowMode==='manual'?1:0],i*4);u.uShadowColor.set(rgb(l.shadowColor||'#192131'),i*3);
      if(receiver==='shadow'){
        u.uLightMask[i]=maskGroup?.slot??r.lightMaskSlots[index];
        if(l.shadowProjection==='ground'){
          const anchor={x:u.uGroundAnchor[0],y:u.uGroundAnchor[1]},projection=groundProjection(l,anchor,stageWidth,stageHeight),groundRadians=projection.direction*Math.PI/180,sine=Math.sin(groundRadians);
          const axisY=(sine<0?-1:sine>0?1:-1)*Math.max(.02,Math.abs(sine)*projection.length*l.shadowGroundFlatten);
          u.uShadowControl.set([Math.cos(groundRadians)*projection.length,axisY,l.shadowScale,2],i*4);
        }
      }
    });return u;
  }
  function updateLightFilter(filter,c,receiver) {
    const indices=[];c.lights.forEach((l,i)=>{if(l.enabled && Math.abs(l.intensity)>0.00001 && (receiver!=='rays' || l.type!=='ambient' && l.rays>0.0001 && l.intensity>0 && (l.rayZIndex??1.8)===(filter._rayZIndex??1.8)) && (receiver==='rays'?rayWeight(c,l):receiverWeight(c,l,receiver))>0.000001)indices.push(i);});
    // Keep opposing radiance in the same batches where possible. Large
    // positive/negative blocks otherwise lose cancellation precision in RGBA8.
    const positive=indices.filter(i=>c.lights[i].intensity>0),negative=indices.filter(i=>c.lights[i].intensity<0);
    if(positive.length&&negative.length){const magnitude=(a,b)=>Math.abs(c.lights[b].intensity)-Math.abs(c.lights[a].intensity);positive.sort(magnitude);negative.sort(magnitude);indices.length=0;for(let i=0;i<Math.max(positive.length,negative.length);i++){if(i<positive.length)indices.push(positive[i]);if(i<negative.length)indices.push(negative[i]);}}
    if(filter._direct){
      const clean=indices.every(i=>{const l=c.lights[i];return l.rayMode==='legacy' && l.gobo==='none' && !l.chamferGlow;});
      const sun=filter._sun && indices.every(i=>['sun','parallel'].includes(c.lights[i].rayMode));
      filter.program=clean?filter._direct:sun?filter._sun:filter._beam && indices.every(i=>c.lights[i].rayMode!=='legacy')?filter._beam:filter._full;
    }
    filter._portrait=indices.some(i=>c.lights[i].portrait>0);
    const batches=filter._batches;let count=0;
    for(let offset=0;offset<indices.length || !count;offset+=BATCH_LIGHTS){batches[count]=makeUniforms(c,receiver,indices.slice(offset,offset+BATCH_LIGHTS),offset===0,null,batches[count]);count++;}
    batches.length=count;loadUniforms(filter,batches[0]);
  }
  // One native MSAA draw for a fully opaque, otherwise unfiltered Live2D.
  // The mask may lend its resolved pixels to the stage only within this tick.
  function releasePortrait(saved){
    if(saved.input){saved.system.returnFilterTexture(saved.input);saved.input=null;}
  }
  function portraitPass(saved,manager,input,output,clear,state){
    const r=resources;
    if(saved.reuse)input=saved.input;
    else if(saved.effects.length){
      // Preserve native order, including filters that change the silhouette.
      // Only the final texture is shared between the mask and the visible pass.
      let spare=manager.getFilterTexture(input,input.resolution,0);
      for(const effect of saved.effects){
        effect.apply(manager,input,spare,1,state);
        const prev=input;input=spare;spare=prev;
      }
      state.renderTexture=input;manager.returnFilterTexture(spare);
    }
    if(!r.drawingMask)return r.figureTargets.get(state.target).apply(manager,input,output,clear,state);
    if(saved.maskFrame){
      // A fractional shadow viewport has its own alpha resampling. Keep it
      // out of the full-resolution portrait, including the final partial row.
      const scratch=manager.getOptimalFilterTexture(saved.maskFrame.width,saved.maskFrame.height,input.resolution,0),u=manager.globalUniforms;
      scratch.filterFrame=saved.maskFrame;
      saved.alpha.apply(manager,input,scratch,1,state);
      u.uniforms.inputSize.set([scratch.width,scratch.height,1/scratch.width,1/scratch.height]);
      u.uniforms.outputFrame=saved.maskFrame;u.update();
      saved.alpha.apply(manager,scratch,output,clear,state);
      manager.returnFilterTexture(scratch);
    }else saved.alpha.apply(manager,input,output,clear,state);
    if(!saved.maskOnly && !saved.input && r.held+input.baseTexture.realWidth*input.baseTexture.realHeight<=18*1024*1024){
      // Pixi returns state.renderTexture to the pool immediately after apply.
      state.renderTexture=manager.getFilterTexture(input,input.resolution,0);
      saved.input=input;input.filterFrame=state.sourceFrame.clone();saved.system=manager;
      saved.matrix=saved.model.worldTransform.clone();saved.time=saved.model.elapsedTime;
      r.held+=input.baseTexture.realWidth*input.baseTexture.realHeight;
    }
  }
  function renderPortrait(r,container,saved,renderer){
    const model=container.children[0],filters=container.filters,light=r.figureTargets.get(container),alpha=container.alphaFilter,mask=r.drawingMask;
    const frame=renderer.renderTexture.sourceFrame,screen=renderer.screen,internal=model?.internalModel,core=internal?.coreModel;
    const sprite=!internal && model instanceof r.P.Sprite && !model.filters?.length && container.children.length===1;
    const layered=sprite || container.children.length>1 || model?.bfxBeams;
    if(resources!==r || renderer!==r.app.renderer || !light || !container.visible || !container.renderable || container.worldAlpha!==1 ||
       renderer.resolution!==1 || renderer.projection.transform || frame.x || frame.y ||
       (mask?Math.abs(frame.width-screen.width)>1/r.rtResolution || Math.abs(frame.height-screen.height)>1/r.rtResolution:frame.width!==screen.width || frame.height!==screen.height) ||
       screen.width!==stageWidth || screen.height!==stageHeight ||
       (container.filterArea!==saved.area && !mask) || container.mask || !model || !model.visible || !model.renderable || model.children.length && !model.bfxBeams || model.mask || model.worldAlpha!==1 ||
       model.filterArea || !sprite && (!core || !internal.localTransform || (internal.pixelsPerUnit?!core.getDrawableVertices:!core.getTransformedPoints) ||
       model.filters?.length!==1 || model.filters[0]!==model._alphaFilter || !model._alphaFilter.enabled || model._alphaFilter.resolution!==1 || model._alphaFilter.blendMode!==0) ||
       !(alpha instanceof r.P.filters.AlphaFilter) || alpha.alpha!==1 || !alpha.enabled || alpha.blendMode!==0 || alpha.resolution!==1 ||
       (mask?filters?.at(-1)!==alpha:filters?.at(-2)!==alpha || filters.at(-1)!==light || !light.enabled))return saved.render.call(container,renderer);
    if(layered && !sprite && container.children.some(c=>!c.internalModel || c.filters?.length!==1 || c.filters[0]!==c._alphaFilter || c._alphaFilter.resolution!==1 || c.mask || c.filterArea))return saved.render.call(container,renderer);
    const effects=saved.effects??=[];effects.length=0;
    let fullFrame=false;
    for(const effect of filters){
      if(effect===alpha)break;
      if(!effect.enabled)continue;
      const name=container.filterToName?.get(effect);
      if(!name || effect.blendMode!==0 || effect.resolution!==1)return saved.render.call(container,renderer);
      if(name==='bloom' && effect.bloomScale===0 && effect.brightness===1)continue;
      if(name!=='adjustment' && name!=='bevel' && name!=='bloom')fullFrame=true;
      effects.push(effect);
    }
    const system=renderer.filter,m=model.worldTransform,batch=renderer.batch;
    if(!mask && system.defaultFilterStack.at(-1)?.target!==r.stage.mainStageContainer)return saved.render.call(container,renderer);
    const pass=saved.pass??={resolution:1,multisample:0,padding:0,autoFit:true,legacy:false,apply:portraitPass.bind(null,saved)};
    if(saved.model!==model){releasePortrait(saved);saved.model=model;}
    // Keep supersampling on fine lines. A multi-model costume needs its
    // own intermediate surface per part, already antialiased by Pixi.
    const stage=r.stage.mainStageContainer.worldTransform;
    const moving=r.stage.stageMotion?.walkSample(container) || stage.b || stage.c || stage.tx || stage.ty;
    // A moving camera and the untransformed mask use different grids.
    // Do not shade twice when no filter affects coverage.
    saved.maskOnly=mask && moving && !fullFrame && effects.every(e=>e.alpha===undefined || e.alpha===1);
    if(saved.maskOnly)effects.length=0;
    pass.resolution=Math.max(container.children.length>1 || saved.maskOnly ? .5 : (layered || fullFrame || moving) ? .5625 : .625,r.density);saved.alpha=alpha;
    const t=saved.matrix;
    saved.reuse=!!saved.input && !model.deltaTime && saved.time===model.elapsedTime && m.a===t.a && m.b===t.b && m.c===t.c && m.d===t.d && m.tx===t.tx && m.ty===t.ty;
    if(internal && model.deltaTime){internal.update(model.deltaTime,model.elapsedTime);model.deltaTime=0;}
    if(layered){
      const pose=container.children.map(c=>{const t=c.worldTransform;return [t.a,t.b,t.c,t.d,t.tx,t.ty,c.elapsedTime,c.worldAlpha,c.visible,c.renderable].join(',');}).join(';');
      saved.reuse=saved.reuse && saved.pose===pose && !container.children.some(c=>c.deltaTime);
      saved.pose=pose;
    }
    const full=container.filterArea;
    batch.flush();container.filterArea=saved.area;
    pass.legacy=effects.length>0;
    try{system.push(container,[pass]);}finally{container.filterArea=full;}
    const state=system.defaultFilterStack.at(-1),f=state.sourceFrame;
    // A rounded shadow viewport can overshoot the screen by a fraction of
    // a pixel. Keep the full portrait on the screen grid (not the next POT).
    if(mask && state.resolution===1 && (state.renderTexture.width!==screen.width || state.renderTexture.height!==screen.height)){
      const native=system.getOptimalFilterTexture(screen.width,screen.height,1,0);
      system.returnFilterTexture(state.renderTexture);state.renderTexture=native;native.filterFrame=f;
      state.destinationFrame.width=native.width;state.destinationFrame.height=native.height;
      renderer.renderTexture.bind(native,screen,screen);renderer.framebuffer.clear(0,0,0,0);
    }
    if(saved.reuse && (saved.input.resolution!==state.resolution || saved.input.width!==state.renderTexture.width || saved.input.height!==state.renderTexture.height))saved.reuse=false;
    saved.maskFrame=mask && (f.width!==screen.width || f.height!==screen.height)?f.clone():null;
    f.copyFrom(saved.area);
    if(saved.reuse)f.copyFrom(saved.input.filterFrame);
    else if(!layered || !sprite && r.density<1 && container.children.every(c=>{
      const i=c.internalModel;return !c.bfxBeams && !c.children.length && i.localTransform && (i.pixelsPerUnit?i.coreModel?.getDrawableVertices:i.coreModel?.getTransformedPoints);
    })){
      // All mesh vertices, including hair tips. Snap to the coarsest blur
      // grid and retain the native target size so edge taps never re-phase.
      let lo=Infinity,hi=-Infinity;
      for(const child of container.children){
        const m=child.worldTransform,internal=child.internalModel,core=internal.coreModel;
        const pixels=internal.pixelsPerUnit,count=core.getDrawableCount?.()??internal.drawDataCount;
        const mat=m.clone().append(internal.localTransform),x=mat.a*(pixels||1),y=mat.c*(pixels?-pixels:1);
        const origin=mat.tx+(pixels?(mat.a*internal.originalWidth+mat.c*internal.originalHeight)*.5:0);
        for(let k=0;k<count;k++){
          const v=pixels?core.getDrawableVertices(k):core.getTransformedPoints(k);
          if(!v)continue;
          for(let j=0;j<v.length;j+=2){const px=v[j]*x+v[j+1]*y+origin;lo=Math.min(lo,px);hi=Math.max(hi,px);}
        }
      }
      const radius=portraitFieldRadius(state),pad=Math.max(160,light.padding,radius*5);
      const left=Math.max(0,Math.floor((lo-pad)/64)*64),right=Math.min(screen.width,Math.ceil((hi+pad)/64)*64);
      // At native density keep the physical right edge for clamped rim and blur samples.
      if(!fullFrame && (r.density<1 || hi<screen.width-2) && right>left && screen.width%64===0 && Number.isInteger(64*state.resolution) && radius<=40 && screen.width*screen.height<=16*1024*1024){f.x=left;f.width=right-left;}
    }
    if(!saved.reuse && layered){
      // Keep native compositing and ordering for multi-part Live2D and eye effects.
      renderer.renderTexture.bind(state.renderTexture,f,f.x?new r.P.Rectangle(0,0,f.width,f.height):f);
      if(sprite)model.render(renderer);
      else for(const child of container.children){
        const alpha=child._alphaFilter,scale=alpha.resolution;
        alpha.resolution=state.resolution;
        try{child.render(renderer);}finally{alpha.resolution=scale;}
      }
    }
    else if(!saved.reuse){
      // Match the model's native alpha-filter viewport. Some Cubism 2
      // meshes extend past the exported canvas and must still be clipped.
      const target=state.renderTexture,scale=target.resolution,bounds=model.getBounds(true).clone().fit(f).ceil(scale);
      if(bounds.width>0 && bounds.height>0){
        const msaa=system.getFilterTexture(target,scale,light.multisample),rect=new r.P.Rectangle(bounds.x-f.x,bounds.y-f.y,bounds.width,bounds.height);
        try{
          renderer.renderTexture.bind(msaa,bounds,rect);renderer.framebuffer.clear(0,0,0,0);
          model._render(renderer);
          rect.width=Math.round(rect.width*scale);rect.height=Math.round(rect.height*scale);
          rect.x=Math.round(rect.x*scale);rect.y=Math.round(rect.y*scale);
          renderer.framebuffer.blit(target.framebuffer,rect);
        }finally{system.returnFilterTexture(msaa);}
      }
    }
    batch.flush();system.pop();
    if(!mask)releasePortrait(saved);
  }
  function stableFigureFrame(container) {
    const r=resources,screen=r.app.renderer.screen;let saved=r.figureFrames.get(container);
    if(!saved){saved={original:container.filterArea,area:new r.P.Rectangle()};r.figureFrames.set(container,saved);
      if(r.fast){saved.render=container.render;container.render=saved.wrapper=function(renderer){return renderPortrait(r,container,saved,renderer);};}}
    else if(container.filterArea!==saved.area)saved.original=container.filterArea;
    // A fixed framebuffer grid avoids re-phasing thin rim/seed samples whenever
    // an animated model's bounds cross a pixel. Light coordinates remain in stage space.
    saved.area.x=screen.x;saved.area.y=screen.y;saved.area.width=screen.width;saved.area.height=screen.height;
    container.filterArea=saved.area;
  }
  function restoreFigureFrame(container,saved){releasePortrait(saved);if(saved.wrapper && container.render===saved.wrapper)container.render=saved.render;if(!container.destroyed&&container.filterArea===saved.area)container.filterArea=saved.original;}
  // Cache the background only after two identical draws of a static image.
  // Movies, fades, camera changes and active filters keep the native draw.
  function cacheBackdrop(r) {
    const bg=r.stage.backgroundContainer,P=r.P,renderer=r.app.renderer;
    const original=r.drawBg=bg.render;
    bg.render=r.paintBg=function(target){
      const group=this.children[0],sprite=group?.children?.[0],t=sprite?.texture,base=t?.baseTexture,system=target.renderTexture,screen=renderer.screen;
      const parent=target.filter.defaultFilterStack.at(-1),previous=system.current,f=system.sourceFrame;
      if(resources!==r || target!==renderer || !previous || parent.target!==r.stage.mainStageContainer || previous!==parent.renderTexture || previous.resolution!==1 || previous.width!==screen.width || previous.height!==screen.height || f.x || f.y || f.width!==screen.width || f.height!==screen.height || renderer.projection.transform || this.filters?.length!==1 || this.filters[0]!==r.bg || !r.bg.enabled || r.bg.blendMode!==0 ||
         this.children.length!==1 || group?.children?.length!==1 || !(sprite instanceof P.Sprite) || sprite.children.length || sprite.filters?.length ||
         !(base?.resource?.source instanceof HTMLImageElement) || !t.valid || group.filters?.at(-1)!==group.alphaFilter || !(group.alphaFilter instanceof P.filters.AlphaFilter) || !group.alphaFilter.enabled || group.alphaFilter.alpha!==1 || group.alphaFilter.blendMode!==0 ||
         sprite.blendMode!==0 || [this,group,sprite].some(c=>!c.visible || !c.renderable || c.mask || c.worldAlpha!==1 || c.filterArea) ||
         renderer.resolution!==1 || screen.width*screen.height>5e6 || r.rtPresentationScale!==1 ||
         [...rigs.values()].some(rig=>rig.fade || rig.target.animation?.mode!=='off'))return original.apply(this,arguments);
      const effects=[];
      for(const filter of group.filters){
        if(filter===group.alphaFilter || !filter.enabled)continue;
        const name=group.filterToName?.get(filter);
        if(!['adjustment','bevel','bloom'].includes(name))return original.apply(this,arguments);
        effects.push([name,filter.resolution,filter.multisample,filter.padding,filter.state?.data,filter.gamma,filter.saturation,filter.contrast,filter.brightness,filter.red,filter.green,filter.blue,filter.alpha,filter.rotation,filter.thickness,filter.softness,filter.lightAlpha,filter.shadowAlpha,filter.uniforms.lightColor,filter.uniforms.shadowColor,filter.threshold,filter.bloomScale,filter.blur,filter.quality,filter.kernels,filter.pixelSize?.x,filter.pixelSize?.y]);
      }
      const key=JSON.stringify([effects,base.uid,base._updateID,t._updateID,t.frame.x,t.frame.y,t.width,t.height,t.rotate,base.scaleMode,base.resource.source.currentSrc,sprite.tint,sprite.anchor.x,sprite.anchor.y,screen.width,screen.height,
        ...[this,group,sprite].flatMap(c=>{const m=c.worldTransform;return [m.a,m.b,m.c,m.d,m.tx,m.ty];}),r.bg._batches.map(u=>Object.values(u).filter(v=>typeof v==='number'||v instanceof Float32Array))]);
      if(r.nextKey!==key){r.nextKey=key;return original.apply(this,arguments);}
      if(!r.cachedBg || key!==r.bgKey){
        r.bgKey=null;
        if(!r.cachedBg)r.cachedBg=new P.Sprite(P.RenderTexture.create({width:screen.width,height:screen.height,resolution:1}));
        const texture=r.cachedBg.texture;
        if(texture.width!==screen.width || texture.height!==screen.height)texture.resize(screen.width,screen.height);
        target.batch.flush();
        parent.renderTexture=texture;texture.filterFrame=parent.sourceFrame;system.bind(texture);system.clear([0,0,0,0]);
        try{original.call(this,target);target.batch.flush();}finally{parent.renderTexture=previous;texture.filterFrame=null;system.bind(previous,parent.sourceFrame,parent.destinationFrame);}
        r.bgKey=key;
      }
      r.cachedBg.render(target);
    };
  }
  function syncTargetFilters(c) {
    const r=resources,ambientRigs=c._rigs||[c],signatureFor=key=>ambientRigs.map(rig=>receiverSignature(rig,key)).join(';');
    const bgSignature=signatureFor(null);if(bgSignature.includes('1'))addFilter(r.stage.backgroundContainer,r.bg);else removeFilter(r.stage.backgroundContainer,r.bg);
    const wanted=new Map(),usedGroups=new Set(),receivers=(r.stage.figureObjects||[]).filter(o=>o.pixiContainer && !o.pixiContainer.destroyed);
    for(const o of receivers) {
      const signature=signatureFor(o.key);if(!signature.includes('1'))continue;
      let group=r.figureFilters.get(signature);if(!group){group={filter:createLightFilter(r.P,figureShader,1),receiver:o.key};r.figureFilters.set(signature,group);}
      group.receiver=o.key;usedGroups.add(signature);wanted.set(o.pixiContainer,group.filter);stableFigureFrame(o.pixiContainer);
      group.filter.padding=Math.max(6,c.lights.some(l=>l.wrap>0 && receiverWeight(c,l,o.key)>0)?(Math.max(6,stageWidth/1280*18)*6.08+4)*Math.max(1,Math.hypot(r.app.stage.worldTransform.a,r.app.stage.worldTransform.b)):0,...c.lights.filter(l=>((l._backlight??(l.backlight || l.z<0?1:0))>0 || l.wrap>0) && receiverWeight(c,l,o.key)>0).map(l=>l.softness*(l.wrap>0?3.2:1.5)+8));
      const low=previewLightingQuality(c.quality)==='low';group.filter.resolution=1;group.filter.multisample=low?2:4;
    }
    for(const [container,filter] of r.figureTargets)if(wanted.get(container)!==filter)removeFilter(container,filter);
    for(const [container,filter] of wanted)addFilter(container,filter);r.figureTargets=wanted;
    for(const [container,saved] of r.figureFrames)if(!wanted.has(container)){restoreFigureFrame(container,saved);r.figureFrames.delete(container);}
    for(const [key,group] of r.figureFilters)if(!usedGroups.has(key)){group.filter.destroy();r.figureFilters.delete(key);}
    const selected=receivers.filter(o=>wanted.has(o.pixiContainer));capturedFigures=selected.length;live2dFigures=selected.filter(o=>o.sourceType==='live2d').length;
    // Pixi takes the minimum AA level across filters on a container. Upgrading
    // only our last pass leaves Live2D's native alpha pass at zero samples.
    // Restore each borrowed setting when it stops participating or is released.
    const neededAA=new Set(),quality=previewLightingQuality(c.quality),aa=quality==='low'?2:4,owned=new Set([...r.figureFilters.values()].map(g=>g.filter));
    for(const figure of receivers)if(wanted.has(figure.pixiContainer) || r.rayActive || [...r.maskGroups.values()].some(g=>g.targets.figures==='all'||g.targets.figures.includes(receiverKey(figure.key)))){
      const pending=[figure.pixiContainer];
      while(pending.length){const object=pending.pop();pending.push(...(object.children||[]));
        for(const filter of object.filters||[]){
          if(owned.has(filter))continue;neededAA.add(filter);let saved=r.nativeAA.get(filter);
          if(!saved){saved={original:filter.multisample,last:filter.multisample,originalResolution:filter.resolution,lastResolution:filter.resolution};r.nativeAA.set(filter,saved);}
          else{if(filter.multisample!==saved.last)saved.original=filter.multisample;if(filter.resolution!==saved.lastResolution)saved.originalResolution=filter.resolution;}
          filter.multisample=saved.last=Math.max(saved.original??0,aa);
          // Live2D has its own nested alpha filter. AA on only the outer actor
          // cannot repair geometry already rasterized without coverage samples.
          // WebGL 1 lacks MSAA render textures; supersample that native draw only.
          filter.resolution=saved.lastResolution=object.internalModel&&r.app.renderer.context?.webGLVersion===1?Math.max(saved.originalResolution||1,quality==='low'?1.5:2):(saved.originalResolution??1);
        }
      }
    }
    for(const [filter,saved] of r.nativeAA)if(!neededAA.has(filter)){restoreNativeAA(filter,saved);r.nativeAA.delete(filter);}
  }
  function restoreNativeAA(filter,saved){
    if(filter.multisample===saved.last){if(saved.original===undefined)delete filter.multisample;else filter.multisample=saved.original;}
    if(filter.resolution===saved.lastResolution)filter.resolution=saved.originalResolution;
  }

  function pauseCaptureAnimation(figures) {
    const saved=[],seen=new Set();
    const visit=object=>{
      if(!object || seen.has(object) || object.destroyed)return;seen.add(object);
      if(object.internalModel && typeof object.deltaTime==='number') {
        const internal=object.internalModel,matrix=internal.drawingMatrix;
        saved.push({object,deltaTime:object.deltaTime,internal,viewport:internal.viewport,matrix,matrixValue:matrix?.clone?.()});
        // The normal stage draw owns Live2D updates. An extra shadow draw must
        // not consume its pending time or apply expressions a second time.
        object.deltaTime=0;
      }
      for(const child of object.children || [])visit(child);
    };
    for(const figure of figures)visit(figure.pixiContainer);
    return saved;
  }
  function restoreCaptureAnimation(saved) {
    for(const entry of saved)if(!entry.object.destroyed) {
      entry.object.deltaTime=entry.deltaTime;entry.internal.viewport=entry.viewport;
      if(entry.matrixValue && entry.matrix?.copyFrom)entry.matrix.copyFrom(entry.matrixValue);
    }
  }
  function captureSilhouette(now,force=false) {
    const r=resources;r.layer.visible=false;const container=r.stage.figureContainer;
    const ordered=[...r.maskGroups.values()];
    const unoccluded=diagnosticView!=='occlusion' && currentConfig.lights.every(l=>!l.enabled || l.rays<=0.0001 || l.intensity<=0 || rayWeight(currentConfig,l)<=0 || l.rayMode==='legacy' && Math.abs(l.z)*(1-2*(l._backlight??(l.backlight || l.z<0?1:0)))>=0);
    const stamp=figures=>JSON.stringify([container.transform?._localID,container.alpha,...figures.map(o=>{
      const t=o.pixiContainer;
      return [o.key,t.transform?._localID,t.alpha,t.visible,t.alphaFilter?.alpha,r.stage.stageMotion?.walkSample(t),...(t.children||[]).map(m=>[
        m.transform?._localID,m.alpha,m.visible,m.elapsedTime,
        o.sourceType==='gltf'?m.texture?.baseTexture?.dirtyId:undefined,
      ])];
    })]);
    for(const g of ordered){const selected=selectedFigures(g.targets);g.poseStamp=stamp(selected);g.poseChanged=g.captureStamp!==g.poseStamp || g.capturedFigures?.length!==selected.length || g.capturedFigures?.some((o,i)=>o!==selected[i]);}
    for(const g of ordered){const transform=g.ground?groundContactTransform(groundContactFrame(selectedFigures(g.targets)[0],r.stage.mainStageContainer),g.groundContactFrame):null;g.contactNeedsCapture=transform?.valid===false || !!transform && Math.abs(transform.scale-1)>1e-4;}
    // A changed Y-row direction cannot be recovered from one cached extremum.
    // Changed poses must be captured before drawing; unchanged masks keep the budget.
    // Limit the priority boost to one capture interval so rotating actors
    // cannot permanently starve other masks in the same bounded scheduler.
    const contactPriority=1000/Math.max(1,r.captureFPS);
    ordered.sort((a,b)=>(a.lastCapture-(a.contactNeedsCapture?contactPriority:0))-(b.lastCapture-(b.contactNeedsCapture?contactPriority:0)));let budget=force?ordered.length:r.captureBudget;
    for(const g of ordered) {
      const selected=selectedFigures(g.targets);g.figures=selected;
      // Keep allocation and scheduling unchanged; this shader branch never reads a silhouette.
      // Invalidate its pose so a later occluding light captures this very frame.
      if(!g.indices.length && unoccluded){g.lastCapture=now;g.captureStamp=null;budget--;continue;}
      if(!force && !g.poseChanged && (budget<=0 || !g.contactNeedsCapture && g.lastCapture && now-g.lastCapture<1000/r.captureFPS-2))continue;
      const ownedFilters=new Set([...r.figureFilters.values()].map(group=>group.filter));
      const empty=g.ground && isEmptyGroundCaster(selected,ownedFilters);
      // Keep the original resolution, slots and round-robin schedule. A zero
      // mask is reusable only after a real capture cleared any earlier pose.
      if(g.emptyMask && empty){g.lastCapture=now;g.captureStamp=g.poseStamp;g.capturedFigures=selected.slice();budget--;skippedEmptyGroundCaptures++;continue;}
      const originalFilters=Array.from(r.figureTargets,([t])=>[t,t.filters]);
      const excluded=(r.stage.figureObjects||[]).filter(o=>o.pixiContainer && !o.pixiContainer.destroyed && !selected.includes(o)).map(o=>[o.pixiContainer,o.pixiContainer.renderable]);
      originalFilters.forEach(([t,f])=>{t.filters=(f||[]).filter(filter=>!ownedFilters.has(filter));});excluded.forEach(([t])=>{t.renderable=false;});
      for(const figure of selected)for(const model of figure.pixiContainer.children||[]){if(model.internalModel&&model.deltaTime){model.internalModel.update(model.deltaTime,model.elapsedTime);model.deltaTime=0;}}
      const animation=pauseCaptureAnimation(selected),renderer=r.app.renderer,renderTarget=renderer.renderTexture;
      const previousTarget=renderTarget?.current,sourceFrame=renderTarget?.sourceFrame?.clone?.(),destinationFrame=renderTarget?.destinationFrame?.clone?.();
      let capture=container;
      // Combine only masks captured at this exact tick, on the same pixel grid.
      // Otherwise keep the original model draw; never reuse an earlier pose.
      if(!g.ground && selected.length && !container.mask && !(container.filters||[]).length && container.children.every(child=>(r.stage.figureObjects||[]).some(o=>o.pixiContainer===child)) && selected.every(o=>(o.pixiContainer.blendMode??0)===0 || o.pixiContainer.blendMode==='normal')){
        const masks=selected.map(o=>ordered.find(m=>m.ground && m.figures?.length===1 && m.figures[0]===o && m.lastCapture===now && m.rt.width===g.rt.width && m.rt.height===g.rt.height && m.rt.baseTexture.resolution===g.rt.baseTexture.resolution && m.rt.multisample===g.rt.multisample));
        if(masks.every(Boolean)){
          const composite=r.captureComposite||(r.captureComposite=new r.P.Container());
          while(composite.children.length<masks.length)composite.addChild(new r.P.Sprite());
          composite.children.forEach((sprite,i)=>{sprite.visible=i<masks.length;if(sprite.visible)sprite.texture=masks[i].rt;});capture=composite;
        }
      }
      // The lit actor normally clips filters to the output screen. The silhouette uses the whole stage.
      const caster=g.ground&&selected[0]?.pixiContainer,screenArea=caster&&r.figureFrames.get(caster)?.area;
      const useMaskFrame=screenArea&&caster.filterArea===screenArea;
      if(useMaskFrame)caster.filterArea=g.rt.frame;
      try{renderer.render(capture,{renderTexture:g.rt,clear:true});renderer.framebuffer?.blit?.();g.emptyMask=empty && isEmptyGroundCaster(selected,ownedFilters);if(g.ground){g.captureAnchor=groundAnchor(selected[0],null,stageWidth,stageHeight);captureGroundContact(g);g.groundContactFrame=groundContactFrame(selected[0],r.stage.mainStageContainer);}captureFrames++;g.lastCapture=now;g.captureStamp=g.poseStamp;g.capturedFigures=selected.slice();lastCaptureTime=now;budget--;}
      finally {
        if(useMaskFrame)caster.filterArea=screenArea;
        restoreCaptureAnimation(animation);
        originalFilters.forEach(([t,f])=>{if(!t.destroyed)t.filters=f;});excluded.forEach(([t,renderable])=>{if(!t.destroyed)t.renderable=renderable;});
        renderer.reset?.();
        // Pixi extraction may destroy its temporary render texture while leaving
        // renderTexture.current pointing at it. Never bind that stale target.
        const stale=previousTarget && (previousTarget.destroyed || 'baseTexture' in previousTarget && !previousTarget.baseTexture);
        if(stale)renderTarget?.bind?.(null);else renderTarget?.bind?.(previousTarget,sourceFrame,destinationFrame);
      }
    }
    for(const batch of r.shadowBatches){batch.plane.renderable=!batch.group.emptyMask;if(batch.plane.renderable && batch.group.figures?.length)r.layer.visible=true;}
  }
  function needsAnimation() {
    if(!resources || contextLost || !presentationActive)return false;
    const now=performance.now();
    return [...rigs.values()].some(({fade,frozen,target,motionStart})=>
      fade || !frozen && target.enabled && (['loop','pingpong'].includes(target.animation?.mode) ||
        target.animation?.mode==='once' && now<motionStart+target.animation.duration));
  }
  function tick(force=false) {
    if(force===true && !resources && (currentConfig.enabled || [...rigs.values()].some(r=>r.fade || r.target.enabled && r.target.animation?.mode!=='off')))ensureRenderer();
    const r=resources;if(!r || destroyed || contextLost || !presentationActive)return;
    if(r.app.renderer.destroyed || r.stage.mainStageContainer.destroyed){releaseRenderer();ensureRenderer();return;}
    if(engine?.gameplay?.pixiStage!==r.stage){releaseRenderer();ensureRenderer();return;}
    const now=performance.now();for(const rig of rigs.values())advanceRig(rig,now);rebuildAggregate();
    for(const [id,rig] of rigs)if(!rig.fade && !rig.target.enabled && !nativeConfigs.has(id) && !previewConfigs.has(id))rigs.delete(id);
    if(!currentConfig.enabled && ![...rigs.values()].some(rig=>rig.fade || rig.target.enabled && rig.target.animation?.mode!=='off')){releaseRenderer();emitStatus();return;}
    try {
      if(window.__WEBVIDEO_SKIP_LIGHT_RASTER__)return;
      resizeResources(false);syncTargetFilters(currentConfig);
      if(r.fast){r.held=0;for(const saved of r.figureFrames.values())releasePortrait(saved);}
      r.drawingMask=true;try{captureSilhouette(now,force===true);}finally{r.drawingMask=false;}
      const previousParent=r.app.stage.enableTempParent();try{r.app.stage.updateTransform();}finally{r.app.stage.disableTempParent(previousParent);}
      if(r.rayFilter){
        // Include any stage space revealed by the camera, using the existing ray texture.
        const m=r.stage.mainStageContainer.worldTransform,screen=r.app.renderer.screen,f=r.rayFrame;
        const det=m.a*m.d-m.b*m.c;
        if(Math.abs(det)>1e-8){
          const ax=m.d*screen.width/det,bx=-m.c*screen.height/det,ay=-m.b*screen.width/det,by=m.a*screen.height/det,
            x=(m.c*m.ty-m.d*m.tx)/det,y=(m.b*m.tx-m.a*m.ty)/det;
          f[0]=Math.min(0,x+Math.min(0,ax)+Math.min(0,bx));f[1]=Math.min(0,y+Math.min(0,ay)+Math.min(0,by));
          f[2]=Math.max(stageWidth,x+Math.max(0,ax)+Math.max(0,bx))-f[0];f[3]=Math.max(stageHeight,y+Math.max(0,ay)+Math.max(0,by))-f[1];
        }
        for(const display of [r.rayDisplay,...Array.from(r.rayLayers.values(),layer=>layer.display)]){display.x=f[0];display.y=f[1];display.width=f[2];display.height=f[3];}
        updateLightFilter(r.rayFilter,currentConfig,'rays');
        const renderer=r.app.renderer,target=renderer.renderTexture,previous=target?.current,source=target?.sourceFrame?.clone?.(),destination=target?.destinationFrame?.clone?.();
        try{renderer.render(r.rayPlane,{renderTexture:r.rayTexture,clear:true});
          for(const layer of r.rayLayers?.values()||[]){updateLightFilter(layer.filter,currentConfig,'rays');renderer.render(layer.plane,{renderTexture:layer.texture,clear:true});layer.values=makeUniforms(currentConfig,null,[],true,null,layer.values);loadUniforms(layer.composite,layer.values);layer.composite.uniforms.uRayTexture=layer.texture;layer.composite.uniforms.uLinearEnergy=r.energyType?1:0;layer.composite.resolution=layer.texture.baseTexture.resolution;}
        }
        finally{renderer.reset?.();const stale=previous && (previous.destroyed || 'baseTexture' in previous && !previous.baseTexture);if(stale)target?.bind?.(null);else target?.bind?.(previous,source,destination);}
      }
      if(r.rayComposite){r.rayCompositeValues=makeUniforms(currentConfig,null,[],true,null,r.rayCompositeValues);loadUniforms(r.rayComposite,r.rayCompositeValues);r.rayComposite.uniforms.uLinearEnergy=r.energyType?1:0;r.rayComposite.resolution=r.rayTexture.baseTexture.resolution;}
      syncDiagnostic();
      updateLightFilter(r.bg,currentConfig,null);for(const group of r.figureFilters.values())updateLightFilter(group.filter,currentConfig,group.receiver);
      for(const batch of r.shadowBatches){batch.values=makeUniforms(currentConfig,'shadow',batch.indices,false,batch.group,batch.values);loadUniforms(batch.filter,batch.values);}
    } catch(e){lastError=e.message || String(e);console.warn('[Hermes Lighting] rendering suspended',e);releaseRenderer();emitStatus();}
  }
  function releaseRenderer() {
    if(pendingStart){clearTimeout(pendingStart);pendingStart=null;}
    const r=resources;resources=null;if(!r)return;if(r.paintBg && r.stage.backgroundContainer.render===r.paintBg)r.stage.backgroundContainer.render=r.drawBg;r.cachedBg?.destroy({texture:true,baseTexture:true});r.captureComposite?.destroy({children:true,texture:false,baseTexture:false});
    diagnosticView='off';
    try{removeFilter(r.stage.backgroundContainer,r.bg);for(const [container,filter] of r.figureTargets)removeFilter(container,filter);}catch(_){}
    try {
      if(r.diagnosticPlane){r.diagnosticPlane.parent?.removeChild(r.diagnosticPlane);r.diagnosticPlane.destroy({texture:false,baseTexture:false});r.diagnosticFilter.destroy();}
      r.view.removeEventListener('webglcontextlost',r.onLost);r.view.removeEventListener('webglcontextrestored',r.onRestored);
      if(r.layer.parent)r.layer.parent.removeChild(r.layer);r.layer.destroy({children:true,texture:false,baseTexture:false});
      if(r.rayFilter){r.rayDisplay?.parent?.removeChild(r.rayDisplay);r.rayDisplay?.destroy({texture:false,baseTexture:false});r.rayComposite?.destroy();r.rayTexture?.destroy(true);r.rayPlane?.destroy({texture:false,baseTexture:false});r.rayFilter.destroy();}
      for(const layer of r.rayLayers?.values()||[]){layer.display.parent?.removeChild(layer.display);layer.display.destroy({texture:false,baseTexture:false});layer.plane.destroy({texture:false,baseTexture:false});layer.filter.destroy();layer.composite.destroy();layer.texture?.destroy(true);}r.rayLayers?.clear();
      for(const texture of r.energyTextures||[])texture?.destroy(true);r.energyTextures=null;clearSculptCache(r);
      r.canopyTexture?.destroy(true);r.canopyTexture=null;r.goboAtlas?.destroy(true);r.goboAtlas=null;
      for(const g of r.maskGroups.values()){g.rt.destroy(true);destroyGroundContact(g);}destroyGroundReducer(r);for(const group of r.figureFilters.values())group.filter.destroy();
      for(const batch of r.shadowBatches)batch.filter.destroy();r.bg.destroy();
    } catch(_){}
    for(const [container,saved] of r.figureFrames)restoreFigureFrame(container,saved);r.figureFrames.clear();
    for(const [filter,saved] of r.nativeAA)restoreNativeAA(filter,saved);r.nativeAA.clear();
    losslessOptimizer?.prune();trimFilterPool(r.app);
    if(!r.stage.mainStageContainer.destroyed)r.stage.requestLightingRender();
    capturedFigures=0;live2dFigures=0;syncPreviewPerformance();
  }
  function acceptNativeState(state,duration,options) {
    nativeState=state;nativeConfigs=new Map(state.effects.map(c=>[c.id,c]));setEffectiveEffects(duration,options);
  }
  function syncNative(stage) {
    const value=stage?.GameVar?.[KEY],serialized=typeof value==='string'?value:JSON.stringify(value);
    if(serialized===nativeValue)return;nativeValue=serialized;acceptNativeState(decodeState(value)||{version:3,effects:[]});emitStatus();
  }
  function observeNative(config,options) {
    options=options||{};const c=sanitize(config);focusId=c.id;previewConfigs.clear();
    const stored=manager?.getCalculationStageState()?.GameVar?.[KEY];
    nativeValue=typeof stored==='string'?stored:JSON.stringify(stored);
    const authoritative=options.state && options.state.version===3;
    nativeState=authoritative?normalizeState(options.state,true):mergeEffect(nativeState,c);
    nativeConfigs=new Map(nativeState.effects.map(entry=>[entry.id,entry]));
    if(authoritative) {
      // Debug fast replay can reset calculation-stage data without replacing
      // the renderer. Restore changed historical groups immediately, while
      // unchanged groups continue their own ongoing fades without a new token.
      for(const [id,other] of nativeConfigs)if(id!==c.id && rigs.get(id)?.canonical!==JSON.stringify(other))setRigTarget(other,0);
      for(const [id,rig] of rigs)if(id!==c.id && !nativeConfigs.has(id) && rig.target.enabled)setRigTarget({...rig.target,enabled:false,lights:[]},0);
      // An off entry removed by the following command still owns its running
      // exit; its target is already disabled, so the loop above leaves it alone.
    }
    const token=setRigTarget(c,options.historical?0:options.transition,{...options,resume:true});
    if(!authoritative)setEffectiveEffects();rebuildAggregate();emitStatus();return {...copy(c),token};
  }
  function connect() {
    unsubscribe=manager.subscribe(syncNative);
    syncNative(manager.getViewStageState());syncPreviewPerformance();emitStatus();
  }
  async function apply(config,options) {
    options=options||{};const c=sanitize(config);focusId=c.id;
    if(options.persist===false){setPreviewEffect(c,options.transition,options);emitStatus();return copy(c);}
    await ready;if(!manager)throw new Error(lastError || '灯光引擎尚未就绪');
    const state=mergeEffect(nativeState,c),encoded=encodeState(state);previewConfigs.delete(c.id);nativeValue=encoded;
    nativeState=state;nativeConfigs=new Map(state.effects.map(entry=>[entry.id,entry]));
    manager.setStageVar({key:KEY,value:encoded});
    manager.commit({syncPixiStage:false,applyPixiEffects:false,notifyReact:true});
    setRigTarget(c,options.transition,{restart:options.restart,resume:true});setEffectiveEffects();emitStatus();return copy(c);
  }
  function preview(config){const c=sanitize(config);setPreviewEffect({...c,animation:{...c.animation,mode:'off'}},0);emitStatus();return copy(c);}
  function clearPreview(){setDiagnosticView('off');previewConfigs.clear();setEffectiveEffects(220);emitStatus();}
  function resetForReplay(){releaseRenderer();nativeState={version:3,effects:[]};nativeConfigs.clear();previewConfigs.clear();rigs.clear();aggregatePoses=[];nativeValue=undefined;focusId='';currentConfig=copy(OFF);lastError='';lastCaptureTime=0;}
  function dispose(){
    destroyed=true;previewPerformanceMode=false;unsubscribe?.();releaseRenderer();releasePreviewPerformance();
    if(previewPerformanceTimer!==null){clearTimeout(previewPerformanceTimer);previewPerformanceTimer=null;}
    losslessOptimizer?.dispose();losslessOptimizer=null;losslessApp=null;
    clearTimeout(poolTrimTimer);
    window.removeEventListener('pagehide',handlePageHide);
    window.removeEventListener('message',handleMessage);
  }
  const ready=Promise.resolve().then(connect).catch(e=>{
    lastError=e.message || String(e);console.warn('[Hermes Lighting]',e);emitStatus();
  });
  const checkpoint={
    capture:()=>structuredClone({nativeState,nativeConfigs,previewConfigs,focusId,transitionSequence,rigs:[...rigs],nativeValue}),
    restore(c){
      releaseRenderer();nativeState=structuredClone(c.nativeState);nativeConfigs=structuredClone(c.nativeConfigs);
      previewConfigs=structuredClone(c.previewConfigs);focusId=c.focusId;transitionSequence=c.transitionSequence;nativeValue=c.nativeValue;
      rigs.clear();for(const[id,r]of structuredClone(c.rigs))rigs.set(id,r);
      aggregatePoses=[];rebuildAggregate();if(currentConfig.enabled || [...rigs.values()].some(r=>r.fade))ensureRenderer();lastCaptureTime=0;
    },
  };
  const api={version:'2.12.1',goboThumbnails:()=>{if(!goboThumbnails.bamboo){const t=createGoboAtlas(PIXI);t?.destroy(true);}return {...goboThumbnails};},apply,preview,clearPreview,status,encode,decode,encodeState,decodeState,normalize:sanitize,numericLimits:()=>({...copy(AUTHOR_LIMITS),windowBars:[1,48],windowOpen:[.1,.95]}),groundProjection:(l,anchor)=>groundProjection(sanitize({lights:[l]}).lights[0],anchor,stageWidth||1920,stageHeight||1080),sampleAnimation:(c,time)=>copy(sampleAnimation(sanitize(c),time)),
    normalizeState,observeNative,getTransitionToken,settle,freeze,ready,defaults:()=>({...copy(DEFAULT),id:''}),resetForReplay,refresh:tick,needsAnimation,setPresentationActive,setPreviewPerformanceMode,setPreviewPerformanceProfile,setDiagnosticView,checkpoint,dispose};
  function handlePageHide(event){if(!event.persisted)dispose();}
  function handleMessage(event){
    if(event.origin!==location.origin || !event.data || event.data.type!=='hermes-lighting-preview')return;
    if(event.data.clear)clearPreview();else preview(event.data.config);
  }
  window.addEventListener('pagehide',handlePageHide);
  window.addEventListener('message',handleMessage);
  return api;
}

// Pupil selection and screen projection from Beifeng 1.2 bfxColorMeshes / __bfxPortrait.
function bfxColorMeshes(inner,sprite){
  const bundled=/\/figure\/(?:(?:新|%E6%96%B0)\/\d\d_[^/]+\/[^/]+\/(?:adv_)?live2d_[^/]+\.model3\.json|(?:旧|%E6%97%A7)\/(?:anon|mana|mutsumi|nyamu|rana|sakiko|soyo|taki|tomori|uika|umiri)\/[^/]+\/model\.json)(?:[?#]|$)/i.test(inner.settings.url);
  const stageRig=bundled&&/\/live2d_[^/]+\.model3\.json/.test(inner.settings.url);
  // These stock outfits and flattened portraits share their parent part or use unnamed layers.
  const m=inner.coreModel,old=m.getModelContext?.(),raw=old?null:m.getModel();
  const labels=new Map((inner.settings.bfxParts||[]).map(p=>[p.Id,p.Name]));
  const meshes=[],eyeCandidates=[],images=[],unknown=[];
  // A few atlas samples split sleeves from bare arms where a rig groups both together.
  function swatch(q){
    if(!images[q.slot]){
      const source=sprite.textures[q.slot]?.baseTexture.resource?.source;if(!source)return [0,0];
      const canvas=document.createElement('canvas');canvas.width=canvas.height=384;
      const ctx=canvas.getContext('2d');ctx.drawImage(source,0,0,384,384);images[q.slot]=ctx.getImageData(0,0,384,384).data;
    }
    let x0=1,y0=1,x1=0,y1=0,count=0,skin=0,white=0;
    for(let j=0;j<q.uv.length;j+=2){const x=q.uv[j],y=1-q.uv[j+1];x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);}
    const data=images[q.slot];
    for(let y=1;y<=7;y++)for(let x=1;x<=7;x++){
      const i=(Math.floor(384*(y0+(y1-y0)*y/8))*384+Math.floor(384*(x0+(x1-x0)*x/8)))*4;
      if(data[i+3]<65)continue;count++;
      const r=data[i],g=data[i+1],b=data[i+2];
      if(r>140&&r-g>8&&r-b>9&&(!old||(r-g>16||g-b>3)&&g-b<16)&&g-b> -13&&g-b<.6*(r-g)+5&&r-g<79&&g>98)skin++;
      if(Math.min(r,g,b)>209)white++;
    }
    return [skin/(count||1),white/(count||1),count];
  }
  const classify=name=>/\.psd$/i.test(name)?'':/瞳.*(?:HL|ハイライト|光)|(?:eye|pupil|iris).*(?:hl|highlight|shine)|眼.*高光|^\**ハイライト$/i.test(name)?'glint':/髪飾|髪留|hair.?acc|hair.?pin|hair.?band|hair.?tie|highlight|ハイライト|瞳HL/i.test(name)?'skip':
    /iris|pupil|eyeball|瞳|虹膜/i.test(name)?'iris':/eyebrow|brow|mayu|まゆ|眉(?!間)/i.test(name)?'brow':/hair|bangs|髪|髮|头发|頭髮|後頭部/i.test(name)?'hair':
    /まつげ|まぶた|二重|白目|口|表情|汗|涙|メガネ|眉間|lip|mouth|tear|lash|glasses|eyewhite/i.test(name)?'skip':
    /^(?:\**[左右]目[LR]?|\**[目眼][LR]?|[左右]眼)$|EYE_[LR]|^Eye[LR]$/i.test(name)?'eye':
    /服|衣|シャツ|セーター|リボン|上着|ベスト|スカート|ズボン|袖|ベルト|襟|タイ|ボタン|ジャケット|ワンピ|コート|パンツ|フリル|ドレス|shirt|cloth|coat|skirt|ribbon|dress|sleeve|jacket|uniform|pants|vest|领|裙/i.test(name)?'cloth':
    /輪郭|顔|頬|鼻|耳|首|肌|手|指|face|cheek|headskin|neck|skin(?!ning)|nose|ear\b|_EAR_|hand|脸|脖/i.test(name)?'skin':
    /腕|胴|身|肩|素体|肘|脚|腰|胸|足|arm|body|leg|bust|torso|体|上半|下半/i.test(name)?'body':'';
  for(let i=0;i<(old?inner.drawDataCount:raw.drawables.count);i++){
    const draw=old&&old.getDrawData(i),name=old?draw.getDrawDataID().id:raw.drawables.ids[i];
    let type=classify(name);
    const part=old?old._$F2[old._$C2(i)._$IP]._$p2().id:'';
    if(old)type=type||classify(part);
    else for(let p=raw.drawables.parentPartIndices[i];!type&&p>=0;p=raw.parts.parentIndices[p])type=classify(labels.get(raw.parts.ids[p])||raw.parts.ids[p]);
    const mesh={i,type,slot:old?draw.getTextureNo():m.getDrawableTextureIndices(i),uv:old?draw._$ZL():m.getDrawableVertexUvs(i)};
    const parentId=old?part:raw.parts.ids[raw.drawables.parentPartIndices[i]],label=old?part:labels.get(parentId)||(bundled?parentId:'');
    if(!old){
      if(label==='*開け目')mesh.type=type='iris';
      if(label==='通常'||label==='*まつげ')mesh.label=label;
    }
    if(bundled){
      if(old&&part==='PARTS_LOWER')type='cloth';
      if(!old&&label){
        if(/トップス|インナー|アウター|パーカー|短パン|ボトム|フード|ジッパー|チャック|コルセット|ケープ|チュール|部屋着|レオタード|ファスナー|たすき|スカーフ|袖落ち影|靴(?!下)/.test(label))type='cloth';
        if(!type&&/ヒザ|太モモ|デコルテ|ヒジ下/.test(label))type='body';
        if(!type&&/もみあげ|三つ編み|サイドテール|お団子/.test(label))type='hair';
        if(/^(?:\**[左右]?(?:HL\d*|hi|目_?ハイライト)|瞳hi)$/i.test(label))type='glint';
        if(label==='*開け目'&&/miyako_014/.test(inner.settings.url))type='skip';
      }
      mesh.type=type;
    }
    if(type==='eye'){eyeCandidates.push(mesh);continue;}
    if(!type){unknown.push(mesh);continue;}
    if(type==='skip'){if(mesh.label)unknown.push(mesh);continue;}
    meshes.push(mesh);
  }
  if(!old&&!meshes.some(q=>q.type==='iris')){
    for(const q of meshes)if(q.type==='glint'){
      const b=inner.getDrawableBounds(q.i);
      if(b.width>inner.originalHeight*.012&&b.height>inner.originalHeight*.012)q.type=swatch(q)[1]>.7?(stageRig?'glint':'skip'):'iris';
    }
    if(!meshes.some(q=>q.type==='iris')){
      const normal=unknown.filter(q=>q.label==='通常'&&inner.getDrawableBounds(q.i).height>inner.getDrawableBounds(q.i).width);
      if(normal.length===2)for(const q of normal){q.type='iris';meshes.push(q);}
    }
  }
  const single=meshes.filter(q=>q.type==='iris');
  if(single.length){
    const points=single.map(q=>inner.getDrawableBounds(q.i));
    if(Math.max(...points.map(b=>b.x))-Math.min(...points.map(b=>b.x))<inner.originalWidth*.03){
      for(const q of eyeCandidates.concat(unknown.filter(q=>q.label==='*まつげ'))){
        const b=inner.getDrawableBounds(q.i);
        if(points.some(t=>Math.abs(b.x-t.x)>inner.originalWidth*.036&&Math.abs(b.width-t.width)<4&&Math.abs(b.height-t.height)<4&&Math.abs(b.y-t.y)<8)){q.type='iris';meshes.push(q);}
      }
    }
  }
  if(!old&&!labels.size&&!single.length)eyeCandidates.push(...unknown);
  if(eyeCandidates.length&&!single.length){
    const id=old?inner.eyeballXParamIndex:raw.parameters.ids.findIndex(k=>/eye_?ball_?x/i.test(k));
    if(id>=0){
      const base=old?m.getParamFloat(id):m.getParameterValueByIndex(id);
      const move=v=>{if(old){m.setParamFloat(id,v);old.update();}else{m.setParameterValueByIndex(id,v);m.update();}};
      move(-1);const left=eyeCandidates.map(q=>inner.getDrawableBounds(q.i));
      move(1);eyeCandidates.forEach((q,j)=>{
        if(Math.abs(inner.getDrawableBounds(q.i).x-left[j].x)>inner.originalHeight*.0006){q.type='iris';meshes.push(q);}
      });move(base);
    }
    if(!meshes.some(q=>q.type==='iris')&&labels.size){
      for(const q of eyeCandidates){
        const b=inner.getDrawableBounds(q.i);
        if(b.height>b.width*.72&&b.width>inner.originalWidth*.012&&swatch(q)[1]<.58){q.type='iris';meshes.push(q);}
      }
    }
  }
  const eyes=meshes.filter(q=>q.type==='iris');
  if(eyes.length){
    const boxes=eyes.map(q=>inner.getDrawableBounds(q.i));
    const mid=(Math.min(...boxes.map(b=>b.x))+Math.max(...boxes.map(b=>b.x+b.width)))/2;
    eyes.forEach((q,i)=>q.right=boxes[i].x+boxes[i].width/2>mid);
    for(const right of [false,true]){
      const side=eyes.filter(q=>q.right===right);if(!side.length)continue;
      const area=q=>{const b=inner.getDrawableBounds(q.i);return b.width*b.height;};
      const active=bundled&&!old?side.filter(q=>raw.drawables.opacities[q.i]>.5):side;
      const pupil=(active.length?active:side).reduce((a,b)=>area(a)>area(b)?a:b);
      pupil.pupil=!sprite.parent?.children.some(s=>s!==sprite&&s.internalModel)||side.some(q=>swatch(q)[2]);
    }
  }
  return meshes;
}

export function portraitEyes(target,out){
  for(const s of target.children){
    if(s.portraitSource){projectGltfEyes(s,out);return;}
    const i=s.internalModel;if(!i)continue;
    const eyes=i.bfxPupils??=bfxColorMeshes(i,s).filter(m=>m.pupil);
    if(eyes.length!==2)continue;
    const a=i.getDrawableBounds(eyes[0].i),b=i.getDrawableBounds(eyes[1].i),w=s.worldTransform,l=i.localTransform;
    const x=((a.x+b.x)*.5+(a.width+b.width)*.25)*l.a+l.tx,y=((a.y+b.y)*.5+(a.height+b.height)*.25)*l.d+l.ty;
    const gap=Math.abs((a.x-b.x+.5*(a.width-b.width))*l.a);
    if(gap<i.originalWidth*.012)continue;
    out[0]=w.a*x+w.c*y+w.tx;out[1]=w.b*x+w.d*y+w.ty;
    out[2]=1/Math.max(1,gap*Math.hypot(w.a,w.b));out[3]=1/Math.max(1,gap*Math.hypot(w.c,w.d));return;
  }
};

// Map the two animated eye bones into the offscreen canvas, then use the
// same stage-space eye centre and spacing as the Live2D portrait pass.
const eyeBindings = new WeakMap();
function projectGltfEyes(sprite, out) {
  const { character, camera } = sprite.portraitSource;
  const root = character.root;
  if (!root) return;
  let pair = eyeBindings.get(root);
  if (!pair) {
    const [a, b] = character.focusAdapter?.eyeNodes ??
      [root.getObjectByName('LeftEye'), root.getObjectByName('RightEye')];
    pair = a && b ? [a, b, a.position.clone(), b.position.clone()] : [];
    eyeBindings.set(root, pair);
  }
  if (!pair.length) return;
  const [left, right, a, b] = pair;
  a.setFromMatrixPosition(left.matrixWorld).project(camera);
  b.setFromMatrixPosition(right.matrixWorld).project(camera);
  const { width, height } = sprite.texture.orig;
  const x = ((a.x + b.x) * .25 + .5 - sprite.anchor.x) * width;
  const y = (.5 - (a.y + b.y) * .25 - sprite.anchor.y) * height;
  const gap = Math.abs(a.x - b.x) * .5 * width;
  if (gap < width * .012) return;
  const w = sprite.worldTransform;
  out[0] = w.a*x + w.c*y + w.tx;
  out[1] = w.b*x + w.d*y + w.ty;
  out[2] = 1 / Math.max(1, gap * Math.hypot(w.a, w.b));
  out[3] = 1 / Math.max(1, gap * Math.hypot(w.c, w.d));
}

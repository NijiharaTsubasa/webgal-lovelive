import { paletteMeshes } from '../../controller/stage/pixi/stageLive2dPaletteMeshes';

export function portraitEyes(target,out){
  for(const s of target.children){
    if(s.portraitSource){projectGltfEyes(s,out);return;}
    const i=s.internalModel;if(!i)continue;
    const eyes=i.bfxPupils??=paletteMeshes(i,s).filter(m=>m.pupil);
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
    if (!a || !b) return;
    pair = [a, b, a.position.clone(), b.position.clone()];
    eyeBindings.set(root, pair);
  }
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

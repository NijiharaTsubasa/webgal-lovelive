const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');

const root = path.resolve(__dirname, '../src');
function moduleFrom(file, imports, cache = new Map()) {
  if (cache.has(file)) return cache.get(file);
  const exports = {};
  cache.set(file,exports);
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInNewContext(code, { exports, DOMException, AbortController, console,
    require(name) {
      if (Object.hasOwn(imports,name)) return imports[name];
      if (name.startsWith('@/') || name.startsWith('.')) {
        const relative = name.startsWith('@/') ? name.slice(2) : path.relative(root,path.resolve(root,path.dirname(file),name));
        return moduleFrom(relative.endsWith('.ts') ? relative : `${relative}.ts`,imports,cache);
      }
      return require(name);
    },
  });
  return exports;
}
function fixture(offlineExport = false) {
  let hooks, mode = 'scene', plan = { batches: [], named: [] }, prepareFailure, onPrepare, onCreate;
  const actors = [], surfaces = [], displayed = new Map(), checks = { configs: 0, named: 0 };
  class Surface {
    constructor() { this.actors = new Set(); this.active = null; this.disposed = false; surfaces.push(this); }
    activate(actor) { assert.equal(this.disposed, false); assert.ok(!this.active || this.active === actor); this.active = actor; }
    deactivate(actor = this.active) { if (this.active === actor) this.active = null; }
    dispose() { if (this.disposed) return; this.disposed = true; for (const actor of [...this.actors]) actor.dispose(); this.actors.clear(); }
  }
  class Actor {
    constructor(options) { this.surface = options.surface; this.sourceUrl = options.modelUrl; this.surface.actors.add(this); this.disposed = false; actors.push(this); }
    dispose() { this.disposed = true; this.surface.actors.delete(this); this.surface.deactivate(this); }
    static async create(options) {
      const actor = new Actor(options);
      try {
        await onCreate?.();
        if (actor.disposed) throw new Error('Character loading was cancelled');
        return actor;
      } catch (error) {
        actor.dispose();
        throw error;
      }
    }
  }
  class Runtime {
    constructor(actor, initial, release) { this.actor = actor; this.motion = initial.motion; this.expression = initial.expression; this.release = release; this.isActive = true; this.disposed = false; }
    suspend() { this.isActive = false; }
    activate() { this.isActive = true; this.disposed = false; }
    setMotion(value) { this.motion = value; }
    setExpression(value) { this.expression = value; }
    setFocus(value) { this.focus = {...value}; }
    update() {}
    get isReady() { return !this.actor.disposed; }
    isReadyFor(motion, expression) { return !this.actor.disposed && this.motion === motion && this.expression === expression; }
    async prepare() { this.actor.prepared = (this.actor.prepared ?? 0) + 1; await onPrepare?.(this.actor); if (prepareFailure) { const error = prepareFailure; prepareFailure = undefined; throw error; } }
    dispose() { if (this.disposed) return; this.disposed = true; this.isActive = false; this.release(); }
  }
  const sceneData = {currentScene:{sceneUrl:'scene.txt'},currentSentenceId:0};
  const C = moduleFrom('Core/controller/scene/sceneInterface.ts',{}).commandType;
  const sentence = (command,content='',args={}) => ({command,content,args:Object.entries(args).map(([key,value])=>({key,value})),sentenceAssets:[],subScene:[],isLineBreakHolder:false});
  const scene = url => {
    if (plan.sentenceList) return {sceneUrl:url,sentenceList:plan.sentenceList};
    const lines = [], previous = new Set();
    for (const batch of plan.batches) {
      const next = new Set(batch.map(item=>item.key));
      for (const key of previous) if (!next.has(key)) lines.push(sentence(C.changeFigure,'',{id:key,next:true}));
      for (const {key,figure} of batch) lines.push(sentence(C.changeFigure,figure.url,{id:key,next:true,motion:figure.motion,expression:figure.expression}));
      lines.push(sentence(C.say,'pause')); previous.clear(); for (const key of next) previous.add(key);
    }
    return {sceneUrl:url,sentenceList:lines};
  };
  const api = moduleFrom('Core/Modules/gltf/gltfSceneResidency.ts', {
    '@/Core/Modules/stage/stageInterface': {
      FIGURE_POSITIONS: ['left','center','right'],
      figureStateKeyByPosition: {left:'figureLeft', center:'figureCenter', right:'figureRight'},
      normalizeFigureBounds: bounds => bounds ?? [0,0,1,1],
    },
    '@/Core/WebGAL': { WebGAL: { stageWidth:1920, stageHeight:1080, sceneManager:{sceneData}, gameplay:{pixiStage:{getStageObjByKey: key => displayed.get(key)}} } },
    '@/Core/live2DCore': {baseFocusParam:{x:0,y:0,instant:false}},
    '@/Core/util/sceneCharacterLoading': { registerSceneCharacterLoadingHooks(value) { hooks = value; }, getCharacterLoadingMode: () => offlineExport ? 'on-demand' : mode },
    '@/Core/util/offlineExportHost': {offlineExportHost: offlineExport ? {} : undefined},
    './gltfCharacter': { GltfCharacterRuntime:Runtime, characterOptions:async url => ({modelUrl:url}), preloadGltfNamedResources:async () => { checks.named++; }, areGltfNamedResourcesReady: () => true },
    './fixedGltfResources': { resolveFigureConfig:async url => { checks.configs++; return {gltf:url.endsWith('/config.json')}; } },
    'webgal-lovelive-gltf-renderer': { OffscreenCharacter:Actor, CharacterRenderSurface:Surface },
  });
  const state = (items) => ({figureLeft:'',figureCenter:'',figureRight:'',freeFigure:items.map(([key,url]) => ({key,name:url,basePosition:'center'})), live2dMotion:[],live2dExpression:[],live2dFocus:[]});
  const signal = () => new AbortController().signal;
  const take = (key,url,position='center') => {
    const runtime = api.takePreparedGltfCharacter(key,url,position,[0,0,1,1]);
    assert.ok(runtime, 'prepared resident must exist');
    displayed.set(key,{gltfRuntime:runtime}); return runtime;
  };
  const realPrepareScene = hooks.prepareScene;
  hooks.prepareScene = (input,state,signal) => realPrepareScene(scene(input.sceneUrl),state,signal);
  const realPrepareRestore = hooks.prepareRestore;
  hooks.prepareRestore = (input,state,line,signal) => realPrepareRestore(scene(input.sceneUrl),state,line,signal);
  return {api,hooks,actors,surfaces,displayed,state,signal,take,sceneData,C,sentence,checks,
    setMode(value) {mode=value;}, setPlan(value) {plan=value;}, failPrepare() {prepareFailure = Error('fixture preparation failed');},
    onPrepare(fn) {onPrepare=fn;},
    onCreate(fn) {onCreate=fn;},
  };
}
const a = '/a/config.json', b = '/b/config.json';

test('an exiting actor leaves the shared canvas available until the new actor finishes loading', async () => {
  const f = fixture(true);
  await f.hooks.prepareStage(f.state([['old', a]]), f.signal());
  const outgoing = f.take('old', a);
  const surface = outgoing.actor.surface;

  let finishCreate;
  const creating = new Promise(resolve => {
    f.onCreate(() => new Promise(finish => { finishCreate = finish; resolve(); }));
  });
  const replacement = f.hooks.prepareStage(f.state([['new', b]]), f.signal());
  await creating;
  assert.equal(f.actors[1].surface, surface);
  outgoing.dispose();
  f.displayed.delete('old');
  finishCreate();

  await replacement;
  assert.equal(outgoing.actor.disposed, true);
  const incoming = f.take('new', b);
  assert.equal(incoming.isReady, true);
  assert.equal(surface.disposed, false);
  incoming.dispose();
  assert.equal(surface.disposed, true, 'the last exit reclaims the shared canvas');
});

test('an unfinished replacement releases its shared canvas after failure, abort or scene release', async () => {
  for (const reason of ['load failure', 'abort', 'scene release']) {
    const f = fixture(true), controller = new AbortController();
    await f.hooks.prepareStage(f.state([['old', a]]), f.signal());
    const outgoing = f.take('old', a);
    const surface = outgoing.actor.surface;
    let finishCreate, rejectCreate;
    const creating = new Promise(resolve => {
      f.onCreate(() => new Promise((finish, reject) => {
        finishCreate = finish;
        rejectCreate = reject;
        resolve();
      }));
    });
    const replacement = f.hooks.prepareStage(f.state([['new', b]]), controller.signal);
    await creating;
    assert.equal(f.actors[1].surface, surface);
    outgoing.dispose();
    f.displayed.delete('old');
    if (reason === 'scene release') f.hooks.releaseScene();
    if (reason === 'abort') controller.abort();
    assert.equal(surface.disposed, false, reason);
    if (reason === 'load failure') rejectCreate(new Error(reason));
    else finishCreate();
    await assert.rejects(replacement, reason === 'load failure' ? /load failure/ : { name: 'AbortError' });
    assert.equal(surface.disposed, true, reason);
    assert.ok(f.actors.every(actor => actor.disposed), reason);
    f.onCreate(undefined);
    await f.hooks.prepareStage(f.state([['new', b]]), f.signal());
    assert.equal(f.take('new', b).isReady, true, reason);
  }
});

test('scene entry anchors shared future groups to actors retained in the first committed stage', async () => {
  const f=fixture(),c='/c/config.json',d='/d/config.json';
  const show=(key,url)=>f.sentence(f.C.changeFigure,url,{id:key,next:true});
  const pause=()=>f.sentence(f.C.say,'pause');
  f.setPlan({sentenceList:[show('a',a),show('b',b),show('d',d),pause(),show('d',''),show('c',c),pause()]});
  await f.hooks.prepareScene({sceneUrl:'scene.txt'},f.state([]),f.signal());
  const previous=f.state([['a',a],['b',b],['c',c]]);
  await f.hooks.prepareStage(previous,f.signal());
  f.take('a',a);const retainedB=f.take('b',b),retainedC=f.take('c',c);
  f.setPlan({sentenceList:[show('a',''),show('d',d),pause(),show('c',''),show('a',a),pause()]});
  await f.hooks.prepareScene({sceneUrl:'next.txt'},previous,f.signal());
  f.sceneData.currentScene.sceneUrl='next.txt';f.sceneData.currentSentenceId=3;
  const count=f.actors.length;
  const first=f.state([['b',b],['c',c],['d',d]]);
  assert.equal(f.hooks.tryPrepareStage(first,f.signal()),true,'first scene group must already be ready');
  const next=f.take('d',d);
  assert.notEqual(next.actor.surface,retainedB.actor.surface);
  assert.notEqual(next.actor.surface,retainedC.actor.surface);
  assert.equal(f.actors.length,count,'a retained actor must not strand the preheated newcomer');
});

test('scene entry refreshes a reused hidden actor for its new initial motion before playback', async () => {
  const f=fixture();
  const show=(key,url,motion)=>f.sentence(f.C.changeFigure,url,{id:key,next:true,motion});
  const pause=()=>f.sentence(f.C.say,'pause');
  f.setPlan({sentenceList:[show('actor',a,'old'),pause(),show('actor',''),show('other',b,''),pause()]});
  await f.hooks.prepareScene({sceneUrl:'scene.txt'},f.state([]),f.signal());
  const previous=f.state([['other',b]]);await f.hooks.prepareStage(previous,f.signal());
  const active=f.take('other',b),count=f.actors.length;
  f.setPlan({sentenceList:[pause(),show('other',''),show('actor',a,'new'),pause()]});
  await f.hooks.prepareScene({sceneUrl:'next.txt'},previous,f.signal());
  f.sceneData.currentScene.sceneUrl='next.txt';f.sceneData.currentSentenceId=4;
  const next=f.state([['actor',a]]);next.live2dMotion=[{target:'actor',motion:'new'}];
  assert.equal(f.hooks.tryPrepareStage(next,f.signal()),true,'new scene commands must be prepared before the actor enters');
  assert.equal(f.actors.length,count);
  assert.equal(active.isActive,true,'preparation must restore the currently displayed canvas occupant');
  f.take('actor',a);
  assert.equal(active.isActive,false,'the departing occupant suspends only when the replacement commits');
});

test('scene entry retains displayed runtimes while preheating the next scene', async () => {
  const f = fixture(), stage = f.state([['actor', a]]);
  await f.hooks.prepareStage(stage, f.signal());
  const active = f.take('actor', a);
  active.elapsed = 17;
  f.setPlan({sentenceList:[f.sentence(f.C.say,'retained'),
    f.sentence(f.C.changeFigure,b,{id:'actor'}),f.sentence(f.C.say,'future')]});
  await f.hooks.prepareScene({sceneUrl:'next.txt'},stage,f.signal());
  await f.hooks.prepareStage(stage,f.signal());
  assert.equal(f.api.hasPreparedGltfCharacter('actor',a,'center',[0,0,1,1]),false,
    'stage synchronization must not replace the existing Pixi container');
  assert.equal(f.actors.filter(actor=>actor.sourceUrl===a).length,1);
  assert.equal(active.elapsed,17);
  assert.equal(active.isActive,true);
  assert.equal(active.actor.surface.active,active.actor);
  assert.ok(f.actors.some(actor=>actor.sourceUrl===b&&!actor.disposed),'future models remain preheated');
});

test('changing loading mode retains displayed runtimes in both directions', async () => {
  for (const mode of ['scene','on-demand']) {
    const f=fixture(), stage=f.state([['actor',a]]);
    f.setMode(mode);
    await f.hooks.prepareStage(stage,f.signal());
    const active=f.take('actor',a);
    f.setMode(mode==='scene'?'on-demand':'scene');
    await f.hooks.prepareStage(stage,f.signal());
    assert.equal(f.api.hasPreparedGltfCharacter('actor',a,'center',[0,0,1,1]),false);
    assert.equal(f.actors.length,1);
    assert.equal(active.isActive,true);
    active.dispose();
    f.hooks.releaseScene();
    assert.equal(active.actor.disposed,true,'retained residents still release correctly');
  }
});

test('cancelled scene entry preserves the displayed runtime and supports retry', async () => {
  const f=fixture(),stage=f.state([['actor',a]]);
  await f.hooks.prepareStage(stage,f.signal());
  const active=f.take('actor',a),controller=new AbortController();
  f.setPlan({sentenceList:[f.sentence(f.C.say,'retained'),
    f.sentence(f.C.changeFigure,b,{id:'actor'}),f.sentence(f.C.say,'future')]});
  f.onCreate(()=>controller.abort());
  await assert.rejects(f.hooks.prepareScene({sceneUrl:'next.txt'},stage,controller.signal),/Cancelled/);
  assert.equal(active.actor.disposed,false);
  assert.equal(active.actor.surface.active,active.actor);
  f.onCreate(undefined);
  await f.hooks.prepareScene({sceneUrl:'next.txt'},stage,f.signal());
  await f.hooks.prepareStage(stage,f.signal());
  assert.equal(f.api.hasPreparedGltfCharacter('actor',a,'center',[0,0,1,1]),false);
});

test('restoring the current scene or another scene reuses the displayed group without GPU preparation', async () => {
  const f = fixture();
  const items = Array.from({length:8}, (_, i) => [`actor${i}`, `/actor${i}/config.json`]);
  const stage = f.state(items);
  await f.hooks.prepareStage(stage, f.signal());
  const runtimes = items.map(([key,url]) => f.take(key,url));
  f.setPlan({sentenceList:[f.sentence(f.C.say,'current'),f.sentence(f.C.say,'next')]});
  for (const sceneUrl of ['scene.txt','another.txt']) {
    const preparations = f.actors.map(actor => actor.prepared);
    await f.hooks.prepareRestore({sceneUrl},stage,1,f.signal());
    assert.equal(f.actors.length,8);
    assert.deepEqual(f.actors.map(actor => actor.prepared),preparations);
    assert.ok(runtimes.every(runtime => runtime.isActive && !runtime.actor.disposed));
  }
});

test('restoration preloads only reachable future models, retaining an unchanged actor', async () => {
  const f = fixture(), stage = f.state([['actor',a]]);
  await f.hooks.prepareStage(stage,f.signal());
  const active = f.take('actor',a);
  f.setPlan({sentenceList:[f.sentence(f.C.changeFigure,'/past/config.json',{id:'past'}),
    f.sentence(f.C.say,'past'),f.sentence(f.C.say,'saved'),
    f.sentence(f.C.changeFigure,b,{id:'actor'}),f.sentence(f.C.say,'future')]});
  await f.hooks.prepareRestore({sceneUrl:'scene.txt'},stage,3,f.signal());
  assert.equal(f.actors.length,2);
  assert.ok(f.actors.every(actor => actor.sourceUrl !== '/past/config.json'));
  assert.equal(active.actor.surface.active,active.actor);
  assert.equal(active.isActive,true);
  await f.hooks.prepareStage(f.state([['actor',b]]),f.signal());
  assert.equal(f.take('actor',b).actor,f.actors[1]);
});

test('cancelled restoration discards new residents and preserves the displayed group', async () => {
  const f = fixture(), stage = f.state([['actor',a]]);
  await f.hooks.prepareStage(stage,f.signal());
  const active = f.take('actor',a), controller = new AbortController();
  f.setPlan({batches:[[{key:'actor',figure:{url:b,position:'center',bounds:[0,0,1,1]}}]]});
  f.onCreate(() => controller.abort());
  await assert.rejects(f.hooks.prepareRestore({sceneUrl:'next.txt'},stage,0,controller.signal),/Cancelled/);
  assert.equal(active.actor.disposed,false);
  assert.equal(active.isActive,true);
  assert.equal(active.actor.surface.active,active.actor);
  assert.ok(f.actors.slice(1).every(actor => actor.disposed));
});

test('rewinding protects future residents from the old cursor and prepares changed commands without changing the displayed pose', async () => {
  const f=fixture(), stage=f.state([['actor',a]]);
  f.setPlan({batches:[[{key:'actor',figure:{url:a,position:'center',bounds:[0,0,1,1],motion:'old'}}],
    [{key:'actor',figure:{url:b,position:'center',bounds:[0,0,1,1]}}]]});
  await f.hooks.prepareScene({sceneUrl:'scene.txt'},f.state([]),f.signal());
  stage.live2dMotion=[{target:'actor',motion:'old'}];
  await f.hooks.prepareStage(stage,f.signal()); const active=f.take('actor',a);
  f.sceneData.currentSentenceId=100;
  const restored=f.state([['actor',a]]); restored.live2dMotion=[{target:'actor',motion:'new'}];
  f.setPlan({sentenceList:[f.sentence(f.C.say,'earlier'),f.sentence(f.C.changeFigure,b,{id:'actor'}),f.sentence(f.C.say,'later')]});
  await f.hooks.prepareRestore({sceneUrl:'scene.txt'},restored,1,f.signal());
  assert.equal(f.actors.length,2);
  assert.equal(active.motion,'old','saved commands become visible only when the stage commits');
  assert.equal(f.actors[1].disposed,false,'the old cursor must not evict a future resident while rewinding');
});

test('failed restored-stage preparation releases only new actors and allows retry', async () => {
  const f=fixture(); await f.hooks.prepareStage(f.state([['actor',a]]),f.signal());
  const active=f.take('actor',a);
  const restored=f.state([['actor',b]]); restored.live2dMotion=[{target:'actor',motion:'saved'}];
  f.setPlan({sentenceList:[f.sentence(f.C.changeFigure,b,{id:'actor',motion:'future'}),f.sentence(f.C.say,'future')]});
  f.failPrepare();
  await assert.rejects(f.hooks.prepareRestore({sceneUrl:'new.txt'},restored,0,f.signal()),/fixture preparation failed/);
  assert.equal(active.actor.disposed,false); assert.equal(active.isActive,true);
  assert.equal(active.actor.surface.active,active.actor);
  assert.ok(f.actors.slice(1).every(actor=>actor.disposed));
  await f.hooks.prepareRestore({sceneUrl:'new.txt'},restored,0,f.signal());
  assert.ok(f.api.hasPreparedGltfCharacter('actor',b,'center',[0,0,1,1]));
});

test('unchanged nine-actor dialogue and textbox changes reuse readiness without resource checks in both modes', async () => {
  for (const mode of ['scene', 'on-demand']) {
    const f = fixture(); f.setMode(mode);
    const items = Array.from({length:9}, (_, i) => [`actor${i}`, `/actor${i}/config.json`]);
    const stage = f.state(items);
    await f.hooks.prepareStage(stage, f.signal());
    for (const [key, url] of items) f.take(key, url);
    const before = {...f.checks};
    for (const showTextBox of [true, false, true]) {
      assert.equal(f.hooks.tryPrepareStage({...stage, showTextBox}, f.signal()), true);
    }
    assert.deepEqual(f.checks, before, `${mode}: no config or named-resource check is needed`);
    assert.ok(f.actors.every(actor => actor.prepared === 1));
  }
});

test('scene initialization readiness is reused for the first appearance without a second GPU preparation', async () => {
  const f = fixture();
  f.setPlan({batches:[[{key:'actor',figure:{url:a,position:'center',bounds:[0,0,1,1],motion:'',expression:''}}]]});
  await f.hooks.prepareScene({sceneUrl:'scene.txt'}, f.state([]), f.signal());
  const before = {...f.checks};
  assert.equal(f.hooks.tryPrepareStage(f.state([['actor',a]]), f.signal()), true);
  assert.equal(f.take('actor',a).actor, f.actors[0]);
  assert.deepEqual(f.checks, before);
  assert.equal(f.actors[0].prepared, undefined, 'create already prepares its initial state');
});

test('editor calculation reset reuses displayed actors in both loading modes', async () => {
  for (const mode of ['scene', 'on-demand']) {
    const f = fixture(); f.setMode(mode);
    const stage = f.state([['actor', a]]);
    await f.hooks.prepareStage(stage, f.signal());
    const displayed = f.take('actor', a);
    let calculationReset = false, previewClosed = false;
    const {resetStage} = moduleFrom('Core/controller/stage/resetStage.ts', {
      'lodash/cloneDeep': {default: require('lodash/cloneDeep')},
      '@/Core/controller/gamePlay/nextSentence': {cancelPendingForward() {}},
      '@/Core/util/sceneCharacterLoading': {releaseSceneCharacters: () => f.hooks.releaseScene()},
      '@/Core/WebGAL': {WebGAL: {
        backlogManager: {makeBacklogEmpty() {}}, sceneManager: {resetScene() {}},
        gameplay: {pixiStage: {removeAllAnimations() {}}, performController: {removeAllPerform() {}}, resetGamePlay() {}},
      }},
      '@/Core/Modules/stage/stageStateManager': {initState: {}, stageStateManager: {
        getCalculationStageState: () => ({GameVar: {}}),
        resetCalculationStageState() {calculationReset = true;},
        resetAllStageState() {},
      }},
      '@/Core/controller/gamePlay/fastSkip': {stopFast() {}},
      '@/Core/gameScripts/pixi/effectPreview': {closePixiEffectPreview() {previewClosed = true;}},
    });
    resetStage(true, true, {commitStageState: false});
    assert.equal(calculationReset && previewClosed, true);
    await f.hooks.prepareStage(stage, f.signal());
    assert.equal(f.actors.length, 1, `${mode}: unchanged preview must not create another model`);
    assert.equal(displayed.actor.disposed, false);
    assert.equal(displayed.isActive, true);
    resetStage(true); displayed.dispose();
    assert.equal(displayed.actor.disposed, true, 'normal scene release still disposes the model');
  }
});

test('stage restoration and reused preheated actors receive the current Focus before display',async()=>{
  const f=fixture();
  const first=f.state([['actor',a]]);first.live2dFocus=[{target:'actor',focus:{x:.4,y:-.3,instant:true}}];
  await f.hooks.prepareStage(first,f.signal());
  const actor=f.take('actor',a);
  assert.deepEqual(actor.focus,{x:.4,y:-.3,instant:true});
  actor.dispose();
  const next=f.state([['actor',a]]);next.live2dFocus=[{target:'actor',focus:{x:-.6,y:.2,instant:false}}];
  await f.hooks.prepareStage(next,f.signal());
  assert.equal(f.take('actor',a),actor);
  assert.deepEqual(actor.focus,{x:-.6,y:.2,instant:false});
});

test('scene preloads distinct characters in one slot and reuses actors when they return', async () => {
  const f = fixture();
  const figure = url => ({url,position:'center',bounds:[0,0,1,1],motion:'',expression:''});
  f.setPlan({named:[],batches:[[{key:'actor',figure:figure(a)}],[{key:'actor',figure:figure(b)}],[{key:'actor',figure:figure(a)}]]});
  await f.hooks.prepareScene({sceneUrl:'scene.txt'}, f.state([]), f.signal());
  assert.equal(f.actors.length,2); assert.equal(f.surfaces.length,1);
  await f.hooks.prepareStage(f.state([['actor',a]]),f.signal());
  const first = f.take('actor',a); first.dispose();
  await f.hooks.prepareStage(f.state([['actor',b]]),f.signal()); f.take('actor',b).dispose();
  await f.hooks.prepareStage(f.state([['actor',a]]),f.signal());
  assert.equal(f.take('actor',a),first);
  assert.equal(f.actors.length,2); assert.equal(f.surfaces.length,1);
});

test('a newly inserted earlier target does not evict or duplicate the unchanged active actor', async () => {
  const f = fixture();
  await f.hooks.prepareStage(f.state([['existing',a]]),f.signal());
  const existing = f.take('existing',a);
  await f.hooks.prepareStage(f.state([['new',b],['existing',a]]),f.signal());
  assert.equal(f.actors.length,2,'new target needs one actor, unchanged target needs none');
  assert.equal(f.displayed.get('existing').gltfRuntime,existing);
  assert.equal(existing.isActive,true);
  assert.equal(existing.actor.disposed,false);
});

test('failed stage preparation preserves the active runtime and surface for cancellation', async () => {
  const f = fixture();
  await f.hooks.prepareStage(f.state([['actor',a]]),f.signal());
  const active = f.take('actor',a); f.failPrepare();
  await assert.rejects(f.hooks.prepareStage(f.state([['actor',b]]),f.signal()),/fixture preparation failed/);
  assert.equal(active.isActive,true,'previous committed runtime must resume after failure');
  assert.equal(active.actor.surface.active,active.actor);
  assert.equal(active.actor.disposed,false);
  assert.equal(f.api.hasPreparedGltfCharacter('actor',b,'center',[0,0,1,1]),false);
});

test('scene release waits for the active retiring actor and then releases its context', async () => {
  const f = fixture();
  await f.hooks.prepareStage(f.state([['actor',a]]),f.signal());
  const active = f.take('actor',a), surface = active.actor.surface;
  f.setPlan({named:[],batches:[]});
  await f.hooks.prepareScene({sceneUrl:'next.txt'},f.state([]),f.signal());
  assert.equal(surface.disposed,false,'active retiring actor retains its context');
  f.sceneData.currentScene.sceneUrl='next.txt';
  f.sceneData.currentSentenceId=1;
  active.dispose();
  assert.equal(surface.disposed,true); assert.equal(active.actor.disposed,true);
});

test('on-demand disposed residents are not retained and have no live context', async () => {
  const f = fixture(); f.setMode('on-demand');
  await f.hooks.prepareStage(f.state([['actor',a]]),f.signal());
  const active = f.take('actor',a), surface = active.actor.surface;
  active.dispose();
  assert.equal(surface.disposed,true); assert.equal(active.actor.disposed,true);
  await f.hooks.prepareStage(f.state([['actor',a]]),f.signal());
  assert.notEqual(f.take('actor',a),active);
});

test('aborting replacement preparation resumes the previously committed actor', async () => {
  const f = fixture();
  await f.hooks.prepareStage(f.state([['actor',a]]),f.signal());
  const active = f.take('actor',a), controller = new AbortController();
  f.onPrepare(() => controller.abort());
  await assert.rejects(f.hooks.prepareStage(f.state([['actor',b]]),controller.signal), {name:'AbortError'});
  assert.equal(active.isActive,true);
  assert.equal(active.actor.surface.active,active.actor);
  assert.equal(active.actor.disposed,false);
  assert.equal(f.actors.filter(actor => !actor.disposed).length,1);
});

test('switching loading mode retains the displayed actor and releases it when actually replaced', async () => {
  const f = fixture();
  await f.hooks.prepareStage(f.state([['actor',a]]),f.signal());
  const active = f.take('actor',a);
  f.setMode('on-demand');
  await f.hooks.prepareStage(f.state([['actor',a]]),f.signal());
  assert.equal(f.api.hasPreparedGltfCharacter('actor',a,'center',[0,0,1,1]),false);
  assert.equal(active.isActive,true);
  assert.equal(active.actor.disposed,false);
  assert.equal(f.actors.length,1);
  await f.hooks.prepareStage(f.state([['actor',b]]),f.signal());
  const rebound = f.take('actor',b);
  active.dispose();
  assert.equal(active.actor.disposed,true);
  assert.equal(rebound.actor.surface.disposed,false,'the replacement still owns the shared context');
  assert.equal(f.actors.filter(actor => !actor.disposed).length,1);
  assert.equal(f.displayed.get('actor').gltfRuntime,rebound);
});

test('active motion changes preload inputs without modifying the displayed pose before commit', async () => {
  const f = fixture();
  await f.hooks.prepareStage(f.state([['actor',a]]),f.signal());
  const active = f.take('actor',a), next = f.state([['actor',a]]);
  next.live2dMotion = [{target:'actor',motion:'next'}];
  next.live2dExpression = [{target:'actor',expression:'smile'}];
  await f.hooks.prepareStage(next,f.signal());
  assert.equal(active.motion,''); assert.equal(active.expression,'');
  assert.equal(active.isActive,true);
  assert.equal(f.api.hasPreparedGltfCharacter('actor',a,'center',[0,0,1,1]),false);
  assert.equal(f.actors.length,1);
});

test('failed new-slot preparation releases its empty context and preserves the original active slot', async () => {
  const f = fixture();
  await f.hooks.prepareStage(f.state([['existing',a]]),f.signal());
  const active = f.take('existing',a); f.failPrepare();
  await assert.rejects(f.hooks.prepareStage(f.state([['existing',a],['new',b]]),f.signal()),/fixture preparation failed/);
  assert.equal(active.isActive,true);
  assert.equal(active.actor.surface.disposed,false);
  assert.equal(f.surfaces.filter(surface => !surface.disposed).length,1,'empty temporary context must be released');
  assert.equal(f.actors.filter(actor => !actor.disposed).length,1);
});

test('real reused runtime revives before awaiting async motion and includes commands arriving during prepare', async () => {
  const {GltfCharacterRuntime} = moduleFrom('Core/Modules/gltf/gltfCharacter.ts', {'./fixedGltfResources':{}, '@/store/store':{webgalStore:{getState:()=>({userData:{optionData:{meshClothEnabled:false}}})}}});
  let resolveMotion, prepared = 0, released = 0;
  const applied = [];
  const actor = {
    setMotion: async name => { await new Promise(resolve => {resolveMotion=resolve;}); applied.push(name); },
    setExpression: async name => {applied.push(name);},
    prepare: async () => {prepared++;},
  };
  const runtime = new GltfCharacterRuntime(actor,{motion:'',expression:''},() => {released++;});
  runtime.dispose(); assert.equal(released,1);
  runtime.activate(); runtime.suspend(); runtime.setMotion('next');
  const pending = runtime.prepare();
  await Promise.resolve();
  assert.equal(prepared,0,'actor prepare cannot run ahead of motion decoding');
  runtime.setExpression('smile');
  resolveMotion(); await pending;
  assert.deepEqual(applied,['next','smile']);
  assert.ok(prepared>=1);
  assert.equal(runtime.isActive,false,'hidden preparation must not start the ticker');
  runtime.activate(); assert.equal(runtime.isActive,true);
});

test('static last-use releases inactive residents but waits for the active exit owner', async () => {
  const f = fixture();
  const figure = url => ({url,position:'center',bounds:[0,0,1,1],motion:'',expression:''});
  f.setPlan({named:[],batches:[[{key:'actor',figure:figure(a)}],[{key:'actor',figure:figure(b)}],[]]});
  await f.hooks.prepareScene({sceneUrl:'scene.txt'},f.state([]),f.signal());
  await f.hooks.prepareStage(f.state([['actor',b]]),f.signal());
  const active = f.take('actor',b);
  f.sceneData.currentSentenceId=10;
  await f.hooks.prepareStage(f.state([]),f.signal());
  assert.equal(f.actors[0].disposed,true,'expired inactive model is released');
  assert.equal(active.actor.disposed,false,'committed exiting owner is not released early');
  assert.equal(active.actor.surface.disposed,false);
  active.dispose();
  assert.equal(active.actor.disposed,true);
  assert.equal(active.actor.surface.disposed,true);
});

test('matching selects the alternate resident slot instead of constructing a duplicate actor', async () => {
  const f = fixture();
  const figure = url => ({url,position:'center',bounds:[0,0,1,1],motion:'',expression:''});
  f.setPlan({named:[],batches:[[{key:'b',figure:figure(b)}],[{key:'a',figure:figure(a)}],[{key:'b',figure:figure(b)},{key:'a',figure:figure(a)}]]});
  await f.hooks.prepareScene({sceneUrl:'scene.txt'},f.state([]),f.signal());
  assert.equal(f.actors.length,3); assert.equal(f.surfaces.length,2);
  await f.hooks.prepareStage(f.state([['b',b],['a',a]]),f.signal());
  const first=f.take('b',b),second=f.take('a',a);
  assert.notEqual(first.actor.surface,second.actor.surface);
  assert.equal(f.actors.length,3,'reuse an alternative resident instead of allocating a fourth');
});

test('re-entry follows the planned spare slot despite a different free-figure order, preserving the next active actor', async () => {
  const f = fixture(), c = '/c/config.json';
  const show = (key, url) => f.sentence(f.C.changeFigure, url, {id:key,next:true});
  const pause = () => f.sentence(f.C.say, 'pause');
  f.setPlan({sentenceList:[show('a',a),show('b',b),pause(),show('a',''),show('c',c),pause(),
    show('b',''),show('a',a),pause(),show('a',''),show('c',''),pause(),
    show('a',a),show('c',c),pause(),show('c',''),show('b',b),pause()]});
  await f.hooks.prepareScene({sceneUrl:'scene.txt'},f.state([]),f.signal());
  const creations=f.actors.length;
  f.sceneData.currentSentenceId=15;
  assert.equal(f.hooks.tryPrepareStage(f.state([['c',c],['a',a]]),f.signal()),true);
  const cRuntime=f.take('c',c), aRuntime=f.take('a',a);
  assert.equal(aRuntime.actor.surface,f.surfaces[0], 'script slot wins over incidental free-figure list order');
  cRuntime.dispose(); f.displayed.delete('c');
  f.sceneData.currentSentenceId=18;
  await f.hooks.prepareStage(f.state([['a',a],['b',b]]),f.signal());
  assert.equal(f.actors.length,creations, 'the later character reuses its preheated actor');
  assert.equal(f.displayed.get('a').gltfRuntime,aRuntime, 'unchanged actors retain their animation and physics state');
  assert.equal(aRuntime.isActive,true);
  f.take('b',b);
  assert.equal(f.surfaces.length,2, 'the original context-sharing budget is retained');
});

test('changed motion preparation cannot bypass the planned slot and block the next actor', async () => {
  const f = fixture(), c = '/c/config.json';
  const show = (key, url, motion) => f.sentence(f.C.changeFigure, url, {id:key,next:true,motion});
  const pause = () => f.sentence(f.C.say, 'pause');
  f.setPlan({sentenceList:[show('a',a,'first'),show('b',b),pause(),show('a',''),show('c',c),pause(),
    show('b',''),show('a',a,'second'),pause(),show('a',''),show('c',''),pause(),
    show('a',a,'second'),show('c',c),pause(),show('c',''),show('b',b),pause()]});
  await f.hooks.prepareScene({sceneUrl:'scene.txt'},f.state([]),f.signal());
  const creations = f.actors.length;
  const stage = f.state([['c',c],['a',a]]);
  stage.live2dMotion = [{target:'a',motion:'second'}];
  f.sceneData.currentSentenceId = 15;
  await f.hooks.prepareStage(stage,f.signal());
  const cRuntime = f.take('c',c), active = f.take('a',a);
  assert.equal(active.actor.surface,f.surfaces[0]);
  cRuntime.dispose(); f.displayed.delete('c');
  f.sceneData.currentSentenceId = 18;
  const next = f.state([['a',a],['b',b]]);
  next.live2dMotion = stage.live2dMotion;
  await f.hooks.prepareStage(next,f.signal());
  assert.equal(f.actors.length,creations);
  assert.equal(f.displayed.get('a').gltfRuntime,active);
  f.take('b',b);
});

test('restoration maps whole future slot groups to reuse already preheated residents', async () => {
  const f = fixture(), c = '/c/config.json';
  const show = (key, url) => f.sentence(f.C.changeFigure, url, {id:key,next:true});
  const pause = () => f.sentence(f.C.say, 'pause');
  f.setPlan({sentenceList:[show('c',c),pause(),show('c',''),show('a',a),show('b',b),pause(),show('a',''),show('c',c),pause(),
    show('b',''),show('a',a),pause(),show('a',''),show('c',''),pause(),
    show('a',a),show('c',c),pause(),show('c',''),show('b',b),pause()]});
  await f.hooks.prepareScene({sceneUrl:'scene.txt'},f.state([]),f.signal());
  const creations = f.actors.length;
  f.sceneData.currentSentenceId = 18;
  const restored = f.state([['c',c],['a',a]]);
  await f.hooks.prepareRestore({sceneUrl:'scene.txt'},restored,18,f.signal());
  assert.equal(f.actors.length,creations,'all restored and future appearances already have compatible preheated copies');
  const cRuntime = f.take('c',c), active = f.take('a',a);
  cRuntime.dispose(); f.displayed.delete('c');
  f.sceneData.currentSentenceId = 21;
  await f.hooks.prepareStage(f.state([['a',a],['b',b]]),f.signal());
  assert.equal(f.actors.length,creations);
  assert.equal(f.displayed.get('a').gltfRuntime,active);
  f.take('b',b);
});

test('loading the same displayed stage keeps its existing future residency plan', async () => {
  const f = fixture(), c = '/c/config.json';
  const show = (key,url) => f.sentence(f.C.changeFigure,url,{id:key,next:true});
  const pause = () => f.sentence(f.C.say,'pause');
  f.setPlan({sentenceList:[show('a',a),show('b',b),pause(),show('a',''),show('c',c),pause(),
    show('b',''),show('a',a),pause()]});
  await f.hooks.prepareScene({sceneUrl:'scene.txt'},f.state([]),f.signal());
  f.sceneData.currentSentenceId = 3;
  await f.hooks.prepareStage(f.state([['a',a],['b',b]]),f.signal());
  f.take('a',a); f.take('b',b);
  const count = f.actors.length;
  await f.hooks.prepareRestore({sceneUrl:'scene.txt'},f.state([['b',b],['a',a]]),3,f.signal());
  assert.equal(f.actors.length,count,'same-stage restore must not regroup already-preheated future actors');
});

test('restoration selects its new layout before publishing the restored playback cursor', async () => {
  const f = fixture(), c = '/c/config.json';
  const show = (key,url) => f.sentence(f.C.changeFigure,url,{id:key,next:true});
  const pause = () => f.sentence(f.C.say,'pause');
  f.setPlan({sentenceList:[show('a',a),show('b',b),pause(),show('a',''),show('c',c),pause(),
    show('b',''),show('a',a),pause(),show('a',''),show('c',''),pause(),
    show('a',a),show('c',c),pause(),show('c',''),show('b',b),pause()]});
  await f.hooks.prepareScene({sceneUrl:'scene.txt'},f.state([]),f.signal());
  const count = f.actors.length;
  f.sceneData.currentSentenceId = 9;
  await f.hooks.prepareRestore({sceneUrl:'scene.txt'},f.state([['c',c],['a',a]]),15,f.signal());
  const cRuntime = f.take('c',c), aRuntime = f.take('a',a);
  cRuntime.dispose(); f.displayed.delete('c');
  f.sceneData.currentSentenceId = 18;
  await f.hooks.prepareStage(f.state([['a',a],['b',b]]),f.signal());
  assert.equal(f.actors.length,count,'the restored layout must not strand the preheated next actor');
  assert.equal(aRuntime.actor.surface,f.surfaces[0]);
  f.take('b',b);
});

test('restoration pauses the actual canvas occupant while an older exit instance is still retained', async () => {
  const f = fixture(), c = '/c/config.json';
  const figure = url => ({url,position:'center',bounds:[0,0,1,1],motion:'',expression:''});
  f.setPlan({batches:[[{key:'actor',figure:figure(a)}],[{key:'actor',figure:figure(b)}]]});
  await f.hooks.prepareScene({sceneUrl:'scene.txt'},f.state([]),f.signal());
  await f.hooks.prepareStage(f.state([['actor',a]]),f.signal());
  const exiting = f.take('actor',a);
  await f.hooks.prepareStage(f.state([['actor',b]]),f.signal());
  const displayed = f.take('actor',b);
  assert.equal(exiting.isActive,false);
  assert.equal(displayed.isActive,true);
  f.setPlan({batches:[[{key:'actor',figure:figure(b)}],[{key:'actor',figure:figure(c)}]]});
  f.onCreate(() => assert.equal(f.actors.at(-1).surface.active,null,'native surface forbids preparing over its displayed actor'));
  await f.hooks.prepareRestore({sceneUrl:'scene.txt'},f.state([['actor',b]]),0,f.signal());
  assert.equal(displayed.actor.surface.active,displayed.actor);
  assert.equal(displayed.isActive,true);
  assert.equal(exiting.isActive,false,'a retained exit instance must not be reactivated');
  const controller = new AbortController();
  f.sceneData.currentSentenceId = 1;
  f.setPlan({batches:[[{key:'actor',figure:figure(b)}],[{key:'actor',figure:figure('/d/config.json')}]]});
  f.onCreate(() => controller.abort());
  await assert.rejects(f.hooks.prepareRestore({sceneUrl:'scene.txt'},f.state([['actor',b]]),0,controller.signal),
    error => error.name === 'AbortError');
  assert.equal(displayed.actor.surface.active,displayed.actor);
  assert.equal(displayed.isActive,true);
  assert.equal(exiting.isActive,false,'cancelling restoration must not revive a retained exit instance');
});

test('failed stage preparation does not reactivate retained exit instances', async () => {
  const f = fixture(), c = '/c/config.json';
  await f.hooks.prepareStage(f.state([['actor',a]]),f.signal());
  const exiting = f.take('actor',a);
  await f.hooks.prepareStage(f.state([['actor',b]]),f.signal());
  const displayed = f.take('actor',b);
  f.failPrepare();
  await assert.rejects(f.hooks.prepareStage(f.state([['actor',c]]),f.signal()),/fixture preparation failed/);
  assert.equal(displayed.actor.surface.active,displayed.actor);
  assert.equal(displayed.isActive,true);
  assert.equal(exiting.isActive,false);
});

test('releaseScene drops inactive preloads immediately and retains an active context only until exit', async () => {
  const f=fixture();
  const figure=url=>({url,position:'center',bounds:[0,0,1,1],motion:'',expression:''});
  f.setPlan({named:[],batches:[[{key:'actor',figure:figure(a)}],[{key:'actor',figure:figure(b)}]]});
  await f.hooks.prepareScene({sceneUrl:'scene.txt'},f.state([]),f.signal());
  await f.hooks.prepareStage(f.state([['actor',a]]),f.signal());
  const active=f.take('actor',a);
  f.hooks.releaseScene();
  assert.equal(f.actors[1].disposed,true);
  assert.equal(active.actor.disposed,false);
  active.dispose();
  assert.equal(active.actor.disposed,true);
  assert.ok(f.surfaces.every(surface=>surface.disposed));
});

test('empty scene preparation has no actors or contexts', async () => {
  const f=fixture(); f.setPlan({sentenceList:[]});
  await f.hooks.prepareScene({sceneUrl:'empty.txt'},f.state([]),f.signal());
  assert.equal(f.actors.length,0); assert.equal(f.surfaces.length,0);
});

const figure = url => ({url,position:'center',bounds:[0,0,1,1],motion:'next',expression:'smile'});
test('on-demand lookahead prepares a hidden actor without interrupting the displayed actor, then consumes the same actor', async () => {
  const f=fixture(); f.setMode('on-demand');
  await f.hooks.prepareStage(f.state([['existing',a]]),f.signal());
  const active=f.take('existing',a);
  await f.api.prewarmGltfPredictions([[{key:'new',figure:figure(b)}]]);
  assert.equal(f.actors.length,2);
  assert.equal(active.isActive,true); assert.equal(active.actor.surface.active,active.actor);
  assert.equal(f.actors[1].prepared,1,'background actor must actually prepare');
  await f.hooks.prepareStage(f.state([['existing',a],['new',b]]),f.signal());
  assert.equal(f.take('new',b).actor,f.actors[1]); assert.equal(f.actors.length,2);
});
test('outdated predictions and reset release hidden GPU residents', async () => {
  const f=fixture(); f.setMode('on-demand');
  await f.api.prewarmGltfPredictions([[{key:'new',figure:figure(b)}]]);
  await f.api.prewarmGltfPredictions([]);
  assert.equal(f.actors[0].disposed,true); assert.equal(f.surfaces[0].disposed,true);
  await f.api.prewarmGltfPredictions([[{key:'new',figure:figure(b)}]]);
  f.hooks.releaseScene();
  assert.ok(f.actors.every(actor=>actor.disposed));
});

test('reset during asynchronous background creation disposes the late actor and its context', async () => {
  const f=fixture(); f.setMode('on-demand'); let finish;
  f.onCreate(()=>new Promise(resolve=>{finish=resolve;}));
  const pending=f.api.prewarmGltfPredictions([[{key:'new',figure:figure(b)}]]);
  while (!finish) await Promise.resolve();
  f.hooks.releaseScene(); finish(); await pending;
  assert.ok(f.actors.every(actor=>actor.disposed)); assert.ok(f.surfaces.every(surface=>surface.disposed));
});
test('foreground waits for an in-flight background actor instead of creating a duplicate', async () => {
  const f=fixture(); f.setMode('on-demand'); let finish;
  f.onCreate(()=>new Promise(resolve=>{finish=resolve;}));
  const warm=f.api.prewarmGltfPredictions([[{key:'new',figure:{...figure(b),motion:'',expression:''}}]]);
  while (!finish) await Promise.resolve();
  const gate=f.hooks.prepareStage(f.state([['new',b]]),f.signal());
  finish(); await warm; await gate;
  assert.equal(f.take('new',b).actor,f.actors[0]); assert.equal(f.actors.length,1);
  assert.equal(f.actors[0].prepared,1,'matching warmed commands need no second prepare');
});

test('foreground missing actor takes priority over remaining speculative actors', async () => {
  const f=fixture(); f.setMode('on-demand'); let finishFirst, finishLater;
  f.onCreate(() => {
    const url=f.actors.at(-1).sourceUrl;
    if(url===a) return new Promise(resolve=>{finishFirst=resolve;});
    if(url===b) return new Promise(resolve=>{finishLater=resolve;});
  });
  const warm=f.api.prewarmGltfPredictions([[{key:'first',figure:figure(a)},{key:'later',figure:figure(b)}]]);
  while(!finishFirst) await Promise.resolve();
  let committed=false;
  const gate=f.hooks.prepareStage(f.state([['needed','/needed/config.json']]),f.signal()).then(()=>{committed=true;});
  for(let i=0;i<30;i++) await Promise.resolve();
  finishFirst();
  while(!finishLater) await Promise.resolve();
  assert.equal(committed,true,'foreground must not wait for the second speculative actor');
  assert.equal(f.take('needed','/needed/config.json').actor.sourceUrl,'/needed/config.json');
  finishLater(); await warm; await gate;
});
test('failed background preparation releases hidden resources, preserves active playback and can retry', async () => {
  const f=fixture(); f.setMode('on-demand');
  await f.hooks.prepareStage(f.state([['existing',a]]),f.signal()); const active=f.take('existing',a);
  f.failPrepare();
  await assert.rejects(f.api.prewarmGltfPredictions([[{key:'new',figure:figure(b)}]]),/fixture preparation failed/);
  assert.equal(active.isActive,true); assert.equal(active.actor.surface.active,active.actor);
  assert.equal(f.actors.filter(actor=>!actor.disposed).length,1);
  await f.api.prewarmGltfPredictions([[{key:'new',figure:figure(b)}]]);
  assert.equal(f.actors.filter(actor=>!actor.disposed).length,2);
});
test('background lookahead skips native Live2D and leaves active motion and expression untouched', async () => {
  const f=fixture(); f.setMode('on-demand');
  await f.hooks.prepareStage(f.state([['existing',a]]),f.signal()); const active=f.take('existing',a);
  await f.api.prewarmGltfPredictions([[{key:'existing',figure:figure(a)},{key:'live2d',figure:figure('/native/model.json')}]]);
  assert.equal(f.actors.length,1); assert.equal(active.motion,''); assert.equal(active.expression,'');
  assert.equal(active.isActive,true);
});
test('current actors and ordinary dialogue do not wait for an unrelated slow background actor', async () => {
  const f=fixture(); f.setMode('on-demand');
  await f.hooks.prepareStage(f.state([['existing',a]]),f.signal()); const active=f.take('existing',a);
  let finish; f.onCreate(()=>new Promise(resolve=>{finish=resolve;}));
  const warm=f.api.prewarmGltfPredictions([[{key:'new',figure:figure(b)}]]);
  while (!finish) await Promise.resolve();
  const next=f.state([['existing',a]]); next.live2dMotion=[{target:'existing',motion:'new-motion'}];
  let committed=false;
  const gate=f.hooks.prepareStage(next,f.signal()).then(()=>{committed=true;});
  for (let i=0;i<30&&!committed;i++) await Promise.resolve();
  assert.equal(committed,true,'unchanged actors must not queue behind a future GPU warmup');
  assert.equal(active.isActive,true); assert.equal(active.motion,'');
  finish(); await warm; await gate;
});
test('ready branch commits while the other branch prepares and survives its failure', async () => {
  const f=fixture(); f.setMode('on-demand'); let finish;
  f.onPrepare(actor=> {if(actor===f.actors[1]) return new Promise(resolve=>{finish=resolve;});});
  const warm=f.api.prewarmGltfPredictions([[{key:'a',figure:{...figure(a),motion:'',expression:''}}],[{key:'b',figure:figure(b)}]]);
  const failed=assert.rejects(warm,/fixture preparation failed/);
  while (!finish) await Promise.resolve();
  let ready=false;
  const gate=f.hooks.prepareStage(f.state([['a',a]]),f.signal()).then(()=>{ready=true;});
  for(let i=0;i<30&&!ready;i++) await Promise.resolve();
  assert.equal(ready,true,'ready choice must not wait for another branch');
  f.failPrepare(); finish(); await failed; await gate;
  assert.equal(f.actors[0].disposed,false,'reserved ready branch survives unrelated failure');
  assert.equal(f.take('a',a).actor,f.actors[0]);
});
test('ready reservation survives an outdated background prediction, and cancellation retains the old picture', async () => {
  const f=fixture(); f.setMode('on-demand');
  await f.hooks.prepareStage(f.state([['existing',a]]),f.signal()); const active=f.take('existing',a);
  await f.api.prewarmGltfPredictions([[{key:'new',figure:{...figure(b),motion:'',expression:''}}]]);
  const controller=new AbortController();
  await f.hooks.prepareStage(f.state([['new',b]]),controller.signal);
  await f.api.prewarmGltfPredictions([]);
  assert.equal(f.actors[1].disposed,false,'prediction cleanup preserves the stage reservation');
  controller.abort();
  assert.equal(f.api.hasPreparedGltfCharacter('new',b,'center',[0,0,1,1]),false);
  assert.equal(f.actors[1].disposed,true,'cancelled reservation no longer needed by prediction is released');
  assert.equal(active.isActive,true); assert.equal(active.actor.surface.active,active.actor);
  f.hooks.releaseScene(); assert.equal(f.actors[1].disposed,true);
});

test('preview jumps and live edits release obsolete actors after their exits', async () => {
  const f = fixture();
  const hidden = '/hidden/config.json';
  f.setPlan({batches: [
    [{key:'lead', figure:{url:a}}],
    [{key:'lead', figure:{url:hidden}}],
  ]});
  await f.hooks.prepareScene({sceneUrl:'scene.txt'}, f.state([]), f.signal());
  await f.hooks.prepareStage(f.state([['lead', a]]), f.signal());
  let previous = f.take('lead', a);
  for (const [sceneUrl, url] of [['other.txt', b], ['other.txt', '/edited/config.json']]) {
    f.sceneData.currentScene = {sceneUrl};
    f.sceneData.currentSentenceId = 1;
    const state = f.state([['lead', url]]);
    await f.hooks.prepareStage(state, f.signal());
    const next = f.take('lead', url);
    f.hooks.commitPreview({sceneUrl, sentenceList:[]}, state, 1);
    assert.equal(previous.actor.disposed, false, 'exit still owns its actor');
    previous.dispose();
    assert.equal(previous.actor.disposed, true);
    assert.equal(next.actor.disposed, false);
    assert.equal(f.actors.filter(actor => !actor.disposed).length, 1);
    previous = next;
  }
});

test('scene entry releases unused hidden GPU actors before creating new ones', async () => {
  const f = fixture();
  f.setPlan({batches:[[{key:'lead', figure:{url:a}}]]});
  await f.hooks.prepareScene({sceneUrl:'scene.txt'}, f.state([]), f.signal());
  const old = f.actors[0];
  f.setPlan({batches:[[{key:'lead', figure:{url:b}}]]});
  f.onCreate(() => assert.equal(old.disposed, true));
  await f.hooks.prepareScene({sceneUrl:'next.txt'}, f.state([]), f.signal());
  assert.equal(f.actors.length, 2);
});

test('each retired actor releases its GPU surface as soon as its own exit finishes', async () => {
  const f = fixture();
  const state = f.state([['left', a], ['right', b]]);
  await f.hooks.prepareStage(state, f.signal());
  const left = f.take('left', a), right = f.take('right', b);
  f.hooks.releaseScene();
  left.dispose();
  assert.equal(left.actor.surface.disposed, true);
  assert.equal(right.actor.surface.disposed, false);
  right.dispose();
  assert.equal(right.actor.surface.disposed, true);
});

test('switching loading modes on an empty stage releases the previous preload set', async () => {
  const f = fixture();
  f.setPlan({batches:[[{key:'lead', figure:{url:a}}]]});
  await f.hooks.prepareScene({sceneUrl:'scene.txt'}, f.state([]), f.signal());
  f.setMode('on-demand');
  assert.equal(f.hooks.tryPrepareStage(f.state([]), f.signal()), true);
  assert.equal(f.actors[0].disposed, true);
  assert.equal(f.surfaces[0].disposed, true);
});


test('offline event replay releases each retired actor without clearing the remaining stage', async () => {
  const f=fixture(true),c='/c/config.json';
  await f.hooks.prepareStage(f.state([['left',a],['right',b]]),f.signal());
  const left=f.take('left',a),right=f.take('right',b);
  const oldSurface=left.actor.surface;
  await f.hooks.prepareStage(f.state([['right',b]]),f.signal());
  assert.equal(left.actor.disposed,false,'outgoing actor remains drawable until its fade ends');
  left.dispose();f.displayed.delete('left');
  assert.equal(left.actor.disposed,true);
  assert.equal(oldSurface.disposed,true,'unoccupied surface does not wait for unrelated active actors');
  assert.equal(right.actor.disposed,false);
  await f.hooks.prepareStage(f.state([['right',b],['new',c]]),f.signal());
  const next=f.take('new',c);
  await f.hooks.prepareStage(f.state([['right',b],['left',a]]),f.signal());
  const returning=f.take('left',a);assert.notEqual(returning.actor,left.actor);
  next.dispose();assert.equal(next.actor.disposed,true);
  assert.equal(right.actor.disposed,false);
  returning.dispose();right.dispose();f.hooks.releaseScene();
  assert.equal(f.actors.every(actor=>actor.disposed),true);
  assert.equal(f.surfaces.every(surface=>surface.disposed),true);
});

test('offline export never creates speculative GPU actors for future dialogue',async()=>{
 const f=fixture(true);
 await f.api.prewarmGltfPredictions([[{key:'future',figure:{url:a,motion:'',expression:''}}]]);
 assert.equal(f.actors.length,0);
});


test('disposing an outgoing actor preserves a shared canvas still used by its replacement', async()=>{
 const f=fixture(),c='/c/config.json';
 f.setPlan({batches:[[{key:'left',figure:{url:a}},{key:'right',figure:{url:b}}],
  [{key:'left',figure:{url:c}},{key:'right',figure:{url:b}}]],named:[]});
 await f.hooks.prepareScene({sceneUrl:'scene.txt'},f.state([]),f.signal());
 await f.hooks.prepareStage(f.state([['left',a],['right',b]]),f.signal());
 const outgoing=f.take('left',a),other=f.take('right',b);
 f.setMode('on-demand');
 await f.hooks.prepareStage(f.state([['left',c],['right',b]]),f.signal());
 const next=f.take('left',c),shared=outgoing.actor.surface;
 assert.equal(next.actor.surface,shared);
 outgoing.dispose();assert.equal(outgoing.actor.disposed,true);
 assert.equal(shared.disposed,false);assert.equal(next.actor.disposed,false);assert.equal(other.actor.disposed,false);
 next.dispose();assert.equal(shared.disposed,true);assert.equal(other.actor.disposed,false);
 other.dispose();f.hooks.releaseScene();
});

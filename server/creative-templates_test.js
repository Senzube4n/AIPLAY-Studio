import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { FIT_STATES } from './fit.js';
import { makeCreativeTemplate as make, validateCreativeTemplate as validate, previewCreativeTemplate as preview, createCreativeTemplates } from './creative-templates.js';
import { MODEL_PROFILES } from '../shared/model-profiles.js';
import { musicTemplateSettings, templateFormFields, assertTemplateFields } from '../web/template-forms.js';
const reference=()=>make({name:'Electronic reference',preferredLocation:'runpod',selection:{music:'ace15-xl-sft'}});
test('portable round trip retains four pinned artifacts and exact workflow; history never establishes current readiness',()=>{
 const t=reference(),r=preview(JSON.parse(JSON.stringify(t)));assert.equal(t.artifacts.length,4);assert.deepEqual(r.template,t);assert.equal(r.canApply,true);
 assert.equal(r.template.settings.music.steps,50);assert.equal(r.template.settings.music.seed,20261019);assert.equal(r.template.settings.music.instrumental,true);
 assert.equal(r.workflows[0].historicalHardwareValidated,true);assert.equal(r.workflows[0].currentWorkerReady,false);assert.equal(r.currentReadinessVerified,false);
 assert.equal(r.workflows[0].minimumRequirementsEstablished,false);assert.equal(r.plan.profiles[0].hardwareAcceptance.tested.gpuId,'NVIDIA A100-SXM4-80GB');
 for(const target of ['local','runpod']){const p=preview(t,{target});assert.equal(p.plan.target,target);assert.equal(p.template.preferredLocation,'runpod');assert.equal(p.requiresInstallApproval,true);}
});
test('planner, lyrics, seed, duration, steps and vocal selection changes cannot inherit A100 history',()=>{
 for(const settings of [{lm:'qwen_1.7b_ace15.safetensors'},{lyrics:'A sung phrase'},{seed:123},{duration:45},{steps:20},{cfg:4},{instrumental:false}]){
  const t=make({name:'Changed',selection:{music:'ace15-xl-sft'},settings:{music:settings}});assert.equal(preview(t).workflows[0].historicalHardwareValidated,false,JSON.stringify(settings));
 }
 for(const id of ['ace15-xl-turbo','ace15-xl-base'])assert.equal(preview(make({name:id,selection:{music:id}})).workflows[0].historicalHardwareValidated,false);
 const otherPlanner=preview(make({name:'Manual companion',selection:{music:'ace15-xl-sft'},settings:{music:{lm:'qwen_1.7b_ace15.safetensors'}}}));assert.equal(otherPlanner.canApply,false);assert.match(otherPlanner.issues.join(' '),/companion outside/);
 const unchanged=reference();unchanged.settings.music={steps:20};assert.equal(preview(unchanged).canApply,false);
});
test('missing companions, injected artifacts and changed workflow identities block applying; install plan remains curated',()=>{
 for(const mutate of [t=>t.artifacts.pop(),t=>t.artifacts[0].sha256='f'.repeat(64),t=>t.workflows.music='0'.repeat(64)]){
  const t=reference();mutate(t);const p=preview(t);assert.equal(p.canApply,false);assert.ok(p.issues.length);assert.equal(p.plan.files.length,4);
 }
});
test('malformed templates, unsupported adapters, scripts, credentials and private paths are rejected without projection',()=>{
 for(const mutate of [t=>t.version=99,t=>t.script='curl bad',t=>t.selection.music='arbitrary-model',t=>t.settings.music={command:'run'},t=>t.name='C:\\Users\\private\\file',t=>t.description='/home/private/files',t=>t.creator='hf_'+'z'.repeat(30),t=>t.settings.music={caption:'Bearer '+'a'.repeat(30)},t=>t.settings.music={lm:'../x.safetensors'},t=>t.settings.music={steps:1.5},t=>t.settings.music={dit:'other.safetensors'},t=>t.settings.music={checkpoint:'wrong.safetensors'}]){const t=reference();mutate(t);assert.throws(()=>validate(t));}
 const t=reference();t.settings.music=JSON.parse('{"__proto__":{"polluted":true}}');assert.throws(()=>validate(t));assert.equal({}.polluted,undefined);
 t.settings.music={};t.workerUrl='https://private.example';assert.throws(()=>validate(t));
});
test('provider references are pinned, hash-verified identities with unknown adapter compatibility',()=>{
 const r={provider:'huggingface',id:'creator/model',revision:'a'.repeat(40),file:'weights.safetensors',folder:'loras',sha256:'b'.repeat(64),bytes:12};
 const t=make({name:'With reference',selection:{pictures:'sdxl-turbo'},references:[r]});assert.equal(preview(t).references[0].compatibility,'unknown');
 for(const change of [{revision:'main'},{file:'../../bad.safetensors'},{url:'https://bad.example'},{id:'creator/hf_'+'z'.repeat(30)},{folder:'custom_nodes'},{file:'code.py'},{sha256:'bad'}])assert.throws(()=>make({name:'Unsafe',selection:{pictures:'sdxl-turbo'},references:[{...r,...change}]}));
});
test('templates persist, duplicate, rename, delete and retain previous data without exporting internal identities',async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'aiplay-templates-'));t.after(()=>rm(dir,{recursive:true,force:true}));const store=createCreativeTemplates({dir});
 const [a,b]=await Promise.all([store.put(reference()),store.put({...reference(),name:'Duplicate'})]);assert.notEqual(a.id,b.id);assert.equal((await store.list()).length,2);
 await store.put({...a.template,name:'Renamed'},a.id);assert.equal((await createCreativeTemplates({dir}).list())[0].template.name,'Renamed');
 await store.remove(b.id);assert.equal((await store.list()).length,1);const prior=JSON.parse(await readFile(path.join(dir,'creative-templates.previous.json')));assert.equal(prior.items.length,2);
 assert.doesNotMatch(JSON.stringify((await store.list())[0].template),/updatedAt|workerId|podId|apiKey/);
 const tampered=JSON.parse(await readFile(path.join(dir,'creative-templates.json'),'utf8'));tampered.items[0].template.apiKey='SYNTHETIC-NOT-A-SECRET';await writeFile(path.join(dir,'creative-templates.json'),JSON.stringify(tampered));await assert.rejects(store.list(),/Unsupported template field/);
 await writeFile(path.join(dir,'creative-templates.json'),'{broken');await assert.rejects(store.put(reference()));assert.equal(await readFile(path.join(dir,'creative-templates.json'),'utf8'),'{broken');
});
test('Music capture uses effective ACE controls and never MiniMax defaults or private reference handles',()=>{
 const spec={engine:'ace-step15',caption:'Electronic music',lyrics:'',instrumental:true,maxDuration:30,aceDit:MODEL_PROFILES.find(p=>p.id==='ace15-xl-sft').settings.dit,aceLm:'qwen_4b_ace15.safetensors',aceSteps:50,aceCfg:7,steps:8,aceCodes:true};
 const s=musicTemplateSettings(spec);assert.equal(s.steps,50);assert.equal(s.duration,30);assert.equal(s.cfg,7);assert.equal(s.lyrics,'');assert.equal(templateFormFields('music',s).aSteps,50);
 assert.throws(()=>musicTemplateSettings({...spec,lora:'private.safetensors'}));assert.throws(()=>musicTemplateSettings({...spec,aceCover:{song:'private.flac'}}));assert.throws(()=>musicTemplateSettings({engine:'minimax-music3'}));
 assert.equal(templateFormFields('pictures',{cfg:1},'runpod').imgRunPodCfg,1);assert.equal(templateFormFields('pictures',{cfg:1},'local').imgCfg,1);
 assert.equal(templateFormFields('video',{width:1280,height:704},'runpod').vidRunPodSize,'1280x704');
 const doc={getElementById:id=>id==='aLm'?{tagName:'SELECT',options:[{value:'qwen_4b_ace15.safetensors'}]}:{type:'range',min:'1',max:'50'}};
 assert.throws(()=>assertTemplateFields(doc,{aLm:'qwen_1.7b_ace15.safetensors'}));assert.throws(()=>assertTemplateFields(doc,{aSteps:60}));assert.doesNotThrow(()=>assertTemplateFields(doc,{aSteps:50,aLm:'qwen_4b_ace15.safetensors'}));
});

test('a shared template carries settings but no sender storage identity or hardware verdict', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aiplay-template-users-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const a = createCreativeTemplates({ dir: path.join(root, 'a') });
  const b = createCreativeTemplates({ dir: path.join(root, 'b') });
  const source = await a.put(reference());
  const portable = JSON.parse(JSON.stringify(source.template));
  for (const key of ['id', 'updatedAt', 'compatibility']) assert.equal(key in portable, false);
  const imported = preview(portable);
  assert.equal(imported.canApply, true);
  assert.deepEqual(imported.template.settings, source.template.settings);
  const copy = await b.put(imported.template);
  assert.notEqual(copy.id, source.id);
  await b.put({ ...copy.template, name: 'User B copy' }, copy.id);
  assert.equal((await a.list())[0].template.name, source.template.name);
});

test('fit is per profile and target, independent of file presence and current readiness', () => {
  const template = make({ name: 'Two models', selection: { pictures: 'sdxl-turbo', music: 'ace15-xl-sft' } });
  const localFiles = template.artifacts.map(({ relative, bytes }) => {
    const [folder, name] = relative.split('/');
    return { folder, name, bytes };
  });
  for (const [vramGb, state] of [[1, 'wont-run'], [10, 'streams'], [64, 'fits']]) {
    const machine = { gpu: { name: 'Test card', vramGb }, ram: { totalGb: 64 } };
    const local = preview(template, { target: 'local', machine, localFiles });
    const fit = local.compatibility.find(p => p.id === 'sdxl-turbo');
    assert.equal(fit.location, 'My Computer');
    assert.equal(fit.label, FIT_STATES[state].chip);
    assert.equal(fit.tone, FIT_STATES[state].tone);
    assert.deepEqual(local.missingModels, []);
    assert.equal(local.currentReadinessVerified, false);
    const cloud = preview(template, { target: 'runpod', machine, localFiles });
    assert.equal(cloud.missingModels.length, 2);
    assert.ok(cloud.compatibility.every(p => p.location === 'RunPod' && p.label === FIT_STATES.unknown.chip));
    assert.ok(cloud.plan.profiles.every(p => !p.localFilesPresent));
    assert.equal(cloud.currentReadinessVerified, false);
  }
});

test('preview groups fit with its profile and lists only the curated files in a closed disclosure', async () => {
  const source = await readFile(new URL('../web/creative-templates.js', import.meta.url), 'utf8');
  const code = source.slice(source.indexOf('async function preview()'), source.indexOf('async function list()'));
  const node = (tag, textContent = '') => ({ tag, textContent, children: [], value: 'runpod',
    append(...children) { this.children.push(...children); }, replaceChildren() { this.children = []; },
    setAttribute(name, value) { this[name] = value; }, addEventListener() {} });
  const elements = new Map();
  function get(id) {
    if (!elements.has(id)) elements.set(id, node('div'));
    return elements.get(id);
  }
  const template = reference();
  template.artifacts[0].relative = 'checkpoints/unrecognized.safetensors';
  const result = preview(template);
  const render = runInNewContext(code + '\npreview;', { epoch: 0, review: null, $: get, collect: async () => template,
    api: async () => result, el: node, guarded: fn => fn, note() {} });
  await render();
  const rows = get('templateReview').children;
  const required = rows.find(n => n.tag === 'details');
  assert.equal(required.className, 'more');
  assert.ok(!required.open);
  assert.equal(required.children[0].textContent, 'Required model files');
  const items = required.children[1].children;
  assert.equal(items.length, result.plan.files.length);
  result.plan.files.forEach((f, i) => assert.ok(items[i].textContent.startsWith(f.relative + ' · ')));
  const row = rows.find(n => n.textContent.startsWith(result.plan.profiles[0].label));
  const chip = row.children.find(n => n.tag === 'span');
  assert.equal(chip.textContent, 'RunPod · ' + FIT_STATES.unknown.chip);
  assert.equal(chip.className, 'chip warn');
  const terms = row.children.find(n => n.tag === 'a');
  assert.equal(terms.href, result.licenses[0].url);
  assert.ok(terms['aria-label'].includes(result.plan.profiles[0].label));
  assert.equal(get('templateLoad').disabled, true);
  assert.equal(rows.find(n => n.tag === 'button').disabled, true);
});

test('first-open and mounted setup handoffs keep the reviewed target and selection', async () => {
  const source = await readFile(new URL('../web/setup-plan.js', import.meta.url), 'utf8');
  const code = source.slice(
    source.indexOf('export async function openSetupPlanner'),
    source.indexOf('export async function mountSetupPlanner'),
  ).replace('export ', '');
  for (const mounted of [false, true]) {
    let finishMount;
    const mountReady = new Promise(resolve => { finishMount = resolve; });
    const disclosure = { open: false };
    const events = [];
    let target = mounted ? 'local' : undefined;
    const selection = { music: 'ace15-xl-sft' };
    let dispatch;
    const root = {
      closest: () => disclosure,
      dispatchEvent(event) {
        events.push(event.type);
        dispatch?.(event);
      },
      scrollIntoView() { assert.equal(disclosure.open, true); },
    };
    const open = runInNewContext(`${code}\nopenSetupPlanner;`, {
      async mountSetupPlanner(element, options) {
        assert.equal(element, root);
        assert.equal(options.chooseTarget, true);
        await mountReady;
        if (!mounted) target = options.target;
        dispatch = (event) => {
          if (event.type !== 'aiplay:plan-target') return;
          target = event.detail.target;
          if (event.detail.carry) selection.pictures = 'sdxl-turbo';
        };
      },
      Event: class { constructor(type) { this.type = type; } },
      CustomEvent: class { constructor(type, { detail }) { this.type = type; this.detail = detail; } },
    });
    const opening = open(root, 'runpod');
    assert.equal(disclosure.open, false);
    assert.deepEqual(events, []);
    finishMount();
    await opening;
    assert.equal(disclosure.open, true);
    assert.equal(target, 'runpod');
    assert.deepEqual(selection, { music: 'ace15-xl-sft' });
    assert.deepEqual(events, ['aiplay:plan-target', 'aiplay:plan-refresh']);
  }
  for (const caller of ['creative-templates.js', 'model-browser.js']) {
    const module = await readFile(new URL(`../web/${caller}`, import.meta.url), 'utf8');
    assert.match(module, /await openSetupPlanner\(\$\('localModelPlan'\),/);
  }
});

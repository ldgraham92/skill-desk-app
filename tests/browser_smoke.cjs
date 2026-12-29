const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const [url,fixture,out]=process.argv.slice(2);
(async()=>{
 const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 const checks=[];
 async function checked(name,fn){console.log('Checking '+name);await fn();checks.push({name,status:'pass'});}
 async function contrast(){const ratios=await page.locator('.history-coverage p,.usage-explanation,.manage-note').evaluateAll(nodes=>nodes.filter(e=>e.getClientRects().length).map(e=>{const rgb=color=>color.match(/[\d.]+/g).slice(0,3).map(Number);const lum=color=>rgb(color).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);let background=e;while(background.parentElement&&getComputedStyle(background).backgroundColor==='rgba(0, 0, 0, 0)')background=background.parentElement;const a=lum(getComputedStyle(e).color),b=lum(getComputedStyle(background).backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);}));assert.ok(ratios.length>0);assert.ok(ratios.every(r=>r>=4.5),'Body text contrast must reach 4.5:1: '+ratios);}
 async function close(){if(await page.locator('dialog.skill-dialog').isVisible())await page.locator('#close-dialog').click();}
 async function reveal(selector){
  const item=page.locator(selector).first();
  if(await page.locator('#open-nav').isVisible() && await item.evaluate(el=>!!el.closest('.sidebar')) && !(await page.locator('.sidebar').isVisible()))await page.locator('#open-nav').click();
  const parents=item.locator('xpath=ancestor::details[not(@open)]');
  while(await parents.count())await parents.first().locator(':scope > summary').press('Enter');
 }
 async function addMenu(id){await page.locator('#add-skills-menu summary').click();await page.locator(id).click();}
 async function api(path,body){return page.evaluate(async({path,body})=>{const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-Skill-Desk-Token':window.skillDeskToken},body:JSON.stringify(body)});const data=await response.json();if(!response.ok)throw Error(data.error);return data;},{path,body});}
 try{
 await checked('Desktop preview isolates samples and keeps Markdown import available without agents',async()=>{
  await require('./preview_browser.cjs')(browser,fixture,process.argv[5]);
 });
 await checked('The personal preview uses isolated working copies of local skills',async()=>{
  await require('./personal_browser.cjs')(browser,fixture,process.argv[5]);
 });
 await checked('Existing previews discover synced Claude skills as read-only copies',async()=>{
  await require('./claude_synced_browser.cjs')(browser,fixture,process.argv[5],out);
 });
 await checked('Covers, personal skill editing, draft recovery and archived rollback',async()=>{
  await require('./sleeves_browser.cjs')(browser,fixture,process.argv[5],out);
 });
 await page.goto(url);
    await page.locator('#sl-picker').click();
    await page.locator('#sl-classic-link').click();
    await page.locator('.shell').waitFor();
 await checked('An empty library offers a local example without installing it',async()=>{
  await page.locator('.welcome').waitFor();
  assert.ok(await page.locator('#first-import').isVisible());
  assert.match(await page.locator('.welcome').innerText(),/Code review/);
  await page.setViewportSize({width:390,height:844});
  await page.locator('#example-skill').click();
  assert.equal(await page.locator('#dialog-body .skill-preview').innerText(),'$code-review Review the current changes.');
  await close();
  await page.setViewportSize({width:1440,height:1000});
  assert.deepEqual(fs.readdirSync(fixture+'/skills'),[]);
 });
 await reveal('[data-view=manage]');await page.locator('[data-view="manage"]').click();
 await checked('Page identity, meaningful content and test banner',async()=>{assert.match(await page.title(),/Skill/);assert.equal(new URL(page.url()).origin,url);await page.locator('.library-heading').waitFor();assert.match(await page.locator('.instance-banner').innerText(),/TEST INSTANCE/);assert.equal(await page.locator('nextjs-portal,vite-error-overlay').count(),0);});
 await checked('Saved job outcomes display without missing-result errors or automatic replay',async()=>{
  const requests=[];const collect=request=>requests.push({url:request.url(),method:request.method()});page.on('request',collect);
  for(const [name,status,message] of [['complete','complete','result is no longer available'],['failed','failed','cause is unknown'],['cancelled','cancelled','was cancelled'],['running','failed','interrupted'],['validation','failed','outside the reviewed sample']]){
   await page.evaluate(id=>sessionStorage.setItem('skill-desk-job',id),'fixture-'+name);await page.reload();
   await page.locator('#dialog-title').filter({hasText:name==='complete'?'Job completed':name==='cancelled'?'Job cancelled':'Could not review usage'}).waitFor();
   assert.ok((await page.locator('#dialog-body').innerText()).includes(message));
   const record=await (await page.request.get(url+'/api/jobs/fixture-'+name)).json();assert.equal(record.status,status);assert.equal(record.resultAvailable,false);
   await close();await page.locator('#view-skill-job').click();assert.ok((await page.locator('#dialog-body').innerText()).includes(message));
   if(name==='complete'){
    assert.equal(await page.locator('#view-skill-job').innerText(),'View status');await page.screenshot({path:out+'/saved-completed-job.png'});
    await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);await page.screenshot({path:out+'/saved-completed-job-mobile.png'});await page.setViewportSize({width:1440,height:1000});
   }
   await close();await page.locator('#dismiss-skill-job').click();assert.equal(await page.locator('#skill-job-banner').isVisible(),false);
  }
  page.off('request',collect);
  assert.equal(requests.filter(r=>r.method==='POST'&&/\/api\/(recommend|create|import)$/.test(r.url)).length,0);
  for(const name of ['complete','failed','cancelled','running','validation'])assert.equal(requests.filter(r=>r.url.endsWith('/api/jobs/fixture-'+name)).length,1,'A saved terminal status must stop polling');
  await reveal('[data-view=manage]');await page.locator('[data-view="manage"]').click();
 });
 await checked('History coverage and reviewed evidence',async()=>{
  await reveal('[data-manage-tab="for-you"]');await page.locator('[data-manage-tab="for-you"]').first().click();await page.locator('#preview-usage').click();await page.locator('.history-coverage').waitFor();
  assert.equal(await page.locator('[data-usage-text]').count(),2);assert.match(await page.locator('.history-coverage').innerText(),/2 session files found/);
  assert.match(await page.locator('.usage-excerpts').innerText(),/Redacted/);
  assert.doesNotMatch(await page.locator('[data-usage-text]').first().inputValue(),/synthetic/);
  await page.locator('[data-usage-text]').first().fill('Edited browser debugging request');
  await page.locator('#run-recommendations').click();await page.locator('.recommendation-row').waitFor();
  await page.locator('.recommendation-evidence summary').click();assert.match(await page.locator('.recommendation-row blockquote').innerText(),/Edited browser debugging request/);
  await page.screenshot({animations:'disabled',path:out+'/recommendations-dark.png'});
 });
 await checked('Recommendation review, saving and installation have distinct outcomes',async()=>{
  const installed=fixture+'/.codex/skills/diagnosing-bugs/SKILL.md';
  await page.locator('.recommendation-evidence summary').click();
  const review=page.getByRole('button',{name:'Review & install Diagnosing bugs',exact:true});
  assert.equal(await review.count(),1);assert.equal(await page.locator('[data-save-recommendation]').isVisible(),false);
  await page.screenshot({path:out+'/recommendations-simplified.png'});
  await page.setViewportSize({width:390,height:844});await page.locator('.recommendation-options summary').click();
  assert.match(await page.locator('.recommendation-options').innerText(),/without installing/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await page.screenshot({path:out+'/recommendations-options-mobile.png'});await page.locator('.recommendation-options summary').click();
  await review.click();await page.locator('#install-package').waitFor();
  assert.equal(await page.locator('#preview-recommended-skill').count(),0);
  assert.equal(await page.locator('#install-package').innerText(),'Install for Codex');
  assert.equal(await page.locator('[name=package-candidate]:visible').count(),0);
  assert.match(await page.locator('.recommendation-instructions').innerText(),/name: diagnosing-bugs/);
  assert.equal(fs.existsSync(installed),false,'Review must not install');
  await page.screenshot({path:out+'/recommendation-review-mobile.png'});
  await close();await review.click();await page.locator('#install-package').waitFor();
  assert.equal(fs.existsSync(installed),false,'Closing and reopening a review must not install');
  await page.locator('#discard-draft').click();assert.equal(fs.existsSync(installed),false);
  await page.setViewportSize({width:1440,height:1000});
  await page.locator('.recommendation-options summary').click();await page.locator('[data-save-recommendation]').click();
  await page.waitForFunction(()=>document.querySelectorAll('.recommendation-row').length===0);
  assert.equal(fs.existsSync(installed),false,'Saving must not install');
  await page.locator('#saved-recommendations').click();await page.locator('[data-review-saved]').click();await page.locator('#install-package').waitFor();
  assert.equal(await page.locator('#install-package').innerText(),'Install for Codex');await page.locator('#discard-draft').click();
  await page.locator('#saved-recommendations').click();await page.locator('[data-reset-choice]').click();await page.waitForFunction(()=>document.querySelectorAll('[data-reset-choice]').length===0);await close();
  await page.locator('#new-recommendations').click();await page.locator('#preview-usage').click();await page.locator('#run-recommendations').click();await review.waitFor();
  await page.locator('.shell [data-theme-toggle]').click();await page.screenshot({path:out+'/recommendations-simplified-light.png'});await page.locator('.shell [data-theme-toggle]').click();
  await review.click();await page.locator('#install-package').waitFor();await page.locator('.recommendation-destination summary').click();
  assert.ok((await page.locator('.recommendation-destination').innerText()).includes('/.codex/skills'));
  await page.screenshot({path:out+'/recommendation-review.png'});await page.locator('#install-package').click();
  await page.locator('[data-first-step]').waitFor();assert.equal(await page.locator('#dialog-title').innerText(),'Skill installed');
  assert.match(fs.readFileSync(installed,'utf8'),/name: diagnosing-bugs/);assert.deepEqual(fs.readdirSync(fixture+'/.codex/skills'),['diagnosing-bugs']);
  await close();await page.locator('.recommendation-installed').waitFor();assert.equal(await review.count(),0);
  await page.screenshot({path:out+'/recommendation-installed-status.png'});
 });
 await checked('Capability matrix and private diagnostic report',async()=>{
  await reveal('#library-settings');await page.locator('#library-settings').click();await page.locator('.agent-capabilities summary').click();assert.equal(await page.locator('.agent-capabilities tbody tr').count(),4);
  await page.screenshot({animations:'disabled',path:out+'/capabilities-dark.png'});
  await page.locator('#local-diagnostics').click();const text=await page.locator('.skill-preview').innerText();assert.equal(text.includes(fixture),false);assert.equal(text.includes('Edited browser'),false);assert.equal(text.includes('browser-example'),false);await close();
 });
 await checked('Create draft survives dialog close and cancellation',async()=>{
  await addMenu('#create-skill');await page.locator('#skill-brief').fill('FIXTURE_SLOW Verify cancellation');await page.locator('#close-dialog').click();
  await addMenu('#create-skill');assert.equal(await page.locator('#skill-brief').inputValue(),'FIXTURE_SLOW Verify cancellation');
  await page.locator('#create-form button[type=submit]').click();await page.locator('#cancel-job').waitFor();await page.locator('#close-dialog').click();await page.locator('#view-skill-job').click();await page.locator('#cancel-job').click();
  await page.locator('#edit-job-input').waitFor();assert.match(await page.locator('#dialog-title').innerText(),/cancelled/);
  await page.locator('#edit-job-input').click();assert.equal(await page.locator('#skill-brief').inputValue(),'FIXTURE_SLOW Verify cancellation');
  await page.locator('#skill-brief').fill('FIXTURE_FAIL Verify error handling');await page.locator('#create-form button[type=submit]').click();await page.locator('#edit-job-input').waitFor();assert.match(await page.locator('#form-message').innerText(),/model is unavailable/);
  // Keep the retry POST in flight so stale failure controls cannot win the race.
  let release;
  const held=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/create',async route=>{await held;await route.continue();},{times:1});
  const retry=page.waitForRequest('**/api/create');
  await page.locator('#retry-job').click();
  await retry;
  try {
   assert.equal(await page.locator('#edit-job-input').isVisible(),false);
   assert.match(await page.locator('#form-message').innerText(),/Retrying/);
  } finally { release(); }
  await page.locator('#edit-job-input').waitFor();assert.match(await page.locator('#form-message').innerText(),/model is unavailable/);
  await page.locator('#edit-job-input').click();await page.locator('#skill-brief').fill('Verify browser workflow');await page.locator('#create-form button[type=submit]').click();
  await page.locator('#install-draft').waitFor();assert.match(await page.locator('#dialog-body').innerText(),/Destination:/);await page.locator('#install-draft').click();await page.locator('[data-first-step]').waitFor();await close();
 });
 await checked('Replacement comparison archives previous content',async()=>{
  await addMenu('#import-skill');await page.locator('#md-content').fill('---\nname: browser-example\ndescription: Verify the new version.\n---\nUpdated browser instructions.');
  await page.locator('#import-form button[type=submit]').click();await page.locator('#compare-replacement').click();
  assert.match(await page.locator('.skill-preview').innerText(),/Updated browser instructions/);assert.equal(await page.locator('#replace-skill').isDisabled(),true);
  await page.screenshot({animations:'disabled',path:out+'/replacement-review.png'});
  await page.locator('#confirm-replacement').check();await page.locator('#replace-skill').click();await page.locator('dialog.skill-dialog').waitFor({state:'hidden'});
  assert.match(fs.readFileSync(fixture+'/skills/browser-example/SKILL.md','utf8'),/Updated browser instructions/);
 });
 await checked('Project history scope, refresh and unsupported agent',async()=>{
  await reveal('#onboard-project');await page.locator('#onboard-project').click();await page.locator('#project-path').fill(fixture+'/repo');await page.locator('#project-name').fill('QA project');await page.locator('#project-form button').click();await page.locator('dialog.skill-dialog').waitFor({state:'hidden'});
  await reveal('[data-manage-tab="for-you"]');await page.locator('[data-manage-tab="for-you"]').first().click();await page.locator('#preview-usage').click();await page.locator('.history-coverage').waitFor();assert.equal(await page.locator('[data-usage-text]').count(),1);
  await page.locator('#usage-scope').selectOption('all');assert.equal(await page.locator('[data-usage-text]').count(),0);await page.locator('#preview-usage').click();await page.locator('.history-coverage').waitFor();assert.equal(await page.locator('[data-usage-text]').count(),2);
  await contrast();await page.screenshot({animations:'disabled',path:out+'/history-dark.png'});
  await page.locator('#project-agent').selectOption('cursor');assert.match(await page.locator('.library-body').innerText(),/currently support Codex and Claude/);
 });
 await checked('Keyboard focus and draft input labels',async()=>{
  await reveal('#library-settings');await page.locator('#library-settings').click();assert.equal(await page.locator('#dialog-title').evaluate(e=>document.activeElement===e),true);
  await page.keyboard.press('Tab');assert.equal(await page.locator('#close-dialog').evaluate(e=>document.activeElement===e),true);
  // The close event restores focus after Escape's default action. Wait for that
  // event rather than racing it with a synchronous activeElement assertion.
  await page.evaluate(()=>{window.dialogClosed=new Promise(resolve=>document.querySelector('dialog.skill-dialog').addEventListener('close',()=>resolve(),{once:true}));});
  await page.keyboard.press('Escape');await page.evaluate(()=>window.dialogClosed);assert.equal(await page.locator('#library-settings').evaluate(e=>document.activeElement===e),true);
  await addMenu('#create-skill');assert.equal(await page.getByLabel('What should this skill help you do?').count(),1);await close();
 });
 await checked('Light theme and narrow layout',async()=>{
  await page.locator('#project-agent').selectOption('codex');await page.locator('#preview-usage').click();await page.locator('.history-coverage').waitFor();
  await page.locator('.shell [data-theme-toggle]').click();assert.equal(await page.locator('html').getAttribute('data-theme'),'light');await contrast();await page.screenshot({animations:'disabled',path:out+'/history-light.png'});
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);await page.screenshot({animations:'disabled',path:out+'/history-mobile.png',fullPage:true});
  await reveal('#library-settings');await page.locator('#library-settings').click();await page.locator('.agent-capabilities summary').click();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);await page.screenshot({animations:'disabled',path:out+'/capabilities-mobile.png'});await close();
 });
 await checked('Large library, long names, duplicates and filtering',async()=>{
  await page.setViewportSize({width:1440,height:1000});await page.locator('#project-scope').selectOption('');await page.locator('[data-manage-tab="installed"]').first().click();
  for(let i=0;i<180;i++){const name='large-library-example-'+String(i).padStart(3,'0')+'-with-a-long-descriptive-name';const folder=fixture+'/skills/'+name;fs.mkdirSync(folder);fs.writeFileSync(folder+'/SKILL.md',`---\nname: ${name}\ndescription: A long synthetic description for checking library filtering and layout.\n---\nVerify the result.`);}
  const duplicate=fixture+'/.codex/skills/browser-example';fs.mkdirSync(duplicate,{recursive:true});fs.writeFileSync(duplicate+'/SKILL.md','---\nname: browser-example\ndescription: Another copy in a compatible library.\n---\nVerify the duplicate warning.');
  await page.waitForFunction(()=>document.querySelectorAll('.library-row').length>=182,{},{timeout:15000});
  await page.locator('#search').fill('browser-example');await page.waitForFunction(()=>document.querySelectorAll('.library-row').length===2);assert.match(await page.locator('.library-row').first().innerText(),/Multiple copies/);
  await page.locator('.library-name').first().click();assert.match(await page.locator('#dialog-body').innerText(),/Other copies/);await close();
  await page.locator('#search').fill('large-library-example-179');await page.waitForFunction(()=>document.querySelectorAll('.library-row').length===1);
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);await page.screenshot({animations:'disabled',path:out+'/long-name-mobile.png',fullPage:true});
  await page.locator('#search').fill('no matching fixture');assert.match(await page.locator('.library-empty').innerText(),/No matching skills/);await page.locator('#search').fill('');
 });
 await checked('Editable drafts, validation, file previews, revision and saved recovery',async()=>{
  await page.setViewportSize({width:1440,height:1000});
  await addMenu('#import-skill');await page.locator('#md-content').fill('---\nname: editable-preview\ndescription: Test editable drafts.\n---\nReview these synthetic instructions.');await page.locator('#import-form button[type=submit]').click();await page.locator('#edit-draft').waitFor();
  await page.locator('#candidate-preview summary').first().click();await page.locator('[data-draft-file="SKILL.md"]').click();assert.match(await page.locator('.skill-preview').innerText(),/editable-preview/);await page.locator('#draft-back').click();
  await page.locator('#edit-draft').click();const original=await page.locator('#draft-content').inputValue();await page.locator('#draft-content').fill(original.replace('editable-preview','INVALID NAME'));await page.locator('#validate-draft').click();await page.waitForFunction(()=>document.querySelector('#form-message').textContent.includes('Name must'));assert.equal(await page.locator('#apply-draft').isDisabled(),true);
  await page.locator('#draft-content').fill(original+'\nAn edited step.');await page.locator('#validate-draft').click();await page.waitForFunction(()=>!document.querySelector('#apply-draft').disabled);await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);await page.screenshot({path:out+'/draft-editor-mobile.png'});await page.locator('#apply-draft').scrollIntoViewIfNeeded();await page.screenshot({path:out+'/draft-editor-mobile-actions.png'});await page.locator('#apply-draft').click();await page.setViewportSize({width:1440,height:1000});await page.locator('#draft-revisions').click();assert.match(await page.locator('.skill-preview').innerText(),/edited step/);await page.locator('#draft-back').click();
  await page.locator('#save-draft').click();await page.waitForFunction(()=>document.querySelector('#save-draft').textContent==='Saved locally');await page.locator('#revise-draft').click();await page.locator('#revision-request').fill('FIXTURE_FAIL preserve this revision request');await page.locator('#run-revision').click();await page.locator('#edit-job-input').waitFor();await page.locator('#edit-job-input').click();assert.equal(await page.locator('#revision-request').inputValue(),'FIXTURE_FAIL preserve this revision request');await page.locator('#revision-request').fill('Add a final check.');await page.locator('#run-revision').click();await page.locator('#edit-draft').waitFor();assert.match(await page.locator('#candidate-preview .skill-preview').innerText(),/Revised fixture instruction/);
  await page.locator('#draft-revisions').click();assert.match(await page.locator('.skill-preview').innerText(),/Revised fixture instruction/);await page.screenshot({path:out+'/draft-revision.png'});await page.locator('#draft-back').click();await page.locator('#discard-draft').click();
  await page.locator('#saved-drafts').click();await page.locator('[data-open-draft]').waitFor();assert.equal(await page.locator('[data-open-draft]').count(),1);assert.ok(await page.locator('[data-resume-draft]').count()>0);await page.locator('[data-open-draft]').click();assert.match(await page.locator('#candidate-preview .skill-preview').innerText(),/An edited step/);assert.doesNotMatch(await page.locator('#candidate-preview .skill-preview').innerText(),/Revised fixture instruction/);await page.locator('#discard-draft').click();
  await page.locator('#saved-drafts').click();await page.locator('[data-delete-draft]').click();await page.locator('#confirm-delete-draft').click();await page.waitForFunction(()=>document.querySelectorAll('[data-delete-draft]').length===0);const previews=(await api('/api/saved-drafts',{})).previews;for(const p of previews)await api('/api/discard',{draft:p.draft});await close();
 });
 await checked('Duplicate and multiple-agent copies with comparison and conflicts',async()=>{
  await page.locator('#search').fill('browser-example');await page.locator('.library-name').first().click();await page.locator('[data-duplicate-skill]').click();await page.locator('#duplicate-name').fill('night-copy');await page.locator('#prepare-duplicate').click();await page.locator('#install-draft').click();await page.locator('[data-first-step]').waitFor();await close();
  await page.locator('#search').fill('night-copy');await page.waitForFunction(()=>document.querySelectorAll('.library-row').length===1);await page.locator('.library-name').click();await page.locator('[data-multi-copy]').click();await page.locator('[data-copy-agent="claude"]').check();await page.locator('[data-copy-agent="opencode"]').check();await page.locator('#prepare-multi-copy').click();await page.locator('#install-multi-copy').click();await page.waitForFunction(()=>document.querySelectorAll('[data-copy-selection]').length===0);await page.screenshot({path:out+'/multi-copy.png'});await page.locator('#discard-multi-copy').click();
  await page.waitForFunction(()=>document.querySelectorAll('.library-row').length===3);await page.locator('.library-name').first().click();await page.locator('[data-compare-copies]').click();await page.locator('#run-copy-comparison').click();await page.waitForFunction(()=>document.querySelector('#copy-comparison-result').textContent.includes('identical'));await close();
  const changed=fixture+'/.claude/skills/night-copy/SKILL.md';fs.appendFileSync(changed,'\nChanged copy.');await page.locator('.library-name').first().click();await page.locator('[data-compare-copies]').click();await page.locator('#compare-copy').selectOption(await page.locator('#compare-copy option').evaluateAll(options=>options.find(o=>o.textContent.endsWith('/.claude/skills/night-copy')).value));await page.locator('#run-copy-comparison').click();await page.waitForFunction(()=>document.querySelector('#copy-comparison-result').textContent.includes('diverged'));await close();
  await page.locator('.library-name').first().click();await page.locator('[data-multi-copy]').click();await page.locator('[data-copy-agent="claude"]').check();await page.locator('#prepare-multi-copy').click();await page.locator('#discard-multi-copy').waitFor();assert.match(await page.locator('#dialog-body').innerText(),/already exists/);assert.equal(await page.locator('[data-copy-selection]').count(),0);await page.locator('#discard-multi-copy').click();assert.match(fs.readFileSync(changed,'utf8'),/Changed copy/);await page.locator('#search').fill('');
 });
 await checked('Deeper history scan, coverage table and excerpt filters',async()=>{
  await reveal('[data-manage-tab="for-you"]');await page.locator('[data-manage-tab="for-you"]').first().click();await page.locator('#preview-usage').click();await page.locator('#preview-deeper').click();await page.waitForFunction(()=>document.querySelector('.history-coverage')?.textContent.includes('128 MB read'));assert.match(await page.locator('.history-coverage').innerText(),/128/);
  await page.locator('#usage-filter-text').fill('other');assert.equal(await page.locator('.usage-excerpts article:visible').count(),1);assert.match(await page.locator('#usage-selected-count').innerText(),/2 selected/);await page.locator('#usage-filter-text').fill('');
  await page.locator('#usage-filter-project').selectOption({label:'QA project'});assert.equal(await page.locator('.usage-excerpts article:visible').count(),1);await page.locator('#usage-filter-project').selectOption('');await page.getByText('Prompts found by date and project',{exact:true}).click();assert.ok(await page.locator('.history-coverage tbody tr').count()>0);await page.screenshot({path:out+'/history-breakdown.png'});
 });
 await checked('Model discovery, explicit connection test and readiness states',async()=>{
  await reveal('#library-settings');await page.locator('#library-settings').click();await page.locator('#author-provider').selectOption('opencode');await page.locator('#list-opencode-models').click();await page.locator('#model-search').waitFor();await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);await page.screenshot({path:out+'/model-picker-mobile.png'});await page.setViewportSize({width:1440,height:1000});await page.locator('#model-search').fill('other');assert.equal(await page.locator('[data-model-id]').count(),1);await page.locator('[data-model-id]').click();
  await reveal('#library-settings');await page.locator('#library-settings').click();assert.equal(await page.locator('#author-model').inputValue(),'opencode/test-other');await page.locator('#test-provider').click();assert.match(await page.locator('#dialog-body').innerText(),/synthetic prompt/);await page.locator('#confirm-provider-test').click();await page.waitForFunction(()=>document.querySelector('#dialog-title')?.textContent==='Connection test passed');await close();
  await reveal('#library-settings');await page.locator('#library-settings').click();assert.match(await page.locator('#provider-controls').innerText(),/Connection tested this session/);fs.writeFileSync(fixture+'/fail-connection','test');await page.locator('#test-provider').click();await page.locator('#confirm-provider-test').click();await page.locator('#edit-job-input').waitFor();await page.locator('#edit-job-input').click();await page.locator('#provider-controls').waitFor();assert.doesNotMatch(await page.locator('#provider-controls').innerText(),/Connection tested this session/);fs.unlinkSync(fixture+'/fail-connection');await close();
 });
 await checked('Health report includes skills excluded from catalog',async()=>{
  const folder=fixture+'/skills/malformed-fixture';fs.mkdirSync(folder);fs.writeFileSync(folder+'/SKILL.md','No metadata');await reveal('#library-health');await page.locator('#library-health').click();await page.waitForFunction(()=>document.querySelector('#dialog-title')?.textContent==='Library health');assert.match(await page.locator('#dialog-body').innerText(),/malformed-fixture/);assert.match(await page.locator('#dialog-body').innerText(),/frontmatter/);await close();
 });

 await checked('Maintenance search, annotations, collections and quality',async()=>{
  await page.locator('[data-manage-tab="installed"]').first().click();await page.locator('#search').fill('night-copy');await page.waitForFunction(()=>document.querySelectorAll('[data-maint-notes]').length===3);await page.locator('.row-menu summary').first().click();await page.locator('[data-maint-notes]').first().click();await page.locator('#maint-notes').fill('A private local maintenance note.');await page.locator('#maint-tags').fill('overnight, review');await page.locator('#maint-collections').fill('Travel');await page.locator('#maint-save-notes').click();await page.locator('dialog.skill-dialog').waitFor({state:'hidden'});await page.locator('#search').fill('private local maintenance');await page.waitForFunction(()=>document.querySelectorAll('[data-maint-notes]').length===1);await page.screenshot({path:out+'/maintenance-search.png'});
  await page.locator('.row-menu summary').first().click();await page.locator('[data-maint-quality]').click();await page.locator('#maint-export-quality').waitFor();assert.match(await page.locator('#dialog-body').innerText(),/Installation checks passed/);await close();await reveal('#clear-installed');await page.locator('#clear-installed').click();await page.locator('[data-maint-page="collections"]').click();await page.waitForFunction(()=>document.querySelector('#dialog-title')?.textContent==='Local collections');assert.match(await page.locator('#dialog-body').innerText(),/Travel/);await close();
 });
 await checked('Upstream update review preserves local supporting edits',async()=>{
  await addMenu('#import-skill');await page.locator('#import-mode').selectOption('github');await page.locator('#repo-url').fill('https://github.com/fixture/skills');await page.locator('#skill-target').selectOption('shared');await page.locator('#import-form button[type=submit]').click();await page.locator('#install-draft').click();await page.locator('[data-first-step]').waitFor();await close();fs.writeFileSync(fixture+'/skills/review-example/notes.txt','Local supporting edit.');fs.writeFileSync(fixture+'/upstream-version','two');
  await page.locator('[data-manage-tab="installed"]').first().click();await page.locator('#search').fill('review-example');await page.waitForFunction(()=>document.querySelectorAll('[data-maint-provenance]').length===1);await page.locator('.row-menu summary').first().click();await page.locator('[data-maint-provenance]').click();await page.locator('#maint-upstream-ref').waitFor();assert.match(await page.locator('#dialog-body').innerText(),/Local files differ/);await page.locator('[data-upstream-check]').click();await page.locator('#maint-prepare-update').waitFor();await page.screenshot({path:out+'/upstream-review.png'});await page.locator('#maint-prepare-update').click();await page.locator('#compare-replacement').click();await page.locator('#confirm-replacement').check();await page.locator('#replace-skill').click();await page.locator('dialog.skill-dialog').waitFor({state:'hidden'});assert.match(fs.readFileSync(fixture+'/skills/review-example/SKILL.md','utf8'),/version two/);assert.equal(fs.readFileSync(fixture+'/skills/review-example/notes.txt','utf8'),'Local supporting edit.');await page.locator('#search').fill('');
 });
 await checked('Supporting file editor, export and persistent revisions',async()=>{
  await addMenu('#import-skill');await page.locator('#import-mode').selectOption('markdown');await page.locator('#md-content').fill('---\nname: draft-files-example\ndescription: Verify complete supporting file changes locally.\n---\n# Example\nKeep the original instruction.');await page.locator('#import-form button[type=submit]').click();await page.locator('#maint-draft-tools').click();await page.locator('#maint-add-file').click();await page.locator('#maint-file-path').fill('references/notes.md');await page.locator('#maint-file-content').fill('# Notes\nOriginal supporting text.');await page.locator('#maint-file-save').click();await page.locator('#install-draft').waitFor();await page.locator('#maint-draft-tools').click();await page.locator('[data-maint-file="references/notes.md"]').click();await page.locator('#maint-file-content').fill('# Notes\nEdited supporting text.');await page.locator('#maint-file-save').click();await page.locator('#install-draft').waitFor();await page.locator('#maint-draft-tools').click();await page.locator('#maint-tree-revisions').click();await page.locator('[data-tree-revision]').first().waitFor();assert.equal(await page.locator('[data-tree-revision]').count(),2);await page.locator('[data-tree-revision]').last().click();await page.locator('#install-draft').waitFor();await page.locator('#maint-draft-tools').click();await page.locator('[data-maint-file="references/notes.md"]').click();assert.match(await page.locator('#maint-file-content').inputValue(),/Original supporting/);await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);await page.screenshot({path:out+'/supporting-editor-mobile.png'});await page.setViewportSize({width:1440,height:1000});await page.locator('#maint-draft-tools').click();await page.locator('#maint-markdown').click();assert.equal(await page.locator('.maint-markdown h1').innerText(),'Example');await page.locator('#maint-draft-tools').click();const downloadPromise=page.waitForEvent('download');await page.locator('#maint-export-draft').click();const download=await downloadPromise;await download.saveAs(out+'/draft-export.zip');await close();
  const previews=await api('/api/saved-drafts',{});for(const draft of previews.previews)await api('/api/discard',{draft:draft.draft});await page.evaluate(()=>{activeDraft=null;clearJobStatus();});
 });
 await checked('Reviewed workspace backup and selected restoration',async()=>{
  await page.locator('#maintenance').click();await page.locator('[data-maint-page="backup"]').click();await page.locator('[data-maint-select="review-example"]').check();const pending=page.waitForEvent('download');await page.locator('#maint-backup-export').click();const download=await pending;await download.saveAs(out+'/workspace-backup.zip');fs.writeFileSync(fixture+'/skills/review-example/notes.txt','Changed after backup.');await page.locator('#maint-backup-file').setInputFiles(out+'/workspace-backup.zip');await page.locator('#maint-backup-preview').click();await page.locator('[data-restore-select="0"]').check();await page.locator('[data-restore-replace="0"]').check();await page.screenshot({path:out+'/restore-review.png'});await page.locator('#maint-restore').click();await page.waitForFunction(()=>document.querySelector('#dialog-title')?.textContent==='Restore results');assert.match(await page.locator('#dialog-body').innerText(),/restored/);assert.equal(fs.readFileSync(fixture+'/skills/review-example/notes.txt','utf8'),'Local supporting edit.');await close();
 });
 await checked('History exclusions and explicitly saved sample',async()=>{
  await reveal('[data-manage-tab="for-you"]');await page.locator('[data-manage-tab="for-you"]').first().click();await page.locator('#usage-provider').selectOption('codex');await page.locator('#preview-usage').click();await page.locator('#maint-save-sample').click();await page.locator('#maintenance').click();await page.locator('[data-maint-page="history"]').click();await page.locator('#maint-save-exclusions').waitFor();assert.equal(await page.locator('[data-sample-open]').count(),1);await page.locator('#maint-exclude-projects').fill(fixture+'/other');await page.locator('#maint-save-exclusions').click();await page.locator('[data-maint-page="history"]').waitFor();await close();await page.locator('#preview-usage').click();await page.waitForFunction(()=>document.querySelectorAll('[data-usage-text]').length===1);assert.match(await page.locator('.history-coverage').innerText(),/excluded by your settings/);await page.locator('#maintenance').click();await page.locator('[data-maint-page="history"]').click();await page.locator('[data-sample-open]').click();await page.locator('dialog.skill-dialog').waitFor({state:'hidden'});await page.waitForFunction(()=>document.querySelectorAll('[data-usage-text]').length===2);assert.equal(await page.locator('[data-usage-text]').count(),2);
 });
 await checked('Maintenance keyboard return focus',async()=>{
  await page.locator('#maintenance').click();
  await page.waitForFunction(()=>document.querySelector('dialog.skill-dialog')?.open&&document.querySelector('#dialog-title')?.textContent==='Maintain library');
  assert.equal(await page.locator('#dialog-title').evaluate(e=>document.activeElement===e),true);
  // The browser can briefly focus the old button before close redraws Installed.
  await page.evaluate(()=>{window.dialogClosed=new Promise(resolve=>document.querySelector('dialog.skill-dialog').addEventListener('close',()=>resolve(),{once:true}));});
  await page.keyboard.press('Escape');await page.evaluate(()=>window.dialogClosed);
  await page.locator('dialog.skill-dialog').waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.activeElement===document.querySelector('#maintenance'));
  assert.equal(await page.locator('#maintenance').evaluate(e=>document.activeElement===e),true);
 });
 await checked('OpenCode V2 explicit-only preview',async()=>{
  await page.locator('[data-manage-tab=installed]').first().click();await addMenu('#create-skill');
  await page.locator('#skill-target').selectOption('opencode');await page.locator('#skill-brief').fill('Generate a synthetic skill');
  await page.locator('#explicit-skill').check();await page.locator('#create-form button[type=submit]').press('Enter');
  await page.locator('#discard-draft').waitFor();assert.match(await page.locator('#dialog-body').innerText(),/opencode\/autoinvoke: false/);
  await page.locator('#discard-draft').click();
 });
 await checked('Explicit usage keeps prompt content out of the report',async()=>{
  await page.locator('[data-manage-tab=installed]').first().click();
  // Project exclusions are active. Only the session attributed to the allowed repo should count.
  const text='$diagnosing-bugs PRIVATE', now=Date.now();
  fs.writeFileSync(fixture+'/.codex/history.jsonl',JSON.stringify({text,ts:now-10000}));
  fs.writeFileSync(fixture+'/.codex/sessions/explicit.jsonl',[
   {type:'session_meta',payload:{cwd:fixture+'/repo',source:'vscode'}},
   {timestamp:now,type:'event_msg',payload:{type:'user_message',message:text}},
  ].map(row=>JSON.stringify(row)).join('\n'));
  await reveal('#local-use');await page.locator('#local-use').press('Enter');await page.locator('#scan-invocations').press('Enter');
  await page.locator('#invocation-counts').filter({hasText:'diagnosing-bugs'}).waitFor();
  assert.match(await page.locator('#invocation-counts').innerText(),/diagnosing-bugs · Codex · 1 requests?\b/);
  assert.doesNotMatch(await page.locator('#dialog-body').innerText(),/PRIVATE/);await close();
 });
 await checked('Estimate installed context locally and open copy actions',async()=>{
  await page.locator('[data-manage-tab=installed]').first().click();
  await reveal('#context-report');await page.locator('#context-report').press('Enter');await page.locator('#context-agent').selectOption('codex');
  assert.match(await page.locator('#context-sizes').innerText(),/estimated tokens/);
  await page.locator('#context-sizes [data-library-detail]').first().press('Enter');
  await page.locator('dialog [data-remove]').waitFor();await close();
 });
 await checked('Review all files before syncing copies',async()=>{
  await page.locator('[data-manage-tab=installed]').first().click();
  for(const path of ['/skills/echo-test','/.claude/skills/echo-test']){
    fs.mkdirSync(fixture+path,{recursive:true});fs.writeFileSync(fixture+path+'/SKILL.md','---\nname: echo-test\ndescription: Test\n---\nEcho');
  }
  const note=fixture+'/.claude/skills/echo-test/note.md';fs.writeFileSync(note,'Local');
  await page.locator('.library-name[data-library-detail="echo-test"]').filter({hasText:'Copies differ'}).press('Enter');
  await page.locator('[data-sync]').click();await page.locator('[data-sync-target]').check();await page.locator('#sync-review').press('Enter');
  await page.getByText('Remove note.md').waitFor();assert.ok(fs.existsSync(note));
  await page.locator('[data-accept-sync]').check();await page.locator('#sync-apply').press('Enter');await page.locator('dialog.skill-dialog').waitFor({state:'hidden'});
  assert.equal(fs.existsSync(note),false);
 });
 await checked('Reconnect preserves library navigation and does not replay jobs',async()=>{
  const requests=[];const collect=r=>{if(r.method()==='POST')requests.push(r.url());};
  await page.locator('[data-view=all]').click();await page.locator('#search').fill('diagnosing-bugs');
  await page.locator('.skill-row').first().click();await page.evaluate(()=>window.rememberLibrary());
  page.on('request',collect);await page.reload();await page.waitForFunction(()=>document.querySelector('#search').value==='diagnosing-bugs');
  assert.ok(!requests.some(url=>/api\/(create|import|recommend)$/.test(url)));page.off('request',collect);
  await page.locator('#search').fill('');await reveal('[data-view=manage]');await page.locator('[data-view=manage]').click();
 });
 await checked('Review closing, keep working and save previews',async()=>{
  await page.locator('[data-manage-tab=installed]').first().click();
  const result=await api('/api/import',{mode:'markdown',content:'---\nname: close-example\ndescription: Test\n---\nExample'});
  // An async waitForFunction predicate returns a truthy promise even while the job is running.
  const deadline=Date.now()+30000;
  let job;
  do {
   const response=await page.request.get(url+'/api/jobs/'+result.job);
   assert.ok(response.ok());
   job=await response.json();
   if(job.status!=='running')break;
   await new Promise(resolve=>setTimeout(resolve,50));
  } while(Date.now()<deadline);
  assert.equal(job.status,'complete',job.message);
  assert.ok(job.result.draft);
  assert.equal(job.result.candidates[0].name,'close-example');
  const review=await api('/api/exit-review',{});assert.ok(review.drafts>=1);
  await page.evaluate(review=>window.reviewExit(review,false),review);
  await page.locator('#exit-dialog [value=stay]').press('Enter');await page.locator('#exit-dialog').waitFor({state:'hidden'});
  assert.ok((await api('/api/exit-review',{})).drafts>=1);
  await page.evaluate(review=>window.reviewExit(review,true),review);
  await page.locator('#exit-dialog [value=save]').press('Enter');await page.locator('#exit-dialog').waitFor({state:'hidden'});
  assert.ok((await api('/api/saved-drafts',{})).drafts.some(d=>d.name==='close-example'));
 });
 await checked('Installed filters notes, tags and collections and reviews a selection',async()=>{
  await page.locator('[data-manage-tab=installed]').first().click();
  await page.locator('#search').fill('diagnosing-bugs');await page.locator('.row-menu summary').first().press('Enter');
  await page.locator('[data-maint-notes]').first().press('Enter');await page.locator('#maint-notes').fill('review phrase');await page.locator('#maint-tags').fill('QA');await page.locator('#maint-collections').fill('Selected');
  await page.locator('#maint-save-notes').click();await page.locator('dialog.skill-dialog').waitFor({state:'hidden'});
  await page.locator('#search').fill('review phrase');await reveal('[data-filter=tag]');await page.locator('[data-filter=tag]').selectOption({label:'QA'});await page.locator('[data-filter=collection]').selectOption({label:'Selected'});
  await page.locator('#desk-filters > summary').click();await page.locator('[data-installed-select]').check();await page.locator('[data-maint-batch=archive]').press('Enter');
  await page.locator('#maint-confirm-batch').waitFor();assert.match(await page.locator('#dialog-body').innerText(),/diagnosing-bugs/);await close();await reveal('#clear-installed');await page.locator('#clear-installed').click();
 });
 await checked('Installed checks tracked skills on request',async()=>{
  await reveal('[data-view=manage]');await page.locator('[data-view=manage]').click();await page.locator('[data-manage-tab=installed]').first().click();
  await reveal('#check-skill-updates');await page.locator('#check-skill-updates').press('Enter');await page.getByText('Skill update results').waitFor();
  assert.match(await page.locator('#dialog-body').innerText(),/Up to date|Update available|No GitHub-tracked/);await close();
 });
 await checked('Descriptions are opt-in, cancellable and use the selected agent',async()=>{
  await reveal('#library-settings');await page.locator('#library-settings').press('Enter');
  assert.equal(await page.locator('#auto-descriptions').isChecked(),false);
  await page.locator('[data-author=start]').press('Enter');
  await page.locator('[data-author=pause]').press('Enter');
  await page.locator('[data-author=start]').waitFor();
  await page.locator('[data-author=start]').click();
  await page.locator('[data-author=cancel]').click();
  await page.locator('[data-author=start]').waitFor();
  await page.locator('#auto-descriptions').check();
  await page.waitForFunction(()=>descriptionStatus.automatic);
  const dir=fixture+'/skills/new-example';fs.mkdirSync(dir);fs.writeFileSync(dir+'/SKILL.md','---\nname: new-example\ndescription: Test\n---\nInstructions.');
  await page.waitForFunction(()=>skills.some(s=>s.id==='new-example'&&s.authored));
  await page.locator('#auto-descriptions').uncheck();await page.waitForFunction(()=>!descriptionStatus.automatic);await close();
 });
 await checked('Separate sync errors use real newlines',async()=>{
  for(const n of ['invalid-a','invalid-b']){const dir=fixture+'/skills/'+n;fs.mkdirSync(dir);fs.writeFileSync(dir+'/SKILL.md','invalid');}
  await page.waitForFunction(()=>document.querySelector('footer pre')?.textContent.includes('invalid-b'));
  assert.match(await page.locator('footer pre').textContent(),/invalid-a:.*\ninvalid-b:/);
 });
 await checked('Nonce policy and untrusted skill text in library views',async()=>{
  const response=await page.request.get(url);
  const csp=response.headers()['content-security-policy'];
  assert.match(csp,/script-src 'nonce-/);assert.ok(!csp.includes('unsafe-inline'));
  const dir=fixture+'/skills/bad<em>name';fs.mkdirSync(dir);
  fs.writeFileSync(dir+'/SKILL.md','---\nname: "<em>bad</em>"\ndescription: "<img src=x>"\n---\nTest');
  const good=fixture+'/skills/plain';fs.mkdirSync(good);
  fs.writeFileSync(good+'/SKILL.md','---\nname: plain\ndescription: "<em>plain</em>"\n---\nTest');
  fs.writeFileSync(good+'/<em>bad.txt',Buffer.from([255]));
  await page.waitForFunction(()=>skills.some(s=>s.id==='plain'));
  await page.locator('[data-view="all"]').click();await page.locator('.skill-row[data-skill="plain"]').press('Enter');
  assert.match(await page.locator('.detail').innerText(),/<em>bad.txt/);
  await page.locator('#save').click();
  for(const v of ['all','saved','overview','reference','manage']){
    await reveal('[data-view="'+v+'"]');await page.locator('[data-view="'+v+'"]').click();assert.equal(await page.locator('#content em').filter({hasText:/bad|plain/}).count(),0);
  }
  await page.locator('.library-name').filter({hasText:'Plain'}).first().press('Enter');
  assert.match(await page.locator('#dialog-body').innerText(),/<em>plain/);await close();
 });
 await checked('Live sync preserves scroll, menus, focus and typed text',async()=>{
  await page.locator('[data-view="all"]').press('Enter');
  const last=page.locator('.skill-row').last();await last.press('Enter');await last.focus();
  const before=await page.locator('.skill-list').evaluate(el=>el.scrollTop);
  const id=await last.getAttribute('data-skill');
  const dir=fixture+'/skills/aaa-live';fs.mkdirSync(dir);
  function edit(n){fs.writeFileSync(dir+'/SKILL.md','---\nname: aaa-live\ndescription: Background '+n+'\n---\nUpdated');}
  edit(1);await page.locator('[data-skill="aaa-live"]').first().waitFor();
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.skill),id);
  assert.equal(await page.locator('.skill-list').evaluate(el=>el.scrollTop),before);
  await reveal('[data-view=manage]');await page.locator('[data-view="manage"]').click();await page.locator('[data-manage-tab="installed"]').first().click();
  await page.locator('#search').fill('aaa-live');
  await page.locator('#add-skills-menu summary').press('Enter');
  assert.ok(await page.locator('#add-skills-menu').evaluate(el=>el.open));
  await page.evaluate(async()=>{lastManage='';await loadManage();});
  assert.ok(await page.locator('#add-skills-menu').evaluate(el=>el.open));
  edit(2);
  await page.locator('.library-row').filter({hasText:'Background 2'}).waitFor();
  assert.equal(await page.locator('#search').inputValue(),'aaa-live');
  assert.ok(await page.locator('#add-skills-menu').evaluate(el=>el.open));
  await page.locator('#add-skills-menu summary').press('Enter');await page.locator('#search').fill('');
 });
 await checked('Late favorite responses keep focus and scroll on the new selection',async()=>{
  await page.locator('[data-view="all"]').press('Enter');
  await page.locator('.skill-row').first().press('Enter');
  const last=page.locator('.skill-row').last();
  let release;
  const held=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/preferences',async route=>{await held;await route.continue();},{times:1});
  const writing=page.waitForRequest('**/api/preferences');
  await page.locator('#save').click();
  const pending=await writing;
  await last.press('Enter');await last.focus();
  const id=await last.getAttribute('data-skill');
  const top=await page.locator('.skill-list').evaluate(el=>el.scrollTop);
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.skill),id);
  const completed=page.waitForResponse(response=>response.request()===pending);
  release();
  assert.ok((await completed).ok());
  await page.locator('#toast').filter({hasText:'Saved list updated'}).waitFor();
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.skill),id);
  assert.equal(await page.locator('.skill-list').evaluate(el=>el.scrollTop),top);
  await page.locator('[data-view="manage"]').press('Enter');
 });
 await checked('Invalid metadata remains visible and BOM bytes survive discovery',async()=>{
  await page.locator('[data-manage-tab="installed"]').first().click();
  const dir=fixture+'/skills/attention';fs.mkdirSync(dir);fs.writeFileSync(dir+'/SKILL.md','broken');
  const button=page.locator('[data-library-detail="attention"].library-name');
  await button.filter({hasText:'Needs attention'}).press('Enter');
  assert.match(await page.locator('#dialog-body').innerText(),/frontmatter/);await close();
  fs.writeFileSync(dir+'/SKILL.md','\ufeff---\nname: attention\ndescription: Corrected\n---\nInstructions.');
  await page.locator('.library-row').filter({hasText:'Corrected'}).waitFor();
  assert.equal(fs.readFileSync(dir+'/SKILL.md','utf8').charCodeAt(0),65279);
 });
 await checked('Choose a valid subset of a large mixed repository',async()=>{
  await page.locator('[data-manage-tab="installed"]').first().click();
  fs.writeFileSync(fixture+'/large-repo','1');
  await addMenu('#import-skill');await page.locator('#import-mode').selectOption('github');await page.locator('#repo-url').fill('https://github.com/fixture/skills');
  await page.locator('#import-form button[type=submit]').click();await page.locator('#repo-search').fill('example-31');
  assert.match(await page.locator('#dialog-body').innerText(),/frontmatter/);
  await page.locator('[data-repo-option]:visible input').check();await page.locator('#repo-stage').press('Enter');
  await page.locator('#discard-draft').waitFor();assert.match(await page.locator('#dialog-body').innerText(),/example-31/);
  await page.locator('#discard-draft').click();fs.unlinkSync(fixture+'/large-repo');
 });
 await checked('Storage review preserves recent copies',async()=>{
  await page.locator('[data-manage-tab="installed"]').first().click();
  await page.locator('#maintenance').click();await page.locator('[data-maint-page="storage"]').press('Enter');
  await page.locator('#clean-storage').waitFor();assert.equal(await page.locator('#clean-storage').isDisabled(),true);await close();
 });
 await checked('Map a backup to a registered library before restore',async()=>{
  await page.locator('[data-manage-tab="installed"]').first().click();
  const dir=fixture+'/skills/example-0-test';fs.mkdirSync(dir);fs.writeFileSync(dir+'/SKILL.md','---\nname: example-0-test\ndescription: Example\n---\nHello');
  await page.waitForFunction(()=>skills.some(s=>s.id==='example-0-test'));
  const backup=await api('/api/workbench',{op:'backup-export',ids:['example-0-test']});
  await page.locator('#maintenance').click();await page.locator('[data-maint-page="backup"]').click();
  await page.locator('#maint-backup-file').setInputFiles({name:'move.zip',mimeType:'application/zip',buffer:Buffer.from(backup.data,'base64')});
  await page.locator('#maint-backup-preview').click();
  const picker=page.locator('[data-map]');
  const option=picker.locator('option').filter({hasText:fixture+'/.cursor/skills'});
  await picker.selectOption(await option.getAttribute('value'));
  await page.locator('.source-path').filter({hasText:'.cursor/skills/'}).waitFor();
  await page.locator('[data-restore-select]').check();await page.locator('#maint-restore').press('Enter');
  await page.getByText('Restore results').waitFor();
  assert.ok(fs.existsSync(fixture+'/.cursor/skills/example-0-test/SKILL.md'));await close();
 });
 await checked('Archive and restore an agent copy by keyboard',async()=>{
  await page.locator('[data-manage-tab="installed"]').first().click();
  const row=page.locator('.library-name').filter({hasText:/Diagnosing bugs/i}).first();
  await row.press('Enter');
  await page.locator('dialog [data-remove]').press('Enter');
  await page.locator('#confirm-remove').press('Enter');
  await row.waitFor({state:'detached'});
  assert.ok(!fs.existsSync(fixture+'/.codex/skills/diagnosing-bugs/SKILL.md'));
  await reveal('#show-removed');await page.locator('#show-removed').filter({hasText:/·/}).press('Enter');
  await page.locator('.archive-row').filter({hasText:/Diagnosing bugs/i}).locator('[data-restore]').press('Enter');
  await row.waitFor();
  assert.ok(fs.existsSync(fixture+'/.codex/skills/diagnosing-bugs/SKILL.md'));
 });
 await checked('Outside instructions stay private and repairing a link restores the skill',async()=>{
  await page.locator('[data-manage-tab="installed"]').first().press('Enter');
  const folder=fixture+'/skills/link-review',file=folder+'/SKILL.md',outside=fixture+'/private.md';
  const text='---\nname: link-review\ndescription: PRIVATE_MARKER\n---\nExample.';
  fs.mkdirSync(folder);fs.writeFileSync(outside,text);fs.symlinkSync(outside,file);
  await page.locator('.sidebar footer').filter({hasText:/link-review.*outside/}).waitFor({state:'attached'});
  const row=page.locator('.library-row').filter({hasText:'Link review'});
  await row.waitFor();
  assert.doesNotMatch(await row.innerText(),/PRIVATE_MARKER/);
  fs.unlinkSync(file);fs.writeFileSync(file,text.replace('PRIVATE_MARKER','Repaired locally'));
  await row.filter({hasText:'Repaired locally'}).waitFor();
  await row.locator('.library-name').press('Enter');
  assert.match(await page.locator('#dialog-body').innerText(),/Repaired locally/);await close();
  assert.equal(fs.readFileSync(outside,'utf8'),text);
 });
 await checked('Narrow history controls keep scope and timeframe readable',async()=>{
  await page.setViewportSize({width:390,height:844});
  await reveal('[data-manage-tab="for-you"]');await page.locator('[data-manage-tab="for-you"]').first().press('Enter');
  await page.locator('#usage-days').selectOption('7');
  await page.locator('#usage-scope').selectOption('all');
  await page.locator('#preview-usage').press('Enter');
  await page.locator('.history-coverage').waitFor();
  const controls=page.locator('.usage-controls');
  await controls.screenshot({path:out+'/scope-mobile.png'});
  const boxes=await controls.locator('select,button').evaluateAll(els=>els.map(e=>e.getBoundingClientRect().toJSON()));
  assert.equal(boxes.length,4);
  for(const [i,a] of boxes.entries())for(const b of boxes.slice(i+1)){
   assert.ok(a.right<=b.left||b.right<=a.left||a.bottom<=b.top||b.bottom<=a.top,JSON.stringify([a,b]));
  }
  assert.equal(await page.locator('#usage-days').inputValue(),'7');
  assert.equal(await page.locator('#usage-scope').inputValue(),'all');
  await page.locator('#discard-usage').press('Enter');
 });
 await checked('What’s new opens the advertised backup and recovery tools',async()=>{
  await reveal('#whats-new');await page.locator('#whats-new').press('Enter');
  const item=page.locator('.release-items article').filter({hasText:'Maintain and recover'});
  assert.doesNotMatch(await item.innerText(),/Maintain library in Add skills/);
  await item.locator('button').press('Enter');
  await page.locator('[data-maint-page="recovery"]').waitFor();
  await page.locator('[data-maint-page="backup"]').press('Enter');
  await page.locator('#maint-backup-file').waitFor();await close();
 });
 await checked('Escape returns to the same installed copy after inspecting details',async()=>{
  await reveal('[data-view=manage]');await page.locator('[data-view=manage]').press('Enter');
  await page.setViewportSize({width:1440,height:900});
  await page.locator('[data-manage-tab=installed]').first().press('Enter');
  await page.locator('#search').fill('');
  const row=page.locator('.library-name').last();
  await row.focus();
  const id=await row.getAttribute('data-library-detail');
  await row.press('Enter');await page.locator('dialog [data-remove]').waitFor();
  await page.evaluate(()=>{window.dialogClosed=new Promise(resolve=>document.querySelector('dialog.skill-dialog').addEventListener('close',()=>resolve(),{once:true}));});
  await page.keyboard.press('Escape');await page.evaluate(()=>window.dialogClosed);
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.libraryDetail||document.activeElement.id),id);
 });
 await checked('Edit context descriptions only through reviewed replacement',async()=>{
  await reveal('[data-view=manage]');await page.locator('[data-view=manage]').press('Enter');
  await page.locator('[data-manage-tab=installed]').first().press('Enter');
  const folder=fixture+'/skills/context-edit',file=folder+'/SKILL.md';
  fs.mkdirSync(folder);
  const original='---\nname: context-edit\ndescription: A long and repetitive description for editing a draft.\n---\nLocal instructions.';
  fs.writeFileSync(file,original);fs.writeFileSync(folder+'/notes.md','Keep me');
  await page.locator('.library-name[data-library-detail="context-edit"]').waitFor();
  await reveal('#context-report');await page.locator('#context-report').press('Enter');await page.locator('#context-agent').selectOption('codex');
  await page.locator('[data-context-edit="context-edit"]').press('Enter');
  const revised=original.replace(/A long.*draft\./,'Edit drafts.');
  await page.locator('#draft-content').fill(revised);await page.locator('#validate-draft').press('Enter');
  await page.locator('#apply-draft:enabled').press('Enter');await page.locator('#compare-replacement').press('Enter');
  assert.equal(fs.readFileSync(file,'utf8'),original);assert.ok(await page.locator('#replace-skill').isDisabled());
  await page.locator('#confirm-replacement').check();await page.locator('#replace-skill').press('Enter');
  await page.locator('dialog.skill-dialog').waitFor({state:'hidden'});
  assert.equal(fs.readFileSync(file,'utf8'),revised);assert.equal(fs.readFileSync(folder+'/notes.md','utf8'),'Keep me');
  assert.ok(fs.readdirSync(fixture+'/state/archive').some(key=>{
    const path=fixture+'/state/archive/'+key+'/skill/SKILL.md';return fs.existsSync(path)&&fs.readFileSync(path,'utf8')===original;
  }));
 });
 await checked('Local artwork matches, previews, persists and resets without editing instructions',async()=>{
  await page.locator('[data-view="all"]').click();
  const file=fixture+'/skills/context-edit/SKILL.md',original=fs.readFileSync(file);
  await page.locator('[data-skill="context-edit"].skill-row').click();
  const change=page.locator('#change-art');
  await change.click();
  await page.locator('#art-query').fill('review');
  await page.locator('[data-art="review"]').click();
  await page.locator('#art-save').click();
  await page.locator('dialog.skill-dialog').waitFor({state:'hidden'});
  await change.click();
  assert.equal(await page.locator('#art-label').innerText(),'Code review');
  await page.locator('#art-file').setInputFiles({name:'custom.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30"><circle cx="15" cy="15" r="10" fill="orange"/></svg>')});
  await page.locator('#art-preview img').waitFor();
  await page.locator('#art-save').click();
  await change.locator('img').waitFor();
  await page.reload();
  await page.locator('[data-skill="context-edit"].skill-row').click();
  await change.locator('img').waitFor();
  assert.match(await change.locator('img').getAttribute('src'),/^data:image\/png;base64,/);
  await change.click();
  await page.locator('#art-auto').click();
  await page.locator('#art-save').click();
  await change.locator('svg').waitFor();
  assert.deepEqual(fs.readFileSync(file),original);
 });
 await checked('Grouped library keeps a copy selected through comparison, files, keyboard and narrow layouts',async()=>{
  await page.setViewportSize({width:1440,height:900});
  const row=page.locator('.skill-row[data-skill="browser-example"]');
  await row.waitFor();
  const sizes=await page.locator('.skill-row').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect()));
  assert.ok(sizes.filter(r=>r.top>=0&&r.bottom<=900).length>=8);
  assert.ok(sizes[0].top>=await page.locator('.topbar').evaluate(el=>el.getBoundingClientRect().bottom));
  await page.keyboard.press('/');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'search');
  await page.locator('#search').fill('browser-example');
  await page.waitForFunction(()=>document.querySelectorAll('.skill-row').length===1);
  assert.match(await page.locator('#desk-summary').innerText(),/1 skill · 2 copies/);
  await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
  assert.equal(await row.getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('.copy-line').count(),2);
  const paths=[fixture+'/skills/browser-example/SKILL.md',fixture+'/.codex/skills/browser-example/SKILL.md'];
  const before=paths.map(path=>fs.readFileSync(path,'utf8'));
  await page.locator('[data-compare-copies]').click();
  await page.locator('#copy-comparison-result').filter({hasText:'diverged'}).waitFor();
  assert.equal(await page.locator('#run-copy-comparison:visible').count(),0);
  assert.deepEqual(paths.map(path=>fs.readFileSync(path,'utf8')),before);
  await page.screenshot({path:out+'/named-comparison.png'});
  await close();
  assert.equal(await page.locator('#search').inputValue(),'browser-example');
  await page.locator('#search').fill('context-edit');
  await page.locator('[data-skill="context-edit"].skill-row').click();
  await page.locator('.panel-tabs [data-panel="Files"]').click();
  await page.locator('#desk-file').selectOption('notes.md');
  await page.locator('.file-text').filter({hasText:'Keep me'}).waitFor();
  await page.locator('.panel-tabs [data-panel="History"]').click();
  await page.waitForFunction(()=>!document.querySelector('#panel-body').textContent.includes('Loading'));
  await page.locator('.panel-tabs [data-panel="Overview"]').click();
  await page.locator('#search').fill('');
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:390,height:844});
  await page.locator('.skill-row').first().waitFor();
  await page.waitForFunction(()=>document.querySelectorAll('.skill-row').length>180);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  assert.ok(await page.locator('.skill-row').first().evaluate(el=>el.getBoundingClientRect().bottom<844));
  await page.locator('.skill-row').last().press('Enter');
  await page.locator('#back-list').waitFor();
  const selectedId=await page.locator('.skill-row[aria-pressed="true"]').getAttribute('data-skill');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.skill),selectedId);
  await page.setViewportSize({width:1440,height:900});
  await page.locator('#search').fill('');
 });
 await checked('The file picker preserves repeated spaces and notices a missing selection',async()=>{
  const dir=fixture+'/skills/context-edit/references',first=dir+'/nested file.md',second=dir+'/nested  file.md';
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(first,'First document');fs.writeFileSync(second,'Second document');
  try {
   await page.locator('.skill-row[data-skill="context-edit"]').click();
   await page.locator('.panel-tabs [data-panel=Files]').click();
   const picker=page.locator('#desk-file');
   await picker.selectOption('references/nested  file.md');
   await page.locator('.file-text').filter({hasText:'Second document'}).waitFor();
   fs.unlinkSync(second);
   await page.evaluate(()=>refreshView(render));
   await page.locator('#desk-file option:checked').filter({hasText:'File unavailable'}).waitFor({state:'attached'});
   await picker.selectOption('SKILL.md');
   await page.locator('.file-text').filter({hasText:'name: context-edit'}).waitFor();
   await page.locator('.panel-tabs [data-panel=Overview]').click();
  } finally {
   fs.rmSync(first,{force:true});fs.rmSync(second,{force:true});
  }
 });
 await checked('Failed bookmarks can be retried without inverting their state',async()=>{
  await page.locator('.skill-row[data-skill="context-edit"]').click();
  const mark=page.locator('#save'),old=await mark.getAttribute('aria-pressed');
  await page.evaluate(()=>{
   const fetch=window.fetch;
   window.fetch=(url,options)=>{
    if(url==='/api/preferences'&&options?.method==='POST'&&JSON.parse(options.body).saved){
     window.fetch=fetch;
     return Promise.reject(Error('Synthetic save failure'));
    }
    return fetch(url,options);
   };
  });
  await mark.click();
  await page.locator('#toast').filter({hasText:'Could not update Saved'}).waitFor();
  assert.equal(await mark.getAttribute('aria-pressed'),old);
  await mark.click();
  await page.locator('#save[aria-pressed="'+(old==='false')+'"]').waitFor();
  assert.equal((await page.evaluate(()=>api('/api/preferences'))).saved.includes('context-edit'),old==='false');
  await mark.click();
  await page.locator('#save[aria-pressed="'+old+'"]').waitFor();
 });
 await checked('A slow artwork save cannot silently discard a second choice',async()=>{
  await page.locator('.skill-row[data-skill="context-edit"]').click();
  await page.locator('#change-art').click();
  await page.locator('[data-art=review]').click();
  let release;
  const gate=new Promise(resolve=>release=resolve);
  const saving=request=>request.url().endsWith('/api/desk-preference')&&request.postDataJSON().key==='artwork.context-edit';
  const delay=async route=>{if(saving(route.request()))await gate;await route.continue();};
  await page.route('**/api/desk-preference',delay);
  try {
   const req=page.waitForRequest(saving);
   await page.locator('#art-save').click();await req;
   assert.equal(await page.locator('#art-auto').isDisabled(),true);
   assert.equal(await page.locator('[data-art=debug]').isDisabled(),true);
  } finally {
   release();
   await page.locator('dialog.skill-dialog').waitFor({state:'hidden'});
   await page.unroute('**/api/desk-preference',delay);
  }
  await page.locator('#change-art').click();
  assert.equal(await page.locator('#art-label').innerText(),'Code review');
  await page.locator('#art-auto').click();
  await page.locator('#art-save').click();
  await page.locator('dialog.skill-dialog').waitFor({state:'hidden'});
 });
 await require('./quick_browser.cjs')({page,checked,fixture,close,out});
 await require('./insights_browser.cjs')({page,checked,fixture,close,out});
 await page.setViewportSize({width:1320,height:845});
 await require('./sharing_browser.cjs')({page,checked,fixture,close,out});
 await checked('Unavailable projects reopen the right repository through a reviewed preview',async()=>{
  const oldPath=fixture+'/before-move',newPath=fixture+'/after-move';
  fs.mkdirSync(oldPath+'/.git',{recursive:true});
  const moved=await api('/api/project-add',{name:'Moved project',path:oldPath});
  fs.renameSync(oldPath,newPath);
  await page.reload();
  await page.locator('#project-scope option[value="'+moved.id+'"]').waitFor({state:'attached'});
  await page.locator('#project-scope').selectOption(moved.id);
  await page.locator('#reconnect-project').click();
  await page.locator('#maint-reconnect-project').waitFor();
  assert.equal(await page.locator('#maint-reconnect-project').inputValue(),moved.id);
  await page.locator('#maint-reconnect-path').fill(newPath);
  await page.locator('#maint-reconnect-preview').click();
  await page.locator('#maint-confirm-move').waitFor();
  const registration=async()=> (await (await page.request.get(url+'/api/projects')).json()).find(p=>p.id===moved.id);
  assert.equal((await registration()).path,moved.path);
  await page.locator('#maint-confirm-move').click();
  await page.locator('#dialog-title').filter({hasText:'Location updated'}).waitFor();
  await close();
  await page.locator('#first-import').waitFor();
  assert.equal(await page.locator('#project-scope').inputValue(),moved.id);
  assert.equal((await registration()).available,true);
  assert.deepEqual(fs.readdirSync(newPath),['.git']);
 });
 await require('./workflow_browser.cjs')({page,checked,fixture,close,out,api});
 await checked('No runtime or console errors',async()=>assert.deepEqual(errors,[]));
 }catch(error){fs.writeFileSync(out+'/failure.txt',await page.locator('body').innerText());await page.screenshot({animations:'disabled',path:out+'/failure.png'});throw error;}finally{fs.writeFileSync(out+'/checks.json',JSON.stringify({url,checks,errors},null,2));await browser.close();}
 console.log(JSON.stringify(checks));
})().catch(e=>{console.error(e);process.exitCode=1;});

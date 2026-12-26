const templates = [
  { id: 'proposal', name: 'Client proposal', desc: 'Present a clear scope, approach, and next step.', icon: '✧', cls: 'ic-purple', type: 'New business' },
  { id: 'brief', name: 'Project brief', desc: 'Align your team around the client’s goals.', icon: '▤', cls: 'ic-blue', type: 'Project setup' },
  { id: 'kickoff', name: 'Kickoff checklist', desc: 'Make the handoff to delivery feel effortless.', icon: '✓', cls: 'ic-green', type: 'Client onboarding' }
];
// Keep the historical storage keys so existing local drafts and preferences survive the VEXUSN rebrand.
const key = 'flowforge-ai-state-v1', cloudUiKey = 'flowforge-ai-cloud-ui-v1';
const steps = ['Intake captured', 'Proposal reviewed', 'Project brief shared', 'Kickoff ready'];
let legacyState = loadState(), state = { ...legacyState, docs: [], workflows: [] }, editingId = null, toastTimer;
let aiAvailable = false, cloudEnabled = false, authRequired = false, saveQueue = Promise.resolve(true), signedInUser = null;
let assistantHistoryKey = 'vexusn-assistant-history-local';
let assistantMessages = [];
function loadAssistantHistory(key) { try { const items = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(items) ? items.filter(item => ['user', 'assistant'].includes(item.role) && typeof item.content === 'string').slice(-80) : []; } catch { return []; } }
let assistantBusy = false;
state.workflows = (state.workflows || []).map(w => ({
  ...w, id: w.id || crypto.randomUUID(), client: w.client || 'Existing client',
  project: w.project || w.title || 'Agency project', service: w.service || 'Client onboarding',
  step: Math.max(0, Math.min(steps.length, Number(w.step) || 0)), created: w.created || Date.now(), updated: w.updated || Date.now()
}));

function loadState() {
  try { return { docs: [], workflows: [], theme: 'dark', ...JSON.parse(localStorage.getItem(key) || '{}') }; }
  catch { return { docs: [], workflows: [], theme: 'dark' }; }
}
function saveState() {
  if (cloudEnabled) {
    try { localStorage.setItem(cloudUiKey, JSON.stringify({ theme: state.theme })); } catch {}
    const payload = JSON.stringify({ documents: state.docs, workflows: state.workflows });
    saveQueue = saveQueue.catch(() => false).then(async () => {
      const indicator = document.querySelector('.save-indicator'); if (indicator) indicator.innerHTML = '<i></i> Saving workspace…';
      const response = await fetch('/api/data', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: payload });
      if (!response.ok) { const result = await response.json().catch(() => ({})); throw new Error(result.error || 'Cloud save failed.'); }
      if (indicator) indicator.innerHTML = '<i></i> Saved to workspace';
      return true;
    }).catch(error => { const indicator = document.querySelector('.save-indicator'); if (indicator) indicator.textContent = 'Cloud save needs attention'; notify(error.message || 'Cloud save failed.'); return false; });
    return saveQueue;
  }
  if (authRequired) {
    const indicator = document.querySelector('.save-indicator');
    if (indicator) indicator.textContent = 'Sign in to save to workspace';
    notify('Not saved: sign in to store documents and workflows in your workspace.');
    return Promise.resolve(false);
  }
  try { localStorage.setItem(key, JSON.stringify(state)); return Promise.resolve(true); }
  catch { toast('Browser storage is unavailable. Download your documents to keep a copy.'); return Promise.resolve(false); }
}
function escapeHtml(value = '') { return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
function cleanDocument(html = '') {
  const source = document.createElement('template'); source.innerHTML = html;
  const allowed = new Set(['P','H1','H2','H3','UL','OL','LI','BR','B','STRONG','I','EM','HR','A']);
  const walk = node => [...node.childNodes].forEach(child => {
    if (child.nodeType !== Node.ELEMENT_NODE) return;
    if (['SCRIPT','STYLE','IFRAME','OBJECT','SVG','MATH'].includes(child.tagName)) { child.remove(); return; }
    walk(child);
    if (!allowed.has(child.tagName)) { child.replaceWith(...child.childNodes); return; }
    [...child.attributes].forEach(attr => child.removeAttribute(attr.name));
  });
  walk(source.content); return source.innerHTML;
}
function dateLabel(value) { return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }
function notify(message) { const el = document.getElementById('toast'); el.textContent = message; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2400); }
async function refreshAiStatus() {
  const label=document.getElementById('ai-label'), dot=document.getElementById('ai-status');
  try {
    const response=await fetch('/api/health'), health=await response.json();
    const serverAiAvailable=Boolean(response.ok&&health.aiAvailable);
    aiAvailable=serverAiAvailable&&(!health.authRequired||cloudEnabled);
    const signInNeeded=serverAiAvailable&&Boolean(health.authRequired)&&!cloudEnabled;
    document.getElementById('sign-out').classList.toggle('hidden',!cloudEnabled);
    label.textContent=aiAvailable?'AI DRAFTING CONFIGURED':signInNeeded?'LOCAL DEMO · SIGN IN FOR AI':'TEMPLATE DEMO · AI NOT CONFIGURED';
    dot.style.background=aiAvailable?'#6bc39d':'#d8aa70';
  } catch {
    aiAvailable=false;label.textContent='LOCAL DEMO · OFFLINE';dot.style.background='#d8aa70';
  }
  const assistantInput=document.getElementById('assistant-input'),assistantSend=document.getElementById('assistant-send');
  if(assistantInput)assistantInput.disabled=false;
  if(assistantSend)assistantSend.disabled=false;
  const note=document.getElementById('assistant-config-note');
  if(note)note.textContent=aiAvailable?'Responses may be inaccurate. Review important information.':'Local demo assistant is available. No AI API calls are made; sign in to use private workspace features.';
  const listingButton=document.querySelector('#agent-product-form button[type="submit"]');
  if(listingButton)listingButton.disabled=!aiAvailable;
  const listingFeedback=document.getElementById('agent-product-feedback');
  if(!aiAvailable&&listingFeedback)listingFeedback.textContent='AI listing drafts are paused in this no-cost demo. Use the manual Add product form to create a draft.';
}
function showModal(content) { document.getElementById('modal-content').innerHTML = content; document.getElementById('modal').classList.remove('hidden'); }
function closeModal() { document.getElementById('modal').classList.add('hidden'); }

function renderTemplates() {
  document.getElementById('template-grid').innerHTML = templates.map(t => `<article class="template-card" data-template="${t.id}"><div class="template-icon ${t.cls}">${t.icon}</div><h3>${t.name}</h3><p>${t.desc}</p><div class="card-bottom"><span class="template-type">${t.type}</span><span class="card-arrow">↗</span></div></article>`).join('');
  document.querySelectorAll('[data-template]').forEach(el => el.onclick = () => openIntake(el.dataset.template));
}
function renderDocuments() {
  const query = (document.getElementById('document-search')?.value || '').toLowerCase();
  const filter = document.getElementById('document-filter')?.value || 'all';
  const docs = [...state.docs].sort((a,b) => b.updated-a.updated).filter(d => (filter === 'all' || d.template === filter) && `${d.title} ${d.client}`.toLowerCase().includes(query));
  const markup = docs.length ? docs.map(d => `<div class="doc-row" data-edit="${escapeHtml(d.id)}"><div class="doc-name"><span class="recent-icon">${templates.find(t => t.id === d.template)?.icon || '▤'}</span><span>${escapeHtml(d.title)}</span></div><div class="doc-sub">${escapeHtml(d.client)}</div><div class="doc-date">Edited ${dateLabel(d.updated)}</div><span class="status">Draft</span></div>`).join('') : '<div class="empty-state"><span>▤</span><strong>No documents found.</strong><br>Create a client pack to get started.</div>';
  for (const id of ['all-documents-list','recent-list']) { const node = document.getElementById(id); if (!node) continue;
    if (id === 'recent-list') node.innerHTML = docs.slice(0,4).map(d => `<div class="recent-item" data-edit="${escapeHtml(d.id)}"><span class="recent-icon">${templates.find(t => t.id === d.template)?.icon || '▤'}</span><span class="recent-meta"><strong>${escapeHtml(d.title)}</strong><small>${escapeHtml(d.client)} · ${dateLabel(d.updated)}</small></span><span class="status">Draft</span></div>`).join('') || '<div class="empty-state"><span>▤</span><strong>Your next client pack starts here.</strong><br>Build a proposal, project brief, and kickoff checklist together.</div>';
    else node.innerHTML = markup;
    node.querySelectorAll('[data-edit]').forEach(el => el.onclick = () => openEditor(el.dataset.edit));
  }
  document.getElementById('doc-count').textContent = state.docs.length;
}
function renderWorkflows() {
  const workflows = [...state.workflows].sort((a,b) => b.updated-a.updated);
  const short = document.getElementById('workflow-list'), full = document.getElementById('workflow-full');
  if (!workflows.length) {
    short.innerHTML = '<div class="empty-state"><span>⟳</span><strong>No client work in motion yet.</strong><br>Start a client pack to create its onboarding workflow.</div>';
    full.innerHTML = '<div class="empty-state panel"><span>⟳</span><strong>Your client workflows will appear here.</strong><br>Build a client pack to begin.</div>'; return;
  }
  short.innerHTML = workflows.slice(0,3).map(w => `<div class="workflow-item"><div class="workflow-title"><span>${escapeHtml(w.client)} · ${escapeHtml(w.project)}</span><small>${w.step}/${steps.length} complete</small></div><div class="progress-track"><div class="progress-fill" style="width:${Math.round(w.step/steps.length*100)}%"></div></div><button class="workflow-cta" data-advance="${escapeHtml(w.id)}">${w.step < steps.length ? `Complete: ${steps[w.step]}` : '✓ Onboarding complete'}</button></div>`).join('');
  full.innerHTML = workflows.map(w => `<div class="panel"><div class="panel-heading"><div><h2>${escapeHtml(w.client)} · ${escapeHtml(w.project)}</h2><p>${escapeHtml(w.service)} · Started ${dateLabel(w.created)}</p></div><span class="pulse-badge"><i></i> ${w.step === steps.length ? 'Complete' : 'In progress'}</span></div><div class="progress-track"><div class="progress-fill" style="width:${Math.round(w.step/steps.length*100)}%"></div></div><div class="workflow-steps">${steps.map((label,i) => `<span class="step ${i<w.step?'done':i===w.step?'active':''}"><i class="step-num">${i<w.step?'✓':i+1}</i>${label}</span>${i<steps.length-1?'<i class="step-line"></i>':''}`).join('')}</div><button class="workflow-cta" data-advance="${escapeHtml(w.id)}">${w.step < steps.length ? `Mark “${steps[w.step]}” complete →` : '✓ Client onboarding complete'}</button></div>`).join('');
  document.querySelectorAll('[data-advance]').forEach(el => el.onclick = () => advanceWorkflow(el.dataset.advance));
}
function advanceWorkflow(id) { const workflow = state.workflows.find(w => w.id === id); if (!workflow || workflow.step >= steps.length) return; workflow.step++; workflow.updated = Date.now(); saveState(); renderWorkflows(); notify(workflow.step === steps.length ? 'Client onboarding complete.' : `${steps[workflow.step-1]} — marked complete.`); }

function openIntake(templateId = 'pack') {
  showModal(`<div class="eyebrow">AGENCY CLIENT ONBOARDING</div><h2>${templateId === 'pack' ? 'Create a client pack' : `Draft a ${templates.find(t=>t.id===templateId)?.name.toLowerCase()}`}</h2><p class="modal-lead">One intake creates a proposal, delivery brief, kickoff checklist, and a trackable workflow.</p><div class="wizard-progress"><span class="wizard-current" id="wizard-current">01 / 03 · CLIENT</span><div class="progress-track"><div class="progress-fill" id="wizard-bar" style="width:33%"></div></div><div class="wizard-labels"><span>Client</span><span>Scope</span><span>Review</span></div></div><form id="intake-form"><div class="intake-step" data-step="0"><div class="form-row"><div class="field"><label for="client">Client or brand</label><input id="client" name="client" placeholder="e.g. Acme Studio" required></div><div class="field"><label for="project">Project name</label><input id="project" name="project" placeholder="e.g. Brand refresh" required></div></div><div class="field"><label for="service">Agency service</label><input id="service" name="service" placeholder="e.g. Brand strategy and identity" required></div></div><div class="intake-step" data-step="1" hidden><div class="form-row"><div class="field"><label for="timeline">Target timeline</label><input id="timeline" name="timeline" placeholder="e.g. 6 weeks"></div><div class="field"><label for="budget">Proposed budget (optional)</label><input id="budget" name="budget" placeholder="e.g. $8,000"></div></div><div class="field"><label for="goal">Client’s goal</label><textarea id="goal" name="goal" placeholder="What outcome does the client want?" required></textarea></div><div class="field"><label for="notes">Scope or context</label><textarea id="notes" name="notes" placeholder="Deliverables, constraints, stakeholders, or notes"></textarea></div></div><div class="intake-step" data-step="2" hidden><div class="panel"><h2 id="review-title">Your client pack</h2><p class="subhead" id="review-client"></p><div class="review-summary" id="review-summary"></div><p class="template-type">You’ll get three editable drafts and a four-step onboarding tracker. Confirm commercial details with your client before sharing.</p></div></div><div class="modal-actions"><button type="button" class="secondary-button" id="intake-cancel">Cancel</button><button type="button" class="secondary-button hidden" id="intake-back">Back</button><button type="button" class="primary-button" id="intake-next">Continue →</button><button class="primary-button hidden" id="intake-submit">✦ ${templateId === 'pack' ? 'Create client pack' : 'Create draft'}</button></div></form><p class="template-type" style="margin-top:13px"><span id="generation-mode">Checking generation mode…</span> · Drafts are saved to your private workspace.</p>`);
  document.getElementById('intake-cancel').onclick = closeModal;
  const form=document.getElementById('intake-form'), panels=[...form.querySelectorAll('.intake-step')]; let current=0;
  const update=()=>{panels.forEach((panel,index)=>panel.hidden=index!==current);document.getElementById('wizard-current').textContent=[`01 / 03 · CLIENT`,`02 / 03 · SCOPE`,`03 / 03 · REVIEW`][current];document.getElementById('wizard-bar').style.width=`${(current+1)*100/3}%`;document.getElementById('intake-back').classList.toggle('hidden',current===0);document.getElementById('intake-next').classList.toggle('hidden',current===2);document.getElementById('intake-submit').classList.toggle('hidden',current!==2);document.getElementById('intake-cancel').classList.toggle('hidden',current!==0);if(current===2){const v=Object.fromEntries(new FormData(form));document.getElementById('review-title').textContent=`${v.project} · client pack`;document.getElementById('review-client').textContent=`Prepared for ${v.client} · ${v.service}`;document.getElementById('review-summary').innerHTML=`<p><b>Goal:</b> ${escapeHtml(v.goal)}</p><p><b>Timeline:</b> ${escapeHtml(v.timeline||'To be agreed')} · <b>Budget:</b> ${escapeHtml(v.budget||'To be agreed')}</p><p><b>Scope notes:</b> ${escapeHtml(v.notes||'None added')}</p><p><b>Included:</b> proposal · project brief · kickoff checklist</p>${aiAvailable?'<label class="ai-consent"><input type="checkbox" id="ai-consent" required> Send this intake to OpenAI to generate drafts. API usage may incur charges to the connected account.</label>':'<p><b>Generation:</b> Local template demo (no API call).</p>'}`;}};
  document.getElementById('intake-next').onclick=()=>{if(current<2){const required=panels[current].querySelectorAll('[required]');if([...required].some(input=>!input.reportValidity()))return;current++;update();}};
  document.getElementById('intake-back').onclick=()=>{current=Math.max(0,current-1);update();};
  form.onsubmit=event=>{event.preventDefault();if(current!==2)return;createClientWork(Object.fromEntries(new FormData(form)),templateId);};
  document.getElementById('generation-mode').textContent=aiAvailable?'AI draft generation is configured on the server.':'Template demo mode: configure the server-side AI provider to enable live drafts.';
}
function contentFor(type, v) {
  const client=escapeHtml(v.client), project=escapeHtml(v.project), service=escapeHtml(v.service), goal=escapeHtml(v.goal), notes=escapeHtml(v.notes || 'To be confirmed with the client.'), timeline=escapeHtml(v.timeline || 'To be agreed'), budget=escapeHtml(v.budget || 'To be agreed');
  if (type === 'proposal') return `<h1>Proposal · ${project}</h1><p>Prepared for <b>${client}</b></p><h2>Understanding your goals</h2><p>${goal}</p><h2>Our proposed approach</h2><p>${service}</p><p>${notes}</p><h2>Deliverables & timing</h2><p>We’ll confirm deliverables and review milestones together. Target timeline: ${timeline}.</p><h2>Investment</h2><p>Proposed budget: ${budget}. Final scope and payment schedule to be agreed in writing.</p><h2>Next step</h2><p>Review the scope, share feedback, and confirm a kickoff date.</p>`;
  if (type === 'brief') return `<h1>Project brief · ${project}</h1><p><b>Client:</b> ${client} · <b>Service:</b> ${service}</p><h2>Desired outcome</h2><p>${goal}</p><h2>Scope & context</h2><p>${notes}</p><h2>Timeline</h2><p>${timeline}</p><h2>Open questions</h2><ul><li>Confirm approvers and decision owner.</li><li>Agree on review dates and feedback windows.</li><li>Confirm final deliverables and success measures.</li></ul>`;
  return `<h1>Kickoff checklist · ${project}</h1><p><b>Client:</b> ${client} · <b>Service:</b> ${service}</p><h2>Before kickoff</h2><ul><li>Confirm signed scope, budget, and timeline.</li><li>Collect brand assets, access, and source materials.</li><li>Confirm client stakeholders and decision maker.</li><li>Schedule kickoff and first review.</li></ul><h2>Kickoff agenda</h2><ul><li>Revisit the client’s goal: ${goal}</li><li>Confirm deliverables and responsibilities.</li><li>Agree on communication channel and response times.</li><li>Set the first milestone for ${timeline}.</li></ul><h2>Project notes</h2><p>${notes}</p>`;
}
async function createClientWork(values, requested) {
  const selected = requested === 'pack' ? templates.map(t=>t.id) : [requested];
  let aiDocs = null;
  if (aiAvailable) {
    notify('Preparing your drafts with AI…');
    try {
      const response=await fetch('/api/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(values)});
      const result=await response.json(); if(!response.ok) throw new Error(result.error||'Generation failed'); aiDocs=result.documents;
    } catch(error) { notify(error.message||'AI generation failed. Your intake is still here.'); return; }
  }
  const workflow = { id: crypto.randomUUID(), client: values.client, project: values.project, service: values.service, step: 1, total: steps.length, created: Date.now(), updated: Date.now() };
  const aiByType={proposal:aiDocs?.proposal,brief:aiDocs?.brief,kickoff:aiDocs?.kickoff};
  const docs = selected.map(type => ({ id: crypto.randomUUID(), template:type, title:`${values.project} — ${templates.find(t=>t.id===type).name}`, client:values.client, project:values.project, service:values.service, content:cleanDocument(aiByType[type]||contentFor(type,values)), created:Date.now(), updated:Date.now(), workflowId:workflow.id, generatedBy:aiDocs?'openai':'template' }));
  state.docs.unshift(...docs); state.workflows.unshift(workflow); const saved=await saveState(); renderDocuments(); renderWorkflows(); closeModal();
  if(!saved){notify('Created in this session, but NOT saved. Sign in or restore cloud sync, then retry; download a copy before leaving.');openEditor(docs[0].id);return;}
  notify(aiDocs?'AI client pack and onboarding workflow created.':requested === 'pack' ? 'Template client pack and onboarding workflow created.':'Template draft and onboarding workflow created.');
  openEditor(docs[0].id);
}

function openEditor(id) {
  const doc=state.docs.find(d=>d.id===id); if(!doc) return; editingId=id;
  showModal(`<div class="eyebrow">${escapeHtml(templates.find(t=>t.id===doc.template)?.name || 'Document')} · PRIVATE DRAFT</div><input class="editor-title" id="editor-title" value="${escapeHtml(doc.title)}" aria-label="Document title"><div class="editor-toolbar"><button data-cmd="bold"><b>B</b></button><button data-cmd="italic"><i>I</i></button><button data-cmd="insertUnorderedList">• List</button><button data-cmd="formatBlock" data-val="h2">Heading</button></div><div class="editor-area" id="editor-area" contenteditable="true" spellcheck="true">${cleanDocument(doc.content)}</div><div class="editor-footer"><span>${cloudEnabled?'Saved to your private workspace':'Saved in this browser'}</span><div class="modal-actions" style="margin:0"><button class="secondary-button" id="export-doc">Download .html</button><button class="primary-button" id="save-doc">Save changes</button></div></div>`);
  document.querySelectorAll('[data-cmd]').forEach(button=>button.onclick=()=>{document.execCommand(button.dataset.cmd,false,button.dataset.val||null);document.getElementById('editor-area').focus();});
  document.getElementById('save-doc').onclick=saveEditor; document.getElementById('export-doc').onclick=exportDoc;
}
async function saveEditor() { const doc=state.docs.find(d=>d.id===editingId); if(!doc)return; doc.title=document.getElementById('editor-title').value.trim()||'Untitled document'; doc.content=cleanDocument(document.getElementById('editor-area').innerHTML); doc.updated=Date.now(); const saved=await saveState(); renderDocuments(); if(!saved){notify('NOT SAVED: keep this editor open, restore sign-in/cloud sync, then retry or download a copy.');return;} closeModal(); notify(cloudEnabled?'Document saved to your private workspace.':'Document saved in this browser only.'); }
function exportDoc() { const doc=state.docs.find(d=>d.id===editingId), title=document.getElementById('editor-title').value||doc.title; const body=cleanDocument(document.getElementById('editor-area').innerHTML); const html=`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>body{max-width:760px;margin:60px auto;font:16px/1.8 Georgia,serif;color:#252536;padding:0 24px}h1,h2{font-family:Arial,sans-serif}</style></head><body>${body}</body></html>`; const link=document.createElement('a'); link.href=URL.createObjectURL(new Blob([html],{type:'text/html'})); link.download=`${title.replace(/[^a-z0-9]+/gi,'-').toLowerCase()||'document'}.html`; link.click(); URL.revokeObjectURL(link.href); notify('Your draft downloaded as an HTML file.'); }
async function copyAssistantText(value) {
  try {
    if (window.isSecureContext && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {}
  const field = document.createElement('textarea');
  field.value = String(value || '');
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.left = '-9999px';
  field.style.opacity = '0';
  document.body.append(field);
  field.focus();
  field.select();
  field.setSelectionRange(0, field.value.length);
  let copied = false;
  try { copied = document.execCommand('copy'); } catch {}
  field.remove();
  return copied;
}
function renderAssistant() {
  const host = document.getElementById('assistant-messages'); if (!host) return;
  host.replaceChildren();
  if (!assistantMessages.length) {
    const empty = document.createElement('div'); empty.className = 'assistant-empty';
    const mark = document.createElement('div'); mark.className = 'assistant-mark'; mark.textContent = '✦';
    const title = document.createElement('h2'); title.textContent = 'What would you like to work on?';
    const copy = document.createElement('p'); copy.textContent = 'Ask a question, draft a message, summarize an idea, or make a plan.';
    empty.append(mark, title, copy); host.append(empty); return;
  }
  for (const message of assistantMessages) {
    const row = document.createElement('article'); row.className = `assistant-message ${message.role}`;
    const label = document.createElement('span'); label.className = 'assistant-message-label'; label.textContent = message.role === 'assistant' ? 'VEXUSN' : 'You';
    const text = document.createElement('div'); text.className = 'assistant-message-text'; text.textContent = message.content;
    row.append(label, text);
    if (message.role === 'assistant') {
      const copy = document.createElement('button'); copy.type = 'button'; copy.className = 'assistant-copy'; copy.textContent = 'Copy';
      copy.onclick = async () => { const copied = await copyAssistantText(message.content); notify(copied ? 'Response copied.' : 'Copy unavailable in this browser. Select the response text to copy it.'); };
      row.append(copy);
    }
    host.append(row);
  }
  host.scrollTop = host.scrollHeight;
}
async function saveAssistantHistory() {
  const messages=assistantMessages.slice(-80);
  try { localStorage.setItem(assistantHistoryKey, JSON.stringify(messages)); } catch {}
  if(cloudEnabled){
    const note=document.getElementById('assistant-config-note');
    try{
      const response=await fetch('/api/assistant/conversation',{method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({messages})});
      const result=await response.json().catch(()=>({}));
      if(!response.ok||!result.saved)throw new Error(result.error||'Workspace save failed.');
      const verify=await fetch('/api/assistant/conversation',{credentials:'same-origin'});
      const check=await verify.json().catch(()=>({}));
      if(!verify.ok||!Array.isArray(check.conversation?.messages)||JSON.stringify(check.conversation.messages)!==JSON.stringify(messages))throw new Error('The workspace save could not be verified.');
      if(note)note.textContent='Conversation saved and verified in your private workspace.';
      return true;
    }catch(error){
      if(note)note.textContent='NOT SAVED TO WORKSPACE: your on-screen conversation and this device backup are retained. Retry before switching devices.';
      notify(error.message||'Conversation was not saved to your workspace.');
      return false;
    }
  }
  if(authRequired){
    const note=document.getElementById('assistant-config-note');
    if(note)note.textContent='Sign in to save this conversation to your private workspace. This device backup is not cloud-synced.';
    return false;
  }
  try { localStorage.setItem(assistantHistoryKey, JSON.stringify(messages)); return true; }
  catch { notify('Conversation could not be saved in this browser.'); return false; }
}
async function loadCloudAssistantHistory(){
  const localMessages=assistantMessages.slice();
  const note=document.getElementById('assistant-config-note');
  try{
    const response=await fetch('/api/assistant/conversation',{credentials:'same-origin'});
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(result.error||'Could not load workspace conversation.');
    const cloudMessages=Array.isArray(result.conversation?.messages)?result.conversation.messages:[];
    if(cloudMessages.length){
      const localExtendsCloud=localMessages.length>cloudMessages.length&&cloudMessages.every((item,index)=>JSON.stringify(item)===JSON.stringify(localMessages[index]));
      assistantMessages=localExtendsCloud?localMessages:cloudMessages;
      if(localExtendsCloud&&!await saveAssistantHistory())throw new Error('Local conversation backup could not be synced.');
    }else if(localMessages.length){
      assistantMessages=localMessages;
      if(!await saveAssistantHistory())throw new Error('Local conversation backup could not be synced.');
    }else assistantMessages=[];
    if(note)note.textContent='Conversation history is synced to your private workspace.';
  }catch(error){
    assistantMessages=localMessages;
    if(note)note.textContent='Workspace history could not be verified. Your device backup is retained; avoid switching devices until sync is restored.';
  }
  renderAssistant();
}
function createLocalAssistantReply(prompt) {
  const text=String(prompt||'').trim();
  let outline;
  if(/campaign|marketing|promotion|advert/i.test(text)){
    outline=['1. Goal and audience — define one target customer and one measurable action.','2. Offer and message — state the customer problem, benefit and proof.','3. Channels — choose only the channels your team can maintain.','4. Content — prepare a short sequence of useful posts, email or landing-page copy.','5. Measurement — track qualified enquiries, conversion and cost before scaling.'];
  }else if(/website|app|software|platform|build|project/i.test(text)){
    outline=['1. User and problem — identify who needs this and what is difficult today.','2. First version — list the smallest set of features that solves the problem.','3. User journey — map discovery, onboarding, core task and completion.','4. Acceptance checks — define what must work before launch.','5. Validation — test with real users and prioritize observed problems.'];
  }else if(/business|company|startup|revenue|customer/i.test(text)){
    outline=['1. Customer — define the specific person or business with the problem.','2. Offer — describe the outcome and why customers would pay for it.','3. Delivery — specify the steps, people and tools required.','4. Sales — choose one repeatable way to reach qualified prospects.','5. Economics — track collected revenue, direct costs and customer retention.'];
  }else{
    outline=['1. Clarify the desired outcome and deadline.','2. Break the work into small, verifiable steps.','3. Identify missing information and assumptions.','4. Complete the safest next action first.','5. Review the result and decide what to improve.'];
  }
  return 'VEXUSN LOCAL DEMO\n\nYou asked: '+text+'\n\nA practical starting structure:\n'+outline.join('\n')+'\n\nNext: confirm the intended outcome, assign an owner and choose a review date.\n\nThis is a local template response, not an AI-generated answer. No paid API was called.';
}
async function sendAssistantMessage(value) {
  const content=String(value||'').trim();if(!content||assistantBusy)return;
  assistantMessages.push({role:'user',content});assistantMessages=assistantMessages.slice(-80);await saveAssistantHistory();renderAssistant();
  const input=document.getElementById('assistant-input'),button=document.getElementById('assistant-send'),note=document.getElementById('assistant-config-note');
  assistantBusy=true;button.disabled=true;input.value='';input.disabled=true;note.textContent=aiAvailable?'VEXUSN is thinking…':'Preparing a local demo response…';
  try{
    let reply;
    if(aiAvailable){
      const response=await fetch('/api/chat',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({messages:assistantMessages.slice(-40)})});
      const result=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(result.error||'The assistant could not respond.');
      reply=result.reply;
    }else{
      reply=createLocalAssistantReply(content);
    }
    assistantMessages.push({role:'assistant',content:reply});assistantMessages=assistantMessages.slice(-80);const saved=await saveAssistantHistory();renderAssistant();
    note.textContent=!saved?'NOT SAVED: this response is visible, but workspace history could not be verified. Keep this page open and retry.':cloudEnabled?'Conversation saved and verified in your private workspace.':aiAvailable?'Responses may be inaccurate. Review important information.':'Local demo response. No AI API call was made.';
  }catch(error){
    const reply=createLocalAssistantReply(content);
    assistantMessages.push({role:'assistant',content:reply});assistantMessages=assistantMessages.slice(-80);const saved=await saveAssistantHistory();renderAssistant();
    note.textContent=saved?'AI service unavailable; returned a local template response instead.': 'AI service unavailable. Response is visible, but conversation history was NOT saved to your workspace.';
  }finally{assistantBusy=false;button.disabled=false;input.disabled=false;input.focus();}
}
function addOrderItemRow(products=[]) {
  const host=document.getElementById('order-items');
  if(!host || host.children.length>=30)return;
  const row=document.createElement('div');row.className='form-row order-item-row';
  const productField=document.createElement('div');productField.className='field';
  const label=document.createElement('label');label.textContent='Published product';
  const select=document.createElement('select');select.className='order-product';select.required=true;
  select.add(new Option(products.length?'Choose a published product':'Publish a product first',''));
  for(const product of products.filter(item=>item.is_published))select.add(new Option(product.name+' · '+(product.currency||'KES')+' '+(Number(product.price_minor)/100).toFixed(2),product.id));
  label.append(select);productField.append(label);
  const quantityField=document.createElement('div');quantityField.className='field';
  const quantityLabel=document.createElement('label');quantityLabel.textContent='Quantity';
  const quantity=document.createElement('input');quantity.type='number';quantity.className='order-quantity';quantity.min='1';quantity.max='100';quantity.step='1';quantity.value='1';quantity.required=true;
  quantityLabel.append(quantity);quantityField.append(quantityLabel);
  const remove=document.createElement('button');remove.type='button';remove.className='secondary-button';remove.textContent='Remove item';remove.disabled=host.children.length===0;
  remove.addEventListener('click',()=>{row.remove();const rows=[...host.children];rows.forEach(item=>{const button=item.querySelector('button');if(button)button.disabled=rows.length===1;});});
  row.append(productField,quantityField,remove);host.append(row);
  for(const item of host.children)item.querySelector('button').disabled=host.children.length===1;
}
async function loadStoreOrders(products=[]) {
  const host=document.getElementById('store-orders');
  const published=products.filter(product=>product.is_published);
  const itemHost=document.getElementById('order-items');
  if(itemHost && !itemHost.children.length)addOrderItemRow(published);
  const addButton=document.getElementById('add-order-item');
  if(addButton){addButton.disabled=published.length===0 || itemHost.children.length>=30;addButton.onclick=()=>{addOrderItemRow(published);addButton.disabled=itemHost.children.length>=30;};}
  try{
    const response=await fetch('/api/store-orders',{credentials:'same-origin'}),data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.error||'Could not load orders.');
    if(!data.orders?.length){host.innerHTML='<div class="empty-state"><span>▤</span><strong>No orders yet.</strong><br>Create a pending order above.</div>';return;}
    host.replaceChildren();
    for(const order of data.orders){
      const card=document.createElement('article');card.className='store-order-card';
      const top=document.createElement('div');top.className='store-order-top';
      const title=document.createElement('strong');title.textContent=order.order_number;
      const status=document.createElement('span');status.className='store-product-status '+(['paid','accepted'].includes(order.status)?'published':'');status.textContent=order.status;
      top.append(title,status);card.append(top);
      const details=document.createElement('p');details.className='store-order-meta';details.textContent=(order.buyer_label||'Customer')+(order.buyer_contact?' · '+order.buyer_contact:'')+' · '+new Date(order.created_at).toLocaleString();card.append(details);
      const list=document.createElement('ul');list.className='store-order-lines';
      for(const line of order.items||[]){const li=document.createElement('li');li.textContent=line.product_name+' × '+line.quantity+' — '+moneyMinor(line.line_total_minor,order.currency);list.append(li);}
      card.append(list);
      const total=document.createElement('strong');total.className='store-order-total';total.textContent='Total: '+moneyMinor(order.total_minor,order.currency);card.append(total);
      if(['pending','accepted'].includes(order.status)){
        const actions=document.createElement('div');actions.className='store-order-actions';
        const updateOrder=async(status,button)=>{button.disabled=true;try{const r=await fetch('/api/store-orders/'+encodeURIComponent(order.id),{method:'PATCH',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({status})});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Could not update order request.');await loadStoreOrders(products);}catch(error){notify(error.message);button.disabled=false;}};
        if(order.status==='pending'){const accept=document.createElement('button');accept.type='button';accept.className='secondary-button';accept.textContent='Accept request';accept.addEventListener('click',()=>updateOrder('accepted',accept));actions.append(accept);}
        const cancel=document.createElement('button');cancel.type='button';cancel.className='secondary-button';cancel.textContent='Cancel request';cancel.addEventListener('click',()=>updateOrder('cancelled',cancel));actions.append(cancel);card.append(actions);
      }
      host.append(card);
    }
  }catch(error){host.textContent=error.message||'Orders could not be loaded.';}
}
function moneyMinor(minor,currency){try{return new Intl.NumberFormat(undefined,{style:'currency',currency}).format(Number(minor)/100);}catch{return currency+' '+(Number(minor)/100).toFixed(2);}}
async function createManualOrder(event){
 event.preventDefault();const form=event.currentTarget,button=form.querySelector('button[type="submit"]'),feedback=document.getElementById('order-feedback');
 button.disabled=true;feedback.textContent='Creating pending order…';
 try{
  const rows=[...document.querySelectorAll('#order-items .order-item-row')];
  const items=rows.map(row=>({productId:row.querySelector('.order-product').value,quantity:Number(row.querySelector('.order-quantity').value)}));
  if(!items.length || items.some(item=>!item.productId || !Number.isSafeInteger(item.quantity) || item.quantity<1 || item.quantity>100))throw new Error('Choose a published product and a quantity from 1 to 100 for every item.');
  if(new Set(items.map(item=>item.productId)).size!==items.length)throw new Error('Each product can appear only once. Adjust its quantity instead.');
  const response=await fetch('/api/store-orders',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({buyerLabel:document.getElementById('order-buyer-name').value.trim(),buyerContact:document.getElementById('order-buyer-contact').value.trim(),items})});
  const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not create order.');
  feedback.textContent='Created '+result.order.order_number+' as a pending order. No payment was collected.';form.reset();document.getElementById('order-items').replaceChildren();await loadStore();
 }catch(error){feedback.textContent=error.message||'Could not create order.';}
 finally{button.disabled=false;}
}
async function loadStore() {
  const feedback=document.getElementById('store-feedback'), list=document.getElementById('store-products');
  try {
    const [storeResponse,productsResponse]=await Promise.all([
      fetch('/api/storefront',{credentials:'same-origin'}),
      fetch('/api/products',{credentials:'same-origin'})
    ]);
    const storeData=await storeResponse.json().catch(()=>({})), productsData=await productsResponse.json().catch(()=>({}));
    if(!storeResponse.ok)throw new Error(storeData.error||'Could not load storefront settings.');
    if(!productsResponse.ok)throw new Error(productsData.error||'Could not load products.');
    const store=storeData.storefront;
    document.getElementById('store-name').value=store?.display_name||'';
    document.getElementById('store-slug').value=store?.slug||'';
    document.getElementById('store-description').value=store?.description||'';
    document.getElementById('store-logo').value=store?.logo_url||'';
    document.getElementById('store-active').checked=Boolean(store?.is_active);
    renderStoreProducts(productsData.products||[]); await loadStoreOrders(productsData.products||[]);
    if(feedback)feedback.textContent='';
  } catch(error) {
    if(feedback)feedback.textContent=error.message||'Store settings could not be loaded.';
    list.innerHTML='<div class="empty-state">Your store could not be loaded. Check your connection and try again.</div>';
    document.getElementById('store-product-count').textContent='Unavailable';
  }
}
function renderStoreProducts(products) {
  const host=document.getElementById('store-products');
  const lowStock=products.filter(product=>Number.isInteger(product.inventory_count)&&product.inventory_count>0&&product.inventory_count<=5).length;
  const outOfStock=products.filter(product=>product.inventory_count===0).length;
  document.getElementById('store-product-count').textContent=`${products.length} product(s) · ${lowStock} low stock · ${outOfStock} out of stock`;
  host.innerHTML=products.length?products.map(product=>`<article class="store-product-row"><div class="store-product-info"><strong>${escapeHtml(product.name)}</strong><small>/${escapeHtml(product.slug)} · ${escapeHtml(product.currency)} ${(Number(product.price_minor)/100).toLocaleString()}</small></div><span class="store-product-status ${product.is_published?'published':''}">${product.is_published?'Published':'Draft'}</span><div class="stock-editor"><label for="stock-${escapeHtml(product.id)}">Stock</label><input id="stock-${escapeHtml(product.id)}" data-product-stock-input="${escapeHtml(product.id)}" type="number" min="0" step="1" inputmode="numeric" value="${product.inventory_count===null?'':product.inventory_count}" placeholder="Unlimited" aria-label="Stock count for ${escapeHtml(product.name)}"><button class="secondary-button" data-product-stock-save="${escapeHtml(product.id)}">Save stock</button></div><button class="secondary-button" data-product-publish="${escapeHtml(product.id)}" data-published="${product.is_published?'true':'false'}">${product.is_published?'Unpublish':'Publish'}</button><button class="secondary-button" data-product-delete="${escapeHtml(product.id)}">Delete</button></article>`).join(''):'<div class="empty-state"><span>▣</span><strong>No products yet.</strong><br>Add your first product using the form above.</div>';
  host.querySelectorAll('[data-product-stock-save]').forEach(button=>button.onclick=async()=>{
    const input=host.querySelector(`[data-product-stock-input="${button.dataset.productStockSave}"]`);
    const raw=input?.value.trim()??'';
    const inventoryCount=raw===''?null:Number(raw);
    if(inventoryCount!==null&&(!Number.isSafeInteger(inventoryCount)||inventoryCount<0)){notify('Enter a whole stock number of zero or more, or leave it blank for unlimited stock.');input?.focus();return;}
    button.disabled=true;
    try{const response=await fetch('/api/products/'+encodeURIComponent(button.dataset.productStockSave),{method:'PATCH',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({inventoryCount})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not update stock.');notify(inventoryCount===null?'Stock tracking disabled for this product.':'Stock updated.');await loadStore();}
    catch(error){notify(error.message||'Could not update stock.');button.disabled=false;}
  });
  host.querySelectorAll('[data-product-publish]').forEach(button=>button.onclick=async()=>{
    button.disabled=true;
    try{const response=await fetch('/api/products/'+encodeURIComponent(button.dataset.productPublish),{method:'PATCH',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({isPublished:button.dataset.published!=='true'})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not update product.');await loadStore();}
    catch(error){notify(error.message||'Could not update product.');button.disabled=false;}
  });
  host.querySelectorAll('[data-product-delete]').forEach(button=>button.onclick=async()=>{
    if(!confirm('Delete this product from your catalogue?'))return;
    button.disabled=true;
    try{const response=await fetch('/api/products/'+encodeURIComponent(button.dataset.productDelete),{method:'DELETE',credentials:'same-origin'});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not delete product.');await loadStore();}
    catch(error){notify(error.message||'Could not delete product.');button.disabled=false;}
  });
}
async function saveStoreSettings(event) {
  event.preventDefault();
  const button=event.currentTarget.querySelector('button[type="submit"]'), feedback=document.getElementById('store-feedback');
  button.disabled=true;feedback.textContent='Saving storefront…';
  try{
    const response=await fetch('/api/storefront',{method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({displayName:document.getElementById('store-name').value,slug:document.getElementById('store-slug').value,description:document.getElementById('store-description').value,logoUrl:document.getElementById('store-logo').value,isActive:document.getElementById('store-active').checked})});
    const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not save storefront.');
    feedback.textContent=(result.storefront?.is_active?'Public store: ':'Saved as a draft: ')+location.origin+'/s/'+(result.storefront?.slug||'');
  }catch(error){feedback.textContent=error.message||'Could not save storefront.';}
  finally{button.disabled=false;}
}
async function createProductWithAgent(event) {
  event.preventDefault();
  const form=event.currentTarget,button=form.querySelector('button[type="submit"]'),feedback=document.getElementById('agent-product-feedback');
  const price=Number(document.getElementById('agent-product-price').value),stockValue=document.getElementById('agent-product-stock').value;
  if(!aiAvailable){feedback.textContent='AI listing drafts are disabled in this no-cost preview. Use the manual Add product form instead.';return;}
  button.disabled=true;feedback.textContent='The AI listing agent is drafting and saving your product…';
  try{
    const response=await fetch('/api/agents/product-listing',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({idea:document.getElementById('agent-product-idea').value,price,inventoryCount:stockValue===''?null:Number(stockValue),imageUrl:document.getElementById('agent-product-image').value.trim()})});
    const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'The listing agent could not create this draft.');
    form.reset();feedback.textContent='AI created and saved “'+(result.product?.name||'your product')+'” as a draft. Review it in your catalogue.';
    await loadStore();
  }catch(error){feedback.textContent=error.message||'The listing agent could not complete this task.';}
  finally{button.disabled=false;}
}
async function createStoreProduct(event) {
  event.preventDefault();
  const form=event.currentTarget,button=form.querySelector('button[type="submit"]'),feedback=document.getElementById('product-feedback');
  const price=Number(document.getElementById('product-price').value),stockValue=document.getElementById('product-stock').value,image=document.getElementById('product-image').value.trim();
  if(!Number.isFinite(price)||price<=0){feedback.textContent='Enter a valid price.';return;}
  button.disabled=true;feedback.textContent='Adding product…';
  try{
    const response=await fetch('/api/products',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:document.getElementById('product-name').value,slug:document.getElementById('product-slug').value,description:document.getElementById('product-description').value,priceMinor:Math.round(price*100),currency:'KES',inventoryCount:stockValue===''?null:Number(stockValue),imageUrls:image?[image]:[],isPublished:false})});
    const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not add product.');
    form.reset();feedback.textContent='Product added as a draft.';await loadStore();
  }catch(error){feedback.textContent=error.message||'Could not add product.';}
  finally{button.disabled=false;}
}
function navigate(view) { document.querySelectorAll('.page-content').forEach(el=>el.classList.add('hidden')); document.getElementById(`${view}-view`).classList.remove('hidden'); document.getElementById('crumb').textContent={overview:'Overview',documents:'Documents',workflows:'Workflows',assistant:'AI Assistant',store:'Store'}[view]; document.querySelectorAll('.nav-item').forEach(btn=>btn.classList.toggle('active',btn.dataset.view===view)); if(view==='documents')renderDocuments(); if(view==='workflows')renderWorkflows(); if(view==='assistant')renderAssistant(); if(view==='store')loadStore(); window.scrollTo(0,0); }
function roadmap() { showModal(`<div class="eyebrow">THE ROADMAP</div><h2>Built for agency work.</h2><p class="modal-lead">What works in this local MVP, and what still needs a production integration.</p><div class="integration-list"><div class="integration-row"><span class="integration-icon">✦</span><div><strong>Proposal, brief, and kickoff pack</strong><small>Working now · generated from one client intake</small></div><span class="coming">READY</span></div><div class="integration-row"><span class="integration-icon">◎</span><div><strong>OpenAI-assisted writing</strong><small>Optional; disabled in this no-cost preview until an API usage budget is approved</small></div><span class="coming">CLOUD WORKSPACE</span></div><div class="integration-row"><span class="integration-icon">↗</span><div><strong>Calendar, project tools, and team invitations</strong><small>OAuth connections and shared team roles are planned next.</small></div><span class="coming">NEXT</span></div><div class="integration-row"><span class="integration-icon">◇</span><div><strong>Image and video generation</strong><small>Not implemented in this text-first build. A media provider and approved usage budget are required before enabling it.</small></div><span class="coming">NOT ENABLED</span></div><div class="integration-row"><span class="integration-icon">◇</span><div><strong>Billing, enterprise SSO, and compliance validation</strong><small>Require provider setup, operational controls, and independent review.</small></div><span class="coming">SETUP</span></div></div><div class="modal-actions"><button class="primary-button" id="roadmap-close">Got it</button></div>`); document.getElementById('roadmap-close').onclick=closeModal; }

document.getElementById('assistant-form').addEventListener('submit',event=>{event.preventDefault();const input=document.getElementById('assistant-input');sendAssistantMessage(input.value);});
document.getElementById('assistant-input').addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();document.getElementById('assistant-form').requestSubmit();}});
document.getElementById('clear-chat').onclick=async()=>{if(!assistantMessages.length)return;if(!confirm('Clear this assistant conversation from your saved workspace and this device?'))return;if(cloudEnabled){try{const removed=await fetch('/api/assistant/conversation',{method:'DELETE',credentials:'same-origin'});if(!removed.ok)throw new Error('The saved conversation could not be cleared.');const check=await fetch('/api/assistant/conversation',{credentials:'same-origin'}).then(r=>r.json());if(check.conversation)throw new Error('The clear action could not be verified.');}catch(error){notify(error.message||'Conversation was not cleared.');return;}}assistantMessages=[];try{localStorage.setItem(assistantHistoryKey,'[]');}catch{}renderAssistant();document.getElementById('assistant-config-note').textContent=cloudEnabled?'Saved workspace conversation cleared.':'This device conversation cleared.';};
document.querySelectorAll('.nav-item').forEach(btn=>btn.onclick=()=>navigate(btn.dataset.view));
document.getElementById('store-settings-form').addEventListener('submit',saveStoreSettings);
document.getElementById('agent-product-form').addEventListener('submit',createProductWithAgent);
document.getElementById('product-create-form').addEventListener('submit',createStoreProduct);
document.getElementById('refresh-products').onclick=loadStore;
document.getElementById('manual-order-form').addEventListener('submit',createManualOrder);
document.getElementById('refresh-orders').onclick=loadStore;
document.getElementById('product-name').addEventListener('input',event=>{const slug=document.getElementById('product-slug');if(!slug.dataset.edited)slug.value=event.target.value.toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');});
document.getElementById('product-slug').addEventListener('input',event=>{event.target.dataset.edited='true';});
document.getElementById('store-name').addEventListener('input',event=>{const slug=document.getElementById('store-slug');if(!slug.dataset.edited)slug.value=event.target.value.toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');});
document.getElementById('store-slug').addEventListener('input',event=>{event.target.dataset.edited='true';});
document.getElementById('new-document').onclick=()=>openIntake(); document.getElementById('new-document-list').onclick=()=>openIntake();
document.getElementById('start-workflow').onclick=()=>openIntake();
document.getElementById('explore-templates').onclick=()=>document.getElementById('template-grid').scrollIntoView({behavior:'smooth'});
document.getElementById('all-templates').onclick=()=>openIntake(); document.getElementById('view-documents').onclick=()=>navigate('documents'); document.getElementById('view-workflows').onclick=()=>navigate('workflows');
['integrations-link','integrations-link-top','integrations-link-foot','integrations-link-work'].forEach(id=>document.getElementById(id).onclick=roadmap);
document.getElementById('modal-close').onclick=closeModal; document.getElementById('modal').onclick=e=>{if(e.target.id==='modal')closeModal();}; document.addEventListener('keydown',e=>{if(e.key==='Escape')closeModal();});
document.getElementById('billing-link').onclick=()=>location.assign('/billing');
document.getElementById('theme-toggle').onclick=()=>{state.theme=state.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=state.theme;document.getElementById('theme-toggle').textContent=state.theme==='dark'?'☀':'☾';saveState();};
document.getElementById('share-app').onclick=()=>{
  const link=location.origin;
  showModal(`<div class="eyebrow">SHARE VEXUSN</div><h2>Invite someone to VEXUSN</h2><p class="modal-lead">Share this secure sign-in link. Each person creates their own account and private workspace.</p><div class="phone-url-list"><a href="${escapeHtml(link)}" target="_blank" rel="noopener">${escapeHtml(link)}</a></div><button class="secondary-button copy-invite" id="copy-app-link">Copy sign-in link</button><p class="phone-footnote">This link opens the hosted app. It does not grant access to your workspace documents.</p><div class="modal-actions"><button class="primary-button" id="share-close">Done</button></div>`);
  document.getElementById('copy-app-link').onclick=async()=>{try{await navigator.clipboard.writeText(link);notify('VEXUSN sign-in link copied.');}catch{notify('Select and copy the sign-in link above.');}};
  document.getElementById('share-close').onclick=closeModal;
};document.getElementById('sign-out').onclick=async()=>{await fetch('/api/auth/logout',{method:'POST',credentials:'same-origin'});window.location.assign('/login');};
document.getElementById('document-search').addEventListener('input',renderDocuments); document.getElementById('document-filter').addEventListener('change',renderDocuments);
document.getElementById('date-line').textContent=new Date().toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'}).toUpperCase();
function offerLocalImport(localState){
  if(!cloudEnabled||state.docs.length||state.workflows.length||(!localState.docs?.length&&!localState.workflows?.length))return;
  showModal(`<div class="eyebrow">LOCAL DRAFTS FOUND</div><h2>Import this device’s drafts?</h2><p class="modal-lead">${localState.docs.length} document(s) and ${localState.workflows.length} workflow(s) are saved in this browser. Importing uploads them to your private VEXUSN workspace.</p><p class="phone-footnote">Only import if your organization approves storing this information in the hosted workspace. Your original browser copy remains available on this device.</p><div class="modal-actions"><button class="secondary-button" id="skip-local-import">Not now</button><button class="primary-button" id="import-local-drafts">Import drafts</button></div>`);
  document.getElementById('skip-local-import').onclick=closeModal;
  document.getElementById('import-local-drafts').onclick=async()=>{state.docs=[...localState.docs];state.workflows=[...localState.workflows];const ok=await saveState();if(ok){renderDocuments();renderWorkflows();closeModal();notify('Drafts imported to your private workspace.');}else notify('Import did not finish. Please retry.');};
}
async function initializeApp(){
  const shell=document.querySelector('.app-shell');
  const response=await fetch('/api/session',{credentials:'same-origin'});
  if(!response.ok)throw new Error('Could not check your sign-in. Refresh the page to try again.');
  const session=await response.json();
  authRequired=Boolean(session.authRequired);
  cloudEnabled=authRequired&&Boolean(session.authenticated);
  document.getElementById('share-app').classList.toggle('hidden',!cloudEnabled);
  document.getElementById('billing-link').classList.toggle('hidden',!cloudEnabled);
  document.getElementById('sign-in-link').classList.toggle('hidden',!authRequired||cloudEnabled);
  if(cloudEnabled){
    const billingResponse=await fetch('/api/billing/status',{credentials:'same-origin'});
    const billing=await billingResponse.json().catch(()=>({}));
    if(billing.required&&!billing.entitled){location.replace('/billing');return;}
    signedInUser=session.user;assistantHistoryKey=`vexusn-assistant-history-${session.user.id}`;assistantMessages=loadAssistantHistory(assistantHistoryKey);await loadCloudAssistantHistory();
    const workspaceName=session.user.workspaceName||`${session.user.email?.split('@')[0]||'My'} workspace`;
    document.getElementById('workspace-name').textContent=workspaceName;
    document.getElementById('account-label').textContent=session.user.email||'Private workspace';
    document.getElementById('account-name').textContent=session.user.email||'Your account';
    const accountInitials=(session.user.email||'VX').split('@')[0].replace(/[^a-z0-9]/gi,' ').trim().split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0].toUpperCase()).join('')||'VX';
    document.getElementById('account-avatar').textContent=accountInitials;
    document.querySelector('.profile-avatar').textContent=accountInitials;
    document.querySelector('.workspace-avatar').textContent=(workspaceName.trim()[0]||'W').toUpperCase();
    let cloudTheme='dark';try{cloudTheme=JSON.parse(localStorage.getItem(cloudUiKey)||'{}').theme||'dark';}catch{}
    const dataResponse=await fetch('/api/data',{credentials:'same-origin'});
    if(!dataResponse.ok)throw new Error('Could not load your private workspace. Check the database setup and refresh.');
    const data=await dataResponse.json();state={docs:data.documents||[],workflows:data.workflows||[],theme:['dark','light'].includes(cloudTheme)?cloudTheme:'dark'};
  }else{
    assistantMessages=loadAssistantHistory(assistantHistoryKey);
    document.getElementById('workspace-name').textContent=authRequired?'VEXUSN demo':'Your workspace';
    document.getElementById('account-label').textContent=authRequired?'Public demo · drafts stay on this device':'Local demo';
    document.getElementById('account-name').textContent='Guest';
    document.getElementById('account-role').textContent='Demo workspace';
    document.querySelector('.workspace-avatar').textContent='V';
    document.getElementById('account-avatar').textContent='VX';
    document.querySelector('.profile-avatar').textContent='VX';
  }
  document.documentElement.dataset.theme=state.theme;
  document.getElementById('theme-toggle').textContent=state.theme==='dark'?'☀':'☾';
  renderTemplates();renderDocuments();renderWorkflows();await refreshAiStatus();shell.classList.add('ready');
  if(cloudEnabled)offerLocalImport(legacyState);
}
initializeApp().catch(error=>{document.querySelector('.app-shell').classList.add('ready');notify(error.message||'Could not start VEXUSN.');});

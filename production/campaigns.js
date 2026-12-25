const form=document.getElementById('campaign-form');
const statusNode=document.getElementById('status');
const resultNode=document.getElementById('result');
const generateButton=document.getElementById('generate');
const downloadButton=document.getElementById('download');
let latestCampaign=null;
let aiAvailable=false;

function node(tag,value,className){
  const el=document.createElement(tag);
  el.textContent=String(value??'');
  if(className)el.className=className;
  return el;
}
function section(title){
  const el=document.createElement('section');
  el.className='campaign-section';
  el.append(node('h3',title));
  return el;
}
function list(items){
  const ul=document.createElement('ul');
  for(const item of items||[])ul.append(node('li',item));
  return ul;
}
function render(c){
  resultNode.replaceChildren();
  resultNode.className='';
  resultNode.append(node('h2',c.campaign_name,'campaign-title'));
  let s=section('Core message');
  s.append(node('p',c.core_message));
  resultNode.append(s);
  s=section('Audience angle');
  s.append(node('p',c.audience_angle));
  resultNode.append(s);
  s=section('Channel concepts');
  for(const item of c.channel_plans||[]){
    const card=document.createElement('article');
    card.className='channel-card';
    card.append(node('strong',item.channel),node('p',item.concept),node('p','Caption: '+item.caption),node('p','Call to action: '+item.call_to_action));
    s.append(card);
  }
  resultNode.append(s);
  s=section('Seven-day launch calendar');
  s.append(list((c.seven_day_calendar||[]).map(x=>x.day+': '+x.task)));
  resultNode.append(s);
  s=section('What to measure');
  s.append(list(c.measurement));
  resultNode.append(s);
  s=section('Review before publishing');
  s.append(list(c.review_notes));
  resultNode.append(s);
}
function buildTemplateCampaign(brief){
  const business=brief.business.trim();
  const product=brief.product.trim();
  const audience=brief.audience.trim();
  const goal=brief.goal.trim();
  const offer=brief.offer.trim();
  const tone=brief.tone.trim();
  return {
    campaign_name:product+' — '+business+' campaign draft',
    core_message:business+' is preparing to introduce '+product+'. The campaign goal is: '+goal+'. Use only verified product details; add any missing information before publishing.',
    audience_angle:'Address '+audience+' in a '+tone.toLowerCase()+' tone. Explain what the product or service is, why the business is sharing it, and where people can ask questions. Do not assume benefits that are not in the brief.',
    channel_plans:brief.channels.map(channel=>({
      channel,
      concept:'Introduce '+product+' with one clear, verified detail. Adapt the format to '+channel+' and invite the audience to learn more.',
      caption:business+' is sharing information about '+product+'. '+(offer?'Detail to verify before use: '+offer+'. ':'Add a verified offer or key detail here if one exists. ')+'Contact us to learn more.',
      call_to_action:channel==='Email'?'Reply to ask a question.':'Send a message for more information.'
    })),
    seven_day_calendar:[
      {day:'Day 1',task:'Confirm product facts, audience, offer details, and approval to publish.'},
      {day:'Day 2',task:'Prepare the first channel draft and check that every claim is supported.'},
      {day:'Day 3',task:'Share the first approved message on one selected channel.'},
      {day:'Day 4',task:'Respond to audience questions and record common feedback.'},
      {day:'Day 5',task:'Share a second verified product detail using another selected channel.'},
      {day:'Day 6',task:'Review engagement and note which questions remain unanswered.'},
      {day:'Day 7',task:'Summarize results and decide what to improve in the next campaign.'}
    ],
    measurement:[
      'Record reach and views for each selected channel.',
      'Track replies, enquiries, and qualified leads separately.',
      'Compare results with the campaign goal; do not treat views as sales.'
    ],
    review_notes:[
      'Verify product details, availability, prices, and dates before publishing.',
      'Get approval for offers, images, customer stories, and any third-party material.',
      'Do not publish unsupported performance, health, financial, or customer-result claims.',
      'This is a template draft, not an AI-generated recommendation or an automatically published campaign.'
    ]
  };
}
async function detectMode(){
  try{
    const [healthResponse,sessionResponse]=await Promise.all([
      fetch('/api/health'),
      fetch('/api/session',{credentials:'same-origin'})
    ]);
    const health=await healthResponse.json().catch(()=>({}));
    const session=await sessionResponse.json().catch(()=>({}));
    aiAvailable=Boolean(healthResponse.ok&&health.aiAvailable&&sessionResponse.ok&&session.authenticated);
  }catch{
    aiAvailable=false;
  }
  generateButton.textContent=aiAvailable?'✦ Generate AI campaign plan':'Create free template campaign';
  statusNode.textContent=aiAvailable
    ?'AI drafting is configured. Review every result before publishing; provider usage may incur charges.'
    :'Free template mode is active. No AI provider is called and no API usage charge is generated.';
}
form.addEventListener('submit',async event=>{
  event.preventDefault();
  const channels=[...form.querySelectorAll('input[name=channel]:checked')].map(x=>x.value);
  if(!channels.length){statusNode.textContent='Choose at least one marketing channel.';return;}
  const payload={
    business:document.getElementById('business').value,
    product:document.getElementById('product').value,
    audience:document.getElementById('audience').value,
    goal:document.getElementById('goal').value,
    offer:document.getElementById('offer').value,
    channels,
    tone:document.getElementById('tone').value
  };
  generateButton.disabled=true;
  statusNode.textContent=aiAvailable?'The campaign agent is preparing your draft…':'Building a local template draft…';
  try{
    if(!aiAvailable){
      latestCampaign=buildTemplateCampaign(payload);
      render(latestCampaign);
      downloadButton.disabled=false;
      statusNode.textContent='Template draft created locally. No external AI call was made.';
      return;
    }
    const response=await fetch('/api/agents/campaign-plan',{
      method:'POST',
      credentials:'same-origin',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify(payload)
    });
    const data=await response.json().catch(()=>({}));
    if(response.status===401||response.status===503){
      aiAvailable=false;
      latestCampaign=buildTemplateCampaign(payload);
      render(latestCampaign);
      downloadButton.disabled=false;
      generateButton.textContent='Create free template campaign';
      statusNode.textContent='AI is unavailable for this session. A local template draft was created instead.';
      return;
    }
    if(!response.ok)throw new Error(data.error||'Could not generate campaign.');
    latestCampaign=data.campaign;
    render(latestCampaign);
    downloadButton.disabled=false;
    statusNode.textContent='AI draft created. Review every claim before use.';
  }catch(error){
    statusNode.textContent=error.message||'The campaign agent is unavailable.';
  }finally{
    generateButton.disabled=false;
  }
});
downloadButton.addEventListener('click',()=>{
  if(!latestCampaign)return;
  const blob=new Blob([JSON.stringify(latestCampaign,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url;
  link.download='vexusn-campaign-draft.json';
  link.click();
  URL.revokeObjectURL(url);
});
detectMode();

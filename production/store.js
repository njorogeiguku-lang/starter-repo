const slug=location.pathname.split('/').filter(Boolean).at(-1)||'';
const referralCode=new URLSearchParams(location.search).get('ref')||'';
const grid=document.getElementById('product-grid');
const cart=new Map();
let storeCurrency='KES';
let checkoutRequestId='';
let checkoutBusy=false;
let paymentEnabled=false;
function textNode(tag,value,className){const node=document.createElement(tag);node.textContent=value;if(className)node.className=className;return node;}
function money(minor,currency){try{return new Intl.NumberFormat(undefined,{style:'currency',currency}).format(Number(minor)/100);}catch{return currency+' '+(Number(minor)/100).toFixed(2);}}
function cartQuantity(){return [...cart.values()].reduce((sum,item)=>sum+item.quantity,0);}
function updateCartBadge(){document.getElementById('cart-count').textContent=String(cartQuantity());}
function renderCart(){
 const items=document.getElementById('cart-items'),subtotal=document.getElementById('cart-subtotal');items.replaceChildren();
 if(!cart.size){items.append(textNode('p','Your cart is empty.','cart-empty'));subtotal.textContent=money(0,storeCurrency);updateCartBadge();document.getElementById('checkout-submit').disabled=true;return;}
 const totals=new Map();
 for(const item of cart.values()){
  totals.set(item.currency,(totals.get(item.currency)||0)+item.price_minor*item.quantity);
  const line=textNode('div',null,'cart-line'),info=textNode('div',null),name=textNode('strong',item.name),price=textNode('small',money(item.price_minor,item.currency)+' each');
  info.append(name,price);
  const controls=textNode('div',null,'cart-controls');
  const minus=textNode('button','−');minus.type='button';minus.setAttribute('aria-label','Decrease '+item.name);minus.addEventListener('click',()=>changeQuantity(item.id,-1));
  const count=textNode('span',String(item.quantity));
  const plus=textNode('button','+');plus.type='button';plus.setAttribute('aria-label','Increase '+item.name);plus.disabled=Number.isInteger(item.inventory_count)&&item.quantity>=item.inventory_count;plus.addEventListener('click',()=>changeQuantity(item.id,1));
  const remove=textNode('button','Remove','remove-item');remove.type='button';remove.addEventListener('click',()=>{cart.delete(item.id);renderCart();});
  controls.append(minus,count,plus,remove);line.append(info,controls);items.append(line);
 }
 subtotal.textContent=[...totals].map(([currency,minor])=>money(minor,currency)).join(' · ');updateCartBadge();document.getElementById('checkout-submit').disabled=checkoutBusy||!cart.size;
}
function changeQuantity(id,delta){const item=cart.get(id);if(!item)return;const next=item.quantity+delta;if(next<1)cart.delete(id);else if(!Number.isInteger(item.inventory_count)||next<=item.inventory_count)item.quantity=next;renderCart();}
function addToCart(product,button){
 const current=cart.get(product.id);
 if(current){if(Number.isInteger(product.inventory_count)&&current.quantity>=product.inventory_count)return;current.quantity++;}
 else cart.set(product.id,{id:product.id,name:product.name,price_minor:product.price_minor,currency:product.currency,inventory_count:product.inventory_count,quantity:1});
 button.textContent='Added';renderCart();setTimeout(()=>{button.textContent='Add to cart';},900);
}
function render(store,products){
 document.title=store.display_name+' | VEXUSN';
 document.getElementById('store-name').textContent=store.display_name;
 document.getElementById('store-description').textContent=store.description||'Explore the products in this store.';
 const logo=document.getElementById('store-logo');
 if(store.logo_url){const img=document.createElement('img');img.src=store.logo_url;img.alt=store.display_name+' logo';logo.replaceChildren(img);}
 document.getElementById('product-count').textContent=products.length+' product'+(products.length===1?'':'s');
 const currencies=new Set(products.map(p=>p.currency));storeCurrency=currencies.size===1?[...currencies][0]:'KES';
 grid.replaceChildren();
 if(!products.length){grid.append(textNode('p','This store has not published any products yet.','loading-card'));return;}
 for(const product of products){
  const card=document.createElement('article');card.className='product-card';
  const media=document.createElement('div');media.className='product-media';
  const imageUrl=Array.isArray(product.image_urls)?product.image_urls.find(url=>typeof url==='string'&&url.startsWith('https://')):'';
  if(imageUrl){const image=document.createElement('img');image.src=imageUrl;image.alt=product.name;image.loading='lazy';media.append(image);}
  else media.append(textNode('span','✳','product-placeholder'));
  const details=document.createElement('div');details.className='product-details';
  details.append(textNode('h3',product.name),textNode('p',product.description||'','product-description'),textNode('strong',money(product.price_minor,product.currency),'product-price'));
  if(product.inventory_count===0)details.append(textNode('span','Out of stock','stock-label'));
  else if(Number.isInteger(product.inventory_count))details.append(textNode('span',product.inventory_count+' available','stock-label'));
  const add=textNode('button',product.inventory_count===0?'Out of stock':'Add to cart','add-to-cart');add.type='button';add.disabled=product.inventory_count===0;add.addEventListener('click',()=>addToCart(product,add));details.append(add);
  card.append(media,details);grid.append(card);
 }
 renderCart();
}

async function submitOrderRequest(event){
 event.preventDefault();
 if(checkoutBusy||!cart.size)return;
 const form=event.currentTarget,name=form.elements.buyerLabel.value.trim(),contact=form.elements.buyerContact.value.trim();
 const status=document.getElementById('checkout-status'),button=document.getElementById('checkout-submit');
 if(!name||!contact){status.textContent='Enter your name and a phone number or email address.';return;}
 if(!checkoutRequestId){
  if(!globalThis.crypto?.randomUUID){status.textContent='Secure checkout is unavailable in this browser. Please update your browser and try again.';return;}
  checkoutRequestId=crypto.randomUUID();
 }
 checkoutBusy=true;button.disabled=true;button.textContent=paymentEnabled?'Preparing secure payment…':'Sending request…';status.textContent=paymentEnabled?'Preparing your Pesapal sandbox checkout securely…':'Submitting your order request securely…';
 try{
  const endpoint=paymentEnabled?'/api/public/store/pay':'/api/public/store/checkout';
  const response=await fetch(endpoint,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({storeSlug:slug,buyerLabel:name,buyerContact:contact,requestId:checkoutRequestId,referralCode:/^[A-Za-z0-9_-]{6,40}$/.test(referralCode)?referralCode:'',items:[...cart.values()].map(item=>({productId:item.id,quantity:item.quantity}))})});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(result.error||'Could not send your order request.');
  if(paymentEnabled){
   if(typeof result.redirectUrl!=='string'||!/^https:\/\/cybqa\.pesapal\.com\/pesapaliframe\//.test(result.redirectUrl))throw new Error('The secure checkout link could not be validated.');
   status.textContent='Opening Pesapal secure checkout for order '+(result.orderNumber||'')+'…';
   location.assign(result.redirectUrl);return;
  }
  cart.clear();checkoutRequestId='';renderCart();form.reset();
  status.textContent='Order request '+(result.order?.order_number||'received')+' sent. The seller can contact you to confirm availability and next steps. No payment has been collected.';
  button.textContent='Request sent';
 }catch(error){
  status.textContent=error.message||'Could not send your order request. Please try again.';
  button.disabled=false;button.textContent='Retry order request';
 }finally{checkoutBusy=false;}
}
async function load(){
 if(!/^[a-z0-9][a-z0-9-]{2,47}$/.test(slug)){grid.replaceChildren(textNode('p','This store address is not valid.','loading-card'));return;}
 try{
  const response=await fetch('/api/public/store/'+encodeURIComponent(slug),{headers:{Accept:'application/json'}});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(result.error||'This storefront is unavailable.');
  if(/^[A-Za-z0-9_-]{6,40}$/.test(referralCode)){
   fetch('/api/referrals/track',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:referralCode,storeSlug:slug}),credentials:'same-origin'}).catch(()=>{});
  }
  paymentEnabled=result.paymentEnabled===true;
  document.getElementById('checkout-submit').textContent=paymentEnabled?'Continue to secure payment':'Send order request';
  document.querySelector('.store-disclaimer').textContent=paymentEnabled?'Sandbox checkout is handled by Pesapal. Stock is reserved for up to 20 minutes while payment is pending. VEXUSN verifies payment status before updating the order.':'Order requests are sent to the seller for confirmation. Stock is not reserved and no payment is collected through this page.';
  render(result.storefront,result.products||[]);
 }catch(error){document.getElementById('store-name').textContent='Store unavailable';grid.replaceChildren(textNode('p',error.message||'Please try again later.','loading-card'));}
}
document.getElementById('cart-toggle').addEventListener('click',()=>document.getElementById('cart-dialog').showModal());
document.getElementById('cart-close').addEventListener('click',()=>document.getElementById('cart-dialog').close());
document.getElementById('cart-dialog').addEventListener('click',event=>{if(event.target===event.currentTarget)event.currentTarget.close();});
document.getElementById('checkout-form').addEventListener('submit',submitOrderRequest);
load();

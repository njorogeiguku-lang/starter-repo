const slug=location.pathname.split('/').filter(Boolean).at(-1)||'';
const referralCode=new URLSearchParams(location.search).get('ref')||'';
const grid=document.getElementById('product-grid');
function textNode(tag,value,className){const node=document.createElement(tag);node.textContent=value;if(className)node.className=className;return node;}
function money(minor,currency){try{return new Intl.NumberFormat(undefined,{style:'currency',currency}).format(Number(minor)/100);}catch{return currency+' '+(Number(minor)/100).toFixed(2);}}
function render(store,products){
 document.title=store.display_name+' | VEXUSN';
 document.getElementById('store-name').textContent=store.display_name;
 document.getElementById('store-description').textContent=store.description||'Explore the products in this store.';
 const logo=document.getElementById('store-logo');
 if(store.logo_url){const img=document.createElement('img');img.src=store.logo_url;img.alt=store.display_name+' logo';logo.replaceChildren(img);}
 document.getElementById('product-count').textContent=products.length+' product'+(products.length===1?'':'s');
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
  card.append(media,details);grid.append(card);
 }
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
  render(result.storefront,result.products||[]);
 }catch(error){document.getElementById('store-name').textContent='Store unavailable';grid.replaceChildren(textNode('p',error.message||'Please try again later.','loading-card'));}
}
load();
import{f as e}from"./vendor-react-B90Q-QDl.js";import{o as t}from"./vendor-query-N8R-tatw.js";import{c as n,i as r,o as i,r as a,s as o}from"./api-CewU4QnW.js";import{n as s}from"./errors-Bz14_LRh.js";var c={tokens:[`crm`,`integrations`,`tokens`],mail:[`crm`,`integrations`,`mail`],ai:[`crm`,`integrations`,`ai-usage`],messengerConfig:[`crm`,`integrations`,`messenger`,`config`],messenger:[`crm`,`integrations`,`messenger`,`accounts`]},l={tokens:()=>r(`crm/intake-tokens`),createToken:e=>o(`post`,`crm/intake-tokens`,{label:e}),revokeToken:e=>o(`delete`,`crm/intake-tokens/${e}`),mail:()=>r(`crm/mail-settings`),saveMail:e=>o(`put`,`crm/mail-settings`,e),aiUsage:()=>r(`crm/ai-usage`),messengerConfig:()=>r(`integrations/messenger/config`),messengerAccounts:()=>r(`integrations/messenger`).then(e=>e.data),listPages:e=>o(`post`,`integrations/messenger/list-pages`,{user_token:e}).then(e=>e.data),connect:e=>o(`post`,`integrations/messenger`,e),reconnect:(e,t)=>o(`post`,`integrations/messenger/${e}/reconnect`,{page_token:t}),verify:e=>o(`post`,`integrations/messenger/${e}/verify`),diagnose:e=>o(`post`,`integrations/messenger/${e}/diagnose`).then(e=>e.data),resubscribe:e=>o(`post`,`integrations/messenger/${e}/resubscribe`),simulate:(e,t)=>o(`post`,`integrations/messenger/${e}/simulate-webhook`,{text:t}),disconnect:e=>o(`delete`,`integrations/messenger/${e}`)};function u(e,t){switch(a(t).code){case`label_taken`:return e(`crm.integrations.errors.label_taken`,`You already have a token with this name.`);case`too_many_tokens`:return e(`crm.integrations.errors.too_many_tokens`,`You have the most tokens one person may hold. Revoke one first.`);case`owner_only`:return e(`crm.integrations.errors.owner_only`,`Only an owner can change this.`);case`meta_call_failed`:return e(`crm.integrations.errors.meta_call_failed`,`Facebook did not accept this. Try again, or reconnect the page.`);case`brand_required`:return e(`crm.integrations.errors.brand_required`,`Add a brand before you connect a page.`);case`simulate_failed`:return e(`crm.integrations.errors.simulate_failed`,`The test message could not be delivered.`);default:return s(e,t)}}var d=[`mailbox`,`email`,`channels`,`forms`,`leads`,`marketing`];function f(e){return e?[...d]:[`mailbox`,`email`,`forms`]}function p(e,t){return t.includes(e??``)?e:t[0]}function m(e,t,n){let r=new URLSearchParams(e);return t===n?r.delete(`tab`):r.set(`tab`,t),r}var h=/^[a-zA-Z0-9 _.-]+$/;function g(e){let t=e.toLowerCase().replace(/[^a-z0-9]+/g,`_`).replace(/^_+|_+$/g,``);return t===``?`token`:t}function _(e,t){let n=e.trim();return n===``?`required`:n.length>80?`too_long`:h.test(n)?t.some(e=>e.label===g(n))?`taken`:null:`characters`}function v(e){return e.replace(/_/g,` `)}var y=`YOUR_API_TOKEN`,b=`/api/v1/integrations/leads`;function x(e){return`${e.replace(/\/+$/,``)}${b}`}function S(e){var t;return((t=e.find(e=>e.is_default)??e[0])==null?void 0:t.id)??null}function C(e){let t=(e??``).trim();return t===``?y:t}function w(e,t,n){return`curl -X POST ${e} \\
  -H "Authorization: Bearer ${t}" \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/json" \\
  -d '{
    "external_source": "website_form",${n===null?``:`\n    "brand_id": ${n},`}
    "contact": { "name": "Jane Doe", "email": "jane@example.com", "phone": "+371..." }
  }'`}function T(e,t){return`<!-- 1) The form on your website (one hidden brand_id per brand) -->
<form id="lead-form">
  <input type="hidden" name="brand_id" value="${t??1}" />
  <input name="name"  placeholder="Your name"  required />
  <input name="email" type="email" placeholder="Email" required />
  <input name="phone" placeholder="Phone (optional)" />
  <textarea name="message" placeholder="Message (optional)"></textarea>
  <!-- honeypot: real users leave this empty; bots fill it -->
  <input name="company_website" tabindex="-1" autocomplete="off"
         style="position:absolute;left:-9999px" aria-hidden="true" />
  <button type="submit">Send</button>
</form>

<script>
document.getElementById('lead-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const f = e.target
  if (f.company_website.value) return            // bot caught by honeypot
  f.querySelector('button').disabled = true
  const res = await fetch('/api/lead', {          // -> your server endpoint below
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      brand_id: Number(f.brand_id.value),
      name: f.name.value, email: f.email.value,
      phone: f.phone.value, message: f.message.value,
    }),
  })
  f.querySelector('button').disabled = false
  alert(res.ok ? 'Thanks! We\\'ll be in touch.' : 'Something went wrong, please try again.')
  if (res.ok) f.reset()
})
<\/script>

/* 2) A server endpoint (Astro shown; Node/Express is the same fetch call) — keeps your token OFF the browser.
   File: src/pages/api/lead.ts */
import type { APIRoute } from 'astro'
const CRM_TOKEN = import.meta.env.CRM_API_TOKEN   // set in your host's environment, never in code

export const POST: APIRoute = async ({ request }) => {
  const body = await request.json()
  const res = await fetch('${e}', {
    method: 'POST',
    headers: {
      'Authorization': \`Bearer \${CRM_TOKEN}\`,
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
    body: JSON.stringify({
      external_source: 'website_form',
      brand_id: body.brand_id,
      contact: { name: body.name, email: body.email, phone: body.phone || undefined },
      description: body.message || undefined,
    }),
  })
  const data = await res.json()
  return new Response(JSON.stringify(res.ok ? { ok: true, id: data.id } : data), { status: res.status })
}`}function E(e,t,n,r){let i=S(r),a=r.length?r.map(t=>`- ${t.id} → ${t.name}${t.is_default?` (${e.defaultBrand})`:``}`).join(`
`):`- ${e.noBrands}`,o=e.fields;return`# ${e.title}

${e.intro}

## ${e.endpoint}
POST ${t}
Authorization: Bearer ${n}
Content-Type: application/json
${n===`YOUR_API_TOKEN`?`\n> ${e.replace}\n`:``}
## ${e.required}
- external_source (string) — ${o.source}
- contact.name (string) — ${o.name}
- contact.email (email) — ${o.email}

## ${e.optional}
- brand_id (number) — ${o.brand}
- contact.phone (string) — ${o.phone}
- contact.company (string) — ${o.company}
- contact.position (string) — ${o.position}
- description (string) — ${o.description}
- amount (number), currency (3 letters) — ${o.amount}
- external_id (string) — ${o.externalId}
- submitted_at (ISO date) — ${o.submittedAt}

## ${e.brands}
${a}

## ${e.example}
${w(t,n,i)}

## ${e.response}
${e.responseLine}
{ "id": 123, "url": "…" }

## ${e.notes}
- ${e.noteLimit}
- ${e.noteHoneypot}
- ${e.noteServer}

## ${e.web}
${T(t,i)}
`}var D=/^[^\s@<>"(),;:]+@[^\s@<>"(),;:]+\.[^\s@<>"(),;:]{2,}$/;function O(e){return{from_name:(e==null?void 0:e.from_name)??``,reply_to:(e==null?void 0:e.reply_to)??``}}function k(e,t){return e.from_name.trim()===t.from_name.trim()&&e.reply_to.trim().toLowerCase()===t.reply_to.trim().toLowerCase()}function A(e){let t={},n=e.from_name.trim();n.length>100?t.from_name=`too_long`:/[\r\n<>"]/.test(n)&&(t.from_name=`characters`);let r=e.reply_to.trim();return r!==``&&(r.length>191||!D.test(r))&&(t.reply_to=`invalid`),t}function j(e){let t=e.from_name.trim(),n=e.reply_to.trim().toLowerCase();return{from_name:t===``?null:t,reply_to:n===``?null:n}}function M(e,t){let n=t.from_name.trim(),r=t.reply_to.trim().toLowerCase(),i=r!==``&&D.test(r);return{fromName:n===``?e.defaults.from_name:n,fromAddress:e.identity.from_address,replyTo:r===``?e.defaults.reply_to:i?r:null,nameIsDefault:n===``,replyIsDefault:r===``}}function ee(e,t){try{return new Intl.NumberFormat(t,{style:`currency`,currency:`USD`,minimumFractionDigits:2}).format(e/100)}catch{return`$${(e/100).toFixed(2)}`}}function N(e){return e===`over`?`danger`:e===`warn`?`pending`:e===`under`?`success`:`neutral`}function P(e){return e.cap_cents===null||e.cap_cents<=0?null:Math.max(0,Math.min(100,Math.round(e.used_cents/e.cap_cents*100)))}function F(e){return e.cap_cents===null||e.cap_cents<=0?null:Math.max(0,e.cap_cents-e.used_cents)}function I(e,t){let n=Math.max(0,...e.map(e=>e.cost_cents));return e.map(e=>({...e,height:n===0||e.cost_cents===0?0:Math.max(4,Math.round(e.cost_cents/n*100)),today:e.day===t}))}function L(e){return Number(e.slice(8,10))}var R=[`website_chatbot`,`website_chatbot_tools`,`messenger_chat`,`member_chat`,`chatbot_test`,`chat`,`crm_chat`,`crm_draft`,`crm_discovery`,`crm_sales_assistant`,`crm_sales_capture`,`crm_email_learning`,`voice_agent`,`engagement_brief`,`engagement_translate`,`knowledge_faqs`,`knowledge_keywords`,`inquiry_smart_panel`,`inquiry_lost_reason`,`inquiry_proposal_draft`,`content`,`time_plan`,`time_review`,`time_capture`];function z(e){return R.includes(e)}function B(e){let t=e.replace(/[_-]+/g,` `).trim();return t===``?`—`:t.charAt(0).toUpperCase()+t.slice(1)}function V(e){let t=e.reduce((e,t)=>e+t.cost_cents,0);return[...e].sort((e,t)=>t.cost_cents-e.cost_cents||t.calls-e.calls).map(e=>({...e,share:t===0?0:Math.round(e.cost_cents/t*100)}))}function H(e){return!e.modules||!e.tiers?[]:e.modules.map(t=>{var n;return{module:t,tier:((n=e.tiers)==null?void 0:n[t])??`standard`}})}function U(e){return e===`active`?`success`:e===`reauth_required`?`pending`:e===`disconnected`?`danger`:`neutral`}function W(e){return e===`active`||e===`reauth_required`||e===`disconnected`?e:`other`}function G(e){return e===`ok`?`success`:e===`warn`?`pending`:e===`fail`?`danger`:`neutral`}var K=[`token`,`subscription`,`messages_field`,`webhook_activity`];function q(e){return K.includes(e)}function J(e,t){return e.status===`reauth_required`&&(t==null?void 0:t.configured)===!0}function Y(e){return[...e].sort((e,t)=>Number(e.already_connected)-Number(t.already_connected)||e.name.localeCompare(t.name))}function X(e,t){return{page_id:e.id,page_token:e.access_token,display_name:e.name,...e.picture_url?{avatar_url:e.picture_url}:{},...typeof t==`number`?{brand_id:t}:{}}}function Z(e,t){if(!e)return null;let n=Date.parse(e);if(Number.isNaN(n))return null;let r=Math.max(0,t-n);return r<6e4?`now`:r<36e5?{value:-Math.round(r/6e4),unit:`minute`}:r<864e5?{value:-Math.round(r/36e5),unit:`hour`}:{value:-Math.round(r/864e5),unit:`day`}}function Q(){let[t]=e(),r=n(),a=Number(t.get(`for_brand`)),o=r===`all`&&Number.isSafeInteger(a)&&a>0?a:null;return{brand:r,target:o,scope:i({for_brand:o})}}function $(){let{brand:e,target:n,scope:i}=Q(),a=[`crm`,`sales-profile`,e,n];return{scope:i,queryKey:a,query:t({queryKey:a,queryFn:()=>r(`crm/sales-profile${i}`)})}}function te(){let{brand:e,target:n,scope:i}=Q(),a=[`crm`,`email-settings`,e,n];return{scope:i,queryKey:a,query:t({queryKey:a,queryFn:()=>r(`crm/email-settings${i}`)})}}function ne(){let{brand:e,target:n,scope:i}=Q(),a=[`crm`,`email-lessons`,e,n];return{scope:i,queryKey:a,query:t({queryKey:a,queryFn:()=>r(`crm/email-lessons${i}`)})}}export{H as A,u as B,O as C,P as D,A as E,v as F,ee as I,T as L,C as M,f as N,Y as O,_ as P,m as R,F as S,M as T,l as V,V as _,W as a,q as b,N as c,X as d,w as f,B as g,S as h,Q as i,k as j,p as k,J as l,L as m,te as n,U as o,I as p,$ as r,Z as s,ne as t,G as u,E as v,j as w,z as x,x as y,c as z};
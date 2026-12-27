/* Sam's Vault — Supabase Auth sign-in page (full/vault/signin.html).
 *
 * This is the one place a Supabase session is created. It stores the
 * session EXACTLY where full/vault/supabase.js reads it:
 *   localStorage key 'sb-xwkidpconjyhmktoalwh-auth-token'
 *   value: JSON string in the supabase-js session shape
 *     {access_token, token_type:'bearer', expires_in, expires_at,
 *      refresh_token, user}
 * supabase.js reads only j.access_token (and decodes its `sub` claim
 * for the owner id), but the full shape is stored so the session is
 * a real Supabase session, not a vault invention.
 *
 * Sign-in only — there is no sign-up form here. Accounts are created
 * by Tiffany through the Supabase admin API; the person sets their
 * own password from the invite email Supabase sends, which lands on
 * this page with the session tokens in the URL. No password ever
 * passes through Tiffany or the team.
 *
 * Signing in here does NOT unlock the vault. The vault's own
 * master passphrase still unlocks it; this session only lets the
 * vault sync its encrypted rows to the sam-mac-vault project.
 */
(function(){
'use strict';
var SB_URL='https://xwkidpconjyhmktoalwh.supabase.co';
var SB_KEY='sb_publishable_ZIAmNU8uVABraGmy3RZvwA_BMfu67QG';
var TOKEN_KEY='sb-xwkidpconjyhmktoalwh-auth-token';
function $(id){return document.getElementById(id);}
function show(id){var e=$(id);if(e)e.classList.remove('hidden');}
function hide(id){var e=$(id);if(e)e.classList.add('hidden');}
function setMsg(id,t,err){var m=$(id);if(!m)return;m.textContent=t||'';m.className=err?'msg err':'msg';}

/* --- Session store: the exact shape supabase.js reads. --- */
function storeSession(sess){
  var now=Math.floor(Date.now()/1000);
  var stored={
    access_token:sess.access_token,
    token_type:sess.token_type||'bearer',
    expires_in:sess.expires_in||3600,
    expires_at:sess.expires_at||(now+(sess.expires_in||3600)),
    refresh_token:sess.refresh_token||null,
    user:sess.user||null
  };
  localStorage.setItem(TOKEN_KEY,JSON.stringify(stored));
  return stored;
}
function readSession(){
  try{var raw=localStorage.getItem(TOKEN_KEY);if(!raw)return null;return JSON.parse(raw);}catch(e){return null;}
}
function clearSession(){try{localStorage.removeItem(TOKEN_KEY);}catch(e){}}
function tokenEmail(tok){
  try{
    var payload=tok.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
    var j=JSON.parse(atob(payload));
    return j.email||null;
  }catch(e){return null;}
}

/* --- Auth API: plain fetch, no SDK (same style as supabase.js). --- */
function authReq(path,method,body,token){
  var h={'apikey':SB_KEY,'Content-Type':'application/json'};
  if(token)h['Authorization']='Bearer '+token;
  return fetch(SB_URL+'/auth/v1/'+path,{method:method,headers:h,body:body?JSON.stringify(body):undefined}).then(function(r){
    return r.text().then(function(text){
      var data=null;try{data=text?JSON.parse(text):null;}catch(e){}
      if(!r.ok){
        var msg=(data&&(data.msg||data.message||data.error_description||data.error))||text||r.statusText;
        var err=new Error(typeof msg==='string'?msg:'Sign-in failed');err.status=r.status;throw err;
      }
      return data;
    });
  });
}
function signIn(email,password){
  return authReq('token?grant_type=password','POST',{email:email,password:password});
}
function updatePassword(token,password){
  return authReq('user','PUT',{password:password},token);
}
function verifyTokenHash(tokenHash,type){
  return authReq('verify','POST',{token_hash:tokenHash,type:type});
}
function signOutServer(token){
  return authReq('logout','POST',{},token);
}

/* --- UI state --- */
function render(){
  var s=readSession();
  var signedIn=!!(s&&s.access_token);
  if(signedIn){
    var email=(s.user&&s.user.email)||tokenEmail(s.access_token)||'';
    $('signed-email').textContent=email?('Signed in as '+email+'.'):'Signed in.';
    show('panel-signed');hide('panel-signin');
  }else{
    hide('panel-signed');show('panel-signin');
  }
  return s;
}
async function doSignIn(){
  var email=($('si-email').value||'').trim();
  var pass=$('si-pass').value||'';
  if(!email||!pass){setMsg('si-msg','Enter your email and password.',true);return;}
  setMsg('si-msg','Signing in…');
  try{
    var sess=await signIn(email,pass);
    storeSession(sess);
    $('si-pass').value='';
    setMsg('si-msg','');
    render();
    setMsg('signed-msg','Signed in. Your encrypted vault rows will sync when you open the vault — your master passphrase still unlocks it.');
  }catch(e){setMsg('si-msg','Sign-in failed: '+e.message,true);}
}
async function doSetPassword(){
  var s=readSession();
  if(!s||!s.access_token){setMsg('pw-msg','No invite session found. Open the invite link from Supabase again.',true);return;}
  var p1=$('pw-new').value||'',p2=$('pw-new2').value||'';
  if(p1!==p2){setMsg('pw-msg','The two passwords do not match.',true);return;}
  if(p1.length<8){setMsg('pw-msg','Use a password of at least 8 characters.',true);return;}
  setMsg('pw-msg','Setting your password…');
  try{
    var user=await updatePassword(s.access_token,p1);
    var email=(user&&user.email)||(s.user&&s.user.email)||tokenEmail(s.access_token);
    if(!email)throw new Error('Could not read your email from the session.');
    var fresh=await signIn(email,p1);
    storeSession(fresh);
    $('pw-new').value='';$('pw-new2').value='';
    hide('panel-setpass');
    render();
    setMsg('signed-msg','Your password is set and you are signed in. Your encrypted vault rows will sync when you open the vault.');
  }catch(e){setMsg('pw-msg','Could not set the password: '+e.message,true);}
}
async function doSignOut(){
  var s=readSession();
  try{if(s&&s.access_token)await signOutServer(s.access_token);}catch(e){}
  clearSession();
  setMsg('signed-msg','');
  render();
  setMsg('si-msg','Signed out. The vault on this device keeps working from its local ciphertext cache.');
}

/* --- Invite / recovery landing: tokens arrive in the URL. ---
 * Supabase invite and recovery emails link to this page with the
 * session tokens in the URL hash:
 *   #access_token=...&refresh_token=...&type=invite|recovery
 * A token_hash query form (?token_hash=...&type=invite) is also
 * handled. A bare ?code=... (PKCE) cannot be completed here —
 * the page says so plainly instead of failing silently.
 */
function parseParams(str){
  var out={};
  (str||'').split('&').forEach(function(pair){
    var kv=pair.split('=');
    if(kv[0])out[decodeURIComponent(kv[0])]=decodeURIComponent(kv[1]||'');
  });
  return out;
}
async function handleLanding(){
  var hash=parseParams((location.hash||'').replace(/^#/,''));
  var query=parseParams((location.search||'').replace(/^\?/,''));
  var hadTokens=false;
  if(hash.access_token&&hash.refresh_token){
    storeSession({
      access_token:hash.access_token,
      token_type:hash.token_type||'bearer',
      expires_in:parseInt(hash.expires_in||'3600',10),
      refresh_token:hash.refresh_token,
      user:null
    });
    hadTokens=true;
  }else if(query.token_hash&&query.type){
    try{
      var sess=await verifyTokenHash(query.token_hash,query.type);
      storeSession(sess);
      hadTokens=true;
    }catch(e){
      setMsg('si-msg','That link could not be verified: '+e.message+' Ask Tiffany to send a fresh invite.',true);
    }
  }else if(query.code){
    setMsg('si-msg','This link uses a code flow this page cannot complete. Ask Tiffany to send the invite again so it lands here with its sign-in tokens.',true);
  }
  if(hadTokens){
    if(location.hash){try{history.replaceState(null,'',location.pathname+location.search);}catch(e){}}
    var kind=(hash.type||query.type)==='recovery'?'recovery':'invite';
    show('panel-setpass');
    setMsg('pw-msg','You arrived from your Supabase '+(kind==='recovery'?'password-recovery':'invite')+' email. Set your own password below — it is never sent to Tiffany or the team.');
    render();
  }
}
function init(){
  $('btn-signin').addEventListener('click',doSignIn);
  $('btn-setpass').addEventListener('click',doSetPassword);
  $('btn-signout').addEventListener('click',doSignOut);
  $('si-pass').addEventListener('keydown',function(ev){if(ev.key==='Enter')doSignIn();});
  $('pw-new2').addEventListener('keydown',function(ev){if(ev.key==='Enter')doSetPassword();});
  render();
  handleLanding();
}
if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',init);}else{init();}
})();
